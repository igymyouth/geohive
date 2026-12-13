import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { isCoreAdmin } from "../../../lib/rbac";
import { computePortfolioRollups } from "../../../lib/finance";
import { getFinanceWorkspaceData } from "../../../lib/finance-server";
import type { EventRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "expenses");
  if (!gate.ok) return gate.response;

  const { user } = gate;
  const workspace = await getFinanceWorkspaceData(env, user);

  // Non-core_admin users must hold at least one active portfolio grant to access finance data
  if (!isCoreAdmin(user) && workspace.portfolios.length === 0) {
    return Response.json(
      { error: "Forbidden: no active expense portfolio grants." },
      { status: 403 },
    );
  }

  const rollupMap = computePortfolioRollups(workspace.portfolios, workspace.entries, workspace.allocations);
  const rollups = Object.fromEntries(rollupMap.entries());

  const eventsRes = isCoreAdmin(user)
    ? await env.DB.prepare(
        "SELECT id, slug, title, chapter_code, starts_at FROM events ORDER BY starts_at DESC LIMIT 100",
      ).all<Pick<EventRecord, "id" | "slug" | "title" | "chapter_code" | "starts_at">>()
    : await env.DB.prepare(
        "SELECT id, slug, title, chapter_code, starts_at FROM events WHERE published = 1 ORDER BY starts_at DESC LIMIT 100",
      ).all<Pick<EventRecord, "id" | "slug" | "title" | "chapter_code" | "starts_at">>();

  return Response.json(
    {
      ...workspace,
      rollups,
      events: eventsRes.results ?? [],
    },
    { headers: { "cache-control": "no-store" } },
  );
};
