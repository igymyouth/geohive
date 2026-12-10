import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import {
  buildFullRoleCapabilities,
  getEffectiveBaseRole,
  grantExceedsActor,
  isCoreAdmin,
  normalizeRoleSlug,
  roleBaseRank,
} from "../../../lib/rbac";
import { writeAuditLog } from "../../../lib/audit";
import type { BaseUserRole, RbacRoleRecord } from "../../../lib/types";

export const prerender = false;

const VALID_BASE_ROLES = new Set<BaseUserRole>(["core_admin", "chapter_coordinator", "member"]);

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "roles");
  if (!gate.ok) return gate.response;

  const res = await env.DB.prepare(
    `SELECT r.*,
       (SELECT COUNT(*) FROM users u WHERE u.role = r.slug) AS user_count
     FROM rbac_roles r
     ORDER BY r.is_system DESC, r.slug ASC`,
  ).all<RbacRoleRecord & { user_count: number }>();

  return Response.json(
    { roles: res.results ?? [] },
    { headers: { "cache-control": "no-store" } },
  );
};

export const PUT: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "roles");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as {
    slug?: string;
    name?: string;
    description?: string;
    baseRole?: BaseUserRole;
    capabilities?: unknown;
  };

  const slug = normalizeRoleSlug(body.slug || body.name || "");
  if (!slug || !/^[a-z][a-z0-9_-]{1,47}$/.test(slug)) {
    return Response.json(
      { error: "Role slug must be 2–48 chars (lowercase letters, digits, _ or -)." },
      { status: 400 },
    );
  }

  const name = (body.name || "").trim();
  if (name.length < 2 || name.length > 80) {
    return Response.json({ error: "Role display name must be 2–80 characters." }, { status: 400 });
  }

  const baseRole: BaseUserRole = VALID_BASE_ROLES.has(body.baseRole as BaseUserRole)
    ? (body.baseRole as BaseUserRole)
    : "member";

  const existing = await env.DB.prepare("SELECT * FROM rbac_roles WHERE slug = ?1 LIMIT 1")
    .bind(slug)
    .first<RbacRoleRecord>();

  const fullCaps = buildFullRoleCapabilities(body.capabilities ?? {}, baseRole);

  // Guard against a user accidentally revoking 'roles' on their own active role unless they retain override access
  if (user.role === slug && !fullCaps.roles && user.featureOverrides?.roles !== true) {
    return Response.json(
      { error: "Cannot disable 'roles' permission on your own active role while using it." },
      { status: 400 },
    );
  }

  // Anti-escalation ceiling: non-Core-Admin editors (e.g. a delegated role
  // steward) cannot create or modify roles above their own base role, touch
  // templates that already sit above them, or grant capabilities they do not
  // themselves hold — otherwise `roles` access alone would mint a core_admin.
  if (
    !isCoreAdmin(user) &&
    (grantExceedsActor(user, gate.capabilities, baseRole, fullCaps) ||
      (existing &&
        roleBaseRank(existing.base_role) > roleBaseRank(getEffectiveBaseRole(user))))
  ) {
    return Response.json(
      {
        error:
          "Forbidden: role editors cannot create or modify roles above their own base role or capabilities.",
      },
      { status: 403 },
    );
  }
  const description = (body.description ?? existing?.description ?? "").trim().slice(0, 300);

  await env.DB.prepare(
    `INSERT INTO rbac_roles (slug, name, description, base_role, capabilities_json, is_system, updated_by)
     VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6)
     ON CONFLICT(slug) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       base_role = excluded.base_role,
       capabilities_json = excluded.capabilities_json,
       updated_by = excluded.updated_by,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(slug, name, description, baseRole, JSON.stringify(fullCaps), user.id)
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: existing ? "rbac_role.updated" : "rbac_role.created",
    targetType: "rbac_role",
    targetId: slug,
    metadata: {
      name,
      baseRole,
      actorBaseRole: getEffectiveBaseRole(user),
      capabilities: fullCaps,
    },
  });

  const saved = await env.DB.prepare(
    `SELECT r.*,
       (SELECT COUNT(*) FROM users u WHERE u.role = r.slug) AS user_count
     FROM rbac_roles r WHERE r.slug = ?1 LIMIT 1`,
  )
    .bind(slug)
    .first<RbacRoleRecord & { user_count: number }>();

  return Response.json({ role: saved }, { status: existing ? 200 : 201 });
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "roles");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const slug = normalizeRoleSlug(url.searchParams.get("slug") || "");
  if (!slug) {
    return Response.json({ error: "Query parameter slug is required." }, { status: 400 });
  }

  const existing = await env.DB.prepare("SELECT * FROM rbac_roles WHERE slug = ?1 LIMIT 1")
    .bind(slug)
    .first<RbacRoleRecord>();
  if (!existing) {
    return Response.json({ error: "Role not found." }, { status: 404 });
  }
  if (grantExceedsActor(user, gate.capabilities, existing.base_role, {})) {
    return Response.json(
      { error: "Forbidden: role editors cannot delete roles above their own base role." },
      { status: 403 },
    );
  }
  if (existing.is_system === 1) {
    return Response.json(
      { error: "Built-in system roles cannot be deleted, though their name and capabilities can be edited." },
      { status: 400 },
    );
  }

  const countRow = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = ?1")
    .bind(slug)
    .first<{ cnt: number }>();
  if ((countRow?.cnt ?? 0) > 0) {
    return Response.json(
      { error: `Cannot delete "${slug}" while ${countRow?.cnt} user(s) still have this role. Reassign them first.` },
      { status: 409 },
    );
  }

  await env.DB.prepare("DELETE FROM rbac_roles WHERE slug = ?1").bind(slug).run();
  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "rbac_role.deleted",
    targetType: "rbac_role",
    targetId: slug,
  });

  return Response.json({ ok: true });
};
