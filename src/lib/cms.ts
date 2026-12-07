import { sanitizePublicUrl } from "./members";

export type OutreachImageLayout = "lead" | "tall" | "wide" | "more";

export interface OutreachStep {
  title: string;
  text: string;
}

export interface CmsFact {
  label: string;
  value: string;
}

export interface OutreachImage {
  url: string;
  layout: OutreachImageLayout;
  alt: string;
  caption: string;
}

const ALLOWED_IMAGE_LAYOUTS = new Set<OutreachImageLayout>(["lead", "tall", "wide", "more"]);

function parseArrayInput(
  raw: unknown,
  fieldLabel: string,
): { ok: true; arr: unknown[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, arr: [] };
  }
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, arr: [] };
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: `${fieldLabel} must be valid JSON.` };
    }
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, error: `${fieldLabel} must be a JSON array.` };
  }
  return { ok: true, arr: parsed };
}

export function validateOutreachSteps(
  raw: unknown,
): { ok: true; json: string; items: OutreachStep[] } | { ok: false; error: string } {
  const parsed = parseArrayInput(raw, "steps");
  if (!parsed.ok) return parsed;
  if (parsed.arr.length > 12) return { ok: false, error: "steps can have at most 12 entries." };

  const items: OutreachStep[] = [];
  for (const entry of parsed.arr) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, error: "Each step must be an object with title and text." };
    }
    const obj = entry as Record<string, unknown>;
    const title = String(obj.title ?? "").trim().slice(0, 120);
    const text = String(obj.text ?? "").trim().slice(0, 500);
    if (!title && !text) continue;
    if (!title || !text) {
      return { ok: false, error: "Each step requires both title and text." };
    }
    items.push({ title, text });
  }
  return { ok: true, json: JSON.stringify(items), items };
}

export function validateCmsFacts(
  raw: unknown,
): { ok: true; json: string; items: CmsFact[] } | { ok: false; error: string } {
  const parsed = parseArrayInput(raw, "facts");
  if (!parsed.ok) return parsed;
  if (parsed.arr.length > 16) return { ok: false, error: "facts can have at most 16 entries." };

  const items: CmsFact[] = [];
  for (const entry of parsed.arr) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, error: "Each fact must be an object with label and value." };
    }
    const obj = entry as Record<string, unknown>;
    const label = String(obj.label ?? "").trim().slice(0, 80);
    const value = String(obj.value ?? "").trim().slice(0, 240);
    if (!label && !value) continue;
    if (!label || !value) {
      return { ok: false, error: "Each fact requires both label and value." };
    }
    items.push({ label, value });
  }
  return { ok: true, json: JSON.stringify(items), items };
}

export function validateStringList(
  raw: unknown,
  fieldLabel: string,
  maxItems = 20,
  maxLen = 1000,
): { ok: true; json: string; items: string[] } | { ok: false; error: string } {
  const parsed = parseArrayInput(raw, fieldLabel);
  if (!parsed.ok) return parsed;
  if (parsed.arr.length > maxItems) {
    return { ok: false, error: `${fieldLabel} can have at most ${maxItems} entries.` };
  }

  const items: string[] = [];
  for (const entry of parsed.arr) {
    if (typeof entry !== "string") {
      return { ok: false, error: `${fieldLabel} entries must be strings.` };
    }
    const clean = entry.trim().slice(0, maxLen);
    if (clean) items.push(clean);
  }
  return { ok: true, json: JSON.stringify(items), items };
}

export function validateOutreachImages(
  raw: unknown,
): { ok: true; json: string; items: OutreachImage[] } | { ok: false; error: string } {
  const parsed = parseArrayInput(raw, "images");
  if (!parsed.ok) return parsed;
  if (parsed.arr.length > 60) return { ok: false, error: "images can have at most 60 entries." };

  const items: OutreachImage[] = [];
  for (const entry of parsed.arr) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, error: "Each image must be an object." };
    }
    const obj = entry as Record<string, unknown>;
    const rawUrl = String(obj.url ?? "").trim();
    if (!rawUrl) continue;
    const url = sanitizePublicUrl(rawUrl, true);
    if (!url) {
      return { ok: false, error: `Invalid image URL "${rawUrl}": must be /api/media/public/... or http(s)://.` };
    }
    const rawLayout = String(obj.layout ?? "wide").trim().toLowerCase() as OutreachImageLayout;
    if (!ALLOWED_IMAGE_LAYOUTS.has(rawLayout)) {
      return { ok: false, error: `Invalid image layout "${rawLayout}". Allowed: lead, tall, wide, more.` };
    }
    const alt = String(obj.alt ?? "").trim().slice(0, 320);
    const caption = String(obj.caption ?? "").trim().slice(0, 400);
    items.push({ url, layout: rawLayout, alt, caption });
  }
  return { ok: true, json: JSON.stringify(items), items };
}

export function validateJsonObjectArray(
  raw: unknown,
  fieldLabel: string,
  maxItems = 40,
): { ok: true; json: string; items: Record<string, unknown>[] } | { ok: false; error: string } {
  const parsed = parseArrayInput(raw, fieldLabel);
  if (!parsed.ok) return parsed;
  if (parsed.arr.length > maxItems) {
    return { ok: false, error: `${fieldLabel} can have at most ${maxItems} entries.` };
  }
  const items: Record<string, unknown>[] = [];
  for (const entry of parsed.arr) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, error: `Each entry in ${fieldLabel} must be a JSON object.` };
    }
    items.push(entry as Record<string, unknown>);
  }
  return { ok: true, json: JSON.stringify(items), items };
}

export function parseJsonArraySafe<T>(raw: string | null | undefined): T[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}
