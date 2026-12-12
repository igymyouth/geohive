import {
  parseJsonArraySafe,
  type CmsFact,
  type OutreachImage,
  type OutreachStep,
} from "./cms";
import type { OutreachItemRecord, PastEventRecord } from "./types";

// Pure form/payload helpers for CmsEventsPanel, extracted so they can be
// unit-tested without rendering.

export type CmsKind = "outreach" | "past_event";

export function linesFromText(txt: string): string[] {
  return txt
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface CmsFormValues {
  kind: CmsKind;
  chapterCode: string;
  slug: string;
  title: string;
  dateLabel: string;
  summary: string;
  eventUrl: string;
  sortOrder: string;
  published: boolean;
  // Outreach rich fields
  kicker: string;
  bylineText: string;
  bylineName: string;
  lede: string;
  bodyMd: string;
  steps: OutreachStep[];
  facts: CmsFact[];
  acksText: string;
  afterword: string;
  closing: string;
  images: OutreachImage[];
  // Past-event rich fields
  subtitle: string;
  datesLabel: string;
  venue: string;
  location: string;
  sectionsJson: string;
  aimsText: string;
  vision: string;
}

export function emptyCmsFormValues(defaultChapterCode: string): CmsFormValues {
  return {
    kind: "outreach",
    chapterCode: defaultChapterCode,
    slug: "",
    title: "",
    dateLabel: "",
    summary: "",
    eventUrl: "",
    sortOrder: "0",
    published: true,
    kicker: "",
    bylineText: "",
    bylineName: "",
    lede: "",
    bodyMd: "",
    steps: [],
    facts: [],
    acksText: "",
    afterword: "",
    closing: "",
    images: [],
    subtitle: "",
    datesLabel: "",
    venue: "",
    location: "",
    sectionsJson: "[]",
    aimsText: "",
    vision: "",
  };
}

export function outreachFormValues(o: OutreachItemRecord): CmsFormValues {
  return {
    ...emptyCmsFormValues(""),
    kind: "outreach",
    chapterCode: o.chapter_code || "",
    slug: o.slug || "",
    title: o.title,
    dateLabel: o.date_label,
    summary: o.summary,
    eventUrl: o.event_url,
    sortOrder: String(o.sort_order ?? 0),
    published: o.published === 1,
    kicker: o.kicker || "",
    bylineText: o.byline_text || "",
    bylineName: o.byline_name || "",
    lede: o.lede || "",
    bodyMd: o.body_md || "",
    steps: parseJsonArraySafe<OutreachStep>(o.steps_json),
    facts: parseJsonArraySafe<CmsFact>(o.facts_json),
    acksText: parseJsonArraySafe<string>(o.acknowledgements_json).join("\n"),
    afterword: o.afterword || "",
    closing: o.closing || "",
    images: parseJsonArraySafe<OutreachImage>(o.images_json),
  };
}

export function pastEventFormValues(p: PastEventRecord): CmsFormValues {
  return {
    ...emptyCmsFormValues(""),
    kind: "past_event",
    slug: p.slug,
    title: p.title,
    dateLabel: p.year_label,
    summary: p.summary,
    bodyMd: p.body_md || "",
    sortOrder: String(p.sort_order ?? 0),
    published: p.published === 1,
    subtitle: p.subtitle || "",
    datesLabel: p.dates_label || "",
    venue: p.venue || "",
    location: p.location || "",
    facts: parseJsonArraySafe<CmsFact>(p.facts_json),
    sectionsJson: p.sections_json || "[]",
    aimsText: parseJsonArraySafe<string>(p.aims_json).join("\n"),
    vision: p.vision || "",
  };
}

/** camelCase POST/PATCH body for /api/cms/content (id only when editing). */
export function buildCmsSavePayload(
  values: CmsFormValues,
  opts: { editingId: string | null; isCoreAdmin: boolean; userChapterCode: string | null | undefined },
): Record<string, unknown> {
  const idPart = opts.editingId ? { id: opts.editingId } : {};
  if (values.kind === "outreach") {
    return {
      ...idPart,
      kind: "outreach",
      chapterCode: opts.isCoreAdmin ? values.chapterCode || null : opts.userChapterCode,
      slug: values.slug || null,
      title: values.title,
      dateLabel: values.dateLabel,
      summary: values.summary,
      eventUrl: values.eventUrl,
      sortOrder: Number(values.sortOrder) || 0,
      published: values.published,
      kicker: values.kicker,
      bylineText: values.bylineText,
      bylineName: values.bylineName,
      lede: values.lede,
      bodyMd: values.bodyMd,
      steps: values.steps,
      facts: values.facts,
      acknowledgements: linesFromText(values.acksText),
      afterword: values.afterword,
      closing: values.closing,
      images: values.images,
    };
  }
  return {
    ...idPart,
    kind: "past_event",
    slug: values.slug || undefined,
    title: values.title,
    subtitle: values.subtitle,
    yearLabel: values.dateLabel,
    datesLabel: values.datesLabel,
    venue: values.venue,
    location: values.location,
    summary: values.summary,
    bodyMd: values.bodyMd,
    facts: values.facts,
    sectionsJson: values.sectionsJson,
    aims: linesFromText(values.aimsText),
    vision: values.vision,
    sortOrder: Number(values.sortOrder) || 0,
    published: values.published,
  };
}
