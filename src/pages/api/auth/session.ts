import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { authenticateWithFirebaseToken, buildSessionCookieHeader, isSecureRequestUrl } from "../../../lib/session";
import { correlateUserWithChapterMembers } from "../../../lib/members";
import { writeAuditLog } from "../../../lib/audit";

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
  try {
    const body = (await request.json().catch(() => ({}))) as { idToken?: string };
    const idToken = body.idToken?.trim();
    if (!idToken) {
      return Response.json({ error: "Missing Firebase idToken" }, { status: 400 });
    }

    const env = await getRuntimeEnv();
    const { user, cookieValue } = await authenticateWithFirebaseToken(env, idToken);
    await correlateUserWithChapterMembers(env.DB, user).catch(() => null);

    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "auth.login",
      targetType: "user",
      targetId: user.id,
    });

    const isSecure = isSecureRequestUrl(url);
    return Response.json(
      { user },
      {
        status: 200,
        headers: {
          "set-cookie": buildSessionCookieHeader(cookieValue, isSecure),
          "cache-control": "no-store",
        },
      },
    );
  } catch {
    // Generic failure: never relay roster/suspended/signature detail.
    return Response.json({ error: "Sign-in failed. Please check your credentials and try again." }, { status: 403 });
  }
};
