import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import {
  ONBOARDING_GLOBAL_SCOPE,
  extractEmailFromContact,
  isOnboardingGlobalScope,
  suggestOnboardingMethod,
} from "../../../lib/onboarding";
import { requireOnboardingChapter, requireOnboardingGlobalScope } from "../../../lib/onboarding-server";
import type { ChapterMemberRecord } from "../../../lib/types";

export const prerender = false;

/**
 * People who have no GeoHive account yet (chapter_members with user_id
 * NULL), with the email already on their sheet contact when there is one,
 * whether an account already exists for that email, and the last
 * onboarding attempt. `?chapter=<code>` lists one chapter (chapter-gated
 * like the member link action); `?chapter=global` lists every chapter for
 * all-chapter-scope users only, each person tagged with their own chapter
 * so sends resolve that chapter's template server-side.
 */
export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const rawChapter = url.searchParams.get("chapter");
  const isGlobal = isOnboardingGlobalScope(rawChapter);

  let scopeCode: string;
  let scopeName: string;
  if (isGlobal) {
    const gate = await requireOnboardingGlobalScope(env, request);
    if (!gate.ok) return gate.response;
    scopeCode = ONBOARDING_GLOBAL_SCOPE;
    scopeName = "All chapters (global)";
  } else {
    const gate = await requireOnboardingChapter(env, request, rawChapter);
    if (!gate.ok) return gate.response;
    scopeCode = gate.code;
    scopeName = gate.chapterName;
  }

  const members = isGlobal
    ? await env.DB.prepare(
        `SELECT * FROM chapter_members
         WHERE user_id IS NULL
         ORDER BY chapter_code ASC, is_lead DESC, sort_order ASC, full_name ASC LIMIT 2000`,
      ).all<ChapterMemberRecord>()
    : await env.DB.prepare(
        `SELECT * FROM chapter_members
         WHERE chapter_code = ?1 AND user_id IS NULL
         ORDER BY is_lead DESC, sort_order ASC, full_name ASC LIMIT 500`,
      )
        .bind(scopeCode)
        .all<ChapterMemberRecord>();

  const lastSends = isGlobal
    ? await env.DB.prepare(
        `SELECT member_id, email, method, status, created_at FROM (
           SELECT member_id, email, method, status, created_at,
                  ROW_NUMBER() OVER (PARTITION BY member_id ORDER BY created_at DESC, id DESC) AS rn
           FROM member_onboarding_sends
         ) WHERE rn = 1`,
      )
        .all<{ member_id: string; email: string; method: string; status: string; created_at: string }>()
        .catch(() => ({ results: [] as Array<{ member_id: string; email: string; method: string; status: string; created_at: string }> }))
    : await env.DB.prepare(
        `SELECT member_id, email, method, status, created_at FROM (
           SELECT member_id, email, method, status, created_at,
                  ROW_NUMBER() OVER (PARTITION BY member_id ORDER BY created_at DESC, id DESC) AS rn
           FROM member_onboarding_sends WHERE chapter_code = ?1
         ) WHERE rn = 1`,
      )
        .bind(scopeCode)
        .all<{ member_id: string; email: string; method: string; status: string; created_at: string }>()
        .catch(() => ({ results: [] as Array<{ member_id: string; email: string; method: string; status: string; created_at: string }> }));
  const lastByMember = new Map<string, { email: string; method: string; status: string; at: string }>();
  for (const row of lastSends.results ?? []) {
    lastByMember.set(row.member_id, { email: row.email, method: row.method, status: row.status, at: row.created_at });
  }

  const accountByEmail = new Map<string, string>();
  const users = await env.DB.prepare("SELECT lower(email) AS email, status FROM users LIMIT 5000")
    .all<{ email: string; status: string }>()
    .catch(() => ({ results: [] as Array<{ email: string; status: string }> }));
  for (const row of users.results ?? []) accountByEmail.set(row.email, row.status);

  const chapterNameByCode = new Map<string, string>();
  if (isGlobal) {
    const chapterRows = await env.DB.prepare("SELECT code, name FROM chapters")
      .all<{ code: string; name: string }>()
      .catch(() => ({ results: [] as Array<{ code: string; name: string }> }));
    for (const row of chapterRows.results ?? []) {
      chapterNameByCode.set(row.code.toLowerCase(), row.name?.trim() || row.code.toUpperCase());
    }
  }

  const people = (members.results ?? []).map((m) => {
    const contactEmail = extractEmailFromContact(m.contact);
    const lastSent = lastByMember.get(m.id) ?? null;
    const personChapterCode = (m.chapter_code || scopeCode).toLowerCase();
    return {
      id: m.id,
      chapterCode: personChapterCode,
      chapterName: isGlobal
        ? (chapterNameByCode.get(personChapterCode) ?? personChapterCode.toUpperCase())
        : scopeName,
      fullName: m.full_name,
      roleTitle: m.role_title,
      institution: m.institution,
      slug: m.slug,
      published: m.published === 1,
      isLead: m.is_lead === 1,
      contactEmail,
      suggestedMethod: contactEmail ? suggestOnboardingMethod(contactEmail) : "password",
      accountStatus: contactEmail ? (accountByEmail.get(contactEmail) ?? null) : null,
      lastSent,
    };
  });

  return Response.json(
    {
      chapterCode: scopeCode,
      chapterName: scopeName,
      scope: isGlobal ? "global" : "chapter",
      people,
      summary: {
        total: people.length,
        ready: people.filter((p) => p.contactEmail).length,
        needsEmail: people.filter((p) => !p.contactEmail).length,
        sentBefore: people.filter((p) => p.lastSent?.status === "sent").length,
      },
    },
    { headers: { "cache-control": "no-store" } },
  );
};
