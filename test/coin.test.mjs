// The near coin flips card: the favorite, only at 55¢ or less, from a fixed start, judged on its first 500 bets. Checked against sums done by hand.
import { load, ok, finish, browser, PLAIN } from "./lib.mjs";
const W = await load("PAGE"), b = await browser(), M = 9e5, FROM = Date.parse("2026-12-27T20:00:00Z"), ADD = FROM + 1500 * M;      // the first window that counts opens at FROM
// i: how many windows after the start this one opens. i = 0 is the first that counts, -1 the last that doesn't.
const row = (i, upAsk, downAsk, result, more = {}) => ({ id: "KXBTC15M-T" + i, ticker: "KXBTC15M-T" + i, close: FROM + (i + 1) * M, loggedAt: FROM + i * M + 12e4, pUp: 0.5, upAsk, downAsk, pick: null, cost: null, edge: null, result, pnl: null, source: "cloud", ver: 2, spot: 90000, target: 90000, basis: 0, basisN: 0, move: 20, ...more });
async function open(rows, { width = 390, now = ADD } = {}) {
  const p = await b.newPage({ viewport: { width, height: 900 }, timezoneId: "America/New_York", locale: "en-US" }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.addInitScript(PLAIN); await p.clock.install({ time: now });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: FROM - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: now + 9e4, rows } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  return { p, errs, card: () => p.isVisible("#coinCard"), note: async () => (await p.textContent("#coinNote")).replace(/\u202f/g, " "), nums: () => p.$$eval("#coinCard .stats > div:not(.rate)", (x) => x.map((y) => [...y.children].slice(1).map((z) => z.textContent).join("")).join(" | ")) };
}
// Costs with the 2¢ fee: 52+2=54 won +46; 55+2=57 lost -57; Down 53+2=55 won +45. Sum +34, average +11.3, needed 166/3 = 55.3%.
let x = await open([row(0, 52, 49, "up"), row(3, 55, 46, "down"), row(4, 48, 53, "down"),
  row(-1, 52, 49, "up"),                    // opened just before the start
  row(1, 56, 45, "up"),                     // the favorite costs more than 55¢
  row(2, 50.5, 50.5, "up"),                 // no favorite
  row(5, 52, null, "up"), row(6, null, null, "up"),      // a price is missing
  row(7, 52, 49, null)]);                   // not settled yet
ok("sums match a hand count", (await x.nums()) === "66.7%2 of 3 | 55.3% | +34.0¢ | +11.3¢too few for a ±", await x.nums());
ok("says how far along it is", (await x.note()) === "3 of 500 bets settled, in windows opening from Dec 27, 3:00 PM.", await x.note()); ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
// before the start, and after it with nothing settled
x = await open([row(-1, 52, 49, "up"), row(-2, 52, 49, "up")], { now: FROM - 6e5 }); ok("before the start it counts nothing", (await x.note()) === "Starts from zero with the window opening Dec 27, 3:00 PM." && (await x.nums()) === "– | – | – | –", (await x.note()) + (await x.nums())); await x.p.close();
x = await open([row(-1, 52, 49, "up"), row(0, 60, 41, "up"), row(1, 52, 49, null)], { now: FROM + 2 * M }); ok("then waits for its first bet", /^Waiting for the first bet to settle/.test(await x.note()) && (await x.nums()) === "– | – | – | –", await x.note()); await x.p.close();
// 20 bets, half won: +46 or -54, average -4, range 1.96 * 51.30 / sqrt(20) = 22.5
x = await open([...Array(20)].map((_, i) => row(i, 52, 49, i % 2 ? "up" : "down")), { width: 320 }); ok("the range matches a hand count", (await x.nums()) === "50.0%10 of 20 | 54.0% | −80.0¢ | −4.0¢± 22.5¢", await x.nums());
ok("fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("#coinCard *")].every((e) => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === "inline"))); await x.p.close();
// 500 bets: 300 won is +6.0 (range 4.3), 290 won is +4.0 (range 4.3). The bets after the 500th, all won, must not change either answer.
const run = (won, n = 500, extra = 60) => [...Array(n + extra)].map((_, i) => row(i, 52, 49, i >= n || i % 500 < won ? "up" : "down")).reverse();
x = await open(run(300, 499, 0)); ok("no verdict at 499", /^499 of 500 bets settled/.test(await x.note()), await x.note()); await x.p.close();
x = await open(run(300)); ok("passes when the average clears its range", (await x.note()) === "Judged on its 500 bets: it passed. Later bets aren’t counted." && (await x.nums()) === "60.0%300 of 500 | 54.0% | +3000.0¢ | +6.0¢± 4.3¢", (await x.note()) + (await x.nums())); await x.p.close();
x = await open(run(290)); ok("ahead by less than its range is not a pass", (await x.note()) === "Judged on its 500 bets: it did not pass. Later bets aren’t counted." && (await x.nums()) === "58.0%290 of 500 | 54.0% | +2000.0¢ | +4.0¢± 4.3¢", (await x.note()) + (await x.nums()));
ok("the saved rows are not changed", await x.p.evaluate(() => fvb.S.rows.every((r) => r.pick === null && r.cost === null && r.pnl === null)) && !x.errs.length, x.errs.join()); await x.p.close();
await b.close(); finish();
