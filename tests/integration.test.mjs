import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";
import { unstable_startWorker } from "wrangler";

const ROOT = process.cwd();
const BUILT_WRANGLER_CONFIG = path.join(ROOT, "dist", "server", "wrangler.json");
const WRANGLER_BIN = path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const TEST_TICKET_SECRET = "integration-test-secret-32-chars-min";

function createSignedSessionCookie(uid, email) {
  // jti mirrors prod login tokens: without it, cookies minted within the
  // same wall-clock second are byte-identical and a revoked test token
  // would poison later re-mints in the same run.
  const payload = { uid, email, exp: Math.floor(Date.now() / 1000) + 3600, jti: crypto.randomUUID() };
  const body = Buffer.from(JSON.stringify(payload), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const sig = crypto
    .createHmac("sha256", TEST_TICKET_SECRET)
    .update(body)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `geohive_session=${encodeURIComponent(`${body}.${sig}`)}`;
}

function createSignedTicketToken(regId, eventId, ticketCode) {
  const payload = { regId, eventId, ticketCode, exp: Math.floor(Date.now() / 1000) + 3600 };
  const body = Buffer.from(JSON.stringify(payload), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const sig = crypto
    .createHmac("sha256", TEST_TICKET_SECRET)
    .update(body)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `${body}.${sig}`;
}

function runWranglerD1(persistDir, args) {
  return execFileSync(
    process.execPath,
    [WRANGLER_BIN, "d1", ...args, "--local", "--config", BUILT_WRANGLER_CONFIG, "--persist-to", persistDir],
    {
      cwd: ROOT,
      input: "y\n",
      stdio: ["pipe", "pipe", "pipe"],
    },
  ).toString();
}

describe("GeoHive Built Worker + D1 Integration", () => {
  let persistDir;
  let worker;

  before(async () => {
    assert.ok(fs.existsSync(BUILT_WRANGLER_CONFIG), "Run npm run build before integration tests");
    persistDir = fs.mkdtempSync(path.join(os.tmpdir(), "geohive-it-"));
    runWranglerD1(persistDir, ["migrations", "apply", "geohive-db"]);

    // Seed a 1-capacity event, RBAC users, and chapters for authenticated RBAC/concurrency tests
    runWranglerD1(persistDir, [
      "execute",
      "geohive-db",
      "--command",
      `INSERT INTO events (id, slug, title, summary, event_type, location_text, is_virtual, starts_at, timezone, registration_mode, capacity, registered_count, published)
       VALUES ('evt_cap1', 'one-seat-lab', 'One Seat Lab', 'Capacity test', 'workshop', 'Online', 1, '2026-12-29T12:00:00.000Z', 'UTC', 'open', 1, 0, 1);
       INSERT INTO events (id, slug, title, summary, event_type, location_text, is_virtual, starts_at, timezone, registration_mode, external_url, registered_count, published)
       VALUES ('evt_legacy_ext', 'legacy-external-event', 'Legacy External Event', 'Row written before the URL invariant', 'workshop', 'Online', 1, '2026-12-30T12:00:00.000Z', 'UTC', 'external', NULL, 0, 0);
       INSERT INTO users (id, email, display_name, role, chapter_code, status)
       VALUES ('usr_admin', 'admin@i-gymyouth.org', 'Core Admin', 'core_admin', NULL, 'active'),
              ('usr_coord_in', 'coord-in@i-gymyouth.org', 'India Lead', 'chapter_coordinator', 'in', 'active'),
              ('usr_member1', 'member@i-gymyouth.org', 'Plain Member', 'member', 'in', 'active');
       INSERT INTO chapters (code, name, flag, published)
       VALUES ('in', 'India', 'IN', 1), ('ca', 'Canada', 'CA', 1);
       INSERT INTO users (id, email, display_name, role, chapter_code, status)
       VALUES ('usr_leader', 'leader@i-gymyouth.org', 'Asha Leader', 'member', 'in', 'active'),
              ('usr_coord_rev', 'coord-rev@i-gymyouth.org', 'India Reviewer', 'chapter_coordinator', 'in', 'active'),
              ('usr_coord_all', 'coord-all@i-gymyouth.org', 'I-GYM Coordinator', 'chapter_coordinator', NULL, 'active');
       INSERT INTO chapter_members (id, chapter_code, full_name, role_title, slug, published)
       VALUES ('cm_ca_scope', 'ca', 'Canada Scope Test', 'Youth Leader', 'ca-canada-scope-test', 1);
       INSERT INTO chapter_members (id, chapter_code, full_name, role_title, user_id, slug, published)
       VALUES ('cm_leader', 'in', 'Asha Leader', 'Youth Leader', 'usr_leader', 'in-asha-leader', 1);
       INSERT INTO users (id, email, display_name, role, chapter_code, status)
       VALUES ('usr_leader_name', 'name@i-gymyouth.org', 'Nina Oldname', 'member', 'in', 'active');
       INSERT INTO chapter_members (id, chapter_code, full_name, role_title, user_id, slug, published)
       VALUES ('cm_leader_name', 'in', 'Nina Oldname', 'Youth Leader', 'usr_leader_name', 'in-nina-oldname', 1);
       INSERT INTO users (id, email, display_name, role, chapter_code, status)
       VALUES ('usr_leader_corr', 'corr@i-gymyouth.org', 'Corr Loginname', 'member', 'in', 'active');
       INSERT INTO chapter_members (id, chapter_code, full_name, role_title, contact, slug, published)
       VALUES ('cm_leader_corr', 'in', 'Corr Publicname', 'Youth Leader', 'corr@i-gymyouth.org', 'in-corr-publicname', 1);
       INSERT INTO outreach_plans (id, chapter_code, leader_member_id, created_by, title, starts_on, place, audience, goals, status, images_json)
       VALUES ('opl_seed_report', 'in', 'cm_leader', 'usr_leader', 'Fossil Walk at Lonar', '2026-11-20', 'Lonar', 'Grade 7 students',
               'Walk the crater rim and explain impact geology to students.', 'approved',
               '[{"url":"/api/media/public/in/test-walk.webp","alt":"Students at the rim","caption":"Students at the rim"}]');
       INSERT INTO chapter_members (id, chapter_code, full_name, role_title, slug, published)
       VALUES ('cm_unclaimed', 'in', 'Meera Unclaimed', 'Youth Leader', 'in-meera-unclaimed', 1);
       INSERT INTO access_requests (id, email, firebase_uid, full_name, chapter_code, member_id, message)
       VALUES ('acr_claim', 'meera@example.org', 'fb_meera', 'Meera Unclaimed', 'in', 'cm_unclaimed', 'That is me on the India page.'),
              ('acr_new', 'nikhil@example.org', 'fb_nikhil', 'Nikhil New', 'in', NULL, 'Joined at the Pune workshop.'),
              ('acr_decline', 'spam@example.org', 'fb_spam', 'Spam Person', 'in', NULL, ''),
              ('acr_ca', 'casey@example.org', 'fb_casey', 'Casey Canada', 'ca', NULL, '');`,
    ]);

    worker = await unstable_startWorker({
      config: BUILT_WRANGLER_CONFIG,
      entrypoint: path.join(ROOT, "dist", "server", "entry.mjs"),
      envFiles: [],
      bindings: {
        TICKET_SIGNING_SECRET: { type: "secret_text", value: TEST_TICKET_SECRET },
        DEPLOY_CALLBACK_SECRET: { type: "secret_text", value: "integration-runner-secret-32-chars" },
        KEEPALIVE_TOKEN: { type: "secret_text", value: "integration-runner-secret-32-chars" },
        NOTIFY_TOKEN: { type: "secret_text", value: "integration-runner-secret-32-chars" },
        CHAPTER_IMPORT_TOKEN: { type: "secret_text", value: "integration-runner-secret-32-chars" },
        PREVIEW_SIGNING_SECRET: { type: "secret_text", value: "integration-preview-secret-32-chars" },
        FIREBASE_SERVICE_ACCOUNT: { type: "secret_text", value: "" },
        // Onboarding password-method tests must never touch the live
        // igym-geohive project: point the Identity Toolkit REST base at a
        // dead local port so sign-up fails fast and is asserted as such.
        FIREBASE_AUTH_REST_BASE_URL: { type: "secret_text", value: "http://127.0.0.1:9" },
        BOOTSTRAP_ADMIN_EMAILS: { type: "secret_text", value: "admin@i-gymyouth.org" },
        TURNSTILE_SECRET_KEY: { type: "secret_text", value: "1x0000000000000000000000000000000AA" },
        PUBLIC_TURNSTILE_SITE_KEY: { type: "secret_text", value: "1x00000000000000000000AA" },
        GMAIL_CLIENT_ID: { type: "secret_text", value: "" },
        GMAIL_CLIENT_SECRET: { type: "secret_text", value: "" },
        GMAIL_REFRESH_TOKEN: { type: "secret_text", value: "" },
        BREVO_API_KEY: { type: "secret_text", value: "" },
        RESEND_API_KEY: { type: "secret_text", value: "" },
        B2_ENDPOINT: { type: "secret_text", value: "" },
        B2_BUCKET: { type: "secret_text", value: "" },
        B2_KEY_ID: { type: "secret_text", value: "" },
        B2_APP_KEY: { type: "secret_text", value: "" },
        // Never let a local .dev.vars GITHUB_TOKEN leak into the test worker:
        // the deploy-dispatch test must stay hermetic (a real token makes it
        // fire an actual igymweb workflow_dispatch on master).
        GITHUB_TOKEN: { type: "secret_text", value: "" },
      },
      dev: {
        persist: persistDir,
        logLevel: "error",
      },
    });
    await worker.ready;
  });

  after(async () => {
    if (worker) await worker.dispose();
    if (persistDir) fs.rmSync(persistDir, { recursive: true, force: true });
  });

  it("serves /api/health and security headers + CSP on HTML pages", async () => {
    const healthRes = await worker.fetch("http://geohive.local/api/health");
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.ok((healthRes.headers.get("strict-transport-security") || "").includes("max-age=31536000"));
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.db, "connected");

    const eventsPage = await worker.fetch("http://geohive.local/events");
    assert.equal(eventsPage.status, 200);
    assert.equal(eventsPage.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(eventsPage.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    const csp = eventsPage.headers.get("content-security-policy") || "";
    assert.ok(csp.includes("challenges.cloudflare.com"));
    assert.ok(csp.includes("igym-geohive.firebaseapp.com"));
  });

  it("serves edge-cached public JSON and ICS event feeds", async () => {
    const jsonRes = await worker.fetch("http://geohive.local/api/public/events");
    assert.equal(jsonRes.status, 200);
    const body = await jsonRes.json();
    assert.ok(body.events.length >= 2);

    const icsRes = await worker.fetch("http://geohive.local/api/public/events.ics");
    assert.equal(icsRes.status, 200);
    assert.ok((icsRes.headers.get("content-type") || "").includes("text/calendar"));
    const icsText = await icsRes.text();
    assert.ok(icsText.includes("BEGIN:VCALENDAR"));
    assert.ok(icsText.includes("SUMMARY:One Seat Lab"));
  });

  it("handles atomic capacity, duplicate rejection, waitlist overflow, and pass cancellation", async () => {
    const register = (fullName, email) =>
      worker.fetch("http://geohive.local/api/events/one-seat-lab/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          countryOrCity: "India",
          consentAccepted: true,
          turnstileToken: "integration-turnstile-token",
        }),
      });

    const r1 = await register("First Learner", "first@example.org");
    assert.equal(r1.status, 201);
    const d1 = await r1.json();
    assert.equal(d1.registration.status, "confirmed");
    // Pass URL and ticket code are never returned over HTTP; they are
    // delivered only to the registered inbox.
    assert.equal(d1.registration.passUrl, undefined);
    assert.equal(d1.registration.ticketCode, undefined);
    assert.ok(d1.registration.id);

    const dup = await register("First Learner", "first@example.org");
    assert.equal(dup.status, 409);
    const dupJson = await dup.json();
    assert.equal(dupJson.ticketCode, undefined, "duplicate responses must not disclose the existing ticket code");

    const r2 = await register("Second Learner", "second@example.org");
    assert.equal(r2.status, 201);
    const d2 = await r2.json();
    assert.equal(d2.registration.status, "waitlisted");

    // Mint the pass token the way the emailed link would carry it, using
    // the registration row an admin can see (no HTTP disclosure to caller).
    const adminCookieForPass = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const manageForPass = await (
      await worker.fetch("http://geohive.local/api/events/one-seat-lab/manage", {
        headers: { cookie: adminCookieForPass },
      })
    ).json();
    const firstRegRow = manageForPass.registrations.find((r) => r.id === d1.registration.id);
    assert.ok(firstRegRow);
    const token = createSignedTicketToken(firstRegRow.id, firstRegRow.event_id, firstRegRow.ticket_code);
    const passPage = await worker.fetch(
      `http://geohive.local/events/one-seat-lab/pass?t=${encodeURIComponent(token)}`,
    );
    assert.equal(passPage.status, 200);

    const cancelRes = await worker.fetch("http://geohive.local/api/events/one-seat-lab/pass", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, action: "cancel" }),
    });
    assert.equal(cancelRes.status, 200);
    const cancelJson = await cancelRes.json();
    assert.equal(cancelJson.status, "cancelled");
  });

  it("enforces auth on protected routes and runner secret on deploy endpoints", async () => {
    for (const p of ["/api/users", "/api/configs", "/api/deploy", "/api/chapters", "/api/audit"]) {
      const res = await worker.fetch(`http://geohive.local${p}`);
      assert.equal(res.status, 401, `${p} should return 401 when unauthenticated`);
    }

    const dashRes = await worker.fetch("http://geohive.local/dashboard", { redirect: "manual" });
    assert.equal(dashRes.status, 302);
    assert.ok((dashRes.headers.get("location") || "").endsWith("/login"));

    const badCallback = await worker.fetch("http://geohive.local/api/deploy/callback", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer wrong" },
      body: JSON.stringify({ jobId: "job_x", status: "succeeded" }),
    });
    assert.equal(badCallback.status, 401);

    const validJobCheck = await worker.fetch("http://geohive.local/api/deploy/job?id=job_missing", {
      headers: { authorization: "Bearer integration-runner-secret-32-chars" },
    });
    assert.equal(validJobCheck.status, 404);

    // Deploy dispatch is allowlisted to igymweb ci.yml on master; retired
    // workflow files, other branches, and patch payloads are rejected (400)
    // even for an admin who may request a plain rebuild. (Seeded coordinator
    // template carries deploys:false, so the admin is the dispatch-capable actor.)
    const coordDeployCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    for (const payload of [
      { workflowFile: "geohive-deploy.yml" },
      { workflowFile: "ci.yml", targetBranch: "main" },
      { payload: { patch: "diff --git a/src/middleware.ts b/src/middleware.ts\n+evil" } },
    ]) {
      const rejected = await worker.fetch("http://geohive.local/api/deploy", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: coordDeployCookie },
        body: JSON.stringify({ summary: "should be rejected", scope: "chapter", ...payload }),
      });
      assert.equal(rejected.status, 400, JSON.stringify(payload));
    }

    const plainRebuild = await worker.fetch("http://geohive.local/api/deploy", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordDeployCookie },
      body: JSON.stringify({ summary: "plain rebuild", scope: "chapter" }),
    });
    assert.equal(plainRebuild.status, 200);
    const plainRebuildJson = await plainRebuild.json();
    assert.equal(plainRebuildJson.dispatched, false); // no GITHUB_TOKEN configured in tests

    const unauthKeepalive = await worker.fetch("http://geohive.local/api/email/keepalive", {
      method: "POST",
    });
    assert.equal(unauthKeepalive.status, 401);

    const runnerKeepalive = await worker.fetch("http://geohive.local/api/email/keepalive", {
      method: "POST",
      headers: { authorization: "Bearer integration-runner-secret-32-chars" },
    });
    assert.equal(runnerKeepalive.status, 503);
    const keepaliveJson = await runnerKeepalive.json();
    assert.equal(keepaliveJson.ok, false);
    assert.equal(keepaliveJson.configuredCount, 0);
    assert.deepEqual(
      keepaliveJson.results.map((r) => r.provider),
      ["gmail", "brevo", "resend"],
    );
  });

  it("covers session identity, event ICS, broadcast, media, finance receipt, link profiles, and applications endpoints", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const coordCookie = createSignedSessionCookie("usr_coord_in", "coord-in@i-gymyouth.org");

    // /api/auth/me + logout
    const meUnauth = await worker.fetch("http://geohive.local/api/auth/me");
    assert.equal(meUnauth.status, 401);
    const meRes = await worker.fetch("http://geohive.local/api/auth/me", {
      headers: { cookie: adminCookie },
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.user.email, "admin@i-gymyouth.org");
    assert.equal(meJson.user.capabilities.roles, true);

    const logoutRes = await worker.fetch("http://geohive.local/api/auth/logout", { method: "POST" });
    assert.equal(logoutRes.status, 200);
    assert.match(logoutRes.headers.get("set-cookie") || "", /geohive_session=/);
    assert.match(logoutRes.headers.get("set-cookie") || "", /Max-Age=0/);

    // Server-side revocation: a logged-out token is rejected even though
    // its signature/expiry are still valid (dedicated member cookie so the
    // admin/coord cookies used below stay valid).
    const memberCookie = createSignedSessionCookie("usr_member1", "member@i-gymyouth.org");
    const memberMeBefore = await worker.fetch("http://geohive.local/api/auth/me", {
      headers: { cookie: memberCookie },
    });
    assert.equal(memberMeBefore.status, 200);
    const memberLogout = await worker.fetch("http://geohive.local/api/auth/logout", {
      method: "POST",
      headers: { cookie: memberCookie },
    });
    assert.equal(memberLogout.status, 200);
    const memberMeAfter = await worker.fetch("http://geohive.local/api/auth/me", {
      headers: { cookie: memberCookie },
    });
    assert.equal(memberMeAfter.status, 401);

    // Per-event ICS feed (public, published events only)
    const icsRes = await worker.fetch("http://geohive.local/api/events/one-seat-lab/ics");
    assert.equal(icsRes.status, 200);
    assert.match(icsRes.headers.get("content-type") || "", /text\/calendar/);
    const icsBody = await icsRes.text();
    assert.match(icsBody, /BEGIN:VCALENDAR/);
    assert.match(icsBody, /one-seat-lab/);
    const ics404 = await worker.fetch("http://geohive.local/api/events/no-such-event/ics");
    assert.equal(ics404.status, 404);

    // Broadcast: auth gate, subject validation, and delivery accounting
    // (no email providers are configured in tests, so sends fail per-recipient).
    const broadcastUnauth = await worker.fetch("http://geohive.local/api/events/one-seat-lab/broadcast", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subject: "Hello everyone", messageMd: "See you there soon." }),
    });
    assert.equal(broadcastUnauth.status, 401);

    const broadcastBadSubject = await worker.fetch("http://geohive.local/api/events/one-seat-lab/broadcast", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ subject: "ab", messageMd: "See you there soon." }),
    });
    assert.equal(broadcastBadSubject.status, 400);

    const broadcastRes = await worker.fetch("http://geohive.local/api/events/one-seat-lab/broadcast", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ subject: "Hello everyone", messageMd: "See you there soon." }),
    });
    const broadcastJson = await broadcastRes.json();
    if (broadcastRes.status === 400) {
      // No confirmed registrations exist yet at this point in the suite.
      assert.match(broadcastJson.error, /No recipients match/);
    } else {
      // Email Oracle: broadcasts queue for Core Admin approval; nothing is
      // sent (or attempted) at queue time.
      assert.equal(broadcastRes.status, 200);
      assert.ok(broadcastJson.total >= 1, "seeded event should have confirmed recipients");
      assert.equal(broadcastJson.queued, true);
      assert.equal(broadcastJson.queuedCount, broadcastJson.total);
      assert.equal(broadcastJson.sentCount, 0);
      assert.equal(broadcastJson.failedCount, 0);
      assert.ok(broadcastJson.campaignId);
    }

    // Media upload-url + complete: auth gate, then clean 503 without B2 config
    const uploadUrlUnauth = await worker.fetch("http://geohive.local/api/media/upload-url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ filename: "x.png", contentType: "image/png", visibility: "public", bytes: 10 }),
    });
    assert.equal(uploadUrlUnauth.status, 401);
    const uploadUrlRes = await worker.fetch("http://geohive.local/api/media/upload-url", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ filename: "x.png", contentType: "image/png", visibility: "public", bytes: 10 }),
    });
    assert.equal(uploadUrlRes.status, 503);

    const completeUnauth = await worker.fetch("http://geohive.local/api/media/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ objectKey: "public/in/2026/x.png" }),
    });
    assert.equal(completeUnauth.status, 401);
    const completeRes = await worker.fetch("http://geohive.local/api/media/complete", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ objectKey: "public/in/2026/x.png" }),
    });
    assert.equal(completeRes.status, 503);

    // Finance receipt upload: auth gate, then clean 503 without B2 config
    const receiptUnauth = await worker.fetch("http://geohive.local/api/finance/receipt?entryId=entry_x", {
      method: "PUT",
      headers: { "content-type": "application/pdf" },
      body: new Uint8Array([37, 80, 68, 70]),
    });
    assert.equal(receiptUnauth.status, 401);
    const receiptRes = await worker.fetch("http://geohive.local/api/finance/receipt?entryId=entry_x", {
      method: "PUT",
      headers: { "content-type": "application/pdf", cookie: adminCookie },
      body: new Uint8Array([37, 80, 68, 70]),
    });
    assert.equal(receiptRes.status, 503);

    // Link profiles: admin list/create, coordinator cannot edit global
    const profilesUnauth = await worker.fetch("http://geohive.local/api/links/profiles");
    assert.equal(profilesUnauth.status, 401);
    const profilesRes = await worker.fetch("http://geohive.local/api/links/profiles", {
      headers: { cookie: adminCookie },
    });
    assert.equal(profilesRes.status, 200);
    const profilesJson = await profilesRes.json();
    assert.ok(profilesJson.profiles.some((p) => p.handle === "global"));

    const createProfileRes = await worker.fetch("http://geohive.local/api/links/profiles", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ handle: "testboard", displayName: "Test Board", chapterCode: "in" }),
    });
    assert.equal(createProfileRes.status, 200);
    const createProfileJson = await createProfileRes.json();
    assert.equal(createProfileJson.profile.handle, "testboard");

    const coordGlobalProfile = await worker.fetch("http://geohive.local/api/links/profiles", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ handle: "global", displayName: "Global" }),
    });
    assert.equal(coordGlobalProfile.status, 403);

    // igymweb Applications bridge: auth gate, then configured:false without SA
    const applicationsUnauth = await worker.fetch("http://geohive.local/api/igymweb/applications");
    assert.equal(applicationsUnauth.status, 401);
    const applicationsRes = await worker.fetch("http://geohive.local/api/igymweb/applications", {
      headers: { cookie: adminCookie },
    });
    assert.equal(applicationsRes.status, 200);
    const applicationsJson = await applicationsRes.json();
    // Local runs may have a real FIREBASE_SERVICE_ACCOUNT wired; CI does not.
    assert.equal(typeof applicationsJson.configured, "boolean");
    assert.ok(Array.isArray(applicationsJson.documents));
    if (!applicationsJson.configured) {
      assert.deepEqual(applicationsJson.documents, []);
    }

    // Applications digest: auth gates (runner secret or applications capability)
    const notifyUnauth = await worker.fetch("http://geohive.local/api/igymweb/notify-new", { method: "POST" });
    assert.equal(notifyUnauth.status, 401);
    const notifyCoord = await worker.fetch("http://geohive.local/api/igymweb/notify-new", {
      method: "POST",
      headers: { cookie: coordCookie },
    });
    assert.equal(notifyCoord.status, 403);
    if (!applicationsJson.configured) {
      const notifyRunner = await worker.fetch("http://geohive.local/api/igymweb/notify-new", {
        method: "POST",
        headers: { authorization: "Bearer integration-runner-secret-32-chars" },
      });
      assert.equal(notifyRunner.status, 400); // FIREBASE_SERVICE_ACCOUNT not configured in tests
    }
    // With a real SA configured (local dev), skip the runner digest path:
    // exercising it would email real admins about unseen applications.
  });

  it("Email Oracle queues broadcast/coordinator mail for approval and sends roster invite/role-change mail", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const coordCookie = createSignedSessionCookie("usr_coord_in", "coord-in@i-gymyouth.org");

    const createRes = await worker.fetch("http://geohive.local/api/events", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        title: "Oracle Lab",
        slug: "oracle-lab",
        chapterCode: "in",
        startsAt: "2027-03-01T14:00:00.000Z",
        registrationRequired: true,
        published: true,
      }),
    });
    assert.equal(createRes.status, 201);

    const regRes = await worker.fetch("http://geohive.local/api/events/oracle-lab/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fullName: "Oracle Learner",
        email: "oracle-learner@example.org",
        countryOrCity: "India",
        consentAccepted: true,
        turnstileToken: "integration-turnstile-token",
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.equal(regJson.registration.status, "confirmed");
    const regId = regJson.registration.id;

    const broadcastPayload = { subject: "Oracle hello", messageMd: "See you at the lab." };

    // Coordinator has no `email` capability yet: cannot even queue.
    const coordBlocked = await worker.fetch("http://geohive.local/api/events/oracle-lab/broadcast", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify(broadcastPayload),
    });
    assert.equal(coordBlocked.status, 403);
    assert.match((await coordBlocked.json()).error, /Email capability/);

    // Outbox APIs: unauthenticated 401, non-Core-Admin 403.
    assert.equal((await worker.fetch("http://geohive.local/api/email/outbox")).status, 401);
    const coordList = await worker.fetch("http://geohive.local/api/email/outbox", {
      headers: { cookie: coordCookie },
    });
    assert.equal(coordList.status, 403);

    // Core Admin grants the coordinator the email capability (per-user override).
    const grantRes = await worker.fetch("http://geohive.local/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ id: "usr_coord_in", featureOverrides: { email: true } }),
    });
    assert.equal(grantRes.status, 200);

    // Now the coordinator can queue — but nothing is sent at queue time.
    const queuedRes = await worker.fetch("http://geohive.local/api/events/oracle-lab/broadcast", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify(broadcastPayload),
    });
    assert.equal(queuedRes.status, 200);
    const queuedJson = await queuedRes.json();
    assert.equal(queuedJson.queued, true);
    assert.equal(queuedJson.queuedCount, 1);
    assert.equal(queuedJson.sentCount, 0);
    assert.ok(queuedJson.campaignId);

    const listRes = await worker.fetch(
      `http://geohive.local/api/email/outbox?campaignId=${encodeURIComponent(queuedJson.campaignId)}&status=queued`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.count, 1);
    const queuedRow = listJson.emails[0];
    assert.equal(queuedRow.category, "events-broadcast");
    assert.equal(queuedRow.requested_by_email, "coord-in@i-gymyouth.org");
    assert.equal(queuedRow.text_body, undefined, "list payload must not leak message bodies");
    const queuedId = queuedRow.id;

    // The requesting coordinator is not an approver.
    const coordApprove = await worker.fetch(`http://geohive.local/api/email/outbox/${queuedId}/approve`, {
      method: "POST",
      headers: { cookie: coordCookie },
    });
    assert.equal(coordApprove.status, 403);

    // Core Admin approves: dispatch is attempted (providers are unconfigured
    // in tests, so the row lands failed rather than sent — not stuck queued).
    const approveRes = await worker.fetch(`http://geohive.local/api/email/outbox/${queuedId}/approve`, {
      method: "POST",
      headers: { cookie: adminCookie },
    });
    assert.equal(approveRes.status, 200);
    const approveJson = await approveRes.json();
    assert.equal(approveJson.ok, false);
    assert.equal(approveJson.email.status, "failed");
    assert.equal(approveJson.email.approved_by_email, "admin@i-gymyouth.org");

    // Retry from failed is allowed (and fails again without provider keys).
    const retryRes = await worker.fetch(`http://geohive.local/api/email/outbox/${queuedId}/approve`, {
      method: "POST",
      headers: { cookie: adminCookie },
    });
    assert.equal(retryRes.status, 200);
    assert.equal((await retryRes.json()).email.status, "failed");

    // Coordinator pass resend queues an events email; Core Admin rejects it.
    const resendRes = await worker.fetch(
      `http://geohive.local/api/events/oracle-lab/registrations/${encodeURIComponent(regId)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: coordCookie },
        body: JSON.stringify({ resendPass: true }),
      },
    );
    assert.equal(resendRes.status, 200);
    const resendJson = await resendRes.json();
    assert.equal(resendJson.emailResult.queued, true);
    const resendOutboxId = resendJson.emailResult.outboxId;
    assert.ok(resendOutboxId);

    const rejectRes = await worker.fetch(`http://geohive.local/api/email/outbox/${resendOutboxId}/reject`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ reason: "Wrong draft" }),
    });
    assert.equal(rejectRes.status, 200);
    const rejectJson = await rejectRes.json();
    assert.equal(rejectJson.email.status, "rejected");
    assert.equal(rejectJson.email.rejection_reason, "Wrong draft");

    // A rejected row can never be approved afterwards.
    const approveRejected = await worker.fetch(`http://geohive.local/api/email/outbox/${resendOutboxId}/approve`, {
      method: "POST",
      headers: { cookie: adminCookie },
    });
    assert.equal(approveRejected.status, 409);

    // Whole-campaign approval path.
    const queued2Res = await worker.fetch("http://geohive.local/api/events/oracle-lab/broadcast", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ subject: "Oracle follow-up", messageMd: "Second notice." }),
    });
    assert.equal(queued2Res.status, 200);
    const queued2Json = await queued2Res.json();
    const campaignRes = await worker.fetch(
      `http://geohive.local/api/email/outbox/campaigns/${encodeURIComponent(queued2Json.campaignId)}/approve`,
      { method: "POST", headers: { cookie: adminCookie } },
    );
    assert.equal(campaignRes.status, 200);
    const campaignJson = await campaignRes.json();
    assert.equal(campaignJson.total, 1);
    assert.equal(campaignJson.sentCount, 0);
    assert.equal(campaignJson.failedCount, 1);

    // Queue alerts were recorded as transactional sends to the ops inbox.
    const alertList = await (
      await worker.fetch("http://geohive.local/api/email/outbox?category=transactional&limit=100", {
        headers: { cookie: adminCookie },
      })
    ).json();
    const alertRows = alertList.emails.filter(
      (e) => e.to_address === "igymyouth@gmail.com" && e.subject.includes("awaiting approval"),
    );
    assert.ok(alertRows.length >= 1, "queue alert ping should be recorded");

    // Roster invite email: default on (attempted; fails without provider keys).
    const inviteRes = await worker.fetch("http://geohive.local/api/users", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        email: "oracle-invitee@example.org",
        displayName: "Oracle Invitee",
        role: "member",
        chapterCode: "in",
      }),
    });
    assert.equal(inviteRes.status, 201);
    const inviteJson = await inviteRes.json();
    assert.equal(inviteJson.emailSent, false);
    assert.equal(inviteJson.emailSkipped, false);
    const inviteeId = inviteJson.user.id;

    // Toggle off: no invite email is attempted or recorded.
    const silentRes = await worker.fetch("http://geohive.local/api/users", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        email: "oracle-silent@example.org",
        displayName: "Oracle Silent",
        role: "member",
        chapterCode: "in",
        sendEmailNotification: false,
      }),
    });
    assert.equal(silentRes.status, 201);
    const silentJson = await silentRes.json();
    assert.equal(silentJson.emailSkipped, true);
    const silentId = silentJson.user.id;

    // Role change emails by default; toggle-off suppresses it.
    const roleRes = await worker.fetch("http://geohive.local/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ id: inviteeId, role: "chapter_coordinator", chapterCode: "in" }),
    });
    assert.equal(roleRes.status, 200);
    const roleJson = await roleRes.json();
    assert.equal(roleJson.user.role, "chapter_coordinator");
    assert.equal(roleJson.emailSent, false);
    assert.equal(roleJson.emailSkipped, false);

    const silentRoleRes = await worker.fetch("http://geohive.local/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        id: silentId,
        role: "chapter_coordinator",
        chapterCode: "in",
        sendEmailNotification: false,
      }),
    });
    assert.equal(silentRoleRes.status, 200);
    assert.equal((await silentRoleRes.json()).emailSkipped, true);

    const invitesList = await (
      await worker.fetch("http://geohive.local/api/email/outbox?category=invites&limit=100", {
        headers: { cookie: adminCookie },
      })
    ).json();
    const inviteeRows = invitesList.emails.filter((e) => e.to_address === "oracle-invitee@example.org");
    assert.equal(inviteeRows.length, 2, "invite + role-change emails recorded");
    assert.equal(
      invitesList.emails.filter((e) => e.to_address === "oracle-silent@example.org").length,
      0,
      "toggle-off must record no invite mail",
    );

    const detailRes = await worker.fetch(`http://geohive.local/api/email/outbox/${inviteeRows[0].id}`, {
      headers: { cookie: adminCookie },
    });
    assert.equal(detailRes.status, 200);
    const detailJson = await detailRes.json();
    assert.ok(detailJson.email.subject.includes("[GeoHive · Invites]"));
    assert.ok(detailJson.email.text_body.includes("/login"), "invite mail carries the login link");
  });

  it("enforces authenticated RBAC boundaries (403), config schema (400), optimistic lock (409), and TLM quizzes", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const coordCookie = createSignedSessionCookie("usr_coord_in", "coord-in@i-gymyouth.org");

    // 1. Coordinator blocked from Core Admin routes and other chapters (403)
    const coordConfigs = await worker.fetch("http://geohive.local/api/configs", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ key: "igymweb.feature_flags", valueJson: "{}" }),
    });
    assert.equal(coordConfigs.status, 403);

    const coordUsers = await worker.fetch("http://geohive.local/api/users", {
      headers: { cookie: coordCookie },
    });
    assert.equal(coordUsers.status, 403);

    // Plain member (no configs capability) is denied GET /api/configs.
    const memberCookie = createSignedSessionCookie("usr_member1", "member@i-gymyouth.org");
    const memberConfigs = await worker.fetch("http://geohive.local/api/configs", {
      headers: { cookie: memberCookie },
    });
    assert.equal(memberConfigs.status, 403);

    const coordKeepalive = await worker.fetch("http://geohive.local/api/email/keepalive", {
      method: "POST",
      headers: { cookie: coordCookie },
    });
    assert.equal(coordKeepalive.status, 403);

    const coordOtherChap = await worker.fetch("http://geohive.local/api/chapters/ca/members", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ fullName: "Blocked User" }),
    });
    assert.equal(coordOtherChap.status, 403);

    const coordOtherChapGet = await worker.fetch("http://geohive.local/api/chapters/ca/members", {
      headers: { cookie: coordCookie },
    });
    assert.equal(coordOtherChapGet.status, 403);

    // 2. Coordinator allowed within assigned chapter 'in' (201)
    const coordOwnChap = await worker.fetch("http://geohive.local/api/chapters/in/members", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ fullName: "Asha Sharma", roleTitle: "Coordinator" }),
    });
    assert.equal(coordOwnChap.status, 201);

    // 3. Config schema validation (400) & optimistic concurrency conflict (409)
    const badRedirect = await worker.fetch("http://geohive.local/api/configs", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        key: "igymweb.redirects",
        scope: "igymweb",
        valueJson: '{"bad-no-slash":"gb"}',
      }),
    });
    assert.equal(badRedirect.status, 400);

    const okSave = await worker.fetch("http://geohive.local/api/configs", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        key: "igymweb.redirects",
        scope: "igymweb",
        valueJson: '{"/uk":"/gb"}',
        expectedVersion: 1,
      }),
    });
    assert.equal(okSave.status, 200);

    const staleSave = await worker.fetch("http://geohive.local/api/configs", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        key: "igymweb.redirects",
        scope: "igymweb",
        valueJson: '{"/uk":"/gb","/usa":"/us"}',
        expectedVersion: 1,
      }),
    });
    assert.equal(staleSave.status, 409);

    // 4. TLM collection + quiz creation + auto-grading
    const colRes = await worker.fetch("http://geohive.local/api/tlm/collections", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        title: "Earth Systems Quiz Pack",
        visibility: "members",
        published: true,
      }),
    });
    assert.equal(colRes.status, 201);
    const colJson = await colRes.json();

    const itemRes = await worker.fetch("http://geohive.local/api/tlm/collections", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        action: "upsert_item",
        collectionId: colJson.collection.id,
        item: {
          title: "Rocks Quiz",
          itemType: "quiz",
          quizJson: JSON.stringify([
            { prompt: "Igneous rock?", options: ["Granite", "Limestone"], correctIndex: 0 },
          ]),
        },
      }),
    });
    assert.equal(itemRes.status, 200);
    const itemJson = await itemRes.json();

    const gradeRes = await worker.fetch("http://geohive.local/api/tlm/progress", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        itemId: itemJson.itemId,
        answers: [0],
      }),
    });
    assert.equal(gradeRes.status, 200);
    const gradeJson = await gradeRes.json();
    assert.equal(gradeJson.quizScore, 100);

    // Unsafe TLM resource URLs are rejected at write time (400).
    const badResourceItem = await worker.fetch("http://geohive.local/api/tlm/collections", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        action: "upsert_item",
        collectionId: colJson.collection.id,
        item: {
          title: "Evil Resource",
          itemType: "link",
          resourceUrl: "javascript:alert(1)",
        },
      }),
    });
    assert.equal(badResourceItem.status, 400);

    // 5. Media routes & gated TLM download boundaries
    const unauthMedia = await worker.fetch("http://geohive.local/api/media");
    assert.equal(unauthMedia.status, 401);

    const badPublicPath = await worker.fetch("http://geohive.local/api/media/public/tlm/private.pdf");
    assert.equal(badPublicPath.status, 400);

    const privCol = await worker.fetch("http://geohive.local/api/tlm/collections", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        title: "Private B2 Lab Pack",
        visibility: "private",
        published: true,
      }),
    });
    assert.equal(privCol.status, 201);
    const privColJson = await privCol.json();

    const privItem = await worker.fetch("http://geohive.local/api/tlm/collections", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        action: "upsert_item",
        collectionId: privColJson.collection.id,
        item: {
          title: "Field Dataset PDF",
          itemType: "file",
          resourceUrl: "b2://tlm/private-b2-lab-pack/dataset.pdf",
        },
      }),
    });
    assert.equal(privItem.status, 200);
    const privItemJson = await privItem.json();

    // Cross-collection upsert: an item id belonging to another collection
    // cannot be overwritten through this collection (403), even by an admin.
    const crossCollectionUpsert = await worker.fetch("http://geohive.local/api/tlm/collections", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        action: "upsert_item",
        collectionId: colJson.collection.id,
        item: { id: privItemJson.itemId, title: "Hijacked Item", itemType: "file" },
      }),
    });
    assert.equal(crossCollectionUpsert.status, 403);

    const deniedDownload = await worker.fetch(
      `http://geohive.local/api/tlm/items/${encodeURIComponent(privItemJson.itemId)}/download`,
    );
    assert.equal(deniedDownload.status, 403);

    const adminDownload = await worker.fetch(
      `http://geohive.local/api/tlm/items/${encodeURIComponent(privItemJson.itemId)}/download`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(adminDownload.status, 503);

    // 6. Normal Pages CMS + outreach PATCH editing
    const coordPageDeny = await worker.fetch("http://geohive.local/api/cms/pages", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ slug: "about", title: "Denied" }),
    });
    assert.equal(coordPageDeny.status, 403);

    const createPage = await worker.fetch("http://geohive.local/api/cms/pages", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        slug: "about",
        title: "About I-GYM",
        summary: "Global youth geoscience community.",
        bodyMd: "## Mission\nConnecting student chapters worldwide.",
        published: true,
      }),
    });
    assert.equal(createPage.status, 201);

    const publicPage = await worker.fetch("http://geohive.local/api/public/pages?slug=about");
    assert.equal(publicPage.status, 200);
    const publicPageJson = await publicPage.json();
    assert.equal(publicPageJson.page.title, "About I-GYM");

    // Draft preview flow: unpublished page is invisible publicly until a
    // scoped HMAC preview token (minted via the cms-gated endpoint) is
    // presented; the draft response is private/no-store and slug-bound.
    const createDraft = await worker.fetch("http://geohive.local/api/cms/pages", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        slug: "preview-probe",
        title: "Preview Probe Draft",
        bodyMd: "## Draft heading\nSecret draft body.",
        published: false,
      }),
    });
    assert.equal(createDraft.status, 201);
    const draftPublic = await worker.fetch("http://geohive.local/api/public/pages?slug=preview-probe");
    assert.equal(draftPublic.status, 404);

    const mintUnauth = await worker.fetch("http://geohive.local/api/cms/preview-token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: "preview-probe" }),
    });
    assert.equal(mintUnauth.status, 401);

    const mintAsCoord = await worker.fetch("http://geohive.local/api/cms/preview-token", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ slug: "preview-probe" }),
    });
    assert.equal(mintAsCoord.status, 403);

    const mint = await worker.fetch("http://geohive.local/api/cms/preview-token", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ slug: "preview-probe" }),
    });
    assert.equal(mint.status, 200);
    const mintJson = await mint.json();
    assert.ok(typeof mintJson.token === "string" && mintJson.token.length > 20);

    const draftPreview = await worker.fetch("http://geohive.local/api/public/pages?slug=preview-probe", {
      headers: { "x-geohive-preview": mintJson.token },
    });
    assert.equal(draftPreview.status, 200);
    assert.match(draftPreview.headers.get("cache-control") || "", /private, no-store/);
    const draftPreviewJson = await draftPreview.json();
    assert.equal(draftPreviewJson.draft, true);
    assert.equal(draftPreviewJson.page.title, "Preview Probe Draft");

    const wrongSlugPreview = await worker.fetch("http://geohive.local/api/public/pages?slug=about", {
      headers: { "x-geohive-preview": mintJson.token },
    });
    assert.equal(wrongSlugPreview.status, 200);
    const wrongSlugJson = await wrongSlugPreview.json();
    assert.equal(wrongSlugJson.draft, undefined);

    const tampered = `${mintJson.token.slice(0, -3)}xyz`;
    const tamperedRes = await worker.fetch("http://geohive.local/api/public/pages?slug=preview-probe", {
      headers: { "x-geohive-preview": tampered },
    });
    assert.equal(tamperedRes.status, 404);

    const outreachCreate = await worker.fetch("http://geohive.local/api/cms/content", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        kind: "outreach",
        chapterCode: "in",
        title: "Campus Rock Workshop",
        summary: "Draft summary",
      }),
    });
    assert.equal(outreachCreate.status, 201);
    const outreachCreateJson = await outreachCreate.json();

    const outreachPatch = await worker.fetch("http://geohive.local/api/cms/content", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        kind: "outreach",
        id: outreachCreateJson.id,
        title: "Campus Rock & Mineral Workshop",
      }),
    });
    assert.equal(outreachPatch.status, 200);

    // 7. Correlated member personal profile + self-edit + public personal page
    const linkedMemberCreate = await worker.fetch("http://geohive.local/api/chapters/in/members", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        fullName: "India Lead",
        contact: "coord-in@i-gymyouth.org",
        roleTitle: "Chapter Coordinator",
        published: true,
      }),
    });
    assert.equal(linkedMemberCreate.status, 201);
    const linkedMemberJson = await linkedMemberCreate.json();
    assert.equal(linkedMemberJson.member.user_id, "usr_coord_in");
    assert.equal(linkedMemberJson.member.slug, "in-india-lead");

    const selfUpdate = await worker.fetch("http://geohive.local/api/members/me", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        institution: "IISc Bengaluru",
        researchInterests: "Tectonics & Paleoclimate",
        linksJson: { github: "https://github.com/igymyouth" },
        consentAccepted: true,
      }),
    });
    assert.equal(selfUpdate.status, 200);
    const selfJson = await selfUpdate.json();
    assert.equal(selfJson.profile.institution, "IISc Bengaluru");

    const pubMemberApi = await worker.fetch("http://geohive.local/api/public/members?slug=in-india-lead");
    assert.equal(pubMemberApi.status, 200);
    const pubMemberJson = await pubMemberApi.json();
    assert.equal(pubMemberJson.member.institution, "IISc Bengaluru");
    assert.equal("contact" in pubMemberJson.member, false);
    assert.equal("user_id" in pubMemberJson.member, false);

    const personalHtmlRes = await worker.fetch("http://geohive.local/members/in-india-lead");
    assert.equal(personalHtmlRes.status, 200);
    const personalHtml = await personalHtmlRes.text();
    assert.ok(personalHtml.includes("IISc Bengaluru"));
    assert.ok(personalHtml.includes("Tectonics &amp; Paleoclimate"));

    // 7b. Self-service slug rename: the public feed behind the igymweb
    // /youth-leaders roster links must carry the new slug, not the old one.
    const slugRename = await worker.fetch("http://geohive.local/api/members/me", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ slug: "in-india-lead-pub", consentAccepted: true }),
    });
    assert.equal(slugRename.status, 200);
    const slugRenameJson = await slugRename.json();
    assert.equal(slugRenameJson.profile.slug, "in-india-lead-pub");

    const pubRenamed = await worker.fetch("http://geohive.local/api/public/members?slug=in-india-lead-pub");
    assert.equal(pubRenamed.status, 200);
    const pubOld = await worker.fetch("http://geohive.local/api/public/members?slug=in-india-lead");
    assert.equal(pubOld.status, 404);

    const pubChapters = await worker.fetch("http://geohive.local/api/public/chapters");
    assert.equal(pubChapters.status, 200);
    const pubChaptersJson = await pubChapters.json();
    const indiaChapter = (pubChaptersJson.chapters ?? []).find((c) => c.code === "in");
    const indiaSlugs = (indiaChapter?.memberList ?? []).map((m) => m.slug);
    assert.ok(indiaSlugs.includes("in-india-lead-pub"));
    assert.equal(indiaSlugs.includes("in-india-lead"), false);

    // 8. Invisible Expense Tab & Surgical Finance Portfolio RBAC + Recurring Bills
    const unpermittedFinance = await worker.fetch("http://geohive.local/api/finance", {
      headers: { cookie: coordCookie },
    });
    assert.equal(unpermittedFinance.status, 403);

    const coordDashBefore = await (await worker.fetch("http://geohive.local/dashboard", { headers: { cookie: coordCookie } })).text();
    assert.equal(coordDashBefore.includes("Expenses &amp; Budgets"), false);

    const pfGlobalRes = await worker.fetch("http://geohive.local/api/finance/portfolios", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        name: "Global Infra",
        portfolioKind: "infrastructure",
        currency: "USD",
        budgetMinor: 100000,
      }),
    });
    assert.equal(pfGlobalRes.status, 201);
    const pfGlobalJson = await pfGlobalRes.json();

    const pfChildRes = await worker.fetch("http://geohive.local/api/finance/portfolios", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        name: "India Event Grants",
        portfolioKind: "chapter",
        parentPortfolioId: pfGlobalJson.portfolio.id,
        chapterCode: "in",
        currency: "USD",
        budgetMinor: 30000,
      }),
    });
    assert.equal(pfChildRes.status, 201);
    const pfChildJson = await pfChildRes.json();

    // Surgical viewer grant ONLY on India Event Grants
    const grantViewer = await worker.fetch("http://geohive.local/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        action: "upsert_grant",
        portfolioId: pfChildJson.portfolio.id,
        userId: "usr_coord_in",
        permission: "viewer",
      }),
    });
    assert.equal(grantViewer.status, 200);

    const coordFin = await worker.fetch("http://geohive.local/api/finance", {
      headers: { cookie: coordCookie },
    });
    assert.equal(coordFin.status, 200);
    const coordFinJson = await coordFin.json();
    assert.equal(coordFinJson.portfolios.length, 1);
    assert.equal(coordFinJson.portfolios[0].id, pfChildJson.portfolio.id);

    const viewerSubmitDeny = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        portfolioId: pfChildJson.portfolio.id,
        entryKind: "recurring_bill",
        title: "Blocked Bill",
        amountMinor: 1500,
      }),
    });
    assert.equal(viewerSubmitDeny.status, 403);

    // Upgrade surgical grant to approver -> submit & pay recurring bill -> verify next cycle spawns
    await worker.fetch("http://geohive.local/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        action: "upsert_grant",
        portfolioId: pfChildJson.portfolio.id,
        userId: "usr_coord_in",
        permission: "approver",
      }),
    });

    const billCreate = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        portfolioId: pfChildJson.portfolio.id,
        entryKind: "recurring_bill",
        title: "Domain Renewal Reserve",
        amountMinor: 1200,
        cadence: "monthly",
        nextDueAt: "2026-12-15T00:00:00.000Z",
      }),
    });
    assert.equal(billCreate.status, 201);
    const billJson = await billCreate.json();
    // Responsible assignee + executor default to the submitter when not picked.
    assert.equal(billJson.entry.assigned_to_user_id, "usr_coord_in");
    assert.equal(billJson.entry.executor_user_id, "usr_coord_in");
    assert.equal(billJson.entry.beneficiary_user_id, null);
    assert.equal(billJson.entry.beneficiary_name, "");

    // Segregation of duties + state machine: pending cannot jump straight to
    // paid, and the submitter (coord) cannot approve their own entry.
    const billSkipApprove = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ id: billJson.entry.id, status: "paid" }),
    });
    assert.equal(billSkipApprove.status, 400);

    const billSelfApprove = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ id: billJson.entry.id, status: "approved" }),
    });
    assert.equal(billSelfApprove.status, 403);

    const billApprove = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ id: billJson.entry.id, status: "approved" }),
    });
    assert.equal(billApprove.status, 200);

    const billPay = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ id: billJson.entry.id, status: "paid", advanceCycle: true }),
    });
    assert.equal(billPay.status, 200);
    const billPayJson = await billPay.json();
    assert.ok(billPayJson.spawnedNextId);

    // Entry people (0018): responsible assignee, executor, beneficiary user + free-text name.
    const badAssignee = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        portfolioId: pfChildJson.portfolio.id,
        entryKind: "expense",
        title: "Ghost Assignee Entry",
        amountMinor: 100,
        assignedToUserId: "usr_missing",
      }),
    });
    assert.equal(badAssignee.status, 400);

    const peopleCreate = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        portfolioId: pfChildJson.portfolio.id,
        entryKind: "reimbursement",
        title: "Fieldwork Reimbursement",
        amountMinor: 2500,
        assignedToUserId: "usr_admin",
        executorUserId: "usr_coord_in",
        beneficiaryUserId: "usr_member1",
        beneficiaryName: "India chapter students",
      }),
    });
    assert.equal(peopleCreate.status, 201);
    const peopleJson = await peopleCreate.json();
    assert.equal(peopleJson.entry.assigned_to_user_id, "usr_admin");
    assert.equal(peopleJson.entry.executor_user_id, "usr_coord_in");
    assert.equal(peopleJson.entry.beneficiary_user_id, "usr_member1");
    assert.equal(peopleJson.entry.beneficiary_name, "India chapter students");

    // Approver/manager can reassign people on an existing entry (null clears).
    const reassign = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        id: peopleJson.entry.id,
        assignedToUserId: "usr_coord_in",
        executorUserId: "usr_member1",
        beneficiaryUserId: null,
        beneficiaryName: "Village school",
      }),
    });
    assert.equal(reassign.status, 200);
    const reassignJson = await reassign.json();
    assert.equal(reassignJson.entry.assigned_to_user_id, "usr_coord_in");
    assert.equal(reassignJson.entry.executor_user_id, "usr_member1");
    assert.equal(reassignJson.entry.beneficiary_user_id, null);
    assert.equal(reassignJson.entry.beneficiary_name, "Village school");

    // Workspace people list covers grant holders + users referenced by entries,
    // and the spawned recurring cycle inherits the original entry's people.
    const coordFinAfter = await worker.fetch("http://geohive.local/api/finance", {
      headers: { cookie: coordCookie },
    });
    assert.equal(coordFinAfter.status, 200);
    const coordFinAfterJson = await coordFinAfter.json();
    for (const expectedPersonId of ["usr_admin", "usr_coord_in", "usr_member1"]) {
      assert.ok(coordFinAfterJson.people.some((p) => p.id === expectedPersonId), `people missing ${expectedPersonId}`);
    }
    const spawnedEntry = coordFinAfterJson.entries.find((e) => e.id === billPayJson.spawnedNextId);
    assert.ok(spawnedEntry);
    assert.equal(spawnedEntry.assigned_to_user_id, "usr_coord_in");
    assert.equal(spawnedEntry.executor_user_id, "usr_coord_in");

    // Entry allocations (0019): split one entry across project portfolios.
    // (memberCookie for usr_member1 is already declared earlier in this test.)

    const splitCreate = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        portfolioId: pfChildJson.portfolio.id,
        entryKind: "expense",
        title: "Shared Fieldwork Split",
        amountMinor: 10000,
        assignedToUserId: "usr_coord_in",
        executorUserId: "usr_admin",
        beneficiaryUserId: "usr_member1",
        allocations: [
          { portfolioId: pfGlobalJson.portfolio.id, amountMinor: 4000 },
          { portfolioId: pfChildJson.portfolio.id, amountMinor: 6000 },
        ],
      }),
    });
    assert.equal(splitCreate.status, 201);
    const splitJson = await splitCreate.json();

    const splitBadSum = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        portfolioId: pfChildJson.portfolio.id,
        entryKind: "expense",
        title: "Bad Sum Split",
        amountMinor: 10000,
        allocations: [{ portfolioId: pfChildJson.portfolio.id, amountMinor: 9999 }],
      }),
    });
    assert.equal(splitBadSum.status, 400);

    const splitDuplicate = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        portfolioId: pfChildJson.portfolio.id,
        entryKind: "expense",
        title: "Duplicate Split",
        amountMinor: 10000,
        allocations: [
          { portfolioId: pfChildJson.portfolio.id, amountMinor: 5000 },
          { portfolioId: pfChildJson.portfolio.id, amountMinor: 5000 },
        ],
      }),
    });
    assert.equal(splitDuplicate.status, 400);

    // Coord has no rights on the Global portfolio yet, so charging it is forbidden.
    const splitForbidden = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        portfolioId: pfChildJson.portfolio.id,
        entryKind: "expense",
        title: "Forbidden Split",
        amountMinor: 10000,
        allocations: [{ portfolioId: pfGlobalJson.portfolio.id, amountMinor: 10000 }],
      }),
    });
    assert.equal(splitForbidden.status, 403);

    const grantGlobalApprover = await worker.fetch("http://geohive.local/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        action: "upsert_grant",
        portfolioId: pfGlobalJson.portfolio.id,
        userId: "usr_coord_in",
        permission: "approver",
      }),
    });
    assert.equal(grantGlobalApprover.status, 200);

    // Approver can replace the split wholesale; null clears it back to the primary portfolio.
    const splitPatch = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        id: splitJson.entry.id,
        allocations: [{ portfolioId: pfGlobalJson.portfolio.id, amountMinor: 10000 }],
      }),
    });
    assert.equal(splitPatch.status, 200);

    const adminFinSplit = await (await worker.fetch("http://geohive.local/api/finance", { headers: { cookie: adminCookie } })).json();
    const patchedAllocs = adminFinSplit.allocations.filter((a) => a.entry_id === splitJson.entry.id);
    assert.equal(patchedAllocs.length, 1);
    assert.equal(patchedAllocs[0].portfolio_id, pfGlobalJson.portfolio.id);
    assert.equal(patchedAllocs[0].amount_minor, 10000);

    const splitClear = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ id: splitJson.entry.id, allocations: null }),
    });
    assert.equal(splitClear.status, 200);
    const adminFinCleared = await (await worker.fetch("http://geohive.local/api/finance", { headers: { cookie: adminCookie } })).json();
    assert.equal(adminFinCleared.allocations.filter((a) => a.entry_id === splitJson.entry.id).length, 0);

    // A recurring split entry spawns its next cycle with the same split, and
    // portfolio rollups attribute the paid slice to the Global portfolio.
    const recSplitCreate = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        portfolioId: pfChildJson.portfolio.id,
        entryKind: "recurring_bill",
        title: "Shared Domain Split",
        amountMinor: 3000,
        cadence: "monthly",
        nextDueAt: "2026-12-20T00:00:00.000Z",
        allocations: [
          { portfolioId: pfChildJson.portfolio.id, amountMinor: 1500 },
          { portfolioId: pfGlobalJson.portfolio.id, amountMinor: 1500 },
        ],
      }),
    });
    assert.equal(recSplitCreate.status, 201);
    const recSplitJson = await recSplitCreate.json();

    const recSplitApprove = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ id: recSplitJson.entry.id, status: "approved" }),
    });
    assert.equal(recSplitApprove.status, 200);

    const recSplitPay = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ id: recSplitJson.entry.id, status: "paid", advanceCycle: true }),
    });
    assert.equal(recSplitPay.status, 200);
    const recSplitPayJson = await recSplitPay.json();
    assert.ok(recSplitPayJson.spawnedNextId);

    const adminFinAfterSplit = await (await worker.fetch("http://geohive.local/api/finance", { headers: { cookie: adminCookie } })).json();
    const spawnedAllocs = adminFinAfterSplit.allocations.filter((a) => a.entry_id === recSplitPayJson.spawnedNextId);
    assert.equal(spawnedAllocs.length, 2);
    assert.ok(spawnedAllocs.every((a) => a.amount_minor === 1500));
    assert.equal(adminFinAfterSplit.rollups[pfGlobalJson.portfolio.id].directPaidMinor, 1500);
    assert.equal(adminFinAfterSplit.rollups[pfGlobalJson.portfolio.id].directCommittedMinor, 1500);

    // Global finance viewers (0020): Core-Admin-granted read-only visibility everywhere.
    const memberFinBefore = await worker.fetch("http://geohive.local/api/finance", {
      headers: { cookie: memberCookie },
    });
    assert.equal(memberFinBefore.status, 403);

    const globalDeny = await worker.fetch("http://geohive.local/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ action: "upsert_global_grant", userId: "usr_member1" }),
    });
    assert.equal(globalDeny.status, 403);

    const globalGrant = await worker.fetch("http://geohive.local/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ action: "upsert_global_grant", userId: "usr_member1", expiresAt: null }),
    });
    assert.equal(globalGrant.status, 200);

    const memberFin = await worker.fetch("http://geohive.local/api/finance", {
      headers: { cookie: memberCookie },
    });
    assert.equal(memberFin.status, 200);
    const memberFinJson = await memberFin.json();
    assert.equal(memberFinJson.portfolios.length, 2);
    assert.ok(memberFinJson.portfolios.every((p) => p.myPermission === "viewer"));
    assert.ok(memberFinJson.allocations.some((a) => a.portfolio_id === pfGlobalJson.portfolio.id));
    for (const expectedPersonId of ["usr_admin", "usr_coord_in", "usr_member1"]) {
      assert.ok(memberFinJson.people.some((p) => p.id === expectedPersonId), `memberFin people missing ${expectedPersonId}`);
    }

    const memberDash = await (await worker.fetch("http://geohive.local/dashboard", { headers: { cookie: memberCookie } })).text();
    assert.ok(memberDash.includes("Expenses &amp; budgets"));

    // Read-only: submitting and approving both stay forbidden for a global viewer.
    const memberSubmit = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: memberCookie },
      body: JSON.stringify({
        portfolioId: pfChildJson.portfolio.id,
        entryKind: "expense",
        title: "Viewer Submit Attempt",
        amountMinor: 100,
      }),
    });
    assert.equal(memberSubmit.status, 403);

    const memberApprove = await worker.fetch("http://geohive.local/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: memberCookie },
      body: JSON.stringify({ id: recSplitPayJson.spawnedNextId, status: "approved" }),
    });
    assert.equal(memberApprove.status, 403);

    // Expired global grants fail closed; then revoke outright.
    const globalExpire = await worker.fetch("http://geohive.local/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        action: "upsert_global_grant",
        userId: "usr_member1",
        expiresAt: "2020-01-01T00:00:00.000Z",
      }),
    });
    assert.equal(globalExpire.status, 200);
    const memberFinExpired = await worker.fetch("http://geohive.local/api/finance", {
      headers: { cookie: memberCookie },
    });
    assert.equal(memberFinExpired.status, 403);

    const globalRemove = await worker.fetch("http://geohive.local/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ action: "remove_global_grant", userId: "usr_member1" }),
    });
    assert.equal(globalRemove.status, 200);

    // 9. Global surgical per-user feature override kills media access on API
    const disableMedia = await worker.fetch("http://geohive.local/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        id: "usr_coord_in",
        featureOverrides: { media: false },
      }),
    });
    assert.equal(disableMedia.status, 200);

    const mediaDenied = await worker.fetch("http://geohive.local/api/media", {
      headers: { cookie: coordCookie },
    });
    assert.equal(mediaDenied.status, 403);

    // Media Admin role (0021): seeded template, assignable by Core Admins, grants
    // global (unscoped) media listing without Core Admin. Restored afterwards.
    const mediaRoleRes = await worker.fetch("http://geohive.local/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ id: "usr_member1", role: "media_admin" }),
    });
    assert.equal(mediaRoleRes.status, 200);
    const mediaRoleJson = await mediaRoleRes.json();
    assert.equal(mediaRoleJson.user.role, "media_admin");

    const mediaAdminList = await worker.fetch("http://geohive.local/api/media", {
      headers: { cookie: memberCookie },
    });
    assert.equal(mediaAdminList.status, 200);
    const mediaAdminListJson = await mediaAdminList.json();
    assert.ok(Array.isArray(mediaAdminListJson.assets));

    const mediaAdminDash = await (await worker.fetch("http://geohive.local/dashboard", { headers: { cookie: memberCookie } })).text();
    assert.ok(mediaAdminDash.includes("Photos &amp; files"));

    // Capability passed (503 = B2 unconfigured in harness, not a 403 capability/role denial).
    const mediaAdminUploadUrl = await worker.fetch("http://geohive.local/api/media/upload-url", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: memberCookie },
      body: JSON.stringify({ filename: "test.png", contentType: "image/png", visibility: "public", bytes: 10 }),
    });
    assert.equal(mediaAdminUploadUrl.status, 503);

    const mediaRoleRestore = await worker.fetch("http://geohive.local/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ id: "usr_member1", role: "member" }),
    });
    assert.equal(mediaRoleRestore.status, 200);

    const mediaAfterRestore = await worker.fetch("http://geohive.local/api/media", {
      headers: { cookie: memberCookie },
    });
    assert.equal(mediaAfterRestore.status, 403);
  });

  it("serves /privacy and /terms compliance pages, legal footer links, and enforces explicit registration consent", async () => {
    const privacyRes = await worker.fetch("http://geohive.local/privacy");
    assert.equal(privacyRes.status, 200);
    assert.ok((privacyRes.headers.get("content-type") || "").includes("text/html"));
    assert.ok((privacyRes.headers.get("content-security-policy") || "").includes("default-src 'self'"));
    const privacyHtml = await privacyRes.text();
    for (const expected of [
      "HttpOnly",
      "Cloudflare Turnstile",
      "Backblaze B2",
      "EU Central",
      "geohive@i-gymyouth.org",
      "igymyouth@gmail.com",
      "under 16",
      "href=\"/terms\"",
    ]) {
      assert.ok(privacyHtml.includes(expected), `/privacy missing ${expected}`);
    }

    const termsRes = await worker.fetch("http://geohive.local/terms");
    assert.equal(termsRes.status, 200);
    const termsHtml = await termsRes.text();
    assert.ok(termsHtml.includes("Terms of Use"));
    assert.ok(termsHtml.includes("href=\"/privacy\""));

    // Demo mode is off on normal deployments: no demo pages, no demo sign-in.
    assert.equal((await worker.fetch("http://geohive.local/demo")).status, 404);
    assert.equal((await worker.fetch("http://geohive.local/api/demo/signin?as=admin", { redirect: "manual" })).status, 404);
    assert.equal((await worker.fetch("http://geohive.local/api/demo/reset", { method: "POST" })).status, 404);
    assert.equal((await worker.fetch("http://geohive.local/api/demo/media/sample/at")).status, 404);

    const helpRes = await worker.fetch("http://geohive.local/help");
    assert.equal(helpRes.status, 200);
    const helpHtml = await helpRes.text();
    for (const section of ["id=\"sign-in\"", "id=\"leaders\"", "id=\"coordinators\"", "id=\"admins\"", "Request access", "Link account"]) {
      assert.ok(helpHtml.includes(section), `/help missing ${section}`);
    }

    const loginRes = await worker.fetch("http://geohive.local/login");
    assert.equal(loginRes.status, 200);
    const loginHtml = await loginRes.text();
    assert.ok(loginHtml.includes("href=\"/help#sign-in\""));
    assert.ok(loginHtml.includes("href=\"/privacy\""));
    assert.ok(loginHtml.includes("href=\"/terms\""));

    const missingConsentRes = await worker.fetch("http://geohive.local/api/events/one-seat-lab/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fullName: "Consent Decline",
        email: "decline@example.org",
        consentAccepted: false,
      }),
    });
    assert.equal(missingConsentRes.status, 400);
  });

  it("serves global member sheet, chapter metadata updates, and proper home inline link spacing", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");

    const homeRes = await worker.fetch("http://geohive.local/");
    assert.equal(homeRes.status, 200);
    assert.ok(
      (homeRes.headers.get("content-security-policy") || "").includes("https://cdn.jsdelivr.net"),
      "Expected CSP img-src to allow jsdelivr flag SVGs",
    );
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes('outreach for <a href="https://i-gymyouth.org"'), "Expected space before i-gymyouth.org link");
    assert.doesNotMatch(homeHtml, /\w<a\b/);

    const createCa = await worker.fetch("http://geohive.local/api/chapters", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        code: "ca",
        name: "Canada",
        flag: "🇨🇦",
        lat: 56.1304,
        lng: -106.3468,
      }),
    });
    assert.equal(createCa.status, 201);

    const sheetRes = await worker.fetch("http://geohive.local/api/chapters?include=members", {
      headers: { cookie: adminCookie },
    });
    assert.equal(sheetRes.status, 200);
    const sheetJson = await sheetRes.json();
    assert.ok(Array.isArray(sheetJson.members));
    assert.ok(sheetJson.members.length >= 1);

    const allMembersRes = await worker.fetch("http://geohive.local/api/chapters/all/members", {
      headers: { cookie: adminCookie },
    });
    assert.equal(allMembersRes.status, 200);
    const allMembersJson = await allMembersRes.json();
    assert.ok(allMembersJson.members.length >= 1);

    const pubChaptersRes = await worker.fetch("http://geohive.local/api/public/chapters");
    assert.equal(pubChaptersRes.status, 200);
    const pubJson = await pubChaptersRes.json();
    const ca = pubJson.chapters.find((c) => c.code === "ca");
    assert.ok(ca);
    assert.equal(ca.lat, 56.1304);

    // Hostile custom_html is sanitized at write time and never reaches the
    // public feed raw (igymweb renders it with set:html).
    const hostilePatch = await worker.fetch("http://geohive.local/api/chapters", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        code: "ca",
        customHtml:
          '<div class="ok"><h2>Showcase kept</h2><script>alert(1)</script><img src="https://example.org/x.png" onerror="alert(2)"><a href="javascript:alert(3)">bad</a><iframe src="https://evil.example/phish"></iframe></div>',
      }),
    });
    assert.equal(hostilePatch.status, 200);
    const hostileJson = await hostilePatch.json();
    assert.match(hostileJson.chapter.custom_html, /Showcase kept/);
    assert.doesNotMatch(hostileJson.chapter.custom_html, /alert\(|<script|onerror|javascript:|evil\.example/i);

    const pubAfterRes = await worker.fetch("http://geohive.local/api/public/chapters");
    const pubAfterJson = await pubAfterRes.json();
    const caAfter = pubAfterJson.chapters.find((c) => c.code === "ca");
    assert.ok(caAfter);
    assert.match(caAfter.custom_html, /Showcase kept/);
    assert.doesNotMatch(caAfter.custom_html, /alert\(|<script|onerror|javascript:|evil\.example/i);

    // Member publish parity: the dashboard bulk-import path sends
    // published:true (checkbox defaults on) and must be publicly visible,
    // while an omitted flag stays a draft (server default stays fail-closed).
    const pubMemberRes = await worker.fetch("http://geohive.local/api/chapters/ca/members", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ fullName: "Bulk Published Person", roleTitle: "Youth Leader", published: true }),
    });
    assert.equal(pubMemberRes.status, 201);
    const draftMemberRes = await worker.fetch("http://geohive.local/api/chapters/ca/members", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ fullName: "Bulk Draft Person", roleTitle: "Youth Leader" }),
    });
    assert.equal(draftMemberRes.status, 201);
    const pubFeedRes = await worker.fetch("http://geohive.local/api/public/chapters");
    const pubFeedJson = await pubFeedRes.json();
    const caFeed = pubFeedJson.chapters.find((c) => c.code === "ca");
    assert.ok(caFeed.memberList.some((m) => m.name === "Bulk Published Person"));
    assert.ok(!caFeed.memberList.some((m) => m.name === "Bulk Draft Person"));
  });

  it("manages chapter geo maps with RBAC, validation, and public summaries", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const coordCookie = createSignedSessionCookie("usr_coord_in", "coord-in@i-gymyouth.org");
    const geojson = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [79.0882, 21.1458] },
          properties: { name: "Nagpur Site", category: "Fossil site", region: "Maharashtra", description: "Test locality" },
        },
      ],
    };

    // Unauthenticated writes are rejected; the India coordinator cannot edit Canada.
    const unauth = await worker.fetch("http://geohive.local/api/chapters/in/geo-map", {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Nope", geojsonText: JSON.stringify(geojson) }),
    });
    assert.equal(unauth.status, 401);
    const otherChapter = await worker.fetch("http://geohive.local/api/chapters/ca/geo-map", {
      method: "PUT", headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ title: "Canada", geojsonText: JSON.stringify(geojson), published: true }),
    });
    assert.equal(otherChapter.status, 403);

    // Published maps require valid geometry; invalid GeoJSON fails closed.
    const publishedEmpty = await worker.fetch("http://geohive.local/api/chapters/in/geo-map", {
      method: "PUT", headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ title: "India Sites", geojsonText: "", published: true }),
    });
    assert.equal(publishedEmpty.status, 400);
    const invalid = await worker.fetch("http://geohive.local/api/chapters/in/geo-map", {
      method: "PUT", headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ title: "India Sites", geojsonText: '{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Point","coordinates":[999,0]},"properties":{}}]}', published: true }),
    });
    assert.equal(invalid.status, 400);

    // Coordinator publishes their own chapter map.
    const saved = await worker.fetch("http://geohive.local/api/chapters/in/geo-map", {
      method: "PUT", headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ title: "India Geo Sites", summary: "Test map", geojsonText: JSON.stringify(geojson), published: true }),
    });
    assert.equal(saved.status, 200);
    const savedJson = await saved.json();
    assert.equal(savedJson.geoMap.title, "India Geo Sites");
    assert.equal(savedJson.geoMap.published, true);

    // Directory feed carries the lightweight summary; geometry via dedicated endpoints.
    const feedRes = await worker.fetch("http://geohive.local/api/public/chapters");
    const feed = await feedRes.json();
    const inFeed = feed.chapters.find((c) => c.code === "in");
    assert.equal(inFeed.geo_map.title, "India Geo Sites");
    assert.equal(inFeed.geo_map.feature_count, 1);
    assert.equal(inFeed.geo_map.sites[0].name, "Nagpur Site");
    const caFeed = feed.chapters.find((c) => c.code === "ca");
    assert.equal(caFeed.geo_map, null);

    const perChapter = await worker.fetch("http://geohive.local/api/public/chapters/in/geo-map");
    assert.equal(perChapter.status, 200);
    const perChapterJson = await perChapter.json();
    assert.equal(perChapterJson.geojson.type, "FeatureCollection");
    assert.equal(perChapterJson.geojson.features[0].properties.name, "Nagpur Site");
    const missing = await worker.fetch("http://geohive.local/api/public/chapters/ca/geo-map");
    assert.equal(missing.status, 404);

    const global = await worker.fetch("http://geohive.local/api/public/geo-map");
    assert.equal(global.status, 200);
    const globalJson = await global.json();
    assert.equal(globalJson.chapters.length, 1);
    assert.equal(globalJson.chapters[0].code, "in");
    assert.equal(globalJson.geojson.features[0].properties.chapterCode, "in");
    assert.equal(globalJson.geojson.features[0].properties.chapterName, "India");

    // Drafts stay out of the public surface; delete removes the map entirely.
    const draft = await worker.fetch("http://geohive.local/api/chapters/in/geo-map", {
      method: "PUT", headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ title: "India Geo Sites", geojsonText: JSON.stringify(geojson), published: false }),
    });
    assert.equal(draft.status, 200);
    const draftPublic = await worker.fetch("http://geohive.local/api/public/chapters/in/geo-map");
    assert.equal(draftPublic.status, 404);
    const removed = await worker.fetch("http://geohive.local/api/chapters/in/geo-map", {
      method: "DELETE", headers: { cookie: adminCookie },
    });
    assert.equal(removed.status, 200);
    const afterDelete = await worker.fetch("http://geohive.local/api/public/geo-map");
    const afterJson = await afterDelete.json();
    assert.equal(afterJson.chapters.length, 0);
  });

  it("supports custom RBAC roles, modifying built-in roles, and scoped role-table edit access", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const coordCookie = createSignedSessionCookie("usr_coord_in", "coord-in@i-gymyouth.org");

    // 1. Default coordinator lacks 'roles' permission
    const coordRolesDenied = await worker.fetch("http://geohive.local/api/roles", {
      headers: { cookie: coordCookie },
    });
    assert.equal(coordRolesDenied.status, 403);

    // 2. Create custom role 'role_steward' with 'roles: true' and 'cms: false'
    const createRoleRes = await worker.fetch("http://geohive.local/api/roles", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        slug: "role_steward",
        name: "Role Steward",
        description: "Delegates RBAC and user onboarding",
        baseRole: "chapter_coordinator",
        capabilities: {
          events: true,
          cms: false,
          tlm: true,
          media: false,
          configs: false,
          deploys: false,
          applications: false,
          expenses: false,
          roles: true,
          profile: true,
        },
      }),
    });
    assert.equal(createRoleRes.status, 201);

    // Clear media:false override from earlier test & assign role_steward to usr_coord_in
    const assignSteward = await worker.fetch("http://geohive.local/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        id: "usr_coord_in",
        role: "role_steward",
        chapterCode: "in",
        featureOverrides: {},
      }),
    });
    assert.equal(assignSteward.status, 200);

    // 3. Role Steward can read and edit roles table (including built-in roles!) and users roster
    const stewardRolesOk = await worker.fetch("http://geohive.local/api/roles", {
      headers: { cookie: coordCookie },
    });
    assert.equal(stewardRolesOk.status, 200);
    const stewardRolesJson = await stewardRolesOk.json();
    assert.ok(stewardRolesJson.roles.some((r) => r.slug === "role_steward"));

    const editMemberRole = await worker.fetch("http://geohive.local/api/roles", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        slug: "member",
        name: "I-GYM Member",
        description: "Updated by Role Steward",
        baseRole: "member",
        capabilities: { profile: true, tlm: true },
      }),
    });
    assert.equal(editMemberRole.status, 200);

    const stewardUsersOk = await worker.fetch("http://geohive.local/api/users", {
      headers: { cookie: coordCookie },
    });
    assert.equal(stewardUsersOk.status, 200);

    // Role Steward cannot touch configs when configs: false
    const stewardConfigsDenied = await worker.fetch("http://geohive.local/api/configs", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ key: "igymweb.feature_flags", valueJson: "{}" }),
    });
    assert.equal(stewardConfigsDenied.status, 403);

    // 3b. Role Steward cannot escalate above their own base role/capabilities
    const stewardMintAdminRole = await worker.fetch("http://geohive.local/api/roles", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        slug: "steward_admin",
        name: "Steward Admin",
        baseRole: "core_admin",
        capabilities: { roles: true },
      }),
    });
    assert.equal(stewardMintAdminRole.status, 403);

    const stewardMintPowerRole = await worker.fetch("http://geohive.local/api/roles", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        slug: "steward_power",
        name: "Steward Power",
        baseRole: "member",
        capabilities: { configs: true, roles: true },
      }),
    });
    assert.equal(stewardMintPowerRole.status, 403);

    const stewardEditAdminTemplate = await worker.fetch("http://geohive.local/api/roles", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        slug: "core_admin",
        name: "Core Admins",
        baseRole: "core_admin",
        capabilities: { roles: true },
      }),
    });
    assert.equal(stewardEditAdminTemplate.status, 403);

    const stewardSelfAssignAdmin = await worker.fetch("http://geohive.local/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ id: "usr_coord_in", role: "core_admin", chapterCode: "in" }),
    });
    assert.equal(stewardSelfAssignAdmin.status, 403);

    const stewardSuspendAdmin = await worker.fetch("http://geohive.local/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ id: "usr_admin", status: "suspended" }),
    });
    assert.equal(stewardSuspendAdmin.status, 403);

    // Even an admin-authored configs-bearing member role is beyond the steward.
    const powerMember = await worker.fetch("http://geohive.local/api/roles", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        slug: "power_member",
        name: "Power Member",
        baseRole: "member",
        capabilities: { configs: true, profile: true },
      }),
    });
    assert.equal(powerMember.status, 201);

    const stewardTakePower = await worker.fetch("http://geohive.local/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ id: "usr_coord_in", role: "power_member", chapterCode: "in" }),
    });
    assert.equal(stewardTakePower.status, 403);

    const cleanupPower = await worker.fetch("http://geohive.local/api/roles?slug=power_member", {
      method: "DELETE",
      headers: { cookie: adminCookie },
    });
    assert.equal(cleanupPower.status, 200);

    // 4. Refuse deleting a role still in use (409), allow deleting unused custom role (200)
    const delInUse = await worker.fetch("http://geohive.local/api/roles?slug=role_steward", {
      method: "DELETE",
      headers: { cookie: adminCookie },
    });
    assert.equal(delInUse.status, 409);

    const tempRole = await worker.fetch("http://geohive.local/api/roles", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ slug: "temp_reviewer", name: "Temp Reviewer", baseRole: "member", capabilities: { profile: true } }),
    });
    assert.equal(tempRole.status, 201);
    const delTemp = await worker.fetch("http://geohive.local/api/roles?slug=temp_reviewer", {
      method: "DELETE",
      headers: { cookie: adminCookie },
    });
    assert.equal(delTemp.status, 200);
  });

  it("serves public igymweb config feed and rich outreach / past event CMS payloads", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");

    // 1. Public config feed exposes igymweb-scoped entries only
    const cfgRes = await worker.fetch("http://geohive.local/api/public/config");
    assert.equal(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.equal(cfgJson.redirects["/uk"], "/gb");
    assert.equal(cfgJson.configs["geohive.email_routing"], undefined);

    const redirRes = await worker.fetch("http://geohive.local/api/public/config?key=igymweb.redirects");
    assert.equal(redirRes.status, 200);
    const redirJson = await redirRes.json();
    assert.equal(redirJson.config.value["/uk"], "/gb");

    const hiddenCfg = await worker.fetch("http://geohive.local/api/public/config?key=geohive.email_routing");
    assert.equal(hiddenCfg.status, 404);

    // 2. Reject invalid image URL in outreach CMS payload (400)
    const badOutreach = await worker.fetch("http://geohive.local/api/cms/content", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        kind: "outreach",
        title: "Invalid Gallery Test",
        images: [{ url: "javascript:alert(1)", layout: "lead" }],
      }),
    });
    assert.equal(badOutreach.status, 400);

    // 3. Create rich outreach story & rich past event and verify /api/public/chapters
    const okOutreach = await worker.fetch("http://geohive.local/api/cms/content", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        kind: "outreach",
        chapterCode: "in",
        slug: "jalgaon-rural-outreach",
        title: "Bringing Earth Science to Rural Communities",
        kicker: "India · Jalgaon district",
        bylineText: "Led by",
        bylineName: "Apurva Patil",
        lede: "Community Earth Science learning across three villages.",
        bodyMd: "Paragraph one.\n\nParagraph two.",
        steps: [{ title: "Observe", text: "Local geology" }],
        facts: [{ label: "Villages", value: "Awar, Dhamangaon, Turkheda" }],
        acknowledgements: ["Thank you to Maay Mati Foundation."],
        closing: "Grassroots Earth Science in action.",
        images: [
          {
            url: "/api/media/public/outreach/in/reading.webp",
            layout: "lead",
            alt: "Reading session",
            caption: "Community library",
          },
        ],
      }),
    });
    assert.equal(okOutreach.status, 201);

    const okPast = await worker.fetch("http://geohive.local/api/cms/content", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        kind: "past_event",
        slug: "igym-2026",
        title: "I-GYM International Workshop 2026",
        subtitle: "Advancing Scientific Understanding Through Progressive Learning",
        yearLabel: "July 2026",
        datesLabel: "24–28 July 2026",
        venue: "Prayoga Institute",
        location: "Bangalore, India",
        facts: [{ label: "Format", value: "Two learning tracks" }],
        aims: ["Empower Youth Leaders"],
        vision: "Inspire young minds.",
        sections: [{ kind: "track", title: "Foundational Geoscience Training" }],
      }),
    });
    assert.equal(okPast.status, 201);

    const pubChaptersRes = await worker.fetch("http://geohive.local/api/public/chapters");
    assert.equal(pubChaptersRes.status, 200);
    const pubChapters = await pubChaptersRes.json();
    const out = pubChapters.outreach.find((o) => o.slug === "jalgaon-rural-outreach");
    assert.ok(out);
    assert.equal(out.chapter_code, "in");
    assert.equal(out.byline_name, "Apurva Patil");
    assert.equal(out.images.length, 1);
    assert.equal(out.images[0].layout, "lead");

    const past = pubChapters.pastEvents.find((p) => p.slug === "igym-2026");
    assert.ok(past);
    assert.equal(past.dates_label, "24–28 July 2026");
    assert.equal(past.aims[0], "Empower Youth Leaders");
    assert.equal(past.sections[0].title, "Foundational Geoscience Training");
  });

  it("manages GeoLinks, shortlink resolution, click stats, and QR SVG generation with chapter RBAC", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const coordCookie = createSignedSessionCookie("usr_coord_in", "coord-in@i-gymyouth.org");

    const badSlug = await worker.fetch("http://geohive.local/api/links", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        kind: "bio",
        title: "Reserved Slug Test",
        url: "https://i-gymyouth.org/in",
        shortSlug: "api",
      }),
    });
    assert.equal(badSlug.status, 400);

    const badUrl = await worker.fetch("http://geohive.local/api/links", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        kind: "bio",
        title: "XSS URL Test",
        url: "javascript:alert(1)",
        shortSlug: "in-bad",
      }),
    });
    assert.equal(badUrl.status, 400);

    const coordCreate = await worker.fetch("http://geohive.local/api/links", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({
        kind: "bio",
        profileHandle: "in",
        title: "India Chapter Portal",
        url: "https://i-gymyouth.org/in",
        shortSlug: "in-home",
        tags: ["india", "chapter"],
      }),
    });
    assert.equal(coordCreate.status, 201);
    const coordCreated = await coordCreate.json();

    const adminBlog = await worker.fetch("http://geohive.local/api/links", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        kind: "blog",
        profileHandle: "global",
        title: "Canadian Geological Atlas Launch",
        slug: "canada-atlas-launch",
        shortSlug: "ca-atlas",
        url: "https://i-gymyouth.org/ca",
        summary: "73 sites across Canada.",
        bodyMd: "Explore [Geological Sites of Canada](https://i-gymyouth.org/ca).",
        tags: ["canada", "atlas"],
        isPinned: true,
      }),
    });
    assert.equal(adminBlog.status, 201);
    const adminBlogJson = await adminBlog.json();

    const coordForbiddenDel = await worker.fetch(
      `http://geohive.local/api/links?id=${encodeURIComponent(adminBlogJson.link.id)}`,
      { method: "DELETE", headers: { cookie: coordCookie } },
    );
    assert.equal(coordForbiddenDel.status, 403);

    const pubLinks = await worker.fetch("http://geohive.local/api/public/links");
    assert.equal(pubLinks.status, 200);
    const pubJson = await pubLinks.json();
    assert.ok(pubJson.bioLinks.some((l) => l.shortSlug === "in-home"));
    assert.ok(pubJson.blogPosts.some((l) => l.slug === "canada-atlas-launch"));

    const resolveRes = await worker.fetch("http://geohive.local/api/public/links/resolve?slug=ca-atlas");
    assert.equal(resolveRes.status, 200);
    const resolved = await resolveRes.json();
    assert.equal(resolved.targetUrl, "https://i-gymyouth.org/ca");

    const hitRes = await worker.fetch("http://geohive.local/api/public/links/hit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: "ca-atlas" }),
    });
    assert.equal(hitRes.status, 200);

    // Per-IP token bucket: hammering the hit endpoint trips a 429.
    let lastHitStatus = 0;
    let sawRateLimit = false;
    for (let i = 0; i < 45; i++) {
      const hammer = await worker.fetch("http://geohive.local/api/public/links/hit", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.77" },
        body: JSON.stringify({ slug: "ca-atlas" }),
      });
      lastHitStatus = hammer.status;
      if (hammer.status === 429) sawRateLimit = true;
    }
    assert.ok(sawRateLimit, "hit endpoint should rate-limit per IP (429)");
    assert.equal(lastHitStatus, 429);

    const qrRes = await worker.fetch(
      `http://geohive.local/api/links/${encodeURIComponent(coordCreated.link.id)}/qr.svg?theme=survey`,
      { headers: { cookie: coordCookie } },
    );
    assert.equal(qrRes.status, 200);
    assert.match(qrRes.headers.get("content-type") || "", /image\/svg\+xml/);
    assert.match(await qrRes.text(), /links\.i-gymyouth\.org\/s\/in-home/);
  });

  it("allows toggling event registration_required on new and existing events", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");

    // 1. Create a new event with registrationRequired: false
    const createRes = await worker.fetch("http://geohive.local/api/events", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        title: "Open Community Earth Talk",
        slug: "open-community-talk",
        startsAt: "2027-02-01T14:00:00.000Z",
        registrationRequired: false,
        published: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdJson = await createRes.json();
    assert.equal(createdJson.event.registration_required, 0);

    // 2. Public registration endpoint rejects when registration_required = 0
    const blockedReg = await worker.fetch("http://geohive.local/api/events/open-community-talk/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fullName: "Walk In Attendee",
        email: "walkin@example.org",
        consentAccepted: true,
        turnstileToken: "integration-turnstile-token",
      }),
    });
    assert.equal(blockedReg.status, 400);
    const blockedJson = await blockedReg.json();
    assert.match(blockedJson.error, /not required/i);

    // 3. Public event page & public API reflect registration_required = 0
    const pageOff = await worker.fetch("http://geohive.local/events/open-community-talk");
    assert.equal(pageOff.status, 200);
    const htmlOff = await pageOff.text();
    assert.match(htmlOff, /No Registration Required/);

    const pubApi = await worker.fetch("http://geohive.local/api/public/events");
    assert.equal(pubApi.status, 200);
    const pubJson = await pubApi.json();
    const pubEv = pubJson.events.find((e) => e.slug === "open-community-talk");
    assert.ok(pubEv);
    assert.equal(pubEv.registration_required, 0);

    // 4. Toggle existing event (one-seat-lab, created with default registration_required = 1) OFF then back ON
    const disableExisting = await worker.fetch("http://geohive.local/api/events/one-seat-lab/manage", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ registrationRequired: false }),
    });
    assert.equal(disableExisting.status, 200);
    const disabledJson = await disableExisting.json();
    assert.equal(disabledJson.event.registration_required, 0);

    const reEnableExisting = await worker.fetch("http://geohive.local/api/events/one-seat-lab/manage", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ registrationRequired: true }),
    });
    assert.equal(reEnableExisting.status, 200);
    const reEnabledJson = await reEnableExisting.json();
    assert.equal(reEnabledJson.event.registration_required, 1);
  });

  it("triages approval registrations with atomic seat counts, enforces coordinator event boundaries, and deletes events", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const coordCookie = createSignedSessionCookie("usr_coord_in", "coord-in@i-gymyouth.org");

    // 1. Create an approval-mode global event
    const createRes = await worker.fetch("http://geohive.local/api/events", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        title: "Approval Triage Workshop",
        slug: "approval-triage-workshop",
        startsAt: "2027-03-10T10:00:00.000Z",
        registrationMode: "approval",
        capacity: 5,
        published: true,
      }),
    });
    assert.equal(createRes.status, 201);

    // 2. Chapter coordinator cannot manage or delete a global event (403)
    const coordPatch = await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/manage", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: coordCookie },
      body: JSON.stringify({ title: "Hijacked" }),
    });
    assert.equal(coordPatch.status, 403);

    const coordDel = await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/manage", {
      method: "DELETE",
      headers: { cookie: coordCookie },
    });
    assert.equal(coordDel.status, 403);

    // 3. Register publicly -> pending status, 0 seats occupied initially
    const regRes = await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fullName: "Triage Applicant",
        email: "applicant@example.org",
        consentAccepted: true,
        turnstileToken: "integration-turnstile-token",
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.equal(regJson.registration.status, "pending");

    const manageGet = await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/manage", {
      headers: { cookie: adminCookie },
    });
    assert.equal(manageGet.status, 200);
    const manageData = await manageGet.json();
    assert.equal(manageData.event.registered_count, 0);
    assert.equal(manageData.registrations.length, 1);
    const regId = manageData.registrations[0].id;

    // 4. Approve (pending -> confirmed) increments registered_count to 1
    const confirmRes = await worker.fetch(
      `http://geohive.local/api/events/approval-triage-workshop/registrations/${encodeURIComponent(regId)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ status: "confirmed" }),
      },
    );
    assert.equal(confirmRes.status, 200);

    const afterConfirm = await (
      await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/manage", {
        headers: { cookie: adminCookie },
      })
    ).json();
    assert.equal(afterConfirm.event.registered_count, 1);

    // 5. Cancel (confirmed -> cancelled) decrements registered_count back to 0
    const cancelRes = await worker.fetch(
      `http://geohive.local/api/events/approval-triage-workshop/registrations/${encodeURIComponent(regId)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ status: "cancelled" }),
      },
    );
    assert.equal(cancelRes.status, 200);

    const afterCancel = await (
      await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/manage", {
        headers: { cookie: adminCookie },
      })
    ).json();
    assert.equal(afterCancel.event.registered_count, 0);

    // 5b. Triage cannot confirm beyond capacity: shrink to 1 seat, register
    // two more pending applicants, confirm the first (200), and the second
    // confirm is rejected atomically (409) with the count unchanged.
    const shrinkCapacity = await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/manage", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ capacity: 1 }),
    });
    assert.equal(shrinkCapacity.status, 200);
    assert.equal((await shrinkCapacity.json()).event.capacity, 1);

    const seatIds = [];
    for (const [fullName, email] of [
      ["Seat One Applicant", "seatcap1@example.org"],
      ["Seat Two Applicant", "seatcap2@example.org"],
    ]) {
      const seatReg = await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          consentAccepted: true,
          turnstileToken: "integration-turnstile-token",
        }),
      });
      assert.equal(seatReg.status, 201, email);
      const seatJson = await seatReg.json();
      assert.equal(seatJson.registration.status, "pending");
      seatIds.push(seatJson.registration.id);
    }

    const confirmSeatOne = await worker.fetch(
      `http://geohive.local/api/events/approval-triage-workshop/registrations/${encodeURIComponent(seatIds[0])}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ status: "confirmed" }),
      },
    );
    assert.equal(confirmSeatOne.status, 200);

    const confirmSeatTwo = await worker.fetch(
      `http://geohive.local/api/events/approval-triage-workshop/registrations/${encodeURIComponent(seatIds[1])}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ status: "confirmed" }),
      },
    );
    assert.equal(confirmSeatTwo.status, 409);

    const afterSeatFill = await (
      await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/manage", {
        headers: { cookie: adminCookie },
      })
    ).json();
    assert.equal(afterSeatFill.event.registered_count, 1);
    assert.equal(afterSeatFill.registrations.find((r) => r.id === seatIds[1]).status, "pending");

    // 6. Admin can delete the event and subsequent lookup returns 404
    const delRes = await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/manage", {
      method: "DELETE",
      headers: { cookie: adminCookie },
    });
    assert.equal(delRes.status, 200);
    const afterDel = await worker.fetch("http://geohive.local/api/events/approval-triage-workshop/manage", {
      headers: { cookie: adminCookie },
    });
    assert.equal(afterDel.status, 404);
  });

  it("validates external registration URLs, preserves them on partial updates, and clears them explicitly", async () => {
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");

    const badCreate = await worker.fetch("http://geohive.local/api/events", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        title: "Unsafe External Event",
        slug: "unsafe-external-event",
        startsAt: "2027-04-01T10:00:00.000Z",
        registrationMode: "external",
        externalUrl: "javascript:alert(1)",
        published: true,
      }),
    });
    assert.equal(badCreate.status, 400);

    // External mode without a URL is rejected on create (the public page would otherwise
    // advertise external registration with no button to press).
    for (const missing of [undefined, "", "   ", null]) {
      const noUrlCreate = await worker.fetch("http://geohive.local/api/events", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          title: "External Without Url",
          slug: "external-without-url",
          startsAt: "2027-04-01T11:00:00.000Z",
          registrationMode: "external",
          externalUrl: missing,
          published: false,
        }),
      });
      assert.equal(noUrlCreate.status, 400, String(missing));
      assert.match((await noUrlCreate.json()).error, /requires an external registration URL/);
    }

    // External mode also requires registration to be enabled.
    const regOffCreate = await worker.fetch("http://geohive.local/api/events", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        title: "External Registration Disabled",
        slug: "external-registration-disabled",
        startsAt: "2027-04-01T11:30:00.000Z",
        registrationMode: "external",
        externalUrl: "https://example.org/register",
        registrationRequired: false,
        published: false,
      }),
    });
    assert.equal(regOffCreate.status, 400);
    assert.match((await regOffCreate.json()).error, /requires registration to be enabled/);

    // The rule is scoped to external mode: other modes never need a URL.
    const openCreate = await worker.fetch("http://geohive.local/api/events", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        title: "Open House No Registration",
        slug: "open-house-no-registration",
        startsAt: "2027-04-01T12:00:00.000Z",
        registrationMode: "open",
        published: false,
      }),
    });
    assert.equal(openCreate.status, 201);
    assert.equal((await openCreate.json()).event.external_url, null);

    const createRes = await worker.fetch("http://geohive.local/api/events", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        title: "Partner Registration Summit",
        slug: "partner-registration-summit",
        startsAt: "2027-04-02T10:00:00.000Z",
        registrationMode: "external",
        externalUrl: "https://example.org/register?track=geo",
        published: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.event.registration_mode, "external");
    assert.equal(created.event.external_url, "https://example.org/register?track=geo");

    // Public feed forwards the URL to igymweb/geolinks consumers.
    const publicRes = await worker.fetch("http://geohive.local/api/public/events");
    assert.equal(publicRes.status, 200);
    const publicJson = await publicRes.json();
    const publicEvent = (publicJson.events || []).find((e) => e.slug === "partner-registration-summit");
    assert.ok(publicEvent);
    assert.equal(publicEvent.external_url, "https://example.org/register?track=geo");

    // A partial update (title only) must not wipe the stored external URL.
    const patchTitle = await worker.fetch(
      "http://geohive.local/api/events/partner-registration-summit/manage",
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ title: "Partner Registration Summit (Updated)" }),
      },
    );
    assert.equal(patchTitle.status, 200);
    const patched = await patchTitle.json();
    assert.equal(patched.event.external_url, "https://example.org/register?track=geo");

    // Unsafe schemes are rejected on update as well.
    const patchUnsafe = await worker.fetch(
      "http://geohive.local/api/events/partner-registration-summit/manage",
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ externalUrl: "data:text/html,<script>alert(1)</script>" }),
      },
    );
    assert.equal(patchUnsafe.status, 400);

    // External mode cannot be left without a URL: clearing it on its own is rejected.
    for (const clearing of [null, ""]) {
      const patchClearOnly = await worker.fetch(
        "http://geohive.local/api/events/partner-registration-summit/manage",
        {
          method: "PATCH",
          headers: { "content-type": "application/json", cookie: adminCookie },
          body: JSON.stringify({ externalUrl: clearing }),
        },
      );
      assert.equal(patchClearOnly.status, 400, String(clearing));
      assert.match((await patchClearOnly.json()).error, /requires an external registration URL/);
    }

    // Switching a URL-less event to external mode is rejected...
    const patchToExternal = await worker.fetch(
      "http://geohive.local/api/events/open-house-no-registration/manage",
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ registrationMode: "external" }),
      },
    );
    assert.equal(patchToExternal.status, 400);

    // ...but switching with a URL in the same request succeeds.
    const patchWithUrl = await worker.fetch(
      "http://geohive.local/api/events/open-house-no-registration/manage",
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          registrationMode: "external",
          externalUrl: "https://example.org/second",
        }),
      },
    );
    assert.equal(patchWithUrl.status, 200);
    assert.equal((await patchWithUrl.json()).event.external_url, "https://example.org/second");

    // External mode is inert when registration is disabled, so that pairing is rejected too...
    const patchRegOff = await worker.fetch(
      "http://geohive.local/api/events/open-house-no-registration/manage",
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ registrationRequired: false }),
      },
    );
    assert.equal(patchRegOff.status, 400);
    assert.match((await patchRegOff.json()).error, /requires registration to be enabled/);

    // ...and the dashboard's "disable registration" toggle switches mode to open in one request.
    const patchRegOffSwitch = await worker.fetch(
      "http://geohive.local/api/events/open-house-no-registration/manage",
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ registrationRequired: false, registrationMode: "open" }),
      },
    );
    assert.equal(patchRegOffSwitch.status, 200);
    const regOffEvent = (await patchRegOffSwitch.json()).event;
    assert.equal(regOffEvent.registration_required, 0);
    assert.equal(regOffEvent.registration_mode, "open");

    // Clear the URL only by leaving external mode in the same request.
    const patchClear = await worker.fetch(
      "http://geohive.local/api/events/partner-registration-summit/manage",
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ registrationMode: "open", externalUrl: null }),
      },
    );
    assert.equal(patchClear.status, 200);
    assert.equal((await patchClear.json()).event.external_url, null);

    // Strict invariant: even an unrelated partial update (publish toggle) of a legacy
    // external-without-URL row is rejected until the data is repaired.
    const legacyToggle = await worker.fetch(
      "http://geohive.local/api/events/legacy-external-event/manage",
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ published: true }),
      },
    );
    assert.equal(legacyToggle.status, 400);
    assert.match((await legacyToggle.json()).error, /requires an external registration URL/);
  });

  it("youth leader pages wait for coordinator review; outreach plans go plan -> approve -> report -> story", async () => {
    // Dedicated coordinator: earlier tests switch features off for usr_coord_in.
    const coordCookie = createSignedSessionCookie("usr_coord_rev", "coord-rev@i-gymyouth.org");
    const leaderCookie = createSignedSessionCookie("usr_leader", "leader@i-gymyouth.org");
    const json = (cookie, method, body) => ({
      method,
      headers: { "content-type": "application/json", cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const url = (p) => `http://geohive.local${p}`;

    // --- Personal page: a plain youth leader's edit is held for review.
    const meRes = await worker.fetch(url("/api/members/me"), { headers: { cookie: leaderCookie } });
    assert.equal(meRes.status, 200);
    assert.equal((await meRes.json()).canSelfPublish, false);

    const put1 = await worker.fetch(
      url("/api/members/me"),
      json(leaderCookie, "PUT", { institution: "Fergusson College", bio: "Loves fossils.", consentAccepted: true }),
    );
    assert.equal(put1.status, 200);
    assert.equal((await put1.json()).awaitingReview, true);
    let pub = await (await worker.fetch(url("/api/public/members?slug=in-asha-leader"))).json();
    assert.notEqual(pub.member.institution, "Fergusson College");

    const memberReviews = await worker.fetch(url("/api/members/reviews"), { headers: { cookie: leaderCookie } });
    assert.equal(memberReviews.status, 403);
    const reviewsRes = await worker.fetch(url("/api/members/reviews"), { headers: { cookie: coordCookie } });
    const reviews = await reviewsRes.json();
    assert.equal(reviewsRes.status, 200, JSON.stringify(reviews));
    const mine = reviews.reviews.find((r) => r.memberId === "cm_leader");
    assert.ok(mine);
    assert.equal(mine.proposed.institution, "Fergusson College");

    const returnNoNote = await worker.fetch(url("/api/members/reviews"), json(coordCookie, "POST", { memberId: "cm_leader", action: "return" }));
    assert.equal(returnNoNote.status, 400);
    const returned = await worker.fetch(
      url("/api/members/reviews"),
      json(coordCookie, "POST", { memberId: "cm_leader", action: "return", note: "Please add your school year." }),
    );
    assert.equal(returned.status, 200);
    const meAfterReturn = await (await worker.fetch(url("/api/members/me"), { headers: { cookie: leaderCookie } })).json();
    assert.equal(meAfterReturn.reviewNote, "Please add your school year.");
    assert.equal(meAfterReturn.pending.institution, "Fergusson College");
    const reviewsAfterReturn = await (await worker.fetch(url("/api/members/reviews"), { headers: { cookie: coordCookie } })).json();
    assert.equal(reviewsAfterReturn.reviews.some((r) => r.memberId === "cm_leader"), false);

    const put2 = await worker.fetch(
      url("/api/members/me"),
      json(leaderCookie, "PUT", { institution: "Fergusson College (Year 2)", consentAccepted: true }),
    );
    assert.equal(put2.status, 200);
    const approved = await worker.fetch(url("/api/members/reviews"), json(coordCookie, "POST", { memberId: "cm_leader", action: "approve" }));
    assert.equal(approved.status, 200);
    pub = await (await worker.fetch(url("/api/public/members?slug=in-asha-leader"))).json();
    assert.equal(pub.member.institution, "Fergusson College (Year 2)");
    assert.equal(pub.member.bio, "Loves fossils.");
    const meAfterApprove = await (await worker.fetch(url("/api/members/me"), { headers: { cookie: leaderCookie } })).json();
    assert.equal(meAfterApprove.pending, null);
    assert.equal(meAfterApprove.reviewNote, "");

    // --- Name change: a youth leader proposes their own new name; the live
    // public name only changes once the coordinator approves it.
    const nameCookie = createSignedSessionCookie("usr_leader_name", "name@i-gymyouth.org");
    const badName = await worker.fetch(
      url("/api/members/me"),
      json(nameCookie, "PUT", { fullName: "X", consentAccepted: true }),
    );
    assert.equal(badName.status, 400);
    assert.match((await badName.json()).error, /full name/);

    const putName = await worker.fetch(
      url("/api/members/me"),
      json(nameCookie, "PUT", { fullName: "  Nina Newname  ", consentAccepted: true }),
    );
    assert.equal(putName.status, 200);
    const putNameJson = await putName.json();
    assert.equal(putNameJson.awaitingReview, true);
    assert.equal(putNameJson.pending.fullName, "Nina Newname");
    assert.equal(putNameJson.profile.full_name, "Nina Oldname");
    pub = await (await worker.fetch(url("/api/public/members?slug=in-nina-oldname"))).json();
    assert.equal(pub.member.fullName, "Nina Oldname");

    const nameReviewsRes = await worker.fetch(url("/api/members/reviews"), { headers: { cookie: coordCookie } });
    const nameReview = (await nameReviewsRes.json()).reviews.find((r) => r.memberId === "cm_leader_name");
    assert.ok(nameReview);
    assert.equal(nameReview.current.fullName, "Nina Oldname");
    assert.equal(nameReview.proposed.fullName, "Nina Newname");

    const approveName = await worker.fetch(
      url("/api/members/reviews"),
      json(coordCookie, "POST", { memberId: "cm_leader_name", action: "approve" }),
    );
    assert.equal(approveName.status, 200);
    pub = await (await worker.fetch(url("/api/public/members?slug=in-nina-oldname"))).json();
    assert.equal(pub.member.fullName, "Nina Newname");
    const meAfterName = await (await worker.fetch(url("/api/members/me"), { headers: { cookie: nameCookie } })).json();
    assert.equal(meAfterName.pending, null);
    assert.equal(meAfterName.profile.full_name, "Nina Newname");

    // --- One person, one name: the linked login name follows the public
    // name (approval, Member Sheet) and a login-name edit follows back.
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const loginNameOf = async (uid) => {
      const res = await worker.fetch(url("/api/users"), { headers: { cookie: adminCookie } });
      assert.equal(res.status, 200);
      return ((await res.json()).users ?? []).find((u) => u.id === uid)?.display_name;
    };
    assert.equal(await loginNameOf("usr_leader_name"), "Nina Newname");

    const sheetRename = await worker.fetch(
      url("/api/chapters/in/members"),
      json(coordCookie, "PATCH", { id: "cm_leader_name", fullName: "Nina Thirdname" }),
    );
    assert.equal(sheetRename.status, 200);
    pub = await (await worker.fetch(url("/api/public/members?slug=in-nina-oldname"))).json();
    assert.equal(pub.member.fullName, "Nina Thirdname");
    assert.equal(await loginNameOf("usr_leader_name"), "Nina Thirdname");

    const badLoginName = await worker.fetch(url("/api/users"), json(adminCookie, "PATCH", { id: "usr_leader_name", displayName: "X" }));
    assert.equal(badLoginName.status, 400);
    const loginRename = await worker.fetch(
      url("/api/users"),
      json(adminCookie, "PATCH", { id: "usr_leader_name", displayName: "Nina Loginname" }),
    );
    assert.equal(loginRename.status, 200);
    pub = await (await worker.fetch(url("/api/public/members?slug=in-nina-oldname"))).json();
    assert.equal(pub.member.fullName, "Nina Loginname");
    assert.equal(await loginNameOf("usr_leader_name"), "Nina Loginname");

    // Auto-correlation by contact email aligns the login name to the
    // directory name, and manual Link account does the same.
    const corrCookie = createSignedSessionCookie("usr_leader_corr", "corr@i-gymyouth.org");
    const corrMe = await (await worker.fetch(url("/api/members/me"), { headers: { cookie: corrCookie } })).json();
    assert.equal(corrMe.profile.id, "cm_leader_corr");
    assert.equal(await loginNameOf("usr_leader_corr"), "Corr Publicname");

    const corrUnlink = await worker.fetch(
      url("/api/chapters/in/members/unlink"),
      json(coordCookie, "POST", { memberId: "cm_leader_corr" }),
    );
    assert.equal(corrUnlink.status, 200);
    const linkMember = await worker.fetch(
      url("/api/chapters/in/members"),
      json(coordCookie, "POST", { fullName: "Link Publicname", roleTitle: "Youth Leader", published: true }),
    );
    assert.equal(linkMember.status, 201);
    const linkMemberId = (await linkMember.json()).member.id;
    const manualLink = await worker.fetch(
      url("/api/chapters/in/members/link"),
      json(coordCookie, "POST", { memberId: linkMemberId, email: "corr@i-gymyouth.org", sendInvite: false }),
    );
    assert.equal(manualLink.status, 200);
    assert.equal((await manualLink.json()).created, false);
    assert.equal(await loginNameOf("usr_leader_corr"), "Link Publicname");

    // Self-service photo upload: type-checked, and 503 when B2 is not configured.
    const badType = await worker.fetch(url("/api/members/me/photo"), {
      method: "POST",
      headers: { "content-type": "image/gif", cookie: leaderCookie },
      body: new Uint8Array([1, 2, 3]),
    });
    assert.equal(badType.status, 400);
    const noB2 = await worker.fetch(url("/api/members/me/photo"), {
      method: "POST",
      headers: { "content-type": "image/webp", cookie: leaderCookie },
      body: new Uint8Array([1, 2, 3]),
    });
    assert.equal(noB2.status, 503);

    // --- Link / invite: coordinators link accounts in their own chapter only.
    const newMember = await worker.fetch(
      url("/api/chapters/in/members"),
      json(coordCookie, "POST", { fullName: "Ravi Newleader", roleTitle: "Youth Leader", published: true }),
    );
    assert.equal(newMember.status, 201);
    const newMemberId = (await newMember.json()).member.id;
    const link = await worker.fetch(
      url("/api/chapters/in/members/link"),
      json(coordCookie, "POST", { memberId: newMemberId, email: "ravi.newleader@example.org", sendInvite: true }),
    );
    assert.equal(link.status, 201);
    const linkJson = await link.json();
    assert.equal(linkJson.created, true);
    const linkTaken = await worker.fetch(
      url("/api/chapters/in/members/link"),
      json(coordCookie, "POST", { memberId: newMemberId, email: "leader@i-gymyouth.org" }),
    );
    assert.equal(linkTaken.status, 409);
    const linkOtherChapter = await worker.fetch(
      url("/api/chapters/ca/members/link"),
      json(coordCookie, "POST", { memberId: newMemberId, email: "x@example.org" }),
    );
    assert.equal(linkOtherChapter.status, 403);
    const leaderLink = await worker.fetch(
      url("/api/chapters/in/members/link"),
      json(leaderCookie, "POST", { memberId: newMemberId, email: "x@example.org" }),
    );
    assert.equal(leaderLink.status, 403);

    // --- Unlink account: the inverse of Link, same chapter gate. Unlinking
    // restores the Link option (e.g. after an email change); the account
    // itself is kept, so re-linking the same email needs no new invite.
    const unlinkAnon = await worker.fetch(url("/api/chapters/in/members/unlink"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId: newMemberId }),
    });
    assert.equal(unlinkAnon.status, 401);
    const unlinkOtherChapter = await worker.fetch(
      url("/api/chapters/ca/members/unlink"),
      json(coordCookie, "POST", { memberId: newMemberId }),
    );
    assert.equal(unlinkOtherChapter.status, 403);
    const leaderUnlink = await worker.fetch(
      url("/api/chapters/in/members/unlink"),
      json(leaderCookie, "POST", { memberId: newMemberId }),
    );
    assert.equal(leaderUnlink.status, 403);
    const unlink = await worker.fetch(
      url("/api/chapters/in/members/unlink"),
      json(coordCookie, "POST", { memberId: newMemberId }),
    );
    assert.equal(unlink.status, 200);
    const unlinkJson = await unlink.json();
    assert.equal(unlinkJson.memberId, newMemberId);
    assert.equal(unlinkJson.unlinkedUserId, linkJson.userId);
    const unlinkAgain = await worker.fetch(
      url("/api/chapters/in/members/unlink"),
      json(coordCookie, "POST", { memberId: newMemberId }),
    );
    assert.equal(unlinkAgain.status, 409);
    const relink = await worker.fetch(
      url("/api/chapters/in/members/link"),
      json(coordCookie, "POST", { memberId: newMemberId, email: "ravi.newleader@example.org", sendInvite: false }),
    );
    assert.equal(relink.status, 200);
    assert.equal((await relink.json()).created, false);

    // --- Onboarding: coordinators invite still-unlinked members of their
    // own chapter. Gmail addresses are allowlisted for Google sign-in;
    // other addresses take the Firebase password path (unreachable in this
    // harness by design, so it must fail per-item without linking).
    const onboardAdminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const gitaMember = await worker.fetch(
      url("/api/chapters/in/members"),
      json(coordCookie, "POST", { fullName: "Gita Gmail", roleTitle: "Youth Leader", published: true }),
    );
    assert.equal(gitaMember.status, 201);
    const gitaId = (await gitaMember.json()).member.id;
    const pavanMember = await worker.fetch(
      url("/api/chapters/in/members"),
      json(coordCookie, "POST", {
        fullName: "Pavan Password",
        roleTitle: "Youth Leader",
        contact: "pavan.pw@example.org",
        published: true,
      }),
    );
    assert.equal(pavanMember.status, 201);
    const pavanId = (await pavanMember.json()).member.id;
    const gauriMember = await worker.fetch(
      url("/api/chapters/in/members"),
      json(coordCookie, "POST", {
        fullName: "Gauri Google",
        roleTitle: "Youth Leader",
        contact: "Gauri.Google@GoogleMail.com",
        published: true,
      }),
    );
    assert.equal(gauriMember.status, 201);
    const gauriId = (await gauriMember.json()).member.id;

    const onboardAnon = await worker.fetch(url("/api/onboarding?chapter=in"));
    assert.equal(onboardAnon.status, 401);
    const onboardLeader = await worker.fetch(url("/api/onboarding?chapter=in"), { headers: { cookie: leaderCookie } });
    assert.equal(onboardLeader.status, 403);
    const onboardOtherChapter = await worker.fetch(url("/api/onboarding?chapter=ca"), { headers: { cookie: coordCookie } });
    assert.equal(onboardOtherChapter.status, 403);
    const onboardList = await worker.fetch(url("/api/onboarding?chapter=in"), { headers: { cookie: coordCookie } });
    assert.equal(onboardList.status, 200);
    const onboardJson = await onboardList.json();
    const gitaRow = onboardJson.people.find((p) => p.id === gitaId);
    assert.ok(gitaRow, "Gita listed as not onboarded");
    assert.equal(gitaRow.contactEmail, "");
    const pavanRow = onboardJson.people.find((p) => p.id === pavanId);
    assert.ok(pavanRow, "Pavan listed as not onboarded");
    assert.equal(pavanRow.contactEmail, "pavan.pw@example.org");
    assert.equal(pavanRow.suggestedMethod, "password");
    const gauriRow = onboardJson.people.find((p) => p.id === gauriId);
    assert.ok(gauriRow, "Gauri listed as not onboarded");
    assert.equal(gauriRow.contactEmail, "gauri.google@googlemail.com");
    assert.equal(gauriRow.suggestedMethod, "google", "googlemail sheet contact suggests Google sign-in");

    // Global scope: all-chapter-scope users only, everyone in one list.
    const onboardGlobalAnon = await worker.fetch(url("/api/onboarding?chapter=global"));
    assert.equal(onboardGlobalAnon.status, 401);
    const onboardGlobalCoord = await worker.fetch(url("/api/onboarding?chapter=global"), { headers: { cookie: coordCookie } });
    assert.equal(onboardGlobalCoord.status, 403, "single-chapter coordinator cannot use the global onboarding scope");
    const onboardGlobalList = await worker.fetch(url("/api/onboarding?chapter=global"), { headers: { cookie: onboardAdminCookie } });
    assert.equal(onboardGlobalList.status, 200);
    const onboardGlobalJson = await onboardGlobalList.json();
    assert.equal(onboardGlobalJson.chapterCode, "global");
    assert.equal(onboardGlobalJson.scope, "global");
    const caScopeRow = onboardGlobalJson.people.find((p) => p.id === "cm_ca_scope");
    assert.ok(caScopeRow, "global list includes other chapters' unlinked members");
    assert.equal(caScopeRow.chapterCode, "ca");
    assert.equal(caScopeRow.chapterName, "Canada");
    assert.equal(onboardGlobalJson.people.find((p) => p.id === pavanId)?.chapterCode, "in");
    assert.equal(onboardJson.people.some((p) => p.id === "cm_ca_scope"), false, "chapter list stays chapter-scoped");

    const onboardTooMany = await worker.fetch(
      url("/api/onboarding/send"),
      json(coordCookie, "POST", { chapterCode: "in", items: Array.from({ length: 51 }, () => ({ memberId: pavanId })) }),
    );
    assert.equal(onboardTooMany.status, 400);

    const tplDefaults = await worker.fetch(url("/api/onboarding/template?chapter=in"), { headers: { cookie: coordCookie } });
    assert.equal(tplDefaults.status, 200);
    const tplDefaultsJson = await tplDefaults.json();
    assert.equal(tplDefaultsJson.sources.google, "default");
    assert.equal(tplDefaultsJson.chapterVersion, 0);

    const tplLeaderPut = await worker.fetch(
      url("/api/onboarding/template?chapter=in"),
      json(leaderCookie, "PUT", { google: { subject: "Welcome aboard", body: "Sign in with Google soon." } }),
    );
    assert.equal(tplLeaderPut.status, 403);
    const tplInvalid = await worker.fetch(
      url("/api/onboarding/template?chapter=in"),
      json(coordCookie, "PUT", { google: { subject: "Hi", body: "short" } }),
    );
    assert.equal(tplInvalid.status, 400);
    const tplPut = await worker.fetch(
      url("/api/onboarding/template?chapter=in"),
      json(coordCookie, "PUT", {
        google: { subject: "Welcome to GeoHive, {{name}}", body: "Hi {{firstName}}, sign in with Google using {{email}}:\n{{loginUrl}}" },
        password: { subject: "Your GeoHive account, {{name}}", body: "Hi {{firstName}}, check your inbox for the Firebase password-reset email, then sign in:\n{{loginUrl}}" },
      }),
    );
    assert.equal(tplPut.status, 200);
    const tplPutJson = await tplPut.json();
    assert.equal(tplPutJson.hasChapterOverride, true);
    assert.equal(tplPutJson.sources.google, "chapter");

    const globalCoordPut = await worker.fetch(
      url("/api/onboarding/global"),
      json(coordCookie, "PUT", { google: { subject: "Global welcome", body: "Global google body that is long enough." } }),
    );
    assert.equal(globalCoordPut.status, 403);
    const globalAdminPut = await worker.fetch(
      url("/api/onboarding/global"),
      json(onboardAdminCookie, "PUT", { google: { subject: "Global welcome", body: "Global google body that is long enough." } }),
    );
    assert.equal(globalAdminPut.status, 200);

    const tplGlobalCoord = await worker.fetch(url("/api/onboarding/template?chapter=global"), { headers: { cookie: coordCookie } });
    assert.equal(tplGlobalCoord.status, 403);
    const tplGlobal = await worker.fetch(url("/api/onboarding/template?chapter=global"), { headers: { cookie: onboardAdminCookie } });
    assert.equal(tplGlobal.status, 200);
    const tplGlobalJson = await tplGlobal.json();
    assert.equal(tplGlobalJson.chapterCode, "global");
    assert.equal(tplGlobalJson.sources.google, "global");
    assert.equal(tplGlobalJson.hasChapterOverride, false);
    const tplGlobalPut = await worker.fetch(
      url("/api/onboarding/template?chapter=global"),
      json(onboardAdminCookie, "PUT", { google: { subject: "Global welcome", body: "Global google body that is long enough." } }),
    );
    assert.equal(tplGlobalPut.status, 400, "global scope cannot save a chapter template");

    const onboardSend = await worker.fetch(
      url("/api/onboarding/send"),
      json(coordCookie, "POST", {
        chapterCode: "in",
        items: [
          { memberId: gitaId, email: "gita.onboard@gmail.com" },
          { memberId: pavanId },
          { memberId: newMemberId, email: "ravi.newleader@example.org" },
          { memberId: "mem_does_not_exist", email: "x@example.org" },
        ],
      }),
    );
    assert.equal(onboardSend.status, 200);
    const onboardSendJson = await onboardSend.json();
    const byMember = Object.fromEntries(onboardSendJson.results.map((r) => [r.memberId, r]));
    assert.equal(byMember[gitaId].method, "google", "gmail address auto-selects Google sign-in");
    assert.equal(byMember[pavanId].method, "password", "non-google address never auto-selects Google sign-in");
    assert.equal(byMember[gitaId].createdUser, true);
    assert.equal(byMember[gitaId].emailSent, false, "no provider keys in tests: delivery attempted and recorded");
    assert.equal(byMember[pavanId].firebaseResult, "create-failed", "password path fails gracefully offline");
    assert.equal(byMember[pavanId].ok, false);
    assert.equal(byMember[newMemberId].skipped, "already_linked");
    assert.equal(byMember["mem_does_not_exist"].skipped, "not_found");

    const onboardOtherChapterSend = await worker.fetch(
      url("/api/onboarding/send"),
      json(coordCookie, "POST", { chapterCode: "ca", items: [{ memberId: pavanId, email: "pavan.pw@example.org" }] }),
    );
    assert.equal(onboardOtherChapterSend.status, 403);

    const onboardAfter = await (await worker.fetch(url("/api/onboarding?chapter=in"), { headers: { cookie: coordCookie } })).json();
    assert.equal(onboardAfter.people.some((p) => p.id === gitaId), false, "Gita linked after google onboarding");
    const pavanAfter = onboardAfter.people.find((p) => p.id === pavanId);
    assert.ok(pavanAfter, "Pavan remains unlinked after failed Firebase sign-up");
    assert.equal(pavanAfter.lastSent.status, "failed");

    const onboardOutbox = await (
      await worker.fetch(url("/api/email/outbox?category=invites&limit=100"), { headers: { cookie: onboardAdminCookie } })
    ).json();
    const gitaMail = onboardOutbox.emails.find((e) => e.to_address === "gita.onboard@gmail.com");
    assert.ok(gitaMail, "onboarding email recorded in the outbox ledger");
    assert.ok(gitaMail.subject.includes("Gita Gmail"), "chapter template subject rendered with the person's name");

    // Global-scope send: one batch spanning chapters; each person is sent
    // under their own chapter (in keeps its chapter template, ca falls
    // back to the global template).
    const caraMember = await worker.fetch(
      url("/api/chapters/ca/members"),
      json(onboardAdminCookie, "POST", { fullName: "Cara Canada Global", roleTitle: "Youth Leader", published: true }),
    );
    assert.equal(caraMember.status, 201);
    const caraId = (await caraMember.json()).member.id;
    const iraMember = await worker.fetch(
      url("/api/chapters/in/members"),
      json(coordCookie, "POST", { fullName: "Ira India Global", roleTitle: "Youth Leader", published: true }),
    );
    assert.equal(iraMember.status, 201);
    const iraId = (await iraMember.json()).member.id;
    const globalCoordSend = await worker.fetch(
      url("/api/onboarding/send"),
      json(coordCookie, "POST", { chapterCode: "global", items: [{ memberId: caraId, email: "cara.global@gmail.com" }] }),
    );
    assert.equal(globalCoordSend.status, 403, "single-chapter coordinator cannot send in global scope");
    const onboardGlobalSend = await worker.fetch(
      url("/api/onboarding/send"),
      json(onboardAdminCookie, "POST", {
        chapterCode: "global",
        items: [
          { memberId: caraId, email: "cara.global@gmail.com" },
          { memberId: iraId, email: "ira.global@gmail.com" },
        ],
      }),
    );
    assert.equal(onboardGlobalSend.status, 200);
    const globalSendJson = await onboardGlobalSend.json();
    const globalByMember = Object.fromEntries(globalSendJson.results.map((r) => [r.memberId, r]));
    assert.equal(globalByMember[caraId].chapterCode, "ca");
    assert.equal(globalByMember[caraId].createdUser, true);
    assert.equal(globalByMember[caraId].method, "google");
    assert.equal(globalByMember[iraId].chapterCode, "in");
    assert.equal(globalByMember[iraId].createdUser, true);
    assert.equal(globalByMember[iraId].method, "google");
    const globalOutbox = await (
      await worker.fetch(url("/api/email/outbox?category=invites&limit=100"), { headers: { cookie: onboardAdminCookie } })
    ).json();
    const caraMail = globalOutbox.emails.find((e) => e.to_address === "cara.global@gmail.com");
    assert.ok(caraMail, "global-scope send recorded in the outbox ledger");
    assert.ok(caraMail.subject.includes("Global welcome"), "ca has no chapter template, so the global template applies");
    assert.equal(caraMail.subject.includes("Cara Canada Global"), false, "ca mail did not use a named chapter template");
    const iraMail = globalOutbox.emails.find((e) => e.to_address === "ira.global@gmail.com");
    assert.ok(iraMail, "in-chapter global-scope send recorded in the outbox ledger");
    assert.ok(iraMail.subject.includes("Ira India Global"), "in keeps its chapter template in a global batch");
    const onboardGlobalAfter = await (
      await worker.fetch(url("/api/onboarding?chapter=global"), { headers: { cookie: onboardAdminCookie } })
    ).json();
    assert.equal(onboardGlobalAfter.people.some((p) => p.id === caraId), false, "Cara linked after global-scope onboarding");
    assert.equal(onboardGlobalAfter.people.some((p) => p.id === iraId), false, "Ira linked after global-scope onboarding");

    // --- Outreach plan lifecycle.
    const created = await worker.fetch(
      url("/api/outreach-plans"),
      json(leaderCookie, "POST", { title: "Rocks Day at St. Mary's", startsOn: "2099-01-15" }),
    );
    assert.equal(created.status, 201);
    const plan = (await created.json()).plan;
    assert.equal(plan.status, "draft");
    assert.equal(plan.leaderSlug, "in-asha-leader");

    const tooThin = await worker.fetch(url(`/api/outreach-plans/${plan.id}`), json(leaderCookie, "PATCH", { action: "submit" }));
    assert.equal(tooThin.status, 400);
    const submitted = await worker.fetch(
      url(`/api/outreach-plans/${plan.id}`),
      json(leaderCookie, "PATCH", {
        place: "Pune",
        venue: "St. Mary's School hall, contact Mrs. D",
        audience: "Grade 6 students",
        goals: "Hands-on rock identification with a mini field kit.",
        action: "submit",
      }),
    );
    assert.equal(submitted.status, 200);
    assert.equal((await submitted.json()).plan.status, "submitted");

    const otherMemberCookie = createSignedSessionCookie("usr_member1", "member@i-gymyouth.org");
    const peek = await worker.fetch(url(`/api/outreach-plans/${plan.id}`), { headers: { cookie: otherMemberCookie } });
    assert.equal(peek.status, 404);
    const selfApprove = await worker.fetch(url(`/api/outreach-plans/${plan.id}/review`), json(leaderCookie, "POST", { action: "approve" }));
    assert.equal(selfApprove.status, 403);
    const leaderReviewList = await worker.fetch(url("/api/outreach-plans?scope=review"), { headers: { cookie: leaderCookie } });
    assert.equal(leaderReviewList.status, 403);
    const coordList = await (await worker.fetch(url("/api/outreach-plans?scope=review"), { headers: { cookie: coordCookie } })).json();
    assert.ok(coordList.plans.some((p) => p.id === plan.id));

    const approve = await worker.fetch(url(`/api/outreach-plans/${plan.id}/review`), json(coordCookie, "POST", { action: "approve" }));
    assert.equal(approve.status, 200);
    assert.equal((await approve.json()).plan.status, "approved");
    const lockedEdit = await worker.fetch(url(`/api/outreach-plans/${plan.id}`), json(leaderCookie, "PATCH", { title: "Changed" }));
    assert.equal(lockedEdit.status, 409);

    pub = await (await worker.fetch(url("/api/public/members?slug=in-asha-leader"))).json();
    const upcoming = pub.member.outreach.upcoming.find((u) => u.id === plan.id);
    assert.deepEqual(upcoming, { id: plan.id, title: "Rocks Day at St. Mary's", startsOn: "2099-01-15", place: "Pune" });
    const chaptersFeed = await (await worker.fetch(url("/api/public/chapters"))).json();
    const feedItem = chaptersFeed.upcomingOutreach.find((u) => u.id === plan.id);
    assert.equal(feedItem.leader_slug, "in-asha-leader");
    assert.equal(JSON.stringify(chaptersFeed.upcomingOutreach).includes("Mrs. D"), false);

    // Report on the seeded approved plan (it already has a photo), then publish.
    const shortReport = await worker.fetch(
      url("/api/outreach-plans/opl_seed_report"),
      json(leaderCookie, "PATCH", { reportMd: "It went well.", action: "submit_report" }),
    );
    assert.equal(shortReport.status, 400);
    const report = await worker.fetch(
      url("/api/outreach-plans/opl_seed_report"),
      json(leaderCookie, "PATCH", {
        reportMd:
          "Thirty students walked the Lonar crater rim with us and found shocked basalt.\n\nWe ended with a quiz on impact craters.",
        actualReach: 30,
        action: "submit_report",
      }),
    );
    assert.equal(report.status, 200);
    assert.equal((await report.json()).plan.status, "report_submitted");

    const publish = await worker.fetch(url("/api/outreach-plans/opl_seed_report/review"), json(coordCookie, "POST", { action: "publish" }));
    assert.equal(publish.status, 200);
    const publishJson = await publish.json();
    assert.equal(publishJson.plan.status, "published");
    assert.match(publishJson.storySlug, /^fossil-walk-at-lonar/);

    const feedAfter = await (await worker.fetch(url("/api/public/chapters"))).json();
    const story = feedAfter.outreach.find((o) => o.slug === publishJson.storySlug);
    assert.ok(story);
    assert.equal(story.leader_slug, "in-asha-leader");
    assert.equal(story.byline_name, "Youth Leader Asha Leader");
    // Summary (first paragraph) becomes the lede and is not repeated in the body.
    assert.equal(story.lede, "Thirty students walked the Lonar crater rim with us and found shocked basalt.");
    assert.equal(story.body_md, "We ended with a quiz on impact craters.");
    assert.equal(story.images[0].layout, "lead");
    pub = await (await worker.fetch(url("/api/public/members?slug=in-asha-leader"))).json();
    assert.ok(pub.member.outreach.stories.some((s) => s.slug === publishJson.storySlug));
  });

  it("treats a coordinator with no chapter as the I-GYM coordinator: every chapter and full powers", async () => {
    const allCookie = createSignedSessionCookie("usr_coord_all", "coord-all@i-gymyouth.org");
    const inCookie = createSignedSessionCookie("usr_coord_rev", "coord-rev@i-gymyouth.org");
    const get = (p, cookie) => worker.fetch(`http://geohive.local${p}`, { headers: { cookie } });

    // Sees members of every chapter; a one-chapter coordinator still sees only theirs.
    const all = await (await get("/api/chapters?include=members", allCookie)).json();
    assert.ok(all.members.some((m) => m.chapter_code === "in"));
    assert.ok(all.members.some((m) => m.id === "cm_ca_scope"));
    const inOnly = await (await get("/api/chapters?include=members", inCookie)).json();
    assert.equal(inOnly.members.some((m) => m.id === "cm_ca_scope"), false);

    // Can review across chapters.
    assert.equal((await get("/api/access-requests", allCookie)).status, 200);
    assert.equal((await get("/api/members/reviews", allCookie)).status, 200);
    assert.equal((await get("/api/outreach-plans?scope=review", allCookie)).status, 200);

    // Leads I-GYM: admin areas are open to them; a one-chapter coordinator's stay closed.
    assert.equal((await get("/api/users", allCookie)).status, 200);
    assert.equal((await get("/api/email/outbox", allCookie)).status, 200);
    assert.equal((await get("/api/email/outbox", inCookie)).status, 403);
  });

  it("lets people who are not on the roster request access, reviewed by their chapter coordinator", async () => {
    const coordCookie = createSignedSessionCookie("usr_coord_rev", "coord-rev@i-gymyouth.org");
    const leaderCookie = createSignedSessionCookie("usr_leader", "leader@i-gymyouth.org");
    const adminCookie = createSignedSessionCookie("usr_admin", "admin@i-gymyouth.org");
    const url = (p) => `http://geohive.local${p}`;
    const post = (p, cookie, body) =>
      worker.fetch(url(p), {
        method: "POST",
        headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
        body: JSON.stringify(body),
      });

    // Filing needs a verified Firebase sign-in.
    assert.equal((await post("/api/access-requests", null, { fullName: "X Y", chapterCode: "in" })).status, 400);
    assert.equal((await post("/api/access-requests", null, { idToken: "not.a.token", fullName: "X Y", chapterCode: "in" })).status, 401);

    // Form options: published chapters, and only unclaimed published records.
    const opts = await (await worker.fetch(url("/api/access-requests/options"))).json();
    assert.ok(opts.chapters.some((c) => c.code === "in"));
    const inOpts = await (await worker.fetch(url("/api/access-requests/options?chapter=in"))).json();
    assert.ok(inOpts.members.some((m) => m.id === "cm_unclaimed"));
    assert.equal(inOpts.members.some((m) => m.id === "cm_leader"), false);

    // Reviewing: members can't, coordinators see their own chapter only.
    assert.equal((await worker.fetch(url("/api/access-requests"), { headers: { cookie: leaderCookie } })).status, 403);
    const list = await (await worker.fetch(url("/api/access-requests"), { headers: { cookie: coordCookie } })).json();
    const ids = list.requests.map((r) => r.id);
    assert.ok(ids.includes("acr_claim") && ids.includes("acr_new") && ids.includes("acr_decline"));
    assert.equal(ids.includes("acr_ca"), false);
    assert.equal(list.requests.find((r) => r.id === "acr_claim").memberName, "Meera Unclaimed");
    assert.equal((await post("/api/access-requests/acr_ca", coordCookie, { action: "approve" })).status, 403);
    assert.equal((await post("/api/access-requests/acr_claim", leaderCookie, { action: "approve" })).status, 403);

    // Approve a claim of an existing record: links it, no new record.
    const claim = await post("/api/access-requests/acr_claim", coordCookie, { action: "approve" });
    assert.equal(claim.status, 200);
    const claimJson = await claim.json();
    assert.equal(claimJson.memberId, "cm_unclaimed");
    assert.equal(claimJson.createdMember, false);
    assert.equal((await post("/api/access-requests/acr_claim", coordCookie, { action: "approve" })).status, 409);
    const inOptsAfter = await (await worker.fetch(url("/api/access-requests/options?chapter=in"))).json();
    assert.equal(inOptsAfter.members.some((m) => m.id === "cm_unclaimed"), false);

    // Approve someone new: an unpublished member record linked to the new account.
    const fresh = await post("/api/access-requests/acr_new", coordCookie, { action: "approve", memberId: "new" });
    assert.equal(fresh.status, 200);
    const freshJson = await fresh.json();
    assert.equal(freshJson.createdMember, true);
    const sheet = await (await worker.fetch(url("/api/chapters?include=members"), { headers: { cookie: adminCookie } })).json();
    const created = sheet.members.find((m) => m.id === freshJson.memberId);
    assert.equal(created.full_name, "Nikhil New");
    assert.equal(created.published, 0);
    assert.equal(created.user_id, freshJson.userId);
    assert.equal(created.role_title, "Youth Leader");
    const claimed = sheet.members.find((m) => m.id === "cm_unclaimed");
    assert.equal(claimed.user_id, claimJson.userId);
    assert.equal(claimed.contact, "meera@example.org");

    // The approved email is now on the roster as a basic member, activated at first sign-in.
    const roster = await (await worker.fetch(url("/api/users"), { headers: { cookie: adminCookie } })).json();
    const rosterUsers = roster.users || roster;
    const nikhil = rosterUsers.find((u) => u.email === "nikhil@example.org");
    assert.equal(nikhil.role, "member");
    assert.equal(nikhil.chapter_code, "in");
    assert.equal(nikhil.status, "invited");

    // Decline.
    assert.equal((await post("/api/access-requests/acr_decline", coordCookie, { action: "decline", note: "Not a member." })).status, 200);
    const listAfter = await (await worker.fetch(url("/api/access-requests"), { headers: { cookie: coordCookie } })).json();
    assert.equal(listAfter.requests.length, 0);
  });

  it("normalises legacy external rows when migration 0015 is applied", () => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(`
        CREATE TABLE events (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL,
          registration_mode TEXT NOT NULL,
          external_url TEXT,
          registration_required INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT
        );
      `);
      const insert = db.prepare(
        `INSERT INTO events (id, slug, registration_mode, external_url, registration_required)
         VALUES (?, ?, ?, ?, ?)`,
      );
      insert.run("evt_mig_legacy", "mig-legacy-ext", "external", null, 1);
      insert.run("evt_mig_ok", "mig-legacy-ok", "external", "https://example.org/ok", 1);
      insert.run("evt_mig_noreg", "mig-legacy-noreg", "external", "https://example.org/ok2", 0);
      insert.run("evt_mig_open", "mig-open-untouched", "open", null, 0);

      const migration = fs.readFileSync(
        path.join(ROOT, "migrations", "0015_event_external_url_required.sql"),
        "utf8",
      );
      db.exec(migration);

      const rows = db
        .prepare(
          "SELECT slug, registration_mode FROM events WHERE slug LIKE 'mig-%' ORDER BY slug",
        )
        .all();
      assert.deepEqual(
        rows.map((row) => [row.slug, row.registration_mode]),
        [
          ["mig-legacy-ext", "closed"],
          ["mig-legacy-noreg", "open"],
          ["mig-legacy-ok", "external"],
          ["mig-open-untouched", "open"],
        ],
      );
    } finally {
      db.close();
    }
  });
});
