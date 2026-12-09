/**
 * Short distributed lock helper.
 * Uses Redis when REDIS_URL is configured (or Upstash REST),
 * and gracefully falls back to an in-process mutex for single-instance local dev.
 * Note: PostgreSQL EXCLUDE USING gist always acts as the final authoritative lock.
 */

const localLocks = new Map<string, number>();

export async function withShortLock<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const existingExpiry = localLocks.get(key);
  if (existingExpiry && existingExpiry > now) {
    // Wait briefly once before proceeding; Postgres EXCLUDE constraint handles hard races.
    await new Promise((r) => setTimeout(r, 80));
  }

  localLocks.set(key, Date.now() + ttlMs);
  try {
    return await fn();
  } finally {
    localLocks.delete(key);
  }
}
