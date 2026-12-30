// The favorite by price limit and minute, checked cell by cell against a second count written from the rules.
import { load, ok, finish, browser } from "./lib.mjs";
const J = JSON.stringify, W = await load("PAGE"), b = await browser(), M = 9e5, N = 360, FROM = Date.UTC(2026, 11, 26, 5), T = FROM + N * M;
const fee = (p) => Math.ceil(7 * p / 100 * (1 - p / 100) - 1e-9); let seed = 23; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, two = (spread) => { const up = Math.max(2, Math.min(98, Math.round(50.5 + (rnd() - 0.5) * spread))); return { upAsk: up, downAsk: 101 - up }; };
const rows = [...Array(N + 1)].map((_, i) => {
  const at = two(50), looks = i < 90 ? [] : [[300, 90], [420, 110], [600, 150]].filter(([s]) => s !== 420 || i >= 200).map(([s, spread]) => ({ s, pUp: 0.5, spot: 90000, ...two(spread) }));
  if (i === 100) Object.assign(at, { upAsk: 51, downAsk: 51 }); if (i === 101) Object.assign(looks[0], { upAsk: 99, downAsk: 2 }); if (i === 102) Object.assign(at, { upAsk: 55, downAsk: 46 }); if (i === 103) Object.assign(at, { upAsk: 46, downAsk: 55 }); // a tie, one with nothing left to win, and two right at a limit
  return { id: "KXBTC15M-G" + i, ticker: "KXBTC15M-G" + i, close: FROM + (i + 1) * M, loggedAt: FROM + i * M + 12e4, pUp: 0.5, ...at, upSize: 1e6, downSize: 1e6, pick: null, cost: null, edge: null, result: i === N ? null : rnd() < 0.5 ? "up" : "down", pnl: null, source: "cloud", ver: 2, spot: 90000, target: 90000, basis: 0, basisN: 0, move: 20, looks };
});
async function open(list, width = 390) {
  const p = await b.newPage({ viewport: { width, height: 900 }, timezoneId: "America/New_York", locale: "en-US" }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.clock.install({ time: T + 3e5 });
  await p.route("**/*", (r) => { const u = new URL(r.request().url()); if (u.pathname === "/") return r.fulfill({ contentType: "text/html", body: W.PAGE }); if (u.pathname === "/feed/ping") return r.fulfill({ json: { ok: true, bundle: true, log: true } });
    if (u.pathname === "/log") return r.fulfill({ json: { v: 5, since: FROM - 9e7, missed: 0, basis: { v: 0, n: 0 }, next: T + 9e5, rows: list } }); return r.fulfill({ json: { t: 0, feeds: {} } }); });
  await p.goto("http://b.test/"); await p.clock.runFor(4000); await p.waitForTimeout(150);
  return { p, errs, cells: () => p.$$eval("#gridRows tr", (e) => e.map((r) => [...r.children].map((c) => [[...c.childNodes].map((n) => n.textContent.replace(/\u00a0/g, " ").trim()).join("|"), c.className].join("~")))),
    fits: () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("#gridCard td,#gridCard th")].every((e) => e.scrollWidth <= e.clientWidth + 1)) };
}
// ---- the second count
const LIMITS = [["52¢", 52], ["53¢", 53], ["54¢", 54], ["55¢", 55], ["56¢", 56], ["58¢", 58], ["60¢", 60], ["65¢", 65], ["70¢", 70], ["No limit", 100]], pct = (a) => Math.round(100 * a.filter((x) => x).length / a.length);
function bets(limit, sec) {
  const out = []; for (const r of rows) { const q = sec === 120 ? r : r.looks.find((l) => l.s === sec); if (!r.result || !q || q.upAsk === q.downAsk) continue; const side = q.upAsk > q.downAsk ? "up" : "down", ask = side === "up" ? q.upAsk : q.downAsk, cost = ask + fee(ask); if (ask <= limit && cost < 100) out.push((side === r.result ? 100 : 0) - cost); } return out;
}
const want = (share) => LIMITS.map(([name, limit]) => [name + "~", ...[120, 300, 420, 600].map((sec) => {
  const x = bets(limit, sec), n = x.length, avg = x.reduce((a, v) => a + v, 0) / n, wide = 1.96 * Math.sqrt(x.reduce((a, v) => a + (v - avg) ** 2, 0) / (n - 1) / n), hit = x.map((v) => v > 0), now = n && pct(hit), last = n && pct(hit.slice(-20));
  if (!n) return "–~few"; if (share) return [now + "%", hit.filter((v) => v).length + "/" + n, n > 20 ? last + "% " + (last > now ? "▲" : last < now ? "▼" : "=") : "–"].join("|") + "~" + (n < 20 ? "few" : "");
  const late = x.slice(-20).reduce((a, v) => a + v, 0) / 20, tenth = (v) => Number(v.toFixed(1)), arrow = n > 20 ? [tenth(late) > tenth(avg) ? "▲" : tenth(late) < tenth(avg) ? "▼" : "="] : []; // the last 20 bets' profit against all of them, from the 21st bet
  return [(avg > 0 ? "+" : "−") + Math.abs(avg).toFixed(1) + "¢", ...arrow, n < 20 ? "too few" : "± " + wide.toFixed(1), n + (n === 1 ? " bet" : " bets")].join("|") + "~" + (n < 20 ? "few" : (avg > 0 ? "up" : "down") + (Math.abs(avg) > wide ? " far" : ""));
})]);
const diff = (a, c) => a.flatMap((r, i) => r.map((v, k) => v === c[i]?.[k] ? "" : "\n  " + v + "  want  " + c[i]?.[k])).join("");
const x = await open([...rows].reverse()), pay = await x.cells();
ok("every cell matches the second count: profit per bet", J(pay) === J(want(false)), diff(pay, want(false))); ok("the sample has small, plain and dark cells", ["few", "up", "down"].every((k) => J(pay).includes("~" + k + '"')), J(pay));
ok("the sample has arrows both ways, and none on 20 bets or fewer", pay.flat().some((v) => v.includes("▲")) && pay.flat().some((v) => v.includes("▼")) && pay.flat().every((v) => /[▲▼=]/.test(v) === (Number((v.match(/(\d+) bets?~/) || [])[1]) > 20)), J(pay));
ok("each arrow is read out as up, down or level", await x.p.$$eval("#gridRows .arrow", (e) => e.length > 20 && e.every((a) => a.getAttribute("role") === "img" && a.getAttribute("aria-label") === { "▲": "up", "▼": "down", "=": "level" }[a.textContent]))); ok("the key explains the arrow", (await x.p.textContent("#gridKey")).includes("last 20 bets made more"));
const near = await x.p.evaluate(() => [...document.querySelectorAll("#barRows tr")].find((r) => /^Favorite up to 55¢/.test(r.textContent))?.lastElementChild.textContent || ""), mine = pay[3][1].split("|").filter((v) => !/[▲▼=]/.test(v));
ok("55¢ at 2 minutes agrees with the thresholds card", near.startsWith(mine[0]) && near.includes(mine[1]), near + " / " + mine.join());
ok("the windows are counted", (await x.p.textContent("#gridNote")) === "Settled windows so far: 360 at 2, 270 at 5, 160 at 7 and 270 at 10 minutes.", await x.p.textContent("#gridNote")); ok("nothing is cut off at 390 px", await x.fits());
const others = () => x.p.evaluate(() => ["barCard", "nearCard", "growCard", "logCard"].map((i) => document.getElementById(i)?.textContent).join("|")), before = await others();
await x.p.selectOption("#gridPick", "won"); const won = await x.cells(); ok("every cell matches the second count: share won and trend", J(won) === J(want(true)), diff(won, want(true))); ok("and still fits", await x.fits()); ok("the menu moves nothing else", (await others()) === before);
await x.p.selectOption("#gridPick", "pay"); ok("and goes back", J(await x.cells()) === J(pay)); ok("no page errors", !x.errs.length, x.errs.join()); await x.p.close();
const y = await open([...rows].reverse(), 320); ok("fits at 320 px", await y.fits()); await y.p.selectOption("#gridPick", "won"); ok("fits at 320 px, share won", await y.fits()); await y.p.close();
const z = await open(rows.map((r) => ({ ...r, looks: [] })).reverse()); ok("waits for the later looks", !(await z.p.isVisible("#gridCard")) && !z.errs.length, z.errs.join()); await z.p.close();
await b.close(); finish();
