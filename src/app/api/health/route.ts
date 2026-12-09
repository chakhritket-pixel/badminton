import { NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/db";

export const dynamic = "force-dynamic";

interface HealthResponse {
  status: "ok" | "degraded";
  timestamp: string;
  databaseConfigured: boolean;
  dbConnected: boolean;
  migrationsApplied: string[];
  migrationsCount: number;
  activeVenueCount: number;
  gatewayMode: string;
  lineMode: string;
  emailMode: string;
  error?: string;
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : "Database connection failed";
  return raw.replace(/postgres(?:ql)?:\/\/\S+/gi, "postgresql://[redacted]");
}

export async function GET() {
  const databaseConfigured = isDatabaseConfigured();
  const gatewayMode = process.env.PAYMENT_GATEWAY_MODE?.trim() || "MOCK";
  const lineMode = process.env.LINE_MODE?.trim() || "MOCK";
  const emailMode = process.env.EMAIL_MODE?.trim() || "MOCK";
  const timestamp = new Date().toISOString();

  if (!databaseConfigured) {
    const payload: HealthResponse = {
      status: "degraded",
      timestamp,
      databaseConfigured: false,
      dbConnected: false,
      migrationsApplied: [],
      migrationsCount: 0,
      activeVenueCount: 0,
      gatewayMode,
      lineMode,
      emailMode,
      error: "DATABASE_URL is not configured",
    };
    return NextResponse.json(payload, { status: 200 });
  }

  let dbConnected = false;
  let migrationsApplied: string[] = [];
  let activeVenueCount = 0;
  let errorMessage: string | undefined;

  try {
    await query("SELECT 1");
    dbConnected = true;

    try {
      const migRes = await query<{ filename: string }>(
        "SELECT filename FROM _schema_migrations ORDER BY filename ASC"
      );
      migrationsApplied = migRes.rows.map((row) => row.filename);
    } catch {
      // _schema_migrations table may not exist yet before setup_all.sql / migrate
      migrationsApplied = [];
    }

    try {
      const venueRes = await query<{ count: number }>(
        "SELECT COUNT(*)::int AS count FROM venues WHERE status = 'ACTIVE'"
      );
      activeVenueCount = venueRes.rows[0]?.count ?? 0;
    } catch {
      // venues table may not exist yet before setup_all.sql / migrate
      activeVenueCount = 0;
    }
  } catch (err) {
    dbConnected = false;
    errorMessage = sanitizeErrorMessage(err);
  }

  const payload: HealthResponse = {
    status: dbConnected ? "ok" : "degraded",
    timestamp,
    databaseConfigured,
    dbConnected,
    migrationsApplied,
    migrationsCount: migrationsApplied.length,
    activeVenueCount,
    gatewayMode,
    lineMode,
    emailMode,
    ...(errorMessage ? { error: errorMessage } : {}),
  };

  return NextResponse.json(payload, { status: dbConnected ? 200 : 503 });
}
