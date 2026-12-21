import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import {
  grantExceedsActor,
  isCoreAdmin,
  normalizeRoleSlug,
  parseFeatureOverrides,
} from "../../../lib/rbac";
import { isValidEmail, normalizeChapterCode } from "../../../lib/validation";
import { sendEmail, type EmailResult } from "../../../lib/email";
import { syncMemberFullName } from "../../../lib/members";
import { buildInviteEmail, type InviteEmailKind } from "../../../lib/invite-email";
import { writeAuditLog } from "../../../lib/audit";
import type { DbUser, GeoHiveEnv, RbacRoleRecord, SessionUser, UserStatus } from "../../../lib/types";

export const prerender = false;

const VALID_STATUSES = new Set<UserStatus>(["active", "invited", "suspended"]);

/**
 * Roster allowlist mail via the normal transactional sender (Brevo/Resend
 * with Gmail fallback, geohive@i-gymyouth.org). Best-effort by design: the
 * roster mutation has already landed, so a provider failure is reported in
 * the response/audit log but never rolls back the invite or role change.
 */
async function sendRosterEmail(
  env: GeoHiveEnv,
  actor: SessionUser,
  origin: string,
  kind: InviteEmailKind,
  target: { id: string; email: string; displayName: string },
  roleLabel: string,
  roleSlug: string,
  chapterCode: string | null,
  previousRoleLabel?: string | null,
): Promise<EmailResult> {
  const rendered = buildInviteEmail({
    origin,
    kind,
    recipientName: target.displayName,
    recipientEmail: target.email,
    roleLabel: roleLabel.trim() || roleSlug,
    roleSlug,
    chapterCode,
    previousRoleLabel,
  });
  return sendEmail(
    env,
    {
      to: target.email,
      toName: target.displayName,
      category: "invites",
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    },
    "transactional",
    {
      requestedById: actor.id,
      requestedByEmail: actor.email,
      requestedByName: actor.displayName,
      relatedType: "user",
      relatedId: target.id,
    },
  );
}

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "roles");
  if (!gate.ok) return gate.response;

  // Non-admin role editors only see their own chapter's roster (emails are PII).
  const res = isCoreAdmin(gate.user)
    ? await env.DB.prepare(
        `SELECT id, email, display_name, role, chapter_code, status, feature_overrides_json, created_at, updated_at
         FROM users ORDER BY role ASC, email ASC LIMIT 500`,
      ).all<Omit<DbUser, "firebase_uid" | "auth_providers">>()
    : await env.DB.prepare(
        `SELECT id, email, display_name, role, chapter_code, status, feature_overrides_json, created_at, updated_at
         FROM users WHERE chapter_code = ?1 ORDER BY role ASC, email ASC LIMIT 500`,
      )
        .bind(gate.user.chapterCode ?? "")
        .all<Omit<DbUser, "firebase_uid" | "auth_providers">>();

  return Response.json({ users: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "roles");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as {
    email?: string;
    displayName?: string;
    role?: string;
    chapterCode?: string | null;
    featureOverrides?: unknown;
    /** Invite email toggle: defaults on; only an explicit false turns it off. */
    sendEmailNotification?: boolean;
  };

  const email = (body.email || "").trim().toLowerCase();
  const displayName = (body.displayName || "").trim();
  const requestedRole = normalizeRoleSlug(body.role || "member") || "member";
  const chapterCode = normalizeChapterCode(body.chapterCode);
  const featureOverrides = parseFeatureOverrides(body.featureOverrides ?? {});

  if (!isValidEmail(email)) {
    return Response.json({ error: "Valid email is required." }, { status: 400 });
  }
  if (displayName.length < 2 || displayName.length > 120) {
    return Response.json({ error: "Display name must be 2–120 characters." }, { status: 400 });
  }

  const roleRow = await env.DB.prepare("SELECT * FROM rbac_roles WHERE slug = ?1 LIMIT 1")
    .bind(requestedRole)
    .first<RbacRoleRecord>();
  if (!roleRow) {
    return Response.json(
      { error: `Unknown RBAC role "${requestedRole}". Create it in the Role Table first.` },
      { status: 400 },
    );
  }
  // A coordinator with no chapter is the I-GYM-wide coordinator (all chapters);
  // only a Core Admin may create one.
  if (roleRow.base_role === "chapter_coordinator" && !chapterCode && !isCoreAdmin(user)) {
    return Response.json(
      { error: "Coordinator-scoped roles must have a 2-letter ISO chapter code (e.g. ca, in)." },
      { status: 400 },
    );
  }
  // The global Media Admin role is Core-Admin-only to assign: its holders act
  // across every chapter, beyond any delegated role editor's own scope.
  if (requestedRole === "media_admin" && !isCoreAdmin(user)) {
    return Response.json(
      { error: "Forbidden: Core Admin required to assign the Media Admin role." },
      { status: 403 },
    );
  }

  // Chapter tenancy: non-Core-Admin editors may only create users in their
  // own chapter (rank/capability ceiling is enforced separately below).
  // Coordinator-base assignments always require the actor's own chapter —
  // including when the actor has no chapter scope at all.
  if (
    !isCoreAdmin(user) &&
    roleRow.base_role === "chapter_coordinator" &&
    chapterCode !== user.chapterCode
  ) {
    return Response.json(
      { error: "Forbidden: coordinators can only be created for your own chapter." },
      { status: 403 },
    );
  }
  if (!isCoreAdmin(user) && chapterCode && user.chapterCode && chapterCode !== user.chapterCode) {
    return Response.json(
      { error: "Forbidden: role editors can only create users in their own chapter." },
      { status: 403 },
    );
  }

  // Anti-escalation ceiling: non-Core-Admins cannot create users above their
  // own base role or grant (via template or overrides) capabilities they do
  // not themselves hold.
  const mergedCaps = {
    ...parseFeatureOverrides(roleRow.capabilities_json),
    ...featureOverrides,
  };
  if (grantExceedsActor(user, gate.capabilities, roleRow.base_role, mergedCaps)) {
    return Response.json(
      {
        error:
          "Forbidden: role editors cannot assign roles above their own base role or capabilities.",
      },
      { status: 403 },
    );
  }

  const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  try {
    await env.DB.prepare(
      `INSERT INTO users (id, email, display_name, role, chapter_code, status, feature_overrides_json)
       VALUES (?1, ?2, ?3, ?4, ?5, 'invited', ?6)`,
    )
      .bind(id, email, displayName, roleRow.slug, chapterCode, JSON.stringify(featureOverrides))
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("UNIQUE")) {
      return Response.json({ error: "User with this email already exists." }, { status: 409 });
    }
    return Response.json({ error: "Failed to create user." }, { status: 500 });
  }

  const sendInviteEmail = body.sendEmailNotification !== false;
  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "user.invited",
    targetType: "user",
    targetId: id,
    metadata: { email, role: roleRow.slug, chapterCode, sendEmailNotification: sendInviteEmail },
  });

  const inviteRes = sendInviteEmail
    ? await sendRosterEmail(
        env,
        user,
        url.origin,
        "invite",
        { id, email, displayName },
        roleRow.name,
        roleRow.slug,
        chapterCode,
      )
    : null;
  if (inviteRes) {
    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "user.invite_emailed",
      targetType: "user",
      targetId: id,
      metadata: { email, role: roleRow.slug, emailSent: inviteRes.ok, provider: inviteRes.provider },
    });
  }

  const created = await env.DB.prepare("SELECT * FROM users WHERE id = ?1").bind(id).first<DbUser>();
  return Response.json(
    {
      user: created,
      emailSent: inviteRes?.ok ?? false,
      emailProvider: inviteRes?.provider ?? null,
      emailSkipped: !sendInviteEmail,
    },
    { status: 201 },
  );
};

export const PATCH: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "roles");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as {
    id?: string;
    displayName?: string;
    role?: string;
    chapterCode?: string | null;
    status?: UserStatus;
    featureOverrides?: unknown;
    /** Role-change email toggle: defaults on; only an explicit false turns it off. */
    sendEmailNotification?: boolean;
  };

  if (!body.id) return Response.json({ error: "User id is required." }, { status: 400 });
  const nextDisplayName = body.displayName !== undefined ? String(body.displayName).trim() : null;
  if (nextDisplayName !== null && (nextDisplayName.length < 2 || nextDisplayName.length > 120)) {
    return Response.json({ error: "Display name must be 2–120 characters." }, { status: 400 });
  }
  const existing = await env.DB.prepare("SELECT * FROM users WHERE id = ?1")
    .bind(body.id)
    .first<DbUser>();
  if (!existing) return Response.json({ error: "User not found." }, { status: 404 });

  // Non-Core-Admins cannot modify users whose current base role sits above
  // their own (no demoting/suspending/overriding higher-ranked accounts).
  const currentRoleRow = await env.DB.prepare("SELECT * FROM rbac_roles WHERE slug = ?1 LIMIT 1")
    .bind(existing.role)
    .first<RbacRoleRecord>();
  if (grantExceedsActor(user, gate.capabilities, currentRoleRow?.base_role ?? null, {})) {
    return Response.json(
      { error: "Forbidden: role editors cannot modify users above their own base role." },
      { status: 403 },
    );
  }

  let nextRole = existing.role;
  let nextRoleRow: RbacRoleRecord | null = null;
  if (body.role !== undefined) {
    const candidate = normalizeRoleSlug(body.role);
    nextRoleRow = await env.DB.prepare("SELECT * FROM rbac_roles WHERE slug = ?1 LIMIT 1")
      .bind(candidate)
      .first<RbacRoleRecord>();
    if (!nextRoleRow) {
      return Response.json(
        { error: `Unknown RBAC role "${candidate}". Create it in the Role Table first.` },
        { status: 400 },
      );
    }
    if (candidate === "media_admin" && !isCoreAdmin(user)) {
      return Response.json(
        { error: "Forbidden: Core Admin required to assign the Media Admin role." },
        { status: 403 },
      );
    }
    nextRole = nextRoleRow.slug;
  } else {
    nextRoleRow = await env.DB.prepare("SELECT * FROM rbac_roles WHERE slug = ?1 LIMIT 1")
      .bind(nextRole)
      .first<RbacRoleRecord>();
  }

  const nextStatus = VALID_STATUSES.has(body.status as UserStatus) ? body.status! : existing.status;
  const nextChapter =
    body.chapterCode !== undefined ? normalizeChapterCode(body.chapterCode) : existing.chapter_code;
  const nextOverridesObj =
    body.featureOverrides !== undefined
      ? parseFeatureOverrides(body.featureOverrides)
      : parseFeatureOverrides(existing.feature_overrides_json);
  const nextOverridesJson = JSON.stringify(nextOverridesObj);

  // Blank chapter = I-GYM-wide coordinator, which only a Core Admin may set.
  if (nextRoleRow?.base_role === "chapter_coordinator" && !nextChapter && !isCoreAdmin(user)) {
    return Response.json(
      { error: "Coordinator-scoped roles require a 2-letter ISO chapter code (e.g. ca, in)." },
      { status: 400 },
    );
  }

  if (!isCoreAdmin(user) && nextChapter && user.chapterCode && nextChapter !== user.chapterCode) {
    return Response.json(
      { error: "Forbidden: role editors can only manage users in their own chapter." },
      { status: 403 },
    );
  }
  if (
    !isCoreAdmin(user) &&
    body.role !== undefined &&
    nextRoleRow?.base_role === "chapter_coordinator" &&
    nextChapter !== user.chapterCode
  ) {
    return Response.json(
      { error: "Forbidden: coordinators can only be assigned to your own chapter." },
      { status: 403 },
    );
  }

  // When role or overrides are being changed, the resulting grant (template
  // capabilities layered with the new/preserved overrides) must stay within
  // the actor's own base role and capabilities for non-Core-Admins.
  if (body.role !== undefined || body.featureOverrides !== undefined) {
    const mergedCaps = {
      ...(nextRoleRow ? parseFeatureOverrides(nextRoleRow.capabilities_json) : {}),
      ...nextOverridesObj,
    };
    if (grantExceedsActor(user, gate.capabilities, nextRoleRow?.base_role ?? null, mergedCaps)) {
      return Response.json(
        {
          error:
            "Forbidden: role editors cannot assign roles above their own base role or capabilities.",
        },
        { status: 403 },
      );
    }
  }

  if (existing.id === user.id) {
    const nextRoleCaps = nextRoleRow ? parseFeatureOverrides(nextRoleRow.capabilities_json) : {};
    const keepsRolesAccess =
      nextOverridesObj.roles === true ||
      (nextOverridesObj.roles !== false && nextRoleCaps.roles === true);
    if (nextStatus !== "active" || !keepsRolesAccess) {
      return Response.json(
        { error: "Cannot suspend yourself or remove 'roles' permission from your own active account." },
        { status: 400 },
      );
    }
  }

  const roleChanged = body.role !== undefined && nextRole !== existing.role;

  await env.DB.prepare(
    `UPDATE users
     SET display_name = ?1, role = ?2, chapter_code = ?3, status = ?4, feature_overrides_json = ?5,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?6`,
  )
    .bind(nextDisplayName ?? existing.display_name, nextRole, nextChapter, nextStatus, nextOverridesJson, existing.id)
    .run();
  // One person, one name: a login-name edit carries to the public record.
  if (nextDisplayName !== null) await syncMemberFullName(env.DB, existing.id, nextDisplayName);

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "user.updated",
    targetType: "user",
    targetId: existing.id,
    metadata: {
      nextRole,
      nextChapter,
      nextStatus,
      displayName: nextDisplayName ?? existing.display_name,
      featureOverrides: nextOverridesJson,
      sendEmailNotification: body.sendEmailNotification !== false,
    },
  });

  // Role-change mail (invite category): only when the role slug actually
  // changed, and only when the caller didn't turn the notification toggle
  // off (default on). Best-effort like the invite send — never rolls back
  // the update.
  const sendEmailNotification = body.sendEmailNotification !== false;
  let roleEmailRes: EmailResult | null = null;
  if (roleChanged && sendEmailNotification) {
    roleEmailRes = await sendRosterEmail(
      env,
      user,
      url.origin,
      "role_change",
      { id: existing.id, email: existing.email, displayName: existing.display_name },
      nextRoleRow?.name ?? nextRole,
      nextRole,
      nextChapter,
      currentRoleRow?.name ?? existing.role,
    );
    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "user.role_change_emailed",
      targetType: "user",
      targetId: existing.id,
      metadata: {
        email: existing.email,
        previousRole: existing.role,
        role: nextRole,
        emailSent: roleEmailRes.ok,
        provider: roleEmailRes.provider,
      },
    });
  }

  const updated = await env.DB.prepare("SELECT * FROM users WHERE id = ?1")
    .bind(existing.id)
    .first<DbUser>();
  return Response.json({
    user: updated,
    emailSent: roleEmailRes?.ok ?? null,
    emailProvider: roleEmailRes?.provider ?? null,
    emailSkipped: roleChanged && !sendEmailNotification,
  });
};
