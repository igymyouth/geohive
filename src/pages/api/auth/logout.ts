import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { buildClearSessionCookieHeader, isSecureRequestUrl, revokeSessionCookie } from "../../../lib/session";

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  // Revokes the cookie session only; Bearer Firebase ID tokens are stateless
  // and expire on their own (~1h) — API clients must discard them at logout.
  await revokeSessionCookie(env, request);
  const isSecure = isSecureRequestUrl(url);
  return Response.json(
    { ok: true },
    {
      headers: {
        "set-cookie": buildClearSessionCookieHeader(isSecure),
        "cache-control": "no-store",
      },
    },
  );
};
