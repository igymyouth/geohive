import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { canManageUsers, parseFeatureOverrides } from "../../../lib/rbac";
import { isValidEmail, normalizeChapterCode } from "../../../lib/validation";
import { writeAuditLog } from "../../../lib/audit";
import type { DbUser, UserRole, UserStatus } from "../../../lib/types";

export const prerender = false;

const VALID_ROLES = new Set<UserRole>(["core_admin", "chapter_coordinator", "member"]);
const VALID_STATUSES = new Set<UserStatus>(["active", "invited", "suspended"]);

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageUsers(user)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const res = await env.DB.prepare(
    `SELECT id, email, display_name, role, chapter_code, status, feature_overrides_json, created_at, updated_at
     FROM users ORDER BY role ASC, email ASC LIMIT 500`,
  ).all<Omit<DbUser, "firebase_uid" | "auth_providers">>();

  return Response.json({ users: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageUsers(user)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as {
    email?: string;
    displayName?: string;
    role?: UserRole;
    chapterCode?: string | null;
    featureOverrides?: unknown;
  };

  const email = (body.email || "").trim().toLowerCase();
  const displayName = (body.displayName || "").trim();
  const role: UserRole = VALID_ROLES.has(body.role as UserRole) ? body.role! : "member";
  const chapterCode = normalizeChapterCode(body.chapterCode);
  const featureOverrides = parseFeatureOverrides(body.featureOverrides ?? {});

  if (!isValidEmail(email)) {
    return Response.json({ error: "Valid email is required." }, { status: 400 });
  }
  if (displayName.length < 2 || displayName.length > 120) {
    return Response.json({ error: "Display name must be 2–120 characters." }, { status: 400 });
  }
  if (role === "chapter_coordinator" && !chapterCode) {
    return Response.json(
      { error: "Chapter coordinators must have a 2-letter ISO chapter code (e.g. ca, in)." },
      { status: 400 },
    );
  }

  const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  try {
    await env.DB.prepare(
      `INSERT INTO users (id, email, display_name, role, chapter_code, status, feature_overrides_json)
       VALUES (?1, ?2, ?3, ?4, ?5, 'invited', ?6)`,
    )
      .bind(id, email, displayName, role, chapterCode, JSON.stringify(featureOverrides))
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("UNIQUE")) {
      return Response.json({ error: "User with this email already exists." }, { status: 409 });
    }
    throw err;
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "user.invited",
    targetType: "user",
    targetId: id,
    metadata: { email, role, chapterCode },
  });

  const created = await env.DB.prepare("SELECT * FROM users WHERE id = ?1").bind(id).first<DbUser>();
  return Response.json({ user: created }, { status: 201 });
};

export const PATCH: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageUsers(user)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as {
    id?: string;
    role?: UserRole;
    chapterCode?: string | null;
    status?: UserStatus;
    featureOverrides?: unknown;
  };

  if (!body.id) return Response.json({ error: "User id is required." }, { status: 400 });
  const existing = await env.DB.prepare("SELECT * FROM users WHERE id = ?1")
    .bind(body.id)
    .first<DbUser>();
  if (!existing) return Response.json({ error: "User not found." }, { status: 404 });

  const nextRole = VALID_ROLES.has(body.role as UserRole) ? body.role! : existing.role;
  const nextStatus = VALID_STATUSES.has(body.status as UserStatus) ? body.status! : existing.status;
  const nextChapter =
    body.chapterCode !== undefined ? normalizeChapterCode(body.chapterCode) : existing.chapter_code;
  const nextOverridesJson =
    body.featureOverrides !== undefined
      ? JSON.stringify(parseFeatureOverrides(body.featureOverrides))
      : existing.feature_overrides_json || "{}";

  if (existing.id === user.id && (nextRole !== "core_admin" || nextStatus !== "active")) {
    return Response.json(
      { error: "Cannot demote or suspend your own active Core Admin session." },
      { status: 400 },
    );
  }

  await env.DB.prepare(
    `UPDATE users
     SET role = ?1, chapter_code = ?2, status = ?3, feature_overrides_json = ?4,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?5`,
  )
    .bind(nextRole, nextChapter, nextStatus, nextOverridesJson, existing.id)
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "user.updated",
    targetType: "user",
    targetId: existing.id,
    metadata: { nextRole, nextChapter, nextStatus, featureOverrides: nextOverridesJson },
  });

  const updated = await env.DB.prepare("SELECT * FROM users WHERE id = ?1")
    .bind(existing.id)
    .first<DbUser>();
  return Response.json({ user: updated });
};
