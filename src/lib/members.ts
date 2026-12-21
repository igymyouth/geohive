import type { SessionUser } from "./types";
import { normalizeChapterCode, normalizeSlug } from "./validation";

export type MemberLinks = Partial<Record<"website" | "orcid" | "linkedin" | "github", string>>;

const ALLOWED_LINK_KEYS = new Set(["website", "orcid", "linkedin", "github"]);

export function sanitizePublicUrl(raw: string | null | undefined, allowRelativeMedia = false): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  // Reject backslashes, control characters, and interior whitespace:
  // browsers strip/ignore some of these inside schemes.
  if (/[\u0000-\u001f\u007f\s\\]/.test(trimmed)) return "";
  if (allowRelativeMedia && (trimmed.startsWith("/api/media/public/") || trimmed.startsWith("/"))) {
    return trimmed.startsWith("//") ? "" : trimmed.slice(0, 500);
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol === "https:" || u.protocol === "http:") {
      return u.toString().slice(0, 500);
    }
  } catch {
    // Reject malformed URLs
  }
  return "";
}

export function validateMemberLinks(raw: unknown): { ok: true; json: string; links: MemberLinks } | { ok: false; error: string } {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, json: "{}", links: {} };
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: "linksJson must be a valid JSON object." };
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, error: "links must be a plain object." };
  }

  const out: MemberLinks = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = k.trim().toLowerCase();
    if (!ALLOWED_LINK_KEYS.has(key)) continue;
    const rawVal = String(v ?? "").trim();
    if (!rawVal) continue;
    const clean = sanitizePublicUrl(rawVal, false);
    if (!clean) {
      return { ok: false, error: `Invalid ${key} URL: must start with http:// or https://.` };
    }
    out[key as keyof MemberLinks] = clean;
  }
  return { ok: true, json: JSON.stringify(out), links: out };
}

export function parseMemberLinksSafe(raw: string | null | undefined): MemberLinks {
  const res = validateMemberLinks(raw || "{}");
  return res.ok ? res.links : {};
}

export function buildUniqueMemberSlug(
  chapterCode: string | null | undefined,
  fullName: string,
  takenSlugs: Set<string>,
): string {
  const chap = normalizeChapterCode(chapterCode);
  const nameSlug = normalizeSlug(fullName) || "member";
  const base = (chap ? `${chap}-${nameSlug}` : nameSlug).slice(0, 72);

  if (!takenSlugs.has(base)) {
    takenSlugs.add(base);
    return base;
  }

  let suffix = 2;
  while (takenSlugs.has(`${base.slice(0, 64)}-${suffix}`)) {
    suffix += 1;
  }
  const unique = `${base.slice(0, 64)}-${suffix}`;
  takenSlugs.add(unique);
  return unique;
}

export function buildDeterministicMemberId(slug: string, takenIds: Set<string>): string {
  const clean = slug.replace(/[^a-z0-9-]+/g, "-").slice(0, 48) || "member";
  const base = `mem_${clean}`;
  if (!takenIds.has(base)) {
    takenIds.add(base);
    return base;
  }
  let suffix = 2;
  while (takenIds.has(`${base}_${suffix}`)) {
    suffix += 1;
  }
  const unique = `${base}_${suffix}`;
  takenIds.add(unique);
  return unique;
}

export async function findMatchingUserIdForMember(
  db: D1Database,
  params: { contact?: string | null; fullName: string; chapterCode: string },
): Promise<string | null> {
  const emailCandidate = (params.contact || "").trim().toLowerCase();
  if (emailCandidate.includes("@")) {
    const byEmail = await db
      .prepare("SELECT id FROM users WHERE lower(email) = ?1 AND status != 'suspended' LIMIT 1")
      .bind(emailCandidate)
      .first<{ id: string }>();
    if (byEmail?.id) return byEmail.id;
  }

  const nameNorm = params.fullName.trim().toLowerCase();
  const chap = params.chapterCode.trim().toLowerCase();
  if (!nameNorm || !chap) return null;

  const byName = await db
    .prepare(
      `SELECT id FROM users
       WHERE lower(trim(display_name)) = ?1
         AND lower(COALESCE(chapter_code, '')) = ?2
         AND status != 'suspended'
       LIMIT 2`,
    )
    .bind(nameNorm, chap)
    .all<{ id: string }>();

  const rows = byName.results ?? [];
  return rows.length === 1 ? rows[0].id : null;
}

/**
 * One person, one name: a linked login (`users.display_name`, shown inside
 * GeoHive) and its directory record (`chapter_members.full_name`, shown
 * publicly) are separate columns but must never disagree. The directory
 * name is the curated one (coordinator-reviewed when a leader proposes it),
 * so by default the login name follows it; the explicit reverse sync is for
 * admin login-name edits. Every helper is a no-op when the names already
 * match, and blank names never overwrite.
 */
export async function syncUserDisplayName(
  db: D1Database,
  userId: string,
  fullName: string,
): Promise<void> {
  const name = fullName.trim();
  if (!name) return;
  await db
    .prepare(
      `UPDATE users
       SET display_name = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?2 AND display_name != ?1`,
    )
    .bind(name, userId)
    .run();
}

/** Same, deriving the name from the member record (link/correlation paths). */
export async function syncUserDisplayNameFromMember(db: D1Database, memberId: string): Promise<void> {
  await db
    .prepare(
      `UPDATE users
       SET display_name = (SELECT full_name FROM chapter_members WHERE id = ?1),
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = (SELECT user_id FROM chapter_members WHERE id = ?1)
         AND display_name != (SELECT full_name FROM chapter_members WHERE id = ?1)`,
    )
    .bind(memberId)
    .run();
}

/** Reverse direction (admin login-name edit): the public name follows. */
export async function syncMemberFullName(db: D1Database, userId: string, fullName: string): Promise<void> {
  const name = fullName.trim();
  if (!name) return;
  await db
    .prepare(
      `UPDATE chapter_members
       SET full_name = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE user_id = ?2 AND full_name != ?1`,
    )
    .bind(name, userId)
    .run();
}

export async function correlateUserWithChapterMembers(
  db: D1Database,
  user: Pick<SessionUser, "id" | "email" | "displayName" | "chapterCode">,
): Promise<string | null> {
  const already = await db
    .prepare("SELECT id FROM chapter_members WHERE user_id = ?1 LIMIT 1")
    .bind(user.id)
    .first<{ id: string }>();
  if (already?.id) {
    // Self-heal: a linked pair whose names drifted (e.g. Firebase filled an
    // empty login name at sign-in) realigns to the directory name.
    await syncUserDisplayNameFromMember(db, already.id).catch(() => null);
    return already.id;
  }

  const emailLower = user.email.trim().toLowerCase();
  if (emailLower) {
    const byEmail = await db
      .prepare("SELECT id FROM chapter_members WHERE user_id IS NULL AND lower(trim(contact)) = ?1 LIMIT 2")
      .bind(emailLower)
      .all<{ id: string }>();
    const rows = byEmail.results ?? [];
    if (rows.length === 1) {
      await db.prepare("UPDATE chapter_members SET user_id = ?1 WHERE id = ?2").bind(user.id, rows[0].id).run();
      await syncUserDisplayNameFromMember(db, rows[0].id).catch(() => null);
      return rows[0].id;
    }
  }

  const nameLower = user.displayName.trim().toLowerCase();
  const chapLower = (user.chapterCode || "").trim().toLowerCase();
  if (nameLower && chapLower) {
    const byName = await db
      .prepare(
        "SELECT id FROM chapter_members WHERE user_id IS NULL AND lower(trim(full_name)) = ?1 AND lower(chapter_code) = ?2 LIMIT 2",
      )
      .bind(nameLower, chapLower)
      .all<{ id: string }>();
    const rows = byName.results ?? [];
    if (rows.length === 1) {
      await db.prepare("UPDATE chapter_members SET user_id = ?1 WHERE id = ?2").bind(user.id, rows[0].id).run();
      await syncUserDisplayNameFromMember(db, rows[0].id).catch(() => null);
      return rows[0].id;
    }
  }

  return null;
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function chapterFlagUrl(code?: string | null): string {
  const clean = (code || "").trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(clean)) return "";
  return `https://cdn.jsdelivr.net/gh/lipis/flag-icons@7.2.3/flags/4x3/${clean}.svg`;
}
