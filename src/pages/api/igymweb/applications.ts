import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { getSessionUser } from "../../../lib/session";
import { getEffectiveBaseRole, isCoreAdmin } from "../../../lib/rbac";
import { fetchFirestoreCollection } from "../../../lib/firestore";

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const collection = url.searchParams.get("collection") === "Chapters" ? "Chapters" : "Applications";
  if (collection === "Applications") {
    const gate = await requireFeatureAccess(env, request, "applications");
    if (!gate.ok) return gate.response;
  } else {
    const user = await getSessionUser(request, env);
    if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
    if (!isCoreAdmin(user) && getEffectiveBaseRole(user) !== "chapter_coordinator") {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const saRaw = env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!saRaw) {
    return Response.json(
      {
        configured: false,
        collection,
        documents: [],
        note: "Set FIREBASE_SERVICE_ACCOUNT in Cloudflare secrets / .dev.vars to query igymweb Firestore.",
      },
      { status: 200 },
    );
  }

  try {
    const documents = await fetchFirestoreCollection(saRaw, collection);
    return Response.json({
      configured: true,
      collection,
      documents,
    });
  } catch (err) {
    return Response.json(
      {
        configured: true,
        collection,
        documents: [],
        error: err instanceof Error ? err.message : "Failed to query Firestore",
      },
      { status: 502 },
    );
  }
};
