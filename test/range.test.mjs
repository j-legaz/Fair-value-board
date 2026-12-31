// The scorecard's time ranges, checked against a second count written from the rules.
import { load, ok, finish, browser } from "./lib.mjs";
const J = JSON.stringify, W = await load("PAGE"), b = await browser(), M = 9e5, N = 520, FROM = Date.UTC(2026, 11, 24, 5), T = FROM + N * M; // 130 hours of windows, then one still open
const fee = (p) => Math.ceil(7 * p / 100 * (1 - p / 100) - 1e-9); let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const rows = [...Array(N + 1)].map((_, i) => {
  const up = 40 + Math.floor(rnd() * 21), down = 101 - up, pUp = Math.round((up / 100 + (rnd() - 0.5) * 0.24) * 1000) / 1000, result = i === N ? null : rnd() < 0.5 ? "up" : "down", move = rnd() < 0.4 ? 90 : 20;
  const eu = 100 * pUp - up - fee(up), ed = 100 - 100 * pUp - down - fee(down), side = eu >= ed ? "up" : "down", edge = Math.max(eu, ed), ask = side === "up" ? up : down, cost = ask + fee(ask), take = edge >= 3;
  return { id: "KXBTC15M-R" + i, ticker: "KXBTC15M-R" + i, close: FROM + (i + 1) * M, loggedAt: FROM + i * M + 12e4, pUp, upAsk: up, downAsk: down, upSize: 1e6, downSize: 1e6, pick: take ? side : null, cost: take ? cost : null, edge: take ? edge : null, result, pnl: take && result ? (side === result ? 100 : 0) - cost : null, source: "cloud", ver: 2, spot: 90000, target: 90000, basis: 0, basisN: 0, move, looks: [], my: { side, edge } };
}), old = [1, 2].map((i) => ({ ...rows[i], id: "old" + i, ver: 1 }));
async function open(list, width = 390) {
  const p = await b.newPage({ viewport: { width, height: 900 }, timezoneId: "America/New_York", locale: "en-US" }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.clock.install({ time: T + 3e5 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: FROM - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: T + 9e5, rows: list } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  return { p, errs, frames: () => p.$$eval("#logFrames button", (e) => e.map((y) => y.textContent + (y.disabled ? " off" : "") + (y.getAttribute("aria-pressed") === "true" ? " on" : "")).join()),
    card: () => p.evaluate(() => [...["sN", "sBets", "sWin", "sRate", "sTrend", "sTotal", "sPnl", "sGive", "sBrier", "sBrierK"].map((i) => document.getElementById(i).textContent.replace(/\u00a0/g, " ").trim()), document.querySelectorAll("#logRows tr:not(:has(.day))").length]) };
}
// ---- the second count
const money = (v) => (v < 0 ? "−" : "+") + Math.abs(v).toFixed(1) + "¢", pct = (a) => Math.round(100 * a.filter((x) => x).length / a.length);
const bets = { 3: (r) => r.my.edge >= 3 ? r.my.side : null, near: (r) => Math.max(r.upAsk, r.downAsk) <= 55 && r.upAsk !== r.downAsk ? (r.upAsk > r.downAsk ? "up" : "down") : null,
  run: (r) => { const i = rows.indexOf(r), p = rows.slice(Math.max(0, i - 3), i).map((y) => y.result); return p.length === 3 && new Set(p).size === 1 ? p[0] === "up" ? "down" : "up" : null; } };      // the three before count even when they are outside the range or in the other market
function want(windows, rule, mood) {
  const all = rows.slice(windows ? N - windows : 0).filter((r) => mood === "all" || (r.move === 90) === (mood === "jumpy")), done = all.filter((r) => r.result), put = done.map((r) => [bets[rule](r), r]).filter((x) => x[0]);
  const pay = put.map(([s, r]) => { const a = s === "up" ? r.upAsk : r.downAsk; return (s === r.result ? 100 : 0) - a - fee(a); }), hit = put.map(([s, r]) => s === r.result), n = pay.length, sum = pay.reduce((a, v) => a + v, 0), avg = sum / n, now = pct(hit), last = pct(hit.slice(-20));
  const err = (f) => (done.reduce((a, r) => a + (f(r) - (r.result === "up" ? 1 : 0)) ** 2, 0) / done.length).toFixed(3);
  return [String(all.length), String(n), hit.filter((x) => x).length + " of " + n, now + "%", n > 20 ? last + "% " + (last > now ? "▲" : last < now ? "▼" : "=") : "–", money(sum), money(avg), n < 20 ? "" : "± " + (1.96 * Math.sqrt(pay.reduce((a, v) => a + (v - avg) ** 2, 0) / (n - 1) / n)).toFixed(1) + "¢", err((r) => r.pUp), err((r) => (r.upAsk + 100 - r.downAsk) / 200), Math.min(60, all.length)];
}
const RANGES = [["Last 6 hours", 24], ["Last 12 hours", 48], ["Last day", 96], ["Last 3 days", 288], ["Last 5 days", 480], ["All", 0]], pick = (x, name) => x.p.click('#logFrames button[aria-label="' + name + '"]');
let x = await open([...rows, ...old].reverse()); const start = await x.card(), graph = () => x.p.$$eval("#framePick button", (e) => e.find((y) => y.getAttribute("aria-pressed") === "true").textContent), cards = () => x.p.evaluate(() => ["barCard", "moodCard", "coinCard", "growCard"].map((i) => document.getElementById(i).textContent).join("|"));
ok("opens on all, and longer ranges wait for more history", (await x.frames()) === "6H,12H,1D,3D,5D,1W off,1M off,All on" && /^1W and 1M turn on once/.test(await x.p.textContent("#logFrameNote")) && !(await x.p.isVisible("#whatIf")), await x.frames());
const others = await cards();
for (const rule of ["3", "near", "run"]) for (const mood of ["all", "jumpy", "calm"]) { await x.p.selectOption("#barPick", rule); await x.p.selectOption("#logMood", mood); const bad = [];
  for (const [name, n] of RANGES) { await pick(x, name); const got = J(await x.card()), exp = J(want(n, rule, mood)); if (got !== exp) bad.push("\n  " + name + "\n  got  " + got + "\n  want " + exp); } ok("every range matches the second count: " + ({3: "3¢ rule, ", near: "favorite up to 55¢, ", run: "against 3 in a row, "})[rule] + mood, !bad.length, bad.join("")); }
await x.p.selectOption("#barPick", "3"); await x.p.selectOption("#logMood", "all"); await pick(x, "Last 3 days"); const note = () => x.p.textContent("#whatIf");
ok("the range is said in words", (await note()) === "Only windows from the last 3 days are counted, forecast error included. The CSV keeps every window." && (await x.frames()) === "6H,12H,1D,3D on,5D,1W off,1M off,All", await note());
await x.p.selectOption("#logMood", "jumpy"); ok("and with a market", /^Only jumpy windows are counted.*Of those, only the last 3 days\. The CSV keeps every window\.$/.test(await note()), await note()); await x.p.selectOption("#logMood", "all");
ok("the graph and the other cards don't move with it", (await cards()) === others && (await graph()) === "All"); await x.p.click('#framePick button[aria-label="Last day"]'); ok("the graph's range leaves the scorecard alone", (await x.frames()).includes("3D on") && J(await x.card()) === J(want(288, "3", "all")) && (await graph()) === "1D");
await x.p.click("#logRows button.more"); ok("a window still opens for its details, and the range stays", (await x.p.isVisible("#logRows .detail")) && (await x.frames()).includes("3D on"));
ok("the saved rows are untouched", J(await x.p.evaluate(() => fvb.S.rows.filter((r) => r.ver === 2).map((r) => [r.close, r.pick, r.pnl]))) === J([...rows].reverse().map((r) => [r.close, r.pick, r.pnl])));
await x.p.click("#verBtn"); ok("no ranges for the first version's rows, and all of them show", !(await x.p.isVisible("#logFrames")) && !(await x.p.isVisible("#logFrameNote")) && (await x.p.textContent("#sN")) === "2"); await x.p.click("#verBtn");
await x.p.evaluate(() => { fvb.S.openRow = null; }); await pick(x, "All"); ok("going back restores the whole scorecard", J(await x.card()) === J(start) && J(start) === J(want(0, "3", "all")) && !(await x.p.isVisible("#whatIf"))); ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
x = await open([...rows].reverse(), 320); await pick(x, "Last 5 days"); ok("fits a small phone, with buttons big enough to tap", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("#logFrames button")].every((e) => { const q = e.getBoundingClientRect(); return q.height >= 44 && q.width >= 44 && e.scrollWidth <= e.clientWidth; }))); await x.p.close();
x = await open([rows[N]]); ok("hidden until a window settles", !(await x.p.isVisible("#logFrames")) && !(await x.p.isVisible("#logFrameNote")) && (await x.p.textContent("#sN")) === "1"); await x.p.close();
finish();
