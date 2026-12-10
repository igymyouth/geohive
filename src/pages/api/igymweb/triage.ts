import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { isValidEmail, normalizeChapterCode } from "../../../lib/validation";
import { writeAuditLog } from "../../../lib/audit";
import type { ApplicationTriageRecord } from "../../../lib/types";

export const prerender = false;

const VALID_STATUSES = new Set<ApplicationTriageRecord["status"]>([
  "new",
  "reviewed",
  "approved",
  "archived",
]);

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "applications");
  if (!gate.ok) return gate.response;

  const res = await env.DB.prepare("SELECT * FROM application_triage ORDER BY updated_at DESC LIMIT 500").all<ApplicationTriageRecord>();
  return Response.json({ triage: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const PATCH: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "applications");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as {
    firestoreDocId?: string;
    applicantName?: string;
    applicantEmail?: string;
    location?: string;
    interest?: string;
    status?: ApplicationTriageRecord["status"];
    notes?: string;
    assignedChapterCode?: string | null;
    approveAndAddMember?: boolean;
  };

  const docId = (body.firestoreDocId || "").trim();
  if (!docId) return Response.json({ error: "firestoreDocId is required." }, { status: 400 });

  const existingTriage = await env.DB.prepare(
    "SELECT status FROM application_triage WHERE firestore_doc_id = ?1",
  )
    .bind(docId)
    .first<{ status: ApplicationTriageRecord["status"] }>();
  const status = VALID_STATUSES.has(body.status as ApplicationTriageRecord["status"])
    ? body.status!
    : (existingTriage?.status ?? (body.approveAndAddMember ? "approved" : "reviewed"));
  const chapterCode = normalizeChapterCode(body.assignedChapterCode);

  if (body.approveAndAddMember && (!chapterCode || !String(body.applicantName ?? "").trim())) {
    return Response.json(
      { error: "Approve-and-add requires an assigned chapter and applicant name." },
      { status: 400 },
    );
  }

  // Approve-and-add requires an existing chapter (chapter creation is a
  // Core-Admin Member Sheet action, not a triage side effect) and a valid
  // applicant email when one is supplied.
  if (body.approveAndAddMember && chapterCode) {
    const chapterExists = await env.DB.prepare("SELECT code FROM chapters WHERE code = ?1")
      .bind(chapterCode)
      .first<{ code: string }>();
    if (!chapterExists) {
      return Response.json(
        { error: `Chapter "${chapterCode}" does not exist. Create it in the Member Sheet first.` },
        { status: 400 },
      );
    }
    const applicantEmail = (body.applicantEmail || "").trim();
    if (applicantEmail && !isValidEmail(applicantEmail)) {
      return Response.json({ error: "Applicant email is not valid." }, { status: 400 });
    }
  }

  await env.DB.prepare(
    `INSERT INTO application_triage (
       firestore_doc_id, applicant_name, applicant_email, location, interest,
       status, notes, assigned_chapter_code, updated_by
     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
     ON CONFLICT(firestore_doc_id) DO UPDATE SET
       applicant_name = COALESCE(NULLIF(excluded.applicant_name, ''), application_triage.applicant_name),
       applicant_email = COALESCE(NULLIF(excluded.applicant_email, ''), application_triage.applicant_email),
       location = COALESCE(NULLIF(excluded.location, ''), application_triage.location),
       interest = COALESCE(NULLIF(excluded.interest, ''), application_triage.interest),
       status = excluded.status,
       notes = excluded.notes,
       assigned_chapter_code = excluded.assigned_chapter_code,
       updated_by = excluded.updated_by,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(
      docId,
      (body.applicantName || "").trim().slice(0, 120),
      (body.applicantEmail || "").trim().slice(0, 254),
      (body.location || "").trim().slice(0, 160),
      (body.interest || "").trim().slice(0, 120),
      status,
      (body.notes || "").trim().slice(0, 1000),
      chapterCode,
      user.id,
    )
    .run();

  let addedMemberId: string | null = null;
  if (body.approveAndAddMember && chapterCode && body.applicantName?.trim()) {
    const applicantName = body.applicantName.trim().slice(0, 120);
    const applicantEmail = (body.applicantEmail || "").trim().slice(0, 254);
    // Idempotent approve-and-add: retries/double-clicks reuse the member row
    // instead of inserting duplicates.
    const existingMember = applicantEmail
      ? await env.DB.prepare(
          `SELECT id FROM chapter_members
           WHERE chapter_code = ?1 AND lower(contact) = lower(?2) AND lower(full_name) = lower(?3)
           LIMIT 1`,
        )
          .bind(chapterCode, applicantEmail, applicantName)
          .first<{ id: string }>()
      : null;

    if (existingMember) {
      addedMemberId = existingMember.id;
    } else {
      addedMemberId = `mem_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      await env.DB.prepare(
        `INSERT INTO chapter_members (id, chapter_code, full_name, role_title, contact, published, updated_by)
         VALUES (?1, ?2, ?3, 'Youth Leader', ?4, 1, ?5)`,
      )
        .bind(addedMemberId, chapterCode, applicantName, applicantEmail, user.id)
        .run();
    }
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: body.approveAndAddMember ? "application.approved_to_chapter" : "application.triaged",
    targetType: "application_triage",
    targetId: docId,
    metadata: { status, chapterCode, addedMemberId },
  });

  const saved = await env.DB.prepare("SELECT * FROM application_triage WHERE firestore_doc_id = ?1")
    .bind(docId)
    .first<ApplicationTriageRecord>();
  return Response.json({ triage: saved, addedMemberId });
};
