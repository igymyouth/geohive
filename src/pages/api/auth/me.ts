import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { getEffectiveCapabilities } from "../../../lib/features-server";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { capabilities } = await getEffectiveCapabilities(env, user);
  return Response.json(
    { user: { ...user, capabilities } },
    { headers: { "cache-control": "no-store" } },
  );
};
