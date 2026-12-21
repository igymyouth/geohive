import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { extractEmailFromContact, suggestOnboardingMethod } from "../../../lib/onboarding";
import { requireOnboardingChapter } from "../../../lib/onboarding-server";
import type { ChapterMemberRecord } from "../../../lib/types";

export const prerender = false;

/**
 * People in one chapter who have no GeoHive account yet (chapter_members
 * with user_id NULL), with the email already on their sheet contact when
 * there is one, whether an account already exists for that email, and the
 * last onboarding attempt. Chapter-gated like the member link action.
 */
export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireOnboardingChapter(env, request, url.searchParams.get("chapter"));
  if (!gate.ok) return gate.response;

  const members = await env.DB.prepare(
    `SELECT * FROM chapter_members
     WHERE chapter_code = ?1 AND user_id IS NULL
     ORDER BY is_lead DESC, sort_order ASC, full_name ASC LIMIT 500`,
  )
    .bind(gate.code)
    .all<ChapterMemberRecord>();

  const lastSends = await env.DB.prepare(
    `SELECT member_id, email, method, status, created_at FROM (
       SELECT member_id, email, method, status, created_at,
              ROW_NUMBER() OVER (PARTITION BY member_id ORDER BY created_at DESC, id DESC) AS rn
       FROM member_onboarding_sends WHERE chapter_code = ?1
     ) WHERE rn = 1`,
  )
    .bind(gate.code)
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

  const people = (members.results ?? []).map((m) => {
    const contactEmail = extractEmailFromContact(m.contact);
    const lastSent = lastByMember.get(m.id) ?? null;
    return {
      id: m.id,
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
      chapterCode: gate.code,
      chapterName: gate.chapterName,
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
