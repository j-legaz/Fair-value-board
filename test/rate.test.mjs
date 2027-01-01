// The share of bets won so far and the trend (the last 20 bets), on every card. Checked against a second count written from the rules.
import { load, ok, finish, browser } from "./lib.mjs";
const J = (v) => JSON.stringify(v).replace(/\u00a0/g, " "), W = await load("PAGE"), b = await browser(), M = 9e5, FROM = Date.UTC(2026, 11, 28, 21, 15), N = 90, T = FROM + N * M;      // every window counts in every test
const fee = (p) => Math.ceil(7 * p / 100 * (1 - p / 100) - 1e-9); let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
// Windows 0 to N - 1, oldest first. Prices near a coin flip, so that every rule gets some bets.
const rows = [...Array(N)].map((_, i) => {
  const up = 44 + Math.floor(rnd() * 13), up7 = 44 + Math.floor(rnd() * 13), pUp = Math.round((up / 100 + (rnd() - 0.5) * 0.3) * 1000) / 1000, result = rnd() < 0.35 + i / 250 ? "up" : "down", move = rnd() < 0.4 ? 90 : 20, down = 101 - up;
  const eu = +(100 * pUp - up - fee(up)).toFixed(2), ed = +(100 - 100 * pUp - down - fee(down)).toFixed(2), side = eu >= ed ? "up" : "down", edge = Math.max(eu, ed), ask = side === "up" ? up : down, cost = ask + fee(ask), take = edge >= 3;
  return { id: "KXBTC15M-T" + i, ticker: "KXBTC15M-T" + i, close: FROM + (i + 1) * M, loggedAt: FROM + i * M + 12e4, pUp, upAsk: up, downAsk: down, upSize: 1e6, downSize: 1e6, pick: take ? side : null, cost: take ? cost : null, edge: take ? edge : null, result, pnl: take ? (side === result ? 100 : 0) - cost : null,
    source: "cloud", ver: 2, spot: 90000, target: 90000, basis: 0, basisN: 0, move, looks: [{ s: 420, t: 0, spot: 90000, basis: 0, move, pUp, upAsk: up7, downAsk: 101 - up7, pOld: pUp, behind: 0 }],
    offers: [120, 300].map((s) => ({ s, side, ask, at: [ask - 1, ask - 2], touched: [true, i % 3 > 0], passed: [i % 4 > 0, i % 3 > 1] })), my: { side, edge } };
});
// ---- the second count
const fav = (u, d) => u > d ? "up" : d > u ? "down" : null, won = (set, pick) => set.map((r) => [pick(r), r.result]).filter((x) => x[0]).map((x) => x[0] === x[1]);
const say = (h, few = "trend too few") => { const pct = (a) => Math.round(100 * a.filter((x) => x).length / a.length), now = pct(h), last = pct(h.slice(h.length - 20)); return { now: now + "%", of: h.filter((x) => x).length + " of " + h.length, trend: h.length > 20 ? "trend " + last + "% " + (last > now ? "▲" : last < now ? "▼" : "=") : few }; };
const at = (min) => (r) => r.my.edge >= min ? r.my.side : null, always = (r) => fav(r.upAsk, r.downAsk), near = (r) => Math.max(r.upAsk, r.downAsk) <= 55 ? always(r) : null, seven = (r) => fav(r.looks[0].upAsk, r.looks[0].downAsk), near7 = (r) => Math.max(r.looks[0].upAsk, r.looks[0].downAsk) <= 55 ? seven(r) : null;
const pair = (set) => set.flatMap((r) => [near(r), three(r)].filter(Boolean).map((p) => p === r.result));      // "55¢ + against 3": up to two bets in a window
const three = (r) => { const i = rows.indexOf(r); return i > 2 && rows[i - 1].result === rows[i - 2].result && rows[i - 2].result === rows[i - 3].result ? rows[i - 1].result === "up" ? "down" : "up" : null; }, jumpy = (r) => r.move === 90, BARS = [0, 1, 2, 3, 4, 5, 7, 10];
async function open(list, width = 390) {
  const p = await b.newPage({ viewport: { width, height: 900 }, timezoneId: "America/New_York", locale: "en-US" }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.clock.install({ time: T + 6e4 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: FROM - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: T + 9e4, rows: list } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  const read = (sel) => p.$$eval(sel, (e) => e.map((y) => [...y.children].map((z) => [...z.childNodes].map((q) => q.textContent.trim()).filter(Boolean)))), tile = (id) => p.textContent("#" + id);
  return { p, errs, read, tile };
}
const same = (name, got, want) => ok(name, J(got) === J(want), "\n  got  " + J(got) + "\n  want " + J(want));
let x = await open([...rows].reverse());
const bars = async () => (await x.read("#barRows tr")).map((r) => r[1]), cell = (h) => h.length ? [say(h).now, say(h).of, say(h).trend] : ["no bets"], all = (set) => [...BARS.map((m) => won(set, at(m))), won(set, always), won(set, near), won(set, three), pair(set)].map(cell);
ok("the made-up windows show every kind of trend", ["▲", "▼", "few"].every((k) => all(rows).some((c) => (c[2] || "").endsWith(k))), J(all(rows)));
same("thresholds card, all twelve", await bars(), all(rows));
await x.p.selectOption("#barMood", "jumpy"); same("thresholds card, jumpy only", await bars(), all(rows.filter(jumpy))); await x.p.selectOption("#barMood", "all");
const score = async () => [await x.tile("sWin"), await x.tile("sRate"), (await x.tile("sTrend")).trim()], tiles = (h) => { const s = say(h, "–"); return [s.of, s.now, s.trend.replace("trend ", "")]; };
same("scorecard, the 3¢ rule", await score(), tiles(won(rows, at(3))));
await x.p.selectOption("#barPick", "near"); same("scorecard, the favorite up to 55¢", await score(), tiles(won(rows, near))); await x.p.selectOption("#logMood", "calm"); same("scorecard, calm only", await score(), tiles(won(rows.filter((r) => !jumpy(r)), near)));
await x.p.selectOption("#barPick", "run"); same("scorecard, against 3 in a row, calm only", await score(), tiles(won(rows.filter((r) => !jumpy(r)), three))); await x.p.selectOption("#logMood", "all"); same("scorecard, against 3 in a row", await score(), tiles(won(rows, three)));
await x.p.selectOption("#barPick", "3");
const mood = (await x.read("#moodRows tr")).filter((r) => r.length === 3).map((r) => r.slice(1).map((c) => c.slice(1, 4))), kinds = [false, true].map((j) => [0, 3].map((m) => { const s = say(won(rows.filter((r) => jumpy(r) === j), at(m))); return [s.of + " won", s.now + " so far", s.trend]; }));
same("calm and jumpy", mood, [...kinds, ...kinds]);
same("near coin flips", [(await x.tile("coinTrend")).trim(), await x.tile("coinOf")], [tiles(won(rows, near))[2], say(won(rows, near)).of]);
same("the favorite, 2 vs. 7 minutes", (await x.read("#lateRows tr")).slice(0, 2).map((r) => r[1]), [always, seven].map((f) => cell(won(rows.filter((r) => always(r) && seven(r)), f))));
same("up to 55¢, 2 vs. 7 minutes", (await x.read("#nearRows tr")).filter((r) => r.length === 3 && /^At/.test(r[0][0])).map((r) => r[1]), [near, near7, near, near7].map((f) => cell(won(rows, f))));
const offers = (await x.read("#offerRows tr")).map((r) => r[0][1]), said = (h) => say(h).now + " won, " + say(h).trend;
same("lower offers: sure fills only", offers, [120, 300].flatMap(() => [rows, rows.filter((_, i) => i % 4 > 0), rows.filter((_, i) => i % 3 > 1)].map((set) => said(won(set, (r) => r.my.side)))));
// "55¢ + against 3" is checked apart, in both.test.mjs: it can make two bets in a window.
const legend = () => x.p.$$eval("#growLegend div:not(:last-child)", (d) => Object.fromEntries(d.map((y) => [y.children[1].firstChild.textContent, y.children[1].querySelector("small").textContent.trim()]))), SIX = { "Edge 3¢+ (now)": at(3), "Any edge": at(0), "Edge 5¢+": at(5), "Always the favorite": always, "Against 3 in a row": three, "Favorite up to 55¢": near };
await x.p.selectOption("#sizePick", "f10");      // small enough that no strategy runs out of money
same("the $1,000 graph's list", await legend(), Object.fromEntries(Object.entries(SIX).map(([k, f]) => [k, said(won(rows, f))])));
const table = Object.fromEntries((await x.p.$$eval("#growRows tr", (e) => e.map((y) => [y.children[0].firstChild.textContent, [...y.children[0].querySelectorAll("small")].map((s) => s.textContent.trim()).join(" / ")]))));
same("the table of eleven", Object.entries(SIX).map(([k]) => table[k]), Object.values(SIX).map((f) => { const h = won(rows, f); return h.length + " bets, " + say(h).now + " won / " + say(h).trend; }));
await x.p.focus("#growChart"); for (let i = 0; i < 30; i++) await x.p.keyboard.press("ArrowLeft"); same("looking back 30 windows counts only the bets settled by then", await legend(), Object.fromEntries(Object.entries(SIX).map(([k, f]) => [k, said(won(rows.slice(0, N - 30), f))])));
for (let i = 0; i < 70; i++) await x.p.keyboard.press("ArrowLeft"); ok("nothing to show at the start", Object.values(await legend()).every((v) => v === "no bets yet"), J(await legend())); await x.p.click("#growNow");
ok("arrows are named for screen readers", (await x.p.$$eval(".arrow", (a) => a.every((e) => ({ "▲": "up", "▼": "down", "=": "level" })[e.textContent] === e.getAttribute("aria-label")))));
ok("the saved rows are untouched", J(await x.p.evaluate(() => fvb.S.rows.map((r) => [r.close, r.pick, r.pnl]))) === J([...rows].reverse().map((r) => [r.close, r.pick, r.pnl]))); ok("no page errors", !x.errs.length, x.errs.join());
const before = [await bars(), await score(), await legend()]; await x.p.close();
// The order the rows arrive in doesn't matter, and a small phone has room for all of it.
x = await open([...rows].sort((a, c) => (a.close * 7919) % 101 - (c.close * 7919) % 101), 320); await x.p.selectOption("#sizePick", "f10"); same("the same whatever order the rows come in", [await bars(), await score(), await legend()], before);
await x.p.evaluate(() => { document.querySelector("#growAll").open = true; }); ok("fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && ["growCard", "barCard", "moodCard", "lateCard", "nearCard"].every((id) => [...document.querySelectorAll("#" + id + " table")].every((t) => t.scrollWidth <= document.getElementById(id).clientWidth - 31)))); await x.p.close();
// 20 bets is the whole record, so there is nothing to compare them with yet. The 21st starts the trend.
const flat = (n) => rows.slice(0, n).map((r, i) => ({ ...r, upAsk: 52, downAsk: 49, result: i ? "up" : "down" }));
x = await open(flat(20)); same("20 bets: no trend yet", (await bars())[8], ["95%", "19 of 20", "trend too few"]); await x.p.close(); x = await open(flat(21)); same("21 bets: the last 20 against all", (await bars())[8], ["95%", "20 of 21", "trend 100% ▲"]); await x.p.close();
finish();
