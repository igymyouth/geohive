import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { ensureDemoData, findDemoAccount, isDemoMode } from "../../../lib/demo";
import { buildSessionCookieHeader, isSecureRequestUrl } from "../../../lib/session";
import { signPayload } from "../../../lib/tickets";

export const prerender = false;

/**
 * Demo only: sign in as a sample account (GET /api/demo/signin?as=coordinator).
 * 404 unless GEOHIVE_DEMO=1 and the host is not the production hostname.
 */
export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  if (!isDemoMode(env, url)) return new Response("Not found", { status: 404 });

  const account = findDemoAccount(url.searchParams.get("as"));
  if (!account) return Response.redirect(new URL("/demo", url), 302);

  const secret = env.TICKET_SIGNING_SECRET?.trim();
  if (!secret) return new Response("Demo is missing TICKET_SIGNING_SECRET.", { status: 500 });

  await ensureDemoData(env.DB);
  const cookie = await signPayload(
    {
      uid: account.id,
      email: account.email,
      exp: Math.floor(Date.now() / 1000) + 12 * 3600,
      jti: crypto.randomUUID(),
    },
    secret,
  );
  return new Response(null, {
    status: 302,
    headers: {
      Location: "/dashboard",
      "Set-Cookie": buildSessionCookieHeader(cookie, isSecureRequestUrl(url)),
      "Cache-Control": "no-store",
    },
  });
};
