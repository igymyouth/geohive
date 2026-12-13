import { escapeHtml } from "./validation";

/**
 * Roster allowlist mail: sent when a Core Admin invites a new user to
 * GeoHive and when an existing member's role changes. Deliberately plain
 * text-first templates in the established GeoHive survey-sheet style; the
 * login link carries no token — access still requires the invited email to
 * be on the roster and a verified Firebase sign-in.
 */

export type InviteEmailKind = "invite" | "role_change";

export interface InviteEmailInput {
  origin: string;
  kind: InviteEmailKind;
  recipientName: string;
  recipientEmail: string;
  /** Display label for the new role (template name, falling back to slug). */
  roleLabel: string;
  roleSlug: string;
  chapterCode?: string | null;
  /** Display label for the previous role (role_change only). */
  previousRoleLabel?: string | null;
}

export function buildInviteEmail(input: InviteEmailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const origin = input.origin.replace(/\/+$/, "");
  const loginUrl = `${origin}/login`;
  const privacyUrl = `${origin}/privacy`;
  const roleText = input.chapterCode
    ? `${input.roleLabel} (${input.chapterCode.toUpperCase()})`
    : input.roleLabel;
  const isInvite = input.kind === "invite";

  const subject = isInvite
    ? "You're invited to I-GYM GeoHive"
    : "Your I-GYM GeoHive role changed";

  const introLines = isInvite
    ? [
        `${input.recipientName} has been added to the GeoHive allowlist as ${roleText}.`,
        "",
        "Sign in with this email address:",
        loginUrl,
        "",
        "Continue with Google using this email address (recommended).",
        "If you use email/password sign-in instead, verify your email address first;",
        "use “Forgot / Set Password?” on the login page if you have not set one yet.",
      ]
    : [
        `${input.recipientName}, your GeoHive role changed${input.previousRoleLabel ? ` from ${input.previousRoleLabel}` : ""} to ${roleText}.`,
        "",
        "Sign in here:",
        loginUrl,
        "",
        "Your dashboard permissions update on your next sign-in.",
      ];

  const text = [
    `Hi ${input.recipientName},`,
    "",
    ...introLines,
    "",
    `This email was sent to ${input.recipientEmail} because it is on the GeoHive roster.`,
    "If you were not expecting this, you can ignore it or contact igymyouth@gmail.com.",
    "",
    "— International Geoscience Youth Movement (I-GYM) · Supported by IGEO",
    `Privacy Policy: ${privacyUrl} · Contact: igymyouth@gmail.com`,
  ].join("\n");

  const bodyHtml = introLines
    .map((line) =>
      line === ""
        ? ""
        : line === loginUrl
          ? `<p style="margin: 16px 0;"><a href="${escapeHtml(loginUrl)}" style="display: inline-block; padding: 10px 18px; background: #B04E17; color: #fff; text-decoration: none; font-weight: 600;">Sign in to GeoHive</a></p>`
          : `<p style="margin: 10px 0;">${escapeHtml(line)}</p>`,
    )
    .join("");

  const html = `
    <div style="font-family: Figtree, Arial, sans-serif; color: #2B1D12; max-width: 560px; margin: 0 auto; padding: 24px; background: #FFFBF3; border: 1px solid #D8BE9C;">
      <p style="font-family: monospace; font-size: 12px; letter-spacing: 0.1em; color: #B04E17; text-transform: uppercase;">I-GYM GeoHive · ${isInvite ? "Roster Invite" : "Role Change"}</p>
      <h2 style="margin: 8px 0 12px; font-size: 1.15rem;">${isInvite ? "You're invited to GeoHive" : "Your GeoHive role changed"}</h2>
      <p>Hi ${escapeHtml(input.recipientName)},</p>
      ${bodyHtml}
      <p style="font-size: 13px; color: #5F4A38; border-top: 1px solid #D8BE9C; padding-top: 12px;">
        This email was sent to ${escapeHtml(input.recipientEmail)} because it is on the GeoHive roster.
        If you were not expecting this, ignore it or write to
        <a href="mailto:igymyouth@gmail.com" style="color: #B04E17;">igymyouth@gmail.com</a> ·
        <a href="${escapeHtml(privacyUrl)}" style="color: #B04E17;">Privacy Policy</a>.
      </p>
      <p style="font-size: 13px; color: #5F4A38;">
        International Geoscience Youth Movement (I-GYM) · Supported by IGEO
      </p>
    </div>
  `.trim();

  return { subject, text, html };
}
