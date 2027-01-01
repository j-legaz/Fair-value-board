// The "Profit at other thresholds" card, checked against sums done by hand.
import { load, ok, finish, browser, PLAIN } from "./lib.mjs";
const W = await load("PAGE"), b = await browser(), T = 1815236100000;
const row = (i, pUp, upAsk, downAsk, pick, cost, result, more = {}) => ({ id: "KXBTC15M-T" + i, ticker: "KXBTC15M-T" + i, close: T - i * 9e5, loggedAt: T - i * 9e5 - 78e4, pUp, upAsk, downAsk, pick, cost, edge: pick ? 3 : null, result,
  pnl: pick && result ? (pick === result ? 100 : 0) - cost : null, source: "cloud", ver: 2, spot: 90000, target: 90000, basis: 0, basisN: 0, move: 20, ...more });
async function open(rows, width = 390) {
  const p = await b.newPage({ viewport: { width, height: 900 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.addInitScript(PLAIN); await p.clock.install({ time: T + 6e4 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: T - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: T + 9e4, rows } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  return { p, errs, table: () => p.$$eval("#barRows tr", (x) => x.map((y) => [...y.children].map((z) => plain(z)))) };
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
ok("sums match a hand count", t.length === 12 && is(0, "Any edge", "2 of 4", "−26.0¢") && is(1, "1¢", "2 of 4", "−26.0¢") && is(2, "2¢", "2 of 3", "+28.0¢") && is(4, "4¢", "1 of 2", "−4.0¢") && is(5, "5¢", "1 of 1", "+48.0¢") && is(6, "7¢", "1 of 1", "+48.0¢") && is(7, "10¢", "no bets", "–"), JSON.stringify(t));
// The favorite costs 53, 54, 68, 53 and 53 with the fee: Down lost, Up lost, Down won, Down lost, Down won. -53 -54 +32 -53 +47 = -81.
ok("the favorite matches a hand count", is(8, "Always the favorite", "2 of 5", "−81.0¢") && /^−16\.2¢/.test(t[8][3]), JSON.stringify(t[8]));
ok("the threshold in use matches the scorecard", is(3, "3¢ (now)", "1 of 2", "−4.0¢") && (await x.p.textContent("#sTotal")) === "−4.0¢" && (await x.p.textContent("#sWin")) === "1 of 2", JSON.stringify(t[3]));
ok("only settled windows from this version count", /^From 5 settled windows\./.test(await x.p.textContent("#barNote")), await x.p.textContent("#barNote"));
ok("no range for a few bets", t[0][3] === "−6.5¢too few", t[0][3]);
// The menu on the scorecard: same sums, and the saved rows stay as they were.
const card = () => x.p.evaluate(() => [["sN", "sBets", "sWin", "sTotal", "sPnl", "sBrier"].map((i) => document.getElementById(i).textContent), [...document.querySelectorAll("#logRows tr")].map((y) => [2, 4].map((k) => y.children[k].textContent).join(" "))]);
const kept = await x.p.evaluate(() => JSON.stringify(fvb.S.rows)), first = await card();
ok("the menu starts at the threshold in use", (await x.p.inputValue("#barPick")) === "3" && !(await x.p.isVisible("#whatIf")) && first[0].join() === "6,2,1 of 2,−4.0¢,−2.0¢," + first[0][5]);
ok("the menu and the table offer the same choices", (await x.p.$$eval("#barPick option", (o) => o.map((y) => y.textContent).join())) === t.map((y) => y[0]).join() && t[9][0] === "Favorite up to 55¢" && t[10].join() === "Against 3 in a row,no bets,–,–" && t[11][0] === "55¢ + against 3");
ok("the favorite up to 55¢ in the table matches the same hand count", is(9, "Favorite up to 55¢", "1 of 4", "−113.0¢") && /^−28\.[23]¢/.test(t[9][3]), JSON.stringify(t[9]));
await x.p.selectOption("#barPick", "2"); let c = await card();
ok("2¢ matches a hand count", c[0].join() === "6,3,2 of 3,+28.0¢,+9.3¢," + first[0][5], c[0].join());
ok("each window shows that threshold's bet", c[1].join("|") === "Up 52¢ –|Up 52¢ +48¢|Pass no bet|Down 68¢ +32¢|Pass no bet|Up 52¢ −52¢", c[1].join("|"));
ok("a what-if is labeled", /really bets by the 3¢ rule.*at 2¢/.test(await x.p.textContent("#whatIf")) && (await x.p.isVisible("#whatIf")));
await x.p.selectOption("#barPick", "0"); c = await card(); ok("any edge matches a hand count", c[0].slice(1, 4).join() === "4,2 of 4,−26.0¢", c[0].join());
await x.p.selectOption("#barPick", "10"); c = await card(); ok("a threshold with no settled bets", c[0].slice(1, 5).join() === "0,–,–,–" && c[1][1] === "Pass no bet", c[0].join());
await x.p.selectOption("#barPick", "fav"); c = await card();
ok("the favorite on the scorecard matches a hand count", c[0].join() === "6,5,2 of 5,−81.0¢,−16.2¢," + first[0][5] && c[1].join("|") === "Down 53¢ –|Down 53¢ −53¢|Up 54¢ −54¢|Down 68¢ +32¢|Down 53¢ −53¢|Down 53¢ +47¢", JSON.stringify(c));
ok("the favorite is labeled as a what-if", /really bets by the 3¢ rule.*always buying the favorite/.test(await x.p.textContent("#whatIf")) && (await x.p.isVisible("#whatIf")));
// Up to 55¢ leaves out the window where the favorite asked 66: Down lost, Up lost, Down lost, Down won. -53 -54 -53 +47 = -113.
await x.p.selectOption("#barPick", "near"); c = await card();
ok("the favorite up to 55¢ matches a hand count", c[0].slice(0, 4).join() === "6,4,1 of 4,−113.0¢" && c[1].join("|") === "Down 53¢ –|Down 53¢ −53¢|Up 54¢ −54¢|Pass no bet|Down 53¢ −53¢|Down 53¢ +47¢", JSON.stringify(c));
ok("it is labeled as a what-if, and points to the fair test", /really bets by the 3¢ rule.*only when it costs 55¢ or less.*Near coin flips.*fair test/.test(await x.p.textContent("#whatIf")) && c[0][5] === first[0][5]);
await x.p.selectOption("#barPick", "fav");
ok("the favorite on both cards matches the $1,000 card's bets", (await x.p.$$eval("#growRows tr", (e) => e.map((y) => plain(y.children[0])).find((y) => /favorite/.test(y)))) === "Always the favorite5 bets");
await x.p.evaluate(() => document.getElementById("copyCsv").click()); await x.p.waitForTimeout(60); ok("the CSV keeps the real bets", (await x.p.inputValue("#csvOut")).split("\n").filter((l) => /,up,52,/.test(l)).length === 3);
ok("saved rows are untouched", (await x.p.evaluate(() => JSON.stringify(fvb.S.rows))) === kept);
await x.p.selectOption("#barPick", "3"); ok("going back restores the scorecard", JSON.stringify(await card()) === JSON.stringify(first)); await x.p.selectOption("#barPick", "2");
await x.p.click("#verBtn"); ok("no menu for the first version's rows", !(await x.p.isVisible("#barPick")) && !(await x.p.isVisible("#logMood")) && !(await x.p.isVisible("#whatIf"))); ok("hidden for the first version's rows", !(await x.p.isVisible("#barCard"))); ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
// 20 bets, half won: +48 and -52, average -2, spread 51.30, so the range is 1.96 x 51.30 / 4.472 = 22.5
x = await open([...Array(20)].map((_, i) => row(i + 1, 0.60, 50, 51, "up", 52, i % 2 ? "up" : "down")), 320); t = await x.table();
ok("range matches a hand count", t[3][3] === "−2.0¢± 22.5¢" && t[3][1] === "10 of 20", JSON.stringify(t[3]));
ok("fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#barCard table").scrollWidth <= document.querySelector("#barCard").clientWidth - 31));
await x.p.close();
x = await open([...Array(130)].map((_, i) => row(i + 1, 0.60, 50, 51, "up", 52, i % 3 ? "up" : "down")), 320);
ok("fits a small phone with over 100 bets", (await x.table())[8][1] === "44 of 130" && await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#barCard table").scrollWidth <= document.querySelector("#barCard").clientWidth - 31)); await x.p.close();
// Against 3 in a row, oldest first: four downs, then up, up, up, up, down. The bets, by hand: Up at 30 (32 with the fee) lost, Up at 50 (52) won,
// Down at 45 (47) lost, Down at 20 (22) won. -32 +48 -47 +78 = +47. Window 6 is the only jumpy one.
const streak = [9, 8, 7].map((i) => row(i, 0.5, 50, 51, null, null, "down")).concat([row(6, 0.5, 30, 71, null, null, "down", { move: 54 }), row(5, 0.5, 50, 51, null, null, "up"), row(4, 0.5, 50, 51, null, null, "up"), row(3, 0.5, 50, 51, null, null, "up"), row(2, 0.5, 56, 45, null, null, "up"), row(1, 0.5, 81, 20, null, null, "down"), row(0, 0.5, 50, 51, null, null, null)]).reverse();
x = await open(streak); t = await x.table(); await x.p.selectOption("#barPick", "run"); c = await card();
ok("against 3 in a row matches a hand count on both cards", is(10, "Against 3 in a row", "2 of 4", "+47.0¢") && c[0].slice(0, 4).join() === "10,4,2 of 4,+47.0¢" && c[1].join("|") === "Pass no bet|Down 22¢ +78¢|Down 47¢ −47¢|Pass no bet|Pass no bet|Up 52¢ +48¢|Up 32¢ −32¢|Pass no bet|Pass no bet|Pass no bet", JSON.stringify([t[10], c]));
ok("it is labeled as a what-if, and points to its fair test", /really bets by the 3¢ rule.*betting the other way after three windows in a row settle the same.*Strategy tournament.*fair test, on windows since Dec 28/.test(await x.p.textContent("#whatIf")) && !/Near coin flips/.test(await x.p.textContent("#whatIf")));
ok("it makes the same bets on the $1,000 card", (await x.p.$$eval("#growRows tr", (e) => e.map((y) => plain(y.children[0])).find((y) => /3 in a row/.test(y)))) === "Against 3 in a row4 bets");
await x.p.selectOption("#logMood", "jumpy"); c = await card(); ok("the three before count even when they were calm", c[0].slice(0, 4).join() === "1,1,0 of 1,−32.0¢", c[0].join()); ok("no page errors with it", !x.errs.length, x.errs.join()); await x.p.close();
x = await open(streak.map((r) => r.id === "KXBTC15M-T8" ? { ...r, ver: 1 } : r)); await x.p.selectOption("#barPick", "run"); c = await card(); ok("a missing window breaks the run, and the first version's rows don't fill it", c[0].slice(0, 4).join() === "9,2,1 of 2,+31.0¢", c[0].join()); await x.p.close();
x = await open([row(3, 0.5, 50, 51, null, null, "up"), row(2, 0.5, 50, 51, null, null, "up"), row(1, 0.5, 50, 51, null, null, "up"), row(0, 0.5, 50, 51, null, null, null)].reverse(), 320); await x.p.selectOption("#barPick", "run"); c = await card();
ok("the open window shows its bet, and nothing is settled yet", c[0].slice(1, 3).join() === "0,–" && c[1][0] === "Down 53¢ –" && await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify(c)); await x.p.close();
// The market menu. Jumpy is a move of 0.06% or more: $54 at $90,000.
x = await open([row(1, 0.60, 50, 51, "up", 52, "up", { move: 54 }), row(2, 0.55, 52, 49, null, null, "down", { move: 80 }), row(3, 0.30, 35, 66, null, null, "down", { move: 53.9 }), row(5, 0.56, 50, 51, "up", 52, "down"), row(6, 0.60, 50, 51, "up", 52, "up", { move: null })]);
t = await x.table(); const every = JSON.stringify(t), score = () => x.p.$$eval("#sBets, #sWin, #sTotal", (e) => e.map((y) => y.textContent).join()), was = await score(), saved = await x.p.evaluate(() => JSON.stringify(fvb.S.rows)), note = () => x.p.textContent("#barNote");
ok("the market menu opens on both markets", (await x.p.inputValue("#barMood")) === "all" && is(0, "Any edge", "3 of 5", "+22.0¢") && /^From 5 settled windows\. .*fee\.$/.test(await note()), every);
await x.p.selectOption("#barMood", "jumpy"); t = await x.table(); ok("jumpy only matches a hand count", is(0, "Any edge", "1 of 2", "−6.0¢") && is(2, "2¢", "1 of 1", "+48.0¢") && is(3, "3¢ (now)", "1 of 1", "+48.0¢") && /^From 2 settled jumpy windows\./.test(await note()), JSON.stringify(t));
await x.p.selectOption("#barMood", "calm"); t = await x.table(); ok("calm only matches a hand count", is(0, "Any edge", "1 of 2", "−20.0¢") && is(2, "2¢", "1 of 2", "−20.0¢") && is(3, "3¢ (now)", "0 of 1", "−52.0¢") && is(5, "5¢", "no bets", "–") && is(8, "Always the favorite", "2 of 2", "+79.0¢") && /^From 2 settled calm windows\./.test(await note()), JSON.stringify(t));
ok("the scorecard, the $1,000 card and saved rows don't change with it", (await score()) === was && (await x.p.inputValue("#moodPick")) === "all" && (await x.p.evaluate(() => JSON.stringify(fvb.S.rows))) === saved);
await x.p.selectOption("#barMood", "all"); ok("going back restores both markets", JSON.stringify(await x.table()) === every); 
// The same menu on the scorecard. The real bets: row 1 jumpy, +48; row 5 calm, -52; row 6 has no saved move, +48. Error, jumpy only: (0.4 x 0.4 + 0.55 x 0.55) / 2 = 0.231.
const sc = () => x.p.evaluate(() => ["sN", "sBets", "sWin", "sTotal", "sPnl", "sBrier"].map((i) => document.getElementById(i).textContent).join() + "|" + [...document.querySelectorAll("#logRows tr")].map((y) => y.children[2].textContent + " " + y.children[4].textContent).join(";")), about = () => x.p.textContent("#whatIf"), whole = await sc();
ok("the scorecard's market menu opens on both markets", (await x.p.inputValue("#logMood")) === "all" && (await x.p.$$eval("#logMood option", (o) => o.map((y) => y.textContent).join())) === "Both markets,Jumpy only,Calm only" && whole.startsWith("5,3,2 of 3,+44.0¢") && !(await x.p.isVisible("#whatIf")), whole);
await x.p.selectOption("#logMood", "jumpy"); ok("scorecard, jumpy only: the real bets, by hand", (await sc()) === "2,1,1 of 1,+48.0¢,+48.0¢,0.231|Up 52¢ +48¢;Pass no bet" && /^Only jumpy windows are counted, forecast error included: .*at least 0\.06%.*CSV keeps every window\.$/.test(await about()) && !/What if/.test(await about()), (await sc()) + (await about()));
await x.p.selectOption("#barPick", "fav"); ok("scorecard, jumpy only, with the favorite", (await sc()).startsWith("2,2,0 of 2,−107.0¢,−53.5¢,0.231|Down 53¢ −53¢;Up 54¢ −54¢") && /^What if: .*always buying the favorite.* Only jumpy windows/.test(await about()) && !/stay the same/.test(await about()) && !/  /.test(await about()), await about());
await x.p.selectOption("#logMood", "calm"); ok("scorecard, calm only, with the favorite, matches the thresholds card", (await sc()).startsWith("2,2,2 of 2,+79.0¢"), await sc()); await x.p.selectOption("#barPick", "3"); ok("scorecard, calm only: the real bets", (await sc()).startsWith("2,1,0 of 1,−52.0¢"), await sc());
ok("the other two market menus and the saved rows don't move with it", (await x.p.inputValue("#barMood")) === "all" && (await x.p.inputValue("#moodPick")) === "all" && JSON.stringify(await x.table()) === every && (await x.p.evaluate(() => JSON.stringify(fvb.S.rows))) === saved);
await x.p.evaluate(() => document.getElementById("copyCsv").click()); await x.p.waitForTimeout(60); ok("the CSV still has every window", (await x.p.inputValue("#csvOut")).trim().split("\n").length === 6, await x.p.inputValue("#csvOut"));
await x.p.selectOption("#logMood", "all"); ok("going back restores the whole scorecard", (await sc()) === whole && !(await x.p.isVisible("#whatIf")));
ok("no page errors with the market menu", !x.errs.length, x.errs.join()); await x.p.close();
x = await open([row(1, 0.60, 50, 51, "up", 52, "up")], 320); await x.p.selectOption("#barMood", "jumpy"); t = await x.table(); ok("the menu stays when a market has no windows yet", (await x.p.isVisible("#barMood")) && t.length === 12 && t.every((r) => r[1] === "no bets") && /^From 0 settled jumpy windows\./.test(await note()));
await x.p.selectOption("#logMood", "jumpy"); ok("a market with no windows yet says so", (await x.p.isVisible("#logEmpty")) && (await x.p.textContent("#logEmpty")) === "No jumpy windows yet." && (await x.p.textContent("#sN")) === "0" && await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await x.p.close();
// Two sides at the same price: there is no favorite, so no bet. A price that can't be bought is no bet either.
x = await open([row(1, 0.5, 50.5, 50.5, null, null, "up"), row(2, 0.99, 100, 1, null, null, "up"), row(3, 0.9, 93.6, 6.5, null, null, "up")]); t = await x.table();
ok("no favorite, no bet", is(8, "Always the favorite", "1 of 1", "+5.4¢") && !x.errs.length, JSON.stringify([t[8], x.errs])); await x.p.close();
x = await open([]); ok("hidden until a window settles", !(await x.p.isVisible("#barCard"))); finish();
