import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { unstable_startWorker } from "wrangler";

const ROOT = process.cwd();
const BUILT_WRANGLER_CONFIG = path.join(ROOT, "dist", "server", "wrangler.json");
const WRANGLER_BIN = path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");

function runWranglerD1(persistDir, args) {
  execFileSync(
    process.execPath,
    [WRANGLER_BIN, "d1", ...args, "--local", "--config", BUILT_WRANGLER_CONFIG, "--persist-to", persistDir],
    {
      cwd: ROOT,
      input: "y\n",
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
}

describe("GeoHive Built Worker + D1 Integration", () => {
  let persistDir;
  let worker;

  before(async () => {
    assert.ok(fs.existsSync(BUILT_WRANGLER_CONFIG), "Run npm run build before integration tests");
    persistDir = fs.mkdtempSync(path.join(os.tmpdir(), "geohive-it-"));
    runWranglerD1(persistDir, ["migrations", "apply", "geohive-db"]);

    // Seed a 1-capacity event to verify atomic waitlist overflow in real D1
    runWranglerD1(persistDir, [
      "execute",
      "geohive-db",
      "--command",
      `INSERT INTO events (id, slug, title, summary, event_type, location_text, is_virtual, starts_at, timezone, registration_mode, capacity, registered_count, published)
       VALUES ('evt_cap1', 'one-seat-lab', 'One Seat Lab', 'Capacity test', 'workshop', 'Online', 1, '2026-12-29T12:00:00.000Z', 'UTC', 'open', 1, 0, 1);`,
    ]);

    worker = await unstable_startWorker({
      config: BUILT_WRANGLER_CONFIG,
      entrypoint: path.join(ROOT, "dist", "server", "entry.mjs"),
      envFiles: [],
      bindings: {
        TICKET_SIGNING_SECRET: { type: "secret_text", value: "integration-test-secret-32-chars-min" },
        DEPLOY_CALLBACK_SECRET: { type: "secret_text", value: "integration-runner-secret-32-chars" },
        BOOTSTRAP_ADMIN_EMAILS: { type: "secret_text", value: "admin@i-gymyouth.org" },
        TURNSTILE_SECRET_KEY: { type: "secret_text", value: "" },
        PUBLIC_TURNSTILE_SITE_KEY: { type: "secret_text", value: "" },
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
        body: JSON.stringify({ fullName, email, countryOrCity: "India" }),
      });

    const r1 = await register("First Learner", "first@example.org");
    assert.equal(r1.status, 201);
    const d1 = await r1.json();
    assert.equal(d1.registration.status, "confirmed");
    assert.ok(d1.registration.passUrl.includes("/events/one-seat-lab/pass?t="));

    const dup = await register("First Learner", "first@example.org");
    assert.equal(dup.status, 409);

    const r2 = await register("Second Learner", "second@example.org");
    assert.equal(r2.status, 201);
    const d2 = await r2.json();
    assert.equal(d2.registration.status, "waitlisted");

    const passUrl = new URL(d1.registration.passUrl);
    const token = passUrl.searchParams.get("t");
    const passPage = await worker.fetch(`http://geohive.local${passUrl.pathname}${passUrl.search}`);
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
  });
});
