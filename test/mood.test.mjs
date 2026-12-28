// The "Calm vs. jumpy markets" card, checked against sums done by hand.
import { load, ok, finish, browser, PLAIN } from "./lib.mjs";
const W = await load("PAGE"), b = await browser(), FROM = Date.UTC(2026, 11, 24, 21), T = FROM + 6 * 9e5;
// i: windows before the newest one. Windows 0 to 6 close from Dec 24, 4:00 PM New York time on.
const row = (i, move, pUp, upAsk, downAsk, pick, cost, result, more = {}) => ({ id: "KXBTC15M-T" + i, ticker: "KXBTC15M-T" + i, close: T - i * 9e5, loggedAt: T - i * 9e5 - 78e4, pUp, upAsk, downAsk, pick, cost, edge: pick ? 3 : null, result,
  pnl: pick && result ? (pick === result ? 100 : 0) - cost : null, source: "cloud", ver: 2, spot: 50000, target: 50000, basis: 0, basisN: 0, move, ...more });
async function open(rows, width = 390) {
  const c = await b.newContext({ viewport: { width, height: 900 }, timezoneId: "America/New_York" }), p = await c.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.addInitScript(PLAIN); await p.clock.install({ time: T + 6e4 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: T - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: T + 9e4, rows } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  return { p, errs, table: () => p.$$eval("#moodRows tr", (x) => x.map((y) => [...y.children].map((z) => [z.firstChild, ...z.querySelectorAll("small:not(.rate)")].map((q) => q.textContent).join("/")).join(" | "))) };
}
const rows = [
  row(0, 90, 0.90, 50, 51, "up", 52, null),          // not settled yet, but it is the latest window
  row(1, 30, 0.60, 50, 51, "up", 52, "up"),          // exactly on the line, so jumpy. Both rules win 48
  row(2, 29.9, 0.55, 52, 49, null, null, "down"),    // calm. Edge 1 on Up: any edge loses 54
  row(6, 45, 0.30, 35, 66, null, null, "down"),      // the first new window. Jumpy, edge 2 on Down: any edge wins 32
  row(7, 45, 0.56, 50, 51, "up", 52, "down"),        // one window too early for the test. Jumpy: both rules lose 52
  row(8, 20, 0.60, 50, 51, "up", 52, "up"),          // older and calm: both rules win 48
  row(9, null, 0.60, 50, 51, "up", 52, "up"),        // no move saved: left out
  row(10, 45, 0.60, 50, 51, "up", 52, "up", { ver: 1 }),
];
let x = await open(rows), t = await x.table();
ok("two sets of windows, each split in two", t.length === 6 && t[0] === "New windows, from Dec 24, 4:00 PM" && t[3] === "All live windows", JSON.stringify(t));
ok("new windows match a hand count", t[1] === "Calm/1 window | −54.0¢/0 of 1 won/too few | –/no bets yet" && t[2] === "Jumpy/2 windows | +40.0¢/2 of 2 won/too few | +48.0¢/1 of 1 won/too few", JSON.stringify(t.slice(1, 3)));
ok("all windows match a hand count", t[4] === "Calm/2 windows | −3.0¢/1 of 2 won/too few | +48.0¢/1 of 1 won/too few" && t[5] === "Jumpy/3 windows | +9.3¢/2 of 3 won/too few | −2.0¢/1 of 2 won/too few", JSON.stringify(t.slice(4)));
ok("the note uses the latest window", /about \$30 now\. The latest window was jumpy, at \$90\.$/.test(await x.p.textContent("#moodNote")), await x.p.textContent("#moodNote"));
const kept = await x.p.evaluate(() => JSON.stringify(fvb.S.rows)), before = await x.p.textContent("#sTotal"); await x.p.selectOption("#barPick", "0");
ok("the scorecard menu doesn't change this card", JSON.stringify(await x.table()) === JSON.stringify(t)); await x.p.selectOption("#barPick", "3");
ok("saved rows and the scorecard are untouched", (await x.p.evaluate(() => JSON.stringify(fvb.S.rows))) === kept && (await x.p.textContent("#sTotal")) === before);
await x.p.click("#verBtn"); ok("hidden for the first version's rows", !(await x.p.isVisible("#moodCard"))); ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
// 20 jumpy bets, half won: +48 and -52, average -2, spread 51.30, so the range is 1.96 x 51.30 / 4.472 = 22.5
x = await open([...Array(20)].map((_, i) => row(i + 7, 40, 0.60, 50, 51, "up", 52, i % 2 ? "up" : "down")), 320); t = await x.table();
ok("range matches a hand count", t[5] === "Jumpy/20 windows | −2.0¢/10 of 20 won/± 22.5¢ | −2.0¢/10 of 20 won/± 22.5¢", t[5]);
ok("new windows start empty", t[1] === "Calm/0 windows | –/no bets yet | –/no bets yet" && t[2] === "Jumpy/0 windows | –/no bets yet | –/no bets yet", JSON.stringify(t.slice(1, 3)));
ok("fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#moodCard table").scrollWidth <= document.querySelector("#moodCard").clientWidth - 31));
await x.p.close(); x = await open([]); ok("hidden until a window settles", !(await x.p.isVisible("#moodCard"))); finish();
