import { escapeCsvCell } from "./members";
import type { ChapterMemberRecord } from "./types";

/** One inline-edited row of the Members Sheet (snake_case draft patch). */
export interface DraftRowPatch {
  full_name?: string;
  role_title?: string;
  institution?: string;
  contact?: string;
  slug?: string;
  user_id?: string | null;
  sort_order?: number;
  is_lead?: number;
  published?: number;
}

export interface MemberSheetFilters {
  search: string;
  chapterFilter: string;
  leadsOnly: boolean;
}

/** Members Sheet row filtering (extracted from ChaptersPanel). */
export function filterChapterMembers(
  members: ChapterMemberRecord[],
  filters: MemberSheetFilters,
  countryNameByCode: Map<string, string>,
): ChapterMemberRecord[] {
  const q = filters.search.trim().toLowerCase();
  return members.filter((m) => {
    if (filters.chapterFilter && m.chapter_code.toLowerCase() !== filters.chapterFilter.toLowerCase()) {
      return false;
    }
    if (filters.leadsOnly && m.is_lead !== 1) return false;
    if (!q) return true;
    const countryName = (countryNameByCode.get(m.chapter_code.toLowerCase()) || "").toLowerCase();
    return (
      m.full_name.toLowerCase().includes(q) ||
      m.role_title.toLowerCase().includes(q) ||
      m.institution.toLowerCase().includes(q) ||
      m.contact.toLowerCase().includes(q) ||
      (m.slug || "").toLowerCase().includes(q) ||
      m.chapter_code.toLowerCase().includes(q) ||
      countryName.includes(q)
    );
  });
}

/** camelCase PATCH body for one inline sheet row save (without the row id). */
export function buildSheetRowPatchBody(patch: DraftRowPatch, isCoreAdmin: boolean): Record<string, unknown> {
  return {
    ...(patch.full_name !== undefined ? { fullName: patch.full_name } : {}),
    ...(patch.role_title !== undefined ? { roleTitle: patch.role_title } : {}),
    ...(patch.institution !== undefined ? { institution: patch.institution } : {}),
    ...(patch.contact !== undefined ? { contact: patch.contact } : {}),
    ...(patch.slug !== undefined ? { slug: patch.slug } : {}),
    ...(patch.sort_order !== undefined ? { sortOrder: patch.sort_order } : {}),
    ...(patch.is_lead !== undefined ? { isLead: patch.is_lead === 1 } : {}),
    ...(patch.published !== undefined ? { published: patch.published === 1 } : {}),
    ...(isCoreAdmin && patch.user_id !== undefined ? { userId: patch.user_id } : {}),
  };
}

export interface MemberFormValues {
  chapterCode: string;
  fullName: string;
  roleTitle: string;
  slug: string;
  userId: string;
  institution: string;
  bio: string;
  contact: string;
  sortOrder: string;
  isLead: boolean;
  published: boolean;
}

export function emptyMemberFormValues(defaultChapterCode: string): MemberFormValues {
  return {
    chapterCode: defaultChapterCode,
    fullName: "",
    roleTitle: "Youth Leader",
    slug: "",
    userId: "",
    institution: "",
    bio: "",
    contact: "",
    sortOrder: "0",
    isLead: false,
    published: true,
  };
}

export function memberFormValuesFromRecord(m: ChapterMemberRecord): MemberFormValues {
  return {
    chapterCode: m.chapter_code,
    fullName: m.full_name,
    roleTitle: m.role_title,
    slug: m.slug || "",
    userId: m.user_id || "",
    institution: m.institution || "",
    bio: m.bio || "",
    contact: m.contact || "",
    sortOrder: String(m.sort_order ?? 0),
    isLead: m.is_lead === 1,
    published: m.published === 1,
  };
}

/** camelCase POST/PATCH body for the full member form (id only when editing). */
export function buildMemberUpsertBody(
  values: MemberFormValues,
  opts: { editingId: string | null; isCoreAdmin: boolean },
): Record<string, unknown> {
  return {
    ...(opts.editingId ? { id: opts.editingId } : {}),
    fullName: values.fullName,
    roleTitle: values.roleTitle,
    slug: values.slug || undefined,
    ...(opts.isCoreAdmin ? { userId: values.userId || null } : {}),
    institution: values.institution,
    bio: values.bio,
    contact: values.contact,
    sortOrder: Number(values.sortOrder) || 0,
    isLead: values.isLead,
    published: values.published,
  };
}

// Pure CSV import/export helpers for the Members Sheet, extracted from
// ChaptersPanel so they can be unit-tested without rendering.

export function buildMembersCsv(
  members: ChapterMemberRecord[],
  countryNameByCode: Map<string, string>,
): string {
  const headers = [
    "id",
    "country",
    "chapter_code",
    "full_name",
    "role_title",
    "institution",
    "contact",
    "slug",
    "user_id",
    "is_lead",
    "published",
    "sort_order",
    "bio",
  ];
  const rows = members.map((m) =>
    [
      m.id,
      countryNameByCode.get(m.chapter_code.toLowerCase()) || m.chapter_code.toUpperCase(),
      m.chapter_code,
      m.full_name,
      m.role_title,
      m.institution,
      m.contact,
      m.slug || "",
      m.user_id || "",
      m.is_lead,
      m.published,
      m.sort_order,
      m.bio,
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return [headers.join(","), ...rows].join("\r\n");
}

export interface ParsedBulkMemberLine {
  chapterCode: string;
  fullName: string;
  roleTitle: string;
  contact: string;
  institution: string;
  isLead: boolean;
}

/**
 * Parse one bulk-import line: `chapter_code, full_name, role_title, email,
 * institution, lead(true/false)` as CSV or TSV. Returns null for rows that
 * cannot be imported (no chapter code or a too-short name).
 */
export function parseBulkMemberLine(
  line: string,
  fallbackChapterCode: string,
): ParsedBulkMemberLine | null {
  const cols = line.includes("\t")
    ? line.split("\t").map((s) => s.trim())
    : line.split(",").map((s) => s.trim());
  const chapterCode = (cols[0] || fallbackChapterCode).toLowerCase();
  const fullName = cols[1] || "";
  if (!chapterCode || fullName.length < 2) return null;
  return {
    chapterCode,
    fullName,
    roleTitle: cols[2] || "Youth Leader",
    contact: cols[3] || "",
    institution: cols[4] || "",
    isLead: /^(1|true|yes|lead)$/i.test(cols[5] || ""),
  };
}
