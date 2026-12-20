import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../lib/features-server";
import { canCreateEvent, canManageEvent, hasAllChapterScope, isCoreAdmin } from "../../../../lib/rbac";
import {
  normalizeChapterCode,
  normalizeSlug,
  sanitizeTlmResourceUrl,
} from "../../../../lib/validation";
import { writeAuditLog } from "../../../../lib/audit";
import type { TlmCollectionRecord, TlmGrantRecord, TlmItemRecord } from "../../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "tlm");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const collectionId = url.searchParams.get("id")?.trim();
  if (collectionId) {
    const col = await env.DB.prepare("SELECT * FROM tlm_collections WHERE id = ?1")
      .bind(collectionId)
      .first<TlmCollectionRecord>();
    if (!col) return Response.json({ error: "Collection not found" }, { status: 404 });
    if (!isCoreAdmin(user) && !canManageEvent(user, col.chapter_code)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    const [itemsRes, grantsRes] = await Promise.all([
      env.DB.prepare("SELECT * FROM tlm_items WHERE collection_id = ?1 ORDER BY sort_order ASC, created_at ASC")
        .bind(col.id)
        .all<TlmItemRecord>(),
      env.DB.prepare("SELECT * FROM tlm_grants WHERE collection_id = ?1 ORDER BY created_at DESC")
        .bind(col.id)
        .all<TlmGrantRecord>(),
    ]);
    return Response.json({
      collection: col,
      items: itemsRes.results ?? [],
      grants: grantsRes.results ?? [],
    });
  }

  const colsRes = hasAllChapterScope(user)
    ? await env.DB.prepare("SELECT * FROM tlm_collections ORDER BY updated_at DESC").all<TlmCollectionRecord>()
    : user.chapterCode
      ? await env.DB.prepare(
          "SELECT * FROM tlm_collections WHERE chapter_code = ?1 OR published = 1 ORDER BY updated_at DESC",
        )
          .bind(user.chapterCode)
          .all<TlmCollectionRecord>()
      : await env.DB.prepare("SELECT * FROM tlm_collections WHERE published = 1 ORDER BY updated_at DESC").all<TlmCollectionRecord>();

  return Response.json({ collections: colsRes.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "tlm");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as {
    title?: string;
    slug?: string;
    summary?: string;
    descriptionMd?: string;
    visibility?: TlmCollectionRecord["visibility"];
    chapterCode?: string | null;
    eventId?: string | null;
    published?: boolean;
  };

  const title = (body.title || "").trim();
  const slug = normalizeSlug(body.slug || title);
  const chapterCode = normalizeChapterCode(body.chapterCode);
  if (title.length < 3 || title.length > 140) {
    return Response.json({ error: "Title must be 3–140 characters." }, { status: 400 });
  }
  if (!slug || slug.length < 3) return Response.json({ error: "Valid slug required." }, { status: 400 });
  if (!canCreateEvent(user, chapterCode)) {
    return Response.json({ error: "Forbidden for this chapter scope." }, { status: 403 });
  }
  const requestedEventId = body.eventId ? String(body.eventId).trim() : null;
  if (requestedEventId) {
    const eventExists = await env.DB.prepare("SELECT id FROM events WHERE id = ?1")
      .bind(requestedEventId)
      .first<{ id: string }>();
    if (!eventExists) return Response.json({ error: "Referenced event not found." }, { status: 400 });
  }

  const validVis = new Set(["public", "members", "chapter", "event_participants", "private"]);
  const visibility = validVis.has(body.visibility || "") ? body.visibility! : "members";
  const id = `tlm_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

  try {
    await env.DB.prepare(
      `INSERT INTO tlm_collections (
         id, slug, title, summary, description_md, visibility, chapter_code, event_id, published, created_by
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    )
      .bind(
        id,
        slug,
        title,
        (body.summary || "").trim().slice(0, 400),
        (body.descriptionMd || "").trim().slice(0, 10000),
        visibility,
        chapterCode,
        body.eventId ? body.eventId.trim() : null,
        body.published ? 1 : 0,
        user.id,
      )
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("UNIQUE")) {
      return Response.json({ error: `Collection slug "${slug}" already exists.` }, { status: 409 });
    }
    throw err;
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "tlm.collection_created",
    targetType: "tlm_collection",
    targetId: id,
    metadata: { slug, title, visibility },
  });

  const saved = await env.DB.prepare("SELECT * FROM tlm_collections WHERE id = ?1")
    .bind(id)
    .first<TlmCollectionRecord>();
  return Response.json({ collection: saved }, { status: 201 });
};

export const PATCH: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "tlm");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as {
    action?: "update_collection" | "upsert_item" | "delete_item" | "add_grant" | "delete_grant";
    collectionId?: string;
    published?: boolean;
    visibility?: TlmCollectionRecord["visibility"];
    eventId?: string | null;
    item?: {
      id?: string;
      title?: string;
      itemType?: TlmItemRecord["item_type"];
      contentMd?: string;
      resourceUrl?: string;
      quizJson?: string;
      releaseAt?: string | null;
      sortOrder?: number;
      isRequired?: boolean;
      published?: boolean;
    };
    itemId?: string;
    grant?: {
      subjectType?: TlmGrantRecord["subject_type"];
      subjectValue?: string;
      minRegStatus?: TlmGrantRecord["min_reg_status"];
      expiresAt?: string | null;
    };
    grantId?: string;
  };

  const colId = (body.collectionId || "").trim();
  const col = await env.DB.prepare("SELECT * FROM tlm_collections WHERE id = ?1")
    .bind(colId)
    .first<TlmCollectionRecord>();
  if (!col) return Response.json({ error: "Collection not found" }, { status: 404 });
  if (!canManageEvent(user, col.chapter_code)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  if (body.action === "upsert_item" && body.item) {
    const it = body.item;
    const title = (it.title || "").trim();
    if (title.length < 2 || title.length > 160) {
      return Response.json({ error: "Item title must be 2–160 characters." }, { status: 400 });
    }
    const itemId = String(it.id ?? "").trim() || `itm_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

    // Cross-collection IDOR guard: an existing item may only be overwritten
    // through its own collection (authorization above used the request's
    // collection, so without this check a coordinator in chapter A could
    // overwrite chapter B's item content in place by supplying its id).
    let existingItem: TlmItemRecord | null = null;
    if (String(it.id ?? "").trim()) {
      existingItem = await env.DB.prepare("SELECT * FROM tlm_items WHERE id = ?1")
        .bind(itemId)
        .first<TlmItemRecord>();
      if (existingItem && existingItem.collection_id !== col.id) {
        return Response.json({ error: "Forbidden: item belongs to another collection." }, { status: 403 });
      }
    }

    // An omitted resourceUrl preserves the existing item's resource
    // (partial edits must not silently detach the attached file/URL).
    const effectiveResourceUrl = it.resourceUrl !== undefined ? it.resourceUrl : existingItem?.resource_url;
    const resourceUrlRes = sanitizeTlmResourceUrl(effectiveResourceUrl);
    if (!resourceUrlRes.ok) {
      return Response.json({ error: resourceUrlRes.error }, { status: 400 });
    }
    let quizJson = existingItem?.quiz_json ?? "[]";
    if (it.quizJson) {
      try {
        quizJson = JSON.stringify(JSON.parse(it.quizJson));
      } catch {
        return Response.json({ error: "quizJson must be valid JSON array." }, { status: 400 });
      }
    }
    const releaseAt =
      it.releaseAt !== undefined
        ? it.releaseAt
          ? String(it.releaseAt).trim()
          : null
        : (existingItem?.release_at ?? null);
    if (releaseAt && Number.isNaN(Date.parse(releaseAt))) {
      return Response.json({ error: "releaseAt must be a valid date." }, { status: 400 });
    }
    await env.DB.prepare(
      `INSERT INTO tlm_items (
         id, collection_id, title, item_type, content_md, resource_url, quiz_json,
         release_at, sort_order, is_required, published
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         item_type = excluded.item_type,
         content_md = excluded.content_md,
         resource_url = excluded.resource_url,
         quiz_json = excluded.quiz_json,
         release_at = excluded.release_at,
         sort_order = excluded.sort_order,
         is_required = excluded.is_required,
         published = excluded.published,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    )
      .bind(
        itemId,
        col.id,
        title,
        it.itemType || "markdown",
        String(it.contentMd !== undefined ? it.contentMd : (existingItem?.content_md ?? "")).slice(0, 30000),
        resourceUrlRes.value,
        quizJson,
        releaseAt,
        typeof it.sortOrder === "number" ? Math.floor(it.sortOrder) : 0,
        it.isRequired === false ? 0 : 1,
        it.published === false ? 0 : 1,
      )
      .run();

    const cleanUrl = resourceUrlRes.value;
    if (cleanUrl.startsWith("b2://")) {
      const objectKey = cleanUrl.slice(5).trim();
      if (objectKey) {
        await env.DB.prepare("UPDATE media_assets SET tlm_item_id = ?1 WHERE object_key = ?2")
          .bind(itemId, objectKey)
          .run();
      }
    }

    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: existingItem ? "tlm.item_updated" : "tlm.item_created",
      targetType: "tlm_item",
      targetId: itemId,
      metadata: { collectionId: col.id, title },
    });

    return Response.json({ ok: true, itemId });
  }

  if (body.action === "delete_item" && body.itemId) {
    await env.DB.prepare("DELETE FROM tlm_items WHERE id = ?1 AND collection_id = ?2")
      .bind(body.itemId, col.id)
      .run();
    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "tlm.item_deleted",
      targetType: "tlm_item",
      targetId: String(body.itemId),
      metadata: { collectionId: col.id },
    });
    return Response.json({ ok: true });
  }

  if (body.action === "add_grant" && body.grant) {
    const g = body.grant;
    const subjectVal = String(g.subjectValue ?? "").trim();
    const validSubjectTypes = new Set(["role", "chapter", "user", "event"]);
    if (!g.subjectType || !validSubjectTypes.has(g.subjectType) || !subjectVal) {
      return Response.json({ error: "Valid subjectType and subjectValue are required." }, { status: 400 });
    }
    const validMinStatuses = new Set(["confirmed", "checked_in", "all_active"]);
    const minRegStatus = g.minRegStatus || "confirmed";
    if (!validMinStatuses.has(minRegStatus)) {
      return Response.json({ error: "minRegStatus must be confirmed, checked_in, or all_active." }, { status: 400 });
    }
    const grantExpiresAt = g.expiresAt ? String(g.expiresAt).trim() : null;
    if (grantExpiresAt && Number.isNaN(Date.parse(grantExpiresAt))) {
      return Response.json({ error: "expiresAt must be a valid date." }, { status: 400 });
    }
    // Subject existence/format checks per type.
    let normalizedSubjectVal = subjectVal;
    if (g.subjectType === "chapter") {
      const chapterCode = normalizeChapterCode(subjectVal);
      if (!chapterCode) return Response.json({ error: "Chapter grant subjectValue must be a 2-letter chapter code." }, { status: 400 });
      normalizedSubjectVal = chapterCode;
    } else if (g.subjectType === "user") {
      const userExists = await env.DB.prepare("SELECT id FROM users WHERE id = ?1")
        .bind(subjectVal)
        .first<{ id: string }>();
      if (!userExists) return Response.json({ error: "Grant user not found." }, { status: 400 });
    } else if (g.subjectType === "event") {
      const eventExists = await env.DB.prepare("SELECT id FROM events WHERE id = ?1")
        .bind(subjectVal)
        .first<{ id: string }>();
      if (!eventExists) return Response.json({ error: "Grant event not found." }, { status: 400 });
    } else if (g.subjectType === "role") {
      const roleExists = await env.DB.prepare("SELECT slug FROM rbac_roles WHERE slug = ?1 LIMIT 1")
        .bind(subjectVal)
        .first<{ slug: string }>();
      if (!roleExists) return Response.json({ error: "Grant role not found." }, { status: 400 });
    }
    const grantId = `grt_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO tlm_grants (id, collection_id, subject_type, subject_value, min_reg_status, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    )
      .bind(
        grantId,
        col.id,
        g.subjectType,
        normalizedSubjectVal,
        minRegStatus,
        grantExpiresAt,
      )
      .run();
    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "tlm.grant_added",
      targetType: "tlm_grant",
      targetId: grantId,
      metadata: { collectionId: col.id, subjectType: g.subjectType, subjectValue: normalizedSubjectVal },
    });
    return Response.json({ ok: true, grantId });
  }

  if (body.action === "delete_grant" && body.grantId) {
    await env.DB.prepare("DELETE FROM tlm_grants WHERE id = ?1 AND collection_id = ?2")
      .bind(body.grantId, col.id)
      .run();
    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "tlm.grant_deleted",
      targetType: "tlm_grant",
      targetId: String(body.grantId),
      metadata: { collectionId: col.id },
    });
    return Response.json({ ok: true });
  }

  const KNOWN_PATCH_ACTIONS = new Set([
    "update_collection",
    "upsert_item",
    "delete_item",
    "add_grant",
    "delete_grant",
  ]);
  if (body.action !== undefined && !KNOWN_PATCH_ACTIONS.has(body.action)) {
    return Response.json({ error: `Unknown TLM action "${body.action}".` }, { status: 400 });
  }
  if (body.action === "upsert_item" && !body.item) {
    return Response.json({ error: "upsert_item requires an item payload." }, { status: 400 });
  }
  if (body.action === "delete_item" && !body.itemId) {
    return Response.json({ error: "delete_item requires itemId." }, { status: 400 });
  }
  if (body.action === "add_grant" && !body.grant) {
    return Response.json({ error: "add_grant requires a grant payload." }, { status: 400 });
  }
  if (body.action === "delete_grant" && !body.grantId) {
    return Response.json({ error: "delete_grant requires grantId." }, { status: 400 });
  }

  const validVisibilities = new Set(["public", "members", "chapter", "event_participants", "private"]);
  if (body.visibility !== undefined && !validVisibilities.has(body.visibility)) {
    return Response.json({ error: "Invalid visibility." }, { status: 400 });
  }
  let nextEventId = col.event_id;
  if (body.eventId !== undefined) {
    nextEventId = body.eventId ? String(body.eventId).trim() || null : null;
    if (nextEventId) {
      const eventExists = await env.DB.prepare("SELECT id FROM events WHERE id = ?1")
        .bind(nextEventId)
        .first<{ id: string }>();
      if (!eventExists) return Response.json({ error: "Referenced event not found." }, { status: 400 });
    }
  }

  await env.DB.prepare(
    `UPDATE tlm_collections
     SET published = ?1,
         visibility = ?2,
         event_id = ?3,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?4`,
  )
    .bind(
      body.published !== undefined ? (body.published ? 1 : 0) : col.published,
      body.visibility || col.visibility,
      nextEventId,
      col.id,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "tlm.collection_updated",
    targetType: "tlm_collection",
    targetId: col.id,
    metadata: { visibility: body.visibility ?? col.visibility, published: body.published ?? Boolean(col.published) },
  });

  return Response.json({ ok: true });
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "tlm");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const id = url.searchParams.get("id")?.trim() || "";
  const col = await env.DB.prepare("SELECT * FROM tlm_collections WHERE id = ?1")
    .bind(id)
    .first<TlmCollectionRecord>();
  if (!col) return Response.json({ error: "Not found" }, { status: 404 });
  if (!canManageEvent(user, col.chapter_code)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  await env.DB.prepare("DELETE FROM tlm_collections WHERE id = ?1").bind(col.id).run();
  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "tlm.collection_deleted",
    targetType: "tlm_collection",
    targetId: col.id,
    metadata: { slug: col.slug, title: col.title },
  });
  return Response.json({ ok: true });
};
