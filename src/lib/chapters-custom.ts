import type { ChapterCustomContent, ChapterCustomLink } from "./types";

export function sanitizeShowcaseHref(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return "";
  if (trimmed.startsWith("/")) {
    return trimmed.startsWith("//") ? "" : trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return trimmed;
    }
  } catch {
    return "";
  }
  return "";
}

export function parseChapterCustomContent(raw?: string | null): ChapterCustomContent | null {
  if (!raw || typeof raw !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const title = typeof obj.title === "string" ? obj.title.trim() : "";
  const eyebrow = typeof obj.eyebrow === "string" ? obj.eyebrow.trim() : "";
  const embedUrl = sanitizeShowcaseHref(obj.embedUrl);
  if (!title && !embedUrl) return null;

  const links: ChapterCustomLink[] = [];
  if (Array.isArray(obj.links)) {
    for (const item of obj.links.slice(0, 10)) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      const label = typeof entry.label === "string" ? entry.label.trim().slice(0, 80) : "";
      const href = sanitizeShowcaseHref(entry.href);
      if (!label || !href) continue;
      links.push({
        label,
        href,
        primary: Boolean(entry.primary),
        external: Boolean(entry.external),
        ...(typeof entry.download === "string" && entry.download.trim()
          ? { download: entry.download.trim().slice(0, 120) }
          : {}),
      });
    }
  }

  return {
    eyebrow: eyebrow || "Chapter showcase",
    title: title || "Chapter Showcase",
    description: typeof obj.description === "string" ? obj.description.trim().slice(0, 1200) : "",
    embedUrl,
    embedTitle: typeof obj.embedTitle === "string" ? obj.embedTitle.trim().slice(0, 160) : "",
    links,
  };
}

export function validateAndSerializeChapterCustom(input: unknown):
  | { ok: true; json: string; value: ChapterCustomContent | null }
  | { ok: false; error: string } {
  if (input === null || input === undefined || input === "") {
    return { ok: true, json: "{}", value: null };
  }

  let parsed = input;
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed || trimmed === "{}") return { ok: true, json: "{}", value: null };
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: "Showcase payload must be valid JSON." };
    }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Showcase configuration must be an object." };
  }

  const obj = parsed as Record<string, unknown>;
  const eyebrow = typeof obj.eyebrow === "string" ? obj.eyebrow.trim().slice(0, 80) : "";
  const title = typeof obj.title === "string" ? obj.title.trim().slice(0, 160) : "";
  const description = typeof obj.description === "string" ? obj.description.trim().slice(0, 1200) : "";
  const embedRaw = typeof obj.embedUrl === "string" ? obj.embedUrl.trim() : "";
  const embedUrl = embedRaw ? sanitizeShowcaseHref(embedRaw) : "";
  if (embedRaw && !embedUrl) {
    return { ok: false, error: "Embed URL must start with /, http://, or https://." };
  }
  const embedTitle = typeof obj.embedTitle === "string" ? obj.embedTitle.trim().slice(0, 160) : "";

  const links: ChapterCustomLink[] = [];
  if (obj.links !== undefined) {
    if (!Array.isArray(obj.links)) {
      return { ok: false, error: "Showcase links must be an array." };
    }
    for (const item of obj.links.slice(0, 10)) {
      if (!item || typeof item !== "object") {
        return { ok: false, error: "Each showcase link must be an object." };
      }
      const entry = item as Record<string, unknown>;
      const label = typeof entry.label === "string" ? entry.label.trim().slice(0, 80) : "";
      const rawHref = typeof entry.href === "string" ? entry.href.trim() : "";
      if (!label && !rawHref) continue;
      const href = sanitizeShowcaseHref(rawHref);
      if (!label || !href) {
        return {
          ok: false,
          error: "Each showcase link needs a label and a valid /, http://, or https:// URL.",
        };
      }
      links.push({
        label,
        href,
        primary: Boolean(entry.primary),
        external: Boolean(entry.external),
        ...(typeof entry.download === "string" && entry.download.trim()
          ? { download: entry.download.trim().slice(0, 120) }
          : {}),
      });
    }
  }

  if (!title && !embedUrl && !description && links.length === 0) {
    return { ok: true, json: "{}", value: null };
  }
  if (!title) {
    return { ok: false, error: "Showcase title is required when showcase content is enabled." };
  }

  const value: ChapterCustomContent = {
    eyebrow: eyebrow || "Chapter showcase",
    title,
    description,
    embedUrl,
    embedTitle,
    links,
  };
  return { ok: true, json: JSON.stringify(value), value };
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
