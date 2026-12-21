import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { ONBOARDING_GLOBAL_CONFIG_KEY } from "../../../lib/onboarding";
import { saveOnboardingTemplatePatch } from "../../../lib/onboarding-server";
import { isCoreAdmin } from "../../../lib/rbac";
import { getSessionUser } from "../../../lib/session";

export const prerender = false;

/**
 * Edit the global onboarding templates (Core Admins only). Variants not
 * mentioned keep the previous global version; explicit null removes a
 * variant so chapters fall back to the built-in defaults for it.
 */
export const PUT: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user || user.status !== "active") {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isCoreAdmin(user)) {
    return Response.json(
      { error: "Forbidden: only Core Admins can edit the global onboarding template." },
      { status: 403 },
    );
  }
  const body = (await request.json().catch(() => ({}))) as {
    google?: unknown;
    password?: unknown;
    expectedVersion?: number;
  };
  const patch: { google?: unknown; password?: unknown } = {};
  if (Object.prototype.hasOwnProperty.call(body, "google")) patch.google = body.google;
  if (Object.prototype.hasOwnProperty.call(body, "password")) patch.password = body.password;
  const saved = await saveOnboardingTemplatePatch(env, user, {
    key: ONBOARDING_GLOBAL_CONFIG_KEY,
    scope: "geohive",
    description: "Member onboarding email templates (global)",
    auditAction: "onboarding.global_template_saved",
    auditTargetId: ONBOARDING_GLOBAL_CONFIG_KEY,
    patch,
    expectedVersion: typeof body.expectedVersion === "number" ? body.expectedVersion : undefined,
  });
  if (!saved.ok) return Response.json({ error: saved.error }, { status: saved.status });
  return Response.json({ version: saved.version, stored: saved.stored });
};
