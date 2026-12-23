// Runs the tests: node test/run.mjs            (no internet needed)
//      or: node test/run.mjs --live     (also checks the real data sources, which may refuse if asked too often)
import { spawn } from "child_process"; import fs from "fs"; import { fileURLToPath } from "url";
const here = fileURLToPath(new URL(".", import.meta.url)), files = fs.readdirSync(here).filter((f) => f.endsWith(".test.mjs") || (f === "live.mjs" && process.argv.includes("--live"))).sort();
const run = (f) => new Promise((done) => { const p = spawn(process.execPath, ["--no-warnings", here + f], { env: { ...process.env, NODE_USE_ENV_PROXY: "1" } }); let out = ""; const kill = setTimeout(() => { out += "\nFAIL took too long"; p.kill(); }, 300e3);
  p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; }); p.on("close", (code) => { clearTimeout(kill); done({ f, code, out }); }); });
let failed = 0; const queue = [...files], work = async () => { for (let f; (f = queue.shift());) { const r = await run(f), good = r.code === 0; if (!good) failed++; const n = (r.out.match(/^PASS/gm) || []).length; console.log((good ? "PASS " : "FAIL ") + f + " (" + n + " checks passed)"); if (!good || f === "live.mjs") console.log(r.out.trim().replace(/^/gm, "    ")); } };
await Promise.all([work(), work(), work()]); console.log(failed ? failed + " of " + files.length + " test files FAILED" : "All " + files.length + " test files passed"); process.exit(failed ? 1 : 0);
