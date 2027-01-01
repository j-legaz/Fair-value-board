// The "55¢ + against 3" line on the $1,000 card: two rules' bets side by side out of one $1,000, half the bet size on each. Checked against hand counts and a second replay written from the rule.
import { load, ok, finish, browser, PLAIN } from "./lib.mjs";
const W = await load("PAGE"), b = await browser(), T = 1815236100000, M = 9e5, NAME = "55¢ + against 3", FAV = "Favorite up to 55¢", RUN = "Against 3 in a row";
const row = (i, upAsk, downAsk, result, more = {}) => ({ id: "KXBTC15M-T" + i, ticker: "KXBTC15M-T" + i, close: T - i * M, loggedAt: T - i * M - 78e4, pUp: 0.5, upAsk, downAsk, upSize: 5000, downSize: 5000, pick: null, cost: null, edge: null, result, pnl: null, source: "cloud", ver: 2, spot: 90000, target: 90000, basis: 0, basisN: 0, move: 20, ...more });
async function open(rows, size = "f100", width = 390) {
  const p = await b.newPage({ viewport: { width, height: 900 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.addInitScript(PLAIN); await p.clock.install({ time: T + 6e4 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: T - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: T + 9e4, rows } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150); await p.selectOption("#sizePick", size);
  return { p, errs, table: () => p.$$eval("#growRows tr", (x) => Object.fromEntries(x.map((y) => [y.children[0].firstChild.textContent, [plain(y.children[0].querySelector("small")), y.children[1].firstChild.textContent, y.children[2].textContent].join(" ")]))) };
}
// Three downs at 70/31, where the favorite costs too much and there is no run yet. Then the window under test.
const lead = [row(3, 30, 71, "down"), row(2, 30, 71, "down"), row(1, 30, 71, "down")];
// Same side: Up is the favorite at 52 and the run says Up. $100 at 52 buys 186: 9672 + ceil(324.98) = 9997, a win pays 18600: +86.03. $50 buys 93: 4836 + ceil(162.49) = 4999, and 94 would cost 5053. Each win pays 9300: +43.01.
let x = await open([...lead, row(0, 52, 49, "up")]), t = await x.table();
ok("the same side: two half bets", t[FAV] === "1 bet $1,086 $0" && t[RUN] === "1 bet $1,086 $0" && t[NAME] === "2 bets $1,086 $0", JSON.stringify(t));
ok("one row and one line more than before, the last of each", Object.keys(t).length === 12 && Object.keys(t).at(-1) === NAME && (await x.p.$$("#growChart polyline")).length === 7 && (await x.p.$$eval("#growLegend div", (d) => d.map((y) => y.children[1].firstChild.textContent))).at(-1) === NAME);
ok("the card says what it is", /“55¢ \+ against 3” runs those last two side by side out of one \$1,000, with half the bet size on each/.test(await x.p.textContent("#growCard")) && new RegExp("55¢ \\+ against 3 \\$1,086").test(await x.p.getAttribute("#growChart", "aria-label")));
ok("it is only on this card", !(await x.p.$$eval("#barPick option, #barRows td, #raceRows td", (o) => o.map((y) => y.textContent))).some((y) => /55¢ \+ against 3/.test(y)));
await x.p.selectOption("#sizePick", "p10"); t = await x.table(); ok("a share of the balance: both stakes from the balance before the window", t[NAME] === "2 bets $1,086 $0", t[NAME]); await x.p.close();
// Opposite sides: Down is the favorite at 52, the run says Up at 49. 93 at 52 cost 4999; 98 at 49 cost 4802 + ceil(171.43) = 4974. Down wins: 9300 - 4999 - 4974 = -673.
x = await open([...lead, row(0, 49, 52, "down")]); t = await x.table(); ok("opposite sides: it pays for both", t[FAV] === "1 bet $1,086 $0" && t[RUN] === "1 bet $900 −$100" && t[NAME] === "2 bets $993 −$7", JSON.stringify(t)); await x.p.close();
// Only 110 contracts for sale: 93 for the first, 17 for the second (884 + ceil(29.70) = 914). Both win: 43.01 + 7.86.
// When only one of them bets, it is still half: Up at 60 costs too much for the favorite rule, and the run buys 81 of it (4860 + ceil(136.08) = 4997) for +31.03.
x = await open([...lead, row(0, 52, 49, "up", { upSize: 110 })]); t = await x.table(); ok("both bets share what was on offer", t[NAME] === "2 bets $1,051 $0", t[NAME]); await x.p.close();
x = await open([...lead, row(0, 60, 41, "up")]); t = await x.table(); ok("one bet alone is still half", t[FAV] === "0 bets $1,000 $0" && t[RUN].startsWith("1 bet $1,062 ") && t[NAME] === "1 bet $1,031 $0", JSON.stringify(t)); await x.p.close();
// $125 at 50 buys 241: 12050 + ceil(421.75) = 12472. Four windows of two losing bets leave $2.24, the next buys 4 for 207 and then nothing is left to bet.
x = await open([row(8, 30, 71, "down"), row(7, 30, 71, "down"), row(6, 30, 71, "down"), ...[5, 4, 3, 2, 1, 0].map((i) => row(i, 50, 49, "down"))], "f250"); t = await x.table(); ok("out of money it stops, never below zero", t[NAME] === "9 bets $0 −$1,000" && t[RUN].startsWith("4 bets $0 "), t[NAME] + " / " + t[RUN]); await x.p.close();
// 400 made-up windows against a second replay, in every size and both markets.
let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, many = [...Array(400)].map((_, k) => { const up = 40 + Math.floor(rnd() * 22); return row(399 - k, up, 101 - up, rnd() < 0.5 ? "up" : "down", { move: rnd() < 0.5 ? 90 : 20, upSize: 60 + Math.floor(rnd() * 400), downSize: 60 + Math.floor(rnd() * 400) }); });
const near = (r) => Math.max(r.upAsk, r.downAsk) > 55 ? null : r.upAsk > r.downAsk ? "up" : "down", run = (k) => k < 3 || many[k - 1].result !== many[k - 2].result || many[k - 2].result !== many[k - 3].result ? null : many[k - 1].result === "up" ? "down" : "up";
const cost = (n, a) => n * a + Math.ceil(7 * n * a * (100 - a) / 1e4 - 1e-9);
function second(kind, v, keep) {
  let bal = 1e5, high = 1e5, drop = 0, bets = 0;
  many.forEach((r, k) => { if (!keep(r)) return; const start = bal, free = { up: r.upSize, down: r.downSize }; let pay = 0;
    for (const s of [near(r), run(k)]) { if (!s) continue; const a = s === "up" ? r.upAsk : r.downAsk, stake = Math.min((kind === "f" ? v * 100 : start * v / 100) / 2, bal); let n = 0; while (n < free[s] && cost(n + 1, a) <= stake + 1e-9) n++; if (!n) continue; bets++; free[s] -= n; bal -= cost(n, a); if (s === r.result) pay += 100 * n; }
    bal += pay; high = Math.max(high, bal); drop = Math.max(drop, high - bal); });
  const $ = (c) => "$" + Math.round(c / 100).toLocaleString("en-US"); return bets + " bets " + $(bal) + " " + (Math.round(drop / 100) ? "−" + $(drop) : "$0");
}
x = await open([...many].reverse()); const bad = [];
for (const [mood, keep] of [["all", () => true], ["jumpy", (r) => r.move === 90], ["calm", (r) => r.move !== 90]]) { await x.p.selectOption("#moodPick", mood); for (const size of ["f10", "f20", "f50", "f75", "f100", "f250", "p1", "p2", "p5", "p10"]) { await x.p.selectOption("#sizePick", size); const got = (await x.table())[NAME], want = second(size[0], +size.slice(1), keep); if (got !== want) bad.push([mood, size, got, want].join(" ")); } }
ok("30 replays match a second count", !bad.length, bad.join("\n"));
await x.p.selectOption("#moodPick", "all"); const gain = (k) => +t[k].split(" ")[2].replace(/[$,]/g, "") - 1000; await x.p.selectOption("#sizePick", "f10"); t = await x.table(); const tens = gain(FAV) + gain(RUN); await x.p.selectOption("#sizePick", "f20"); t = await x.table(); ok("at $20 a bet it is the other two at $10 a bet, added up", Math.abs(gain(NAME) - tens) <= 2, [gain(NAME), tens].join()); ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
x = await open([...many].reverse(), "f20", 320); await x.p.evaluate(() => { document.querySelector("#growAll").open = true; }); ok("fits a small phone", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#growCard table").scrollWidth <= document.querySelector("#growCard").clientWidth - 31)); await x.p.close();
finish();
