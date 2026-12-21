import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { canManageEvent, hasAllChapterScope, isCoreAdmin } from "../../../lib/rbac";
import { normalizeChapterCode, normalizeSlug } from "../../../lib/validation";
import { sanitizePublicUrl } from "../../../lib/members";
import {
  validateCmsFacts,
  validateJsonObjectArray,
  validateOutreachImages,
  validateOutreachSteps,
  validateStringList,
} from "../../../lib/cms";
import { writeAuditLog } from "../../../lib/audit";
import type { OutreachItemRecord, PastEventRecord } from "../../../lib/types";

export const prerender = false;

interface CmsPayload {
  kind?: "outreach" | "past_event";
  id?: string;
  chapterCode?: string | null;
  title?: string;
  slug?: string | null;
  yearLabel?: string;
  dateLabel?: string;
  summary?: string;
  bodyMd?: string;
  eventUrl?: string;
  published?: boolean;
  sortOrder?: number;
  // Outreach rich fields
  kicker?: string;
  bylineText?: string;
  bylineName?: string;
  lede?: string;
  steps?: unknown;
  stepsJson?: unknown;
  facts?: unknown;
  factsJson?: unknown;
  acknowledgements?: unknown;
  acknowledgementsJson?: unknown;
  afterword?: string;
  closing?: string;
  images?: unknown;
  imagesJson?: unknown;
  // Past event rich fields
  subtitle?: string;
  datesLabel?: string;
  venue?: string;
  location?: string;
  sections?: unknown;
  sectionsJson?: unknown;
  aims?: unknown;
  aimsJson?: unknown;
  vision?: string;
}

function parseSortOrder(raw: unknown, fallback = 0): number {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes("unique");
}

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;

  const admin = hasAllChapterScope(gate.user);
  const [outreachRes, pastRes] = await Promise.all([
    admin
      ? env.DB.prepare(
          "SELECT * FROM outreach_items ORDER BY sort_order ASC, created_at DESC LIMIT 200",
        ).all<OutreachItemRecord>()
      : env.DB.prepare(
          "SELECT * FROM outreach_items WHERE chapter_code = ?1 OR chapter_code IS NULL ORDER BY sort_order ASC, created_at DESC LIMIT 200",
        )
          .bind(gate.user.chapterCode ?? "")
          .all<OutreachItemRecord>(),
    admin
      ? env.DB.prepare(
          "SELECT * FROM past_events ORDER BY sort_order ASC, year_label DESC, created_at DESC LIMIT 100",
        ).all<PastEventRecord>()
      : env.DB.prepare(
          "SELECT * FROM past_events WHERE published = 1 ORDER BY sort_order ASC, year_label DESC, created_at DESC LIMIT 100",
        ).all<PastEventRecord>(),
  ]);

  return Response.json(
    { outreach: outreachRes.results ?? [], pastEvents: pastRes.results ?? [] },
    { headers: { "cache-control": "no-store" } },
  );
};

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as CmsPayload;
  const title = (body.title || "").trim();
  if (title.length < 3 || title.length > 160) {
    return Response.json({ error: "Title must be 3–160 characters." }, { status: 400 });
  }

  if (body.kind === "past_event") {
    if (!isCoreAdmin(user)) return Response.json({ error: "Core Admin required." }, { status: 403 });
    const slug = normalizeSlug(body.slug || title);
    if (!slug) return Response.json({ error: "Valid slug required." }, { status: 400 });

    const factsRes = validateCmsFacts(body.factsJson ?? body.facts);
    if (!factsRes.ok) return Response.json({ error: factsRes.error }, { status: 400 });
    const sectionsRes = validateJsonObjectArray(body.sectionsJson ?? body.sections, "sections");
    if (!sectionsRes.ok) return Response.json({ error: sectionsRes.error }, { status: 400 });
    const aimsRes = validateStringList(body.aimsJson ?? body.aims, "aims", 20, 400);
    if (!aimsRes.ok) return Response.json({ error: aimsRes.error }, { status: 400 });

    const id = `pst_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    try {
      await env.DB.prepare(
        `INSERT INTO past_events (
           id, slug, title, subtitle, year_label, dates_label, venue, location,
           summary, body_md, facts_json, sections_json, aims_json, vision,
           sort_order, published, updated_by
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)`,
      )
        .bind(
          id,
          slug,
          title,
          (body.subtitle || "").trim().slice(0, 240),
          (body.yearLabel || "").trim().slice(0, 32),
          (body.datesLabel || "").trim().slice(0, 120),
          (body.venue || "").trim().slice(0, 200),
          (body.location || "").trim().slice(0, 160),
          (body.summary || "").trim().slice(0, 600),
          (body.bodyMd || "").trim().slice(0, 20000),
          factsRes.json,
          sectionsRes.json,
          aimsRes.json,
          (body.vision || "").trim().slice(0, 1200),
          parseSortOrder(body.sortOrder, 0),
          body.published === false ? 0 : 1,
          user.id,
        )
        .run();
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return Response.json({ error: `Past event slug "${slug}" already exists.` }, { status: 409 });
      }
      throw err;
    }

    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "cms.past_event_created",
      targetType: "past_event",
      targetId: id,
      metadata: { slug, title },
    });
    return Response.json({ ok: true, id }, { status: 201 });
  }

  const chapterCode = normalizeChapterCode(body.chapterCode);
  if (!isCoreAdmin(user) && !canManageEvent(user, chapterCode)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  const slug = body.slug ? normalizeSlug(body.slug) || null : null;
  const stepsRes = validateOutreachSteps(body.stepsJson ?? body.steps);
  if (!stepsRes.ok) return Response.json({ error: stepsRes.error }, { status: 400 });
  const factsRes = validateCmsFacts(body.factsJson ?? body.facts);
  if (!factsRes.ok) return Response.json({ error: factsRes.error }, { status: 400 });
  const acksRes = validateStringList(body.acknowledgementsJson ?? body.acknowledgements, "acknowledgements", 20, 1000);
  if (!acksRes.ok) return Response.json({ error: acksRes.error }, { status: 400 });
  const imagesRes = validateOutreachImages(body.imagesJson ?? body.images);
  if (!imagesRes.ok) return Response.json({ error: imagesRes.error }, { status: 400 });

  const id = `out_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  try {
    await env.DB.prepare(
      `INSERT INTO outreach_items (
         id, slug, chapter_code, title, summary, date_label, event_url,
         kicker, byline_text, byline_name, lede, body_md,
         steps_json, facts_json, acknowledgements_json, afterword, closing, images_json,
         sort_order, published, updated_by
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)`,
    )
      .bind(
        id,
        slug,
        chapterCode,
        title,
        (body.summary || "").trim().slice(0, 800),
        (body.dateLabel || "").trim().slice(0, 64),
        sanitizePublicUrl(body.eventUrl, true),
        (body.kicker || "").trim().slice(0, 200),
        (body.bylineText || "").trim().slice(0, 160),
        (body.bylineName || "").trim().slice(0, 120),
        (body.lede || "").trim().slice(0, 1200),
        (body.bodyMd || "").trim().slice(0, 30000),
        stepsRes.json,
        factsRes.json,
        acksRes.json,
        (body.afterword || "").trim().slice(0, 2000),
        (body.closing || "").trim().slice(0, 1000),
        imagesRes.json,
        parseSortOrder(body.sortOrder, 0),
        body.published === false ? 0 : 1,
        user.id,
      )
      .run();
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return Response.json({ error: `Outreach slug "${slug}" already exists.` }, { status: 409 });
    }
    throw err;
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "cms.outreach_created",
    targetType: "outreach_item",
    targetId: id,
    metadata: { chapterCode, title, slug },
  });
  return Response.json({ ok: true, id }, { status: 201 });
};

export const PATCH: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as CmsPayload;
  const id = (body.id || "").trim();
  if (!id) return Response.json({ error: "id is required." }, { status: 400 });

  if (body.kind === "past_event") {
    if (!isCoreAdmin(user)) return Response.json({ error: "Core Admin required." }, { status: 403 });
    const existing = await env.DB.prepare("SELECT * FROM past_events WHERE id = ?1")
      .bind(id)
      .first<PastEventRecord>();
    if (!existing) return Response.json({ error: "Past event not found." }, { status: 404 });

    const nextTitle = body.title !== undefined ? body.title.trim() : existing.title;
    if (nextTitle.length < 3 || nextTitle.length > 160) {
      return Response.json({ error: "Title must be 3–160 characters." }, { status: 400 });
    }
    const nextSlug = body.slug !== undefined ? normalizeSlug(body.slug || "") : existing.slug;
    if (!nextSlug) return Response.json({ error: "Valid slug required." }, { status: 400 });

    let nextFactsJson = existing.facts_json;
    if (body.factsJson !== undefined || body.facts !== undefined) {
      const factsRes = validateCmsFacts(body.factsJson ?? body.facts);
      if (!factsRes.ok) return Response.json({ error: factsRes.error }, { status: 400 });
      nextFactsJson = factsRes.json;
    }

    let nextSectionsJson = existing.sections_json;
    if (body.sectionsJson !== undefined || body.sections !== undefined) {
      const sectionsRes = validateJsonObjectArray(body.sectionsJson ?? body.sections, "sections");
      if (!sectionsRes.ok) return Response.json({ error: sectionsRes.error }, { status: 400 });
      nextSectionsJson = sectionsRes.json;
    }

    let nextAimsJson = existing.aims_json;
    if (body.aimsJson !== undefined || body.aims !== undefined) {
      const aimsRes = validateStringList(body.aimsJson ?? body.aims, "aims", 20, 400);
      if (!aimsRes.ok) return Response.json({ error: aimsRes.error }, { status: 400 });
      nextAimsJson = aimsRes.json;
    }

    try {
      await env.DB.prepare(
        `UPDATE past_events
         SET slug = ?1, title = ?2, subtitle = ?3, year_label = ?4, dates_label = ?5,
             venue = ?6, location = ?7, summary = ?8, body_md = ?9,
             facts_json = ?10, sections_json = ?11, aims_json = ?12, vision = ?13,
             sort_order = ?14, published = ?15, updated_by = ?16,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?17`,
      )
        .bind(
          nextSlug,
          nextTitle,
          body.subtitle !== undefined ? body.subtitle.trim().slice(0, 240) : existing.subtitle,
          body.yearLabel !== undefined ? body.yearLabel.trim().slice(0, 32) : existing.year_label,
          body.datesLabel !== undefined ? body.datesLabel.trim().slice(0, 120) : existing.dates_label,
          body.venue !== undefined ? body.venue.trim().slice(0, 200) : existing.venue,
          body.location !== undefined ? body.location.trim().slice(0, 160) : existing.location,
          body.summary !== undefined ? body.summary.trim().slice(0, 600) : existing.summary,
          body.bodyMd !== undefined ? body.bodyMd.trim().slice(0, 20000) : existing.body_md,
          nextFactsJson,
          nextSectionsJson,
          nextAimsJson,
          body.vision !== undefined ? body.vision.trim().slice(0, 1200) : existing.vision,
          parseSortOrder(body.sortOrder, existing.sort_order),
          body.published !== undefined ? (body.published ? 1 : 0) : existing.published,
          user.id,
          id,
        )
        .run();
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return Response.json({ error: `Past event slug "${nextSlug}" already exists.` }, { status: 409 });
      }
      throw err;
    }

    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "cms.past_event_updated",
      targetType: "past_event",
      targetId: id,
      metadata: { slug: nextSlug, title: nextTitle },
    });
    const updated = await env.DB.prepare("SELECT * FROM past_events WHERE id = ?1").bind(id).first<PastEventRecord>();
    return Response.json({ pastEvent: updated });
  }

  const existing = await env.DB.prepare("SELECT * FROM outreach_items WHERE id = ?1")
    .bind(id)
    .first<OutreachItemRecord>();
  if (!existing) return Response.json({ error: "Outreach item not found." }, { status: 404 });

  const nextChapter =
    body.chapterCode !== undefined ? normalizeChapterCode(body.chapterCode) : existing.chapter_code;
  if (
    !isCoreAdmin(user) &&
    (!canManageEvent(user, existing.chapter_code) || !canManageEvent(user, nextChapter))
  ) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  const nextTitle = body.title !== undefined ? body.title.trim() : existing.title;
  if (nextTitle.length < 3 || nextTitle.length > 160) {
    return Response.json({ error: "Title must be 3–160 characters." }, { status: 400 });
  }

  const nextSlug =
    body.slug !== undefined ? (body.slug ? normalizeSlug(body.slug) || null : null) : existing.slug;

  let nextStepsJson = existing.steps_json;
  if (body.stepsJson !== undefined || body.steps !== undefined) {
    const stepsRes = validateOutreachSteps(body.stepsJson ?? body.steps);
    if (!stepsRes.ok) return Response.json({ error: stepsRes.error }, { status: 400 });
    nextStepsJson = stepsRes.json;
  }

  let nextFactsJson = existing.facts_json;
  if (body.factsJson !== undefined || body.facts !== undefined) {
    const factsRes = validateCmsFacts(body.factsJson ?? body.facts);
    if (!factsRes.ok) return Response.json({ error: factsRes.error }, { status: 400 });
    nextFactsJson = factsRes.json;
  }

  let nextAcksJson = existing.acknowledgements_json;
  if (body.acknowledgementsJson !== undefined || body.acknowledgements !== undefined) {
    const acksRes = validateStringList(body.acknowledgementsJson ?? body.acknowledgements, "acknowledgements", 20, 1000);
    if (!acksRes.ok) return Response.json({ error: acksRes.error }, { status: 400 });
    nextAcksJson = acksRes.json;
  }

  let nextImagesJson = existing.images_json;
  if (body.imagesJson !== undefined || body.images !== undefined) {
    const imagesRes = validateOutreachImages(body.imagesJson ?? body.images);
    if (!imagesRes.ok) return Response.json({ error: imagesRes.error }, { status: 400 });
    nextImagesJson = imagesRes.json;
  }

  try {
    await env.DB.prepare(
      `UPDATE outreach_items
       SET slug = ?1, chapter_code = ?2, title = ?3, summary = ?4, date_label = ?5, event_url = ?6,
           kicker = ?7, byline_text = ?8, byline_name = ?9, lede = ?10, body_md = ?11,
           steps_json = ?12, facts_json = ?13, acknowledgements_json = ?14,
           afterword = ?15, closing = ?16, images_json = ?17, sort_order = ?18,
           published = ?19, updated_by = ?20, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?21`,
    )
      .bind(
        nextSlug,
        nextChapter,
        nextTitle,
        body.summary !== undefined ? body.summary.trim().slice(0, 800) : existing.summary,
        body.dateLabel !== undefined ? body.dateLabel.trim().slice(0, 64) : existing.date_label,
        body.eventUrl !== undefined ? sanitizePublicUrl(body.eventUrl, true) : existing.event_url,
        body.kicker !== undefined ? body.kicker.trim().slice(0, 200) : existing.kicker,
        body.bylineText !== undefined ? body.bylineText.trim().slice(0, 160) : existing.byline_text,
        body.bylineName !== undefined ? body.bylineName.trim().slice(0, 120) : existing.byline_name,
        body.lede !== undefined ? body.lede.trim().slice(0, 1200) : existing.lede,
        body.bodyMd !== undefined ? body.bodyMd.trim().slice(0, 30000) : existing.body_md,
        nextStepsJson,
        nextFactsJson,
        nextAcksJson,
        body.afterword !== undefined ? body.afterword.trim().slice(0, 2000) : existing.afterword,
        body.closing !== undefined ? body.closing.trim().slice(0, 1000) : existing.closing,
        nextImagesJson,
        parseSortOrder(body.sortOrder, existing.sort_order),
        body.published !== undefined ? (body.published ? 1 : 0) : existing.published,
        user.id,
        id,
      )
      .run();
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return Response.json({ error: `Outreach slug "${nextSlug}" already exists.` }, { status: 409 });
    }
    throw err;
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "cms.outreach_updated",
    targetType: "outreach_item",
    targetId: id,
    metadata: { chapterCode: nextChapter, title: nextTitle, slug: nextSlug },
  });
  const updated = await env.DB.prepare("SELECT * FROM outreach_items WHERE id = ?1").bind(id).first<OutreachItemRecord>();
  return Response.json({ outreachItem: updated });
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  if (!isCoreAdmin(user)) return Response.json({ error: "Core Admin required." }, { status: 403 });

  const kind = url.searchParams.get("kind");
  const id = url.searchParams.get("id")?.trim() || "";
  if (!id) return Response.json({ error: "id is required" }, { status: 400 });

  if (kind === "past_event") {
    await env.DB.prepare("DELETE FROM past_events WHERE id = ?1").bind(id).run();
  } else {
    await env.DB.prepare("DELETE FROM outreach_items WHERE id = ?1").bind(id).run();
  }
  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "cms.content_deleted",
    targetType: kind === "past_event" ? "past_event" : "outreach_item",
    targetId: id,
    metadata: { kind: kind || "outreach" },
  });
  return Response.json({ ok: true });
};
