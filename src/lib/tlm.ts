import type {
  RegistrationRecord,
  SessionUser,
  TlmCollectionRecord,
  TlmGrantRecord,
  TlmItemRecord,
} from "./types";
import { getEffectiveBaseRole } from "./rbac";

export type TlmActor =
  | { kind: "user"; user: SessionUser }
  | {
      kind: "participant";
      registrationId: string;
      eventId: string;
      status: RegistrationRecord["status"];
    }
  | { kind: "public" };

export interface QuizQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
}

export interface SanitizedQuizQuestion {
  prompt: string;
  options: string[];
}

export function tlmActorKey(actor: TlmActor): string | null {
  if (actor.kind === "user") return `user:${actor.user.id}`;
  if (actor.kind === "participant") return `reg:${actor.registrationId}`;
  return null;
}

function meetsRegRequirement(
  status: RegistrationRecord["status"],
  minReq: TlmGrantRecord["min_reg_status"],
): boolean {
  if (minReq === "checked_in") return status === "checked_in";
  if (minReq === "confirmed") return status === "confirmed" || status === "checked_in";
  return status !== "cancelled";
}

export function canAccessTlmCollection(
  collection: TlmCollectionRecord,
  grants: TlmGrantRecord[],
  actor: TlmActor,
  nowMs = Date.now(),
): boolean {
  if (actor.kind === "user" && actor.user.status === "active") {
    if (getEffectiveBaseRole(actor.user) === "core_admin") return true;
    if (
      getEffectiveBaseRole(actor.user) === "chapter_coordinator" &&
      collection.chapter_code &&
      actor.user.chapterCode?.toLowerCase() === collection.chapter_code.toLowerCase()
    ) {
      return true;
    }
  }

  if (collection.published !== 1) {
    return false;
  }

  if (collection.visibility === "public") return true;

  if (collection.visibility === "members" && actor.kind === "user" && actor.user.status === "active") {
    return true;
  }

  if (
    collection.visibility === "chapter" &&
    actor.kind === "user" &&
    actor.user.status === "active" &&
    collection.chapter_code &&
    actor.user.chapterCode?.toLowerCase() === collection.chapter_code.toLowerCase()
  ) {
    return true;
  }

  if (
    collection.visibility === "event_participants" &&
    actor.kind === "participant" &&
    collection.event_id === actor.eventId &&
    meetsRegRequirement(actor.status, "confirmed")
  ) {
    return true;
  }

  for (const grant of grants) {
    if (grant.collection_id !== collection.id) continue;
    if (grant.expires_at) {
      const expiresTs = Date.parse(grant.expires_at);
      // Fail closed on unparseable stored expiry dates.
      if (Number.isNaN(expiresTs) || expiresTs <= nowMs) continue;
    }

    if (actor.kind === "user" && actor.user.status === "active") {
      if (grant.subject_type === "user" && grant.subject_value === actor.user.id) return true;
      if (grant.subject_type === "role" && grant.subject_value === actor.user.role) return true;
      if (
        grant.subject_type === "chapter" &&
        actor.user.chapterCode &&
        grant.subject_value.toLowerCase() === actor.user.chapterCode.toLowerCase()
      ) {
        return true;
      }
    } else if (actor.kind === "participant") {
      if (
        grant.subject_type === "event" &&
        grant.subject_value === actor.eventId &&
        meetsRegRequirement(actor.status, grant.min_reg_status)
      ) {
        return true;
      }
    }
  }

  return false;
}

export function isTlmItemReleased(item: TlmItemRecord, nowMs = Date.now()): boolean {
  if (item.published !== 1) return false;
  if (!item.release_at) return true;
  const ts = Date.parse(item.release_at);
  // Fail closed on unparseable stored release dates.
  return !Number.isNaN(ts) && ts <= nowMs;
}

export function parseQuizQuestions(quizJson: string): QuizQuestion[] {
  try {
    const parsed = JSON.parse(quizJson || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (q): q is QuizQuestion =>
          Boolean(
            q &&
              typeof q.prompt === "string" &&
              Array.isArray(q.options) &&
              typeof q.correctIndex === "number",
          ),
      )
      .map((q) => ({
        prompt: q.prompt.trim(),
        options: q.options.map((o) => String(o)),
        correctIndex: q.correctIndex,
      }));
  } catch {
    return [];
  }
}

export function sanitizeQuizForLearner(quizJson: string): SanitizedQuizQuestion[] {
  return parseQuizQuestions(quizJson).map((q) => ({
    prompt: q.prompt,
    options: q.options,
  }));
}

export function gradeTlmQuiz(
  quizJson: string,
  answers: number[],
): { score: number; correctCount: number; totalQuestions: number } {
  const questions = parseQuizQuestions(quizJson);
  if (questions.length === 0) {
    return { score: 100, correctCount: 0, totalQuestions: 0 };
  }
  let correctCount = 0;
  for (let i = 0; i < questions.length; i++) {
    if (answers[i] === questions[i].correctIndex) {
      correctCount += 1;
    }
  }
  const score = Math.round((correctCount / questions.length) * 100);
  return { score, correctCount, totalQuestions: questions.length };
}
