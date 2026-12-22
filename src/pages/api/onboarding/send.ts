import type { APIRoute } from "astro";
import { writeAuditLog } from "../../../lib/audit";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { sendEmail } from "../../../lib/email";
import { createAuthUserByEmail, sendAuthOobCode } from "../../../lib/firebase-auth-rest";
import {
  ONBOARDING_GLOBAL_SCOPE,
  ONBOARDING_METHODS,
  extractEmailFromContact,
  firstNameOf,
  isOnboardingGlobalScope,
  renderOnboardingEmail,
  suggestOnboardingMethod,
  type OnboardingMethod,
} from "../../../lib/onboarding";
import {
  loadEffectiveOnboardingTemplates,
  requireOnboardingChapter,
  requireOnboardingGlobalScope,
  type EffectiveOnboardingTemplates,
} from "../../../lib/onboarding-server";
import { canManageEvent } from "../../../lib/rbac";
import { syncUserDisplayNameFromMember } from "../../../lib/members";
import type { ChapterMemberRecord, DbUser, GeoHiveEnv, SessionUser } from "../../../lib/types";
import { isValidEmail } from "../../../lib/validation";

export const prerender = false;

const MAX_ITEMS_PER_REQUEST = 50;

interface SendItemInput {
  memberId?: string;
  email?: string;
  method?: string;
}

interface SendItemResult {
  memberId: string;
  ok: boolean;
  chapterCode?: string;
  skipped?: string;
  email?: string;
  method?: OnboardingMethod;
  createdUser?: boolean;
  firebaseResult?: string;
  emailSent?: boolean;
  provider?: string | null;
  warning?: string;
  error?: string;
}

async function recordSend(
  env: GeoHiveEnv,
  actor: SessionUser,
  row: {
    memberId: string;
    chapterCode: string;
    userId: string | null;
    email: string;
    method: OnboardingMethod;
    ok: boolean;
    provider: string | null;
    firebaseResult: string;
    error: string | null;
  },
): Promise<void> {
  try {
    const id = `onb_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO member_onboarding_sends (
         id, member_id, chapter_code, user_id, email, method, status,
         provider_used, firebase_result, error, sent_by_id, sent_by_email
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
    )
      .bind(
        id,
        row.memberId,
        row.chapterCode,
        row.userId,
        row.email,
        row.method,
        row.ok ? "sent" : "failed",
        row.provider,
        row.firebaseResult.slice(0, 120),
        row.error?.slice(0, 500) ?? null,
        actor.id,
        actor.email,
      )
      .run();
  } catch (err) {
    console.error("recordOnboardingSend failed:", err);
  }
}

/**
 * Onboard people (up to 50 per call; the panel chunks). With a chapter
 * code, only that chapter's people are onboarded; with `global`, items may
 * span chapters and each person is sent under their own chapter (member
 * record chapter, that chapter's resolved template, ledger/audit chapter)
 * after a per-chapter manage check. Google addresses are allowlisted in
 * D1 only; email/password addresses get a Firebase Auth user created
 * server-side plus Firebase password-reset and verification emails, then
 * our chapter template email. Sends are immediate transactional mail
 * (like roster invites) and ledger-recorded; failures are per-item so one
 * bad address never blocks the batch.
 */
export const POST: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const body = (await request.json().catch(() => ({}))) as {
    chapterCode?: string;
    items?: SendItemInput[];
  };
  const requestedScope = body.chapterCode ?? url.searchParams.get("chapter");
  const isGlobal = isOnboardingGlobalScope(requestedScope);
  let actor: SessionUser;
  let code: string;
  if (isGlobal) {
    const globalGate = await requireOnboardingGlobalScope(env, request);
    if (!globalGate.ok) return globalGate.response;
    actor = globalGate.user;
    code = ONBOARDING_GLOBAL_SCOPE;
  } else {
    const gate = await requireOnboardingChapter(env, request, requestedScope);
    if (!gate.ok) return gate.response;
    actor = gate.user;
    code = gate.code;
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    return Response.json({ error: "Select at least one person to onboard." }, { status: 400 });
  }
  if (rawItems.length > MAX_ITEMS_PER_REQUEST) {
    return Response.json(
      { error: `Send at most ${MAX_ITEMS_PER_REQUEST} people per request.` },
      { status: 400 },
    );
  }
  const seen = new Set<string>();
  const items: SendItemInput[] = [];
  for (const item of rawItems) {
    const memberId = String(item.memberId ?? "").trim();
    if (!memberId || seen.has(memberId)) continue;
    seen.add(memberId);
    items.push({ ...item, memberId });
  }

  // Effective templates + display name per chapter, loaded once per send
  // batch (a global batch can span several chapters).
  const contextByChapter = new Map<string, { effective: EffectiveOnboardingTemplates; chapterName: string }>();
  const contextFor = async (chapterCode: string) => {
    const cached = contextByChapter.get(chapterCode);
    if (cached) return cached;
    const [effective, chapter] = await Promise.all([
      loadEffectiveOnboardingTemplates(env.DB, chapterCode),
      env.DB.prepare("SELECT name FROM chapters WHERE code = ?1 LIMIT 1")
        .bind(chapterCode)
        .first<{ name: string }>()
        .catch(() => null),
    ]);
    const ctx = { effective, chapterName: chapter?.name?.trim() || chapterCode.toUpperCase() };
    contextByChapter.set(chapterCode, ctx);
    return ctx;
  };

  const results: SendItemResult[] = [];

  for (const item of items) {
    const memberId = String(item.memberId ?? "");
    try {
      const member = isGlobal
        ? await env.DB.prepare("SELECT * FROM chapter_members WHERE id = ?1").bind(memberId).first<ChapterMemberRecord>()
        : await env.DB.prepare("SELECT * FROM chapter_members WHERE id = ?1 AND chapter_code = ?2")
            .bind(memberId, code)
            .first<ChapterMemberRecord>();
      if (!member) {
        results.push({
          memberId,
          ok: false,
          skipped: "not_found",
          error: isGlobal ? "Member not found." : "Member not found in this chapter.",
        });
        continue;
      }
      if (member.user_id) {
        results.push({ memberId, ok: false, skipped: "already_linked", error: "This member already has an account." });
        continue;
      }

      // The person's own chapter drives their account, ledger row, and
      // template. In global mode re-check manage rights for that chapter.
      const memberCode = String(member.chapter_code || "").trim().toLowerCase();
      if (!memberCode || !canManageEvent(actor, memberCode) || (!isGlobal && memberCode !== code)) {
        results.push({ memberId, ok: false, skipped: "not_found", error: "Member not found in a chapter you can onboard." });
        continue;
      }
      const ctx = await contextFor(memberCode);

      const email = (String(item.email ?? "").trim() || extractEmailFromContact(member.contact)).toLowerCase();
      if (!isValidEmail(email)) {
        results.push({ memberId, ok: false, skipped: "no_email", error: "Add a valid email address first." });
        continue;
      }
      const method: OnboardingMethod =
        item.method && (ONBOARDING_METHODS as readonly string[]).includes(item.method)
          ? (item.method as OnboardingMethod)
          : suggestOnboardingMethod(email);

      let target = await env.DB.prepare("SELECT * FROM users WHERE lower(email) = ?1 LIMIT 1")
        .bind(email)
        .first<DbUser>();
      if (target?.status === "suspended") {
        await recordSend(env, actor, {
          memberId, chapterCode: memberCode, userId: target.id, email, method, ok: false,
          provider: null, firebaseResult: "", error: "Account is suspended.",
        });
        results.push({ memberId, ok: false, chapterCode: memberCode, email, method, error: "That email belongs to a suspended account." });
        continue;
      }
      if (target) {
        const other = await env.DB.prepare("SELECT id, full_name FROM chapter_members WHERE user_id = ?1 AND id != ?2 LIMIT 1")
          .bind(target.id, member.id)
          .first<{ id: string; full_name: string }>();
        if (other) {
          await recordSend(env, actor, {
            memberId, chapterCode: memberCode, userId: target.id, email, method, ok: false,
            provider: null, firebaseResult: "", error: `Account already linked to ${other.full_name}.`,
          });
          results.push({ memberId, ok: false, chapterCode: memberCode, email, method, error: `That account is already linked to ${other.full_name}.` });
          continue;
        }
      }

      let firebaseResult = method === "google" ? "allowlist-only" : "";
      let createdUid = "";
      let warning: string | undefined;

      if (method === "password") {
        const created = await createAuthUserByEmail(env, email, member.full_name);
        if (created.status === "error") {
          if (!target) {
            const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
            await env.DB.prepare(
              `INSERT INTO users (id, email, display_name, role, chapter_code, status, feature_overrides_json)
               VALUES (?1, ?2, ?3, 'member', ?4, 'invited', '{}')`,
            )
              .bind(id, email, member.full_name, memberCode)
              .run()
              .catch(() => null);
          }
          await recordSend(env, actor, {
            memberId, chapterCode: memberCode, userId: target?.id ?? null, email, method, ok: false,
            provider: null, firebaseResult: "create-failed", error: created.error,
          });
          results.push({ memberId, ok: false, chapterCode: memberCode, email, method, firebaseResult: "create-failed", error: created.error });
          continue;
        }
        firebaseResult = created.status;
        if (created.status === "created") createdUid = created.uid;
        const reset = await sendAuthOobCode(env, email, "PASSWORD_RESET");
        if (!reset.ok) {
          await recordSend(env, actor, {
            memberId, chapterCode: memberCode, userId: target?.id ?? null, email, method, ok: false,
            provider: null, firebaseResult: `${firebaseResult};reset-failed`, error: reset.error ?? "Password-reset email failed.",
          });
          results.push({
            memberId, ok: false, chapterCode: memberCode, email, method, firebaseResult,
            error: reset.error ?? "Firebase could not send the password-reset email.",
          });
          continue;
        }
        const verify = await sendAuthOobCode(env, email, "VERIFY_EMAIL");
        if (!verify.ok) warning = "Verification email could not be sent; the password-reset link usually verifies the address too.";
      }

      let createdUser = false;
      if (!target) {
        const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
        const providers = method === "password" ? JSON.stringify(["password"]) : "[]";
        await env.DB.prepare(
          `INSERT INTO users (id, email, display_name, role, chapter_code, status, feature_overrides_json, auth_providers)
           VALUES (?1, ?2, ?3, 'member', ?4, 'invited', '{}', ?5)`,
        )
          .bind(id, email, member.full_name, memberCode, providers)
          .run();
        target = await env.DB.prepare("SELECT * FROM users WHERE id = ?1").bind(id).first<DbUser>();
        createdUser = true;
      }
      if (!target) {
        results.push({ memberId, ok: false, chapterCode: memberCode, email, method, error: "Failed to create the account." });
        continue;
      }

      // Pin the Firebase UID we just created (existing accounts bind on
      // first sign-in through the normal session flow). Never overwrite a
      // UID that is already bound.
      if (createdUid) {
        await env.DB.prepare("UPDATE users SET firebase_uid = ?1 WHERE id = ?2 AND firebase_uid IS NULL")
          .bind(createdUid, target.id)
          .run()
          .catch(() => null);
      }

      await env.DB.prepare(
        `UPDATE chapter_members
         SET user_id = ?1,
             contact = CASE WHEN trim(contact) = '' OR contact NOT LIKE '%@%' THEN ?2 ELSE contact END,
             updated_by = ?3, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?4`,
      )
        .bind(target.id, email, actor.id, member.id)
        .run();
      // Align an already-existing login's display name to the directory name.
      await syncUserDisplayNameFromMember(env.DB, member.id);

      const rendered = renderOnboardingEmail({
        template: ctx.effective.templates[method],
        origin: url.origin,
        vars: {
          name: member.full_name,
          firstName: firstNameOf(member.full_name),
          email,
          chapterName: ctx.chapterName,
          chapterCode: memberCode,
          roleTitle: member.role_title || "Youth Leader",
          role: "Member",
          loginUrl: `${url.origin.replace(/\/+$/, "")}/login`,
          publicPageUrl: member.slug
            ? `https://i-gymyouth.org/members/${member.slug}`
            : "https://i-gymyouth.org/youth-leaders",
          senderName: actor.displayName,
          senderEmail: actor.email,
        },
      });
      const sendRes = await sendEmail(
        env,
        {
          to: email,
          toName: member.full_name,
          category: "invites",
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
        },
        "transactional",
        {
          requestedById: actor.id,
          requestedByEmail: actor.email,
          requestedByName: actor.displayName,
          relatedType: "chapter_member",
          relatedId: member.id,
        },
      ).catch(() => null);
      const emailSent = Boolean(sendRes?.ok);

      await recordSend(env, actor, {
        memberId, chapterCode: memberCode, userId: target.id, email, method,
        ok: emailSent, provider: sendRes?.provider ?? null, firebaseResult,
        error: emailSent ? (warning ?? null) : "Onboarding email delivery failed (see Email Oracle).",
      });
      await writeAuditLog(env, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: "chapter_member.onboarded",
        targetType: "chapter_member",
        targetId: member.id,
        metadata: { chapterCode: memberCode, method, email, userId: target.id, createdUser, emailSent, firebaseResult },
      });
      results.push({
        memberId, ok: emailSent, chapterCode: memberCode, email, method, createdUser, firebaseResult,
        emailSent, provider: sendRes?.provider ?? null,
        ...(warning ? { warning } : {}),
        ...(!emailSent ? { error: "Account is ready, but the email could not be delivered (see Email Oracle)." } : {}),
      });
    } catch (err) {
      results.push({
        memberId, ok: false,
        error: err instanceof Error ? err.message.slice(0, 200) : "Unexpected onboarding failure.",
      });
    }
  }

  const sent = results.filter((r) => r.ok).length;
  const skipped = results.filter((r) => r.skipped).length;
  return Response.json(
    { results, summary: { sent, failed: results.length - sent - skipped, skipped, total: results.length } },
    { headers: { "cache-control": "no-store" } },
  );
};
