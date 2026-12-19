export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (trimmed.length < 3 || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function normalizeChapterCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const code = raw.trim().toLowerCase();
  return /^[a-z]{2}$/.test(code) ? code : null;
}

export function sanitizeExternalUrl(
  raw: unknown,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const trimmed = String(raw).trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 500) {
    return { ok: false, error: "External registration URL must be 500 characters or fewer." };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return { ok: true, value: parsed.toString() };
    }
  } catch {
    // Reject invalid URLs and dangerous schemes (javascript:, data:, vbscript:).
  }
  return { ok: false, error: "External registration URL must be an absolute http(s) URL." };
}

/**
 * External registration mode is unusable without a target URL: the public pages
 * would claim registration is hosted elsewhere but render no button. It is also
 * inert when registration is disabled, because every consumer checks
 * `registration_required` first. Enforce both pairings on every write so the
 * stored event state is always coherent.
 */
/**
 * TLM item resource URLs are rendered as links and used as redirect targets,
 * so only absolute http(s) URLs (no userinfo) or `b2://` object keys with a
 * safe key shape are accepted. Everything else (javascript:, data:, relative
 * paths, traversal keys) is rejected at write time; renderers re-validate.
 */
export function sanitizeTlmResourceUrl(
  raw: unknown,
): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: "" };
  const trimmed = String(raw).trim();
  if (!trimmed) return { ok: true, value: "" };
  if (trimmed.length > 500) {
    return { ok: false, error: "Resource URL must be 500 characters or fewer." };
  }
  if (trimmed.startsWith("b2://")) {
    const key = trimmed.slice(5).trim();
    if (
      !key ||
      key.startsWith("/") ||
      key.includes("..") ||
      key.includes("\\") ||
      /[\u0000-\u001f\u007f]/.test(key) ||
      !/^[a-zA-Z0-9._/-]+$/.test(key) ||
      // Only TLM/public namespaces may be referenced: finance receipt keys
      // (finance/…) must never be reachable through a learner-facing item.
      !(key.startsWith("tlm/") || key.startsWith("public/"))
    ) {
      return { ok: false, error: "B2 resource key is not a safe object key." };
    }
    return { ok: true, value: `b2://${key}` };
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      parsed.hostname &&
      !parsed.username &&
      !parsed.password
    ) {
      const value = parsed.toString();
      if (value.length <= 500) return { ok: true, value };
    }
  } catch {
    // Reject invalid URLs and unsafe schemes below.
  }
  return { ok: false, error: "Resource URL must be an absolute http(s) URL or a b2:// object key." };
}

export function externalRegistrationError(
  registrationMode: string,
  externalUrl: string | null,
  registrationRequired: number | boolean = 1,
): string | null {
  if (registrationMode !== "external") return null;
  if (!externalUrl) {
    return "External registration mode requires an external registration URL.";
  }
  if (!registrationRequired) {
    return "External registration mode requires registration to be enabled.";
  }
  return null;
}

export function formatEventDateRange(startsAt: string, endsAt?: string | null, tz = "UTC"): string {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return startsAt;

  try {
    const dateFmt = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: tz || "UTC",
    });
    const timeFmt = new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: tz || "UTC",
    });
    const base = `${dateFmt.format(start)} · ${timeFmt.format(start)} ${tz || "UTC"}`;
    if (!endsAt) return base;
    const end = new Date(endsAt);
    if (Number.isNaN(end.getTime())) return base;
    return `${base} – ${timeFmt.format(end)}`;
  } catch {
    return startsAt;
  }
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatSimpleMarkdown(md: string): string {
  // Literal "\n" sequences (e.g. text seeded via SQL, where '\n' is not an
  // escape) are treated as real line breaks.
  const lines = md.replace(/\r\n/g, "\n").replace(/\\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      blocks.push("</ul>");
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      if (!inList) {
        blocks.push("<ul>");
        inList = true;
      }
      blocks.push(`<li>${escapeHtml(line.slice(2))}</li>`);
      continue;
    }
    closeList();
    if (line.startsWith("### ")) {
      blocks.push(`<h4>${escapeHtml(line.slice(4))}</h4>`);
    } else if (line.startsWith("## ")) {
      blocks.push(`<h3>${escapeHtml(line.slice(3))}</h3>`);
    } else {
      blocks.push(`<p>${escapeHtml(line)}</p>`);
    }
  }
  closeList();
  return blocks.join("\n");
}

export function validateKnownConfigPayload(
  key: string,
  parsed: unknown,
): { ok: true } | { ok: false; error: string } {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Config JSON must be a plain object." };
  }
  const obj = parsed as Record<string, unknown>;

  if (key === "igymweb.feature_flags") {
    for (const boolKey of ["eventsApiShimEnabled", "applicationsInboxEnabled"]) {
      if (obj[boolKey] !== undefined && typeof obj[boolKey] !== "boolean") {
        return { ok: false, error: `${boolKey} must be a boolean.` };
      }
    }
    for (const flagKey of Object.keys(obj)) {
      if (!["eventsApiShimEnabled", "applicationsInboxEnabled", "publicBannerText"].includes(flagKey)) {
        return { ok: false, error: `Unknown feature flag "${flagKey}".` };
      }
    }
    if (obj.publicBannerText !== undefined && typeof obj.publicBannerText !== "string") {
      return { ok: false, error: "publicBannerText must be a string." };
    }
    if (typeof obj.publicBannerText === "string" && obj.publicBannerText.length > 500) {
      return { ok: false, error: "publicBannerText must be 500 characters or fewer." };
    }
  } else if (key === "igymweb.redirects") {
    for (const [from, to] of Object.entries(obj)) {
      if (!from.startsWith("/") || typeof to !== "string" || !to.startsWith("/")) {
        return { ok: false, error: `Redirect "${from}" -> "${String(to)}" must map "/from" to "/to".` };
      }
    }
  } else if (key === "geohive.email_routing") {
    const allowed = new Set(["gmail", "brevo", "resend"]);
    for (const field of ["transactionalOrder", "broadcastOrder"]) {
      if (obj[field] !== undefined) {
        if (!Array.isArray(obj[field]) || obj[field].some((p) => !allowed.has(String(p)))) {
          return { ok: false, error: `${field} must only contain gmail, brevo, or resend.` };
        }
      }
    }
  } else if (key === "geohive.feature_toggles") {
    const allowedFeatures = new Set([
      "events",
      "cms",
      "tlm",
      "media",
      "configs",
      "deploys",
      "applications",
      "expenses",
      "roles",
      "email",
      "profile",
      "links",
    ]);
    for (const [fKey, fVal] of Object.entries(obj)) {
      if (!allowedFeatures.has(fKey)) {
        return { ok: false, error: `Unknown feature key "${fKey}" in geohive.feature_toggles.` };
      }
      if (typeof fVal !== "boolean") {
        return { ok: false, error: `Feature toggle "${fKey}" must be a boolean.` };
      }
    }
  }

  return { ok: true };
}
