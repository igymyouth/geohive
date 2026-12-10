import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { parseLinkTags, sanitizeLinkTargetUrl } from "../../../../lib/links";
import type { GeoLinkRecord, LinkProfileRecord } from "../../../../lib/types";

export const prerender = false;

const CORS_HEADERS = {
  "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
  "access-control-allow-origin": "*",
};

export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  const profileHandle = (url.searchParams.get("profile") || "").trim().toLowerCase();
  const kindFilter = (url.searchParams.get("kind") || "").trim().toLowerCase();
  const tagFilter = (url.searchParams.get("tag") || "").trim().toLowerCase();
  const qFilter = (url.searchParams.get("q") || "").trim().toLowerCase();

  const [profilesRes, linksRes] = await Promise.all([
    env.DB.prepare("SELECT * FROM link_profiles WHERE published = 1 ORDER BY handle ASC LIMIT 100")
      .all<LinkProfileRecord>(),
    env.DB.prepare(
      `SELECT * FROM links
       WHERE published = 1
         AND (expires_at IS NULL OR expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
       ORDER BY is_pinned DESC, sort_order ASC, published_at DESC
       LIMIT 300`,
    ).all<GeoLinkRecord>(),
  ]);

  const profiles = (profilesRes.results ?? []).map((p) => ({
    handle: p.handle,
    displayName: p.display_name,
    eyebrow: p.eyebrow,
    bio: p.bio,
    locationLabel: p.location_label,
    chapterCode: p.chapter_code,
    websiteUrl: sanitizeLinkTargetUrl(p.website_url),
  }));

  const normalizedLinks = (linksRes.results ?? [])
    .map((l) => ({
      id: l.id,
      profileHandle: l.profile_handle,
      kind: l.kind,
      slug: l.slug,
      shortSlug: l.short_slug,
      title: l.title,
      url: sanitizeLinkTargetUrl(l.url),
      summary: l.summary,
      bodyMd: l.body_md,
      category: l.category,
      tags: parseLinkTags(l.tags_json),
      badge: l.badge || undefined,
      authorName: l.author_name,
      chapterCode: l.chapter_code,
      isPinned: Boolean(l.is_pinned),
      publishedAt: l.published_at,
      sortOrder: l.sort_order,
    }))
    .filter((l) => {
      if (!l.url) return false;
      if (profileHandle && profileHandle !== "global") {
        if (l.profileHandle !== profileHandle && l.chapterCode !== profileHandle) return false;
      }
      if (kindFilter && l.kind !== kindFilter) return false;
      if (tagFilter && !l.tags.includes(tagFilter)) return false;
      if (qFilter) {
        const hay = `${l.title} ${l.summary} ${l.bodyMd} ${l.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(qFilter)) return false;
      }
      return true;
    });

  const tagSet = new Set<string>();
  for (const item of normalizedLinks) {
    for (const tag of item.tags) tagSet.add(tag);
  }

  const activeProfile =
    (profileHandle ? profiles.find((p) => p.handle === profileHandle) : profiles.find((p) => p.handle === "global")) ??
    profiles[0] ??
    null;

  return Response.json(
    {
      profile: activeProfile,
      profiles,
      links: normalizedLinks,
      bioLinks: normalizedLinks.filter((l) => l.kind === "bio"),
      blogPosts: normalizedLinks.filter((l) => l.kind === "blog"),
      tags: Array.from(tagSet).sort(),
      generatedAt: new Date().toISOString(),
    },
    { headers: CORS_HEADERS },
  );
};
