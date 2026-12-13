import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { canReadApplications } from "../../../lib/rbac";
import { verifyRunnerSecret } from "../../../lib/github";
import { fetchFirestoreCollection } from "../../../lib/firestore";
import { sendEmail } from "../../../lib/email";
import { escapeHtml } from "../../../lib/validation";
import { writeAuditLog } from "../../../lib/audit";

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const isRunner = await verifyRunnerSecret(request, env, "NOTIFY_TOKEN");
  const user = isRunner ? null : await getSessionUser(request, env);
  if (!isRunner && !user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isRunner && !canReadApplications(user)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const saRaw = env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!saRaw) {
    return Response.json({ error: "FIREBASE_SERVICE_ACCOUNT is not configured." }, { status: 400 });
  }

  const docs = await fetchFirestoreCollection(saRaw, "Applications");
  const seenRes = await env.DB.prepare(
    "SELECT firestore_doc_id, notified_at FROM application_triage",
  ).all<{ firestore_doc_id: string; notified_at: string | null }>();

  const seenIds = new Set<string>();
  for (const row of seenRes.results ?? []) {
    seenIds.add(row.firestore_doc_id);
  }

  // Any existing triage row (manually triaged or previously notified) means
  // admins already know about this application — never re-email it.
  const unseen = docs.filter((d) => !seenIds.has(d.id));
  if (unseen.length === 0) {
    return Response.json({ ok: true, newCount: 0, emailed: false });
  }

  const adminsRes = await env.DB.prepare(
    `SELECT u.email, u.display_name FROM users u
     JOIN rbac_roles r ON r.slug = u.role
     WHERE r.base_role = 'core_admin' AND u.status = 'active'`,
  ).all<{ email: string; display_name: string }>();
  const recipients = (adminsRes.results ?? []).map((a) => a.email);
  if (recipients.length === 0 && env.EMAIL_REPLY_TO) {
    recipients.push(env.EMAIL_REPLY_TO);
  }

  const lines = unseen.slice(0, 20).map((d) => {
    const name = String(d.data.name || "Unknown");
    const email = String(d.data.email || "");
    const loc = String(d.data.location || "");
    const interest = String(d.data.interest || "");
    return `- ${name} (${email}) · ${loc} · ${interest}`;
  });

  const dashboardUrl = `${url.origin}/dashboard`;
  let emailed = false;
  for (const recipient of recipients) {
    const res = await sendEmail(
      env,
      {
        to: recipient,
        category: "applications",
        subject: `${unseen.length} new I-GYM application(s) awaiting triage`,
        text: [`${unseen.length} new submission(s) in Firestore Applications:`, "", ...lines, "", `Open Control Centre: ${dashboardUrl}`].join("\n"),
        html: `<div style="font-family: Figtree, Arial, sans-serif; color: #2B1D12; max-width: 600px; padding: 20px; background: #FFFBF3; border: 1px solid #D8BE9C;">
          <h3 style="margin-top: 0;">${unseen.length} New /get-involved Application(s)</h3>
          <ul>${unseen
            .slice(0, 20)
            .map(
              (d) =>
                `<li><strong>${escapeHtml(String(d.data.name || "Unknown"))}</strong> (${escapeHtml(String(d.data.email || ""))}) — ${escapeHtml(String(d.data.location || ""))} [${escapeHtml(String(d.data.interest || ""))}]</li>`,
            )
            .join("")}</ul>
          <p><a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;padding:10px 16px;background:#B04E17;color:#fff;text-decoration:none;font-weight:600;">Triage in GeoHive</a></p>
        </div>`,
      },
      "transactional",
      {
        relatedType: "application_triage",
        relatedId: "digest",
        requestedById: user?.id ?? null,
        requestedByEmail: user?.email ?? "cron@geohive",
        requestedByName: user?.displayName ?? null,
      },
    );
    if (res.ok) emailed = true;
  }

  // Only mark applications seen when the digest was actually delivered;
  // otherwise they stay unseen and the next cron run retries the digest.
  // Only the detailed first 20 (the ones actually listed) get marked.
  for (const d of emailed ? unseen.slice(0, 20) : []) {
    await env.DB.prepare(
      `INSERT INTO application_triage (
         firestore_doc_id, applicant_name, applicant_email, location, interest, status, notified_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, 'new', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
       ON CONFLICT(firestore_doc_id) DO UPDATE SET
         notified_at = COALESCE(application_triage.notified_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
    )
      .bind(
        d.id,
        String(d.data.name || "").slice(0, 120),
        String(d.data.email || "").slice(0, 254),
        String(d.data.location || "").slice(0, 160),
        String(d.data.interest || "").slice(0, 120),
      )
      .run();
  }

  await writeAuditLog(env, {
    actorId: user?.id ?? null,
    actorEmail: user?.email ?? "cron@geohive",
    action: "applications.digest_checked",
    targetType: "application_triage",
    targetId: "digest",
    metadata: { newCount: unseen.length, emailed },
  });

  return Response.json({ ok: true, newCount: unseen.length, emailed });
};
