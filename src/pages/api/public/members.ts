import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { normalizeChapterCode, normalizeSlug } from "../../../lib/validation";
import { parseMemberLinksSafe, sanitizePublicUrl } from "../../../lib/members";

export const prerender = false;

interface PublicMemberRow {
  id: string;
  slug: string | null;
  chapter_code: string;
  chapter_name: string;
  flag: string;
  full_name: string;
  role_title: string;
  institution: string;
  photo_url: string;
  bio: string;
  bio_md: string;
  research_interests: string;
  links_json: string;
  is_lead: number;
  updated_at: string;
}

function serializePublicMember(row: PublicMemberRow) {
  return {
    id: row.id,
    slug: row.slug,
    chapterCode: row.chapter_code,
    chapterName: row.chapter_name,
    flag: row.flag,
    fullName: row.full_name,
    roleTitle: row.role_title,
    institution: row.institution,
    photoUrl: sanitizePublicUrl(row.photo_url, true),
    bio: row.bio,
    bioMd: row.bio_md,
    researchInterests: row.research_interests,
    links: parseMemberLinksSafe(row.links_json),
    isLead: row.is_lead === 1,
    updatedAt: row.updated_at,
  };
}

export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  const slug = url.searchParams.get("slug")?.trim();
  const chapter = normalizeChapterCode(url.searchParams.get("chapter"));

  const headers = {
    "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
    "access-control-allow-origin": "*",
  };

  const baseSelect = `
    SELECT m.id, m.slug, m.chapter_code, c.name AS chapter_name, c.flag,
           m.full_name, m.role_title, m.institution, m.photo_url,
           m.bio, m.bio_md, m.research_interests, m.links_json, m.is_lead, m.updated_at
    FROM chapter_members m
    JOIN chapters c ON c.code = m.chapter_code
    WHERE m.published = 1 AND c.published = 1
  `;

  if (slug) {
    const clean = normalizeSlug(slug);
    const row = await env.DB.prepare(`${baseSelect} AND (m.slug = ?1 OR m.id = ?1) LIMIT 1`)
      .bind(clean)
      .first<PublicMemberRow>();
    if (!row) {
      return Response.json({ error: "Member profile not found." }, { status: 404, headers: { "cache-control": "no-store" } });
    }
    return Response.json({ member: serializePublicMember(row) }, { headers });
  }

  const stmt = chapter
    ? env.DB.prepare(`${baseSelect} AND m.chapter_code = ?1 ORDER BY m.is_lead DESC, m.sort_order ASC, m.full_name ASC`).bind(chapter)
    : env.DB.prepare(`${baseSelect} ORDER BY c.name ASC, m.is_lead DESC, m.sort_order ASC, m.full_name ASC`);

  const res = await stmt.all<PublicMemberRow>();
  return Response.json(
    {
      members: (res.results ?? []).map(serializePublicMember),
      generatedAt: new Date().toISOString(),
    },
    { headers },
  );
};
