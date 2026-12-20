// GeoHive local demo: the built worker + a throwaway local D1, with demo mode
// switched on so /demo offers one-click sign-in as sample accounts.
//
//   npm run demo           build, then start (keeps demo data between runs)
//   npm run demo:reset     same, but restores the sample data first
//
// Runs on this computer only: the database lives in .demo/ (git-ignored), the
// session secret is random and local, nothing is sent to Cloudflare. The demo
// pages and sample data live in src/lib/demo.ts and are shared with the hosted
// demo (scripts/demo-deploy.mjs).
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const DEMO_DIR = path.join(ROOT, ".demo");
const HOST = "127.0.0.1";
const PORT = Number(process.env.DEMO_APP_PORT || 8799);
const APP = `http://${HOST}:${PORT}`;
const BUILT_CONFIG = path.join(ROOT, "dist", "server", "wrangler.json");
// A local copy without the live custom-domain route: otherwise requests look
// like geohive.i-gymyouth.org and demo mode (correctly) refuses to switch on.
const CONFIG = path.join(ROOT, "dist", "server", "wrangler.local-demo.json");
const ENTRY = path.join(ROOT, "dist", "server", "entry.mjs");
const WRANGLER = path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");

if (!fs.existsSync(BUILT_CONFIG)) {
  console.error("No build found. Run `npm run demo` (it builds first) or `npm run build`.");
  process.exit(1);
}
fs.mkdirSync(DEMO_DIR, { recursive: true });
const localCfg = JSON.parse(fs.readFileSync(BUILT_CONFIG, "utf8"));
delete localCfg.routes;
fs.writeFileSync(CONFIG, JSON.stringify(localCfg, null, 2));
const secretFile = path.join(DEMO_DIR, "secret.txt");
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString("hex"));
const SECRET = fs.readFileSync(secretFile, "utf8").trim();

console.log("Preparing the demo database…");
execFileSync(
  process.execPath,
  [WRANGLER, "d1", "migrations", "apply", "geohive-db", "--local", "--config", CONFIG, "--persist-to", DEMO_DIR],
  { cwd: ROOT, input: "y\n", stdio: ["pipe", "pipe", "pipe"] },
);

const { unstable_startWorker } = await import(
  pathToFileURL(path.join(ROOT, "node_modules", "wrangler", "wrangler-dist", "cli.js")).href
);
const worker = await unstable_startWorker({
  config: CONFIG,
  entrypoint: ENTRY,
  envFiles: [],
  bindings: {
    GEOHIVE_DEMO: { type: "plain_text", value: "1" },
    TICKET_SIGNING_SECRET: { type: "secret_text", value: SECRET },
    FIREBASE_SERVICE_ACCOUNT: { type: "secret_text", value: "" },
    BOOTSTRAP_ADMIN_EMAILS: { type: "secret_text", value: "" },
    GITHUB_TOKEN: { type: "secret_text", value: "" },
    B2_ENDPOINT: { type: "secret_text", value: "" },
  },
  dev: { persist: DEMO_DIR, logLevel: "error", server: { hostname: HOST, port: PORT } },
});
await worker.ready;

if (process.argv.includes("--reset")) {
  const res = await fetch(`${APP}/api/demo/reset`, { method: "POST", redirect: "manual" });
  console.log(res.status === 303 ? "Sample data restored." : `Reset failed (${res.status}).`);
}

console.log(`
GeoHive demo is running.

  Demo accounts:  ${APP}/demo
  Public home:    ${APP}/

Press Ctrl+C to stop.`);

const stop = async () => {
  await worker.dispose().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
