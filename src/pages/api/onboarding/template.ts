import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import {
  ONBOARDING_GLOBAL_SCOPE,
  isOnboardingGlobalScope,
  onboardingConfigKey,
} from "../../../lib/onboarding";
import {
  loadEffectiveOnboardingTemplates,
  loadGlobalOnboardingTemplates,
  requireOnboardingChapter,
  requireOnboardingGlobalScope,
  saveOnboardingTemplatePatch,
} from "../../../lib/onboarding-server";

export const prerender = false;

/** Effective onboarding templates for a chapter (chapter -> global -> default). */
export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  // Global scope: the panel's Global dropdown option loads just the global
  // templates (there is no chapter override to resolve).
  if (isOnboardingGlobalScope(url.searchParams.get("chapter"))) {
    const globalGate = await requireOnboardingGlobalScope(env, request);
    if (!globalGate.ok) return globalGate.response;
    const global = await loadGlobalOnboardingTemplates(env.DB);
    return Response.json(
      {
        chapterCode: ONBOARDING_GLOBAL_SCOPE,
        chapterName: "All chapters (global)",
        templates: global.templates,
        sources: global.sources,
        globalTemplates: global.templates,
        chapterOverride: {},
        globalVersion: global.globalVersion,
        chapterVersion: 0,
        hasChapterOverride: false,
      },
      { headers: { "cache-control": "no-store" } },
    );
  }
  const gate = await requireOnboardingChapter(env, request, url.searchParams.get("chapter"));
  if (!gate.ok) return gate.response;
  const effective = await loadEffectiveOnboardingTemplates(env.DB, gate.code);
  return Response.json(
    {
      chapterCode: gate.code,
      chapterName: gate.chapterName,
      templates: effective.templates,
      sources: effective.sources,
      globalTemplates: effective.globalTemplates,
      chapterOverride: effective.chapterOverride,
      globalVersion: effective.globalVersion,
      chapterVersion: effective.chapterVersion,
      hasChapterOverride: effective.hasChapterOverride,
    },
    { headers: { "cache-control": "no-store" } },
  );
};

/**
 * Save this chapter's override variants. A variant object sets that
 * chapter's version; explicit null removes it (the global template applies
 * again). Variants not mentioned keep their previous chapter override.
 */
export const PUT: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  if (isOnboardingGlobalScope(url.searchParams.get("chapter"))) {
    const globalGate = await requireOnboardingGlobalScope(env, request);
    if (!globalGate.ok) return globalGate.response;
    return Response.json(
      { error: "The global template is saved via PUT /api/onboarding/global, not per chapter." },
      { status: 400 },
    );
  }
  const gate = await requireOnboardingChapter(env, request, url.searchParams.get("chapter"));
  if (!gate.ok) return gate.response;
  const body = (await request.json().catch(() => ({}))) as {
    google?: unknown;
    password?: unknown;
    expectedVersion?: number;
  };
  const patch: { google?: unknown; password?: unknown } = {};
  if (Object.prototype.hasOwnProperty.call(body, "google")) patch.google = body.google;
  if (Object.prototype.hasOwnProperty.call(body, "password")) patch.password = body.password;
  const saved = await saveOnboardingTemplatePatch(env, gate.user, {
    key: onboardingConfigKey(gate.code),
    scope: "geohive",
    description: `Member onboarding email templates (chapter override: ${gate.code})`,
    auditAction: "onboarding.chapter_template_saved",
    auditTargetId: gate.code,
    patch,
    expectedVersion: typeof body.expectedVersion === "number" ? body.expectedVersion : undefined,
  });
  if (!saved.ok) return Response.json({ error: saved.error }, { status: saved.status });
  const effective = await loadEffectiveOnboardingTemplates(env.DB, gate.code);
  return Response.json({
    templates: effective.templates,
    sources: effective.sources,
    globalTemplates: effective.globalTemplates,
    chapterOverride: effective.chapterOverride,
    globalVersion: effective.globalVersion,
    chapterVersion: saved.version,
    hasChapterOverride: effective.hasChapterOverride,
  });
};
