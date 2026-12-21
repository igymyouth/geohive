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

// ---------------------------------------------------------------------------
// Safe Markdown: escape-first renderer (no raw HTML passthrough) covering
// ATX/setext headings (demoted one level so page titles keep <h1>), fenced
// code, blockquotes, hr, GFM tables, nested ordered/unordered/task lists,
// and inline code/emphasis/strikethrough/links/images/autolinks. Link and
// image targets must pass safeMarkdownUrl (http/https or root-relative);
// anything else stays as literal text. Headings keep the historical demotion
// (## -> <h3>, ### -> <h4>) so existing bios render unchanged.
// ---------------------------------------------------------------------------

const MD_HARD_BREAK = "\u0001";

function safeMarkdownUrl(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed || /[\s\u0000-\u001f\u007f\\]/.test(trimmed)) return "";
  if (trimmed.startsWith("/")) {
    try {
      const parsed = new URL(trimmed, "https://geohive.i-gymyouth.org");
      if (parsed.origin !== "https://geohive.i-gymyouth.org") return "";
      return `${parsed.pathname}${parsed.search}${parsed.hash}`.slice(0, 1000);
    } catch {
      return "";
    }
  }
  try {
    const u = new URL(trimmed);
    if (u.username || u.password) return "";
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString().slice(0, 1000);
  } catch {
    // Reject invalid URLs and unsafe schemes (javascript:, data:, ...).
  }
  return "";
}

function markdownHeadingTag(level: number): string {
  return ["h2", "h3", "h4", "h5", "h6", "h6"][Math.min(Math.max(level, 1), 6) - 1];
}

function parseMarkdownLinkDest(inner: string): { url: string; title: string } | null {
  const text = inner.trim();
  if (!text) return null;
  const readTitle = (rest: string): string | null => {
    const r = rest.trim();
    if (!r) return "";
    const m =
      r.match(/^"([^"]*)"$/) || r.match(/^'([^']*)'$/) || r.match(/^\(([^)]*)\)$/);
    return m ? m[1] : null;
  };
  if (text.startsWith("<")) {
    const end = text.indexOf(">");
    if (end < 0) return null;
    const title = readTitle(text.slice(end + 1));
    if (title === null) return null;
    return { url: text.slice(1, end), title };
  }
  const m = text.match(/^(\S+)(?:\s+([\s\S]+))?$/);
  if (!m) return null;
  const title = m[2] !== undefined ? readTitle(m[2]) : "";
  if (title === null) return null;
  return { url: m[1], title };
}

function findMarkdownLabelEnd(text: string, openBracket: number): number {
  let depth = 0;
  for (let i = openBracket; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "[") depth++;
    else if (c === "]") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function renderMarkdownInline(text: string, allowLinks = true, allowImages = true): string {
  let out = "";
  let lit = "";
  const flush = () => {
    if (lit) {
      out += escapeHtml(lit);
      lit = "";
    }
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === MD_HARD_BREAK) {
      flush();
      out += "<br>";
      i++;
      continue;
    }
    if (ch === "\\" && i + 1 < text.length && "\\`*_{}[]()#+-.!>|~<".includes(text[i + 1])) {
      lit += text[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      let run = 1;
      while (text[i + run] === "`") run++;
      const marker = "`".repeat(run);
      let close = -1;
      let search = i + run;
      while ((search = text.indexOf(marker, search)) >= 0) {
        if (text[search + run] !== "`" && text[search - 1] !== "`") {
          close = search;
          break;
        }
        search += run;
      }
      if (close >= 0) {
        let content = text.slice(i + run, close).replace(/\n/g, " ");
        if (
          content.length > 1 &&
          content.startsWith(" ") &&
          content.endsWith(" ") &&
          content.trim()
        ) {
          content = content.slice(1, -1);
        }
        flush();
        out += `<code>${escapeHtml(content)}</code>`;
        i = close + run;
        continue;
      }
      lit += marker;
      i += run;
      continue;
    }
    // Images and links: ![alt](dest) / [text](dest)
    const isImage = allowImages && ch === "!" && text[i + 1] === "[";
    const isLink = allowLinks && ch === "[";
    if (isImage || isLink) {
      const open = isImage ? i + 1 : i;
      const labelEnd = findMarkdownLabelEnd(text, open);
      if (labelEnd > open && text[labelEnd + 1] === "(") {
        let depth = 0;
        let destEnd = -1;
        for (let j = labelEnd + 1; j < text.length; j++) {
          const c = text[j];
          if (c === "\\") {
            j++;
            continue;
          }
          if (c === "(") depth++;
          else if (c === ")") {
            depth--;
            if (depth === 0) {
              destEnd = j;
              break;
            }
          }
        }
        if (destEnd > labelEnd + 1) {
          const label = text.slice(open + 1, labelEnd);
          const dest = parseMarkdownLinkDest(text.slice(labelEnd + 2, destEnd));
          const href = dest ? safeMarkdownUrl(dest.url) : "";
          if (dest && href) {
            flush();
            const titleAttr = dest.title ? ` title="${escapeHtml(dest.title)}"` : "";
            if (isImage) {
              const alt = label.replace(/[*_`~]/g, "").trim().slice(0, 500);
              out += `<img src="${escapeHtml(href)}" alt="${escapeHtml(alt)}"${titleAttr} loading="lazy">`;
            } else {
              out += `<a href="${escapeHtml(href)}"${titleAttr} target="_blank" rel="noopener noreferrer">${renderMarkdownInline(label, false, true)}</a>`;
            }
            i = destEnd + 1;
            continue;
          }
          lit += text.slice(i, destEnd + 1);
          i = destEnd + 1;
          continue;
        }
      }
      lit += ch;
      i++;
      continue;
    }
    // Autolink <https://...>
    if (allowLinks && ch === "<") {
      const end = text.indexOf(">", i + 1);
      if (end > i + 1) {
        const inner = text.slice(i + 1, end).trim();
        const href = safeMarkdownUrl(inner);
        if (href && /^[a-z][a-z0-9+.-]*:\/\//i.test(inner)) {
          flush();
          out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(inner)}</a>`;
          i = end + 1;
          continue;
        }
        lit += text.slice(i, end + 1);
        i = end + 1;
        continue;
      }
    }
    // Bare URL autolink (GFM): http(s):// or www. at a word boundary.
    const isWww = text.startsWith("www.", i);
    if (
      allowLinks &&
      (text.startsWith("http://", i) || text.startsWith("https://", i) || isWww) &&
      (i === 0 || /[\s(\[]/.test(text[i - 1]))
    ) {
      let j = i;
      while (j < text.length && !/[\s<]/.test(text[j])) j++;
      let url = text.slice(i, j);
      let trail = "";
      while (url && /[.,;:!?]$/.test(url)) {
        trail = url.slice(-1) + trail;
        url = url.slice(0, -1);
      }
      while (
        url.endsWith(")") &&
        url.split("(").length - 1 < url.split(")").length - 1
      ) {
        trail = ")" + trail;
        url = url.slice(0, -1);
      }
      const href = safeMarkdownUrl(isWww ? `https://${url}` : url);
      if (href) {
        flush();
        out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>${escapeHtml(trail)}`;
        i = j;
        continue;
      }
    }
    // Strikethrough ~~text~~
    if (ch === "~" && text[i + 1] === "~") {
      const close = text.indexOf("~~", i + 2);
      if (close > i + 2) {
        const content = text.slice(i + 2, close);
        if (content.trim() && content === content.trim() && !content.includes("\n")) {
          flush();
          out += `<del>${renderMarkdownInline(content, allowLinks, allowImages)}</del>`;
          i = close + 2;
          continue;
        }
      }
      lit += "~~";
      i += 2;
      continue;
    }
    // Emphasis: ***both*** / **bold** / *italic* (and _ variants).
    if (ch === "*" || ch === "_") {
      let run = 1;
      while (text[i + run] === ch) run++;
      let handled = false;
      for (const use of [3, 2, 1].filter((n) => n <= run)) {
        const after = text[i + use];
        if (!after || /\s/.test(after)) continue;
        if (ch === "_" && i > 0 && /[\w]/.test(text[i - 1])) continue;
        const marker = ch.repeat(use);
        let close = -1;
        let search = i + use;
        while ((search = text.indexOf(marker, search)) >= 0) {
          const before = text[search - 1];
          if (!before || /\s/.test(before)) {
            search += use;
            continue;
          }
          if (ch === "_" && /[\w]/.test(text[search + use] || "")) {
            search += use;
            continue;
          }
          close = search;
          break;
        }
        if (close < 0) continue;
        const content = text.slice(i + use, close);
        if (!content.trim()) continue;
        flush();
        const inner = renderMarkdownInline(content, allowLinks, allowImages);
        out +=
          use === 3
            ? `<strong><em>${inner}</em></strong>`
            : use === 2
              ? `<strong>${inner}</strong>`
              : `<em>${inner}</em>`;
        i = close + use;
        // Leftover marker chars from a longer run stay literal next pass.
        handled = true;
        break;
      }
      if (handled) continue;
      lit += ch.repeat(run);
      i += run;
      continue;
    }
    lit += ch;
    i++;
  }
  flush();
  return out;
}

interface MarkdownListMarker {
  indent: number;
  ordered: boolean;
  markerKey: string;
  number: number;
  content: string;
  contentIndent: number;
}

function matchMarkdownListMarker(line: string): MarkdownListMarker | null {
  const ul = line.match(/^(\s*)([-*+])(\s+)(.*)$/);
  if (ul) {
    return {
      indent: ul[1].length,
      ordered: false,
      markerKey: ul[2],
      number: 0,
      content: ul[4],
      contentIndent: ul[1].length + ul[2].length + ul[3].length,
    };
  }
  const ol = line.match(/^(\s*)(\d{1,9})([.)])(\s+)(.*)$/);
  if (ol) {
    return {
      indent: ol[1].length,
      ordered: true,
      markerKey: ol[3],
      number: parseInt(ol[2], 10),
      content: ol[5],
      contentIndent: ol[1].length + ol[2].length + 1 + ol[4].length,
    };
  }
  return null;
}

function splitMarkdownTableRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "\\" && t[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (t[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += t[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function markdownTableAligns(lines: string[], i: number): string[] | null {
  if (!lines[i] || !lines[i].includes("|") || i + 1 >= lines.length) return null;
  const header = splitMarkdownTableRow(lines[i]);
  const delim = splitMarkdownTableRow(lines[i + 1]);
  if (header.length !== delim.length || delim.length === 0) return null;
  const aligns: string[] = [];
  for (const cell of delim) {
    if (!/^:?-{1,}:?$/.test(cell)) return null;
    aligns.push(
      cell.startsWith(":") && cell.endsWith(":")
        ? "center"
        : cell.endsWith(":")
          ? "right"
          : cell.startsWith(":")
            ? "left"
            : "",
    );
  }
  return aligns;
}

function isMarkdownBlockStart(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/^(```+|~~~+)/.test(t)) return true;
  if (/^#{1,6}(\s|$)/.test(t)) return true;
  if (t.startsWith(">")) return true;
  if (/^([-*_])(\s*\1){2,}$/.test(t)) return true;
  if (matchMarkdownListMarker(line)) return true;
  return false;
}

function renderMarkdownBlocks(md: string): string[] {
  const lines = md
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/^\t+/, (m) => " ".repeat(m.length * 4)));
  const blocks: string[] = [];
  let i = 0;

  const renderList = (start: number): number => {
    const first = matchMarkdownListMarker(lines[start]);
    if (!first) return start + 1;
    const baseIndent = first.indent;
    const sameList = (m: MarkdownListMarker) =>
      m.ordered === first.ordered && m.markerKey === first.markerKey;
    const items: string[][] = [];
    let ended = false;
    while (i < lines.length && !ended) {
      const m = matchMarkdownListMarker(lines[i]);
      if (!m || m.indent !== baseIndent || !sameList(m)) break;
      const contentLines: string[] = [m.content];
      i++;
      while (i < lines.length) {
        const raw = lines[i];
        if (!raw.trim()) {
          let j = i + 1;
          while (j < lines.length && !lines[j].trim()) j++;
          if (j >= lines.length) {
            i = j;
            ended = true;
            break;
          }
          const nm = matchMarkdownListMarker(lines[j]);
          if (nm && nm.indent === baseIndent && sameList(nm)) {
            i = j;
            break;
          }
          if ((lines[j].match(/^\s*/)?.[0].length ?? 0) >= m.contentIndent) {
            contentLines.push("");
            i++;
            continue;
          }
          i = j;
          ended = true;
          break;
        }
        const nm = matchMarkdownListMarker(raw);
        if (nm && nm.indent === baseIndent && sameList(nm)) break;
        const indent = raw.match(/^\s*/)?.[0].length ?? 0;
        if (indent >= m.contentIndent) {
          contentLines.push(raw.slice(m.contentIndent));
          i++;
          continue;
        }
        if (isMarkdownBlockStart(raw)) {
          ended = true;
          break;
        }
        contentLines.push(raw.trim());
        i++;
      }
      items.push(contentLines);
    }
    const tag = first.ordered ? "ol" : "ul";
    const startAttr =
      first.ordered && first.number !== 1 ? ` start="${first.number}"` : "";
    const rendered = items.map((contentLines) => {
      const rawTask = contentLines[0].match(/^\[(x|X| )\] ([\s\S]*)$/);
      if (rawTask) {
        const checked = rawTask[1].toLowerCase() === "x" ? " checked" : "";
        const restLines = [rawTask[2], ...contentLines.slice(1)];
        let rest = renderMarkdownBlocks(restLines.join("\n")).join("\n");
        const restP = rest.match(/^<p>([\s\S]*)<\/p>$/);
        if (restP) rest = restP[1];
        return `<li><input type="checkbox" disabled${checked}> ${rest}</li>`;
      }
      let html = renderMarkdownBlocks(contentLines.join("\n")).join("\n");
      const singleP = html.match(/^<p>([\s\S]*)<\/p>$/);
      if (singleP) html = singleP[1];
      return `<li>${html}</li>`;
    });
    blocks.push(`<${tag}${startAttr}>\n${rendered.join("\n")}\n</${tag}>`);
    return i;
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    // Fenced code block.
    const fence = line.match(/^\s{0,3}(```+|~~~+)([^`~]*)$/);
    if (fence && (fence[1][0] !== "`" || !fence[2]?.includes("`"))) {
      const markerChar = fence[1][0];
      const fenceLen = fence[1].length;
      const info = (fence[2] || "").trim().split(/\s+/)[0] || "";
      const lang = /^[a-zA-Z0-9_-]+$/.test(info) ? info : "";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length) {
        const close = lines[i].match(/^\s{0,3}(```+|~~~+)\s*$/);
        if (close && close[1][0] === markerChar && close[1].length >= fenceLen) {
          i++;
          break;
        }
        codeLines.push(lines[i]);
        i++;
      }
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      const body = codeLines.length ? `${escapeHtml(codeLines.join("\n"))}\n` : "";
      blocks.push(`<pre><code${cls}>${body}</code></pre>`);
      continue;
    }
    // ATX heading (## -> <h3> etc: demoted, see header note).
    const heading = line.match(/^\s{0,3}(#{1,6})(?:\s+(.*?))?\s*$/);
    if (heading && (heading[2] !== undefined || /^#{1,6}\s*$/.test(trimmed))) {
      const tag = markdownHeadingTag(heading[1].length);
      const content = (heading[2] || "").replace(/\s+#+\s*$/, "");
      blocks.push(`<${tag}>${renderMarkdownInline(content)}</${tag}>`);
      i++;
      continue;
    }
    // Setext heading.
    if (i + 1 < lines.length && /^[ \t]*(=+|-+)[ \t]*$/.test(lines[i + 1])) {
      const level = lines[i + 1].trim().startsWith("=") ? 1 : 2;
      const tag = markdownHeadingTag(level);
      blocks.push(`<${tag}>${renderMarkdownInline(trimmed)}</${tag}>`);
      i += 2;
      continue;
    }
    // Thematic break.
    if (/^([-*_])(\s*\1){2,}$/.test(trimmed)) {
      blocks.push("<hr>");
      i++;
      continue;
    }
    // Blockquote.
    if (/^\s{0,3}>/.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) {
        inner.push(lines[i].replace(/^\s{0,3}>\s?/, ""));
        i++;
      }
      const innerHtml = renderMarkdownBlocks(inner.join("\n")).join("\n");
      blocks.push(`<blockquote>\n${innerHtml}\n</blockquote>`);
      continue;
    }
    // GFM table.
    const aligns = markdownTableAligns(lines, i);
    if (aligns) {
      const header = splitMarkdownTableRow(line);
      const cell = (text: string, align: string, head: boolean) => {
        const tag = head ? "th" : "td";
        const style = align ? ` style="text-align:${align}"` : "";
        return `<${tag}${style}>${renderMarkdownInline(text)}</${tag}>`;
      };
      let html = `<table>\n<thead>\n<tr>${header.map((c, cIdx) => cell(c, aligns[cIdx], true)).join("")}</tr>\n</thead>`;
      i += 2;
      const rows: string[] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        const cells = splitMarkdownTableRow(lines[i]);
        while (cells.length < header.length) cells.push("");
        rows.push(
          `<tr>${cells.slice(0, header.length).map((c, cIdx) => cell(c, aligns[cIdx], false)).join("")}</tr>`,
        );
        i++;
      }
      if (rows.length) html += `\n<tbody>\n${rows.join("\n")}\n</tbody>`;
      html += "\n</table>";
      blocks.push(html);
      continue;
    }
    // Lists.
    if (matchMarkdownListMarker(line)) {
      i = renderList(i);
      continue;
    }
    // Paragraph: consecutive lines until a blank line or another block.
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      if (!cur.trim()) break;
      if (paraLines.length > 0) {
        if (/^[ \t]*(=+|-+)[ \t]*$/.test(cur)) break;
        if (isMarkdownBlockStart(cur)) break;
        if (markdownTableAligns(lines, i)) break;
      }
      paraLines.push(cur);
      i++;
    }
    const text = paraLines
      .map((l, idx) => {
        const hard =
          idx < paraLines.length - 1 && (/ {2,}$/.test(l) || /[^\\]\\$/.test(l));
        const body = l.trim().replace(/\\$/, "");
        return idx < paraLines.length - 1 ? body + (hard ? MD_HARD_BREAK : " ") : body;
      })
      .join("");
    blocks.push(`<p>${renderMarkdownInline(text)}</p>`);
  }
  return blocks;
}

export function formatSimpleMarkdown(md: string): string {
  // Literal "\n" sequences (e.g. text seeded via SQL, where '\n' is not an
  // escape) are treated as real line breaks.
  return renderMarkdownBlocks((md || "").replace(/\\n/g, "\n")).join("\n");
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
  } else if (key === "geohive.onboarding_email" || /^geohive\.onboarding_email\.[a-z]{2}$/.test(key)) {
    // Partial shape: google/password variants are optional (inheritance),
    // but any present variant must carry sane subject/body lengths. The
    // onboarding API is the normal writer; this guards generic config PUTs.
    for (const variantKey of ["google", "password"]) {
      const variant = obj[variantKey];
      if (variant === undefined || variant === null) continue;
      if (!variant || typeof variant !== "object" || Array.isArray(variant)) {
        return { ok: false, error: `Onboarding "${variantKey}" template must be an object or omitted.` };
      }
      const v = variant as Record<string, unknown>;
      const subject = String(v.subject ?? "").trim();
      const body = String(v.body ?? "").trim();
      if (subject.length < 3 || subject.length > 160) {
        return { ok: false, error: `Onboarding "${variantKey}" subject must be 3–160 characters.` };
      }
      if (body.length < 10 || body.length > 4000) {
        return { ok: false, error: `Onboarding "${variantKey}" body must be 10–4000 characters.` };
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
