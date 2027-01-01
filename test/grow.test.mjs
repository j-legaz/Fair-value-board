// The "If you had started with $1,000" card, checked against sums done by hand.
import { load, ok, finish, browser, PLAIN } from "./lib.mjs";
const W = await load("PAGE"), b = await browser(), T = 1815236100000;
const row = (i, pUp, upAsk, downAsk, pick, cost, result, more = {}) => ({ id: "KXBTC15M-T" + i, ticker: "KXBTC15M-T" + i, close: T - i * 9e5, loggedAt: T - i * 9e5 - 78e4, pUp, upAsk, downAsk, upSize: 5000, downSize: 5000, pick, cost, edge: pick ? 3 : null, result,
  pnl: pick && result ? (pick === result ? 100 : 0) - cost : null, source: "cloud", ver: 2, spot: 90000, target: 90000, basis: 0, basisN: 0, move: 20, ...more });
async function open(rows, width = 390) {
  const p = await b.newPage({ viewport: { width, height: 900 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.addInitScript(PLAIN); await p.clock.install({ time: T + 6e4 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: T - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: T + 9e4, rows } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  return { p, errs, table: () => p.$$eval("#growRows tr", (x) => Object.fromEntries(x.map((y) => [y.children[0].firstChild.textContent, [plain(y.children[0].querySelector("small")), y.children[1].firstChild.textContent, y.children[2].textContent].join(" ")]))) };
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
// Down at 51 cents is the favorite in three windows, at 60 and 61 it costs too much. 189 contracts cost 9639 + ceil(330.62) = 9970: lost, won (+89.30), lost.
ok("the favorite at 55¢ or less matches a hand count", t["Favorite up to 55¢"] === "3 bets $890 −$110" && t["Always the favorite"].startsWith("5 bets "), JSON.stringify([t["Favorite up to 55¢"], t["Always the favorite"]]));
await x.p.selectOption("#sizePick", "p10"); t = await x.table(); // the second stake is 10% of 1093.12: 211 contracts cost 10550 + 370 = 10920
ok("a share of the balance follows the balance", t["Edge 3¢+ (now)"] === "2 bets $984 −$109", t["Edge 3¢+ (now)"]);
ok("other sizes and strategies are offered", (await x.p.$$eval("#sizePick option", (o) => o.map((y) => y.textContent).join())) === "$10 a bet,$20 a bet,$50 a bet,$75 a bet,$100 a bet,$250 a bet,1% of balance,2% of balance,5% of balance,10% of balance" && Object.keys(t).length === 12);
ok("the note counts settled windows", /^Replays the 5 settled windows/.test(await x.p.textContent("#growNote")));
// The line graph under the same menu. Oldest first, 10% of the balance: 1000, up to 1093, down to 984, then no more bets.
const legend = () => x.p.$$eval("#growLegend div", (d) => Object.fromEntries(d.map((y) => [plain(y.children[1]), y.children[2].textContent])));
const rates = () => x.p.$$eval("#growLegend div", (d) => d.map((y) => plain(y.children[1]) + " " + y.children[3].textContent + " " + y.children[3].className));
let g = await legend(); ok("the graph ends where the table does", Object.keys(g).length === 7 && Object.entries(g).every(([k, v]) => t[k].includes(" " + v + " ")) && (await x.p.textContent("#growWhen")) === "Balance now", JSON.stringify(g));
ok("one line per strategy, plus dots", (await x.p.$$("#growChart polyline")).length === 7 && (await x.p.$$("#growChart circle")).length === 7);
await x.p.focus("#growChart"); for (let i = 0; i < 4; i++) await x.p.keyboard.press("ArrowLeft"); g = await legend();
ok("stepping back shows the balance after the first window", g["Edge 3¢+ (now)"] === "$1,093" && /^Balance at /.test(await x.p.textContent("#growWhen")) && (await x.p.isVisible("#growNow")), JSON.stringify(g));
ok("the return follows the point being looked at", (await rates())[0] === "Edge 3¢+ (now) +9.3% win", (await rates()).join());
await x.p.keyboard.press("ArrowLeft"); await x.p.keyboard.press("ArrowLeft"); g = await legend(); ok("the graph starts at $1,000", Object.values(g).every((v) => v === "$1,000") && (await rates()).every((v) => / 0\.0% none$/.test(v)));
await x.p.click("#growNow"); ok("back to now", (await legend())["Edge 3¢+ (now)"] === "$984" && !(await x.p.isVisible("#growNow")));
// 1000 + 93.12 - 109.20 = 983.92, a return of -1.6%
ok("the return matches a hand count, in the graph and the table", (await rates())[0] === "Edge 3¢+ (now) −1.6% loss" && (await x.p.$$eval("#growRows tr", (e) => e.map((y) => y.children[1].textContent)))[3] === "$984−$16 (−1.6%)", (await rates()).join() + (await x.p.$$eval("#growRows tr", (e) => e.map((y) => y.children[1].textContent).join())));
const box = await (await x.p.$("#growChart")).boundingBox(); await x.p.mouse.move(box.x + 47, box.y + 60); ok("pointing at the left edge shows the start", (await legend())["Edge 3¢+ (now)"] === "$1,000"); await x.p.mouse.move(box.x + 47, box.y - 200); ok("moving away goes back to now", (await legend())["Edge 3¢+ (now)"] === "$984");
await x.p.selectOption("#sizePick", "f100"); ok("the menu redraws the graph", (await legend())["Edge 3¢+ (now)"] === "$993"); await x.p.selectOption("#sizePick", "p10"); t = await x.table();
await x.p.selectOption("#barPick", "0"); ok("the scorecard's menu does not change it", JSON.stringify(await x.table()) === JSON.stringify(t));
await x.p.evaluate(() => document.getElementById("simOff").click()); ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
// A missed window breaks a run of three.
x = await open([row(6, 0.5, 50, 51, null, null, "down"), row(4, 0.5, 50, 51, null, null, "down"), row(3, 0.5, 50, 51, null, null, "down"), row(2, 0.5, 50, 51, null, null, "up")], 320); t = await x.table();
ok("a gap breaks a run of three", t["Against 3 in a row"] === "0 bets $1,000 $0", t["Against 3 in a row"]);
ok("fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#growCard table").scrollWidth <= document.querySelector("#growCard").clientWidth - 31)); await x.p.close();
// The market menu. Jumpy is a move of 0.06% or more: $54 at $90,000. At $100 a bet a win is +93.12 and a loss -99.88, as above.
const down = (i) => row(i, 0.50, 50, 51, null, null, "down");
x = await open([down(9), down(8), down(7), row(6, 0.50, 50, 51, null, null, "up", { move: 54 }), row(4, 0.60, 50, 51, "up", 52, "up", { move: 60 }), row(3, 0.60, 50, 51, "up", 52, "down", { move: 53.9 }), row(2, 0.60, 50, 51, "up", 52, "up", { move: null })]);
await x.p.selectOption("#sizePick", "f100"); t = await x.table(); const every = JSON.stringify(t), real = await x.p.evaluate(() => JSON.stringify(fvb.S.rows)), note = () => x.p.textContent("#growNote");
ok("opens on every market", (await x.p.inputValue("#moodPick")) === "all" && t["Edge 3¢+ (now)"] === "3 bets $1,086 −$100" && !/only in the/.test(await note()), every);
await x.p.selectOption("#moodPick", "jumpy"); t = await x.table(); ok("jumpy only matches a hand count", t["Edge 3¢+ (now)"] === "1 bet $1,093 $0" && /bets only in the 2 jumpy ones/.test(await note()), JSON.stringify(t));
ok("a run of three still counts windows it sat out", t["Against 3 in a row"] === "1 bet $1,093 $0", t["Against 3 in a row"]);
ok("the graph follows the market menu", (await legend())["Edge 3¢+ (now)"] === "$1,093" && /only in jumpy markets/.test(await x.p.getAttribute("#growChart", "aria-label")));
await x.p.selectOption("#moodPick", "calm"); t = await x.table(); ok("calm only matches a hand count", t["Edge 3¢+ (now)"] === "1 bet $900 −$100" && t["Against 3 in a row"] === "0 bets $1,000 $0" && /bets only in the 4 calm ones/.test(await note()), JSON.stringify(t));
await x.p.selectOption("#moodPick", "all"); ok("going back restores every market, and saved rows are untouched", JSON.stringify(await x.table()) === every && (await x.p.evaluate(() => JSON.stringify(fvb.S.rows))) === real); ok("no page errors with the market menu", !x.errs.length, x.errs.join()); await x.p.close();
// Time frames, counted back from the newest settled window. 30 hours of windows, $100 a bet: a win is +93.12, a loss -99.88.
const bet = (i, result) => row(i, 0.60, 50, 51, "up", 52, result), quiet = (i, result) => row(i, 0.50, 50, 51, null, null, result), many = [];
for (let i = 0; i < 120; i++) many.push(i === 100 ? bet(i, "up") : i === 95 ? bet(i, "up") : i === 24 ? bet(i, "down") : i === 23 ? bet(i, "up") : i === 0 ? bet(i, "down") : quiet(i, i >= 24 && i <= 26 ? "down" : i % 2 ? "up" : "down"));
x = await open(many); await x.p.selectOption("#sizePick", "f100"); t = await x.table(); const whole = JSON.stringify(t), frames = () => x.p.$$eval("#framePick button", (b) => b.map((y) => y.textContent + (y.disabled ? " off" : "") + (y.getAttribute("aria-pressed") === "true" ? " on" : "")).join());
for (const [k, want] of [["f75", "5 bets $1,059 "], ["f250", "5 bets $1,199 "]]) { await x.p.selectOption("#sizePick", k); const got = (await x.table())["Edge 3¢+ (now)"]; ok("$" + k.slice(1) + " a bet matches a hand count", got.startsWith(want) && /When less than a full bet is left, it bets what’s left\./.test(await x.p.textContent("#growNote")), got); } // 144 contracts: +69.48 or -74.52. 483 contracts: +233.04 or -249.96. Three wins, two losses.
await x.p.selectOption("#sizePick", "p5"); ok("no such note for a share of the balance", !/what’s left/.test(await x.p.textContent("#growNote"))); await x.p.selectOption("#sizePick", "f100");
ok("opens on all, and longer frames wait for more history", (await frames()) === "6H,12H,1D,3D off,5D off,1W off,1M off,All on" && t["Edge 3¢+ (now)"].startsWith("5 bets") && /^3D, 5D, 1W, 1M turn on once/.test(await x.p.textContent("#frameNote")), await frames());
await x.p.click("#framePick button:nth-child(3)"); t = await x.table(); ok("one day matches a hand count", t["Edge 3¢+ (now)"].startsWith("4 bets $986 ") && /^Replays the 96 settled windows from the last day, since /.test(await note()) && (await frames()) === "6H,12H,1D on,3D off,5D off,1W off,1M off,All", JSON.stringify(t)); // 1000 + 93.12 - 99.88 + 93.12 - 99.88 = 986.48
await x.p.click("#framePick button:nth-child(2)"); t = await x.table(); ok("twelve hours matches a hand count", t["Edge 3¢+ (now)"].startsWith("3 bets $893 ") && /^Replays the 48 settled windows from the last 12 hours, since /.test(await note()) && (await frames()) === "6H,12H on,1D,3D off,5D off,1W off,1M off,All", JSON.stringify(t)); // 1000 - 99.88 + 93.12 - 99.88 = 893.36
await x.p.click("#framePick button:nth-child(1)"); t = await x.table(); ok("six hours starts over at $1,000", t["Edge 3¢+ (now)"].startsWith("2 bets $993 ") && /^Replays the 24 settled windows from the last 6 hours, since /.test(await note()) && (await rates())[0] === "Edge 3¢+ (now) −0.7% loss", JSON.stringify(t)); // 1000 + 93.12 - 99.88 = 993.24
ok("a run of three can begin before the time frame", t["Against 3 in a row"] === "1 bet $1,093 $0", t["Against 3 in a row"]); // windows 26 to 24 went down, and window 23 is the first of the last six hours
await x.p.focus("#growChart"); for (let i = 0; i < 40; i++) await x.p.keyboard.press("ArrowLeft"); ok("the graph covers only the time frame", Object.values(await legend()).every((v) => v === "$1,000") && (await x.p.isVisible("#growNow")));
await x.p.click("#framePick button:nth-child(8)"); ok("going back shows all of it, from now", JSON.stringify(await x.table()) === whole && !(await x.p.isVisible("#growNow"))); ok("no page errors with time frames", !x.errs.length, x.errs.join()); await x.p.close();
// Several days: 125 hours of windows. 3 days hold windows 0 to 287, 5 days 0 to 479.
{ const won = new Set([100, 290, 480]), lost = new Set([287, 479]), long = []; for (let i = 0; i < 500; i++) long.push(won.has(i) ? bet(i, "up") : lost.has(i) ? bet(i, "down") : quiet(i, i % 2 ? "up" : "down"));
  x = await open(long); await x.p.selectOption("#sizePick", "f100"); t = await x.table(); const all = JSON.stringify(t); ok("3 and 5 days open once there is more history than that", (await frames()) === "6H,12H,1D,3D,5D,1W off,1M off,All on" && t["Edge 3¢+ (now)"].startsWith("5 bets $1,080 "), await frames() + JSON.stringify(t)); // 1000 + 3 * 93.12 - 2 * 99.88 = 1079.60
  await x.p.click('#framePick button[aria-label="Last 3 days"]'); t = await x.table(); ok("three days matches a hand count", t["Edge 3¢+ (now)"].startsWith("2 bets $993 ") && /^Replays the 288 settled windows from the last 3 days, since /.test(await note()) && (await frames()) === "6H,12H,1D,3D on,5D,1W off,1M off,All", JSON.stringify(t)); // 1000 - 99.88 + 93.12 = 993.24
  await x.p.click('#framePick button[aria-label="Last 5 days"]'); t = await x.table(); ok("five days matches a hand count", t["Edge 3¢+ (now)"].startsWith("4 bets $986 ") && /^Replays the 480 settled windows from the last 5 days, since /.test(await note()) && (await frames()) === "6H,12H,1D,3D,5D on,1W off,1M off,All", JSON.stringify(t)); // 1000 - 2 * 99.88 + 2 * 93.12 = 986.48
  await x.p.click('#framePick button[aria-label="All"]'); ok("and back to all of it", JSON.stringify(await x.table()) === all && !x.errs.length, x.errs.join()); await x.p.close(); }
x = await open([bet(0, "up"), bet(1, "down")], 320); ok("too little history leaves only all, and it fits a small phone", (await frames()) === "6H off,12H off,1D off,3D off,5D off,1W off,1M off,All on" && /^6H, 12H, 1D, 3D, 5D, 1W, 1M turn on once/.test(await x.p.textContent("#frameNote")) && (await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))); await x.p.close();
x = await open([0, 1, 2, 3, 4, 5].map((i) => bet(i, "down"))); await x.p.selectOption("#sizePick", "f250"); t = await x.table(); ok("four straight losses at $250 end it", t["Edge 3¢+ (now)"].startsWith("4 bets $0 "), t["Edge 3¢+ (now)"]); await x.p.close(); // 1000 - 4 * 249.96 = 0.16
x = await open([]); ok("hidden until a window settles", !(await x.p.isVisible("#growCard"))); finish();
