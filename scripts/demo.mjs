// GeoHive local demo: the built worker + a throwaway local D1 full of sample
// data, and a launcher page with one-click sign-in as each demo role.
//
//   npm run demo           build, then start (keeps demo data between runs)
//   npm run demo:reset     wipe the demo data and start fresh
//
// Everything runs on this computer only: the database lives in .demo/ (git-
// ignored), no production secrets are used, nothing is sent to Cloudflare,
// and the app code is unchanged. The launcher signs you in by setting the same
// signed session cookie a real sign-in would, using a random local secret.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const DEMO_DIR = path.join(ROOT, ".demo");
const HOST = "127.0.0.1";
const APP_PORT = Number(process.env.DEMO_APP_PORT || 8799);
const LAUNCHER_PORT = Number(process.env.DEMO_LAUNCHER_PORT || 8800);
const APP = `http://${HOST}:${APP_PORT}`;
const LAUNCHER = `http://${HOST}:${LAUNCHER_PORT}`;
const CONFIG = path.join(ROOT, "dist", "server", "wrangler.json");
const ENTRY = path.join(ROOT, "dist", "server", "entry.mjs");
const WRANGLER = path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");

if (!fs.existsSync(CONFIG)) {
  console.error("No build found. Run `npm run demo` (it builds first) or `npm run build`.");
  process.exit(1);
}
if (process.argv.includes("--reset")) {
  fs.rmSync(DEMO_DIR, { recursive: true, force: true });
  console.log("Demo data wiped.");
}
fs.mkdirSync(DEMO_DIR, { recursive: true });

const secretFile = path.join(DEMO_DIR, "secret.txt");
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString("hex"));
const SECRET = fs.readFileSync(secretFile, "utf8").trim();

const d1 = (args) =>
  execFileSync(process.execPath, [WRANGLER, "d1", ...args, "--local", "--config", CONFIG, "--persist-to", DEMO_DIR], {
    cwd: ROOT,
    input: "y\n",
    stdio: ["pipe", "pipe", "pipe"],
  });

// ---------------------------------------------------------------- accounts
export const DEMO_ACCOUNTS = [
  {
    key: "admin",
    id: "usr_demo_admin",
    email: "demo-admin@example.org",
    name: "Asha Verma",
    role: "core_admin",
    chapter: null,
    label: "Core Admin",
    blurb: "Sees and changes everything: people & roles, every chapter, emails to approve, settings.",
  },
  {
    key: "coordinator",
    id: "usr_demo_coord",
    email: "demo-coordinator@example.org",
    name: "Rhea Menon",
    role: "chapter_coordinator",
    chapter: "in",
    label: "Chapter Coordinator · India",
    blurb: "Has things waiting in Reviews: an access request, a page edit, an outreach plan and a report.",
  },
  {
    key: "coordinator-ca",
    id: "usr_demo_coord_ca",
    email: "demo-coordinator-ca@example.org",
    name: "Liam Chen",
    role: "chapter_coordinator",
    chapter: "ca",
    label: "Chapter Coordinator · Canada",
    blurb: "Same role, different chapter: shows that coordinators only see their own chapter.",
  },
  {
    key: "leader",
    id: "usr_demo_leader",
    email: "demo-leader@example.org",
    name: "Apurva Patil",
    role: "member",
    chapter: "in",
    label: "Youth Leader · India",
    blurb: "Linked to a member entry: edits their page and has outreach in every stage.",
  },
  {
    key: "media",
    id: "usr_demo_media",
    email: "demo-media@example.org",
    name: "Kiran Das",
    role: "media_admin",
    chapter: null,
    label: "Media Admin",
    blurb: "Photos & files only, plus their own page and outreach.",
  },
];

const q = (v) => (v === null || v === undefined ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);
const days = (n) => new Date(Date.now() + n * 86400000);
const isoAt = (n, hour) => {
  const d = days(n);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};
const dateOnly = (n) => days(n).toISOString().slice(0, 10);

function seedSql() {
  const users = DEMO_ACCOUNTS.map(
    (a) => `(${q(a.id)}, ${q(a.email)}, ${q(a.name)}, ${q(a.role)}, ${q(a.chapter)}, 'active')`,
  ).join(",\n  ");

  const pendingEdit = JSON.stringify({
    slug: "in-apurva-patil",
    institution: "Fergusson College, Pune",
    photoUrl: "",
    bio: "Geology student and science communicator in Pune.",
    bioMd:
      "I study geology at Fergusson College and run hands-on rock and mineral sessions for school students.\n\n- Interested in the Deccan Traps\n- Mentor for the Earth Science Olympiad",
    researchInterests: "Volcanology, Science communication",
    linksJson: "{}",
  });

  return `
INSERT OR IGNORE INTO users (id, email, display_name, role, chapter_code, status) VALUES
  ${users};

INSERT OR IGNORE INTO chapters (code, name, flag, lat, lng, published) VALUES
  ('in', 'India', 'IN', 20.59, 78.96, 1),
  ('ca', 'Canada', 'CA', 56.13, -106.35, 1),
  ('gb', 'United Kingdom', 'GB', 55.38, -3.44, 1),
  ('ke', 'Kenya', 'KE', -0.02, 37.91, 1),
  ('br', 'Brazil', 'BR', -14.24, -51.93, 1);

INSERT OR IGNORE INTO chapter_members
  (id, chapter_code, full_name, role_title, user_id, slug, published, is_lead, sort_order, institution, bio, research_interests, pending_json, pending_submitted_at)
VALUES
  ('cm_demo_rhea', 'in', 'Rhea Menon', 'Chapter Coordinator', 'usr_demo_coord', 'in-rhea-menon', 1, 1, 0, 'IISER Pune', 'Coordinates I-GYM India.', 'Geochemistry', NULL, NULL),
  ('cm_demo_apurva', 'in', 'Apurva Patil', 'Youth Leader', 'usr_demo_leader', 'in-apurva-patil', 1, 0, 1, 'Fergusson College', 'Geology student in Pune.', 'Volcanology', ${q(pendingEdit)}, ${q(isoAt(-1, 9))}),
  ('cm_demo_meera', 'in', 'Meera Rao', 'Youth Leader', NULL, 'in-meera-rao', 1, 0, 2, 'University of Mysore', 'Studies sedimentology.', '', NULL, NULL),
  ('cm_demo_arjun', 'in', 'Arjun Nair', 'Youth Leader', NULL, 'in-arjun-nair', 1, 0, 3, 'IIT Bombay', 'Remote sensing and GIS.', 'GIS', NULL, NULL),
  ('cm_demo_sara', 'in', 'Sara Thomas', 'Youth Leader', NULL, 'in-sara-thomas', 0, 0, 4, '', '', '', NULL, NULL),
  ('cm_demo_kiran', 'in', 'Kiran Das', 'Media Lead', 'usr_demo_media', 'in-kiran-das', 1, 0, 5, 'Jadavpur University', 'Photographs field trips.', '', NULL, NULL),
  ('cm_demo_liam', 'ca', 'Liam Chen', 'Chapter Coordinator', 'usr_demo_coord_ca', 'ca-liam-chen', 1, 1, 0, 'University of British Columbia', 'Coordinates I-GYM Canada.', 'Glaciology', NULL, NULL),
  ('cm_demo_maya', 'ca', 'Maya Lin', 'Youth Leader', NULL, 'ca-maya-lin', 1, 0, 1, 'McGill University', 'Hydrogeology.', '', NULL, NULL),
  ('cm_demo_oliver', 'gb', 'Oliver Hughes', 'Chapter Coordinator', NULL, 'gb-oliver-hughes', 1, 1, 0, 'University of Leeds', '', '', NULL, NULL),
  ('cm_demo_amani', 'ke', 'Amani Wanjiru', 'Chapter Coordinator', NULL, 'ke-amani-wanjiru', 1, 1, 0, 'University of Nairobi', '', '', NULL, NULL),
  ('cm_demo_lucas', 'br', 'Lucas Silva', 'Youth Leader', NULL, 'br-lucas-silva', 1, 0, 0, 'Universidade de São Paulo', '', '', NULL, NULL);

INSERT OR IGNORE INTO events
  (id, slug, title, summary, description_md, event_type, chapter_code, location_text, is_virtual, starts_at, ends_at, timezone, registration_mode, capacity, registered_count, published, registration_required, created_by)
VALUES
  ('evt_demo_rocks', 'rocks-and-minerals-workshop-pune', 'Rocks & Minerals Workshop', 'A hands-on afternoon identifying rocks and minerals for school students.',
   'Bring curiosity; we bring the samples.\n\n- Mineral hardness and streak tests\n- Building a mini field kit\n- Q&A with geology students',
   'workshop', 'in', 'Fergusson College, Pune', 0, ${q(isoAt(21, 9))}, ${q(isoAt(21, 12))}, 'Asia/Kolkata', 'open', 40, 3, 1, 1, 'usr_demo_coord'),
  ('evt_demo_glaciers', 'glaciers-of-the-rockies-webinar', 'Glaciers of the Rockies', 'An online talk on how mountain glaciers are changing, with time for questions.',
   'A 60-minute talk followed by questions.\n\n- How glaciers form and move\n- What field measurements show\n- How to get involved in monitoring',
   'webinar', 'ca', 'Online', 1, ${q(isoAt(35, 18))}, ${q(isoAt(35, 19))}, 'America/Vancouver', 'open', 200, 1, 1, 1, 'usr_demo_coord_ca'),
  ('evt_demo_deccan', 'field-day-deccan-traps', 'Field Day: Deccan Traps', 'A guided field day to basalt outcrops near Pune (draft, not yet published).',
   'Draft plan for a field day.', 'fieldtrip', 'in', 'Sinhagad, Pune', 0, ${q(isoAt(49, 4))}, ${q(isoAt(49, 11))}, 'Asia/Kolkata', 'approval', 25, 0, 0, 1, 'usr_demo_coord'),
  ('evt_demo_olympiad', 'earth-science-olympiad-prep', 'Earth Science Olympiad Prep', 'Practice session for students preparing for the Earth Science Olympiad.',
   'Past papers and tips.', 'workshop', NULL, 'Online', 1, ${q(isoAt(-25, 14))}, ${q(isoAt(-25, 16))}, 'UTC', 'open', 100, 0, 1, 1, 'usr_demo_admin');

INSERT OR IGNORE INTO registrations (id, event_id, full_name, email, country_or_city, affiliation, status, ticket_code, email_delivery_status) VALUES
  ('reg_demo_1', 'evt_demo_rocks', 'Ishaan Kulkarni', 'ishaan@example.org', 'Pune, India', 'St. Mary''s School', 'confirmed', 'DEMO-ROCK-0001', 'sent'),
  ('reg_demo_2', 'evt_demo_rocks', 'Ananya Joshi', 'ananya@example.org', 'Pune, India', 'St. Mary''s School', 'confirmed', 'DEMO-ROCK-0002', 'sent'),
  ('reg_demo_3', 'evt_demo_rocks', 'Rohan Shah', 'rohan@example.org', 'Mumbai, India', 'Independent', 'waitlisted', 'DEMO-ROCK-0003', 'sent'),
  ('reg_demo_4', 'evt_demo_glaciers', 'Emma Roy', 'emma@example.org', 'Calgary, Canada', 'University of Calgary', 'confirmed', 'DEMO-GLAC-0001', 'sent');

INSERT OR IGNORE INTO outreach_items (id, chapter_code, title, summary, date_label, published, slug, kicker, byline_name, lede, body_md, sort_order, leader_member_id) VALUES
  ('oi_demo_story', 'in', 'Fossils in the Classroom', 'Grade 7 students handled real fossils and learned how they form.', ${q(dateOnly(-40))}, 1,
   'fossils-in-the-classroom', 'Outreach story', 'Apurva Patil', 'Thirty-two Grade 7 students handled real fossils and learned how they form.',
   'We brought ammonites, trilobite casts and petrified wood to a school in Pune.\n\nStudents sorted fossils by age and made plaster casts to take home.', 0, 'cm_demo_apurva');

INSERT OR IGNORE INTO outreach_plans
  (id, chapter_code, leader_member_id, created_by, title, starts_on, place, venue, audience, expected_reach, goals, team, needs, status, review_note, report_md, actual_reach)
VALUES
  ('opl_demo_draft', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Volcano Day at Kendriya Vidyalaya', ${q(dateOnly(60))}, 'Pune', 'KV Pune, science lab', 'Grade 8 students', 45,
   'Model eruptions and a short talk on the Deccan Traps.', 'Arjun Nair', 'Baking soda, clay, a projector', 'draft', '', '', 0),
  ('opl_demo_submitted', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Rock Detectives Club', ${q(dateOnly(30))}, 'Pune', 'St. Mary''s School library', 'Grade 6 students', 30,
   'A weekly club where students identify rocks with a hand lens and streak plate.', 'Meera Rao', 'Ten hand lenses', 'submitted', '', '', 0),
  ('opl_demo_changes', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Soil Science Fair Stall', ${q(dateOnly(45))}, 'Pune', 'City science fair', 'Families', 150,
   'A stall showing soil layers in jars.', '', '', 'changes_requested', 'Please add who will staff the stall and for how long.', '', 0),
  ('opl_demo_approved', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Mineral Hunt at the Museum', ${q(dateOnly(14))}, 'Pune', 'Deccan College museum', 'Grade 5 to 7 students', 60,
   'A guided mineral treasure hunt through the museum.', 'Kiran Das', 'Printed worksheets', 'approved', 'Looks great. Share photos afterwards!', '', 0),
  ('opl_demo_report', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Earthquake Safety Talk', ${q(dateOnly(-7))}, 'Pune', 'Community hall, Kothrud', 'Parents and children', 80,
   'Explain why earthquakes happen and what to do.', '', '', 'report_submitted', '',
   'Around 70 parents and children came. We used a shake table made from jelly to show how buildings respond.\n\nMany families asked for a follow-up session on floods.', 70),
  ('opl_demo_ca', 'ca', 'cm_demo_maya', 'usr_demo_coord_ca', 'Groundwater in a Bottle', ${q(dateOnly(25))}, 'Montreal', 'Public library', 'Families', 40,
   'Show how aquifers store water using clear bottles and gravel.', '', '', 'submitted', '', '', 0);

INSERT OR IGNORE INTO access_requests (id, email, firebase_uid, full_name, chapter_code, member_id, message, status) VALUES
  ('acr_demo_meera', 'meera.rao@example.org', 'demo-fb-meera', 'Meera Rao', 'in', 'cm_demo_meera', 'That is me on the India page. I would like to plan an outreach.', 'pending'),
  ('acr_demo_daniel', 'daniel.okafor@example.org', 'demo-fb-daniel', 'Daniel Okafor', 'ke', NULL, 'New youth leader in Nairobi, introduced by Amani.', 'pending');

INSERT OR IGNORE INTO tlm_collections (id, slug, title, summary, description_md, visibility, published, created_by) VALUES
  ('tlm_demo_intro', 'intro-to-rocks', 'Introduction to Rocks', 'A short, open module on the three rock types.', 'Start here if you are new to geology.', 'public', 1, 'usr_demo_admin');

INSERT OR IGNORE INTO tlm_items (id, collection_id, title, item_type, content_md, resource_url, sort_order, is_required) VALUES
  ('tlm_demo_item1', 'tlm_demo_intro', 'The rock cycle', 'markdown', 'Rocks are igneous, sedimentary or metamorphic, and slowly change from one type to another.\n\n- Igneous: cooled from melt\n- Sedimentary: layers of particles\n- Metamorphic: changed by heat and pressure', '', 0, 1),
  ('tlm_demo_item2', 'tlm_demo_intro', 'Further reading', 'link', 'An open textbook chapter on rocks.', 'https://opengeology.org/textbook/', 1, 0);
`;
}

const marker = path.join(DEMO_DIR, "seeded.txt");
console.log("Preparing the demo database…");
d1(["migrations", "apply", "geohive-db"]);
if (!fs.existsSync(marker)) {
  const sqlFile = path.join(DEMO_DIR, "seed.sql");
  fs.writeFileSync(sqlFile, seedSql());
  d1(["execute", "geohive-db", "--file", sqlFile]);
  fs.writeFileSync(marker, new Date().toISOString());
  console.log("Sample data added.");
}

const { unstable_startWorker } = await import(
  pathToFileURL(path.join(ROOT, "node_modules", "wrangler", "wrangler-dist", "cli.js")).href
);
const worker = await unstable_startWorker({
  config: CONFIG,
  entrypoint: ENTRY,
  envFiles: [],
  bindings: {
    TICKET_SIGNING_SECRET: { type: "secret_text", value: SECRET },
    FIREBASE_SERVICE_ACCOUNT: { type: "secret_text", value: "" },
    BOOTSTRAP_ADMIN_EMAILS: { type: "secret_text", value: "" },
    GITHUB_TOKEN: { type: "secret_text", value: "" },
    B2_ENDPOINT: { type: "secret_text", value: "" },
  },
  dev: { persist: DEMO_DIR, logLevel: "error", server: { hostname: HOST, port: APP_PORT } },
});
await worker.ready;

// Same format as signPayload() in src/lib/tickets.ts: base64url(json).base64url(hmac).
const b64u = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function sessionCookie(account) {
  const body = b64u(
    JSON.stringify({
      uid: account.id,
      email: account.email,
      exp: Math.floor(Date.now() / 1000) + 12 * 3600,
      jti: crypto.randomUUID(),
    }),
  );
  return `${body}.${b64u(crypto.createHmac("sha256", SECRET).update(body).digest())}`;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const launcherPage = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GeoHive demo accounts</title>
<style>
  body { margin: 0; font-family: Figtree, "Segoe UI", system-ui, sans-serif; background: #F8F1E3; color: #2B1D12; }
  main { max-width: 860px; margin: 0 auto; padding: 48px 24px 64px; }
  .eyebrow { font: 12px/1 "IBM Plex Mono", Consolas, monospace; letter-spacing: .14em; text-transform: uppercase; color: #B04E17; }
  h1 { font-family: Fraunces, Georgia, serif; font-size: 40px; margin: 10px 0 8px; }
  p { line-height: 1.6; color: #5F4A38; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 14px; margin: 28px 0; }
  a.acct { display: flex; flex-direction: column; gap: 6px; padding: 18px 20px; background: #FFFBF3; border: 1px solid rgba(43,29,18,.16);
    border-radius: 4px; text-decoration: none; color: inherit; transition: border-color .15s, transform .15s; }
  a.acct:hover { border-color: #B04E17; transform: translateY(-2px); }
  .role { font: 11px/1 "IBM Plex Mono", Consolas, monospace; letter-spacing: .1em; text-transform: uppercase; color: #B04E17; }
  .name { font-family: Fraunces, Georgia, serif; font-size: 22px; }
  .blurb { font-size: 14px; color: #5F4A38; line-height: 1.5; }
  .go { margin-top: auto; font-weight: 600; color: #B04E17; font-size: 14px; }
  .note { border-left: 3px solid #B04E17; background: #FFFBF3; padding: 12px 16px; font-size: 14px; }
  .links a { color: #B04E17; margin-right: 18px; font-weight: 600; }
</style></head>
<body><main>
  <span class="eyebrow">GeoHive · local demo</span>
  <h1>Pick an account to try</h1>
  <p>This is a private copy of GeoHive running on your computer with sample data. Nothing you do here touches the
  live site or its database, so click anything.</p>
  <div class="grid">
    ${DEMO_ACCOUNTS.map(
      (a) => `<a class="acct" href="/as/${a.key}">
      <span class="role">${esc(a.label)}</span>
      <span class="name">${esc(a.name)}</span>
      <span class="blurb">${esc(a.blurb)}</span>
      <span class="go">Sign in as ${esc(a.name.split(" ")[0])} &rarr;</span></a>`,
    ).join("\n    ")}
  </div>
  <p class="links"><a href="${APP}/">Public home</a><a href="${APP}/events">Events</a><a href="${APP}/help">Help</a><a href="/signout">Sign out</a></p>
  <p class="note">To switch account, come back to this page (${LAUNCHER}) and pick another. Photo uploads and outgoing emails
  are switched off in the demo because they need the live storage and email keys. To start over with fresh sample data, stop
  the demo and run <code>npm run demo:reset</code>.</p>
</main></body></html>`;

const launcher = http.createServer((req, res) => {
  const url = new URL(req.url || "/", LAUNCHER);
  const as = url.pathname.match(/^\/as\/([a-z-]+)$/);
  if (as) {
    const account = DEMO_ACCOUNTS.find((a) => a.key === as[1]);
    if (!account) {
      res.writeHead(404).end("Unknown demo account");
      return;
    }
    // Cookies are shared across ports on the same host, so this signs you in on the app.
    res.writeHead(302, {
      "Set-Cookie": `geohive_session=${sessionCookie(account)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`,
      Location: `${APP}/dashboard`,
    });
    res.end();
    return;
  }
  if (url.pathname === "/signout") {
    res.writeHead(302, { "Set-Cookie": "geohive_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0", Location: "/" });
    res.end();
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(launcherPage());
});
launcher.listen(LAUNCHER_PORT, HOST);

console.log(`
GeoHive demo is running.

  Demo accounts:  ${LAUNCHER}
  The app:        ${APP}

Press Ctrl+C to stop.`);

const stop = async () => {
  launcher.close();
  await worker.dispose().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
