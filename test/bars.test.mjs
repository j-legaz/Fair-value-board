// The "Profit at other thresholds" card, checked against sums done by hand.
import { load, ok, finish, browser } from "./lib.mjs";
const W = await load("PAGE"), b = await browser(), T = 1815236100000;
const row = (i, pUp, upAsk, downAsk, pick, cost, result, more = {}) => ({ id: "KXBTC15M-T" + i, ticker: "KXBTC15M-T" + i, close: T - i * 9e5, loggedAt: T - i * 9e5 - 78e4, pUp, upAsk, downAsk, pick, cost, edge: pick ? 3 : null, result,
  pnl: pick && result ? (pick === result ? 100 : 0) - cost : null, source: "cloud", ver: 2, spot: 90000, target: 90000, basis: 0, basisN: 0, move: 20, ...more });
async function open(rows, width = 390) {
  const p = await b.newPage({ viewport: { width, height: 900 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.clock.install({ time: T + 6e4 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: T - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: T + 9e4, rows } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  return { p, errs, table: () => p.$$eval("#barRows tr", (x) => x.map((y) => [...y.children].map((z) => z.textContent))) };
}
const rows = [
  row(1, 0.60, 50, 51, "up", 52, "up"),       // edge 8, won: +48
  row(2, 0.55, 52, 49, null, null, "down"),   // edge 1 on Up, lost: -54
  row(3, 0.30, 35, 66, null, null, "down"),   // edge 2 on Down, won: +32
  row(4, 0.50, 50, 51, null, null, "up"),     // no edge on either side
  row(5, 0.56, 50, 51, "up", 52, "down"),     // edge exactly 4, lost: -52
  row(0, 0.90, 50, 51, "up", 52, null),       // not settled yet
  row(7, 0.90, 50, 51, "up", 52, "up", { ver: 1 }),
];
let x = await open(rows), t = await x.table();
const is = (i, ...want) => want.every((w, k) => t[i][k] === w);
ok("sums match a hand count", t.length === 8 && is(0, "Any edge", "2 of 4", "−26.0¢") && is(1, "1¢", "2 of 4", "−26.0¢") && is(2, "2¢", "2 of 3", "+28.0¢") && is(4, "4¢", "1 of 2", "−4.0¢") && is(5, "5¢", "1 of 1", "+48.0¢") && is(6, "7¢", "1 of 1", "+48.0¢") && is(7, "10¢", "no bets", "–"), JSON.stringify(t));
ok("the threshold in use matches the scorecard", is(3, "3¢ (now)", "1 of 2", "−4.0¢") && (await x.p.textContent("#sTotal")) === "−4.0¢" && (await x.p.textContent("#sWin")) === "1 of 2", JSON.stringify(t[3]));
ok("only settled windows from this version count", /^From 5 settled windows\./.test(await x.p.textContent("#barNote")), await x.p.textContent("#barNote"));
ok("no range for a few bets", t[0][3] === "−6.5¢too few", t[0][3]);
await x.p.click("#verBtn"); ok("hidden for the first version's rows", !(await x.p.isVisible("#barCard"))); ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
// 20 bets, half won: +48 and -52, average -2, spread 51.30, so the range is 1.96 x 51.30 / 4.472 = 22.5
x = await open([...Array(20)].map((_, i) => row(i + 1, 0.60, 50, 51, "up", 52, i % 2 ? "up" : "down")), 320); t = await x.table();
ok("range matches a hand count", t[3][3] === "−2.0¢± 22.5¢" && t[3][1] === "10 of 20", JSON.stringify(t[3]));
ok("fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#barCard table").scrollWidth <= document.querySelector("#barCard").clientWidth - 31));
await x.p.close(); x = await open([]); ok("hidden until a window settles", !(await x.p.isVisible("#barCard"))); finish();
