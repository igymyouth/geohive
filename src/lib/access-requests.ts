import { buildDeterministicMemberId, buildUniqueMemberSlug, syncUserDisplayNameFromMember } from "./members";
import type { GeoHiveEnv, SessionUser } from "./types";

export type AccessRequestStatus = "pending" | "approved" | "declined";

export interface AccessRequestRecord {
  id: string;
  email: string;
  firebase_uid: string;
  full_name: string;
  chapter_code: string;
  member_id: string | null;
  message: string;
  status: AccessRequestStatus;
  review_note: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AccessRequestBody {
  idToken?: string;
  fullName?: string;
  chapterCode?: string;
  memberId?: string | null;
  message?: string;
}

export function normalizeRequestFields(body: AccessRequestBody):
  | { ok: true; fullName: string; chapterCode: string; memberId: string | null; message: string }
  | { ok: false; error: string } {
  const fullName = String(body.fullName ?? "").replace(/\s+/g, " ").trim();
  if (fullName.length < 2 || fullName.length > 100) return { ok: false, error: "Enter your full name." };
  const chapterCode = String(body.chapterCode ?? "").trim().toLowerCase();
  if (!/^[a-z]{2,8}$/.test(chapterCode)) return { ok: false, error: "Choose your chapter." };
  const memberIdRaw = body.memberId == null ? "" : String(body.memberId).trim();
  const memberId = memberIdRaw && memberIdRaw !== "new" ? memberIdRaw.slice(0, 80) : null;
  const message = String(body.message ?? "").trim().slice(0, 500);
  return { ok: true, fullName, chapterCode, memberId, message };
}

/** Chapter member records nobody has claimed yet (published, no account). */
export async function listClaimableMembers(db: D1Database, chapterCode: string) {
  const rows = await db
    .prepare(
      `SELECT id, full_name, role_title FROM chapter_members
       WHERE chapter_code = ?1 AND user_id IS NULL AND published = 1
       ORDER BY is_lead DESC, sort_order ASC, full_name ASC LIMIT 300`,
    )
    .bind(chapterCode)
    .all<{ id: string; full_name: string; role_title: string }>();
  return (rows.results ?? []).map((r) => ({ id: r.id, fullName: r.full_name, roleTitle: r.role_title }));
}

export function serializeAccessRequest(
  r: AccessRequestRecord & { member_name?: string | null; member_role?: string | null; chapter_name?: string | null },
) {
  return {
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    chapterCode: r.chapter_code,
    chapterName: r.chapter_name ?? null,
    memberId: r.member_id,
    memberName: r.member_name ?? null,
    memberRole: r.member_role ?? null,
    message: r.message,
    status: r.status,
    reviewNote: r.review_note,
    createdAt: r.created_at,
  };
}

/**
 * Approve: create (or reuse) a basic `member` account in the request's
 * chapter and link it to a chapter member record, creating an unpublished
 * record when the person is new. Never grants more than the member role.
 */
export async function approveAccessRequest(
  env: GeoHiveEnv,
  req: AccessRequestRecord,
  actor: SessionUser,
  opts: { memberId: string | null; roleTitle: string },
): Promise<
  | { ok: true; userId: string; memberId: string; createdUser: boolean; createdMember: boolean }
  | { ok: false; status: number; error: string }
> {
  const db = env.DB;
  const existingUser = await db
    .prepare("SELECT id, status FROM users WHERE lower(email) = lower(?1)")
    .bind(req.email)
    .first<{ id: string; status: string }>();
  if (existingUser?.status === "suspended") {
    return { ok: false, status: 409, error: "That email belongs to a suspended account." };
  }

  let memberId = opts.memberId;
  if (memberId) {
    const m = await db
      .prepare("SELECT id, chapter_code, user_id FROM chapter_members WHERE id = ?1")
      .bind(memberId)
      .first<{ id: string; chapter_code: string; user_id: string | null }>();
    if (!m || m.chapter_code !== req.chapter_code) {
      return { ok: false, status: 400, error: "That member record is not in this chapter." };
    }
    if (m.user_id && m.user_id !== existingUser?.id) {
      return { ok: false, status: 409, error: "That member record is already linked to another account." };
    }
  }

  let userId = existingUser?.id ?? "";
  let createdUser = false;
  if (!userId) {
    userId = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await db
      .prepare(
        // Pin the Firebase UID that filed the request, so only that sign-in
        // can activate the account.
        `INSERT INTO users (id, email, display_name, role, chapter_code, status, feature_overrides_json, firebase_uid)
         VALUES (?1, ?2, ?3, 'member', ?4, 'invited', '{}', ?5)`,
      )
      .bind(userId, req.email, req.full_name, req.chapter_code, req.firebase_uid)
      .run();
    createdUser = true;
  }

  let createdMember = false;
  if (!memberId) {
    const taken = await db.prepare("SELECT id, slug FROM chapter_members").all<{ id: string; slug: string | null }>();
    const takenIds = new Set((taken.results ?? []).map((r) => r.id));
    const takenSlugs = new Set((taken.results ?? []).map((r) => (r.slug || "").trim()).filter(Boolean));
    const slug = buildUniqueMemberSlug(req.chapter_code, req.full_name, takenSlugs);
    memberId = buildDeterministicMemberId(slug, takenIds);
    // Unpublished until the coordinator publishes it from the Members Sheet.
    await db
      .prepare(
        `INSERT INTO chapter_members (id, chapter_code, full_name, role_title, contact, slug, user_id, published, updated_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8)`,
      )
      .bind(memberId, req.chapter_code, req.full_name, opts.roleTitle, req.email, slug, userId, actor.id)
      .run();
    createdMember = true;
  } else {
    await db
      .prepare(
        `UPDATE chapter_members SET user_id = ?1, contact = CASE WHEN trim(contact) = '' THEN ?2 ELSE contact END,
           updated_by = ?3, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?4`,
      )
      .bind(userId, req.email, actor.id, memberId)
      .run();
  }

  // The login name follows the member record's name (identical when the
  // record was just created from the request; aligning when an existing
  // unclaimed entry was chosen).
  await syncUserDisplayNameFromMember(db, memberId);

  await db
    .prepare(
      `UPDATE access_requests SET status = 'approved', member_id = ?1, user_id = ?2, reviewed_by = ?3,
         reviewed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?4`,
    )
    .bind(memberId, userId, actor.id, req.id)
    .run();

  return { ok: true, userId, memberId, createdUser, createdMember };
}
