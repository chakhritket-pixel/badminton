import {
  Pool,
  type PoolClient,
  type PoolConfig,
  type QueryResult,
  type QueryResultRow,
} from "pg";
import { getSessionUser } from "@/modules/auth/session";
import { AppError } from "@/shared/errors";
import { previewSchema } from "./preview-schema";

declare global {
  // eslint-disable-next-line no-var
  var __pgPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __pgPoolUrl: string | undefined;
}

function buildPoolConfig(rawUrl: string): PoolConfig {
  const trimmed = rawUrl.trim();
  const isServerless = Boolean(
    process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
  );

  let normalizedUrl = trimmed;
  let sslDisable = false;
  let isLocal = false;
  let isTransactionPooler = false;

  try {
    const parsed = new URL(trimmed);
    const hostname = parsed.hostname.toLowerCase();
    isLocal =
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1";
    isTransactionPooler =
      parsed.port === "6543" || hostname.includes("pooler.supabase.com");

    const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
    if (sslMode === "disable") {
      sslDisable = true;
    } else if (sslMode && !isLocal) {
      // Remove sslmode from URL so pg-connection-string does not override
      // explicit ssl: { rejectUnauthorized: false } on Supabase Pooler/Direct.
      parsed.searchParams.delete("sslmode");
    }

    // Strip Prisma-specific query flag if copied directly from Supabase dashboard
    parsed.searchParams.delete("pgbouncer");
    normalizedUrl = parsed.toString();
  } catch {
    isLocal =
      trimmed.includes("localhost") || trimmed.includes("127.0.0.1");
    isTransactionPooler =
      trimmed.includes(":6543") || trimmed.includes("pooler.supabase.com");
    sslDisable = trimmed.includes("sslmode=disable");
  }

  const envMax = Number(process.env.PG_POOL_MAX);
  const defaultMax = isServerless ? (isTransactionPooler ? 5 : 3) : 10;
  const max =
    Number.isFinite(envMax) && envMax > 0 ? Math.floor(envMax) : defaultMax;

  return {
    connectionString: normalizedUrl,
    ssl: isLocal || sslDisable ? false : { rejectUnauthorized: false },
    max,
    idleTimeoutMillis: isServerless ? 10_000 : 30_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: isServerless,
  };
}

export function getPool(): Pool {
  const rawUrl = process.env.DATABASE_URL?.trim();
  if (!rawUrl) {
    throw new Error(
      "DATABASE_URL is not configured. Please set DATABASE_URL in .env.local (e.g., your Supabase PostgreSQL connection string)."
    );
  }

  if (!globalThis.__pgPool || globalThis.__pgPoolUrl !== rawUrl) {
    const pool = new Pool(buildPoolConfig(rawUrl));
    pool.on("error", (err) => {
      console.error("[db] Unexpected idle PostgreSQL client error:", err.message);
    });
    globalThis.__pgPool = pool;
    globalThis.__pgPoolUrl = rawUrl;
  }

  return globalThis.__pgPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  if (process.env.COURTBOOK_PREVIEW === "1") {
    return withTransaction(client => client.query<T>(text, params));
  }
  if (process.env.COURTBOOK_PREVIEW === "1") {
    return withTransaction(client => client.query<T>(text, params));
  }
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const preview = process.env.COURTBOOK_PREVIEW === "1";
  const previewId = preview ? (await getSessionUser())?.previewId : undefined;
  const client = await getPool().connect();
  try {
    await client.query(preview && !previewId ? "BEGIN READ ONLY" : "BEGIN");
    if (previewId) {
      const active = await client.query(
        `SELECT set_config('search_path', $2, TRUE)
         FROM public.courtbook_preview_workspaces
         WHERE id = $1 AND expires_at > NOW()
         FOR KEY SHARE`,
        [previewId, `${previewSchema(previewId)}, public`],
      );
      if (!active.rowCount) throw new AppError("PREVIEW_EXPIRED", "เซสชันทดลองหมดอายุแล้ว กรุณาเริ่มใหม่", 401);
    }
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback errors if the underlying connection already dropped
    }
    throw err;
  } finally {
    client.release();
  }
}

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}
