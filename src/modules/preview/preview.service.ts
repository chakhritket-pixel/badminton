import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PoolClient } from "pg";
import { getPool, withTransaction } from "@/db";
import { seedDemoData } from "@/db/seed";
import { previewSchema } from "@/db/preview-schema";
import type { SessionUser } from "@/modules/auth/session";
import { AppError } from "@/shared/errors";
import { previewRoles, type PreviewRole } from "./roles";

async function findActor(client: PoolClient, role: PreviewRole) {
  const result = await client.query<SessionUser>(
    `SELECT id AS "userId", global_role AS "globalRole", display_name AS "displayName",
            email, line_user_id AS "lineUserId"
     FROM users WHERE email = $1 AND is_active = TRUE`,
    [previewRoles[role].email],
  );
  const actor = result.rows[0];
  if (!actor) throw new AppError("PREVIEW_ACTOR_MISSING", "เปิดบทบาททดลองไม่ได้ กรุณาลองใหม่", 503);
  return actor;
}

export async function getPreviewActor(role: PreviewRole, current: SessionUser | null): Promise<SessionUser> {
  if (current?.previewId && current.previewExpiresAt) {
    const actor = await withTransaction(client => findActor(client, role));
    return { ...actor, previewId: current.previewId, previewExpiresAt: current.previewExpiresAt };
  }

  const migration = await readFile(path.join(process.cwd(), "src", "db", "migrations", "0001_init.sql"), "utf8");
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const lock = await client.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_xact_lock(821402) AS acquired",
    );
    if (!lock.rows[0].acquired) {
      throw new AppError("PREVIEW_BUSY", "กำลังเตรียมโหมดทดลอง กรุณากดอีกครั้งในอีกสักครู่", 503);
    }

    const expired = await client.query<{ id: string }>(
      `DELETE FROM public.courtbook_preview_workspaces
       WHERE id IN (
         SELECT id FROM public.courtbook_preview_workspaces
         WHERE expires_at <= NOW() ORDER BY expires_at LIMIT 8
       )
       RETURNING id`,
    );
    for (const { id } of expired.rows) {
      await client.query(`DROP SCHEMA IF EXISTS ${previewSchema(id)} CASCADE`);
    }

    const count = await client.query<{ count: number }>(
      "SELECT count(*)::int FROM public.courtbook_preview_workspaces",
    );
    if (count.rows[0].count >= 36) {
      throw new AppError("PREVIEW_CAPACITY", "ห้องทดลองเต็มชั่วคราว กรุณากลับมาลองภายหลัง", 503);
    }

    const previewId = randomUUID().replaceAll("-", "");
    const previewExpiresAt = Math.floor(Date.now() / 1000) + 24 * 60 * 60;
    const schema = previewSchema(previewId);
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query("SELECT set_config('search_path', $1, TRUE)", [`${schema}, public`]);
    await client.query(migration);
    await seedDemoData(client, { useCatalogIds: true, disablePasswords: true });
    await client.query(
      "INSERT INTO public.courtbook_preview_workspaces (id, expires_at) VALUES ($1, to_timestamp($2))",
      [previewId, previewExpiresAt],
    );
    const actor = await findActor(client, role);
    await client.query("COMMIT");
    return { ...actor, previewId, previewExpiresAt };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
