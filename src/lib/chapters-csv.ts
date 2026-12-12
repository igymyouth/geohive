import { escapeCsvCell } from "./members";
import type { ChapterMemberRecord } from "./types";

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
