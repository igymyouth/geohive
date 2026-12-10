import type { GeoHiveEnv } from "./types";

export async function writeAuditLog(
  env: GeoHiveEnv,
  entry: {
    actorId: string | null;
    actorEmail: string | null;
    action: string;
    targetType: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  // Audit failures must never turn a committed mutation into a client 500
  // (the mutation already landed; a retry would surface as a conflict).
  try {
    const id = `aud_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO audit_logs (id, actor_id, actor_email, action, target_type, target_id, metadata_json)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
      .bind(
        id,
        entry.actorId,
        entry.actorEmail,
        entry.action,
        entry.targetType,
        entry.targetId,
        JSON.stringify(entry.metadata ?? {}),
      )
      .run();
  } catch (err) {
    console.error("writeAuditLog failed:", err);
  }
}
