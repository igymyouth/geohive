import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { verifyFirebaseIdToken } from "../../../lib/firebase-jwt";
import { hasAllChapterScope, isCoreAdmin } from "../../../lib/rbac";
import { sendEmail } from "../../../lib/email";
import { writeAuditLog } from "../../../lib/audit";
import { escapeHtml } from "../../../lib/validation";
import {
  normalizeRequestFields,
  serializeAccessRequest,
  type AccessRequestBody,
  type AccessRequestRecord,
} from "../../../lib/access-requests";
import { canReviewChapter } from "../../../lib/leaders";

export const prerender = false;

const NO_STORE = { "cache-control": "no-store" };

/**
 * File a request for access. Needs a fresh Firebase ID token for a verified
 * email that is NOT on the roster yet; one open request per email (filing
 * again updates it). Chapter coordinators are notified by email.
 */
export const POST: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const body = (await request.json().catch(() => ({}))) as AccessRequestBody;
  const idToken = String(body.idToken ?? "").trim();
  if (!idToken) return Response.json({ error: "Sign in first." }, { status: 400, headers: NO_STORE });

  let claims;
  try {
    claims = await verifyFirebaseIdToken(idToken, env.FIREBASE_AUTH_PROJECT_ID || "igym-geohive");
  } catch {
    return Response.json({ error: "Your sign-in expired. Sign in again." }, { status: 401, headers: NO_STORE });
  }
  if (!claims.emailVerified) {
    return Response.json({ error: "Verify your email address first." }, { status: 403, headers: NO_STORE });
  }

  const fields = normalizeRequestFields(body);
  if (!fields.ok) return Response.json({ error: fields.error }, { status: 400, headers: NO_STORE });

  const onRoster = await env.DB.prepare("SELECT id FROM users WHERE lower(email) = lower(?1)")
    .bind(claims.email)
    .first<{ id: string }>();
  if (onRoster) {
    return Response.json({ error: "You already have a GeoHive account. Sign in instead." }, { status: 409, headers: NO_STORE });
  }
  const chapter = await env.DB.prepare("SELECT code, name FROM chapters WHERE code = ?1 AND published = 1")
    .bind(fields.chapterCode)
    .first<{ code: string; name: string }>();
  if (!chapter) return Response.json({ error: "Choose your chapter." }, { status: 400, headers: NO_STORE });
  if (fields.memberId) {
    const m = await env.DB.prepare("SELECT id FROM chapter_members WHERE id = ?1 AND chapter_code = ?2 AND user_id IS NULL")
      .bind(fields.memberId, chapter.code)
      .first<{ id: string }>();
    if (!m) return Response.json({ error: "That member is not available; pick again." }, { status: 400, headers: NO_STORE });
  }

  const open = await env.DB.prepare("SELECT id FROM access_requests WHERE lower(email) = lower(?1) AND status = 'pending'")
    .bind(claims.email)
    .first<{ id: string }>();
  let id = open?.id ?? "";
  if (id) {
    await env.DB.prepare(
      `UPDATE access_requests SET firebase_uid = ?1, full_name = ?2, chapter_code = ?3, member_id = ?4, message = ?5,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?6`,
    )
      .bind(claims.uid, fields.fullName, chapter.code, fields.memberId, fields.message, id)
      .run();
  } else {
    id = `acr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO access_requests (id, email, firebase_uid, full_name, chapter_code, member_id, message)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
      .bind(id, claims.email, claims.uid, fields.fullName, chapter.code, fields.memberId, fields.message)
      .run();

    // Tell the chapter's coordinators (best-effort; never blocks the request).
    const coords = await env.DB.prepare(
      // The chapter's coordinators plus the I-GYM-wide coordinator (no chapter).
      "SELECT email, display_name FROM users WHERE role = 'chapter_coordinator' AND (chapter_code = ?1 OR chapter_code IS NULL OR chapter_code = '') AND status = 'active' LIMIT 10",
    )
      .bind(chapter.code)
      .all<{ email: string; display_name: string }>();
    const reviewUrl = `${url.origin}/dashboard#reviews`;
    for (const c of coords.results ?? []) {
      await sendEmail(
        env,
        {
          to: c.email,
          toName: c.display_name,
          category: "transactional",
          subject: `${fields.fullName} asked to join GeoHive (${chapter.name})`,
          text:
            `${fields.fullName} (${claims.email}) asked for access to GeoHive as part of the ${chapter.name} chapter.\n\n` +
            (fields.message ? `Their note: ${fields.message}\n\n` : "") +
            `Review it in the Reviews section: ${reviewUrl}\n`,
          html:
            `<p><strong>${escapeHtml(fields.fullName)}</strong> (${escapeHtml(claims.email)}) asked for access to GeoHive ` +
            `as part of the ${escapeHtml(chapter.name)} chapter.</p>` +
            (fields.message ? `<p>Their note: ${escapeHtml(fields.message)}</p>` : "") +
            `<p><a href="${escapeHtml(reviewUrl)}">Review it in the Reviews section</a></p>`,
        },
        "transactional",
        { relatedType: "access_request", relatedId: id },
      ).catch(() => null);
    }
  }

  await writeAuditLog(env, {
    actorId: null,
    actorEmail: claims.email,
    action: open ? "access_request.updated" : "access_request.filed",
    targetType: "access_request",
    targetId: id,
    metadata: { chapterCode: chapter.code, memberId: fields.memberId },
  });
  return Response.json({ ok: true, id, chapterName: chapter.name }, { status: open ? 200 : 201, headers: NO_STORE });
};

/** Open requests for the reviewer's chapter (all chapters for core admins). */
export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  // Core Admins and the I-GYM-wide coordinator see every chapter's requests.
  const admin = hasAllChapterScope(user);
  if (!admin && !user.chapterCode) return Response.json({ requests: [] }, { headers: NO_STORE });
  const sql = `SELECT r.*, m.full_name AS member_name, m.role_title AS member_role, c.name AS chapter_name
               FROM access_requests r
               LEFT JOIN chapter_members m ON m.id = r.member_id
               LEFT JOIN chapters c ON c.code = r.chapter_code
               WHERE r.status = 'pending' ${admin ? "" : "AND r.chapter_code = ?1"}
               ORDER BY r.created_at ASC LIMIT 200`;
  const stmt = admin ? env.DB.prepare(sql) : env.DB.prepare(sql).bind(user.chapterCode);
  const rows = (await stmt.all<AccessRequestRecord & { member_name: string | null; member_role: string | null; chapter_name: string | null }>()).results ?? [];
  return Response.json(
    { requests: rows.filter((r) => canReviewChapter(user, r.chapter_code)).map(serializeAccessRequest) },
    { headers: NO_STORE },
  );
};
