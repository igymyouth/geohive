import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createHash } from "node:crypto";

const ROOT = process.cwd();
const TMP_TEST_OUT = path.join(ROOT, ".astro", "test-bundles");

async function loadTsModule(relPath) {
  const outfile = path.join(TMP_TEST_OUT, relPath.replace(/[\\/]/g, "_") + ".mjs");
  await build({
    entryPoints: [path.join(ROOT, relPath)],
    outfile,
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    mainFields: ["module", "main"],
  });
  return import(pathToFileURL(outfile).href);
}

describe("GeoHive Project Structure & Configs", () => {
  it("contains wrangler.jsonc with D1 binding and migrations", () => {
    const raw = fs.readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8");
    const parsed = JSON.parse(raw);
    assert.equal(parsed.name, "geohive");
    assert.equal(parsed.d1_databases?.[0]?.binding, "DB");
    assert.equal(parsed.d1_databases?.[0]?.migrations_dir, "migrations");
    assert.ok(fs.existsSync(path.join(ROOT, "migrations", "0001_initial.sql")));
    assert.ok(fs.existsSync(path.join(ROOT, "migrations", "0002_seed_defaults.sql")));
    assert.ok(fs.existsSync(path.join(ROOT, "migrations", "0006_media_b2.sql")));
    assert.ok(fs.existsSync(path.join(ROOT, "migrations", "0007_cms_pages_members.sql")));
    assert.ok(fs.existsSync(path.join(ROOT, "migrations", "0008_finance_portfolios.sql")));
    assert.ok(fs.existsSync(path.join(ROOT, "migrations", "0012_m5_cms_enrichment.sql")));
    assert.ok(fs.existsSync(path.join(ROOT, "migrations", "0013_geolinks.sql")));
    assert.ok(fs.existsSync(path.join(ROOT, "migrations", "0022_email_oracle_outbox.sql")));
    assert.ok(fs.existsSync(path.join(ROOT, "migrations", "0025_member_onboarding.sql")));
  });

  it("produces built worker output in dist/", () => {
    assert.ok(fs.existsSync(path.join(ROOT, "dist")), "dist/ directory should exist after npm run build");
  });
});

describe("GeoHive Core Libraries", () => {
  let rbac;
  let tickets;
  let emailLib;
  let validation;
  let firestore;
  let firebaseJwt;
  let icsLib;
  let tlmLib;
  let githubLib;
  let b2Lib;
  let membersLib;
  let financeLib;
  let eventsEmailLib;
  let cmsLib;
  let linksLib;
  let qrLib;
  let htmlSanitize;
  let sessionLib;
  let cfPurgeLib;
  let previewLib;
  let dashboardTabsLib;
  let chaptersCsvLib;
  let turnstileLib;
  let dashboardEventsLib;
  let cmsEventsLib;
  let geoMapsLib;
  let mediaServerLib;
  let inviteEmailLib;
  let onboardingLib;
  let firebaseAuthRestLib;

  before(async () => {
    fs.mkdirSync(TMP_TEST_OUT, { recursive: true });
    [rbac, tickets, emailLib, validation, firestore, firebaseJwt, icsLib, tlmLib, githubLib, b2Lib, membersLib, financeLib, eventsEmailLib, cmsLib, linksLib, qrLib, htmlSanitize, sessionLib, cfPurgeLib, previewLib, dashboardTabsLib, chaptersCsvLib, turnstileLib, dashboardEventsLib, cmsEventsLib, geoMapsLib, mediaServerLib, inviteEmailLib, onboardingLib, firebaseAuthRestLib] = await Promise.all([
      loadTsModule("src/lib/rbac.ts"),
      loadTsModule("src/lib/tickets.ts"),
      loadTsModule("src/lib/email.ts"),
      loadTsModule("src/lib/validation.ts"),
      loadTsModule("src/lib/firestore.ts"),
      loadTsModule("src/lib/firebase-jwt.ts"),
      loadTsModule("src/lib/ics.ts"),
      loadTsModule("src/lib/tlm.ts"),
      loadTsModule("src/lib/github.ts"),
      loadTsModule("src/lib/b2.ts"),
      loadTsModule("src/lib/members.ts"),
      loadTsModule("src/lib/finance.ts"),
      loadTsModule("src/lib/events-email.ts"),
      loadTsModule("src/lib/cms.ts"),
      loadTsModule("src/lib/links.ts"),
      loadTsModule("src/lib/qr.ts"),
      loadTsModule("src/lib/html-sanitize.ts"),
      loadTsModule("src/lib/session.ts"),
      loadTsModule("src/lib/cf-purge.ts"),
      loadTsModule("src/lib/preview.ts"),
      loadTsModule("src/lib/dashboard-tabs.ts"),
      loadTsModule("src/lib/chapters-csv.ts"),
      loadTsModule("src/lib/turnstile.ts"),
      loadTsModule("src/lib/dashboard-events.ts"),
      loadTsModule("src/lib/cms-events.ts"),
      loadTsModule("src/lib/geo-maps.ts"),
      loadTsModule("src/lib/media-server.ts"),
      loadTsModule("src/lib/invite-email.ts"),
      loadTsModule("src/lib/onboarding.ts"),
      loadTsModule("src/lib/firebase-auth-rest.ts"),
    ]);
  });

  after(() => {
    fs.rmSync(TMP_TEST_OUT, { recursive: true, force: true });
  });

  it("enforces RBAC policies for core_admin, chapter_coordinator, member, and suspended users", () => {
    const core = { id: "1", email: "a@x.org", displayName: "A", role: "core_admin", chapterCode: null, status: "active" };
    const coordIn = { id: "2", email: "b@x.org", displayName: "B", role: "chapter_coordinator", chapterCode: "in", status: "active" };
    const member = { id: "3", email: "c@x.org", displayName: "C", role: "member", chapterCode: "in", status: "active" };
    const suspended = { ...core, status: "suspended" };

    assert.equal(rbac.canManageUsers(core), true);
    assert.equal(rbac.canManageUsers(coordIn), false);
    assert.equal(rbac.canManageConfigs(core), true);
    assert.equal(rbac.canManageConfigs(coordIn), false);

    assert.equal(rbac.canManageEvent(core, "ca"), true);
    assert.equal(rbac.canManageEvent(coordIn, "in"), true);
    assert.equal(rbac.canManageEvent(coordIn, "ca"), false);
    assert.equal(rbac.canManageEvent(coordIn, null), false);
    assert.equal(rbac.canManageEvent(member, "in"), false);
    assert.equal(rbac.canManageEvent(suspended, "in"), false);

    // Global Media Admin (0021): media scope everywhere, no chapter lock, no Core Admin needed.
    const mediaAdmin = { id: "4", email: "d@x.org", displayName: "D", role: "media_admin", chapterCode: null, status: "active" };
    assert.equal(rbac.isGlobalMediaAdmin(mediaAdmin), true);
    assert.equal(rbac.isGlobalMediaAdmin(core), true);
    assert.equal(rbac.isGlobalMediaAdmin(coordIn), false);
    assert.equal(rbac.isGlobalMediaAdmin(member), false);
    assert.equal(rbac.isGlobalMediaAdmin({ ...mediaAdmin, status: "suspended" }), false);
    const globalUpload = mediaServerLib.validateUploadParams(mediaAdmin, {
      filename: "Hero.PNG",
      contentType: "image/png",
      visibility: "public",
      chapterCode: null,
      bytes: 10,
      maxBytes: 1000,
    });
    assert.equal(globalUpload.ok, true);
    assert.equal(globalUpload.chapterCode, null);
    assert.ok(globalUpload.objectKey.startsWith("public/global/"));
    const chapterUpload = mediaServerLib.validateUploadParams(mediaAdmin, {
      filename: "fall.jpg",
      contentType: "image/jpeg",
      visibility: "public",
      chapterCode: "ca",
      bytes: 10,
      maxBytes: 1000,
    });
    assert.equal(chapterUpload.ok, true);
    assert.equal(chapterUpload.chapterCode, "ca");
    assert.ok(chapterUpload.objectKey.startsWith("public/ca/"));
    assert.equal(
      mediaServerLib.validateUploadParams(member, {
        filename: "x.png", contentType: "image/png", visibility: "public", chapterCode: "in", bytes: 1, maxBytes: 1000,
      }).ok,
      false,
    );
    assert.equal(mediaServerLib.canUserManageAsset(mediaAdmin, "ca"), true);
    assert.equal(mediaServerLib.canUserManageAsset(mediaAdmin, null), true);
    assert.equal(mediaServerLib.canUserManageAsset(member, "in"), false);

    assert.equal(rbac.canDispatchDeploy(coordIn, "chapter"), true);
    assert.equal(rbac.canDispatchDeploy(coordIn, "global"), false);
    assert.equal(rbac.canDispatchDeploy(core, "global"), true);

    // Email Oracle: queueing mail is off by default except for Core Admins;
    // approving queued mail is Core-Admin-only even if `email` is granted.
    assert.equal(rbac.canRequestEmail(core), true);
    assert.equal(rbac.canRequestEmail(coordIn), false);
    assert.equal(rbac.canRequestEmail(member), false);
    assert.equal(rbac.canRequestEmail({ ...member, capabilities: { email: true } }), true);
    assert.equal(rbac.buildFullRoleCapabilities({}, "core_admin").email, true);
    assert.equal(rbac.buildFullRoleCapabilities({}, "chapter_coordinator").email, false);
    assert.equal(rbac.buildFullRoleCapabilities({}, "member").email, false);
    assert.equal(rbac.buildFullRoleCapabilities({ email: true }, "member").email, true);
    assert.equal(rbac.canApproveEmail(core), true);
    assert.equal(rbac.canApproveEmail(coordIn), false);
    assert.equal(rbac.canApproveEmail({ ...member, capabilities: { email: true } }), false);
    assert.equal(rbac.canApproveEmail(suspended), false);
  });

  it("caps role grants at the actor base role and capabilities (anti-escalation)", () => {
    const coreAdmin = {
      id: "1", email: "a@x.org", displayName: "A", role: "core_admin",
      baseRole: "core_admin", chapterCode: null, status: "active",
    };
    const steward = {
      id: "2", email: "s@x.org", displayName: "S", role: "role_steward",
      baseRole: "chapter_coordinator", chapterCode: "in", status: "active",
    };
    const stewardCaps = {
      events: true, cms: false, tlm: true, media: false, configs: false,
      deploys: false, applications: false, expenses: false, roles: true,
      email: false, profile: true, links: true,
    };

    assert.equal(rbac.roleBaseRank("core_admin"), 3);
    assert.equal(rbac.roleBaseRank("chapter_coordinator"), 2);
    assert.equal(rbac.roleBaseRank("member"), 1);
    assert.equal(rbac.roleBaseRank("unknown"), 0);
    assert.equal(rbac.roleBaseRank(null), 0);

    // Core Admins are exempt from the ceiling.
    assert.equal(rbac.grantExceedsActor(coreAdmin, stewardCaps, "core_admin", { configs: true }), false);
    // Steward (coordinator base) cannot mint/assign core_admin-base roles.
    assert.equal(rbac.grantExceedsActor(steward, stewardCaps, "core_admin", { roles: true }), true);
    // At-or-below base with held capabilities is allowed.
    assert.equal(
      rbac.grantExceedsActor(steward, stewardCaps, "chapter_coordinator", { events: true, roles: true }),
      false,
    );
    assert.equal(rbac.grantExceedsActor(steward, stewardCaps, "member", { profile: true }), false);
    // Capabilities the actor does not hold cannot be granted at any base.
    assert.equal(rbac.grantExceedsActor(steward, stewardCaps, "member", { configs: true }), true);
    assert.equal(rbac.capabilitiesExceedActor(stewardCaps, { cms: true }), true);
    // `expenses` template flag alone grants nothing (needs a portfolio grant).
    assert.equal(rbac.grantExceedsActor(steward, stewardCaps, "member", { expenses: true }), false);
  });

  it("signs, verifies, and rejects tampered or expired event ticket tokens", async () => {
    const secret = "test-secret-minimum-32-characters-long";
    const token = await tickets.createTicketToken(
      { regId: "reg_1", eventId: "evt_1", ticketCode: "GH-12345678" },
      secret,
      120,
    );
    const verified = await tickets.verifyTicketToken(token, secret);
    assert.equal(verified?.regId, "reg_1");
    assert.equal(verified?.ticketCode, "GH-12345678");

    const tampered = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
    assert.equal(await tickets.verifyTicketToken(tampered, secret), null);

    const expired = await tickets.createTicketToken(
      { regId: "reg_1", eventId: "evt_1", ticketCode: "GH-12345678" },
      secret,
      -10,
    );
    assert.equal(await tickets.verifyTicketToken(expired, secret), null);
  });

  it("validates slugs, emails, chapters, and escapes markdown HTML safely", () => {
    assert.equal(validation.normalizeSlug("  I-GYM 2026: Townhall! "), "i-gym-2026-townhall");
    assert.equal(validation.isValidEmail("user@example.org"), true);
    assert.equal(validation.isValidEmail("bad-email"), false);
    assert.equal(validation.normalizeChapterCode(" IN "), "in");
    assert.equal(validation.normalizeChapterCode("india"), null);

    const html = validation.formatSimpleMarkdown("## Hello <script>alert(1)</script>\n- Item 1");
    const seeded = validation.formatSimpleMarkdown("Intro text.\\n\\n- One\\n- Two");
    assert.ok(!seeded.includes("\\n"), "literal \\n must not reach the page");
    assert.ok(seeded.includes("<li>One</li>") && seeded.includes("<li>Two</li>"));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("<ul>\n<li>Item 1</li>\n</ul>"));
  });

  it("renders full safe markdown: inline formatting, links, lists, tables, code", () => {
    const md = [
      "# Top",
      "",
      "Para **bold** *italic* ***both*** `co<de` ~~gone~~ snake_case_plain",
      "[site](https://example.com/path \"Title\") ![rock](https://example.com/r.jpg)",
      "<https://example.org> and www.example.net/x.",
      "",
      "1. first",
      "2. second",
      "",
      "- [x] done",
      "- [ ] open",
      "",
      "> quoted **text**",
      "",
      "| A | B |",
      "|---|---:|",
      "| 1 | 2 |",
      "",
      "```js",
      "const x = \"<b>\";",
      "```",
    ].join("\n");
    const html = validation.formatSimpleMarkdown(md);
    assert.ok(html.includes("<h2>Top</h2>"));
    assert.ok(html.includes("<strong>bold</strong>"));
    assert.ok(html.includes("<em>italic</em>"));
    assert.ok(html.includes("<strong><em>both</em></strong>"));
    assert.ok(html.includes("<code>co&lt;de</code>"));
    assert.ok(html.includes("<del>gone</del>"));
    assert.ok(html.includes("snake_case_plain"));
    assert.ok(
      html.includes(
        '<a href="https://example.com/path" title="Title" target="_blank" rel="noopener noreferrer">site</a>',
      ),
    );
    assert.ok(html.includes('<img src="https://example.com/r.jpg" alt="rock" loading="lazy">'));
    assert.ok(html.includes('href="https://example.org/"'));
    assert.ok(html.includes('href="https://www.example.net/x"'));
    assert.ok(html.includes("<ol>\n<li>first</li>\n<li>second</li>\n</ol>"));
    assert.ok(html.includes('<li><input type="checkbox" disabled checked> done</li>'));
    assert.ok(html.includes('<li><input type="checkbox" disabled> open</li>'));
    assert.ok(html.includes("<blockquote>"));
    assert.ok(html.includes("<strong>text</strong>"));
    assert.ok(html.includes("<th>A</th>"));
    assert.ok(html.includes('<th style="text-align:right">B</th>'));
    assert.ok(html.includes('<td style="text-align:right">2</td>'));
    assert.ok(
      html.includes('<pre><code class="language-js">const x = &quot;&lt;b&gt;&quot;;\n</code></pre>'),
    );
  });

  it("keeps hostile markdown inert: raw HTML, javascript: and onerror payloads stay text", () => {
    const md =
      '<script>alert(1)</script>\n\n<img src=x onerror=alert(2)>\n\n[click](javascript:alert(3))\n\n![x](javascript:alert(4))\n\n**<img src=x onerror=alert(5)>**';
    const html = validation.formatSimpleMarkdown(md);
    assert.ok(!html.includes("<script>"));
    assert.ok(!html.includes("<img src=x"));
    assert.ok(!/href="javascript:/i.test(html));
    assert.ok(!/src="javascript:/i.test(html));
    assert.ok(!html.includes("onerror=alert(5)>**") || html.includes("&lt;img"));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(html.includes("[click](javascript:alert(3))"));
  });

  it("routes email providers cleanly and fails over from Gmail to Brevo", async () => {
    assert.deepEqual(emailLib.resolveProviderOrder("auto", "transactional"), ["gmail", "brevo", "resend"]);
    assert.deepEqual(emailLib.resolveProviderOrder("auto", "broadcast"), ["brevo", "resend"]);
    // Broadcasts strip Gmail even when EMAIL_PROVIDER explicitly prefers it.
    assert.deepEqual(emailLib.resolveProviderOrder("gmail", "broadcast"), ["brevo", "resend"]);
    assert.deepEqual(emailLib.resolveProviderOrder("brevo", "broadcast"), ["brevo", "resend"]);
    assert.deepEqual(emailLib.resolveProviderOrder("resend", "broadcast"), ["resend", "brevo"]);
    assert.deepEqual(emailLib.resolveProviderOrder("gmail", "transactional"), ["gmail", "brevo", "resend"]);

    const rawMime = emailLib.buildRawGmailMimeMessage({
      fromName: "I-GYM GeoHive",
      fromAddress: "igymyouth@gmail.com",
      to: "student@example.org",
      subject: "Confirmation — GeoHive",
      text: "Hello",
      html: "<p>Hello</p>",
    });
    assert.ok(rawMime.length > 20);
    assert.ok(!rawMime.includes("+") && !rawMime.includes("/"));

    assert.equal(emailLib.formatEmailSubject("events", "Workshop"), "[GeoHive · Events] Workshop");
    assert.equal(emailLib.formatEmailSubject("events-broadcast", "Reminder"), "[GeoHive · Events Broadcast] Reminder");
    assert.equal(emailLib.formatEmailSubject("applications", "New"), "[GeoHive · Applications] New");
    assert.equal(emailLib.formatEmailSubject("tlm", "Quiz"), "[GeoHive · TLM] Quiz");
    assert.equal(emailLib.formatEmailSubject("transactional", "Reset"), "[GeoHive · Transactional] Reset");
    assert.equal(emailLib.formatEmailSubject("keepalive", "Heartbeat"), "[GeoHive · Keepalive] Heartbeat");
    assert.equal(emailLib.formatEmailSubject("invites", "Welcome"), "[GeoHive · Invites] Welcome");
    assert.equal(emailLib.formatEmailSubject("events", "[GeoHive · Events] Workshop"), "[GeoHive · Events] Workshop");

    const originalFetch = globalThis.fetch;
    let brevoPayload = null;
    globalThis.fetch = async (url, init) => {
      const target = String(url);
      if (target.includes("oauth2.googleapis.com")) {
        return new Response("invalid_grant", { status: 400 });
      }
      if (target.includes("api.brevo.com")) {
        brevoPayload = JSON.parse(String(init?.body ?? "{}"));
        return new Response(JSON.stringify({ messageId: "<brevo-123>" }), { status: 201 });
      }
      throw new Error(`Unexpected URL: ${target}`);
    };

    try {
      const res = await emailLib.sendEmail(
        {
          EMAIL_PROVIDER: "auto",
          GMAIL_CLIENT_ID: "cid",
          GMAIL_CLIENT_SECRET: "csec",
          GMAIL_REFRESH_TOKEN: "rtok",
          BREVO_API_KEY: "bkey",
        },
        {
          to: "student@example.org",
          subject: "Test",
          text: "Hi",
          html: "<p>Hi</p>",
        },
        "transactional",
      );
      assert.equal(res.ok, true);
      assert.equal(res.provider, "brevo");
      assert.equal(res.messageId, "<brevo-123>");
      assert.equal(res.attempts.length, 2);
      assert.equal(res.attempts[0].ok, false);
      assert.equal(res.attempts[1].ok, true);
      assert.equal(brevoPayload?.sender?.email, "geohive@i-gymyouth.org");
      assert.equal(brevoPayload?.subject, "[GeoHive · Transactional] Test");

      // Multi-provider keepalive hits Gmail, Brevo, and Resend independently
      const seenSubjects = [];
      globalThis.fetch = async (url, init) => {
        const target = String(url);
        if (target.includes("oauth2.googleapis.com")) {
          return new Response(JSON.stringify({ access_token: "atok" }), { status: 200 });
        }
        if (target.includes("gmail.googleapis.com")) {
          return new Response(JSON.stringify({ id: "gmail-ka-1" }), { status: 200 });
        }
        if (target.includes("api.brevo.com")) {
          const p = JSON.parse(String(init?.body ?? "{}"));
          seenSubjects.push(p.subject);
          return new Response(JSON.stringify({ messageId: "<brevo-ka-1>" }), { status: 201 });
        }
        if (target.includes("api.resend.com")) {
          const p = JSON.parse(String(init?.body ?? "{}"));
          seenSubjects.push(p.subject);
          return new Response(JSON.stringify({ id: "resend-ka-1" }), { status: 200 });
        }
        throw new Error(`Unexpected URL: ${target}`);
      };

      const ka = await emailLib.sendProviderKeepalives({
        GMAIL_CLIENT_ID: "cid",
        GMAIL_CLIENT_SECRET: "csec",
        GMAIL_REFRESH_TOKEN: "rtok",
        BREVO_API_KEY: "bkey",
        RESEND_API_KEY: "",
      });
      assert.equal(ka.to, "igymyouth@gmail.com");
      assert.equal(ka.configuredCount, 2);
      assert.equal(ka.succeededCount, 2);
      assert.equal(ka.failedCount, 0);
      assert.equal(ka.results.length, 3);
      assert.equal(ka.results[0].ok, true);
      assert.equal(ka.results[1].ok, true);
      assert.equal(ka.results[2].skipped, true);
      assert.ok(seenSubjects.some((s) => s.startsWith("[GeoHive · Keepalive] BREVO")));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("builds roster invite and role-change emails with the login link and role", () => {
    const invite = inviteEmailLib.buildInviteEmail({
      origin: "https://geohive.example.org/",
      kind: "invite",
      recipientName: "Asha <script>alert(1)</script>",
      recipientEmail: "asha@example.org",
      roleLabel: "Chapter Coordinator",
      roleSlug: "chapter_coordinator",
      chapterCode: "in",
    });
    assert.equal(invite.subject, "You're invited to I-GYM GeoHive");
    assert.ok(invite.text.includes("https://geohive.example.org/login"));
    assert.ok(invite.text.includes("Chapter Coordinator (IN)"));
    assert.ok(!invite.html.includes("<script>alert(1)</script>"));
    assert.ok(invite.html.includes("&lt;script&gt;"));

    const roleChange = inviteEmailLib.buildInviteEmail({
      origin: "https://geohive.example.org",
      kind: "role_change",
      recipientName: "Asha",
      recipientEmail: "asha@example.org",
      roleLabel: "Core Admin",
      roleSlug: "core_admin",
      chapterCode: null,
      previousRoleLabel: "Member",
    });
    assert.equal(roleChange.subject, "Your I-GYM GeoHive role changed");
    assert.ok(roleChange.text.includes("from Member to Core Admin"));
    assert.ok(roleChange.text.includes("https://geohive.example.org/login"));
  });

  it("suggests Google onboarding for Gmail addresses and extracts sheet emails", () => {
    assert.equal(onboardingLib.suggestOnboardingMethod("Asha@Gmail.com"), "google");
    assert.equal(onboardingLib.suggestOnboardingMethod("asha@googlemail.com"), "google");
    assert.equal(onboardingLib.suggestOnboardingMethod("  Asha@GoogleMail.COM "), "google");
    assert.equal(onboardingLib.suggestOnboardingMethod("asha@iiserpune.ac.in"), "password");
    // Look-alike / subdomain / suffix tricks are not Google consumer domains.
    assert.equal(onboardingLib.suggestOnboardingMethod("asha@sub.gmail.com"), "password");
    assert.equal(onboardingLib.suggestOnboardingMethod("asha@notgmail.com"), "password");
    assert.equal(onboardingLib.suggestOnboardingMethod("asha@gmail.com.evil.example"), "password");
    assert.equal(onboardingLib.suggestOnboardingMethod(""), "password");
    assert.equal(onboardingLib.extractEmailFromContact("Asha <asha.k@example.org> (lead)"), "asha.k@example.org");
    assert.equal(onboardingLib.extractEmailFromContact("+91 98200 00000"), "");
    assert.equal(onboardingLib.extractEmailFromContact(""), "");
  });

  it("onboarding form re-suggests the method when the inline email is edited", () => {
    // No DOM/component harness exists, so pin the form wiring directly: the
    // inline email edit must refresh the method draft from the new domain,
    // otherwise a typed-in Gmail address keeps the blank-contact default
    // ("password") loaded at page load and the send API honors it.
    const panel = fs.readFileSync(path.join(ROOT, "src/components/OnboardingPanel.tsx"), "utf8");
    assert.match(panel, /import \{[^}]*suggestOnboardingMethod[^}]*\} from "\.\.\/lib\/onboarding";/s);
    assert.match(
      panel,
      /setMethodDrafts\(\(prev\)\s*=>\s*\(\{[\s\S]*?\[p\.id\]:\s*suggestOnboardingMethod\(e\.target\.value\)/,
    );
  });

  it("onboarding chapter dropdown offers a global (all-chapters) scope", () => {
    assert.equal(onboardingLib.ONBOARDING_GLOBAL_SCOPE, "global");
    assert.equal(onboardingLib.isOnboardingGlobalScope("global"), true);
    assert.equal(onboardingLib.isOnboardingGlobalScope(" GLOBAL "), true);
    assert.equal(onboardingLib.isOnboardingGlobalScope("in"), false);
    assert.equal(onboardingLib.isOnboardingGlobalScope(""), false);
    assert.equal(onboardingLib.isOnboardingGlobalScope(null), false);
    assert.equal(onboardingLib.isOnboardingGlobalScope(undefined), false);
    // No DOM harness: pin the dropdown wiring (all-scope users only).
    const panel = fs.readFileSync(path.join(ROOT, "src/components/OnboardingPanel.tsx"), "utf8");
    assert.match(panel, /import \{[^}]*ONBOARDING_GLOBAL_SCOPE[^}]*\} from "\.\.\/lib\/onboarding";/s);
    assert.match(
      panel,
      /\{allChapters && \(\s*<option value=\{ONBOARDING_GLOBAL_SCOPE\}>Global — all chapters<\/option>/,
    );
    assert.match(panel, /const isGlobal = chapterCode === ONBOARDING_GLOBAL_SCOPE;/);
    assert.match(panel, /\{chapterDraft && !isGlobal && \(/);
  });

  it("validates onboarding templates and resolves chapter over global over defaults", () => {
    const parsed = onboardingLib.parseOnboardingTemplates({
      google: { subject: "Welcome {{name}}", body: "Sign in here soon please." },
      password: { subject: "Set up GeoHive", body: "Check your inbox for Firebase mail." },
    });
    assert.equal(parsed.ok, true);

    const short = onboardingLib.parseOnboardingTemplates({
      google: { subject: "Hi", body: "short" },
      password: { subject: "Set up GeoHive", body: "Check your inbox for Firebase mail." },
    });
    assert.equal(short.ok, false);

    const defaultsParsed = onboardingLib.parseOnboardingTemplates(structuredClone(onboardingLib.DEFAULT_ONBOARDING_TEMPLATES));
    assert.equal(defaultsParsed.ok, true);

    const chapterOnly = onboardingLib.resolveOnboardingTemplates({}, {
      google: { subject: "Chapter Google", body: "Chapter Google body text." },
    });
    assert.equal(chapterOnly.sources.google, "chapter");
    assert.equal(chapterOnly.sources.password, "default");
    assert.equal(chapterOnly.templates.google.subject, "Chapter Google");

    const globalOnly = onboardingLib.resolveOnboardingTemplates(
      { password: { subject: "Global Password", body: "Global password body text." } },
      {},
    );
    assert.equal(globalOnly.sources.password, "global");
    assert.equal(globalOnly.sources.google, "default");

    assert.equal(onboardingLib.onboardingConfigKey("IN"), "geohive.onboarding_email.in");
    assert.equal(onboardingLib.ONBOARDING_GLOBAL_CONFIG_KEY, "geohive.onboarding_email");
  });

  it("renders onboarding email placeholders, buttons, and HTML escaping", () => {
    const rendered = onboardingLib.renderOnboardingEmail({
      origin: "https://geohive.example.org/",
      template: {
        subject: "Welcome, {{name}}",
        body: [
          "Hi {{firstName}}, welcome to {{chapterName}}.",
          "Sign in:",
          "{{loginUrl}}",
          "Page: {{publicPageUrl}}",
          "Unknown stays: {{notAPlaceholder}}",
        ].join("\n"),
      },
      vars: {
        name: "Asha <script>alert(1)</script> Sharma",
        firstName: "Asha",
        email: "asha@example.org",
        chapterName: "India",
        chapterCode: "in",
        roleTitle: "Youth Leader",
        role: "Member",
        loginUrl: "https://geohive.example.org/login",
        publicPageUrl: "https://i-gymyouth.org/members/in-asha-sharma",
        senderName: "India Lead",
        senderEmail: "coord@i-gymyouth.org",
      },
    });
    assert.equal(rendered.subject, "Welcome, Asha <script>alert(1)</script> Sharma");
    assert.ok(rendered.text.includes("Hi Asha, welcome to India."));
    assert.ok(rendered.text.includes("{{notAPlaceholder}}"), "unknown placeholders stay visible");
    assert.ok(rendered.text.includes("Privacy Policy: https://geohive.example.org/privacy"));
    assert.ok(!rendered.html.includes("<script>alert(1)</script>"));
    assert.ok(rendered.html.includes("&lt;script&gt;"));
    assert.ok(rendered.html.includes("Sign in to GeoHive"));
    assert.ok(rendered.html.includes("https://i-gymyouth.org/members/in-asha-sharma"));
  });

  it("creates Firebase Auth users and sends OOB codes over REST (stubbed fetch)", async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return {
        ok: true,
        status: 200,
        json: async () => ({ localId: "fb_uid_1", email: "asha@example.org" }),
      };
    };
    try {
      const created = await firebaseAuthRestLib.createAuthUserByEmail({}, "asha@example.org", "Asha Sharma");
      assert.deepEqual(created, { status: "created", uid: "fb_uid_1" });
      assert.ok(calls[0].url.startsWith("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key="));
      assert.equal(calls[0].body.email, "asha@example.org");
      assert.ok(typeof calls[0].body.password === "string" && calls[0].body.password.length >= 20);

      const oob = await firebaseAuthRestLib.sendAuthOobCode({}, "asha@example.org", "PASSWORD_RESET");
      assert.equal(oob.ok, true);
      assert.ok(calls[1].url.includes("/v1/accounts:sendOobCode"));
      assert.equal(calls[1].body.requestType, "PASSWORD_RESET");
    } finally {
      globalThis.fetch = originalFetch;
    }

    globalThis.fetch = async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: "EMAIL_EXISTS" } }),
    });
    try {
      const exists = await firebaseAuthRestLib.createAuthUserByEmail({}, "asha@example.org", "Asha");
      assert.deepEqual(exists, { status: "exists" });

      globalThis.fetch = async () => ({
        ok: false,
        status: 400,
        json: async () => ({ error: { message: "OPERATION_NOT_ALLOWED" } }),
      });
      const disabled = await firebaseAuthRestLib.createAuthUserByEmail({}, "asha@example.org", "Asha");
      assert.equal(disabled.status, "error");
      assert.ok(disabled.error.includes("not enabled"));

      globalThis.fetch = async () => {
        throw new Error("socket hang up");
      };
      const unreachable = await firebaseAuthRestLib.sendAuthOobCode({}, "asha@example.org", "VERIFY_EMAIL");
      assert.equal(unreachable.ok, false);
      assert.ok(unreachable.error.includes("unreachable"));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("decodes Firestore typed REST fields accurately", () => {
    const decoded = firestore.decodeFirestoreFields({
      name: { stringValue: "India" },
      members: { integerValue: "14" },
      active: { booleanValue: true },
      memberList: {
        arrayValue: {
          values: [
            { stringValue: "Asha" },
            { mapValue: { fields: { name: { stringValue: "Rohan" } } } },
          ],
        },
      },
    });
    assert.deepEqual(decoded, {
      name: "India",
      members: 14,
      active: true,
      memberList: ["Asha", { name: "Rohan" }],
    });
  });

  it("verifies RS256 Firebase ID tokens via WebCrypto and rejects expired tokens", async () => {
    const kp = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const pubJwk = await crypto.subtle.exportKey("jwk", kp.publicKey);
    pubJwk.kid = "test-kid-1";
    pubJwk.alg = "RS256";

    const enc = new TextEncoder();
    const b64u = (u8) =>
      Buffer.from(u8).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

    const signJwt = async (payloadObj) => {
      const h = b64u(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test-kid-1" })));
      const p = b64u(enc.encode(JSON.stringify(payloadObj)));
      const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, enc.encode(`${h}.${p}`));
      return `${h}.${p}.${b64u(new Uint8Array(sig))}`;
    };

    const now = Math.floor(Date.now() / 1000);
    const validJwt = await signJwt({
      aud: "igym-geohive",
      iss: "https://securetoken.google.com/igym-geohive",
      sub: "uid_123",
      iat: now - 10,
      exp: now + 3600,
      email: "Admin@IGYM.org",
      email_verified: true,
      name: "Test Admin",
      firebase: { sign_in_provider: "google.com" },
    });

    const claims = await firebaseJwt.verifyFirebaseIdToken(validJwt, "igym-geohive", [pubJwk]);
    assert.equal(claims.uid, "uid_123");
    assert.equal(claims.email, "admin@igym.org");
    assert.equal(claims.emailVerified, true);
    assert.equal(claims.signInProvider, "google.com");

    const expiredJwt = await signJwt({
      aud: "igym-geohive",
      iss: "https://securetoken.google.com/igym-geohive",
      sub: "uid_123",
      iat: now - 4000,
      exp: now - 10,
      email: "admin@igym.org",
      email_verified: true,
    });
    await assert.rejects(() => firebaseJwt.verifyFirebaseIdToken(expiredJwt, "igym-geohive", [pubJwk]), /expired/);
  });

  it("formats RFC 5545 ICS feeds with escaped text and folded lines", () => {
    const ics = icsLib.buildCalendarIcs(
      [
        {
          id: "evt_test",
          slug: "field-workshop",
          title: "Field, Workshop; Part 1",
          summary: "Line 1\nLine 2 with extra long description text to exercise RFC 5545 75-octet folding behavior cleanly",
          description_md: "",
          event_type: "workshop",
          chapter_code: "in",
          location_text: "Bengaluru, India",
          is_virtual: 0,
          starts_at: "2026-12-20T14:00:00.000Z",
          ends_at: "2026-12-20T16:00:00.000Z",
          timezone: "UTC",
          registration_mode: "open",
          external_url: null,
          capacity: 50,
          registered_count: 1,
          published: 1,
          created_by: null,
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-01T00:00:00.000Z",
        },
      ],
      "https://geohive.i-gymyouth.org",
    );
    // Byte-aware folding: every physical line must be <= 75 octets and no
    // multi-byte character may be split across a fold.
    const folded = icsLib.foldIcsLine(`SUMMARY:${"é".repeat(60)}${"🌋".repeat(20)}`);
    for (const physicalLine of folded.split("\r\n")) {
      assert.ok(Buffer.byteLength(physicalLine, "utf8") <= 75, physicalLine);
      assert.ok(!physicalLine.includes("�"), physicalLine);
    }

    assert.ok(ics.includes("BEGIN:VCALENDAR"));
    assert.ok(ics.includes("SUMMARY:Field\\, Workshop\\; Part 1"));
    assert.ok(ics.includes("DTSTART:20261220T140000Z"));
    assert.ok(ics.includes("DTEND:20261220T160000Z"));
    assert.ok(ics.includes("\r\n "));
    assert.ok(ics.includes("END:VCALENDAR"));
  });

  it("enforces fine-grained TLM access, drip release, and quiz grading", () => {
    const col = {
      id: "tlm_1",
      slug: "field-pack",
      title: "Field Pack",
      summary: "",
      description_md: "",
      visibility: "private",
      chapter_code: "in",
      event_id: "evt_1",
      published: 1,
      created_by: null,
      created_at: "",
      updated_at: "",
    };
    const grants = [
      {
        id: "grt_1",
        collection_id: "tlm_1",
        subject_type: "event",
        subject_value: "evt_1",
        min_reg_status: "checked_in",
        expires_at: null,
        created_at: "",
      },
    ];

    assert.equal(tlmLib.canAccessTlmCollection(col, grants, { kind: "public" }), false);
    assert.equal(
      tlmLib.canAccessTlmCollection(col, grants, {
        kind: "participant",
        registrationId: "r1",
        eventId: "evt_1",
        status: "confirmed",
      }),
      false,
    );
    assert.equal(
      tlmLib.canAccessTlmCollection(col, grants, {
        kind: "participant",
        registrationId: "r1",
        eventId: "evt_1",
        status: "checked_in",
      }),
      true,
    );

    const quizJson = JSON.stringify([
      { prompt: "Q1", options: ["A", "B"], correctIndex: 1 },
      { prompt: "Q2", options: ["X", "Y"], correctIndex: 0 },
    ]);
    const sanitized = tlmLib.sanitizeQuizForLearner(quizJson);
    assert.equal("correctIndex" in sanitized[0], false);
    const graded = tlmLib.gradeTlmQuiz(quizJson, [1, 1]);
    assert.deepEqual(graded, { score: 50, correctCount: 1, totalQuestions: 2 });

    assert.equal(
      tlmLib.isTlmItemReleased({ published: 1, release_at: "2099-01-01T00:00:00Z" }, Date.parse("2026-12-07T00:00:00Z")),
      false,
    );
    // Unparseable stored release dates fail closed.
    assert.equal(tlmLib.isTlmItemReleased({ published: 1, release_at: "not-a-date" }), false);
  });

  it("verifies runner tokens", async () => {
    const reqOk = new Request("https://geohive.i-gymyouth.org/api/deploy/callback", {
      headers: { authorization: "Bearer runner-secret-123456" },
    });
    const reqBad = new Request("https://geohive.i-gymyouth.org/api/deploy/callback", {
      headers: { authorization: "Bearer wrong" },
    });
    assert.equal(await githubLib.verifyRunnerSecret(reqOk, { DEPLOY_CALLBACK_SECRET: "runner-secret-123456" }), true);
    assert.equal(await githubLib.verifyRunnerSecret(reqBad, { DEPLOY_CALLBACK_SECRET: "runner-secret-123456" }), false);

    // Scoped tokens: a scope matches only its own token. The legacy shared
    // fallback was removed after prod provisioning (2026-12-12).
    const reqScoped = new Request("https://geohive.i-gymyouth.org/api/email/keepalive", {
      headers: { authorization: "Bearer keepalive-secret-9999" },
    });
    const scopedEnv = {
      DEPLOY_CALLBACK_SECRET: "runner-secret-123456",
      KEEPALIVE_TOKEN: "keepalive-secret-9999",
    };
    assert.equal(await githubLib.verifyRunnerSecret(reqScoped, scopedEnv, "KEEPALIVE_TOKEN"), true);
    assert.equal(await githubLib.verifyRunnerSecret(reqOk, scopedEnv, "KEEPALIVE_TOKEN"), false);
    assert.equal(
      await githubLib.verifyRunnerSecret(reqOk, { DEPLOY_CALLBACK_SECRET: "runner-secret-123456" }, "KEEPALIVE_TOKEN"),
      false,
    );
  });

  it("debounces, dedupes, and chunks cache purges, and no-ops without config", async () => {
    const calls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    };
    try {
      const env = { CF_PURGE_API_TOKEN: "purge-token-test", CF_ZONE_ID_IGYMWEB: "zone-igym" };
      cfPurgeLib.queueCachePurge(env, "igymweb", cfPurgeLib.igymwebChapterPurgeUrls("ca"));
      cfPurgeLib.queueCachePurge(env, "igymweb", cfPurgeLib.igymwebChapterPurgeUrls("ca"));
      await cfPurgeLib.flushCachePurgeNow(env);
      assert.equal(calls.length, 1);
      assert.match(calls[0].url, /zones\/zone-igym\/purge_cache/);
      assert.ok(calls[0].body.files.includes("https://i-gymyouth.org/ca"));
      assert.ok(calls[0].body.files.includes("https://i-gymyouth.org/youth-leaders/"));

      calls.length = 0;
      const many = Array.from({ length: 150 }, (_, i) => `https://i-gymyouth.org/p/${i}`);
      cfPurgeLib.queueCachePurge(env, "igymweb", many);
      await cfPurgeLib.flushCachePurgeNow(env);
      assert.deepEqual(calls.map((c) => c.body.files.length), [100, 50]);

      calls.length = 0;
      cfPurgeLib.queueCachePurge({}, "igymweb", ["https://i-gymyouth.org/"]);
      await cfPurgeLib.flushCachePurgeNow({});
      assert.equal(calls.length, 0);

      const gl = cfPurgeLib.geolinksPurgeUrls({ handle: "ca", shortSlug: "join", blogSlug: "hello" });
      assert.ok(gl.includes("https://links.i-gymyouth.org/c/ca"));
      assert.ok(gl.includes("https://links.i-gymyouth.org/qr/join.svg"));
      assert.ok(gl.includes("https://links.i-gymyouth.org/blog/hello/"));
      assert.ok(!gl.some((u) => u.includes("/c/global")));
      assert.deepEqual(cfPurgeLib.geolinksPurgeUrls({ handle: "global" }), [
        "https://links.i-gymyouth.org/",
      ]);
      assert.ok(cfPurgeLib.igymwebEventsPurgeUrls().includes("https://i-gymyouth.org/events/past"));
      assert.ok(
        cfPurgeLib.igymwebEventsPurgeUrls("igym-2026", "in").includes("https://i-gymyouth.org/events/past/igym-2026/"),
      );
      assert.deepEqual(cfPurgeLib.igymwebPagePurgeUrls("Bad Slug!"), []);
      assert.ok(cfPurgeLib.igymwebDirectoryPurgeUrls().includes("https://i-gymyouth.org/youth-leaders"));

      // Member slug rename: roster + chapter surfaces purge, plus both the
      // new and previous /members/<slug> pages (previous only when it differs).
      const renamed = cfPurgeLib.igymwebMemberPurgeUrls({
        chapterCode: "in",
        slug: "in-new-handle",
        previousSlug: "in-old-handle",
      });
      assert.ok(renamed.includes("https://i-gymyouth.org/youth-leaders"));
      assert.ok(renamed.includes("https://i-gymyouth.org/youth-leaders/"));
      assert.ok(renamed.includes("https://i-gymyouth.org/in"));
      assert.ok(renamed.includes("https://i-gymyouth.org/"));
      assert.ok(renamed.includes("https://i-gymyouth.org/members/in-new-handle"));
      assert.ok(renamed.includes("https://i-gymyouth.org/members/in-old-handle/"));
      assert.equal(renamed.filter((u) => u.includes("/members/in-new-handle")).length, 2);
      const unchanged = cfPurgeLib.igymwebMemberPurgeUrls({
        chapterCode: "in",
        slug: "in-same",
        previousSlug: "in-same",
      });
      assert.equal(unchanged.filter((u) => u.includes("/members/")).length, 2);
      const noChapter = cfPurgeLib.igymwebMemberPurgeUrls({ slug: "in-solo" });
      assert.deepEqual(noChapter, [
        "https://i-gymyouth.org/members/in-solo",
        "https://i-gymyouth.org/members/in-solo/",
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("mints and verifies scoped draft-preview tokens", async () => {
    const env = { PREVIEW_SIGNING_SECRET: "preview-secret-at-least-16-chars" };
    const token = await previewLib.createPreviewToken(env, "about");
    assert.ok(typeof token === "string" && token.length > 20);
    const claims = await previewLib.verifyPreviewToken(env, token, "about");
    assert.equal(claims?.slug, "about");
    assert.equal(claims?.kind, "preview");
    assert.equal(await previewLib.verifyPreviewToken(env, token, "home"), null);
    assert.equal(await previewLib.verifyPreviewToken(env, `${token.slice(0, -3)}xyz`, "about"), null);
    assert.equal(await previewLib.verifyPreviewToken({ PREVIEW_SIGNING_SECRET: "short" }, token, "about"), null);
    assert.equal(await previewLib.createPreviewToken({ PREVIEW_SIGNING_SECRET: "short" }, "about"), null);
    assert.equal(await previewLib.createPreviewToken({}, "about"), null);
  });

  it("pins the html-sanitize mirror hash (must match igymweb's copy)", () => {
    const raw = fs.readFileSync(path.join(ROOT, "src/lib/html-sanitize.ts"), "utf8").replace(/\r\n/g, "\n");
    const hash = createHash("sha256").update(raw).digest("hex");
    assert.equal(hash, "d94792a95ea57213ada01152eb763ea3b094925bba0b88544cd69d7a7118f535");
  });

  it("derives dashboard tabs from capabilities (extracted logic)", () => {
    const admin = { id: "1", email: "a@x.org", displayName: "A", role: "core_admin", chapterCode: null, status: "active" };
    const member = { id: "2", email: "m@x.org", displayName: "M", role: "member", chapterCode: "in", status: "active" };
    const coord = { id: "3", email: "c@x.org", displayName: "C", role: "chapter_coordinator", chapterCode: "in", status: "active" };
    const allCaps = {
      events: true, cms: true, links: true, tlm: true, media: true, expenses: true,
      profile: true, configs: true, deploys: true, applications: true, roles: true, email: true,
    };
    assert.deepEqual(
      dashboardTabsLib.visibleTabsForUser(admin, allCaps).map(([k]) => k),
      ["reviews", "chapters", "events", "geomaps", "links", "tlm", "media", "expenses", "deploys", "igymweb", "configs", "users", "emails", "profile", "outreach"],
    );
    // Email Oracle tab is Core-Admin-only even with the email capability on.
    assert.deepEqual(
      dashboardTabsLib.visibleTabsForUser(member, { profile: true, email: true }).map(([k]) => k),
      ["profile", "outreach"],
    );
    assert.deepEqual(
      dashboardTabsLib.visibleTabsForUser(member, { profile: true }).map(([k]) => k),
      ["profile", "outreach"],
    );
    // TLM tab requires manage-any-event: a plain member with only the tlm
    // flag sees no TLM tab; a coordinator does.
    assert.deepEqual(
      dashboardTabsLib.visibleTabsForUser(member, { tlm: true, profile: true }).map(([k]) => k),
      ["profile", "outreach"],
    );
    assert.deepEqual(
      dashboardTabsLib.visibleTabsForUser(coord, { tlm: true, profile: true }).map(([k]) => k),
      ["tlm", "profile", "outreach"],
    );
    assert.equal(dashboardTabsLib.canManageAnyEvent(member, {}), false);
    assert.equal(dashboardTabsLib.canManageAnyEvent(member, { cms: true }), true);
  });

  it("parses bulk member lines and builds the members CSV (extracted logic)", () => {
    assert.deepEqual(chaptersCsvLib.parseBulkMemberLine("in, Aarav Sharma, Chapter Lead, a@x.org, IISER, true", ""), {
      chapterCode: "in",
      fullName: "Aarav Sharma",
      roleTitle: "Chapter Lead",
      contact: "a@x.org",
      institution: "IISER",
      isLead: true,
    });
    assert.deepEqual(chaptersCsvLib.parseBulkMemberLine("ca\tMaya Lin", "in"), {
      chapterCode: "ca",
      fullName: "Maya Lin",
      roleTitle: "Youth Leader",
      contact: "",
      institution: "",
      isLead: false,
    });
    assert.equal(chaptersCsvLib.parseBulkMemberLine(", X", ""), null);
    assert.equal(chaptersCsvLib.parseBulkMemberLine("in, A", ""), null);

    const csv = chaptersCsvLib.buildMembersCsv(
      [
        {
          id: "m1", chapter_code: "in", full_name: "Aarav, S", role_title: "Youth Leader",
          institution: "IISER", contact: "a@x.org", slug: "in-aarav", user_id: null,
          is_lead: 1, published: 1, sort_order: 0, bio: "Line\nbreak",
        },
      ],
      new Map([["in", "India"]]),
    );
    const [header, ...rows] = csv.split("\r\n");
    assert.equal(header, "id,country,chapter_code,full_name,role_title,institution,contact,slug,user_id,is_lead,published,sort_order,bio");
    assert.equal(rows.length, 1);
    assert.match(rows[0], /^m1,India,in,"Aarav, S",Youth Leader,IISER,a@x\.org,in-aarav,,1,1,0,/);
  });

  it("filters members, builds sheet patches, and member form bodies (extracted logic)", () => {
    const members = [
      { id: "m1", chapter_code: "in", full_name: "Aarav Sharma", role_title: "Chapter Lead", institution: "IISER", contact: "a@x.org", slug: "in-aarav", user_id: null, is_lead: 1, published: 1, sort_order: 0, bio: "" },
      { id: "m2", chapter_code: "ca", full_name: "Maya Lin", role_title: "Youth Leader", institution: "UBC", contact: "m@x.org", slug: "ca-maya", user_id: "u9", is_lead: 0, published: 1, sort_order: 1, bio: "" },
    ];
    const names = new Map([["in", "India"], ["ca", "Canada"]]);
    assert.deepEqual(
      chaptersCsvLib.filterChapterMembers(members, { search: "india", chapterFilter: "", leadsOnly: false }, names).map((m) => m.id),
      ["m1"],
    );
    assert.deepEqual(
      chaptersCsvLib.filterChapterMembers(members, { search: "", chapterFilter: "CA", leadsOnly: true }, names).map((m) => m.id),
      [],
    );
    assert.deepEqual(
      chaptersCsvLib.filterChapterMembers(members, { search: " maya ", chapterFilter: "", leadsOnly: false }, names).map((m) => m.id),
      ["m2"],
    );
    // Sheet patch: only defined fields, userId core-admin only.
    assert.deepEqual(
      chaptersCsvLib.buildSheetRowPatchBody({ full_name: "New Name", is_lead: 1, user_id: "u1" }, false),
      { fullName: "New Name", isLead: true },
    );
    assert.deepEqual(
      chaptersCsvLib.buildSheetRowPatchBody({ user_id: "u1", published: 0 }, true),
      { published: false, userId: "u1" },
    );
    // Member form values + upsert body.
    const values = chaptersCsvLib.memberFormValuesFromRecord(members[0]);
    assert.equal(values.chapterCode, "in");
    assert.equal(values.isLead, true);
    assert.equal(values.sortOrder, "0");
    assert.deepEqual(
      chaptersCsvLib.buildMemberUpsertBody({ ...values, slug: "" }, { editingId: null, isCoreAdmin: false }),
      {
        fullName: "Aarav Sharma", roleTitle: "Chapter Lead", slug: undefined, institution: "IISER",
        bio: "", contact: "a@x.org", sortOrder: 0, isLead: true, published: true,
      },
    );
    assert.equal(
      chaptersCsvLib.buildMemberUpsertBody(values, { editingId: "m1", isCoreAdmin: true }).id,
      "m1",
    );
    assert.equal(chaptersCsvLib.emptyMemberFormValues("in").published, true);
  });

  it("builds registration CSVs, event form bodies, and CMS payloads (extracted logic)", () => {
    const csv = dashboardEventsLib.buildRegistrationsCsv([
      { ticket_code: "T1", full_name: 'Aarav "A" Sharma', email: "a@x.org", status: "confirmed", country_or_city: "Pune", affiliation: "IISER", created_at: "2026-01-01" },
    ]);
    const [header, row] = csv.split("\n");
    assert.equal(header, "ticket_code,full_name,email,status,country_or_city,affiliation,created_at");
    assert.match(row, /^"T1","Aarav ""A"" Sharma",/);
    assert.equal(dashboardEventsLib.registrationsCsvFilename("igym-2026"), "igym-2026-registrations.csv");
    assert.match(
      dashboardEventsLib.externalRegistrationBlocker({ title: "X", registration_mode: "external", external_url: null }) || "",
      /external registration but has no URL/,
    );
    assert.equal(
      dashboardEventsLib.externalRegistrationBlocker({ title: "X", registration_mode: "open", external_url: null }),
      null,
    );
    const ev = {
      title: "Field Trip", slug: "field-trip", event_type: "fieldtrip", chapter_code: "in",
      location_text: "Pune", is_virtual: 0, starts_at: "2026-12-28T15:00:00.000Z", ends_at: null,
      timezone: "Asia/Kolkata", registration_required: 1, registration_mode: "external",
      external_url: "https://example.org/reg", capacity: 40, summary: "S", description_md: "D", published: 1,
    };
    const values = dashboardEventsLib.eventFormValuesFromRecord(ev);
    assert.equal(values.startsAt, "2026-12-28T15:00");
    assert.equal(values.isVirtual, false);
    const createBody = dashboardEventsLib.buildEventSaveBody(
      { ...values, externalUrl: " https://example.org/reg " },
      { isEditing: false, isCoreAdmin: true, userChapterCode: "ca" },
    );
    assert.equal(createBody.slug, "field-trip");
    assert.equal(createBody.chapterCode, "in");
    assert.equal(createBody.externalUrl, "https://example.org/reg");
    const editBody = dashboardEventsLib.buildEventSaveBody(
      { ...values, registrationMode: "open" },
      { isEditing: true, isCoreAdmin: false, userChapterCode: "ca" },
    );
    assert.equal("slug" in editBody, false);
    assert.equal(editBody.chapterCode, "ca");
    assert.equal(editBody.externalUrl, null);

    assert.deepEqual(cmsEventsLib.linesFromText(" a \n\nb\r\n c "), ["a", "b", "c"]);
    const outreach = {
      id: "o1", chapter_code: "in", slug: "workshop", title: "Workshop", date_label: "May 2026",
      summary: "Sum", event_url: "", sort_order: 2, published: 1, kicker: "K", byline_text: "",
      byline_name: "N", lede: "L", body_md: "B", steps_json: '[{"title":"Observe","text":"Look"}]',
      facts_json: '[{"label":"Venue","value":"Pune"}]', acknowledgements_json: '["Thanks"]',
      afterword: "", closing: "", images_json: "[]",
    };
    const oValues = cmsEventsLib.outreachFormValues(outreach);
    assert.equal(oValues.acksText, "Thanks");
    assert.equal(oValues.facts[0].label, "Venue");
    const oPayload = cmsEventsLib.buildCmsSavePayload(
      { ...oValues, acksText: " One \n\nTwo " },
      { editingId: "o1", isCoreAdmin: false, userChapterCode: "ca" },
    );
    assert.equal(oPayload.id, "o1");
    assert.equal(oPayload.chapterCode, "ca");
    assert.deepEqual(oPayload.acknowledgements, ["One", "Two"]);
    const past = {
      id: "p1", slug: "igym-2026", title: "IGYM 2026", year_label: "2026", summary: "Sum",
      body_md: "", sort_order: 0, published: 1, subtitle: "Sub", dates_label: "July 2026",
      venue: "Prayoga", location: "Bangalore", facts_json: "[]", sections_json: "[]",
      aims_json: '["Aim one"]', vision: "V",
    };
    const pPayload = cmsEventsLib.buildCmsSavePayload(
      cmsEventsLib.pastEventFormValues(past),
      { editingId: null, isCoreAdmin: true, userChapterCode: null },
    );
    assert.equal(pPayload.kind, "past_event");
    assert.equal(pPayload.slug, "igym-2026");
    assert.deepEqual(pPayload.aims, ["Aim one"]);
  });

  it("validates and sanitizes chapter geo maps (extracted logic)", () => {
    const valid = geoMapsLib.validateChapterGeoJson(JSON.stringify({
      type: "FeatureCollection",
      features: [
        {
          id: "burgess-shale",
          type: "Feature",
          geometry: { type: "Point", coordinates: [-116.4889, 51.3958] },
          properties: {
            name: "Burgess Shale", kind: "Fossil site", prov: "British Columbia",
            period: "Cambrian", age: "about 505 million years", ageMa: 505, sub: "Shale locality",
            why: "Soft-bodied fossils preserved in black shale.",
            visiting: "Guided hikes only.", designations: "UNESCO World Heritage",
            pinnedAt: "Field, Yoho NP", link: "https://example.org/burgess",
            photo: {
              src: "/api/media/public/burgess.jpg", thumb: "/api/media/public/burgess-sm.jpg",
              artist: "M. Smith", license: "CC0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
              page: "https://commons.wikimedia.org/wiki/File:X",
            },
            evil: "<script>alert(1)</script>",
          },
        },
        {
          type: "Feature",
          geometry: { type: "Polygon", coordinates: [[[78.9, 21.0], [79.3, 21.0], [79.3, 21.3], [78.9, 21.3], [78.9, 21.0]]] },
          properties: { title: "Study area", linkUrl: "javascript:alert(1)" },
        },
      ],
    }));
    assert.equal(valid.ok, true);
    assert.equal(valid.value.featureCount, 2);
    assert.deepEqual(valid.value.sites, [
      { name: "Burgess Shale", lat: 51.3958, lng: -116.4889, category: "Fossil site", region: "British Columbia" },
    ]);
    const [f1, f2] = valid.value.geojson.features;
    assert.equal(f1.properties.category, "Fossil site");
    assert.equal(f1.properties.region, "British Columbia");
    assert.equal(f1.properties.ageText, "about 505 million years");
    assert.equal(f1.properties.designations, "UNESCO World Heritage");
    assert.equal(f1.properties.imageUrl, "/api/media/public/burgess.jpg");
    assert.equal(f1.properties.thumbUrl, "/api/media/public/burgess-sm.jpg");
    assert.equal(f1.properties.photoArtist, "M. Smith");
    assert.equal(f1.properties.photoLicense, "CC0");
    assert.equal(f1.properties.ageMa, 505);
    assert.equal(f1.properties.sub, "Shale locality");
    assert.equal(valid.value.geojson.features[0].id, "burgess-shale");
    assert.equal(
      geoMapsLib.validateChapterGeoJson(JSON.stringify({
        type: "FeatureCollection",
        features: [{ type: "Feature", geometry: { type: "Point", coordinates: [0, 0] }, properties: { name: "X", ageMa: 99999 } }],
      })).ok,
      false,
    );
    assert.equal("evil" in f1.properties, false);
    assert.equal(f2.properties.name, "Study area");
    assert.equal(f2.properties.linkUrl, "");
    // Single Feature wraps into a collection; bad inputs fail closed.
    const single = geoMapsLib.validateChapterGeoJson(JSON.stringify({
      type: "Feature", geometry: { type: "Point", coordinates: [0, 0] }, properties: {},
    }));
    assert.equal(single.ok, true);
    assert.equal(single.value.featureCount, 1);
    assert.equal(geoMapsLib.validateChapterGeoJson("not json").ok, false);
    assert.equal(geoMapsLib.validateChapterGeoJson(JSON.stringify({ type: "FeatureCollection", features: [] })).ok, false);
    assert.equal(
      geoMapsLib.validateChapterGeoJson(JSON.stringify({
        type: "FeatureCollection",
        features: [{ type: "Feature", geometry: { type: "Point", coordinates: [200, 95] }, properties: {} }],
      })).ok,
      false,
    );
    assert.equal(
      geoMapsLib.validateChapterGeoJson(JSON.stringify({
        type: "FeatureCollection",
        features: [{ type: "Feature", geometry: { type: "Circle", coordinates: [0, 0] }, properties: {} }],
      })).ok,
      false,
    );
    assert.equal(geoMapsLib.parseStoredChapterGeoJson(""), null);
    const summary = geoMapsLib.buildPublicGeoMapSummary({
      chapter_code: "ca", title: "Geological Sites", summary: "", center_lat: null, center_lng: null,
      zoom: null, attribution: "", geojson_text: JSON.stringify(valid.value.geojson),
      published: 1, updated_by: null, created_at: "", updated_at: "2026-12-12T00:00:00.000Z",
    });
    assert.equal(summary.feature_count, 2);
    assert.equal(summary.sites[0].name, "Burgess Shale");
  });

  it("blocks Turnstile test keys in production, allows them elsewhere", async () => {
    const testSecret = "1x0000000000000000000000000000000AA";
    let fetchCalled = false;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      fetchCalled = true;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    };
    try {
      const prod = await turnstileLib.verifyTurnstileToken(
        { ENVIRONMENT: "production", TURNSTILE_SECRET_KEY: testSecret },
        "any-token",
      );
      assert.equal(prod.ok, false);
      assert.match(prod.error || "", /not configured correctly/);
      assert.equal(fetchCalled, false);

      const prodCase = await turnstileLib.verifyTurnstileToken(
        { ENVIRONMENT: "Production", TURNSTILE_SECRET_KEY: testSecret },
        "any-token",
      );
      assert.equal(prodCase.ok, false);
      assert.equal(fetchCalled, false);

      const dev = await turnstileLib.verifyTurnstileToken(
        { TURNSTILE_SECRET_KEY: testSecret },
        "any-token",
      );
      assert.equal(dev.ok, true);
      assert.equal(fetchCalled, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("signs Backblaze B2 S3 SigV4 requests, presigned URLs, and safe object keys", async () => {
    const cfg = b2Lib.parseB2Config({
      B2_ENDPOINT: "https://s3.eu-central-003.backblazeb2.com/",
      B2_BUCKET: "geohive-media",
      B2_KEY_ID: "testKeyId",
      B2_APP_KEY: "testAppSecret",
    });
    assert.ok(cfg);
    assert.equal(cfg.endpoint, "s3.eu-central-003.backblazeb2.com");
    assert.equal(cfg.region, "eu-central-003");
    assert.equal(b2Lib.parseB2Config({ B2_ENDPOINT: "x" }), null);

    assert.equal(b2Lib.isAllowedMediaMime("image/webp", "public"), true);
    assert.equal(b2Lib.isAllowedMediaMime("image/svg+xml", "public"), false);
    assert.equal(b2Lib.isAllowedMediaMime("application/zip", "tlm"), true);

    const pubKey = b2Lib.buildMediaObjectKey({
      visibility: "public",
      chapterCode: "IN",
      filename: "../Summit Hero Photo.WEBP",
      now: new Date("2026-12-07T00:00:00Z"),
    });
    assert.ok(pubKey.startsWith("public/in/2026-12/"));
    assert.equal(b2Lib.isSafeObjectKey(pubKey, "public/"), true);
    assert.equal(b2Lib.isSafeObjectKey("tlm/secret.pdf", "public/"), false);
    assert.equal(b2Lib.isSafeObjectKey("public/../secret.pdf", "public/"), false);

    const signed = await b2Lib.signB2Request(cfg, {
      method: "PUT",
      objectKey: pubKey,
      headers: { "content-type": "image/webp" },
      now: new Date("2026-12-07T00:00:00Z"),
    });
    assert.ok(signed.url.startsWith("https://s3.eu-central-003.backblazeb2.com/geohive-media/public/in/2026-12/"));
    assert.ok(signed.headers.authorization.includes("Credential=testKeyId/20261207/eu-central-003/s3/aws4_request"));
    assert.ok(signed.headers.authorization.includes("SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date"));

    const presigned = await b2Lib.createB2PresignedUrl(cfg, {
      method: "PUT",
      objectKey: pubKey,
      contentType: "image/webp",
      expiresSeconds: 300,
      now: new Date("2026-12-07T00:00:00Z"),
    });
    const parsedUrl = new URL(presigned);
    assert.equal(parsedUrl.searchParams.get("X-Amz-Algorithm"), "AWS4-HMAC-SHA256");
    assert.equal(parsedUrl.searchParams.get("X-Amz-Expires"), "300");
    assert.match(parsedUrl.searchParams.get("X-Amz-Signature") || "", /^[0-9a-f]{64}$/);
  });

  it("generates unique correlated member slugs/IDs and validates safe profile links", () => {
    const takenSlugs = new Set();
    const takenIds = new Set();
    const s1 = membersLib.buildUniqueMemberSlug("in", "Aarav Sharma", takenSlugs);
    const s2 = membersLib.buildUniqueMemberSlug("in", "Aarav Sharma", takenSlugs);
    assert.equal(s1, "in-aarav-sharma");
    assert.equal(s2, "in-aarav-sharma-2");

    const id1 = membersLib.buildDeterministicMemberId(s1, takenIds);
    const id2 = membersLib.buildDeterministicMemberId(s1, takenIds);
    assert.equal(id1, "mem_in-aarav-sharma");
    assert.equal(id2, "mem_in-aarav-sharma_2");

    assert.equal(membersLib.validateMemberLinks({ website: "javascript:alert(1)" }).ok, false);
    const okLinks = membersLib.validateMemberLinks({ orcid: "https://orcid.org/0000-0001-2345-6789" });
    assert.equal(okLinks.ok, true);
    assert.equal(membersLib.sanitizePublicUrl("/api/media/public/in/photo.webp", true), "/api/media/public/in/photo.webp");
    // Relative validators reject backslash/control/whitespace interiors.
    assert.equal(membersLib.sanitizePublicUrl("/api/media/public/in/my photo.webp", true), "");
    assert.equal(membersLib.sanitizePublicUrl("/api/media/public/in\\photo.webp", true), "");
  });

  it("enforces surgical feature capabilities and computes linked finance portfolio rollups", () => {
    const coord = {
      id: "u_c",
      email: "c@x.org",
      displayName: "C",
      role: "chapter_coordinator",
      chapterCode: "in",
      status: "active",
      featureOverrides: { applications: true, media: false },
    };
    const capsNoGrant = rbac.resolveUserCapabilities(coord, { expenses: true }, false);
    assert.equal(capsNoGrant.expenses, false);
    assert.equal(capsNoGrant.applications, true);
    assert.equal(capsNoGrant.media, false);
    assert.equal(capsNoGrant.email, false);

    const capsWithGrant = rbac.resolveUserCapabilities(coord, { expenses: true }, true);
    assert.equal(capsWithGrant.expenses, true);
    const capsGlobalOff = rbac.resolveUserCapabilities(coord, { expenses: false }, true);
    assert.equal(capsGlobalOff.expenses, false);

    // Prevent non-admin escalation on global configs even if overridden
    const hackedCaps = rbac.resolveUserCapabilities({ ...coord, featureOverrides: { configs: true } }, {}, false);
    assert.equal(hackedCaps.configs, false);

    // Custom role capability resolution + scoped 'roles' management
    assert.equal(rbac.normalizeRoleSlug("  Finance Steward! "), "finance_steward");
    const steward = {
      id: "u_s",
      email: "s@x.org",
      displayName: "Steward",
      role: "finance_steward",
      baseRole: "chapter_coordinator",
      roleName: "Finance Steward",
      roleCapabilities: rbac.buildFullRoleCapabilities({ roles: true, media: false, expenses: false }, "chapter_coordinator"),
      chapterCode: "in",
      status: "active",
    };
    const stewardCaps = rbac.resolveUserCapabilities(steward, {}, false);
    assert.equal(stewardCaps.roles, true);
    assert.equal(stewardCaps.media, false);
    assert.equal(stewardCaps.events, true);
    assert.equal(rbac.canManageUsers({ ...steward, capabilities: stewardCaps }), true);
    assert.equal(rbac.hasFeatureAccess(steward, "roles", { roles: false }, false), false);

    assert.equal(validation.validateKnownConfigPayload("geohive.feature_toggles", { expenses: false, roles: true }).ok, true);
    assert.equal(validation.validateKnownConfigPayload("geohive.feature_toggles", { email: true }).ok, true);
    assert.equal(validation.validateKnownConfigPayload("geohive.feature_toggles", { bogus: true }).ok, false);

    assert.equal(financeLib.hasPortfolioPermission("approver", "submitter"), true);
    assert.equal(financeLib.hasPortfolioPermission("viewer", "submitter"), false);
    // Unparseable stored grant expiry dates fail closed.
    assert.equal(financeLib.isFinanceGrantActive({ expires_at: "not-a-date" }), false);
    assert.equal(financeLib.isFinanceGrantActive({ expires_at: "2099-01-01T00:00:00.000Z" }), true);
    assert.equal(
      financeLib.advanceRecurringDueDate("2026-12-01T00:00:00.000Z", "monthly")?.slice(0, 10),
      "2027-01-01",
    );
    const ledger = [
      { id: "e1", portfolio_id: "pf1", entry_kind: "expense", is_recurring: 0, status: "paid" },
      { id: "e2", portfolio_id: "pf1", entry_kind: "recurring_bill", is_recurring: 1, status: "pending" },
      { id: "e3", portfolio_id: "pf2", entry_kind: "recurring_bill", is_recurring: 1, status: "paid" },
      { id: "e4", portfolio_id: "pf2", entry_kind: "expense", is_recurring: 1, status: "rejected" },
    ];
    assert.deepEqual(financeLib.openRecurringBills(ledger).map((e) => e.id), ["e2"]);
    assert.deepEqual(
      financeLib.filterFinanceEntries(ledger, { portfolioId: "pf1", kind: "all" }).map((e) => e.id),
      ["e1", "e2"],
    );
    assert.deepEqual(
      financeLib.filterFinanceEntries(ledger, { portfolioId: "all", kind: "expense" }).map((e) => e.id),
      ["e1", "e4"],
    );

    // People: filter matches responsible/executor/beneficiary/submitter/approver;
    // responsible rollups fall back to the submitter when unassigned.
    const peopleLedger = [
      {
        id: "p1", portfolio_id: "pf1", entry_kind: "expense", amount_minor: 1000, currency: "USD", status: "paid",
        submitted_by: "u_sub", approved_by: "u_app", assigned_to_user_id: "u_alice",
        executor_user_id: "u_bob", beneficiary_user_id: "u_carol", beneficiary_name: "",
      },
      {
        id: "p2", portfolio_id: "pf1", entry_kind: "expense", amount_minor: 2000, currency: "USD", status: "pending",
        submitted_by: "u_dan", approved_by: null, assigned_to_user_id: null,
        executor_user_id: null, beneficiary_user_id: null, beneficiary_name: "Village school",
      },
      {
        id: "p3", portfolio_id: "pf1", entry_kind: "inflow", amount_minor: 5000, currency: "USD", status: "paid",
        submitted_by: "u_sub", approved_by: "u_app", assigned_to_user_id: "u_alice",
        executor_user_id: "u_bob", beneficiary_user_id: null, beneficiary_name: "",
      },
      {
        id: "p4", portfolio_id: "pf1", entry_kind: "expense", amount_minor: 9999, currency: "USD", status: "rejected",
        submitted_by: "u_sub", approved_by: null, assigned_to_user_id: "u_alice",
        executor_user_id: null, beneficiary_user_id: null, beneficiary_name: "",
      },
    ];
    assert.deepEqual(
      financeLib.filterFinanceEntries(peopleLedger, { portfolioId: "all", kind: "all", personId: "u_carol" }).map((e) => e.id),
      ["p1"],
    );
    assert.deepEqual(
      financeLib.filterFinanceEntries(peopleLedger, { portfolioId: "all", kind: "all", personId: "u_bob" }).map((e) => e.id),
      ["p1", "p3"],
    );
    assert.deepEqual(
      financeLib.filterFinanceEntries(peopleLedger, { portfolioId: "all", kind: "all", personId: "u_dan" }).map((e) => e.id),
      ["p2"],
    );
    const responsibleRollups = financeLib.computeResponsibleRollups(peopleLedger);
    assert.deepEqual(
      responsibleRollups.map((r) => [r.personId, r.paidMinor, r.committedMinor, r.inflowMinor, r.entryCount]),
      [
        ["u_alice", 1000, 0, 5000, 2],
        ["u_dan", 0, 2000, 0, 1],
      ],
    );
    assert.equal(financeLib.responsibleUserId(peopleLedger[1]), "u_dan");
    assert.equal(financeLib.financePersonLabel({ display_name: "Asha", email: "a@x.org" }, "u1"), "Asha");
    assert.equal(financeLib.financePersonLabel(undefined, "u123456789"), "User u1234567");
    assert.equal(financeLib.financePersonLabel(undefined, null), "Unassigned");

    // Allocations: a split entry attributes each slice to its own portfolio in
    // both portfolio rollups and responsible rollups, and matches portfolio filters.
    const splitEntries = [
      {
        id: "s1", portfolio_id: "pf1", entry_kind: "expense", amount_minor: 10000, currency: "USD", status: "paid",
        submitted_by: "u_sub", approved_by: "u_app", assigned_to_user_id: "u_alice",
        executor_user_id: null, beneficiary_user_id: null, beneficiary_name: "",
      },
      {
        id: "s2", portfolio_id: "pf2", entry_kind: "expense", amount_minor: 2000, currency: "USD", status: "pending",
        submitted_by: "u_dan", approved_by: null, assigned_to_user_id: null,
        executor_user_id: null, beneficiary_user_id: null, beneficiary_name: "",
      },
    ];
    const splitAllocations = [
      { id: "a1", entry_id: "s1", portfolio_id: "pf1", amount_minor: 4000, currency: "USD", created_by: null, created_at: "" },
      { id: "a2", entry_id: "s1", portfolio_id: "pf2", amount_minor: 6000, currency: "USD", created_by: null, created_at: "" },
    ];
    const splitRollups = financeLib.computePortfolioRollups(
      [
        { id: "pf1", currency: "USD", budget_minor: 100000, parent_portfolio_id: null },
        { id: "pf2", currency: "USD", budget_minor: 20000, parent_portfolio_id: null },
      ],
      splitEntries,
      splitAllocations,
    );
    assert.equal(splitRollups.get("pf1").directPaidMinor, 4000);
    assert.equal(splitRollups.get("pf1").effectiveRemainingMinor, 96000);
    assert.equal(splitRollups.get("pf2").directPaidMinor, 6000);
    assert.equal(splitRollups.get("pf2").directCommittedMinor, 2000);
    assert.equal(splitRollups.get("pf2").effectiveRemainingMinor, 12000);
    assert.deepEqual(
      financeLib.filterFinanceEntries(splitEntries, { portfolioId: "pf2", kind: "all" }, splitAllocations).map((e) => e.id),
      ["s1", "s2"],
    );
    assert.deepEqual(
      financeLib.computeResponsibleRollups(splitEntries, splitAllocations).map((r) => [r.personId, r.portfolioId, r.paidMinor, r.committedMinor]),
      [
        ["u_alice", "pf1", 4000, 0],
        ["u_alice", "pf2", 6000, 0],
        ["u_dan", "pf2", 0, 2000],
      ],
    );

    const rollups = financeLib.computePortfolioRollups(
      [
        {
          id: "pf_parent",
          slug: "ops",
          name: "Global Ops",
          description: "",
          portfolio_kind: "operations",
          parent_portfolio_id: null,
          chapter_code: null,
          event_id: null,
          currency: "USD",
          budget_minor: 100000,
          status: "active",
          created_by: null,
          created_at: "",
          updated_at: "",
        },
        {
          id: "pf_child",
          slug: "in-grants",
          name: "IN Grants",
          description: "",
          portfolio_kind: "chapter",
          parent_portfolio_id: "pf_parent",
          chapter_code: "in",
          event_id: null,
          currency: "USD",
          budget_minor: 20000,
          status: "active",
          created_by: null,
          created_at: "",
          updated_at: "",
        },
      ],
      [
        {
          id: "e1",
          portfolio_id: "pf_child",
          entry_kind: "event_grant",
          title: "Microgrant",
          vendor_or_source: "IGEO",
          category: "grant",
          amount_minor: 50000,
          currency: "USD",
          is_recurring: 0,
          cadence: "none",
          next_due_at: null,
          event_id: null,
          status: "paid",
          receipt_object_key: null,
          receipt_filename: "",
          receipt_content_type: "",
          notes: "",
          submitted_by: null,
          approved_by: null,
          assigned_to_user_id: null,
          executor_user_id: null,
          beneficiary_user_id: null,
          beneficiary_name: "",
          paid_at: null,
          created_at: "",
          updated_at: "",
        },
        {
          id: "e2",
          portfolio_id: "pf_child",
          entry_kind: "recurring_bill",
          title: "Cloud DNS",
          vendor_or_source: "CF",
          category: "infra",
          amount_minor: 15000,
          currency: "USD",
          is_recurring: 1,
          cadence: "monthly",
          next_due_at: null,
          event_id: null,
          status: "paid",
          receipt_object_key: null,
          receipt_filename: "",
          receipt_content_type: "",
          notes: "",
          submitted_by: null,
          approved_by: null,
          assigned_to_user_id: null,
          executor_user_id: null,
          beneficiary_user_id: null,
          beneficiary_name: "",
          paid_at: null,
          created_at: "",
          updated_at: "",
        },
      ],
    );

    const parentRollup = rollups.get("pf_parent");
    assert.ok(parentRollup);
    assert.equal(parentRollup.linkedChildInflowMinor, 50000);
    assert.equal(parentRollup.linkedChildPaidMinor, 15000);
    assert.equal(parentRollup.effectiveRemainingMinor, 135000);
  });

  it("includes signed pass opt-out link and organizational contact info in broadcast emails", () => {
    const rendered = eventsEmailLib.buildEventBroadcastEmail({
      origin: "https://geohive.i-gymyouth.org",
      eventSlug: "earth-summit",
      eventTitle: "Earth Summit",
      when: "Dec 12, 2026",
      locationText: "Online",
      recipientName: "Asha",
      ticketCode: "GH-1234ABCD",
      subject: "Session Link",
      messageMd: "Join us live!",
      passUrl: "https://geohive.i-gymyouth.org/events/earth-summit/pass?t=signed.token",
    });

    assert.equal(
      emailLib.formatEmailSubject("events-broadcast", rendered.subject),
      "[GeoHive · Events Broadcast] Earth Summit — Session Link",
    );
    assert.ok(rendered.text.includes("/events/earth-summit/pass?t=signed.token"));
    assert.ok(rendered.text.includes("igymyouth@gmail.com"));
    assert.ok(rendered.text.includes("geohive@i-gymyouth.org"));
    assert.ok(rendered.text.includes("International Geoscience Youth Movement (I-GYM)"));
    assert.ok(rendered.html.includes("https://geohive.i-gymyouth.org/events/earth-summit/pass?t=signed.token"));
    assert.ok(rendered.html.includes("https://geohive.i-gymyouth.org/privacy"));
  });

  it("escapes CSV cells cleanly and prevents raw regional-indicator flag emoji & inline tag spacing issues", () => {
    assert.equal(membersLib.escapeCsvCell('a,"b"'), '"a,""b"""');
    assert.equal(
      membersLib.chapterFlagUrl("IN"),
      "https://cdn.jsdelivr.net/gh/lipis/flag-icons@7.2.3/flags/4x3/in.svg",
    );
    assert.equal(membersLib.chapterFlagUrl("invalid"), "");

    const srcDir = path.join(ROOT, "src");
    const walk = (d) =>
      fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(path.join(d, e.name)) : path.join(d, e.name),
      );
    const uiFiles = walk(srcDir).filter((f) => /\.(astro|tsx)$/.test(f));
    const issues = [];
    for (const file of uiFiles) {
      const rel = path.relative(ROOT, file).replace(/\\/g, "/");
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const next = lines[i + 1] || "";
        const trimmedEnd = line.trimEnd();
        const nextTrim = next.trimStart();
        if (/[\u{1F1E6}-\u{1F1FF}]/u.test(line) || /\.(flag)\b/.test(line.replace(/chapter\.flag/g, "")) && !/import|SELECT|placeholder/.test(line)) {
          issues.push(`${rel}:${i + 1} raw regional-indicator flag emoji renders as letters on Windows Chromium`);
        }
        if (/\b(?:c|ch|member|profile)\.flag\b/.test(line) && !/SELECT/.test(line)) {
          issues.push(`${rel}:${i + 1} renders raw .flag text instead of chapterFlagUrl SVG`);
        }
        if (/[A-Za-z0-9.,;:!?)]<(a|strong|em|code|span|b|i)\b/.test(line)) {
          issues.push(`${rel}:${i + 1} missing space before inline tag`);
        }
        if (
          /[A-Za-z0-9,:;)]$/.test(trimmedEnd) &&
          !trimmedEnd.endsWith("}") &&
          /^<(a|strong|em|code|span|b|i)\b/.test(nextTrim) &&
          !line.includes("`") &&
          !line.trimStart().startsWith("//") &&
          !(rel === "src/components/Nav.astro" && nextTrim.includes('class="brand-sub"'))
        ) {
          issues.push(`${rel}:${i + 1} newline before inline tag without {" "}`);
        }
        if (/<\/(a|strong|em|code|span|b|i)>[A-Za-z0-9(]/.test(line)) {
          issues.push(`${rel}:${i + 1} missing space after inline closing tag`);
        }
        if (/<\/(a|strong|em|code|span|b|i)>$/.test(trimmedEnd) && /^[A-Za-z0-9(]/.test(nextTrim)) {
          issues.push(`${rel}:${i + 1} newline after inline closing tag`);
        }
      }
    }
    assert.deepEqual(issues, []);
  });

  it("validates rich outreach stories, past event metadata, and B2 image galleries safely", () => {
    const stepsOk = cmsLib.validateOutreachSteps([{ title: "Observe", text: "Field study" }]);
    assert.equal(stepsOk.ok, true);
    assert.equal(stepsOk.items.length, 1);

    const factsOk = cmsLib.validateCmsFacts([{ label: "Venue", value: "Prayoga" }]);
    assert.equal(factsOk.ok, true);

    const imgsOk = cmsLib.validateOutreachImages([
      { url: "/api/media/public/outreach/in/photo.webp", layout: "lead", alt: "Fieldwork", caption: "Day 1" },
    ]);
    assert.equal(imgsOk.ok, true);
    assert.equal(imgsOk.items[0].layout, "lead");

    const badImgUrl = cmsLib.validateOutreachImages([{ url: "javascript:alert(1)", layout: "wide" }]);
    assert.equal(badImgUrl.ok, false);

    const badLayout = cmsLib.validateOutreachImages([{ url: "/api/media/public/a.webp", layout: "banner" }]);
    assert.equal(badLayout.ok, false);
  });

  it("validates GeoLinks shortlink slugs, target URLs, and SVG QR rendering", () => {
    assert.equal(linksLib.normalizeShortSlug("ca-atlas").ok, true);
    assert.equal(linksLib.normalizeShortSlug("api").ok, false);
    assert.equal(linksLib.normalizeShortSlug("bad slug!").ok, false);

    assert.equal(linksLib.sanitizeLinkTargetUrl("https://i-gymyouth.org/ca"), "https://i-gymyouth.org/ca");
    assert.equal(linksLib.sanitizeLinkTargetUrl("javascript:alert(1)"), "");
    assert.equal(linksLib.sanitizeLinkTargetUrl("/local\\evil"), "");
    assert.equal(linksLib.sanitizeLinkTargetUrl("/local path"), "");

    const rand = linksLib.generateRandomShortSlug(6);
    assert.match(rand, /^[a-z0-9]{6}$/);

    const svg = qrLib.renderQrSvg("https://links.i-gymyouth.org/s/ca-atlas", {
      theme: "survey",
      label: "links.i-gymyouth.org/s/ca-atlas",
    });
    assert.match(svg, /<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(svg, /#2B1D12/);
    assert.match(svg, /links\.i-gymyouth\.org\/s\/ca-atlas/);
  });

  it("sanitizes external registration URLs and rejects unsafe schemes", () => {
    assert.deepEqual(validation.sanitizeExternalUrl(undefined), { ok: true, value: null });
    assert.deepEqual(validation.sanitizeExternalUrl("   "), { ok: true, value: null });
    assert.deepEqual(validation.sanitizeExternalUrl("https://example.org/register"), {
      ok: true,
      value: "https://example.org/register",
    });
    assert.equal(validation.sanitizeExternalUrl("http://example.org/reg?a=1").ok, true);
    assert.equal(validation.sanitizeExternalUrl("").value, null);

    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "//evil.example/register",
      "/relative-path",
      "not a url",
    ]) {
      assert.equal(validation.sanitizeExternalUrl(bad).ok, false, bad);
    }

    assert.equal(validation.sanitizeExternalUrl(`https://example.org/${"a".repeat(500)}`).ok, false);
  });

  it("sanitizes TLM resource URLs to http(s) or safe b2:// keys only", () => {
    assert.deepEqual(validation.sanitizeTlmResourceUrl(undefined), { ok: true, value: "" });
    assert.deepEqual(validation.sanitizeTlmResourceUrl(""), { ok: true, value: "" });
    assert.deepEqual(validation.sanitizeTlmResourceUrl("https://example.org/res.pdf"), {
      ok: true,
      value: "https://example.org/res.pdf",
    });
    assert.deepEqual(validation.sanitizeTlmResourceUrl("b2://tlm/in/2026/01/abc-file.pdf"), {
      ok: true,
      value: "b2://tlm/in/2026/01/abc-file.pdf",
    });
    for (const bad of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "//evil.example/res.pdf",
      "/relative/res.pdf",
      "https://trusted.example@evil.example/res.pdf",
      "b2://../secret.key",
      "b2:///absolute.key",
      "b2://key with spaces.pdf",
      "ftp://example.org/res.pdf",
    ]) {
      assert.equal(validation.sanitizeTlmResourceUrl(bad).ok, false, bad);
    }
  });

  it("requires an external URL whenever the registration mode is external", () => {
    assert.match(
      validation.externalRegistrationError("external", null),
      /requires an external registration URL/,
    );
    assert.match(
      validation.externalRegistrationError("external", ""),
      /requires an external registration URL/,
    );
    assert.equal(
      validation.externalRegistrationError("external", "https://example.org/register"),
      null,
    );
    for (const mode of ["open", "approval", "closed"]) {
      assert.equal(validation.externalRegistrationError(mode, null), null, mode);
      assert.equal(validation.externalRegistrationError(mode, ""), null, mode);
      assert.equal(validation.externalRegistrationError(mode, null, 0), null, mode);
    }
    // External mode is inert when registration is disabled, so that pairing is invalid.
    assert.match(
      validation.externalRegistrationError("external", "https://example.org/register", 0),
      /requires registration to be enabled/,
    );
    assert.match(
      validation.externalRegistrationError("external", null, 0),
      /requires an external registration URL/,
    );
    assert.equal(
      validation.externalRegistrationError("external", "https://example.org/register", 1),
      null,
    );
  });

  it("builds hardened session and clear-session cookie headers", () => {
    const secure = sessionLib.buildSessionCookieHeader("token-value", true);
    assert.match(secure, /^geohive_session=token-value/);
    assert.match(secure, /HttpOnly/);
    assert.match(secure, /SameSite=Lax/);
    assert.match(secure, /Max-Age=\d+/);
    assert.match(secure, /; Secure$/);

    const insecure = sessionLib.buildSessionCookieHeader("token-value", false);
    assert.doesNotMatch(insecure, /; Secure$/);

    const cleared = sessionLib.buildClearSessionCookieHeader(true);
    assert.match(cleared, /^geohive_session=;/);
    assert.match(cleared, /Max-Age=0/);
    assert.match(cleared, /HttpOnly/);
  });

  it("sanitizes chapter custom_html: keeps benign showcase markup, strips hostile payloads", () => {
    const sanitize = htmlSanitize.sanitizeCustomHtml;

    // The seeded Canada showcase (migration 0012) must round-trip unchanged.
    const canadaHtml = `<div class="custom-header">
  <div>
    <p class="eyebrow">Chapter showcase</p>
    <h2>Geological Sites of Canada</h2>
    <p class="custom-copy">An interactive atlas built by the I-GYM Canadian Chapter featuring 73 fossil sites, rock and mineral localities, landforms, and museums across all 13 provinces and territories.</p>
  </div>
  <div class="custom-actions">
    <a href="/ca/geological-sites-of-canada.html" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Open full-screen <span aria-hidden="true">&#8599;</span></a>
    <a href="/ca/geological-sites-of-canada.csv" download="geological-sites-of-canada.csv" class="btn btn-ghost">Download CSV</a>
    <a href="/ca/photo-credits.txt" target="_blank" rel="noopener noreferrer" class="btn btn-ghost">Photo credits <span aria-hidden="true">&#8599;</span></a>
  </div>
</div>
<div class="card custom-shell">
  <iframe src="/ca/geological-sites-of-canada.html" title="Geological Sites of Canada — I-GYM Canadian Chapter" class="custom-frame" loading="lazy"></iframe>
</div>`;
    assert.equal(sanitize(canadaHtml), canadaHtml);

    const hostile = [
      `<p>before</p><script>alert(1)</script><p>after</p>`,
      `<img src="https://example.org/x.png" onerror="alert(1)" alt="x">`,
      `<svg onload=alert(1)><circle r="5"></circle></svg><p>kept</p>`,
      `<a href="&#106;avascript:alert(1)">x</a>`,
      `<a href="java\tscript:alert(1)">x</a>`,
      `<a href="&Tab;javascript:alert(1)">x</a>`,
      `<a href="//evil.example/x">x</a>`,
      `<a href="/\\evil.example/x">x</a>`,
      `<a href="https://trusted.example@evil.example/x">x</a>`,
      `<iframe src="https://evil.example/phish"></iframe><p>after</p>`,
      `<iframe srcdoc="<script>alert(1)</script>"></iframe><p>after</p>`,
      `<math><mtext><script>alert(1)</script></mtext></math><p>kept</p>`,
      `<video src="https://example.org/v.mp4" onerror="alert(1)"></video><p>kept</p>`,
      `<details ontoggle="alert(1)"><summary>s</summary>body</details>`,
      `<object data="https://evil.example/x"></object><p>kept</p>`,
      `<p style="color:red" onclick="alert(1)">t</p>`,
    ];
    for (const payload of hostile) {
      const out = sanitize(payload);
      assert.doesNotMatch(out, /alert\(|<script|onerror|onclick|ontoggle|javascript:|data:text\/html|evil\.example|<svg|<math|<video|<details[^>]*ontoggle/i, payload);
      assert.doesNotMatch(out, /style=/i, payload);
    }

    // Benign survivors and structural repair.
    assert.equal(sanitize(`<p>before</p><script>alert(1)</script><p>after</p>`), `<p>before</p><p>after</p>`);
    assert.equal(
      sanitize(`<a href="https://example.org/ok" onclick="alert(1)">ok</a>`),
      `<a href="https://example.org/ok">ok</a>`,
    );
    assert.equal(
      sanitize(`<a href="https://example.org/" target="_blank">x</a>`),
      `<a href="https://example.org/" target="_blank" rel="noopener noreferrer">x</a>`,
    );
    // `id` is stripped (DOM-clobbering surface); class survives.
    assert.equal(sanitize(`<p id="clobber" class="ok">t</p>`), `<p class="ok">t</p>`);
    assert.equal(sanitize(`<div class="a"><p>text`), `<div class="a"><p>text</p></div>`);
    assert.equal(sanitize(`<div><span>text</div>tail`), `<div><span>text</span></div>tail`);
    assert.equal(sanitize(`1 < 2 & 3 > 2`), `1 &lt; 2 &amp; 3 &gt; 2`);
    assert.equal(sanitize(""), "");
    assert.equal(
      sanitize(`<iframe src="https://geohive.i-gymyouth.org/atlas.html" title="t"></iframe>`),
      `<iframe src="https://geohive.i-gymyouth.org/atlas.html" title="t"></iframe>`,
    );
  });

  it("honors case-by-case script/iframe allowlist entries for their chapter only", () => {
    const sanitize = htmlSanitize.sanitizeCustomHtml;
    const d3 = `<script src="https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js"></script>`;

    // Seeded default entry: Canada's atlas D3, exact URL, ca only.
    assert.equal(sanitize(d3, { chapterCode: "ca" }), d3);
    assert.equal(sanitize(d3, { chapterCode: "in" }), "");
    assert.equal(sanitize(d3), "");
    assert.equal(sanitize(d3.replace("7.9.0", "7.8.0"), { chapterCode: "ca" }), "");
    assert.equal(
      sanitize(`<script src="https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js" onload="alert(1)"></script>`, {
        chapterCode: "ca",
      }),
      d3,
    );

    // Caller-supplied entries (the shape a future reviewed chapter exception
    // would take): exact inline body pin + iframe origin prefix, in only.
    const allowlist = [
      { chapter: "in", kind: "script-inline", value: `console.log("atlas")` },
      { chapter: "in", kind: "iframe-src-prefix", value: "https://maps.example.org/embed/" },
    ];
    assert.equal(
      sanitize(`<script>console.log("atlas")</script>`, { chapterCode: "in", allowlist }),
      `<script>console.log("atlas")</script>`,
    );
    assert.equal(sanitize(`<script>console.log("changed")</script>`, { chapterCode: "in", allowlist }), "");
    assert.equal(sanitize(`<script>console.log("atlas")</script>`, { chapterCode: "ca", allowlist }), "");
    assert.match(
      sanitize(`<iframe src="https://maps.example.org/embed/country.html" title="Map"></iframe>`, {
        chapterCode: "in",
        allowlist,
      }),
      /maps\.example\.org\/embed\/country\.html/,
    );
    assert.equal(
      sanitize(`<iframe src="https://maps.example.org/embed/country.html" title="Map"></iframe>`, {
        chapterCode: "ca",
        allowlist,
      }),
      "",
    );
  });
});

describe("Plain-language guides & messages", () => {
  let guidesLib;
  let messagesLib;
  let tabsLib;
  let overviewLib;

  before(async () => {
    fs.mkdirSync(TMP_TEST_OUT, { recursive: true });
    [guidesLib, messagesLib, tabsLib, overviewLib] = await Promise.all([
      loadTsModule("src/lib/guides.ts"),
      loadTsModule("src/lib/friendly-messages.ts"),
      loadTsModule("src/lib/dashboard-tabs.ts"),
      loadTsModule("src/lib/overview.ts"),
    ]);
  });

  after(() => {
    fs.rmSync(TMP_TEST_OUT, { recursive: true, force: true });
  });

  it("gives every role a guide whose steps only point at tabs that role can see", () => {
    const member = guidesLib.guideForRole("member", ["profile", "outreach"]);
    assert.ok(member.steps.length >= 3);
    assert.ok(member.steps.every((s) => !s.tab || ["profile", "outreach"].includes(s.tab)));
    // A Media Admin (base role member) also gets the photos step.
    const mediaAdmin = guidesLib.guideForRole("member", ["media", "profile", "outreach"]);
    assert.ok(mediaAdmin.steps.some((s) => s.tab === "media"));
    // A coordinator without the events capability gets no events step.
    const coord = guidesLib.guideForRole("chapter_coordinator", ["chapters", "reviews", "profile", "outreach"]);
    assert.ok(coord.steps.some((s) => s.tab === "reviews"));
    assert.ok(!coord.steps.some((s) => s.tab === "events"));
    assert.ok(guidesLib.guideForRole("core_admin", ["users", "reviews", "emails", "chapters"]).steps.length >= 4);
    // Unknown/custom base roles fall back to the member guide.
    assert.equal(guidesLib.guideForRole("something_else", ["profile"]).intro, guidesLib.ROLE_GUIDES.member.intro);
  });

  it("has plain tab names and a how-this-works list for every tab", () => {
    const admin = { id: "1", email: "a@x.org", displayName: "A", role: "core_admin", chapterCode: null, status: "active" };
    const allCaps = {
      events: true, cms: true, links: true, tlm: true, media: true, expenses: true,
      profile: true, configs: true, deploys: true, applications: true, roles: true, email: true,
    };
    const labels = tabsLib.visibleTabsForUser(admin, allCaps).map(([, label]) => label);
    for (const jargon of ["RBAC", "CMS", "B2", "TLM", "Oracle", "Deploys", "Config & Flags"]) {
      assert.ok(!labels.some((l) => l.includes(jargon)), `tab label still says ${jargon}`);
    }
    for (const [key, meta] of Object.entries(tabsLib.TAB_META)) {
      assert.ok(meta.steps.length >= 2, `${key} needs how-this-works steps`);
    }
  });

  it("turns technical server errors into everyday words and leaves plain ones alone", () => {
    const f = messagesLib.friendlyMessage;
    assert.match(f("Unauthorized"), /sign in again/);
    assert.match(f("Forbidden."), /permission/);
    assert.match(f("Forbidden for this chapter."), /your own chapter/);
    assert.match(f("Forbidden: Core Admin required."), /Only Core Admins/);
    assert.equal(f('Forbidden: "media" access is disabled for your account.'), "Your account can't use Photos & files. Ask a Core Admin if you need it.");
    assert.match(f("userId is required."), /form is missing/);
    assert.match(f("Failed to fetch"), /internet connection/);
    assert.equal(f("Plan not found."), "Plan not found.");
    assert.equal(f("This email is already registered for this event."), "This email is already registered for this event.");
    assert.match(f(""), /went wrong/);
  });
  it("builds the Overview: attention items, stats and shortcuts per role", () => {
    const ov = overviewLib;
    const coordInput = {
      today: "2026-12-20",
      accessRequests: 2,
      pageEdits: 1,
      reviewPlans: [
        { id: "a", title: "A", status: "submitted", startsOn: "2027-01-10" },
        { id: "b", title: "B", status: "report_submitted", startsOn: "2026-12-10" },
        { id: "c", title: "C", status: "approved", startsOn: "2027-01-05" },
      ],
      events: [
        { title: "E", starts_at: "2027-01-02T10:00:00Z", published: 1, registered_count: 3, capacity: 40, chapter_code: "in" },
        { title: "Past", starts_at: "2026-11-02T10:00:00Z", published: 1, registered_count: 9, capacity: 40, chapter_code: "in" },
      ],
    };
    const items = ov.attentionItems(coordInput).map((i) => i.text);
    assert.deepEqual(items, [
      "2 people are asking to join",
      "1 page edit to review",
      "1 outreach plan to approve",
      "1 outreach report ready to publish",
    ]);
    const stats = ov.overviewStats(coordInput, ["reviews", "events"]);
    assert.equal(stats.find((s) => s.tab === "reviews").value, "5");
    assert.equal(stats.find((s) => s.tab === "events").value, "1");

    const leader = ov.attentionItems({
      today: "2026-12-20",
      myPlans: [
        { id: "1", title: "Returned", status: "changes_requested", startsOn: "2027-01-01", reviewNote: "x" },
        { id: "2", title: "Soon", status: "approved", startsOn: "2026-12-22" },
        { id: "3", title: "Done", status: "approved", startsOn: "2026-12-01" },
      ],
      myPagePending: true,
    });
    assert.equal(leader[0].tone, "action");
    assert.ok(leader.some((i) => i.text === '"Done" has happened: add your report and photos'));
    assert.ok(leader.some((i) => i.text === '"Soon" is approved and happens in 2 days'));
    assert.ok(leader.some((i) => i.text === "Your page edits are waiting for your coordinator"));
    assert.deepEqual(ov.attentionItems({ today: "2026-12-20" }), []);

    assert.deepEqual(ov.quickActions(["profile", "outreach"]).map((a) => a.tab), ["outreach", "profile"]);
    assert.ok(ov.quickActions(["users", "reviews"]).every((a) => ["users", "reviews"].includes(a.tab)));
    // Overview always leads the tab list without changing the capability rules.
    assert.deepEqual(tabsLib.dashboardTabsWithOverview([["profile", "My page"]]).map(([k]) => k), ["overview", "profile"]);
  });
  it("treats the I-GYM coordinator (no chapter) as the organisation lead with full powers", async () => {
    const rbacLib = await loadTsModule("src/lib/rbac.ts");
    const globalCoord = { id: "g", email: "g@x.org", displayName: "G", role: "chapter_coordinator", chapterCode: null, status: "active" };
    const inCoord = { ...globalCoord, id: "i", chapterCode: "in" };
    const admin = { ...globalCoord, id: "a", role: "core_admin" };
    const member = { ...globalCoord, id: "m", role: "member", chapterCode: "in" };
    assert.equal(rbacLib.hasAllChapterScope(globalCoord), true);
    assert.equal(rbacLib.hasAllChapterScope(admin), true);
    assert.equal(rbacLib.hasAllChapterScope(inCoord), false);
    assert.equal(rbacLib.hasAllChapterScope(member), false);
    assert.equal(rbacLib.coversChapter(globalCoord, "ca"), true);
    assert.equal(rbacLib.coversChapter(inCoord, "ca"), false);
    assert.equal(rbacLib.coversChapter(inCoord, "IN"), true);
    assert.equal(rbacLib.coversChapter(member, "in"), false);
    assert.equal(rbacLib.canManageEvent(globalCoord, "ca"), true);
    assert.equal(rbacLib.canManageEvent(globalCoord, null), true);
    assert.equal(rbacLib.canCreateEvent(globalCoord, null), true);
    assert.equal(rbacLib.canManageEvent(inCoord, "ca"), false);
    // Leads I-GYM: full (Core Admin) powers, even though the role row is the
    // one-chapter coordinator template that switches admin features off.
    assert.equal(rbacLib.isLeadCoordinator(globalCoord), true);
    assert.equal(rbacLib.isLeadCoordinator(inCoord), false);
    assert.equal(rbacLib.isCoreAdmin(globalCoord), true);
    const leadTemplate = { configs: false, deploys: false, roles: false, applications: false, email: false, cms: true, events: true };
    const caps = rbacLib.resolveUserCapabilities({ ...globalCoord, roleCapabilities: leadTemplate });
    for (const k of ["roles", "configs", "deploys", "email", "applications", "cms", "events"]) assert.equal(caps[k], true, k);
    // A one-chapter coordinator keeps the template limits.
    const inCaps = rbacLib.resolveUserCapabilities({ ...inCoord, roleCapabilities: leadTemplate });
    assert.equal(inCaps.roles, false);
    assert.equal(inCaps.configs, false);
    assert.equal(rbacLib.isCoreAdmin(inCoord), false);
  });
  it("keeps demo mode off unless explicitly enabled, and never on the live hostname", async () => {
    const demo = await loadTsModule("src/lib/demo.ts");
    const local = new URL("http://127.0.0.1:8799/demo");
    const live = new URL("https://geohive.i-gymyouth.org/demo");
    const demoHost = new URL("https://geohive-demo.geohive.workers.dev/demo");
    assert.equal(demo.isDemoMode({}, local), false);
    assert.equal(demo.isDemoMode({ GEOHIVE_DEMO: "0" }, demoHost), false);
    assert.equal(demo.isDemoMode({ GEOHIVE_DEMO: "1" }, live), false);
    assert.equal(demo.isDemoMode({ GEOHIVE_DEMO: "1" }, local), true);
    assert.equal(demo.isDemoMode({ GEOHIVE_DEMO: "1" }, demoHost), true);

    // One coordinator, for every chapter.
    const coords = demo.DEMO_ACCOUNTS.filter((a) => a.role === "chapter_coordinator");
    assert.equal(coords.length, 1);
    assert.equal(coords[0].chapter, null);
    assert.equal(demo.findDemoAccount("nope"), null);

    const stmts = demo.demoSeedStatements(new Date("2026-12-20T00:00:00Z"));
    assert.ok(stmts.length >= 10);
    // The pending page edit is stored as valid JSON.
    const editJson = stmts.join("\n").match(/'(\{"slug":"in-apurva-patil"[^']*\})'/);
    assert.ok(editJson, "pending edit JSON present");
    assert.equal(JSON.parse(editJson[1]).slug, "in-apurva-patil");
  });

  it("lets a youth leader propose a new name, and keeps legacy pending edits safe", async () => {
    const leaders = await loadTsModule("src/lib/leaders.ts");
    const member = {
      full_name: "Old Name",
      slug: "in-old-name",
      institution: "",
      photo_url: "",
      bio: "",
      bio_md: "",
      research_interests: "",
      links_json: "{}",
    };
    const base = leaders.profileEditFromMember(member);
    assert.equal(base.fullName, "Old Name");

    const renamed = leaders.buildProfileEdit(base, { fullName: "  New Name  " });
    assert.equal(renamed.ok, true);
    assert.equal(renamed.edit.fullName, "New Name");

    // Too-short and over-long names are refused (same limits as the member sheet).
    assert.equal(leaders.buildProfileEdit(base, { fullName: "X" }).ok, false);
    assert.equal(leaders.buildProfileEdit(base, { fullName: "x".repeat(121) }).ok, false);
    assert.equal(leaders.buildProfileEdit(base, { fullName: "   " }).ok, false);
    // Omitting the name leaves the current one untouched.
    assert.equal(leaders.buildProfileEdit(base, {}).edit.fullName, "Old Name");

    // Pending edits stored before names were editable fall back to the live name.
    const legacy = leaders.parsePendingProfile(JSON.stringify({ slug: "in-old-name" }), "Old Name");
    assert.equal(legacy.fullName, "Old Name");
    const pending = leaders.parsePendingProfile(JSON.stringify({ fullName: "New Name" }), "Old Name");
    assert.equal(pending.fullName, "New Name");
  });

  it("keeps a linked login name and public name in step (one person, one name)", async () => {
    const members = await loadTsModule("src/lib/members.ts");
    const calls = [];
    const fakeDb = {
      prepare(sql) {
        calls.push({ sql });
        return {
          bind(...args) {
            calls.push({ bind: args });
            return { run: async () => {} };
          },
        };
      },
    };

    // Public name -> login name (explicit value, trimmed).
    await members.syncUserDisplayName(fakeDb, "usr_1", "  New Name ");
    assert.match(calls[0].sql, /UPDATE users[\s\S]*SET display_name = \?1/);
    assert.deepEqual(calls[1].bind, ["New Name", "usr_1"]);

    // Blank names never overwrite either column.
    calls.length = 0;
    await members.syncUserDisplayName(fakeDb, "usr_1", "   ");
    await members.syncMemberFullName(fakeDb, "usr_1", "");
    assert.equal(calls.length, 0);

    // Public name -> login name, derived from the member record (link paths).
    await members.syncUserDisplayNameFromMember(fakeDb, "cm_1");
    assert.match(calls[0].sql, /SELECT full_name FROM chapter_members/);
    assert.deepEqual(calls[1].bind, ["cm_1"]);

    // Login name -> public name (admin login-name edit).
    calls.length = 0;
    await members.syncMemberFullName(fakeDb, "usr_1", "Login Name");
    assert.match(calls[0].sql, /UPDATE chapter_members[\s\S]*SET full_name = \?1/);
    assert.deepEqual(calls[1].bind, ["Login Name", "usr_1"]);
  });

  it("keeps the outreach story format identical in editor, preview and publishing", async () => {
    const st = await loadTsModule("src/lib/outreach-story.ts");
    const md = st.joinStory("  The summary.  ", ["First para.", "", "Second\n\n\npara."]);
    assert.equal(md, "The summary.\n\nFirst para.\n\nSecond\npara.");
    assert.deepEqual(st.splitStory(md), { summary: "The summary.", paragraphs: ["First para.", "Second\npara."] });
    assert.deepEqual(st.splitStory(""), { summary: "", paragraphs: [] });
    const imgs = Array.from({ length: 7 }, (_, i) => ({ url: `/u/${i}.webp`, alt: "", caption: "" }));
    assert.deepEqual(st.storyImageLayouts(imgs).map((i) => i.layout), ["lead", "wide", "wide", "wide", "wide", "more", "more"]);
  });
});
