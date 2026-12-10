import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../lib/cf-env";

export const prerender = false;

export const GET: APIRoute = async () => {
  try {
    const env = await getRuntimeEnv();
    await env.DB.prepare("SELECT 1 AS ok").first();
    return Response.json({
      ok: true,
      service: "geohive",
      db: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch {
    return Response.json(
      {
        ok: false,
        service: "geohive",
        error: "Service unavailable",
      },
      { status: 500 },
    );
  }
};
