// The 7-minute look, and the card that compares buying the favorite at 2 and at 7 minutes. Checked against sums done by hand.
import { load, ok, finish, storage, browser, PLAIN } from "./lib.mjs";
const J = JSON.stringify, W = await load("PAGE");
// ---- saving it: one window through the logger, with prices that move
const C = Date.parse("2027-07-10T16:15:00Z"), op = C - 9e5, RD = Date, real = globalThis.fetch; let T = op + 500, ask = ["0.50", "0.52"], down = false;
{
  const { db, clock, ctx } = storage(); globalThis.Date = class extends RD { constructor(...a) { a.length ? super(...a) : super(T); } static now() { return T; } };
  globalThis.fetch = async (u) => { u = new URL(u); const R = (o) => new Response(J(o)), close = Math.floor(T / 9e5) * 9e5 + 9e5, p = u.pathname, iso = (t) => new RD(t).toISOString(); if (down) return new Response("busy", { status: 503 });
    if (p.endsWith("/candles")) return R([...Array(125)].map((_, i) => [Math.floor(T / 6e4) * 60 - 60 * (i + 1), 0, 0, 0, 90000 + (i % 7) * 10, 1]));
    if (p.endsWith("/ticker")) return R({ bid: "90010", ask: "90012", price: "90011" }); if (p.endsWith("/Ticker")) return R({ result: { X: { b: ["90010"], a: ["90012"], c: ["90011"] } } }); if (p.includes("btcusd")) return R({ bid: "90010", ask: "90012", last: "90011" });
    if (p.endsWith("/markets")) return R({ markets: [{ ticker: "KXBTC15M-T" + close, floor_strike: 90000, close_time: iso(close), open_time: iso(close - 9e5), yes_ask_dollars: ask[0], no_ask_dollars: ask[1] }] });
    if (p.endsWith("/orderbook")) return R({ orderbook_fp: { yes_dollars: [[(1 - ask[1]).toFixed(2), "5"]], no_dollars: [[(1 - ask[0]).toFixed(2), "5"]] } });
    return R({ market: { ticker: "x", result: "", expiration_value: "" } }); };
  const L = new W.BoardLog(ctx, {}), row = (c = C) => JSON.parse(db.prepare("SELECT data FROM rows WHERE close=?").get(c).data), run = async (t) => { T = t; await L.alarm(); }; await L.wake();
  await run(op + 120100); const first = row(), bet = (r) => J([r.pick, r.cost, r.edge, r.pUp, r.upAsk, r.downAsk, r.loggedAt]);
  await run(op + 300100); ok("after 5 minutes it wakes for 7", clock.alarm <= op + 420e3 && clock.alarm > T, String((clock.alarm - op) / 1e3));
  ask = ["0.30", "0.72"]; await run(op + 420100); let r = row();   // Up is now cheap enough to tempt a bet or an offer
  ok("the 7-minute price is saved", J(r.looks.map((l) => l.s)) === "[300,420]" && r.looks[1].upAsk === 30 && r.looks[1].downAsk === 72 && r.looks[1].t === T, J(r.looks));
  ok("it wakes for 10 minutes next", clock.alarm <= op + 600e3 && clock.alarm > T); await run(op + 421100); ok("7 minutes is saved once", row().looks.length === 2); const row420 = (row().offers || []).map((o) => o.s);
  await run(op + 600100); r = row(); ok("5, 7 and 10 minutes, in order", J(r.looks.map((l) => l.s)) === "[300,420,600]");
  ok("no paper offer at 7 minutes", J(row420) === "[120,300]", J(row420)); ok("the window's own bet and prices don't change", bet(r) === bet(first), bet(r));
  // the next window: the feeds are down from 7 minutes until the look is too late
  ask = ["0.50", "0.52"]; await run(C + 120100); await run(C + 300100); down = true; await run(C + 420100); ok("a failed look is tried again soon", clock.alarm - T <= 16e3); await run(C + 470e3); down = false; await run(C + 485e3); await run(C + 600100);
  ok("a missed 7-minute look doesn't stop the 10-minute one", J(row(C + 9e5).looks.map((l) => l.s)) === "[300,600]", J(row(C + 9e5).looks.map((l) => l.s)));
  globalThis.Date = RD; globalThis.fetch = real;
}
// ---- the card
const b = await browser(), N = 1815236100000;
const seven = (upAsk, downAsk) => ({ looks: [{ s: 300, t: 0, spot: 90000, basis: 0, move: 20, pUp: 0.5, upAsk: 50, downAsk: 51, pOld: 0.5, behind: 0 }, { s: 420, t: 0, spot: 90001, basis: 0, move: 21, pUp: 0.6, upAsk, downAsk, pOld: 0.61, behind: 0 }] });
const row = (i, upAsk, downAsk, result, more = {}) => ({ id: "KXBTC15M-T" + i, ticker: "KXBTC15M-T" + i, close: N - i * 9e5, loggedAt: N - i * 9e5 - 78e4, pUp: 0.5, upAsk, downAsk, pick: null, cost: null, edge: null, result, pnl: null, source: "cloud", ver: 2, spot: 90000, target: 90000, basis: 0, basisN: 0, move: 20, ...more });
async function open(rows, width = 390) {
  const p = await b.newPage({ viewport: { width, height: 900 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.addInitScript(PLAIN); await p.clock.install({ time: N + 6e4 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: N - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: N + 9e4, rows } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  return { p, errs, shown: () => p.isVisible("#lateCard"), note: () => p.textContent("#lateNote"), table: () => p.$$eval("#lateRows tr", (x) => x.map((y) => [...y.children].map((z) => plain(z)).join("|")).join(" ; ")) };
}
// 2 minutes: Up 60+2=62 won +38; Down 55+2=57 lost -57; Up 70+2=72 won +28. Sum +9, average +3.0.
// 7 minutes: Up 80+2=82 won +18; Up 65+2=67 won +33 (the favorite had changed sides); Up 90+1=91 won +9. Sum +60, average +20.0. Difference +17.0.
let x = await open([row(1, 60, 41, "up", seven(80, 21)), row(2, 46, 55, "up", seven(65, 36)), row(3, 70, 31, "up", seven(90, 11)),
  row(4, 60, 41, "down", { looks: seven(80, 21).looks.slice(0, 1) }),   // no 7-minute price
  row(5, 60, 41, "down", seven(99.2, 0.9)),                             // 99.2 + 1 fee: no room to win
  row(6, 50.5, 50.5, "down", seven(80, 21)),                            // no favorite at 2 minutes
  row(0, 60, 41, null, seven(80, 21))]);                                // not settled yet
ok("sums match a hand count", (await x.table()) === "At 2 minutes|2 of 3|+3.0¢too few ; At 7 minutes|3 of 3|+20.0¢too few ; Difference||+17.0¢too few", await x.table());
ok("says how far along it is", /^From 3 settled windows with a 7-minute price, of the 3,000 needed\.$/.test(await x.note()), await x.note());
await x.p.evaluate(() => { fvb.S.openRow = "KXBTC15M-T1"; document.getElementById("barPick").dispatchEvent(new Event("change")); }); ok("a window's details list the 7-minute look", /At 7 min: .*chance up 60%, Up cost 80/.test(await x.p.textContent("#logRows")));
await x.p.evaluate(() => document.getElementById("copyCsv").click()); await x.p.waitForTimeout(60); const csv = (await x.p.inputValue("#csvOut")).split("\n"), head = csv[0].split(",");
ok("the CSV adds it at the end and moves nothing", head.slice(-7).join() === "spot_7min,basis_7min,move_7min,pUp_7min,upAsk_7min,downAsk_7min,pOld_7min" && head[24] === "spot_5min" && head[31] === "spot_10min" && head[38] === "behind" && csv.every((l) => l.split(",").length === head.length) && csv.some((l) => /,90001,0,21,0\.6,80,21,0\.61$/.test(l)), csv[0]);
ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
// 20 windows, half won. 2 minutes: +38 or -62, average -12, spread 51.30, range 22.5. 7 minutes: +18 or -82, average -32, range 22.5. The difference is always -20, so its range is 0.
x = await open([...Array(20)].map((_, i) => row(i + 1, 60, 41, i % 2 ? "up" : "down", seven(80, 21))), 320);
ok("ranges match a hand count", (await x.table()) === "At 2 minutes|10 of 20|−12.0¢± 22.5¢ ; At 7 minutes|10 of 20|−32.0¢± 22.5¢ ; Difference||−20.0¢± 0.0¢", await x.table());
ok("fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#lateCard table").scrollWidth <= document.querySelector("#lateCard").clientWidth - 31)); await x.p.close();
x = await open([row(0, 60, 41, null, seven(80, 21)), row(1, 60, 41, "up")]); ok("waits for the first one to settle", (await x.shown()) && /^Waiting for the first window/.test(await x.note()) && (await x.table()) === ""); await x.p.close();
x = await open([row(1, 60, 41, "up")]); ok("hidden until a 7-minute price is saved", !(await x.shown()) && !x.errs.length, x.errs.join()); await x.p.close();
// ---- the same two moments, only at 55¢ or less. FROM: when the first window that counts opens.
const FROM = Date.UTC(2026, 11, 28, 21, 15), near = (x) => x.p.$$eval("#nearRows tr", (e) => e.map((y) => [...y.children].map((z) => plain(z)).join("|")).join(" ; "));
// 2 minutes: a Up 52+2, won +46; b 60, too dear; c Down 54+2, won +44; d Up 55+2, lost -57; e 56, too dear. 2 of 3, +33, average +11.0.
// 7 minutes: a Up 54+2, won +44; b Down 53+2, lost -55; c 70, too dear; d Up 55+2, lost -57; e 55.5, too dear. 1 of 3, -68, average -22.7. Difference -33.7.
const set = [row(1, 52, 49, "up", seven(54, 47)), row(2, 60, 41, "up", seven(48, 53)), row(3, 47, 54, "down", seven(70, 31)), row(4, 55, 46, "down", seven(55, 46)), { ...row(5, 56, 45, "up", seven(45.5, 55.5)), close: FROM + 9e5 },
  row(6, 52, 49, "down", { looks: seven(54, 47).looks.slice(0, 1) }),    // no 7-minute price
  row(0, 52, 49, null, seven(54, 47)),                                   // not settled yet
  { ...row(7, 51, 50, "up", seven(51, 50)), close: FROM }];              // opened just before the start: Up 51+2, won +47 at both. Only in the second group: +80/4 = +20.0 and -21/4 = -5.25
x = await open(set); const got = await near(x);
ok("55¢ or less, 2 against 7 minutes: matches a hand count", /^New windows, from [^|;]+ \(5\) ; At 2 minutes\|2 of 3\|\+11\.0¢too few ; At 7 minutes\|1 of 3\|−22\.7¢too few ; Difference\|\|−33\.7¢too few ; All live windows with a 7-minute price \(6\) ; At 2 minutes\|3 of 4\|\+20\.0¢too few ; At 7 minutes\|2 of 4\|−5\.[23]¢too few ; Difference\|\|−25\.[23]¢too few$/.test(got), got);
ok("it says how far along it is", /^3 of 500 bets at 7 minutes settled, in windows opening from /.test(await x.p.textContent("#nearNote")), await x.p.textContent("#nearNote")); ok("the first card is unchanged by it", /At 2 minutes/.test(await x.table()) && !x.errs.length, x.errs.join()); await x.p.close();
x = await open([{ ...row(1, 51, 50, "up", seven(51, 50)), close: FROM }], 320); ok("before the first new window settles: no bets, and the older ones for comparison", /\(0\) ; At 2 minutes\|no bets\|– ; At 7 minutes\|no bets\|– ; Difference\|\|– ; All live windows with a 7-minute price \(1\) ; At 2 minutes\|1 of 1\|\+47\.0¢too few/.test(await near(x)) && /^0 of 500/.test(await x.p.textContent("#nearNote")), await near(x));
ok("the new card fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#nearCard table").scrollWidth <= document.querySelector("#nearCard").clientWidth - 31)); await x.p.close();
x = await open([row(1, 60, 41, "up")]); ok("hidden until a 7-minute price is saved, too", !(await x.p.isVisible("#nearCard"))); await x.p.close();
// 40 windows, half won at both minutes: +46 or -54 at 2 (average -4, range 15.7), +44 or -56 at 7 (average -6, range 15.7). Difference -2.0, range 22.2.
x = await open([...Array(40)].map((_, i) => row(i + 1, 52, 49, i % 2 ? "up" : "down", seven(54, 47))), 320); ok("its ranges match a hand count", /At 2 minutes\|20 of 40\|−4\.0¢± 15\.7¢ ; At 7 minutes\|20 of 40\|−6\.0¢± 15\.7¢ ; Difference\|\|−2\.0¢± 22\.2¢/.test(await near(x)), await near(x)); await x.p.close();
await b.close(); finish();
