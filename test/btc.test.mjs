// The "Bitcoin over time" card: drawn from what the windows already saved, plus the live price. Checked against hand counts.
import { load, ok, finish, browser, PLAIN } from "./lib.mjs";
const W = await load("PAGE"), b = await browser(), T = Date.UTC(2026, 11, 30, 18), M = 9e5;      // T: a quarter hour. Times are shown in New York time
// Window i back: opens at price at(i), and the looks in between add 1, 2, 3, 4 dollars
const row = (i, target, more = {}) => ({ id: "KXBTC15M-T" + i, ticker: "KXBTC15M-T" + i, close: T - i * M, loggedAt: T - (i + 1) * M + 12e4, pUp: 0.5, upAsk: 52, downAsk: 49, upSize: 5000, downSize: 5000, pick: null, cost: null, edge: null, result: "up", pnl: null, source: "cloud", ver: 2, spot: target + 1, target, basis: 0, basisN: 0, move: 20,
  looks: [300, 420, 600].map((s, k) => ({ s, t: T - (i + 1) * M + s * 1e3, spot: target + 2 + k, pUp: 0.5, upAsk: 52, downAsk: 49 })), ...more });
async function open(rows, { width = 390, spot = null } = {}) {
  const p = await b.newPage({ viewport: { width, height: 900 }, timezoneId: "America/New_York", locale: "en-US" }), errs = [], asked = new Set(); p.on("pageerror", (e) => errs.push(e.message)); await p.addInitScript(PLAIN); await p.clock.install({ time: T + 6e4 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); asked.add(u.host + u.pathname); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: T - 9e8, missed: 0, basis: { v: 0, n: 0 }, next: T + 9e4, rows } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  const live = async (v) => { await p.evaluate((v) => { fvb.S.spot = v; fvb.S.spotAt = Date.now(); }, v); await p.clock.runFor(6000); }; if (spot) await live(spot);
  const see = () => p.evaluate(() => ({ price: document.getElementById("btcPrice").textContent, move: document.getElementById("btcMove").textContent, tone: document.getElementById("btcMove").className, when: document.getElementById("btcWhen").textContent, high: plain(document.getElementById("btcHigh")) + " " + document.getElementById("btcHighAt").textContent, low: plain(document.getElementById("btcLow")) + " " + document.getElementById("btcLowAt").textContent }));
  return { p, errs, asked, live, see, points: () => p.$eval("#btcChart polyline", (e) => e.getAttribute("points").split(" ").length), says: () => p.getAttribute("#btcChart", "aria-label"), press: (k) => p.click('#btcFrames button[aria-label="' + k + '"]') };
}
// 40 hours: starts at 48,000, a top of 50,000 20 hours ago, a bottom of 47,000 2 hours ago, and 48,480 in the newest window
const path = (i) => i === 80 ? 50000 : i === 8 ? 47000 : i === 0 ? 48480 : i === 159 ? 48000 : 48200, many = [...Array(160)].map((_, i) => row(i, path(i), i ? {} : { final: 48600 }));
let x = await open(many), s = await x.see();
ok("price, change and share against the start", s.price === "$48,600" && s.move === "+$600 (+1.3%)" && s.tone === "win", JSON.stringify(s)); // 600 / 48000 = 1.25%
ok("says since when", s.when === "Since Mon 9:00 PM", s.when); // 160 windows of 15 minutes before Wed 1:00 PM
ok("high and low, with when", s.high === "$50,004 Tue 4:55 PM" && s.low === "$47,000 Wed 10:45 AM", JSON.stringify([s.high, s.low])); // 50,000 + 4 at the 10-minute look of window 80; window 8 opens 2 hours 15 minutes before 1 PM
ok("described for screen readers", /^Line graph of Bitcoin’s price since Mon 9:00 PM\. Latest: \$48,600, \+\$600 \(\+1\.3%\)\. High \$50,004, low \$47,000\./.test(await x.says()), await x.says());
ok("every saved price is used", (await x.p.evaluate(() => bitcoinPoints(fvb.S.rows).length)) === 160 * 5 + 1, await x.p.evaluate(() => bitcoinPoints(fvb.S.rows).length)); ok("the line stays light, and keeps the high and the low", (await x.points()) <= 404 && (await x.points()) > 250, await x.points());
ok("it asks for nothing new", [...x.asked].every((u) => /^b\.test\/($|feed\/|log|tournament|feeds)/.test(u)), [...x.asked].join());
// Time frames: the same buttons as the $1,000 graph, each on its own
ok("the same time frames as the $1,000 graph", (await x.p.$$eval("#btcFrames button", (e) => e.map((y) => y.textContent + (y.disabled ? " off" : "")).join())) === "6H,12H,1D,3D off,5D off,1W off,1M off,All", await x.p.$$eval("#btcFrames button", (e) => e.map((y) => y.textContent + (y.disabled ? " off" : "")).join()));
const before = await x.p.textContent("#growLegend"); await x.press("Last 6 hours"); s = await x.see(); // the frame starts at 7:00 AM, where a window opened at 48,200
ok("six hours starts over", s.move === "+$400 (+0.8%)" && s.when === "Since Wed 7:00 AM" && s.high === "$48,600 now" && s.low === "$47,000 Wed 10:45 AM", JSON.stringify(s)); ok("and leaves the $1,000 graph alone", (await x.p.textContent("#growLegend")) === before && (await x.p.getAttribute('#framePick button[aria-label="All"]', "aria-pressed")) === "true");
// Looking back
await x.p.focus("#btcChart"); await x.p.keyboard.press("ArrowLeft"); s = await x.see(); ok("an arrow key steps back one price", s.price === "$48,484" && s.move === "+$284 (+0.6%)" && s.when === "Wed 12:55 PM, since Wed 7:00 AM" && (await x.p.isVisible("#btcNow")), JSON.stringify(s));
const box = await (await x.p.$("#btcChart")).boundingBox(); await x.p.mouse.move(box.x + 52, box.y + 60); s = await x.see(); ok("pointing at the left edge shows the start", s.price === "$48,200" && s.move === "$0 (0.0%)" && s.tone === "", JSON.stringify(s)); await x.p.mouse.move(box.x + 52, box.y - 300); ok("moving away goes back to now", (await x.see()).price === "$48,600");
await x.p.focus("#btcChart"); for (let i = 0; i < 400; i++) await x.p.keyboard.press("ArrowLeft"); ok("it stops at the start", (await x.see()).price === "$48,200"); await x.p.click("#btcNow"); ok("back to now", (await x.see()).price === "$48,600" && !(await x.p.isVisible("#btcNow")));
// The live end. Six hours back from just after 1:01 PM, the first price is the 7:02 look at 48,201
await x.live(47900); s = await x.see(); ok("the live price is the last point", s.price === "$47,900" && s.move === "−$301 (−0.6%)" && s.when === "Since Wed 7:02 AM" && s.tone === "loss", JSON.stringify(s)); await x.live(47950); ok("and moves along", (await x.see()).price === "$47,950");
await x.p.focus("#btcChart"); await x.p.keyboard.press("ArrowLeft"); const held = await x.see(); await x.live(48100); ok("while looking back it holds still", JSON.stringify(await x.see()) === JSON.stringify(held), JSON.stringify([held, await x.see()])); await x.p.click("#btcNow");
await x.p.clock.runFor(60e3); ok("an old live price is not drawn as now", (await x.see()).price === "$48,600", (await x.see()).price);
ok("saved rows are untouched", (await x.p.evaluate(() => JSON.stringify(fvb.S.rows.map((r) => [r.close, r.target, r.spot])))) === JSON.stringify(many.map((r) => [r.close, r.target, r.spot])));
await x.p.evaluate(() => document.getElementById("simOn")?.click()); await x.p.clock.runFor(2000); ok("hidden with simulated data", !(await x.p.isVisible("#btcCard")) || !(await x.p.$("#simOn"))); ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
// Odd rows: a first-version row, a missing price, a window that is still open, and a tap into the future
x = await open([row(0, 48480, { result: null, looks: [] }), row(1, null, { spot: null, looks: [] }), row(2, 48000), row(3, 99999, { ver: 1 })]); s = await x.see(); ok("only good prices count", s.low.startsWith("$48,000 ") && s.high.startsWith("$48,481 ") && s.price === "$48,481", JSON.stringify(s)); await x.p.close();
x = await open([]); ok("hidden until there is something to draw", !(await x.p.isVisible("#btcCard"))); await x.p.close();
x = await open(many, { width: 320, spot: 48700 }); ok("fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById("btcCard").scrollWidth <= document.getElementById("btcCard").clientWidth)); ok("no page errors there", !x.errs.length, x.errs.join()); await x.p.close(); finish();
