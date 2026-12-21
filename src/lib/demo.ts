import type { GeoHiveEnv } from "./types";

// GeoHive demo mode: one-click sign-in as sample accounts on a copy of GeoHive
// with sample data. Used by `npm run demo` (local) and the separate demo
// Worker (geohive-demo). It is OFF unless the Worker has GEOHIVE_DEMO = "1",
// and it refuses to run on the production hostname even then, so the live
// site can never hand out sessions.

export const PRODUCTION_HOSTS = ["geohive.i-gymyouth.org"];

export function isDemoMode(env: Partial<GeoHiveEnv> & { GEOHIVE_DEMO?: string }, url: URL): boolean {
  if (String(env.GEOHIVE_DEMO ?? "").trim() !== "1") return false;
  return !PRODUCTION_HOSTS.includes(url.hostname.toLowerCase());
}

export interface DemoAccount {
  key: string;
  id: string;
  email: string;
  name: string;
  role: string;
  chapter: string | null;
  label: string;
  blurb: string;
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    key: "admin",
    id: "usr_demo_admin",
    email: "demo-admin@example.org",
    name: "Asha Verma",
    role: "core_admin",
    chapter: null,
    label: "Core Admin · technical team",
    blurb: "Runs GeoHive behind the scenes: people & roles, settings, emails to approve. Same access as the coordinator.",
  },
  {
    key: "coordinator",
    id: "usr_demo_coord",
    email: "demo-coordinator@example.org",
    name: "Rhea Menon",
    role: "chapter_coordinator",
    chapter: null,
    label: "I-GYM Coordinator",
    blurb: "Leads I-GYM and can do everything. Reviews has join requests, a page edit, outreach plans and a story waiting.",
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

/**
 * Sample landscape photos for demo stories: the Wikimedia Commons images
 * i-gymyouth.org already uses (credits in igymweb feature-photo-credits.json),
 * served same-origin through /api/demo/media/sample/<code>.
 */
export const DEMO_SAMPLE_PHOTOS = [
  { code: "at", src: "/api/media/public/public/global/2026-12/6ca312374f18-at.webp", caption: "Sample photo: Grossglockner, Austria (Michieliosios, CC BY-SA 3.0)" },
  { code: "au", src: "/api/media/public/public/global/2026-12/ba2c95fa1815-au.webp", caption: "Sample photo: Uluru, Australia (Ek2030372672, CC BY-SA 4.0)" },
  { code: "br", src: "/api/media/public/public/global/2026-12/42cc8611b0f1-br.webp", caption: "Sample photo: Iguaçu Falls, Brazil (Mariordo, CC BY-SA 4.0)" },
  { code: "by", src: "/api/media/public/public/global/2026-12/146c35f60731-by.webp", caption: "Sample photo: Salihorsk potash spoil heaps, Belarus (Homoatrox, CC BY-SA 4.0)" },
  { code: "cl", src: "/api/media/public/public/global/2026-12/f4a3afc3b5f6-cl.webp", caption: "Sample photo: Salar de Atacama, Chile (Francesco Mocellin, CC BY-SA 3.0)" },
  { code: "de", src: "/api/media/public/public/global/2026-12/6e3fdbaf3538-de.webp", caption: "Sample photo: Messel Pit oil shale, Germany (Amaltheus, CC BY-SA 4.0)" },
  { code: "ee", src: "/api/media/public/public/global/2026-12/c2ec459214e2-ee.webp", caption: "Sample photo: Kaali crater, Estonia (Mannobult, CC BY-SA 3.0)" },
  { code: "fi", src: "/api/media/public/public/global/2026-12/de1d517cbeee-fi.webp", caption: "Sample photo: Kvarken Archipelago, Finland (kallerna, CC BY-SA 4.0)" },
];

function samplePhotosJson(codes: string[]): string {
  return JSON.stringify(
    codes
      .map((c) => DEMO_SAMPLE_PHOTOS.find((p) => p.code === c))
      .filter(Boolean)
      .map((p) => ({ url: `/api/demo/media/sample/${p!.code}`, alt: p!.caption.replace(/^Sample photo: /, ""), caption: p!.caption })),
  );
}

export function findDemoAccount(key: string | null | undefined): DemoAccount | null {
  return DEMO_ACCOUNTS.find((a) => a.key === key) ?? null;
}

const q = (v: string | number | null | undefined): string =>
  v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`;

/** Sample data as individual SQL statements, with dates relative to `now`. */
export function demoSeedStatements(now = new Date()): string[] {
  const days = (n: number) => new Date(now.getTime() + n * 86400000);
  const isoAt = (n: number, hour: number) => {
    const d = days(n);
    d.setUTCHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const dateOnly = (n: number) => days(n).toISOString().slice(0, 10);

  const pendingEdit = JSON.stringify({
    slug: "in-apurva-patil",
    fullName: "Apurva Patil",
    institution: "Fergusson College, Pune",
    photoUrl: "",
    bio: "Geology student and science communicator in Pune.",
    bioMd:
      "I study geology at Fergusson College and run hands-on rock and mineral sessions for school students.\n\n- Interested in the Deccan Traps\n- Mentor for the Earth Science Olympiad",
    researchInterests: "Volcanology, Science communication",
    linksJson: "{}",
  });

  const s: string[] = [];
  s.push(
    `INSERT OR IGNORE INTO users (id, email, display_name, role, chapter_code, status) VALUES ${DEMO_ACCOUNTS.map(
      (a) => `(${q(a.id)}, ${q(a.email)}, ${q(a.name)}, ${q(a.role)}, ${q(a.chapter)}, 'active')`,
    ).join(", ")}`,
  );
  s.push(`INSERT OR IGNORE INTO chapters (code, name, flag, lat, lng, published) VALUES
    ('in', 'India', 'IN', 20.59, 78.96, 1), ('ca', 'Canada', 'CA', 56.13, -106.35, 1),
    ('gb', 'United Kingdom', 'GB', 55.38, -3.44, 1), ('ke', 'Kenya', 'KE', -0.02, 37.91, 1),
    ('br', 'Brazil', 'BR', -14.24, -51.93, 1)`);
  s.push(`INSERT OR IGNORE INTO chapter_members
    (id, chapter_code, full_name, role_title, user_id, slug, published, is_lead, sort_order, institution, bio, research_interests, pending_json, pending_submitted_at)
    VALUES
    ('cm_demo_rhea', 'in', 'Rhea Menon', 'I-GYM Coordinator', 'usr_demo_coord', 'in-rhea-menon', 1, 1, 0, 'IISER Pune', 'Coordinates I-GYM across all chapters.', 'Geochemistry', NULL, NULL),
    ('cm_demo_apurva', 'in', 'Apurva Patil', 'Youth Leader', 'usr_demo_leader', 'in-apurva-patil', 1, 0, 1, 'Fergusson College', 'Geology student in Pune.', 'Volcanology', ${q(pendingEdit)}, ${q(isoAt(-1, 9))}),
    ('cm_demo_meera', 'in', 'Meera Rao', 'Youth Leader', NULL, 'in-meera-rao', 1, 0, 2, 'University of Mysore', 'Studies sedimentology.', '', NULL, NULL),
    ('cm_demo_arjun', 'in', 'Arjun Nair', 'Youth Leader', NULL, 'in-arjun-nair', 1, 0, 3, 'IIT Bombay', 'Remote sensing and GIS.', 'GIS', NULL, NULL),
    ('cm_demo_sara', 'in', 'Sara Thomas', 'Youth Leader', NULL, 'in-sara-thomas', 0, 0, 4, '', '', '', NULL, NULL),
    ('cm_demo_kiran', 'in', 'Kiran Das', 'Media Lead', 'usr_demo_media', 'in-kiran-das', 1, 0, 5, 'Jadavpur University', 'Photographs field trips.', '', NULL, NULL),
    ('cm_demo_liam', 'ca', 'Liam Chen', 'Chapter Lead', NULL, 'ca-liam-chen', 1, 1, 0, 'University of British Columbia', 'Leads I-GYM Canada.', 'Glaciology', NULL, NULL),
    ('cm_demo_maya', 'ca', 'Maya Lin', 'Youth Leader', NULL, 'ca-maya-lin', 1, 0, 1, 'McGill University', 'Hydrogeology.', '', NULL, NULL),
    ('cm_demo_oliver', 'gb', 'Oliver Hughes', 'Chapter Lead', NULL, 'gb-oliver-hughes', 1, 1, 0, 'University of Leeds', '', '', NULL, NULL),
    ('cm_demo_amani', 'ke', 'Amani Wanjiru', 'Chapter Lead', NULL, 'ke-amani-wanjiru', 1, 1, 0, 'University of Nairobi', '', '', NULL, NULL),
    ('cm_demo_lucas', 'br', 'Lucas Silva', 'Youth Leader', NULL, 'br-lucas-silva', 1, 0, 0, 'Universidade de São Paulo', '', '', NULL, NULL)`);
  s.push(`INSERT OR IGNORE INTO events
    (id, slug, title, summary, description_md, event_type, chapter_code, location_text, is_virtual, starts_at, ends_at, timezone, registration_mode, capacity, registered_count, published, registration_required, created_by)
    VALUES
    ('evt_demo_rocks', 'rocks-and-minerals-workshop-pune', 'Rocks & Minerals Workshop', 'A hands-on afternoon identifying rocks and minerals for school students.',
     'Bring curiosity; we bring the samples.\n\n- Mineral hardness and streak tests\n- Building a mini field kit\n- Q&A with geology students',
     'workshop', 'in', 'Fergusson College, Pune', 0, ${q(isoAt(21, 9))}, ${q(isoAt(21, 12))}, 'Asia/Kolkata', 'open', 40, 3, 1, 1, 'usr_demo_coord'),
    ('evt_demo_glaciers', 'glaciers-of-the-rockies-webinar', 'Glaciers of the Rockies', 'An online talk on how mountain glaciers are changing, with time for questions.',
     'A 60-minute talk followed by questions.\n\n- How glaciers form and move\n- What field measurements show\n- How to get involved in monitoring',
     'webinar', 'ca', 'Online', 1, ${q(isoAt(35, 18))}, ${q(isoAt(35, 19))}, 'America/Vancouver', 'open', 200, 1, 1, 1, 'usr_demo_coord'),
    ('evt_demo_deccan', 'field-day-deccan-traps', 'Field Day: Deccan Traps', 'A guided field day to basalt outcrops near Pune (draft, not yet published).',
     'Draft plan for a field day.', 'fieldtrip', 'in', 'Sinhagad, Pune', 0, ${q(isoAt(49, 4))}, ${q(isoAt(49, 11))}, 'Asia/Kolkata', 'approval', 25, 0, 0, 1, 'usr_demo_coord'),
    ('evt_demo_olympiad', 'earth-science-olympiad-prep', 'Earth Science Olympiad Prep', 'Practice session for students preparing for the Earth Science Olympiad.',
     'Past papers and tips.', 'workshop', NULL, 'Online', 1, ${q(isoAt(-25, 14))}, ${q(isoAt(-25, 16))}, 'UTC', 'open', 100, 0, 1, 1, 'usr_demo_admin')`);
  s.push(`INSERT OR IGNORE INTO registrations (id, event_id, full_name, email, country_or_city, affiliation, status, ticket_code, email_delivery_status) VALUES
    ('reg_demo_1', 'evt_demo_rocks', 'Ishaan Kulkarni', 'ishaan@example.org', 'Pune, India', 'St. Mary''s School', 'confirmed', 'DEMO-ROCK-0001', 'sent'),
    ('reg_demo_2', 'evt_demo_rocks', 'Ananya Joshi', 'ananya@example.org', 'Pune, India', 'St. Mary''s School', 'confirmed', 'DEMO-ROCK-0002', 'sent'),
    ('reg_demo_3', 'evt_demo_rocks', 'Rohan Shah', 'rohan@example.org', 'Mumbai, India', 'Independent', 'waitlisted', 'DEMO-ROCK-0003', 'sent'),
    ('reg_demo_4', 'evt_demo_glaciers', 'Emma Roy', 'emma@example.org', 'Calgary, Canada', 'University of Calgary', 'confirmed', 'DEMO-GLAC-0001', 'sent')`);
  const storyPublished = [
    "Thirty-two Grade 7 students handled real fossils and learned how they form.",
    "We brought ammonites, trilobite casts and petrified wood to a school in Pune. Each group got a tray of fossils and a magnifying glass.",
    "Students sorted the fossils by age on a timeline we drew across the classroom floor, then made plaster casts to take home.",
    "The best question of the day: if a fossil is a rock, how do we know it was alive? We ended up talking about cells, minerals and time.",
  ].join("\n\n");
  const storyReport = [
    "Around 70 parents and children came to learn why earthquakes happen and what to do when one strikes.",
    "We started with a short talk on plate boundaries using a map of India and the Himalaya, then moved to hands-on demonstrations.",
    "A shake table made from a tray of jelly showed how tall and short buildings respond differently. Children built towers from cards and tested them.",
    "We finished with a drill: drop, cover and hold on. Many families asked for a follow-up session on floods, which we are now planning.",
  ].join("\n\n");
  const storyDraft = [
    "Sixty students hunted for minerals across the museum's galleries using a worksheet of clues.",
    "Each clue described a mineral's colour, hardness or shape, and teams had to find and sketch it.",
  ].join("\n\n");
  const publishedImages = JSON.stringify(
    JSON.parse(samplePhotosJson(["de", "ee", "at"])).map((img: Record<string, string>, i: number) => ({ ...img, layout: i === 0 ? "lead" : "wide" })),
  );

  s.push(`INSERT OR IGNORE INTO outreach_items (id, chapter_code, title, summary, date_label, published, slug, kicker, byline_text, byline_name, lede, body_md, images_json, facts_json, sort_order, leader_member_id) VALUES
    ('oi_demo_story', 'in', 'Fossils in the Classroom', 'Thirty-two Grade 7 students handled real fossils and learned how they form.', ${q(dateOnly(-40))}, 1,
     'fossils-in-the-classroom', 'India · Pune', 'An I-GYM outreach led by', 'Youth Leader Apurva Patil', 'Thirty-two Grade 7 students handled real fossils and learned how they form.',
     ${q(storyPublished.split("\n\n").slice(1).join("\n\n"))}, ${q(publishedImages)}, '[{"label":"Where","value":"Pune"},{"label":"Audience","value":"Grade 7 students"},{"label":"People reached","value":"32"}]', 0, 'cm_demo_apurva')`);
  s.push(`INSERT OR IGNORE INTO outreach_plans
    (id, chapter_code, leader_member_id, created_by, title, starts_on, place, venue, audience, expected_reach, goals, team, needs, status, review_note, report_md, actual_reach, images_json, outreach_item_id)
    VALUES
    ('opl_demo_draft', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Volcano Day at Kendriya Vidyalaya', ${q(dateOnly(60))}, 'Pune', 'KV Pune, science lab', 'Grade 8 students', 45,
     'Model eruptions and a short talk on the Deccan Traps.', 'Arjun Nair', 'Baking soda, clay, a projector', 'draft', '', '', 0, '[]', NULL),
    ('opl_demo_submitted', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Rock Detectives Club', ${q(dateOnly(30))}, 'Pune', 'St. Mary''s School library', 'Grade 6 students', 30,
     'A weekly club where students identify rocks with a hand lens and streak plate.', 'Meera Rao', 'Ten hand lenses', 'submitted', '', '', 0, '[]', NULL),
    ('opl_demo_changes', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Soil Science Fair Stall', ${q(dateOnly(45))}, 'Pune', 'City science fair', 'Families', 150,
     'A stall showing soil layers in jars.', '', '', 'changes_requested', 'Please add who will staff the stall and for how long.', '', 0, '[]', NULL),
    ('opl_demo_approved', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Mineral Hunt at the Museum', ${q(dateOnly(-3))}, 'Pune', 'Deccan College museum', 'Grade 5 to 7 students', 60,
     'A guided mineral treasure hunt through the museum.', 'Kiran Das', 'Printed worksheets', 'approved', 'Looks great. Share photos afterwards!', ${q(storyDraft)}, 0, ${q(samplePhotosJson(["cl", "au", "br"]))}, NULL),
    ('opl_demo_report', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Earthquake Safety Talk', ${q(dateOnly(-10))}, 'Pune', 'Community hall, Kothrud', 'Parents and children', 80,
     'Explain why earthquakes happen and what to do.', 'Meera Rao, Arjun Nair', '', 'report_submitted', '', ${q(storyReport)}, 70,
     ${q(samplePhotosJson(["at", "fi", "by", "ee", "de", "cl", "au", "br"]))}, NULL),
    ('opl_demo_published', 'in', 'cm_demo_apurva', 'usr_demo_leader', 'Fossils in the Classroom', ${q(dateOnly(-40))}, 'Pune', 'Kothrud school', 'Grade 7 students', 30,
     'Hands-on fossil sorting and plaster casts.', '', '', 'published', '', ${q(storyPublished)}, 32, ${q(samplePhotosJson(["de", "ee", "at"]))}, 'oi_demo_story'),
    ('opl_demo_ca', 'ca', 'cm_demo_maya', NULL, 'Groundwater in a Bottle', ${q(dateOnly(25))}, 'Montreal', 'Public library', 'Families', 40,
     'Show how aquifers store water using clear bottles and gravel.', '', '', 'submitted', '', '', 0, '[]', NULL)`);
  s.push(`INSERT OR IGNORE INTO access_requests (id, email, firebase_uid, full_name, chapter_code, member_id, message, status) VALUES
    ('acr_demo_meera', 'meera.rao@example.org', 'demo-fb-meera', 'Meera Rao', 'in', 'cm_demo_meera', 'That is me on the India page. I would like to plan an outreach.', 'pending'),
    ('acr_demo_daniel', 'daniel.okafor@example.org', 'demo-fb-daniel', 'Daniel Okafor', 'ke', NULL, 'New youth leader in Nairobi, introduced by Amani.', 'pending')`);
  s.push(`INSERT OR IGNORE INTO tlm_collections (id, slug, title, summary, description_md, visibility, published, created_by) VALUES
    ('tlm_demo_intro', 'intro-to-rocks', 'Introduction to Rocks', 'A short, open module on the three rock types.', 'Start here if you are new to geology.', 'public', 1, 'usr_demo_admin')`);
  s.push(`INSERT OR IGNORE INTO tlm_items (id, collection_id, title, item_type, content_md, resource_url, sort_order, is_required) VALUES
    ('tlm_demo_item1', 'tlm_demo_intro', 'The rock cycle', 'markdown', 'Rocks are igneous, sedimentary or metamorphic, and slowly change from one type to another.\n\n- Igneous: cooled from melt\n- Sedimentary: layers of particles\n- Metamorphic: changed by heat and pressure', '', 0, 1),
    ('tlm_demo_item2', 'tlm_demo_intro', 'Further reading', 'link', 'An open textbook chapter on rocks.', 'https://opengeology.org/textbook/', 1, 0)`);
  // Note: "\n" inside these template strings is already a real line break;
  // the JSON in pendingEdit keeps its own escaped "\n", as JSON requires.
  return s;
}

/** Tables kept on reset: schema bookkeeping and the built-in role/config rows. */
const KEEP_ON_RESET = new Set(["d1_migrations", "rbac_roles", "cms_configs"]);

/** Wipe every content table and load the sample data again (demo databases only). */
export async function resetDemoData(db: D1Database, now = new Date()): Promise<void> {
  const tables = (
    await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
      )
      .all<{ name: string }>()
  ).results
    .map((r) => r.name)
    .filter((n) => !KEEP_ON_RESET.has(n) && /^[a-z0-9_]+$/i.test(n));
  await db.batch([
    db.prepare("PRAGMA defer_foreign_keys = true"),
    ...tables.map((t) => db.prepare(`DELETE FROM "${t}"`)),
    ...demoSeedStatements(now).map((sql) => db.prepare(sql)),
  ]);
}

/** Load the sample data if the demo accounts are missing (first visit). */
export async function ensureDemoData(db: D1Database): Promise<void> {
  const row = await db.prepare("SELECT id FROM users WHERE id = ?1").bind(DEMO_ACCOUNTS[0].id).first<{ id: string }>();
  if (!row) await resetDemoData(db);
}
