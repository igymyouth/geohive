import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { verifyTicketToken } from "../../../lib/tickets";
import {
  canAccessTlmCollection,
  gradeTlmQuiz,
  isTlmItemReleased,
  tlmActorKey,
  type TlmActor,
} from "../../../lib/tlm";
import type {
  RegistrationRecord,
  TlmCollectionRecord,
  TlmGrantRecord,
  TlmItemRecord,
} from "../../../lib/types";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const body = (await request.json().catch(() => ({}))) as {
    itemId?: string;
    completed?: boolean;
    answers?: number[];
    ticketToken?: string;
  };

  const itemId = (body.itemId || "").trim();
  if (!itemId) return Response.json({ error: "itemId is required." }, { status: 400 });

  let actor: TlmActor = { kind: "public" };
  const user = await getSessionUser(request, env);
  if (user) {
    actor = { kind: "user", user };
  } else if (body.ticketToken && env.TICKET_SIGNING_SECRET) {
    const claims = await verifyTicketToken(body.ticketToken, env.TICKET_SIGNING_SECRET);
    if (claims) {
      const reg = await env.DB.prepare(
        "SELECT id, event_id, status FROM registrations WHERE id = ?1 AND event_id = ?2",
      )
        .bind(claims.regId, claims.eventId)
        .first<Pick<RegistrationRecord, "id" | "event_id" | "status">>();
      if (reg && reg.status !== "cancelled") {
        actor = {
          kind: "participant",
          registrationId: reg.id,
          eventId: reg.event_id,
          status: reg.status,
        };
      }
    }
  }

  const actorKey = tlmActorKey(actor);
  if (!actorKey) {
    return Response.json({ error: "Sign in or open via a valid event pass link to save progress." }, { status: 401 });
  }

  const item = await env.DB.prepare("SELECT * FROM tlm_items WHERE id = ?1")
    .bind(itemId)
    .first<TlmItemRecord>();
  if (!item) return Response.json({ error: "Material item not found." }, { status: 404 });

  const col = await env.DB.prepare("SELECT * FROM tlm_collections WHERE id = ?1")
    .bind(item.collection_id)
    .first<TlmCollectionRecord>();
  if (!col) return Response.json({ error: "Collection not found." }, { status: 404 });

  const grantsRes = await env.DB.prepare("SELECT * FROM tlm_grants WHERE collection_id = ?1")
    .bind(col.id)
    .all<TlmGrantRecord>();

  if (!canAccessTlmCollection(col, grantsRes.results ?? [], actor) || !isTlmItemReleased(item)) {
    return Response.json({ error: "You do not have access to this material yet." }, { status: 403 });
  }

  let completed = body.completed !== false ? 1 : 0;
  let quizScore: number | null = null;
  let quizDetail: { score: number; correctCount: number; totalQuestions: number } | null = null;

  if (item.item_type === "quiz" && Array.isArray(body.answers)) {
    quizDetail = gradeTlmQuiz(item.quiz_json, body.answers);
    quizScore = quizDetail.score;
    completed = 1;
  }

  const progId = `prg_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await env.DB.prepare(
    `INSERT INTO tlm_progress (id, item_id, actor_key, completed, quiz_score, completed_at)
     VALUES (?1, ?2, ?3, ?4, ?5, CASE WHEN ?4 = 1 THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE NULL END)
     ON CONFLICT(item_id, actor_key) DO UPDATE SET
       completed = excluded.completed,
       quiz_score = COALESCE(excluded.quiz_score, tlm_progress.quiz_score),
       completed_at = COALESCE(excluded.completed_at, tlm_progress.completed_at),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(progId, item.id, actorKey, completed, quizScore)
    .run();

  return Response.json({
    ok: true,
    completed: completed === 1,
    quizScore,
    quizDetail,
  });
};
