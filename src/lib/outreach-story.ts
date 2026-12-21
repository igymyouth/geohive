// Outreach story format, shared by the leader's editor, the preview and the
// publish step, so what people preview is exactly what gets published.
//
// A plan's report_md holds the story as plain paragraphs separated by blank
// lines: the first paragraph is the short summary (shown larger, as the lede),
// the rest are the story's paragraphs.

export interface PlanImage {
  url: string;
  alt: string;
  caption: string;
}

export const MAX_STORY_PARAGRAPHS = 20;
/** Photos shown in the main gallery under the cover; the rest go under "View all photos". */
export const STORY_GALLERY_PHOTOS = 4;

export function splitStory(md: string | null | undefined): { summary: string; paragraphs: string[] } {
  const parts = String(md || "")
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return { summary: parts[0] || "", paragraphs: parts.slice(1, 1 + MAX_STORY_PARAGRAPHS) };
}

export function joinStory(summary: string, paragraphs: string[]): string {
  return [summary, ...paragraphs]
    .map((p) => p.replace(/\r\n/g, "\n").replace(/\n{2,}/g, "\n").trim())
    .filter(Boolean)
    .join("\n\n");
}

/** First photo is the cover; the next few form the gallery; the rest fold away. */
export function storyImageLayouts<T extends PlanImage>(images: T[]): Array<T & { layout: "lead" | "wide" | "more" }> {
  return images.map((img, i) => ({
    ...img,
    layout: i === 0 ? "lead" : i <= STORY_GALLERY_PHOTOS ? "wide" : "more",
  }));
}
