// The "If you had started with $1,000" card, checked against sums done by hand.
import { load, ok, finish, browser } from "./lib.mjs";
const W = await load("PAGE"), b = await browser(), T = 1815236100000;
const row = (i, pUp, upAsk, downAsk, pick, cost, result, more = {}) => ({ id: "KXBTC15M-T" + i, ticker: "KXBTC15M-T" + i, close: T - i * 9e5, loggedAt: T - i * 9e5 - 78e4, pUp, upAsk, downAsk, upSize: 5000, downSize: 5000, pick, cost, edge: pick ? 3 : null, result,
  pnl: pick && result ? (pick === result ? 100 : 0) - cost : null, source: "cloud", ver: 2, spot: 90000, target: 90000, basis: 0, basisN: 0, move: 20, ...more });
async function open(rows, width = 390) {
  const p = await b.newPage({ viewport: { width, height: 900 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.clock.install({ time: T + 6e4 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: T - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: T + 9e4, rows } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  return { p, errs, table: () => p.$$eval("#growRows tr", (x) => Object.fromEntries(x.map((y) => [y.children[0].firstChild.textContent, [y.children[0].lastChild.textContent, y.children[1].firstChild.textContent, y.children[2].textContent].join(" ")]))) };
}
// Oldest first: up wins, up loses, then three downs in a row (the last at 40 cents for Down), then an up.
// $100 at 50 cents: 193 contracts cost 9650 + fee ceil(337.75) = 9988, and 194 would cost 10040. A win pays 19300, so +93.12; a loss is -99.88.
const rows = [
  row(6, 0.60, 50, 51, "up", 52, "up"), row(5, 0.60, 50, 51, "up", 52, "down"), row(4, 0.50, 60, 41, null, null, "down"), row(3, 0.50, 61, 40, null, null, "down"),
  row(2, 0.50, 50, 51, null, null, "up", { upSize: 100 }), row(0, 0.90, 50, 51, "up", 52, null),
];
let x = await open(rows); await x.p.selectOption("#sizePick", "f100"); let t = await x.table();
ok("two bets match a hand count", t["Edge 3¢+ (now)"] === "2 bets $993 −$100", JSON.stringify(t)); // 1000 + 93.12 - 99.88 = 993.24
ok("a strategy that never bets keeps its $1,000", t["Edge 10¢+"] === "0 bets $1,000 $0", t["Edge 10¢+"]);
ok("never buys more than were on offer", t["Against 3 in a row"] === "1 bet $1,048 $0", t["Against 3 in a row"]); // 100 at 50: 5000 + 175 = 5175, pays 10000, so +48.25
await x.p.selectOption("#sizePick", "p10"); t = await x.table(); // the second stake is 10% of 1093.12: 211 contracts cost 10550 + 370 = 10920
ok("a share of the balance follows the balance", t["Edge 3¢+ (now)"] === "2 bets $984 −$109", t["Edge 3¢+ (now)"]);
ok("other sizes and strategies are offered", (await x.p.$$("#sizePick option")).length === 8 && Object.keys(t).length === 10);
ok("the note counts settled windows", /^Replays the 5 settled windows/.test(await x.p.textContent("#growNote")));
await x.p.selectOption("#barPick", "0"); ok("the scorecard's menu does not change it", JSON.stringify(await x.table()) === JSON.stringify(t));
await x.p.evaluate(() => document.getElementById("simOff").click()); ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
// A missed window breaks a run of three.
x = await open([row(6, 0.5, 50, 51, null, null, "down"), row(4, 0.5, 50, 51, null, null, "down"), row(3, 0.5, 50, 51, null, null, "down"), row(2, 0.5, 50, 51, null, null, "up")], 320); t = await x.table();
ok("a gap breaks a run of three", t["Against 3 in a row"] === "0 bets $1,000 $0", t["Against 3 in a row"]);
ok("fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#growCard table").scrollWidth <= document.querySelector("#growCard").clientWidth - 31)); await x.p.close();
x = await open([]); ok("hidden until a window settles", !(await x.p.isVisible("#growCard"))); finish();
