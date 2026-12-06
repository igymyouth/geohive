import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { canManageEvent, isCoreAdmin } from "../../../lib/rbac";
import { normalizeChapterCode, normalizeSlug } from "../../../lib/validation";
import { writeAuditLog } from "../../../lib/audit";
import type { OutreachItemRecord, PastEventRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const [outreachRes, pastRes] = await Promise.all([
    env.DB.prepare("SELECT * FROM outreach_items ORDER BY created_at DESC LIMIT 200").all<OutreachItemRecord>(),
    env.DB.prepare("SELECT * FROM past_events ORDER BY created_at DESC LIMIT 100").all<PastEventRecord>(),
  ]);

  return Response.json(
    { outreach: outreachRes.results ?? [], pastEvents: pastRes.results ?? [] },
    { headers: { "cache-control": "no-store" } },
  );
};

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as {
    kind?: "outreach" | "past_event";
    chapterCode?: string | null;
    title?: string;
    slug?: string;
    yearLabel?: string;
    dateLabel?: string;
    summary?: string;
    bodyMd?: string;
    eventUrl?: string;
    published?: boolean;
  };

  const title = (body.title || "").trim();
  if (title.length < 3 || title.length > 160) {
    return Response.json({ error: "Title must be 3–160 characters." }, { status: 400 });
  }

  if (body.kind === "past_event") {
    if (!isCoreAdmin(user)) return Response.json({ error: "Core Admin required." }, { status: 403 });
    const slug = normalizeSlug(body.slug || title);
    const id = `pst_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO past_events (id, slug, title, year_label, summary, body_md, published, updated_by)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    )
      .bind(
        id,
        slug,
        title,
        (body.yearLabel || "").trim().slice(0, 32),
        (body.summary || "").trim().slice(0, 600),
        (body.bodyMd || "").trim().slice(0, 20000),
        body.published === false ? 0 : 1,
        user.id,
      )
      .run();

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

  const id = `out_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await env.DB.prepare(
    `INSERT INTO outreach_items (id, chapter_code, title, summary, date_label, event_url, published, updated_by)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
  )
    .bind(
      id,
      chapterCode,
      title,
      (body.summary || "").trim().slice(0, 800),
      (body.dateLabel || "").trim().slice(0, 64),
      (body.eventUrl || "").trim().slice(0, 500),
      body.published === false ? 0 : 1,
      user.id,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "cms.outreach_created",
    targetType: "outreach_item",
    targetId: id,
    metadata: { chapterCode, title },
  });
  return Response.json({ ok: true, id }, { status: 201 });
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isCoreAdmin(user)) return Response.json({ error: "Core Admin required." }, { status: 403 });

  const kind = url.searchParams.get("kind");
  const id = url.searchParams.get("id")?.trim() || "";
  if (!id) return Response.json({ error: "id is required" }, { status: 400 });

  if (kind === "past_event") {
    await env.DB.prepare("DELETE FROM past_events WHERE id = ?1").bind(id).run();
  } else {
    await env.DB.prepare("DELETE FROM outreach_items WHERE id = ?1").bind(id).run();
  }
  return Response.json({ ok: true });
};
