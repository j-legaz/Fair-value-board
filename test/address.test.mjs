// Kalshi split its address in two on Dec 24, 2026. The board must ask at the new one, fall back to the old one only while it still answers, and never when it is told to slow down.
import { load, ok, finish, source } from "./lib.mjs";
const NEW = "https://external-api-read.kalshi.com/trade-api/v2", OLD = "https://external-api.kalshi.com/trade-api/v2", realFetch = globalThis.fetch, realNow = Date.now;
let asked = [], answer = () => new Response("{}"), NOW = Date.UTC(2026, 11, 29); globalThis.fetch = async (u) => { asked.push(String(u)); return answer(String(u)); };
async function tryIt(route, how, env = {}) { const W = await load("upstream, get"); asked = []; answer = how; Date.now = () => (NOW += 10e3); try { return { r: await W.get(route, env), asked }; } finally { Date.now = realNow; } }
const T = "KXBTC15M-26DEC290000-00", good = () => new Response('{"a":1}'), only = (h) => (u) => (u.startsWith(h) ? good() : new Response("Gone", { status: 410 }));
for (const route of ["markets", "market/" + T, "book/" + T, "trades/" + T + "/1798464600", "path/" + T + "/1798464600"]) { const a = await tryIt(route, good); ok("asks the new address: " + route.split("/")[0], a.r.ok && a.asked.length === 1 && a.asked[0].startsWith(NEW + "/"), a.asked.join()); }
const back = await tryIt("market/" + T, only(OLD)); ok("falls back to the old address, same question", back.r.ok && back.asked.length === 2 && back.asked[1] === back.asked[0].replace(NEW, OLD), back.asked.join());
const busy = await tryIt("markets", () => new Response("", { status: 429 })); ok("not when told to slow down", !busy.r.ok && busy.r.err === "HTTP 429" && busy.asked.length === 1);
const both = await tryIt("markets", () => { throw new Error("timeout"); }); ok("if both fail it says why", !both.r.ok && both.r.err === "timeout" && both.asked.length === 2);
const coin = await tryIt("coinbase", () => new Response("", { status: 500 })); ok("other sources have no fallback", coin.asked.length === 1);
NOW = Date.UTC(2027, 0, 14, 8); const late = await tryIt("markets", () => new Response("", { status: 500 })); ok("from Jan 14, 3 AM ET, the old address is left alone", late.asked.length === 1);
ok("the page asks the new address too", source.split("\n").find((l) => l.startsWith("const PAGE")).includes("external-api-read.kalshi.com") && !source.split("\n").find((l) => l.startsWith("const PAGE")).includes("external-api.kalshi.com"));
{ const W = await load("reportOn, get"); NOW = Date.UTC(2026, 11, 29); Date.now = () => (NOW += 10e3); const rep = () => W.reportOn([], { t: NOW, own: [] }).health.kalshiOldAddress; const clean = JSON.stringify(rep()); answer = only(OLD); await W.get("markets", {}); await W.get("markets", {}); const used = rep(); Date.now = realNow;
  ok("the health report says how often the old address was needed, and why", clean === '{"times":0,"last":null,"why":null}' && used.times === 2 && used.why === "HTTP 410" && used.last.startsWith("2026-12-29"), JSON.stringify([clean, used])); }
globalThis.fetch = realFetch; finish();
