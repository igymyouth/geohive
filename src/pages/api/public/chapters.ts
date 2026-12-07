import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { parseChapterCustomContent } from "../../../lib/chapters-custom";
import type { ChapterMemberRecord, ChapterRecord, OutreachItemRecord, PastEventRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async () => {
  const env = await getRuntimeEnv();
  const [chaptersRes, membersRes, outreachRes, pastRes] = await Promise.all([
    env.DB.prepare("SELECT code, name, flag, lat, lng, custom_html, custom_json, updated_at FROM chapters WHERE published = 1 ORDER BY name ASC").all<ChapterRecord>(),
    env.DB.prepare(
      "SELECT id, slug, chapter_code, full_name, role_title, institution, photo_url, bio, is_lead FROM chapter_members WHERE published = 1 ORDER BY is_lead DESC, sort_order ASC, full_name ASC",
    ).all<ChapterMemberRecord>(),
    env.DB.prepare("SELECT id, chapter_code, title, summary, date_label, event_url FROM outreach_items WHERE published = 1 ORDER BY created_at DESC").all<OutreachItemRecord>(),
    env.DB.prepare("SELECT id, slug, title, year_label, summary, body_md FROM past_events WHERE published = 1 ORDER BY year_label DESC, created_at DESC").all<PastEventRecord>(),
  ]);

  const membersByChapter = new Map<string, ChapterMemberRecord[]>();
  for (const m of membersRes.results ?? []) {
    const arr = membersByChapter.get(m.chapter_code) ?? [];
    arr.push(m);
    membersByChapter.set(m.chapter_code, arr);
  }

  const chapters = (chaptersRes.results ?? []).map((c) => {
    const members = membersByChapter.get(c.code) ?? [];
    const custom = parseChapterCustomContent(c.custom_json);
    return {
      ...c,
      custom,
      members: members.length,
      memberList: members.map((m) => ({
        id: m.id,
        slug: m.slug,
        name: m.full_name,
        role: m.role_title,
        institution: m.institution,
        photoUrl: m.photo_url,
        bio: m.bio,
        isLead: m.is_lead === 1,
      })),
    };
  });

  return Response.json(
    {
      chapters,
      outreach: outreachRes.results ?? [],
      pastEvents: pastRes.results ?? [],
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
