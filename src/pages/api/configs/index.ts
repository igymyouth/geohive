import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { validateKnownConfigPayload } from "../../../lib/validation";
import { writeAuditLog } from "../../../lib/audit";
import type { CmsConfigRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "configs");
  if (!gate.ok) {
    // Allow any signed-in active user to inspect configs read-only? Wait: require active session for GET as before!
    const fallbackStatus = gate.response.status;
    if (fallbackStatus === 401) return gate.response;
  }

  const res = await env.DB.prepare("SELECT * FROM cms_configs ORDER BY scope ASC, key ASC").all<CmsConfigRecord>();
  return Response.json({ configs: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const PUT: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "configs");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as {
    key?: string;
    scope?: CmsConfigRecord["scope"];
    valueJson?: string;
    description?: string;
    expectedVersion?: number;
  };

  const key = (body.key || "").trim();
  if (!/^[a-z0-9_.-]{3,80}$/i.test(key)) {
    return Response.json({ error: "Invalid config key format." }, { status: 400 });
  }

  let normalizedJson = "";
  try {
    const parsed = JSON.parse(body.valueJson || "{}") as unknown;
    const check = validateKnownConfigPayload(key, parsed);
    if (!check.ok) {
      return Response.json({ error: check.error }, { status: 400 });
    }
    normalizedJson = JSON.stringify(parsed);
  } catch {
    return Response.json({ error: "valueJson must be valid JSON." }, { status: 400 });
  }

  const scope = body.scope === "igymweb" || body.scope === "geohive" ? body.scope : "global";
  const existing = await env.DB.prepare("SELECT * FROM cms_configs WHERE key = ?1")
    .bind(key)
    .first<CmsConfigRecord>();

  if (!existing) {
    await env.DB.prepare(
      `INSERT INTO cms_configs (key, scope, value_json, description, version, updated_by)
       VALUES (?1, ?2, ?3, ?4, 1, ?5)`,
    )
      .bind(key, scope, normalizedJson, (body.description || "").trim().slice(0, 300), user.id)
      .run();
  } else {
    const expectedVersion = typeof body.expectedVersion === "number" ? body.expectedVersion : existing.version;
    const upd = await env.DB.prepare(
      `UPDATE cms_configs
       SET scope = ?1,
           value_json = ?2,
           description = ?3,
           version = version + 1,
           updated_by = ?4,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE key = ?5 AND version = ?6`,
    )
      .bind(
        scope,
        normalizedJson,
        body.description !== undefined ? body.description.trim().slice(0, 300) : existing.description,
        user.id,
        key,
        expectedVersion,
      )
      .run();

    if ((upd.meta?.changes ?? 0) === 0) {
      return Response.json(
        { error: "Config was modified concurrently. Reload and try again." },
        { status: 409 },
      );
    }
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "config.upserted",
    targetType: "cms_config",
    targetId: key,
    metadata: { scope },
  });

  const saved = await env.DB.prepare("SELECT * FROM cms_configs WHERE key = ?1")
    .bind(key)
    .first<CmsConfigRecord>();
  return Response.json({ config: saved });
};
