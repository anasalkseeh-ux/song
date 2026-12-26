import { createHash } from "node:crypto";

/**
 * Persistent per-identifier + source-IP throttle.
 * Each operation is a single atomic Postgres upsert, so concurrent serverless
 * requests share the same counter instead of relying on process memory.
 */
export async function allowAuthAttempt(sql: any, scope: string, maxAttempts: number, windowSeconds: number) {
  const keyHash = createHash("sha256").update(scope).digest("hex");
  const rows = await sql`
    INSERT INTO public.auth_rate_limits (key_hash, window_started_at, attempts)
    VALUES (${keyHash}, now(), 1)
    ON CONFLICT (key_hash) DO UPDATE SET
      attempts = CASE
        WHEN public.auth_rate_limits.window_started_at <= now() - (${windowSeconds} * interval '1 second') THEN 1
        ELSE public.auth_rate_limits.attempts + 1
      END,
      window_started_at = CASE
        WHEN public.auth_rate_limits.window_started_at <= now() - (${windowSeconds} * interval '1 second') THEN now()
        ELSE public.auth_rate_limits.window_started_at
      END
    RETURNING attempts
  `;
  return Number(rows[0]?.attempts ?? maxAttempts + 1) <= maxAttempts;
}
