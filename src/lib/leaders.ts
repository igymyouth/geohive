// Youth leader self-service: personal page edits that wait for coordinator
// review, small public image uploads without Media Library access, and the
// outreach planner (plan -> approval -> report -> published story).
import { buildMediaObjectKey, parseB2Config, putB2Object } from "./b2";
import { splitStory, storyImageLayouts, type PlanImage } from "./outreach-story";
import { buildMediaPublicUrl, recordMediaAsset } from "./media-server";
import { sanitizePublicUrl, syncUserDisplayNameFromMember, validateMemberLinks } from "./members";
import { canManageEvent } from "./rbac";
import { normalizeSlug } from "./validation";
import type {
  ChapterMemberRecord,
  GeoHiveEnv,
  OutreachPlanRecord,
  OutreachPlanStatus,
  SessionUser,
} from "./types";

/** Coordinators of the chapter and core admins approve pages and outreach. */
export function canReviewChapter(user: SessionUser, chapterCode: string | null): boolean {
  return canManageEvent(user, chapterCode);
}

// ---------------------------------------------------------------------------
// Personal page edits
// ---------------------------------------------------------------------------

export interface ProfileEdit {
  fullName: string;
  slug: string;
  institution: string;
  photoUrl: string;
  bio: string;
  bioMd: string;
  researchInterests: string;
  linksJson: string;
}

export interface ProfileEditBody {
  fullName?: string;
  slug?: string;
  institution?: string;
  photoUrl?: string;
  bio?: string;
  bioMd?: string;
  researchInterests?: string;
  linksJson?: unknown;
}

export function profileEditFromMember(m: ChapterMemberRecord): ProfileEdit {
  return {
    fullName: m.full_name,
    slug: m.slug || "",
    institution: m.institution,
    photoUrl: m.photo_url,
    bio: m.bio,
    bioMd: m.bio_md,
    researchInterests: m.research_interests,
    linksJson: m.links_json || "{}",
  };
}

/** Merge a request body over a base edit (the pending one if any, else live). */
export function buildProfileEdit(
  base: ProfileEdit,
  body: ProfileEditBody,
): { ok: true; edit: ProfileEdit } | { ok: false; error: string } {
  const edit = { ...base };
  if (body.fullName !== undefined) {
    const fullName = String(body.fullName).trim();
    if (fullName.length < 2 || fullName.length > 120) {
      return { ok: false, error: "Member full name must be 2–120 characters." };
    }
    edit.fullName = fullName;
  }
  if (body.slug !== undefined) {
    const slug = normalizeSlug(String(body.slug));
    if (!slug || slug.length < 2) return { ok: false, error: "Profile slug must be at least 2 characters." };
    edit.slug = slug;
  }
  if (body.institution !== undefined) edit.institution = String(body.institution).trim().slice(0, 160);
  if (body.photoUrl !== undefined) edit.photoUrl = sanitizePublicUrl(String(body.photoUrl), true);
  if (body.bio !== undefined) edit.bio = String(body.bio).trim().slice(0, 1000);
  if (body.bioMd !== undefined) edit.bioMd = String(body.bioMd).trim().slice(0, 12000);
  if (body.researchInterests !== undefined) {
    edit.researchInterests = String(body.researchInterests).trim().slice(0, 300);
  }
  if (body.linksJson !== undefined) {
    const check = validateMemberLinks(body.linksJson);
    if (!check.ok) return { ok: false, error: check.error };
    edit.linksJson = check.json;
  }
  return { ok: true, edit };
}

/** Pending edits stored before names were editable have no fullName; fall
 * back to the live name so approving one never blanks it. */
export function parsePendingProfile(
  raw: string | null | undefined,
  fallbackFullName = "",
): ProfileEdit | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<ProfileEdit>;
    if (!v || typeof v !== "object") return null;
    return {
      fullName: String(v.fullName ?? "") || fallbackFullName,
      slug: String(v.slug ?? ""),
      institution: String(v.institution ?? ""),
      photoUrl: String(v.photoUrl ?? ""),
      bio: String(v.bio ?? ""),
      bioMd: String(v.bioMd ?? ""),
      researchInterests: String(v.researchInterests ?? ""),
      linksJson: String(v.linksJson ?? "{}"),
    };
  } catch {
    return null;
  }
}

export async function isMemberSlugTaken(db: D1Database, slug: string, exceptId: string): Promise<boolean> {
  const dupe = await db
    .prepare("SELECT id FROM chapter_members WHERE slug = ?1 AND id != ?2 LIMIT 1")
    .bind(slug, exceptId)
    .first<{ id: string }>();
  return Boolean(dupe);
}

/** Write an edit to the live (public) columns and clear any pending review. */
export async function applyProfileEdit(
  db: D1Database,
  memberId: string,
  edit: ProfileEdit,
  actorId: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE chapter_members
       SET full_name = ?1, slug = ?2, institution = ?3, photo_url = ?4, bio = ?5,
           bio_md = ?6, research_interests = ?7, links_json = ?8,
           pending_json = NULL, pending_submitted_at = NULL, review_note = '',
           updated_by = ?9, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?10`,
    )
    .bind(
      edit.fullName,
      edit.slug,
      edit.institution,
      edit.photoUrl,
      edit.bio,
      edit.bioMd,
      edit.researchInterests,
      edit.linksJson,
      actorId,
      memberId,
    )
    .run();
  // The linked login name follows the published directory name, so GeoHive
  // and the public page never show two different names for one person.
  await syncUserDisplayNameFromMember(db, memberId);
}

export function memberPagePurgeUrls(...slugs: Array<string | null | undefined>): string[] {
  const urls: string[] = [];
  for (const s of new Set(slugs.filter((x): x is string => Boolean(x)))) {
    urls.push(`https://i-gymyouth.org/members/${s}`, `https://i-gymyouth.org/members/${s}/`);
  }
  return urls;
}

export async function getLinkedMember(db: D1Database, userId: string): Promise<ChapterMemberRecord | null> {
  return (
    (await db
      .prepare("SELECT * FROM chapter_members WHERE user_id = ?1 LIMIT 1")
      .bind(userId)
      .first<ChapterMemberRecord>()) ?? null
  );
}

// ---------------------------------------------------------------------------
// Self-service image upload (portraits, outreach photos)
// ---------------------------------------------------------------------------

/** Images are resized in the browser first; this cap stays well inside the
 * worker -> B2 path that fails above ~500 KB-1 MB on large streams. */
export const SELF_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
const SELF_UPLOAD_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function readSelfServiceImage(
  request: Request,
): Promise<{ ok: true; bytes: Uint8Array; contentType: string } | { ok: false; status: number; error: string }> {
  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!SELF_UPLOAD_MIMES.has(contentType)) {
    return { ok: false, status: 400, error: "Upload a JPEG, PNG or WebP image." };
  }
  const declared = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > SELF_UPLOAD_MAX_BYTES) {
    return { ok: false, status: 413, error: "Image must be 2 MB or smaller." };
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0) return { ok: false, status: 400, error: "Empty image." };
  if (bytes.byteLength > SELF_UPLOAD_MAX_BYTES) {
    return { ok: false, status: 413, error: "Image must be 2 MB or smaller." };
  }
  return { ok: true, bytes, contentType };
}

/** Store a public image in B2 under the member's chapter and record it in
 * media_assets (without a row the public proxy 404s). */
export async function storeSelfServiceImage(
  env: GeoHiveEnv,
  user: SessionUser,
  params: { chapterCode: string; filename: string; contentType: string; bytes: Uint8Array; demo?: boolean },
): Promise<{ ok: true; url: string } | { ok: false; status: number; error: string }> {
  // Demo copies (isDemoMode, checked by the caller) keep uploads in their own
  // KV store instead of the live B2 bucket.
  if (params.demo) return storeDemoImage(env, params.contentType, params.bytes);
  if (!parseB2Config(env)) return { ok: false, status: 503, error: "Backblaze B2 is not configured." };
  const ext = params.contentType === "image/png" ? "png" : params.contentType === "image/webp" ? "webp" : "jpg";
  const filename = `${normalizeSlug(params.filename) || "image"}.${ext}`;
  const objectKey = buildMediaObjectKey({ visibility: "public", chapterCode: params.chapterCode, filename });
  let put: Awaited<ReturnType<typeof putB2Object>>;
  try {
    put = await putB2Object(env, {
      objectKey,
      contentType: params.contentType,
      contentLength: params.bytes.byteLength,
      body: params.bytes,
    });
  } catch {
    return { ok: false, status: 502, error: "Storage upload failed." };
  }
  if (!put.ok) return { ok: false, status: 502, error: "Storage upload failed." };
  await recordMediaAsset(env, user, {
    objectKey,
    filename,
    contentType: params.contentType,
    bytes: params.bytes.byteLength,
    visibility: "public",
    chapterCode: params.chapterCode,
  });
  return { ok: true, url: buildMediaPublicUrl(objectKey) };
}

/** Demo only: keep an uploaded image in the demo Worker's KV namespace. */
async function storeDemoImage(
  env: GeoHiveEnv,
  contentType: string,
  bytes: Uint8Array,
): Promise<{ ok: true; url: string } | { ok: false; status: number; error: string }> {
  const kv = (env as unknown as { SESSION?: KVNamespace }).SESSION;
  if (!kv) return { ok: false, status: 503, error: "Photo storage isn't available in this demo." };
  const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  const key = `${crypto.randomUUID().replace(/-/g, "")}.${ext}`;
  await kv.put(`demo-media/${key}`, bytes, { metadata: { contentType }, expirationTtl: 60 * 60 * 24 * 30 });
  return { ok: true, url: `/api/demo/media/u/${key}` };
}

// ---------------------------------------------------------------------------
// Outreach planner
// ---------------------------------------------------------------------------

export const PLAN_EDITABLE: ReadonlySet<OutreachPlanStatus> = new Set(["draft", "changes_requested"]);
export const REPORT_EDITABLE: ReadonlySet<OutreachPlanStatus> = new Set(["approved"]);
export const MAX_PLAN_IMAGES = 24;

export type { PlanImage };

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export interface PlanFieldsBody {
  title?: string;
  startsOn?: string;
  place?: string;
  venue?: string;
  audience?: string;
  expectedReach?: number;
  goals?: string;
  team?: string;
  needs?: string;
}

export interface PlanFields {
  title: string;
  starts_on: string;
  place: string;
  venue: string;
  audience: string;
  expected_reach: number;
  goals: string;
  team: string;
  needs: string;
}

function clampInt(v: unknown, max: number): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
}

export function buildPlanFields(
  base: PlanFields,
  body: PlanFieldsBody,
): { ok: true; fields: PlanFields } | { ok: false; error: string } {
  const f = { ...base };
  if (body.title !== undefined) f.title = String(body.title).trim().slice(0, 140);
  if (body.startsOn !== undefined) f.starts_on = String(body.startsOn).trim();
  if (body.place !== undefined) f.place = String(body.place).trim().slice(0, 120);
  if (body.venue !== undefined) f.venue = String(body.venue).trim().slice(0, 200);
  if (body.audience !== undefined) f.audience = String(body.audience).trim().slice(0, 300);
  if (body.expectedReach !== undefined) f.expected_reach = clampInt(body.expectedReach, 1_000_000);
  if (body.goals !== undefined) f.goals = String(body.goals).trim().slice(0, 3000);
  if (body.team !== undefined) f.team = String(body.team).trim().slice(0, 1000);
  if (body.needs !== undefined) f.needs = String(body.needs).trim().slice(0, 2000);
  if (f.title.length < 3) return { ok: false, error: "Give the outreach a title (at least 3 characters)." };
  if (!isIsoDate(f.starts_on)) return { ok: false, error: "Date must be YYYY-MM-DD." };
  return { ok: true, fields: f };
}

/** Plans must be complete enough for a coordinator to judge before submission. */
export function planSubmitProblem(p: PlanFields): string | null {
  if (!p.place) return "Add the town or city before submitting.";
  if (!p.audience) return "Describe the audience before submitting.";
  if (p.goals.length < 20) return "Describe the goals (at least a sentence) before submitting.";
  return null;
}

export function parsePlanImages(raw: string | null | undefined): PlanImage[] {
  try {
    const arr = JSON.parse(raw || "[]");
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => x && typeof x === "object" && typeof x.url === "string")
      .map((x) => ({
        url: sanitizePublicUrl(String(x.url), true),
        alt: String(x.alt ?? "").slice(0, 200),
        caption: String(x.caption ?? "").slice(0, 300),
      }))
      .filter((x) => x.url)
      .slice(0, MAX_PLAN_IMAGES);
  } catch {
    return [];
  }
}

/** Accept caption/alt edits and reordering/removal of already-uploaded images
 * only: new URLs must come through the upload endpoint. */
export function reconcilePlanImages(current: PlanImage[], incoming: unknown): PlanImage[] | null {
  if (!Array.isArray(incoming)) return null;
  const known = new Map(current.map((i) => [i.url, i]));
  const out: PlanImage[] = [];
  for (const raw of incoming.slice(0, MAX_PLAN_IMAGES)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const base = known.get(String(r.url ?? ""));
    if (!base) continue;
    out.push({
      url: base.url,
      alt: String(r.alt ?? base.alt).trim().slice(0, 200),
      caption: String(r.caption ?? base.caption).trim().slice(0, 300),
    });
  }
  return out;
}

export function serializePlan(row: OutreachPlanRecord & { leader_name?: string | null; leader_slug?: string | null }) {
  return {
    id: row.id,
    chapterCode: row.chapter_code,
    leaderMemberId: row.leader_member_id,
    leaderName: row.leader_name ?? null,
    leaderSlug: row.leader_slug ?? null,
    title: row.title,
    startsOn: row.starts_on,
    place: row.place,
    venue: row.venue,
    audience: row.audience,
    expectedReach: row.expected_reach,
    goals: row.goals,
    team: row.team,
    needs: row.needs,
    status: row.status,
    reviewNote: row.review_note,
    reviewedAt: row.reviewed_at,
    reportMd: row.report_md,
    actualReach: row.actual_reach,
    images: parsePlanImages(row.images_json),
    outreachItemId: row.outreach_item_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function formatPlanDate(isoDate: string): string {
  if (!isIsoDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function firstParagraph(md: string, max: number): string {
  const para = md
    .split(/\n\s*\n/)
    .map((p) => p.replace(/[#*_>`]/g, "").replace(/\s+/g, " ").trim())
    .find(Boolean) || "";
  return para.length > max ? `${para.slice(0, max - 1).trimEnd()}…` : para;
}

/** Turn an approved plan's report into a published outreach story. */
export async function publishPlanAsStory(
  env: GeoHiveEnv,
  plan: OutreachPlanRecord,
  leader: Pick<ChapterMemberRecord, "id" | "full_name" | "role_title"> | null,
  chapterName: string,
  actorId: string,
): Promise<{ id: string; slug: string }> {
  const base = normalizeSlug(`${plan.title}-${plan.starts_on.slice(0, 7)}`).slice(0, 70) || "outreach";
  let slug = base;
  for (let i = 2; i < 50; i++) {
    const taken = await env.DB.prepare("SELECT id FROM outreach_items WHERE slug = ?1").bind(slug).first();
    if (!taken) break;
    slug = `${base}-${i}`;
  }
  // Same layout the leader saw in the preview (see outreach-story.ts).
  const images = storyImageLayouts(parsePlanImages(plan.images_json)).map((img) => ({
    url: img.url,
    layout: img.layout,
    alt: img.alt || plan.title,
    caption: img.caption,
  }));
  const facts: Array<{ label: string; value: string }> = [];
  if (plan.place) facts.push({ label: "Where", value: plan.place });
  facts.push({ label: "When", value: formatPlanDate(plan.starts_on) });
  if (plan.audience) facts.push({ label: "Audience", value: plan.audience });
  if (plan.actual_reach > 0) facts.push({ label: "People reached", value: String(plan.actual_reach) });
  if (plan.team) facts.push({ label: "Team", value: plan.team });

  // First paragraph = summary (lede); the rest is the story body, so the
  // summary is not printed twice on the public page.
  const story = splitStory(plan.report_md);
  const summary = firstParagraph(plan.report_md, 300);
  const body = story.paragraphs.join("\n\n");
  const id = `out_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await env.DB.prepare(
    `INSERT INTO outreach_items (
       id, slug, chapter_code, title, summary, date_label, event_url,
       kicker, byline_text, byline_name, lede, body_md,
       steps_json, facts_json, acknowledgements_json, afterword, closing, images_json,
       sort_order, published, updated_by, leader_member_id
     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, '', ?7, ?8, ?9, ?10, ?11, '[]', ?12, '[]', '', '', ?13, 0, 1, ?14, ?15)`,
  )
    .bind(
      id,
      slug,
      plan.chapter_code,
      plan.title,
      summary,
      formatPlanDate(plan.starts_on),
      [chapterName, plan.place].filter(Boolean).join(" · "),
      leader ? "An I-GYM outreach led by" : "",
      leader ? `${leader.role_title || "Youth Leader"} ${leader.full_name}` : "",
      story.summary || summary,
      body,
      JSON.stringify(facts),
      JSON.stringify(images),
      actorId,
      leader?.id ?? null,
    )
    .run();
  return { id, slug };
}

export const PLAN_SELECT = `SELECT p.*, m.full_name AS leader_name, m.slug AS leader_slug
  FROM outreach_plans p LEFT JOIN chapter_members m ON m.id = p.leader_member_id`;

export type PlanRow = OutreachPlanRecord & { leader_name?: string | null; leader_slug?: string | null };

/** Load a plan with the caller's relationship to it (leader/creator or reviewer). */
export async function loadPlanAccess(
  db: D1Database,
  user: SessionUser,
  id: string,
): Promise<{ plan: PlanRow; isOwner: boolean; isReviewer: boolean } | null> {
  const plan = await db.prepare(`${PLAN_SELECT} WHERE p.id = ?1`).bind(id).first<PlanRow>();
  if (!plan) return null;
  let isOwner = plan.created_by === user.id;
  if (!isOwner && plan.leader_member_id) {
    const m = await getLinkedMember(db, user.id);
    isOwner = m?.id === plan.leader_member_id;
  }
  return { plan, isOwner, isReviewer: canReviewChapter(user, plan.chapter_code) };
}
