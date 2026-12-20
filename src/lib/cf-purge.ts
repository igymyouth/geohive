import type { GeoHiveEnv } from "./types";

// Debounced Cloudflare Zone cache purge for the public sites. Mutations in
// GeoHive queue the affected igymweb/geolinks URLs; bursts within a 10s
// window coalesce into one purge call per zone (Zone Purge API allows
// 100 URLs/call and 5 calls/min on the Free plan — well under both).
// Best-effort by design: without CF_PURGE_API_TOKEN + zone ids configured
// this is a no-op, and failures never break the mutation that queued them.

export type PurgeZone = "igymweb" | "geolinks";

const DEBOUNCE_MS = 10_000;
const MAX_URLS_PER_CALL = 100;

interface PendingZonePurge {
  urls: Set<string>;
}

const pending = new Map<PurgeZone, PendingZonePurge>();
let pendingFlush: Promise<void> | null = null;

function zoneIdFor(env: Partial<GeoHiveEnv>, zone: PurgeZone): string {
  return (zone === "igymweb" ? env.CF_ZONE_ID_IGYMWEB : env.CF_ZONE_ID_GEOLINKS)?.trim() ?? "";
}

export function purgeWaitUntil(locals: unknown): ((p: Promise<unknown>) => void) | undefined {
  const ctx = (locals as { cfContext?: { waitUntil?: (p: Promise<unknown>) => void } } | undefined)
    ?.cfContext;
  if (!ctx?.waitUntil) return undefined;
  return (p) => ctx.waitUntil?.(p);
}

function normalizePurgeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return "";
    return u.toString();
  } catch {
    return "";
  }
}

export function queueCachePurge(
  env: Partial<GeoHiveEnv>,
  zone: PurgeZone,
  urls: string[],
  waitUntil?: (p: Promise<unknown>) => void,
): void {
  const token = env.CF_PURGE_API_TOKEN?.trim();
  if (!token || !zoneIdFor(env, zone)) return;
  const clean = urls.map(normalizePurgeUrl).filter(Boolean);
  if (clean.length === 0) return;

  let entry = pending.get(zone);
  if (!entry) {
    entry = { urls: new Set<string>() };
    pending.set(zone, entry);
  }
  for (const url of clean) entry.urls.add(url);

  if (!pendingFlush) {
    pendingFlush = (async () => {
      try {
        // Loop: URLs queued while a flush is in flight must not be stranded
        // waiting for a future mutation.
        do {
          await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS));
          await flushCachePurgeNow(env);
        } while (pending.size > 0);
      } finally {
        pendingFlush = null;
      }
    })();
  }
  waitUntil?.(pendingFlush);
}

export async function flushCachePurgeNow(env: Partial<GeoHiveEnv>): Promise<void> {
  const token = env.CF_PURGE_API_TOKEN?.trim();
  if (!token) return;
  const snapshot = [...pending.entries()];
  pending.clear();
  for (const [zone, entry] of snapshot) {
    const zoneId = zoneIdFor(env, zone);
    if (!zoneId || entry.urls.size === 0) continue;
    const urlList = [...entry.urls];
    for (let i = 0; i < urlList.length; i += MAX_URLS_PER_CALL) {
      const chunk = urlList.slice(i, i + MAX_URLS_PER_CALL);
      try {
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/purge_cache`,
          {
            method: "POST",
            headers: {
              authorization: `Bearer ${token}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({ files: chunk }),
          },
        );
        if (!res.ok) {
          console.warn(`[cf-purge] ${zone} purge rejected: HTTP ${res.status}`);
        }
      } catch {
        // Best-effort: a missed purge only delays edge freshness until TTL.
      }
    }
  }
}

// --- URL helpers (canonical clean-path forms plus trailing-slash variants,
// matching the middleware caches.default keys) ---

const IGYMWEB_ORIGIN = "https://i-gymyouth.org";
const GEOLINKS_ORIGIN = "https://links.i-gymyouth.org";

function withVariants(origin: string, path: string): string[] {
  if (path === "/") return [`${origin}/`];
  const clean = path.endsWith("/") ? path.slice(0, -1) : path;
  return [`${origin}${clean}`, `${origin}${clean}/`];
}

export function igymwebChapterPurgeUrls(chapterCode: string): string[] {
  const code = chapterCode.trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(code)) return [];
  return [
    ...withVariants(IGYMWEB_ORIGIN, `/${code}`),
    ...withVariants(IGYMWEB_ORIGIN, "/youth-leaders"),
    ...withVariants(IGYMWEB_ORIGIN, "/"),
  ];
}

/** Chapter directory surfaces plus a member profile URL: the current slug,
 * and the previous slug when a rename must also evict the old page (the
 * `/youth-leaders` roster links straight to `/members/<slug>`). */
export function igymwebMemberPurgeUrls(input: {
  chapterCode?: string | null;
  slug?: string | null;
  previousSlug?: string | null;
}): string[] {
  const urls = igymwebChapterPurgeUrls(input.chapterCode ?? "");
  const seen = new Set<string>();
  for (const slug of [input.slug, input.previousSlug]) {
    const clean = slug?.trim().toLowerCase() ?? "";
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    urls.push(...withVariants(IGYMWEB_ORIGIN, `/members/${clean}`));
  }
  return urls;
}

export function igymwebDirectoryPurgeUrls(): string[] {
  return [
    ...withVariants(IGYMWEB_ORIGIN, "/"),
    ...withVariants(IGYMWEB_ORIGIN, "/youth-leaders"),
  ];
}

export function igymwebEventsPurgeUrls(slug?: string, chapterCode?: string): string[] {
  const urls = [
    ...withVariants(IGYMWEB_ORIGIN, "/events"),
    ...withVariants(IGYMWEB_ORIGIN, "/events/outreach"),
    ...withVariants(IGYMWEB_ORIGIN, "/events/past"),
  ];
  if (slug) urls.push(...withVariants(IGYMWEB_ORIGIN, `/events/past/${slug}`));
  if (chapterCode && /^[a-z]{2}$/.test(chapterCode.trim().toLowerCase())) {
    urls.push(...withVariants(IGYMWEB_ORIGIN, `/${chapterCode.trim().toLowerCase()}`));
  }
  return urls;
}

export function igymwebPagePurgeUrls(slug: string): string[] {
  const clean = slug.trim().toLowerCase().replace(/^\/+/, "");
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(clean)) return [];
  return [
    ...withVariants(IGYMWEB_ORIGIN, `/${clean}`),
    ...withVariants(IGYMWEB_ORIGIN, `/p/${clean}`),
  ];
}

export function geolinksPurgeUrls(input: {
  handle?: string | null;
  shortSlug?: string | null;
  blogSlug?: string | null;
}): string[] {
  const urls = [...withVariants(GEOLINKS_ORIGIN, "/")];
  const handle = input.handle?.trim().toLowerCase();
  if (handle && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(handle) && handle !== "global") {
    urls.push(...withVariants(GEOLINKS_ORIGIN, `/c/${handle}`));
  }
  const shortSlug = input.shortSlug?.trim().toLowerCase();
  if (shortSlug && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(shortSlug)) {
    urls.push(...withVariants(GEOLINKS_ORIGIN, `/s/${shortSlug}`));
    urls.push(`${GEOLINKS_ORIGIN}/qr/${shortSlug}.svg`);
  }
  const blogSlug = input.blogSlug?.trim().toLowerCase();
  if (blogSlug && /^[a-z0-9][a-z0-9_-]{0,127}$/.test(blogSlug)) {
    urls.push(...withVariants(GEOLINKS_ORIGIN, `/blog/${blogSlug}`));
    urls.push(...withVariants(GEOLINKS_ORIGIN, "/blog"));
  }
  return urls;
}
