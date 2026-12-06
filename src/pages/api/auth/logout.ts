import type { APIRoute } from "astro";
import { buildClearSessionCookieHeader } from "../../../lib/session";

export const prerender = false;

export const POST: APIRoute = async ({ url }) => {
  const isSecure = url.protocol === "https:";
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
