import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import {
  parseJsonArraySafe,
  type CmsFact,
  type OutreachImage,
  type OutreachStep,
} from "../../../lib/cms";
import { buildPublicGeoMapSummary } from "../../../lib/geo-maps";
import type {
  ChapterGeoMapRecord,
  ChapterMemberRecord,
  ChapterRecord,
  OutreachItemRecord,
  PastEventRecord,
} from "../../../lib/types";
import { sanitizeCustomHtml } from "../../../lib/html-sanitize";
import { sanitizePublicUrl } from "../../../lib/members";
import { sanitizeLinkTargetUrl } from "../../../lib/links";

export const prerender = false;

export const GET: APIRoute = async () => {
  const env = await getRuntimeEnv();
  const today = new Date().toISOString().slice(0, 10);
  const [chaptersRes, membersRes, outreachRes, pastRes, geoMapsRes, upcomingRes] = await Promise.all([
    env.DB.prepare(
      "SELECT code, name, flag, lat, lng, custom_html, updated_at FROM chapters WHERE published = 1 ORDER BY name ASC",
    ).all<ChapterRecord>(),
    env.DB.prepare(
      "SELECT id, slug, chapter_code, full_name, role_title, institution, photo_url, bio, is_lead FROM chapter_members WHERE published = 1 ORDER BY is_lead DESC, sort_order ASC, full_name ASC LIMIT 2000",
    ).all<ChapterMemberRecord>(),
    env.DB.prepare(
      `SELECT o.id, o.slug, o.chapter_code, o.title, o.summary, o.date_label, o.event_url,
              o.kicker, o.byline_text, o.byline_name, o.lede, o.body_md,
              o.steps_json, o.facts_json, o.acknowledgements_json, o.afterword, o.closing, o.images_json,
              o.sort_order, o.updated_at, m.slug AS leader_slug, m.full_name AS leader_name
       FROM outreach_items o
       LEFT JOIN chapter_members m ON m.id = o.leader_member_id AND m.published = 1
       WHERE o.published = 1
       ORDER BY o.sort_order ASC, o.created_at DESC LIMIT 500`,
    ).all<OutreachItemRecord & { leader_slug: string | null; leader_name: string | null }>(),
    env.DB.prepare(
      `SELECT id, slug, title, subtitle, year_label, dates_label, venue, location,
              summary, body_md, facts_json, sections_json, aims_json, vision,
              sort_order, updated_at
       FROM past_events
       WHERE published = 1
       ORDER BY sort_order ASC, year_label DESC, created_at DESC LIMIT 500`,
    ).all<PastEventRecord>(),
    env.DB.prepare(
      "SELECT * FROM chapter_geo_maps WHERE published = 1 LIMIT 500",
    ).all<ChapterGeoMapRecord>(),
    // Approved, not-yet-held outreach led by youth leaders. Public fields
    // only: title, date and town (venue, goals and needs stay internal).
    env.DB.prepare(
      `SELECT p.id, p.chapter_code, p.title, p.starts_on, p.place, m.slug AS leader_slug, m.full_name AS leader_name
       FROM outreach_plans p
       JOIN chapters c ON c.code = p.chapter_code AND c.published = 1
       LEFT JOIN chapter_members m ON m.id = p.leader_member_id AND m.published = 1
       WHERE p.status = 'approved' AND p.starts_on >= ?1
       ORDER BY p.starts_on ASC LIMIT 100`,
    )
      .bind(today)
      .all<{ id: string; chapter_code: string; title: string; starts_on: string; place: string; leader_slug: string | null; leader_name: string | null }>(),
  ]);

  // Geo maps: lightweight summaries only in the directory feed (geometry is
  // served per chapter by /api/public/chapters/<code>/geo-map). Stored rows
  // are re-validated/sanitized at read, like custom_html above.
  const geoMapByChapter = new Map<string, ReturnType<typeof buildPublicGeoMapSummary>>();
  for (const row of geoMapsRes.results ?? []) {
    geoMapByChapter.set(row.chapter_code, buildPublicGeoMapSummary(row));
  }

  const membersByChapter = new Map<string, ChapterMemberRecord[]>();
  for (const m of membersRes.results ?? []) {
    const arr = membersByChapter.get(m.chapter_code) ?? [];
    arr.push(m);
    membersByChapter.set(m.chapter_code, arr);
  }

  const chapters = (chaptersRes.results ?? []).map((c) => {
    const members = membersByChapter.get(c.code) ?? [];
    return {
      ...c,
      // Defense in depth: rows written before write-time sanitization are
      // cleaned again before they reach any public consumer.
      custom_html: sanitizeCustomHtml(c.custom_html ?? "", { chapterCode: c.code }),
      geo_map: geoMapByChapter.get(c.code) ?? null,
      members: members.length,
      memberList: members.map((m) => ({
        id: m.id,
        slug: m.slug,
        name: m.full_name,
        role: m.role_title,
        institution: m.institution,
        photoUrl: sanitizePublicUrl(m.photo_url, true),
        bio: m.bio,
        isLead: m.is_lead === 1,
      })),
    };
  });

  const outreach = (outreachRes.results ?? []).map((o) => ({
    id: o.id,
    slug: o.slug,
    chapter_code: o.chapter_code,
    title: o.title,
    summary: o.summary,
    date_label: o.date_label,
    event_url: sanitizeLinkTargetUrl(o.event_url) || "",
    kicker: o.kicker,
    byline_text: o.byline_text,
    byline_name: o.byline_name,
    lede: o.lede,
    body_md: o.body_md,
    steps: parseJsonArraySafe<OutreachStep>(o.steps_json),
    facts: parseJsonArraySafe<CmsFact>(o.facts_json),
    acknowledgements: parseJsonArraySafe<string>(o.acknowledgements_json),
    afterword: o.afterword,
    closing: o.closing,
    images: parseJsonArraySafe<OutreachImage>(o.images_json),
    sort_order: o.sort_order,
    updated_at: o.updated_at,
    leader_slug: o.leader_slug ?? null,
    leader_name: o.leader_name ?? null,
  }));

  const upcomingOutreach = (upcomingRes.results ?? []).map((p) => ({
    id: p.id,
    chapter_code: p.chapter_code,
    title: p.title,
    starts_on: p.starts_on,
    place: p.place,
    leader_slug: p.leader_slug ?? null,
    leader_name: p.leader_name ?? null,
  }));

  const pastEvents = (pastRes.results ?? []).map((p) => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    subtitle: p.subtitle,
    year_label: p.year_label,
    dates_label: p.dates_label,
    venue: p.venue,
    location: p.location,
    summary: p.summary,
    body_md: p.body_md,
    facts: parseJsonArraySafe<CmsFact>(p.facts_json),
    sections: parseJsonArraySafe<Record<string, unknown>>(p.sections_json),
    aims: parseJsonArraySafe<string>(p.aims_json),
    vision: p.vision,
    sort_order: p.sort_order,
    updated_at: p.updated_at,
  }));

  return Response.json(
    {
      chapters,
      outreach,
      upcomingOutreach,
      pastEvents,
      generatedAt: new Date().toISOString(),
    },
    {
      headers: {
        "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
        "access-control-allow-origin": "*",
      },
    },
  );
};
