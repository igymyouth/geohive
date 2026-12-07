import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import type { CmsConfigRecord } from "../../../lib/types";

export const prerender = false;

function parseConfigJsonSafe(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  const key = url.searchParams.get("key")?.trim();

  const headers = {
    "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
    "access-control-allow-origin": "*",
  };

  if (key) {
    // Only public igymweb-scoped configurations are exposed here; never geohive/global keys.
    const row = await env.DB.prepare(
      "SELECT key, value_json, version, updated_at FROM cms_configs WHERE scope = 'igymweb' AND key = ?1",
    )
      .bind(key)
      .first<Pick<CmsConfigRecord, "key" | "value_json" | "version" | "updated_at">>();

    if (!row) {
      return Response.json(
        { error: "Public config not found." },
        { status: 404, headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } },
      );
    }

    return Response.json(
      {
        config: {
          key: row.key,
          value: parseConfigJsonSafe(row.value_json),
          version: row.version,
          updatedAt: row.updated_at,
        },
        generatedAt: new Date().toISOString(),
      },
      { headers },
    );
  }

  const res = await env.DB.prepare(
    "SELECT key, value_json, version, updated_at FROM cms_configs WHERE scope = 'igymweb' ORDER BY key ASC",
  ).all<Pick<CmsConfigRecord, "key" | "value_json" | "version" | "updated_at">>();

  const configs: Record<string, unknown> = {};
  for (const row of res.results ?? []) {
    configs[row.key] = parseConfigJsonSafe(row.value_json);
  }

  return Response.json(
    {
      configs,
      featureFlags:
        configs["igymweb.feature_flags"] && typeof configs["igymweb.feature_flags"] === "object"
          ? configs["igymweb.feature_flags"]
          : {},
      redirects:
        configs["igymweb.redirects"] && typeof configs["igymweb.redirects"] === "object"
          ? configs["igymweb.redirects"]
          : {},
      generatedAt: new Date().toISOString(),
    },
    { headers },
  );
};
