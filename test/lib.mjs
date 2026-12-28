// Shared by the tests: loads the board's code outside Cloudflare, with a small stand-in for its storage.
import fs from "fs"; import os from "os"; import path from "path"; import { createRequire } from "module"; import { DatabaseSync } from "node:sqlite"; import { fileURLToPath, pathToFileURL } from "url";
export const FILE = fileURLToPath(new URL("../worker.js", import.meta.url)), source = fs.readFileSync(FILE, "utf8");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "board-")); process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
let made = 0;
// names: things the file does not export that a test wants to reach. change: edits the source first.
export async function load(names = "", change = (s) => s) {
  const file = path.join(dir, "board" + made++ + ".mjs");
  fs.writeFileSync(file, change(source).replace(/^import .*cloudflare.*$/m, "class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }") + (names ? "\nexport { " + names + " };" : ""));
  return import(pathToFileURL(file));
}
// Cloudflare's storage and alarm clock, in memory. clock.alarm is when it would ring next; seen is called with every query.
export function storage(seen = () => {}) {
  const db = new DatabaseSync(":memory:"), clock = { alarm: null };
  const exec = (q, ...a) => { seen(q); const s = db.prepare(q), rows = /^SELECT/.test(q) ? s.all(...a) : (s.run(...a), []); return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() }; };
  return { db, clock, ctx: { storage: { sql: { exec }, getAlarm: async () => clock.alarm, setAlarm: async (t) => { clock.alarm = t; } } } };
}
let bad = 0;
export const ok = (name, good, detail = "") => { if (!good) bad++; console.log(good ? "PASS" : "FAIL", name, good ? "" : detail); };
export const finish = () => { console.log(bad + " failed"); process.exit(bad ? 1 : 0); };
// Runs in the page. plain(e): its text without the shares won and trends (class "rate"), which rate.test.mjs checks.
export const PLAIN = () => { window.plain = (e) => { const c = e.cloneNode(true); c.querySelectorAll(".rate").forEach((x) => x.remove()); return c.textContent; }; };
// Needs Playwright with Chromium. Claude's cloud workspace has both; on a computer: npm install playwright && npx playwright install chromium
export const browser = () => createRequire(import.meta.url)("playwright").chromium.launch();
