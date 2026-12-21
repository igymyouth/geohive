// Deploy the shareable GeoHive demo: a SEPARATE Worker (geohive-demo) with its
// own D1 database (geohive-demo-db), demo mode on, sample data, and no custom
// domain. The live Worker, its domain and its database are never touched.
//
//   CLOUDFLARE_ACCOUNT_ID=<I-GYM account> npm run demo:deploy
//   ... npm run demo:deploy -- --reset     also restores the sample data
//
// Requires `wrangler login` with access to the account.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const WRANGLER = path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const BUILT = path.join(ROOT, "dist", "server", "wrangler.json");
const DEMO_CONFIG = path.join(ROOT, "dist", "server", "wrangler.demo.json");
const WORKER = "geohive-demo";
const DB_NAME = "geohive-demo-db";
const PRODUCTION_DB_ID = "0483e273-9cb1-407c-9936-0afee76d10d0";

if (!process.env.CLOUDFLARE_ACCOUNT_ID) {
  console.error("Set CLOUDFLARE_ACCOUNT_ID to the I-GYM Cloudflare account id.");
  process.exit(1);
}
if (!fs.existsSync(BUILT)) {
  console.error("No build found. Run `npm run demo:deploy` (it builds first).");
  process.exit(1);
}

const wr = (args, opts = {}) =>
  execFileSync(process.execPath, [WRANGLER, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, CI: "true" },
    ...opts,
  });

// 1. The demo database (created once).
const dbs = JSON.parse(wr(["d1", "list", "--json"]));
let db = dbs.find((d) => d.name === DB_NAME);
if (!db) {
  console.log(`Creating D1 database ${DB_NAME}…`);
  wr(["d1", "create", DB_NAME]);
  db = JSON.parse(wr(["d1", "list", "--json"])).find((d) => d.name === DB_NAME);
}
if (!db?.uuid) throw new Error(`Could not find ${DB_NAME}.`);
if (db.uuid === PRODUCTION_DB_ID) throw new Error("Refusing: demo database id equals the production database.");

// 2. A demo-only config next to the built one (same relative paths).
const cfg = JSON.parse(fs.readFileSync(BUILT, "utf8"));
cfg.name = WORKER;
delete cfg.routes;
cfg.workers_dev = true;
cfg.preview_urls = false;
cfg.d1_databases = [
  { binding: "DB", database_name: DB_NAME, database_id: db.uuid, migrations_dir: "../../migrations" },
];
const vars = { ...(cfg.vars || {}) };
for (const k of ["CF_ZONE_ID_IGYMWEB", "CF_ZONE_ID_GEOLINKS", "GITHUB_OWNER", "GITHUB_REPO", "GITHUB_DEFAULT_BRANCH"]) delete vars[k];
vars.GEOHIVE_DEMO = "1";
cfg.vars = vars;
if (cfg.name !== WORKER || cfg.routes || cfg.d1_databases.some((d) => d.database_id === PRODUCTION_DB_ID)) {
  throw new Error("Refusing: demo config would touch production.");
}
fs.writeFileSync(DEMO_CONFIG, JSON.stringify(cfg, null, 2));

// 3. Schema, code, secret.
console.log("Applying migrations to the demo database…");
wr(["d1", "migrations", "apply", DB_NAME, "--remote", "--config", DEMO_CONFIG], { input: "y\n" });
console.log("Deploying the demo Worker…");
const out = wr(["deploy", "--config", DEMO_CONFIG]);
const url = (out.match(/https:\/\/[^\s]+\.workers\.dev/) || [])[0];

let hasSecret = false;
try {
  hasSecret = wr(["secret", "list", "--name", WORKER]).includes("TICKET_SIGNING_SECRET");
} catch {
  hasSecret = false;
}
if (!hasSecret) {
  console.log("Setting the demo's own session secret…");
  wr(["secret", "put", "TICKET_SIGNING_SECRET", "--name", WORKER], { input: crypto.randomBytes(32).toString("hex") });
}

// 4. Sample data (first sign-in also loads it; --reset forces a fresh copy).
if (url && process.argv.includes("--reset")) {
  const res = await fetch(`${url}/api/demo/reset`, { method: "POST", redirect: "manual" });
  console.log(res.status === 303 ? "Sample data restored." : `Reset returned ${res.status}.`);
}

console.log(`
Demo deployed.

  Share this link:  ${url ? `${url}/demo` : "(see the deploy output above)"}
`);
