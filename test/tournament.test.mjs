// The tournament: it must never touch the board's own bets, must see only what the board saw, and must judge by the rules written down.
import http from "http"; import { load, storage, ok, finish, source } from "./lib.mjs";
const NAMES = "ENTRANTS, pickOf, duel, ruling, judge, newStable, running, champOf, benchOf, triesOf, standings, barFor, zFor, flowOf, centsOf, missOf, betAt, DAY, CHECK_EVERY, STABLE, LEAST_WINDOWS, pushOf";
const W = await load(NAMES), M15 = 9e5, HOUR = 36e5, D = W.DAY, by = (id) => W.ENTRANTS.find((x) => x.id === id);

// ---- the strategies, on examples worked out by hand
const close = Date.parse("2026-12-29T15:00:00Z"); // 10 AM in New York
const base = { close, target: 50000, targets: [50000, 49990, 49980, 49970, 49960], spot: 50010, move: 20, pUp: 0.6, pNew: 0.62, upAsk: 52, downAsk: 49, flow: { up: 70, down: 30 } }, c = { ...base, first: base };
const p = (id, more = {}, first) => JSON.stringify(W.pickOf(by(id), { ...c, ...more, first: { ...base, ...first } }));
ok("3¢ rule: 60 - 52 - 2 = 6", p("edge3") === '[0.6,"up",54,1]' && p("edge3", { upAsk: 56, downAsk: 45 }) === "[0.6]", p("edge3"));
ok("6¢ rule", p("edge6") === '[0.6,"up",54,1]' && p("edge6", { upAsk: 53, downAsk: 48 }) === "[0.6]"); ok("fresh prices, and none yet", p("fresh3") === '[0.62,"up",54,1]' && p("fresh3", { pNew: null }) === "null");
ok("half Kalshi", W.pickOf(by("mix1"), { ...c, pNew: 0.7, upAsk: 51, downAsk: 50 })[0] === 0.6067 && W.pickOf(by("mix1"), { ...c, pNew: 0.7, upAsk: 51, downAsk: 50 })[1] === "up" && W.pickOf(by("mix1"), c).length === 2 + 2, p("mix1"));
ok("favorite says 4 points more than the middle price", p("fav") === '[0.555,"up",54,1]' && p("fav", { upAsk: 50, downAsk: 51 }) === '[0.455,"down",53,1]', p("fav")); ok("no favorite, no bet", p("fav", { upAsk: 50, downAsk: 50 }) === "[0.5]");
ok("a bet that could only lose is not made", p("fav", { upAsk: 99.5, downAsk: 0.6 }) === "[0.99]", p("fav", { upAsk: 99.5, downAsk: 0.6 }));
ok("against 3 in a row", p("fade3") === '[0.475,"down",51,1]' && p("fade3", { targets: [50000, 49990, 49995, 49970, 1] }) === "[0.515]" && p("fade3", { targets: [50000, 49990, null, 49970, 1] }) === "null", p("fade3"));
ok("big first move", p("keepgoing", { spot: 50043 }) === '[0.555,"up",54,1]' && p("keepgoing", { spot: 50042 }) === "[0.515]" && p("fadestart", { spot: 49957 }) === '[0.555,"up",54,1]');
ok("jumpy markets only", p("jumpy3") === "[0.6]" && p("jumpy3", { move: 31 }) === '[0.6,"up",54,1]'); ok("sized by the gap", p("size3") === '[0.6,"up",54,1]' && p("size3", { pUp: 0.58 }) === '[0.58,"up",54,0.5]' && p("size3", { pUp: 0.63 }) === '[0.63,"up",54,2]');
ok("with the rush", p("flow") === '[0.555,"up",54,1]' && p("flow", { flow: { up: 20, down: 25 } }) === "[0.515]" && p("flow", { flow: { up: 30, down: 70 } }) === '[0.475,"down",51,1]' && p("flow", { flow: null }) === "null");
ok("reads Kalshi's trades", JSON.stringify(W.flowOf({ trades: [{ taker_outcome_side: "yes", count_fp: "10.50" }, { taker_side: "no", count_fp: "3.00" }, { taker_outcome_side: "no", count_fp: "99", is_block_trade: true }] })) === '{"up":10.5,"down":3}' && W.flowOf({}) === null);
ok("a specialist keeps to its hours", by("amfav").when(c) && !by("amfav").when({ close: close + 3 * HOUR }) && by("amfav").when({ close: Date.parse("2026-12-29T17:00:00Z") }) && !by("amfav").when({ close: Date.parse("2026-12-29T11:00:00Z") }));
ok("two looks", p("hold5") === '[0.6,"up",54,1]' && p("hold5", {}, { pUp: 0.52 }) === "[0.6]" && p("overshoot", { upAsk: 60, downAsk: 41, pUp: 0.61 }) === '[0.555,"down",43,1]' && p("overshoot") === "[0.515]", p("overshoot", { upAsk: 60, downAsk: 41, pUp: 0.61 }));
// the three from the indicator study, on examples worked out by hand
const M5 = 3e5, own = (f, n = 131) => Array.from({ length: n }, (_, i) => [close - M15 - (n - 1 - i) * 6e4, f(n - 1 - i)]), push = (l) => W.pushOf(l, close - M15);
ok("big early move: 5 minutes, against the usual size", p("early5", { spot: 50045 }) === '[0.555,"up",54,1]' && p("early5", { spot: 50044 }) === "[0.515]" && p("early5", { spot: 49955 }) === '[0.475,"down",51,1]', p("early5", { spot: 50045 }));
ok("early move, only against the hour", p("early5back", { spot: 50045, push: 40 }) === '[0.555,"up",54,1]' && p("early5back", { spot: 50045, push: 60 }) === "[0.515]" && p("early5back", { spot: 49955, push: 60 }) === '[0.475,"down",51,1]' && p("early5back", { spot: 50045 }) === "null" && p("early5back", { spot: 50001, push: 40 }) === "[0.515]");
ok("fade the last hour", p("fadehour", { push: 66 }) === '[0.475,"down",51,1]' && p("fadehour", { push: 34 }) === '[0.555,"up",54,1]' && p("fadehour", { push: 65.9 }) === "[0.515]" && p("fadehour", { push: null }) === "null");
ok("the push: straight up is 100, straight down 0, flat 50", push(own((k) => 5e4 - k)) === 100 && push(own((k) => 5e4 + k)) === 0 && push(own(() => 5e4)) === 50);
{ const z = [100, 102, 101, 104, 103, 107, 106, 105, 109, 108, 112, 110, 111, 115, 113, 114, 118, 117, 116, 120], l = z.map((v, i) => [close - M15 - (z.length - 1 - i) * M5, v]); let u = 2, d = 0; for (let i = 2; i < 20; i++) { const g = z[i] - z[i - 1]; u = (u * 6 + Math.max(g, 0)) / 7; d = (d * 6 + Math.max(-g, 0)) / 7; }
  ok("the push matches the textbook sum", Math.abs(push(l) - (100 * u) / (u + d)) < 1e-9, push(l)); ok("too little history, or a hole: no push", push(l.slice(1)) === null && push(l.filter((_, i) => i !== 10)) === null && push([]) === null);
  ok("the push never looks past the window's start", push([...l, [close - M15 + 6e4, 9e9], [close - M15 + M5, 1]]) === push(l)); }
ok("every idea has a reason, its own name and a time the board looks", W.ENTRANTS.every((x) => x.why.length > 30 && [120, 300, 420, 600].includes(x.at)) && new Set(W.ENTRANTS.map((x) => x.id)).size === W.ENTRANTS.length && new Set(W.ENTRANTS.map((x) => x.name)).size === W.ENTRANTS.length);

// ---- scoring
const w = (i, mine, champ, up, calm = i % 2 === 0) => ({ close: close + i * M15, up, calm, mine, champ }), two = W.duel([w(0, [0.6, "up", 54, 2], [0.6], true), w(1, [0.7, "up", 60, 1], [0.6, "down", 40, 1], false), w(2, [0.5], [0.5], true)]);
ok("profit, per contract, and the lead", two.cents === 32 && two.champCents === 60 && two.perBet === 10.7 && two.bets === 2 && two.won === 1 && two.windows === 3 && two.lead === -9.33, JSON.stringify(two)); ok("stated chances against results", W.missOf([[0.6, true], [0.6, false], [0.3, false], [0.3, true]]) === 15 || Math.abs(W.missOf([[0.6, true], [0.6, false], [0.3, false], [0.3, true]]) - 15) < 1e-9);
ok("the bar", Math.abs(W.zFor(0.025) - 1.96) < 0.001 && W.barFor({ checks: [] }, 12) > 3.07 && W.barFor({ checks: [] }, 12) < 3.09 && W.barFor({ checks: [] }, 30) > W.barFor({ checks: [] }, 12) && W.barFor({ checks: [], back: true }, 30) < 2);

// ---- judging. Made-up results: the champion guesses, loses 3 cents a bet on every window and says 62%; act(i) gives the one being tested.
let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const START = Date.parse("2027-01-04T05:00:00Z"); // midnight in New York
function play(id, days, act, more = {}) {
  const st = { champs: [{ id: "edge3", from: START }], list: [{ id, from: START, checks: [], ...more }, ...Array.from({ length: more.tries ?? 11 }, (_, i) => ({ id: "x" + i, from: START, to: START, checks: [] }))] }, rows = [];
  for (let i = 0; i < days * 96; i++) { const up = rnd() < 0.5, a = act(i, up); if (a) rows.push({ close: START + (i + 1) * M15, up, calm: more.calm ? more.calm(i) : Math.floor(i / 7) % 3 !== 0, mine: a, champ: rnd() < 0.5 ? [0.62, "up", 53, 1] : [0.38, "down", 53, 1] }); }
  const log = []; for (let d = 1; d <= days; d++) if (W.judge(st, START + d * D + 60e3, START + d * D + M15, (e, end) => (e.id === id ? rows.filter((r) => r.close <= end) : e.id === "edge3" ? [] : null))) log.push(d);
  return { st, e: st.list[0], log };
}
const wins = (share, cost = 50, said = share) => (i, up) => (rnd() < share ? [up ? said : 1 - said, up ? "up" : "down", cost, 1] : [up ? 1 - said : said, up ? "down" : "up", cost, 1]);
const good = play("five3", 8, wins(0.72)); ok("a clear winner is promoted at its first check, on day 7, not before", good.log.join() === "7" && W.champOf(good.st) === "five3" && good.e.why === "promoted to champion", JSON.stringify([good.log, good.e.checks.map((x) => x.failed)]));
ok("the old champion stays as a shadow", W.running(good.st).some((e) => e.id === "edge3" && e.back) && good.st.champs.length === 2);
ok("the check is saved with its numbers", good.e.checks[0].windows === 672 && good.e.checks[0].tries === 12 && good.e.checks[0].z > good.e.checks[0].need);
const failed = (r) => r.e.checks[0].failed.join("|"), only = (r, s) => r.e.checks[0].what !== "promoted" && failed(r).includes(s);
const lucky = play("five3", 7, (i, up) => (i < 96 ? [0.5, up ? "up" : "down", 50, 1] : wins(0.42, 50, 0.5)(i, up))); ok("one lucky day is not enough", only(lucky, "best day"), failed(lucky));
const block = play("five3", 7, (i, up) => (i % 96 < 24 ? wins(0.95, 50, 0.6)(i, up) : wins(0.42, 50, 0.5)(i, up))); ok("one good part of the day is not enough", only(block, "6 hours"), failed(block));
const moody = play("five3", 7, wins(0.72), { calm: () => true }); ok("it must hold in calm and in jumpy markets", failed(moody) === "not ahead in both calm and jumpy markets", failed(moody));
const boast = play("five3", 7, wins(0.72, 50, 0.97)); ok("its stated chances must be as good as the champion's", failed(boast) === "stated chances less accurate", failed(boast));
const rare = play("five3", 7, (i, up) => (i % 40 === 0 ? [up ? 0.9 : 0.1, up ? "up" : "down", 50, 1] : [0.5])); ok("too few bets", only(rare, "fewer than 30 bets"), failed(rare)); const few = play("five3", 7, (i, up) => (i % 3 ? null : wins(0.9)(i, up))); ok("too few windows", only(few, "fewer than 300 windows"), failed(few));
const sitter = play("five3", 28, (i, up) => (i % 8 === 0 ? wins(0.51, 53, 0.51)(i, up) : [0.5])); ok("losing less than the champion by sitting out is not enough", sitter.st.champs.length === 1 && sitter.e.checks.every((x) => x.failed.includes("own profit within luck")), JSON.stringify(sitter.e.checks.map((x) => [x.z, x.need, x.failed])));
const bad = play("five3", 14, wins(0.3, 55, 0.95)); ok("a clear loser is retired at its first check, with the reason", bad.log.join() === "7" && /worse|loses/.test(bad.e.why) && bad.e.checks.length === 1, JSON.stringify([bad.log, bad.e.why])); ok("someone new takes its place", W.running(bad.st).length === W.STABLE && W.running(bad.st).every((e) => e.from > START), W.running(bad.st).length);
const flat = play("five3", 40, wins(0.52, 51, 0.52)); ok("no proof after 28 days: retired, after four checks and no more", flat.e.checks.length <= 4 && !!flat.e.to && flat.log.filter((d) => d <= 28).every((d) => d % 7 === 0), JSON.stringify([flat.log, flat.e.why]));
const am = play("amfav", 16, (i, up) => (i % 96 >= 24 && i % 96 < 48 ? wins(0.78)(i, up) : null)); ok("a specialist that wins runs beside the champion, which stays", am.e.alongside > 0 && !am.e.to && am.st.champs.length === 1, JSON.stringify(am.e.checks.map((x) => [x.windows, x.z, x.failed])));
const back = play("edge3", 35, wins(0.52, 51, 0.52), { back: true }); ok("a former champion is never retired", !back.e.to && back.e.checks.length === 5);
const st0 = W.newStable(START); ok("starts with 15 shadows, all from the next window", W.STABLE === 15 && W.running(st0).length === 15 && ["early5", "early5back", "fadehour"].every((id) => W.running(st0).some((e) => e.id === id)) && st0.list.every((e) => e.from === START) && W.benchOf(st0).length === W.ENTRANTS.length - 16);
ok("waits for windows that have not settled", !W.judge(W.newStable(START), START + 8 * D, START + 8 * D, () => null));

// ---- on the board's own clock, against stand-in feeds, with the tournament and without it
const J = (r, o, code = 200) => { r.statusCode = code; r.setHeader("content-type", "application/json"); r.end(JSON.stringify(o)); }, iso = (t) => new Date(t).toISOString(); let NOW = 0, tradesDown = false, asked = [];
const price = (t) => 50000 + 60 * Math.sin(t / 7e5) + 25 * Math.sin(t / 91e3), chance = (t) => Math.round(50 + 30 * Math.sin(t / 5e5));
const srv = http.createServer((q, r) => { const u = new URL(q.url, "http://x"), pth = u.pathname, t = NOW, cl = Math.floor(t / M15) * M15 + M15, x = price(t);
  if (pth.endsWith("/candles")) return J(r, Array.from({ length: 125 }, (_, i) => { const m = Math.floor(t / 6e4) - i - 4; return [m * 60, 0, 0, 0, price(m * 6e4 + 6e4), 1]; }));
  if (pth.endsWith("/ticker")) return J(r, { bid: x - 1, ask: x + 1, price: x }); if (pth.endsWith("/Ticker")) return J(r, { result: { X: { b: [x - 1], a: [x + 1], c: [x] } } }); if (pth.includes("/ticker/btcusd")) return J(r, { bid: x - 1, ask: x + 1, last: x });
  if (pth.endsWith("/markets/trades")) { asked.push([t, +u.searchParams.get("min_ts"), u.searchParams.get("ticker")]); return tradesDown ? J(r, { error: 1 }, 500) : J(r, { trades: [{ taker_outcome_side: "yes", count_fp: "80.00" }, { taker_outcome_side: "no", count_fp: "20.00" }], cursor: "" }); }
  if (pth.endsWith("/markets")) { const k = chance(t); return J(r, { markets: [{ ticker: "KXBTC15M-T" + cl, floor_strike: price(cl - M15), close_time: iso(cl), open_time: iso(cl - M15), yes_ask_dollars: String((k + 1) / 100), no_ask_dollars: String((101 - k) / 100), status: "active" }] }); }
  if (pth.endsWith("/orderbook")) { const k = chance(t); return J(r, { orderbook_fp: { yes_dollars: [[String((k - 0) / 100), "500"]], no_dollars: [[String((99 - k) / 100), "500"]] } }); }
  if (pth.includes("/candlesticks")) return J(r, { candlesticks: [] });
  const cl2 = +pth.split("KXBTC15M-T")[1]; J(r, { market: cl2 < t ? { result: price(cl2) >= price(cl2 - M15) ? "yes" : "no", expiration_value: String(price(cl2)) } : { result: "" } }); }).listen(0); await new Promise((d) => srv.on("listening", d));
const B = "http://127.0.0.1:" + srv.address().port, env = { KALSHI_BASE: B + "/k", COINBASE_BASE: B + "/c", KRAKEN_BASE: B + "/kr", BITSTAMP_BASE: B + "/b" };
async function run(hours, change, setup = () => {}) { // plays the alarm clock forward
  const quiet = (x) => (change ? change(x) : x).replace("async leadDue() {", "async leadDue() { return Infinity;"); // lead.test.mjs checks that measuring changes nothing here
  const L = await load(NAMES, quiet), s = storage(), log = new L.BoardLog(s.ctx, env); NOW = START + 5e3; log.now = () => NOW; const real = Date.now; Date.now = () => NOW; setup(log, s);
  try { await log.wake(); const end = START + hours * HOUR; while (s.clock.alarm != null && s.clock.alarm < end) { NOW = Math.max(NOW + 1, s.clock.alarm); s.clock.alarm = null; await log.alarm(); } const rows = (await log.read(-1)).rows, stats = await log.report(), full = await log.tournament(500).catch(() => null); return { L, log, s, rows, stats, full }; } finally { Date.now = real; }
}
const plain = await run(4, (x) => x.replace("async shade(row, s, seen) {", "async shade(row, s, seen) { return;").replace("judgeDue() {", "judgeDue() { return;")), full = await run(4);
ok("the board's rows are the same, to the last digit, with and without it", plain.rows.length === 16 && JSON.stringify(plain.rows) === JSON.stringify(full.rows), plain.rows.length);
ok("the board bets, and the champion's saved picks are exactly the board's", full.rows.filter((r) => r.pick).length > 3 && full.full.lastWindows.every(({ close: k, q }) => { const r = full.rows.find((x) => x.close === k); return q.edge3[0] === r.pUp && (q.edge3[1] ?? null) === r.pick && (q.edge3[2] ?? null) === r.cost; }), JSON.stringify(full.full.lastWindows[0]));
ok("everyone starts at the next window", full.full.lastWindows.length === 15 && full.stats.tournament.shadows === 15 && full.stats.tournament.table[0].id === "edge3" && full.stats.tournament.table[0].windows === 14, JSON.stringify([full.full.lastWindows.length, full.stats.tournament.table[0]]));
const q9 = full.full.lastWindows[9], r9 = full.rows.find((x) => x.close === q9.close), l9 = r9.looks.find((x) => x.s === 300); ok("the 5-minute strategies saw the 5-minute look", q9.q.five3[0] === l9.pUp && q9.q.fav[1] === (r9.upAsk > r9.downAsk ? "up" : r9.downAsk > r9.upAsk ? "down" : undefined) && q9.q.flow[1] === "up", JSON.stringify([q9.q, l9]));
ok("trades are asked for once a window, for the last minute", asked.length === 15 && asked.every(([t, m, k]) => Math.abs(t / 1000 - 60 - m) < 2 && k.startsWith("KXBTC15M-T")), asked.length);
ok("the trade counts are kept with the window", full.full.lastWindows.every((x) => x.q.$flow.join() === "80,20"));
ok("profit in the table is the sum of the saved picks", full.stats.tournament.table.every((x) => { const v = full.full.lastWindows.filter((y) => y.result && y.q[x.id] && y.q.edge3).reduce((a, y) => a + full.L.centsOf(y.q[x.id], y.result === "up"), 0); return Math.abs(v - x.cents) < 0.06; }));
tradesDown = true; const dark = await run(2); ok("if the trade list fails, only that strategy misses out", dark.rows.length === 8 && dark.full.lastWindows.every((x) => !x.q.flow && !x.q.$flow && x.q.edge3 && x.q.fav)); tradesDown = false;
const broken = await run(2, (x) => x.replace('run: (c) => lean(c, favoriteOf(c)) },', 'run: (c) => { throw new Error("x"); } },')); ok("a strategy that breaks harms nobody else", broken.rows.length === 8 && broken.full.lastWindows.every((x) => !x.q.fav && x.q.edge3 && x.q.fade3 !== undefined || !x.q.fav));
const dead = await run(2, (x) => x.replace('CREATE TABLE IF NOT EXISTS picks', 'CREATE TABLE IF NOT EXISTS other')); ok("if its storage breaks, the board still logs every window", dead.rows.length === 8 && dead.rows.every((r) => r.looks.length === 3 || r.close > START + 1.75 * HOUR), JSON.stringify(dead.rows.map((r) => (r.looks || []).length)));
const again = new full.L.BoardLog(full.s.ctx, env); again.now = () => NOW; await again.report(); again.seenPicks = null; const saved = JSON.stringify(full.s.db.prepare("SELECT * FROM picks").all()), row = full.rows[8]; await again.shade({ ...row, pUp: 0.99 }, 120, { ...row, pUp: 0.99 }); ok("a saved pick is never changed, even if asked again after a restart", JSON.stringify(full.s.db.prepare("SELECT * FROM picks").all()) === saved);
ok("the report stays short", JSON.stringify(full.stats).length < 9000, JSON.stringify(full.stats).length);
const ask = async (u) => (await W.default.fetch(new Request("http://b.test" + u), {})).status; ok("the trade list is not passed on to visitors", (await ask("/feed/trades/KXBTC15M-T1798464600000/1798464600")) === 404 && (await ask("/tournament")) === 503);
// ---- going live: the board running now has 12 shadows. The three new ones must start by themselves, and nobody else may be touched.
{ const was = await run(3, (x) => x.replace("STABLE = 15,", "STABLE = 12,").replace(/  \{ id: "(early5|early5back|fadehour)".*\n/g, "")), st = JSON.stringify(was.s.db.prepare("SELECT v FROM meta WHERE k = 'stable'").all()[0]), had = JSON.parse(JSON.parse(st).v), picksWere = was.s.db.prepare("SELECT * FROM picks ORDER BY close").all();
  const L = await load(NAMES), log = new L.BoardLog(was.s.ctx, env), at = NOW, real = Date.now; log.now = () => NOW; Date.now = () => NOW;
  try { await log.wake(); while (was.s.clock.alarm != null && was.s.clock.alarm < at + 2 * HOUR) { NOW = Math.max(NOW + 1, was.s.clock.alarm); was.s.clock.alarm = null; await log.alarm(); }
    const now = JSON.parse(was.s.db.prepare("SELECT v FROM meta WHERE k = 'stable'").all()[0].v), added = now.list.slice(12), t = await log.tournament(500), later = was.s.db.prepare("SELECT * FROM picks ORDER BY close").all();
    ok("going live: the 12 already running keep their start and their record", had.list.length === 12 && JSON.stringify(now.list.slice(0, 12)) === JSON.stringify(had.list) && JSON.stringify(now.champs) === JSON.stringify(had.champs) && JSON.stringify(later.slice(0, picksWere.length)) === JSON.stringify(picksWere), JSON.stringify(now.list.map((e) => e.id)));
    ok("going live: the three new ones start at the next window, once", added.length === 3 && added.map((e) => e.id).join() === "early5,early5back,fadehour" && added.every((e) => e.from > at && e.from <= at + 2 * M15 && e.from % M15 === 0 && !e.checks.length), JSON.stringify(added));
    const mine = t.lastWindows.filter((x) => x.q.early5); ok("going live: they bet only on windows that opened after that", mine.length >= 6 && mine.every((x) => x.close - M15 >= added[0].from) && t.shadows === 15 && t.everTried === 15 && t.leadNeeded > 3.1, JSON.stringify([mine.length, t.leadNeeded]));
    ok("going live: the push is saved beside the picks that used it", t.lastWindows.filter((x) => x.q.fadehour).length >= 5 && t.lastWindows.filter((x) => x.q.fadehour).every((x) => x.q.$push >= 0 && x.q.$push <= 100), JSON.stringify(t.lastWindows.at(-1)));
  } finally { Date.now = real; } }
srv.close(); finish();
