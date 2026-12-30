// Kalshi's prices minute by minute, and the shadow run against the demo bot's rule. Neither may change what the logger already saves.
import { load, ok, finish, storage } from "./lib.mjs";
const M = 6e4, W9 = 9e5, RD = Date, START = RD.parse("2027-01-10T15:58:30Z"), J = JSON.stringify, NAMES = "packMinutes, shadowRun, RUNNERS, ENTRANTS, RUN_GOAL, RUN_TO, manyFor, takeAt, restAt, RUN_FROM, MINUTE_ROOM, lossOf, lossReport"; let T = START, log = [], hist = 1;
globalThis.Date = class extends RD { constructor(...a) { a.length ? super(...a) : super(T); } static now() { return T; } };
const iso = (t) => new RD(t).toISOString(), priceAt = (t) => 90000 + ((Math.floor(t / M) * 7919) % 101) - 50 + 0.5;
const candle = (end, i) => ({ end_period_ts: end, yes_ask: { low_dollars: (0.5 + i / 100).toFixed(4), high_dollars: "0.7000", close_dollars: "0.6000" }, yes_bid: { low_dollars: "0.4000", high_dollars: "0.5900", close_dollars: "0.5900" } });
globalThis.fetch = async (u) => {
  u = new URL(u); const R = (o) => new Response(J(o)), close = Math.floor(T / W9) * W9 + W9, p = u.pathname, x = priceAt(T); log.push([T, p, u.searchParams.get("end_ts")]);
  if (p.endsWith("/candles")) return R([...Array(125)].map((_, i) => { const s = Math.floor(T / M) * 60 - 60 * (i + 1); return [s, 0, 0, 0, 90000 + ((s / 60) % 9) * 5, 1]; }));
  if (p.endsWith("/ticker")) return R({ bid: x - 1, ask: x + 1, price: x }); if (p.endsWith("/Ticker")) return R({ result: { X: { b: [x - 1], a: [x + 1], c: [x] } } }); if (p.includes("/ticker/btcusd")) return R({ bid: x - 1, ask: x + 1, last: x });
  if (p.endsWith("/markets")) return R({ markets: [{ ticker: "KXBTC15M-" + close, floor_strike: 90000, close_time: iso(close), open_time: iso(close - W9), yes_ask_dollars: "0.55", no_ask_dollars: "0.47", status: "active" }] });
  if (p.endsWith("/orderbook")) return R({ orderbook_fp: { yes_dollars: [["0.53", "5000"]], no_dollars: [["0.45", "5000"]] } });
  if (p.endsWith("/candlesticks")) { const e = +u.searchParams.get("end_ts"); return R({ candlesticks: hist ? [...Array(15)].map((_, i) => candle(e - 840 + 60 * i, i)) : [] }); }
  return R({ market: { ticker: "x", result: "yes", expiration_value: "90020" } });
};
async function run(W, hours) {
  T = START; log = []; const s = storage(), L = new W.BoardLog(s.ctx, {}); await L.wake(); const end = START + hours * 36e5;
  for (let i = 0; i < 20000 && s.clock.alarm <= end; i++) { T = Math.max(T, s.clock.alarm); const before = T; await L.alarm(); if (s.clock.alarm <= before) throw new Error("the alarm did not move on"); }
  const all = (q) => { try { return s.db.prepare(q).all(); } catch { return null; } };
  return { L, db: s.db, rows: J(all("SELECT id, close, data FROM rows ORDER BY close")), picks: J(all("SELECT close, data FROM picks ORDER BY close")), books: J(all("SELECT * FROM books ORDER BY close, s")), minutes: all("SELECT close, tries, data FROM minutes ORDER BY close"), log, wakes: s.clock.alarm };
}
const swap = (a, b) => (s) => { if (s.split(a).length !== 2) throw new Error("moved: " + a); return s.replace(a, b); }, noRec = swap("await this.minutesDue();", "");
const W = await load(NAMES), a = await run(W, 3), b = await run(await load(NAMES, noRec), 3), sec = (t) => (t % W9) / 1000;
ok("saved windows, tournament picks, order books and the alarm clock are the same with and without it", a.rows === b.rows && a.picks === b.picks && a.books === b.books && a.wakes === b.wakes && JSON.parse(a.rows).length === 12);
const strip = (l) => J(l.filter(([, p]) => !p.endsWith("/candlesticks"))), more = a.log.length - b.log.length;
ok("everything else is asked for at the same moments, plus one request a window", strip(a.log) === strip(b.log) && more === a.minutes.length && more >= 10, more + " more, " + a.minutes.length + " saved");
const inRoom = a.log.filter(([t, p]) => p.endsWith("/candlesticks") && sec(t) >= W.MINUTE_ROOM[0]); ok("only in the quiet stretch, never near a look or the open", inRoom.length >= more && inRoom.every(([t]) => sec(t) <= W.MINUTE_ROOM[1] + 1));
ok("without it nothing is saved", b.minutes === null || b.minutes.length === 0);
ok("15 minutes a window, as Kalshi gave them", a.minutes.every((x) => { const d = JSON.parse(x.data); return x.tries === 1 && d.length === 15 && J(d[2]) === J([52, 70, 60, 40, 59, 59]) && d[14][0] === 64; }), a.minutes[0] && a.minutes[0].data);
// packing by hand: both ways Kalshi has written its prices, a missing minute, a broken one
const C = 1e6 * 900, old = { end_period_ts: C - 840, yes_ask: { low: "0.39", high: "0.986", close: "0.55" }, yes_bid: { low: "0", high: "0.54", close: "0.54" } }, bad = { end_period_ts: C - 720, yes_ask: { low_dollars: "x" }, yes_bid: {} };
const pk = W.packMinutes([old, bad, candle(C, 14)], C * 1000); ok("older format, a gap and a broken minute", J(pk[0]) === J([39, 98.6, 55, 0, 54, 54]) && pk[1] === null && pk[2] === null && pk[14][0] === 64 && W.packMinutes(null, C * 1000).every((x) => x === null));
// money by hand. $100 at 55c: 178 contracts cost $97.90, fee ceil(7 x 178 x .55 x .45) = 309c -> 100.99, too much; 176 cost $96.80 + $3.05 = $99.85.
ok("a $100 order", W.manyFor(55) === 176 && W.takeAt(55, true) === (17600 - 9680 - 305) / 100 && W.takeAt(55, false) === -(9680 + 305) / 100, W.manyFor(55) + " " + W.takeAt(55, true));
ok("a taken offer pays no fee", W.restAt(54, true) === (185 * 46) / 100 && W.restAt(54, false) === -(185 * 54) / 100);
const mins = (low, high, ask = 70, bid = 69) => [...Array(15)].map((_, i) => (i === 3 ? [low, 80, 75, 30, high, 74] : i === 4 ? [60, 80, ask, 40, 60, bid] : [60, 80, 75, 40, 60, 60]));
const row = (o = {}) => ({ ver: 2, close: W.RUN_FROM + W9, result: "up", upAsk: 55, downAsk: 46, target: 1e5, spot: 100010, move: 40, looks: [{ s: 300, spot: 100000, move: 40, upAsk: 50, downAsk: 51 }], ...o }), get = (id) => W.RUNNERS.find((x) => x.id === id).run;
ok("the bot's rule: 55 cents or less, never a tie", get("bot")(row()) === W.takeAt(55, true) && get("bot")(row({ upAsk: 56 })) === 0 && get("bot")(row({ upAsk: 50, downAsk: 50 })) === 0 && get("bot")(row({ upAsk: 40, downAsk: 55, result: "up" })) === W.takeAt(55, false));
ok("Up's offer is taken when its asking price reaches it", get("rest")(row(), mins(54, 60)) === W.restAt(54, true) && get("restStrict")(row(), mins(54, 60)) === W.takeAt(70, true) && get("restStrict")(row(), mins(53, 60)) === W.restAt(54, true));
ok("if not, it pays the price 5 minutes in", get("rest")(row(), mins(54.1, 60)) === W.takeAt(70, true) && get("rest")(row({ result: "down" }), mins(60, 60)) === W.takeAt(70, false));
const dn = row({ upAsk: 46, downAsk: 55, result: "down" }), low = (high) => mins(20, high, 26, 25).map((m, i) => (i === 3 ? m : [20, 40, 26, 20, 40, 25])); // Up's best buyer pays 40 at most, except in the 4th minute
ok("Down reads Up's buyers", get("rest")(dn, low(46)) === W.restAt(54, true) && get("rest")(dn, low(45.9)) === W.takeAt(75, true) && get("restStrict")(dn, low(46)) === W.takeAt(75, true) && get("restStrict")(dn, low(47)) === W.restAt(54, true));
ok("no bet needs no minutes, a bet without them can't be scored, 99.5c is too dear", get("rest")(row({ upAsk: 80 }), null) === 0 && get("rest")(row(), null) === null && get("rest")(row(), mins(60, 60).map((m, i) => (i === 3 ? null : m))) === null && get("rest")(row(), mins(60, 60, 99.5)) === 0);
ok("the big early move is merged into the tournament's shadow: one rule, one record", !W.RUNNERS.some((x) => x.id === "early") && W.RUNNERS.map((x) => x.id).join() === "bot,rest,restStrict" && W.ENTRANTS.some((x) => x.id === "early5"));
// the table
const many = (n, f) => [...Array(n)].map((_, i) => { const [r, m] = f(i); return [row({ close: W.RUN_FROM + W9 * (i + 1), ...r }), m]; }), id = (t, k) => t.table.find((x) => x.id === k);
const t1 = W.shadowRun(many(10, (i) => (i === 3 ? [{}, null] : [{ result: i % 2 ? "up" : "down", spot: 1e5, move: i < 5 ? 40 : 90 }, mins(54, 60)]))), w1 = W.takeAt(55, true), l1 = W.takeAt(55, false), seq = [0, 1, 2, 4, 5, 6, 7, 8, 9].map((i) => (i % 2 ? w1 : l1));
let c = 0, top = 0, drop = 0; for (const x of seq) { c += x; top = Math.max(top, c); drop = Math.max(drop, top - c); }
ok("a window one rule can't score is left out for all", t1.windows === 9 && t1.leftOut === 1 && t1.table.every((x) => x.bets === 9));
ok("dollars, windows, markets and the worst drop", id(t1, "bot").dollars === +c.toFixed(2) && id(t1, "bot").perWindow === +(c / 9).toFixed(2) && id(t1, "bot").perBet === +(c / 9).toFixed(2) && id(t1, "bot").worstDrop === Math.round(drop) && t1.calmWindows === 4 && t1.jumpyWindows === 5, J(id(t1, "bot")));
// "rest" is taken only in the windows its side wins, and finds 99.5 cents too dear in the others: a clear winner beside a bot that breaks about even
const never = mins(60, 60, 99.5), wave = (i) => ({ spot: 1e5, move: i % 2 ? 40 : 90 }), good = W.shadowRun(many(700, (i) => [{ result: i % 5 < 3 ? "up" : "down", ...wave(i) }, i % 5 < 3 ? mins(54, 60) : never])), idle = W.shadowRun(many(700, (i) => [{ result: i % 2 ? "up" : "down", ...wave(i) }, never]));
ok("a clear winner meets every rule", id(good, "rest").propose === true && id(good, "rest").bets === 420 && id(good, "rest").won === 420 && good.days === 7.3, J(id(good, "rest")));
ok("dollars a bet are not dollars a window", id(good, "rest").perBet === W.restAt(54, true) && id(good, "rest").perWindow === +(W.restAt(54, true) * 0.6).toFixed(2), J([id(good, "rest").perBet, id(good, "rest").perWindow]));
const e0 = id(idle, "rest"); ok("never betting is ahead of a losing bot but is never proposed", id(idle, "bot").perWindow < 0 && e0.bets === 0 && e0.perBet === null && e0.rules.ahead && e0.rules.dropNoWorse && !e0.rules.profitBeyondLuck && e0.propose === false, J(e0));
const long = W.shadowRun(many(W.RUN_GOAL + 50, (i) => [{ result: i < W.RUN_GOAL ? "down" : "up", ...wave(i) }, mins(54, 60)])); ok("the count stops at 3,000 windows and nothing after them counts", W.RUN_GOAL === 3000 && long.windows === 3000 && id(long, "bot").won === 0 && long.leftOut === 0);
const short = W.shadowRun(many(290, (i) => [{ result: i % 5 < 3 ? "up" : "down", spot: 1e5, move: i % 2 ? 40 : 90 }, mins(54, 60)])); ok("too few windows, no proposal", id(short, "rest").rules.windows === false && id(short, "rest").propose === false);
ok("the strict version is never judged, and an empty run doesn't break", id(good, "restStrict").propose === undefined && W.shadowRun([]).windows === 0 && W.shadowRun([]).table.length === 3);
// why a bet was lost. Up at 55c, 40 a minute, so a usual 13-minute move is 40 x sqrt(13) = 144.22
const lost = (o) => row({ result: "down", final: 99900, loggedAt: W.RUN_FROM + 120100, looks: [{ s: 300, spot: 1e5, move: 40, upAsk: 50, downAsk: 51 }], ...o }), why = (o) => W.lossOf(lost(o)).split(":")[0];
ok("each loss gets one reason, the first that fits", why({}) === "drifted across from the right side" && why({ loggedAt: W.RUN_FROM + 125001 }) === "late entry" && why({ spot: 99999 }) === "Bitcoin was already on the wrong side" && why({ final: 99721 }) === "spike" && why({ final: 99722 }) === "drifted across from the right side" && why({ final: 99964 }) === "near miss" && why({ final: 99963 }) === "drifted across from the right side" && why({ looks: [{ s: 420, upAsk: 71, downAsk: 30 }] }).startsWith("was well ahead") && why({ looks: [{ s: 420, upAsk: 70, downAsk: 31 }] }).startsWith("drifted"));
ok("the same for Down", W.lossOf(lost({ result: "up", upAsk: 46, downAsk: 55, spot: 99990, final: 100100 })) === "drifted across from the right side" && W.lossOf(lost({ result: "up", upAsk: 46, downAsk: 55, spot: 100010, final: 100100 })) === "Bitcoin was already on the wrong side" && W.lossOf(lost({ result: "up", upAsk: 46, downAsk: 55, spot: 99990, final: 100100, looks: [{ s: 600, upAsk: 30, downAsk: 71 }] })).startsWith("was well ahead"));
const lr = W.lossReport([lost({}), lost({ result: "up", final: 100100 }), lost({ upAsk: 60 }), lost({ final: 99721 }), lost({})]); ok("the loss report adds up", lr.bets === 4 && lr.won === 1 && lr.dollars === +(3 * l1 + w1).toFixed(2) && lr.losses[0].bets === 2 && lr.losses[0].dollars === +(2 * l1).toFixed(2) && lr.losses[1].bets === 1 && lr.feesPaid === 12.2 && lr.spreadPaid === 3.52 && lr.worst.length === 3 && lr.worst[0].why.startsWith("spike") && lr.worst[0].usualMoves === 2, J(lr));
ok("no bets, no losses", J(W.lossReport([]).losses) === "[]" && W.lossReport([]).bets === 0);
// the run's last window, by date
{ const at = (c) => a.db.prepare("UPDATE rows SET close = ?, data = json_set(data, '$.close', ?) WHERE close = ?").run(c, c, JSON.parse(a.rows)[0].close), was = JSON.parse(a.rows)[0].close; at(W.RUN_TO + W9); const over = a.L.shadows().counted.windows; a.db.prepare("UPDATE rows SET close = ?, data = json_set(data, '$.close', ?) WHERE close = ?").run(was, was, W.RUN_TO + W9);
  ok("a window that opens after Feb 3 doesn't count", W.RUN_TO === RD.parse("2027-02-04T00:00:00-05:00") && over === a.L.shadows().counted.windows - 1, over); }
// from storage, through the front door
const env = { BOARD_LOG: { idFromName: () => 1, get: () => a.L } }, res = await W.default.fetch(new Request("https://b.test/shadows"), env), sh = await res.json(), n = a.minutes.length;
ok("the report counts the saved windows", res.status === 200 && sh.counted.windows === n && sh.seen.windows === 0 && sh.from === "2026-12-30T19:30Z" && /180 contracts/.test(sh.units) && /merged/.test(sh.merged) && sh.last24h.windows === n && sh.bot.last24h.bets === sh.bot.sinceStart.bets && sh.bot.sinceStart.bets === sh.counted.table[0].bets + sh.waitingForMinutes, J([sh.counted.windows, sh.counted.leftOut, n]));
const txt = await (await W.default.fetch(new Request("https://b.test/minutes.csv?since=" + a.minutes[2].close), env)).text(), lines = txt.trim().split("\n"); ok("the short lines", lines.length === n - 2 && lines[0].split(",").length === 91 && lines.every((l) => l.split(",").length === 91) && lines[1].startsWith(a.minutes[3].close + ",50,70,60,40,59,59,51,"), lines[1]);
ok("not set up: says so", (await W.default.fetch(new Request("https://b.test/shadows"), {})).status === 503);
// Kalshi has no history: 4 tries, then it stops. A saved window is never written over. A broken table stops nothing.
hist = 0; const d = await run(W, 9), tried = J(d.minutes.map((x) => x.tries)); hist = 1;
ok("gives up after 4 tries", d.minutes.some((x) => x.tries === 4) && d.minutes.every((x) => x.tries <= 4 && x.data === null) && d.L.shadows().counted.windows === 0, tried);
const f = await run(await load(NAMES, swap("CREATE TABLE IF NOT EXISTS minutes (", "CREATE TABLE IF NOT EXISTS minutes ((")), 2); ok("if its table can't be made, the logger carries on", f.minutes === null && JSON.parse(f.rows).length === 8 && J(JSON.parse(f.rows).slice(0, 7)) === J(JSON.parse(a.rows).slice(0, 7)), JSON.parse(f.rows).length + " rows");
finish();
