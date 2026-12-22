import { escapeHtml, isValidEmail } from "./validation";

/**
 * Member onboarding: chapter coordinators invite not-yet-linked directory
 * members into GeoHive from the Members Sheet. Google-address people are
 * allowlisted in D1 and told to Continue with Google; everyone else gets a
 * Firebase email/password account created for them plus Firebase's own
 * password-reset/verification emails. Templates are plain text with
 * {{placeholders}}: one global template in cms_configs
 * (geohive.onboarding_email), with optional per-chapter overrides
 * (geohive.onboarding_email.<code>) resolved per variant
 * (chapter -> global -> built-in default).
 */

export type OnboardingMethod = "google" | "password";

export interface OnboardingTemplateVariant {
  subject: string;
  body: string;
}

export interface OnboardingTemplates {
  google: OnboardingTemplateVariant;
  password: OnboardingTemplateVariant;
}

export const ONBOARDING_METHODS: readonly OnboardingMethod[] = ["google", "password"];

/** Placeholders coordinators may use in template subject/body. */
export const ONBOARDING_PLACEHOLDERS: readonly string[] = [
  "name",
  "firstName",
  "email",
  "chapterName",
  "chapterCode",
  "roleTitle",
  "role",
  "loginUrl",
  "publicPageUrl",
  "senderName",
  "senderEmail",
];

export const ONBOARDING_GLOBAL_CONFIG_KEY = "geohive.onboarding_email";

/**
 * Scope value for the onboarding chapter dropdown's Global option: people
 * from every chapter in one list (all-chapter-scope users only). It is not
 * a chapter code (normalizeChapterCode rejects it), so routes must branch
 * on it before chapter gating.
 */
export const ONBOARDING_GLOBAL_SCOPE = "global";

export function isOnboardingGlobalScope(raw: string | null | undefined): boolean {
  return typeof raw === "string" && raw.trim().toLowerCase() === ONBOARDING_GLOBAL_SCOPE;
}

export function onboardingConfigKey(chapterCode: string): string {
  return `geohive.onboarding_email.${chapterCode.toLowerCase()}`;
}

/** Default method by address: Gmail/Google addresses use Google sign-in. */
export function suggestOnboardingMethod(email: string): OnboardingMethod {
  const lowered = email.trim().toLowerCase();
  return lowered.endsWith("@gmail.com") || lowered.endsWith("@googlemail.com") ? "google" : "password";
}

/** Pull the first plausible email out of a free-text sheet contact cell. */
export function extractEmailFromContact(contact: string | null | undefined): string {
  const text = String(contact ?? "");
  const match = text.match(/[^\s<>,;]+@[^\s<>,;]+\.[^\s<>,;]+/);
  if (!match) return "";
  const candidate = match[0].replace(/^[([{]+/, "").replace(/[)\].,!?]+$/, "").toLowerCase();
  return isValidEmail(candidate) ? candidate : "";
}

const SUBJECT_MIN = 3;
const SUBJECT_MAX = 160;
const BODY_MIN = 10;
const BODY_MAX = 4000;

function parseVariant(raw: unknown, label: string, errors: string[]): OnboardingTemplateVariant | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    errors.push(`${label} template is required.`);
    return null;
  }
  const subject = String((raw as { subject?: unknown }).subject ?? "").replace(/\s+/g, " ").trim();
  const body = String((raw as { body?: unknown }).body ?? "").trim();
  if (subject.length < SUBJECT_MIN || subject.length > SUBJECT_MAX) {
    errors.push(`${label} subject must be ${SUBJECT_MIN}–${SUBJECT_MAX} characters.`);
  }
  if (body.length < BODY_MIN || body.length > BODY_MAX) {
    errors.push(`${label} body must be ${BODY_MIN}–${BODY_MAX} characters.`);
  }
  return { subject, body };
}

/** Validate one template variant on its own (partial global/chapter writes). */
export function parseOnboardingVariant(
  raw: unknown,
  label: string,
): { ok: true; variant: OnboardingTemplateVariant } | { ok: false; error: string } {
  const errors: string[] = [];
  const variant = parseVariant(raw, label, errors);
  if (!variant || errors.length > 0) return { ok: false, error: errors[0] || `Invalid ${label} template.` };
  return { ok: true, variant };
}

/** Partial stored shape: either variant may be absent (inherit/fallback). */
export interface StoredOnboardingTemplates {
  google?: OnboardingTemplateVariant;
  password?: OnboardingTemplateVariant;
}

/** Parse a stored cms_configs value leniently: invalid variants are dropped. */
export function parseStoredOnboardingTemplates(raw: unknown): StoredOnboardingTemplates {
  const out: StoredOnboardingTemplates = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const key of ONBOARDING_METHODS) {
    const parsed = parseOnboardingVariant((raw as Record<string, unknown>)[key], key);
    if (parsed.ok) out[key] = parsed.variant;
  }
  return out;
}

export type OnboardingTemplateSource = "chapter" | "global" | "default";

/**
 * Effective templates per variant: chapter override wins, then the global
 * template, then the built-in defaults. Sources are reported so the editor
 * can show where each variant comes from.
 */
export function resolveOnboardingTemplates(
  globalStored: StoredOnboardingTemplates,
  chapterStored: StoredOnboardingTemplates,
): { templates: OnboardingTemplates; sources: Record<OnboardingMethod, OnboardingTemplateSource> } {
  const pick = (method: OnboardingMethod): { variant: OnboardingTemplateVariant; source: OnboardingTemplateSource } => {
    if (chapterStored[method]) return { variant: chapterStored[method]!, source: "chapter" };
    if (globalStored[method]) return { variant: globalStored[method]!, source: "global" };
    return { variant: DEFAULT_ONBOARDING_TEMPLATES[method], source: "default" };
  };
  const google = pick("google");
  const password = pick("password");
  return {
    templates: { google: google.variant, password: password.variant },
    sources: { google: google.source, password: password.source },
  };
}

export function parseOnboardingTemplates(
  raw: unknown,
): { ok: true; templates: OnboardingTemplates } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Onboarding template must be a plain object with google and password variants." };
  }
  const errors: string[] = [];
  const google = parseVariant((raw as { google?: unknown }).google, "Google", errors);
  const password = parseVariant((raw as { password?: unknown }).password, "Email/password", errors);
  if (errors.length > 0 || !google || !password) {
    return { ok: false, error: errors[0] || "Invalid onboarding template." };
  }
  return { ok: true, templates: { google, password } };
}

export const DEFAULT_ONBOARDING_TEMPLATES: OnboardingTemplates = {
  google: {
    subject: "You're invited to I-GYM GeoHive — sign in with Google",
    body: [
      "Hi {{name}},",
      "",
      "{{senderName}} has added you to GeoHive for the {{chapterName}} chapter, so you can keep your I-GYM member page up to date and plan outreach in your community.",
      "",
      "Sign in with Google using this email address:",
      "{{loginUrl}}",
      "",
      "Choose “Continue with Google” and pick the Google account for {{email}}. That is all you need — no password to remember.",
      "",
      "Your public member page:",
      "{{publicPageUrl}}",
      "",
      "Questions? Just reply to this email or write to igymyouth@gmail.com.",
    ].join("\n"),
  },
  password: {
    subject: "Your I-GYM GeoHive account is ready — set your password",
    body: [
      "Hi {{name}},",
      "",
      "{{senderName}} has set up your GeoHive account for the {{chapterName}} chapter, so you can keep your I-GYM member page up to date and plan outreach in your community.",
      "",
      "Firebase has also emailed you directly from the igym-geohive project:",
      "1. Open the password-reset email and set your own password.",
      "2. Open the verification email and verify {{email}}.",
      "Then sign in (no new password is ever sent by email):",
      "{{loginUrl}}",
      "",
      "Your public member page:",
      "{{publicPageUrl}}",
      "",
      "Questions? Just reply to this email or write to igymyouth@gmail.com.",
    ].join("\n"),
  },
};

export interface OnboardingRenderVars {
  name: string;
  firstName: string;
  email: string;
  chapterName: string;
  chapterCode: string;
  roleTitle: string;
  role: string;
  loginUrl: string;
  publicPageUrl: string;
  senderName: string;
  senderEmail: string;
}

function substitute(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : whole,
  );
}

function onboardingFooter(vars: OnboardingRenderVars, origin: string): { text: string; html: string } {
  const privacyUrl = `${origin.replace(/\/+$/, "")}/privacy`;
  return {
    text: [
      "",
      `This email was sent to ${vars.email} because it is listed for the ${vars.chapterName} chapter in GeoHive.`,
      "If you were not expecting this, you can ignore it or contact igymyouth@gmail.com.",
      "Under 16? Please use GeoHive only with parent, guardian, or educator permission.",
      "",
      "— International Geoscience Youth Movement (I-GYM) · Supported by IGEO",
      `Privacy Policy: ${privacyUrl} · Contact: igymyouth@gmail.com`,
    ].join("\n"),
    html: `<p style="font-size: 13px; color: #5F4A38; border-top: 1px solid #D8BE9C; padding-top: 12px;">
        This email was sent to ${escapeHtml(vars.email)} because it is listed for the ${escapeHtml(vars.chapterName)} chapter in GeoHive.
        If you were not expecting this, ignore it or write to
        <a href="mailto:igymyouth@gmail.com" style="color: #B04E17;">igymyouth@gmail.com</a> ·
        <a href="${escapeHtml(privacyUrl)}" style="color: #B04E17;">Privacy Policy</a>.
        Under 16? Please use GeoHive only with parent, guardian, or educator permission.
      </p>
      <p style="font-size: 13px; color: #5F4A38;">
        International Geoscience Youth Movement (I-GYM) · Supported by IGEO
      </p>`,
  };
}

/**
 * Render one template variant for one person. The body is plain text;
 * values are substituted first, then the text version is used as-is and the
 * HTML version escapes everything, wrapping paragraphs and turning a line
 * that is exactly the login/public-page URL into a survey-sheet button.
 * Unknown {{placeholders}} are left untouched so typos stay visible.
 */
export function renderOnboardingEmail(input: {
  template: OnboardingTemplateVariant;
  vars: OnboardingRenderVars;
  origin: string;
}): { subject: string; text: string; html: string } {
  const vars = input.vars as unknown as Record<string, string>;
  const subject = substitute(input.template.subject, vars).replace(/\s+/g, " ").trim().slice(0, 200);
  const body = substitute(input.template.body, vars).trim();
  const footer = onboardingFooter(input.vars, input.origin);
  const text = `${body}\n${footer.text}`;

  const buttonLine = (url: string, label: string) =>
    `<p style="margin: 16px 0;"><a href="${escapeHtml(url)}" style="display: inline-block; padding: 10px 18px; background: #B04E17; color: #fff; text-decoration: none; font-weight: 600;">${label}</a></p>`;
  const linkLine = (url: string) =>
    `<p style="margin: 10px 0;"><a href="${escapeHtml(url)}" style="color: #B04E17;">${escapeHtml(url)}</a></p>`;

  const htmlParts: string[] = [];
  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length > 0) {
      htmlParts.push(`<p style="margin: 10px 0;">${paragraph.map(escapeHtml).join("<br>")}</p>`);
      paragraph = [];
    }
  };
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === input.vars.loginUrl) {
      flushParagraph();
      htmlParts.push(buttonLine(trimmed, "Sign in to GeoHive"));
    } else if (trimmed === input.vars.publicPageUrl) {
      flushParagraph();
      htmlParts.push(linkLine(trimmed));
    } else if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      flushParagraph();
      htmlParts.push(linkLine(trimmed));
    } else if (trimmed === "") {
      flushParagraph();
    } else {
      paragraph.push(line.replace(/\s+$/, ""));
    }
  }
  flushParagraph();

  const html = `
    <div style="font-family: Figtree, Arial, sans-serif; color: #2B1D12; max-width: 560px; margin: 0 auto; padding: 24px; background: #FFFBF3; border: 1px solid #D8BE9C;">
      <p style="font-family: monospace; font-size: 12px; letter-spacing: 0.1em; color: #B04E17; text-transform: uppercase;">I-GYM GeoHive · Member Onboarding</p>
      <h2 style="margin: 8px 0 12px; font-size: 1.15rem;">${escapeHtml(subject)}</h2>
      ${htmlParts.join("")}
      ${footer.html}
    </div>
  `.trim();

  return { subject, text, html };
}

export function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || fullName.trim();
}
