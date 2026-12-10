/**
 * Allowlist sanitizer for chapter `custom_html` showcase markup.
 *
 * GeoHive authors (chapter coordinators) write free-form HTML that igymweb
 * renders with `set:html` on the public site, so this is the stored-XSS
 * boundary: only known-safe structural/inline tags and attributes survive,
 * event handlers / inline styles / script-bearing elements are dropped with
 * their contents, and every URL attribute is entity-decoded and
 * scheme-validated before it is re-emitted. Kept dependency-free (Workers
 * have no DOMParser) and mirrored byte-for-byte in igymweb's
 * `src/lib/html-sanitize.ts` — keep the two copies in sync.
 */

const GLOBAL_ATTRS = [
  "class",
  "id",
  "title",
  "role",
  "lang",
  "dir",
  "aria-hidden",
  "aria-label",
  "aria-describedby",
  "aria-labelledby",
];

const TAG_ATTRS: Record<string, string[]> = {
  a: ["href", "target", "rel", "download"],
  img: ["src", "alt", "width", "height", "loading", "decoding"],
  iframe: ["src", "width", "height", "loading"],
  blockquote: ["cite"],
  q: ["cite"],
  td: ["colspan", "rowspan"],
  th: ["colspan", "rowspan"],
  ol: ["start", "type"],
  li: ["value"],
  details: ["open"],
  time: ["datetime"],
};

const ALLOWED_TAGS = new Set([
  "a", "abbr", "address", "article", "aside", "b", "blockquote", "br", "caption",
  "cite", "code", "dd", "details", "div", "dl", "dt", "em", "figure", "figcaption",
  "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "i", "img", "li",
  "main", "mark", "nav", "ol", "p", "picture", "pre", "q", "s", "section", "small",
  "span", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot", "th",
  "thead", "time", "tr", "u", "ul",
]);

const VOID_TAGS = new Set(["br", "hr", "img"]);

// Dropped as a bare tag only; they cannot carry parsed fallback content.
const DROP_VOID_TAGS = new Set([
  "embed", "input", "link", "meta", "base", "source", "track", "area", "frame",
  "keygen", "col",
]);

// Raw-text elements: everything up to the matching close tag is inert text
// in a browser, so skipping to that close tag mirrors the real parse.
// (`script` is handled separately below for the case-by-case allowlist.)
const RAWTEXT_DROP_TAGS = new Set([
  "style", "textarea", "title", "xmp", "noembed", "noframes", "plaintext",
]);

/**
 * Case-by-case exceptions for chapter showcases that legitimately need
 * JavaScript (e.g. an interactive atlas widget). Each entry is scoped to ONE
 * chapter and pins either an exact script/iframe URL, a reviewed URL prefix
 * on one origin, or the exact body of an inline script. Anything not listed
 * here is stripped as before, for every chapter. Add entries only with code
 * review and a test proving the script is stripped for other chapters.
 */
export interface CustomHtmlAllowlistEntry {
  chapter: string;
  kind: "script-src" | "script-src-prefix" | "script-inline" | "iframe-src" | "iframe-src-prefix";
  value: string;
}

export const CUSTOM_HTML_ALLOWLIST: readonly CustomHtmlAllowlistEntry[] = [
  // Canada's Geological Sites atlas renders with D3 7.9.0 from cdnjs (the
  // same pinned script the first-party atlas page in igymweb/public/ca uses).
  {
    chapter: "ca",
    kind: "script-src",
    value: "https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js",
  },
];

export interface SanitizeCustomHtmlOptions {
  /** Chapter the markup belongs to; allowlist entries only apply to it. */
  chapterCode?: string;
  /** Overrides the default case-by-case allowlist (tests/consumers). */
  allowlist?: readonly CustomHtmlAllowlistEntry[];
}

// Dropped together with their (nested) contents.
const DROP_WITH_CONTENT_TAGS = new Set([
  "object", "form", "button", "select", "optgroup", "option", "template",
  "noscript", "svg", "math", "video", "audio", "map", "frameset", "applet",
  "portal", "fencedframe",
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  Tab: "\t", NewLine: "\n", colon: ":", sol: "/", bsol: "\\", semi: ";",
  equals: "=", comma: ",", period: ".", plus: "+", hyphen: "-", lowbar: "_",
  ast: "*", num: "#", dollar: "$", percent: "%", excl: "!", quest: "?",
  at: "@", lsqb: "[", rsqb: "]", lcub: "{", rcub: "}", vert: "|", Hat: "^",
  grave: "`", lpar: "(", rpar: ")", copy: "©", reg: "®", trade: "™",
  hellip: "…", mdash: "—", ndash: "–", times: "×", divide: "÷",
  deg: "°", micro: "µ", para: "¶", sect: "§", middot: "·", bull: "•",
};

function escapeText(input: string): string {
  return input
    .replace(/&(?!(?:#\d+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]+);)/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttrValue(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttrPreservingEntities(input: string): string {
  return input
    .replace(/&(?!(?:#\d+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]+);)/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#(?:[xX]([0-9a-fA-F]+)|(\d+));?/g, (_match, hex: string, dec: string) => {
      const cp = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        return "";
      }
      return String.fromCodePoint(cp);
    })
    .replace(/&([A-Za-z][A-Za-z0-9]+);/g, (match, name: string) => NAMED_ENTITIES[name] ?? match);
}

type UrlKind = "href" | "src" | "iframe" | "cite";

/**
 * Validate a URL attribute the way a browser would resolve it: entities are
 * decoded first, then any whitespace/control character (which browsers strip
 * or ignore inside schemes) rejects the value outright. Only http(s) absolute
 * URLs, mailto:/tel: links, raster `data:` images, and same-origin relative
 * paths survive; protocol-relative and backslash forms never do. Iframes are
 * tighter still: same-origin paths or the GeoHive origin only.
 */
function validateUrl(
  raw: string,
  kind: UrlKind,
  iframeAllowlist: Array<{ value: string; prefix: boolean }> = [],
): string | null {
  const decoded = decodeEntities(raw);
  const trimmed = decoded.replace(/^[\u0000-\u0020\u007f]+|[\u0000-\u0020\u007f]+$/g, "");
  if (!trimmed) return null;
  if (/[\u0000-\u001f\u007f\s\\]/.test(trimmed)) return null;

  const schemeMatch = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (kind === "iframe") {
      try {
        const parsed = new URL(trimmed);
        if (parsed.username || parsed.password) return null;
        if (parsed.origin === "https://geohive.i-gymyouth.org") return parsed.toString();
        for (const allowed of iframeAllowlist) {
          if (parsed.href === allowed.value || (allowed.prefix && parsed.href.startsWith(allowed.value))) {
            return parsed.toString();
          }
        }
        return null;
      } catch {
        return null;
      }
    }
    if (scheme === "https" || scheme === "http") {
      try {
        const parsed = new URL(trimmed);
        if (!parsed.hostname || parsed.username || parsed.password) return null;
        return parsed.toString();
      } catch {
        return null;
      }
    }
    if (kind === "href" && (scheme === "mailto" || scheme === "tel")) return trimmed;
    if (
      kind === "src" &&
      scheme === "data" &&
      /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
    ) {
      return trimmed;
    }
    return null;
  }

  // No scheme: a colon before the first path/query/fragment delimiter means
  // the value was trying to be a scheme (possibly entity-disguised).
  const firstDelim = trimmed.search(/[/?#]/);
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx !== -1 && (firstDelim === -1 || colonIdx < firstDelim)) return null;
  if (trimmed.startsWith("//")) return null;
  if (kind === "iframe") {
    return trimmed.startsWith("/") ? trimmed : null;
  }
  return trimmed;
}

const NUMERIC_ATTRS = new Set(["width", "height", "colspan", "rowspan", "start", "value"]);

function buildAttrs(
  tag: string,
  attrs: Array<[string, string]>,
  iframeAllowlist: Array<{ value: string; prefix: boolean }> = [],
): { html: string; hasSrc: boolean } {
  const allowed = new Set([...GLOBAL_ATTRS, ...(TAG_ATTRS[tag] ?? [])]);
  const seen = new Set<string>();
  const kept: Array<[string, string]> = [];

  for (const [rawName, rawVal] of attrs) {
    const name = rawName.toLowerCase();
    if (seen.has(name)) continue;
    seen.add(name);
    if (name.startsWith("on") || name === "style" || name === "srcdoc" || !allowed.has(name)) {
      continue;
    }

    let value: string | null = null;
    if (name === "href") {
      value = validateUrl(rawVal, "href");
    } else if (name === "cite") {
      value = validateUrl(rawVal, "cite");
    } else if (name === "src") {
      value = validateUrl(
        rawVal,
        tag === "iframe" ? "iframe" : "src",
        tag === "iframe" ? iframeAllowlist : [],
      );
    } else if (name === "target") {
      const t = decodeEntities(rawVal).trim().toLowerCase();
      value = ["_blank", "_self", "_parent", "_top"].includes(t) ? t : null;
    } else if (name === "rel") {
      const tokens = decodeEntities(rawVal)
        .split(/\s+/)
        .filter((tok) => /^[A-Za-z-]+$/.test(tok));
      value = tokens.length ? tokens.join(" ") : "";
    } else if (name === "download") {
      const d = decodeEntities(rawVal).trim();
      value = !d ? "" : /[\s/\\\u0000-\u001f\u007f]/.test(d) || d.length > 200 ? null : d;
    } else if (name === "loading") {
      const v = decodeEntities(rawVal).trim().toLowerCase();
      value = v === "lazy" || v === "eager" ? v : null;
    } else if (name === "decoding") {
      const v = decodeEntities(rawVal).trim().toLowerCase();
      value = v === "async" || v === "sync" || v === "auto" ? v : null;
    } else if (name === "type" && tag === "ol") {
      const v = decodeEntities(rawVal).trim();
      value = ["1", "a", "A", "i", "I"].includes(v) ? v : null;
    } else if (name === "open") {
      value = "";
    } else if (NUMERIC_ATTRS.has(name)) {
      const v = decodeEntities(rawVal).trim();
      value = /^-?\d{1,5}$/.test(v) ? v : null;
    } else {
      // Generic text attribute: keep the author's entities, escape the rest.
      kept.push([name, escapeAttrPreservingEntities(rawVal)]);
      continue;
    }
    if (value !== null) kept.push([name, escapeAttrValue(value)]);
  }

  // Links opening a new browsing context always get opener protection.
  const target = kept.find(([n]) => n === "target")?.[1];
  if (target === "_blank") {
    const relIdx = kept.findIndex(([n]) => n === "rel");
    const existing = relIdx >= 0 ? kept[relIdx][1].split(/\s+/).filter(Boolean) : [];
    for (const required of ["noopener", "noreferrer"]) {
      if (!existing.includes(required)) existing.push(required);
    }
    if (relIdx >= 0) kept[relIdx][1] = existing.join(" ");
    else kept.push(["rel", existing.join(" ")]);
  }

  return {
    html: kept.map(([n, v]) => ` ${n}="${v}"`).join(""),
    hasSrc: kept.some(([n]) => n === "src"),
  };
}

function findRawTextClose(
  input: string,
  from: number,
  tag: string,
): { contentEnd: number; after: number } {
  const closeRe = new RegExp(`</${tag}(?=[\\s/>])`, "i");
  const match = closeRe.exec(input.slice(from));
  if (!match) return { contentEnd: input.length, after: input.length };
  const gt = input.indexOf(">", from + match.index);
  return {
    contentEnd: from + match.index,
    after: gt === -1 ? input.length : gt + 1,
  };
}

function skipRawText(input: string, from: number, tag: string): number {
  return findRawTextClose(input, from, tag).after;
}

type AttrList = Array<[string, string]>;

function firstAttrValue(attrs: AttrList, name: string): string | undefined {
  const found = attrs.find(([n]) => n.toLowerCase() === name);
  return found ? found[1] : undefined;
}

function hasAttr(attrs: AttrList, name: string): boolean {
  return attrs.some(([n]) => n.toLowerCase() === name);
}

/** External scripts must be absolute https (or same-origin path) — never http. */
function validateScriptSrc(raw: string): string | null {
  const decoded = decodeEntities(raw);
  const trimmed = decoded.replace(/^[\u0000-\u0020\u007f]+|[\u0000-\u0020\u007f]+$/g, "");
  if (!trimmed || /[\u0000-\u001f\u007f\s\\]/.test(trimmed)) return null;
  if (trimmed.startsWith("//")) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return trimmed.startsWith("/") ? trimmed : null;
  }
}

/**
 * Emit a `<script>` only when it matches a case-by-case allowlist entry for
 * this chapter: exact/prefix external src, or the exact pinned inline body.
 * Returns null when the script must be dropped with its contents.
 */
function buildAllowedScript(
  attrs: AttrList,
  rawContent: string,
  entries: readonly CustomHtmlAllowlistEntry[],
): string | null {
  const typeRaw = firstAttrValue(attrs, "type");
  const type = typeRaw !== undefined ? decodeEntities(typeRaw).trim().toLowerCase() : "";
  if (type && !["text/javascript", "application/javascript", "module"].includes(type)) {
    return null;
  }
  const typeAttr = type ? ` type="${escapeAttrValue(type)}"` : "";

  const srcRaw = firstAttrValue(attrs, "src");
  if (srcRaw !== undefined) {
    const src = validateScriptSrc(srcRaw);
    if (!src) return null;
    const matched = entries.some(
      (entry) =>
        (entry.kind === "script-src" && entry.value === src) ||
        (entry.kind === "script-src-prefix" && src.startsWith(entry.value)),
    );
    if (!matched) return null;
    let tagOut = `<script src="${escapeAttrValue(src)}"${typeAttr}`;
    const integrityRaw = firstAttrValue(attrs, "integrity");
    if (integrityRaw !== undefined) {
      const integrity = decodeEntities(integrityRaw).trim();
      if (/^sha(256|384|512)-[A-Za-z0-9+/]+={0,2}$/.test(integrity)) {
        tagOut += ` integrity="${escapeAttrValue(integrity)}"`;
      }
    }
    const crossoriginRaw = firstAttrValue(attrs, "crossorigin");
    if (crossoriginRaw !== undefined) {
      const crossorigin = decodeEntities(crossoriginRaw).trim().toLowerCase();
      if (crossorigin === "anonymous" || crossorigin === "use-credentials") {
        tagOut += ` crossorigin="${crossorigin}"`;
      }
    }
    if (hasAttr(attrs, "async")) tagOut += " async";
    if (hasAttr(attrs, "defer")) tagOut += " defer";
    return `${tagOut}></script>`;
  }

  const body = rawContent.trim();
  if (
    body &&
    entries.some((entry) => entry.kind === "script-inline" && entry.value.trim() === body)
  ) {
    return `<script${typeAttr}>${rawContent}</script>`;
  }
  return null;
}

function skipElementWithContent(input: string, from: number, tag: string): number {
  const tokenRe = new RegExp(`<(/)?${tag}(?=[\\s/>])`, "gi");
  tokenRe.lastIndex = from;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(input)) !== null) {
    const gt = input.indexOf(">", match.index);
    if (gt === -1) return input.length;
    if (match[1]) {
      depth -= 1;
      if (depth === 0) return gt + 1;
    } else if (input[gt - 1] !== "/") {
      depth += 1;
    }
    tokenRe.lastIndex = gt + 1;
  }
  return input.length;
}

/**
 * Sanitize author-supplied showcase HTML for safe `set:html` rendering.
 * Returns "" when nothing but unsafe markup was supplied.
 */
export function sanitizeCustomHtml(input: string, options?: SanitizeCustomHtmlOptions): string {
  if (!input) return "";
  const chapterCode = options?.chapterCode?.toLowerCase();
  const entries = (options?.allowlist ?? CUSTOM_HTML_ALLOWLIST).filter(
    (entry) => entry.chapter.toLowerCase() === chapterCode,
  );
  const iframeAllowlist = entries
    .filter((e) => e.kind === "iframe-src" || e.kind === "iframe-src-prefix")
    .map((e) => ({ value: e.value, prefix: e.kind === "iframe-src-prefix" }));
  const out: string[] = [];
  const stack: string[] = [];
  const n = input.length;
  let i = 0;

  const pushText = (text: string) => {
    if (text) out.push(escapeText(text));
  };

  while (i < n) {
    const lt = input.indexOf("<", i);
    if (lt === -1) {
      pushText(input.slice(i));
      break;
    }
    if (lt > i) pushText(input.slice(i, lt));

    if (input.startsWith("<!--", lt)) {
      const end = input.indexOf("-->", lt + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }

    const next = input[lt + 1];
    if (next === "!" || next === "?") {
      const end = input.indexOf(">", lt + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }

    if (next === "/") {
      const nameMatch = /^([A-Za-z][A-Za-z0-9-]*)/.exec(input.slice(lt + 2));
      if (!nameMatch) {
        pushText("<");
        i = lt + 1;
        continue;
      }
      const name = nameMatch[1].toLowerCase();
      const gt = input.indexOf(">", lt + 2 + nameMatch[0].length);
      i = gt === -1 ? n : gt + 1;
      const idx = stack.lastIndexOf(name);
      if (idx !== -1) {
        while (stack.length > idx) {
          const top = stack.pop() as string;
          out.push(`</${top}>`);
        }
      }
      continue;
    }

    if (!next || !/[A-Za-z]/.test(next)) {
      pushText("<");
      i = lt + 1;
      continue;
    }

    const nameMatch = /^([A-Za-z][A-Za-z0-9-]*)/.exec(input.slice(lt + 1)) as RegExpExecArray;
    const tag = nameMatch[1].toLowerCase();
    let p = lt + 1 + nameMatch[0].length;
    const attrs: Array<[string, string]> = [];
    let terminated = false;

    while (p < n) {
      while (p < n && /\s/.test(input[p])) p += 1;
      if (p >= n) break;
      const ch = input[p];
      if (ch === ">") {
        terminated = true;
        p += 1;
        break;
      }
      if (ch === "/") {
        if (input[p + 1] === ">") {
          terminated = true;
          p += 2;
          break;
        }
        p += 1;
        continue;
      }
      const nameStart = p;
      while (p < n && !/[\s=/>]/.test(input[p])) p += 1;
      const attrName = input.slice(nameStart, p);
      if (!attrName) {
        p += 1;
        continue;
      }
      while (p < n && /\s/.test(input[p])) p += 1;
      let attrVal = "";
      if (input[p] === "=") {
        p += 1;
        while (p < n && /\s/.test(input[p])) p += 1;
        const quote = input[p];
        if (quote === '"' || quote === "'") {
          const endQuote = input.indexOf(quote, p + 1);
          if (endQuote === -1) {
            p = n;
            break;
          }
          attrVal = input.slice(p + 1, endQuote);
          p = endQuote + 1;
        } else {
          const valStart = p;
          while (p < n && !/[\s>]/.test(input[p])) p += 1;
          attrVal = input.slice(valStart, p);
        }
      }
      attrs.push([attrName, attrVal]);
    }

    if (!terminated) break; // EOF inside a tag: drop the partial tag.
    i = p;

    if (DROP_VOID_TAGS.has(tag)) continue;
    if (tag === "script") {
      const close = findRawTextClose(input, i, tag);
      const allowed = buildAllowedScript(attrs, input.slice(i, close.contentEnd), entries);
      if (allowed) out.push(allowed);
      i = close.after;
      continue;
    }
    if (RAWTEXT_DROP_TAGS.has(tag)) {
      i = skipRawText(input, i, tag);
      continue;
    }
    if (DROP_WITH_CONTENT_TAGS.has(tag)) {
      i = skipElementWithContent(input, i, tag);
      continue;
    }
    if (tag === "iframe") {
      const built = buildAttrs(tag, attrs, iframeAllowlist);
      if (!built.hasSrc) {
        i = skipElementWithContent(input, i, tag);
        continue;
      }
      out.push(`<iframe${built.html}></iframe>`);
      continue;
    }
    if (!ALLOWED_TAGS.has(tag)) continue; // unwrap: drop tag, keep contents.

    const built = buildAttrs(tag, attrs);
    out.push(`<${tag}${built.html}>`);
    if (!VOID_TAGS.has(tag)) stack.push(tag);
  }

  while (stack.length) {
    out.push(`</${stack.pop() as string}>`);
  }
  return out.join("");
}
