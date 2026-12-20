import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { isDemoMode, resetDemoData } from "../../../lib/demo";

export const prerender = false;

/** Demo only: wipe the demo database's content and load the sample data again. */
export const POST: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  if (!isDemoMode(env, url)) return new Response("Not found", { status: 404 });
  await resetDemoData(env.DB);
  return new Response(null, { status: 303, headers: { Location: "/demo?reset=1", "Cache-Control": "no-store" } });
};
