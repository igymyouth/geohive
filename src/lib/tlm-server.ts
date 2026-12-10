import type { GeoHiveEnv, RegistrationRecord } from "./types";
import { getSessionUser } from "./session";
import { verifyTicketToken } from "./tickets";
import type { TlmActor } from "./tlm";

export async function resolveTlmActor(
  env: GeoHiveEnv,
  request: Request,
  ticketToken?: string | null,
): Promise<TlmActor> {
  const user = await getSessionUser(request, env);
  if (user) {
    return { kind: "user", user };
  }

  const token = (ticketToken || "").trim();
  if (token && env.TICKET_SIGNING_SECRET) {
    const claims = await verifyTicketToken(token, env.TICKET_SIGNING_SECRET);
    if (claims) {
      const reg = await env.DB.prepare(
        "SELECT id, event_id, status, ticket_code FROM registrations WHERE id = ?1 AND event_id = ?2",
      )
        .bind(claims.regId, claims.eventId)
        .first<Pick<RegistrationRecord, "id" | "event_id" | "status" | "ticket_code">>();
      if (reg && reg.status !== "cancelled" && claims.ticketCode === reg.ticket_code) {
        return {
          kind: "participant",
          registrationId: reg.id,
          eventId: reg.event_id,
          status: reg.status,
        };
      }
    }
  }

  return { kind: "public" };
}
