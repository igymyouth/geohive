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
  const [chaptersRes, membersRes, outreachRes, pastRes, geoMapsRes] = await Promise.all([
    env.DB.prepare(
      "SELECT code, name, flag, lat, lng, custom_html, updated_at FROM chapters WHERE published = 1 ORDER BY name ASC",
    ).all<ChapterRecord>(),
    env.DB.prepare(
      "SELECT id, slug, chapter_code, full_name, role_title, institution, photo_url, bio, is_lead FROM chapter_members WHERE published = 1 ORDER BY is_lead DESC, sort_order ASC, full_name ASC LIMIT 2000",
    ).all<ChapterMemberRecord>(),
    env.DB.prepare(
      `SELECT id, slug, chapter_code, title, summary, date_label, event_url,
              kicker, byline_text, byline_name, lede, body_md,
              steps_json, facts_json, acknowledgements_json, afterword, closing, images_json,
              sort_order, updated_at
       FROM outreach_items
       WHERE published = 1
       ORDER BY sort_order ASC, created_at DESC LIMIT 500`,
    ).all<OutreachItemRecord>(),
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
