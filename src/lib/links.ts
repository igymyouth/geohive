import { getEffectiveBaseRole, isActiveUser } from "./rbac";
import type { GeoLinkKind, SessionUser } from "./types";

export const RESERVED_SHORT_SLUGS = new Set([
  "api",
  "assets",
  "blog",
  "c",
  "dashboard",
  "events",
  "favicon",
  "learn",
  "login",
  "members",
  "privacy",
  "qr",
  "s",
  "terms",
]);

export function sanitizeLinkTargetUrl(raw: unknown): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed || trimmed.length > 2048) return "";
  // Reject backslashes, control characters, and interior whitespace:
  // browsers strip/ignore some of these inside schemes, and relative
  // targets must never smuggle them through.
  if (/[\u0000-\u001f\u007f\s\\]/.test(trimmed)) return "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // Reject invalid URLs or dangerous schemes like javascript:, data:, vbscript:
  }
  return "";
}

export function normalizeShortSlug(raw: unknown): { ok: true; slug: string } | { ok: false; error: string } {
  const clean = String(raw ?? "").trim().toLowerCase();
  if (!clean) return { ok: true, slug: "" };
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(clean)) {
    return {
      ok: false,
      error: "Shortlink slug must be 1–64 chars of lowercase letters, digits, '-' or '_'.",
    };
  }
  if (RESERVED_SHORT_SLUGS.has(clean)) {
    return {
      ok: false,
      error: `Shortlink slug "${clean}" is reserved.`,
    };
  }
  return { ok: true, slug: clean };
}

export function normalizeBlogSlug(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

export function normalizeProfileHandle(raw: unknown): string {
  const clean = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 48);
  return clean || "global";
}

export function normalizeLinkKind(raw: unknown): GeoLinkKind {
  const val = String(raw ?? "bio").trim().toLowerCase();
  if (val === "blog" || val === "shortlink") return val;
  return "bio";
}

export function generateRandomShortSlug(length = 6): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function parseLinkTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((t) => String(t).trim().toLowerCase().replace(/^#+/, ""))
          .filter((t) => t.length > 0 && t.length <= 32),
      ),
    ).slice(0, 12);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        return parseLinkTags(JSON.parse(trimmed));
      } catch {
        return [];
      }
    }
    return parseLinkTags(trimmed.split(","));
  }
  return [];
}

export function canManageLinkRow(user: SessionUser | null, chapterCode: string | null): boolean {
  if (!isActiveUser(user)) return false;
  const base = getEffectiveBaseRole(user);
  if (base === "core_admin") return true;
  if (base === "chapter_coordinator") {
    return Boolean(
      user.chapterCode &&
        chapterCode &&
        user.chapterCode.toLowerCase() === chapterCode.toLowerCase(),
    );
  }
  return false;
}
