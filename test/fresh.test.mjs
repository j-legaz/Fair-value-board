// Our own minute-by-minute prices, and the second forecast made from them. It must never change what the logger already saves.
import { load, ok, finish, storage } from "./lib.mjs";
const M = 6e4, W9 = 9e5, RD = Date, START = RD.parse("2027-07-10T15:58:30Z"); let T = START, down = () => false, log = [];
globalThis.Date = class extends RD { constructor(...a) { a.length ? super(...a) : super(T); } static now() { return T; } };
const iso = (t) => new RD(t).toISOString(), priceAt = (t) => { const m = Math.floor(t / M); return 90000 + ((m * 7919) % 101) - 50 + 0.5; };      // a made-up price that jumps about once a minute
globalThis.fetch = async (u) => {
  u = new URL(u); const J = (o) => new Response(JSON.stringify(o)), close = Math.floor(T / W9) * W9 + W9, p = u.pathname, x = priceAt(T); log.push([T, p]);
  const quote = /\/ticker|\/Ticker/.test(p); if (quote && down()) throw new Error("down");
  if (p.endsWith("/candles")) return J([...Array(125)].map((_, i) => { const s = Math.floor(T / M) * 60 - 60 * (i + 4); return [s, 0, 0, 0, 90000 + ((s / 60) % 9) * 5, 1]; }));      // 3 minutes behind
  if (p.endsWith("/ticker")) return J({ bid: x - 1, ask: x + 1, price: x }); if (p.endsWith("/Ticker")) return J({ result: { X: { b: [x - 1], a: [x + 1], c: [x] } } }); if (p.includes("/ticker/btcusd")) return J({ bid: x - 1, ask: x + 1, last: x });
  if (p.endsWith("/markets")) return J({ markets: [{ ticker: "KXBTC15M-" + close, floor_strike: 90000, close_time: iso(close), open_time: iso(close - W9), yes_ask_dollars: "0.55", no_ask_dollars: "0.47", status: "active" }] });
  if (p.endsWith("/orderbook")) return J({ orderbook_fp: { yes_dollars: [["0.53", "5"]], no_dollars: [["0.45", "5"]] } });
  if (p.endsWith("/candlesticks")) return J({ candlesticks: [] });
  return J({ market: { ticker: "x", result: "yes", expiration_value: "90020" } });
};
// Runs a logger's own alarm clock for a while, exactly as Cloudflare would.
async function run(W, hours) {
  T = START; log = []; const s = storage(), L = new W.BoardLog(s.ctx, {}); await L.wake(); const end = START + hours * 36e5;
  for (let i = 0; i < 20000 && s.clock.alarm <= end; i++) { T = Math.max(T, s.clock.alarm); const before = T; await L.alarm(); if (s.clock.alarm <= before) throw new Error("the alarm did not move on"); }
  return { L, rows: (await L.read(-1)).rows.sort((a, b) => a.close - b.close), calls: log };
}
const strip = (rows) => JSON.stringify(rows.map(({ pNew, moveNew, looks, ...r }) => ({ ...r, looks: (looks || []).map(({ pNew: _, ...l }) => l) })));
const W = await load("sigmaRecent, chanceUp, OWN_NEED"), OLD = await load("", (s) => { const x = s.replace("next = Math.min(next, await this.ownDue());", ""); if (x === s) throw new Error("ownDue moved"); return x; });
const a = await run(W, 3), b = await run(OLD, 3);
ok("windows, bets and looks are the same with and without it", a.rows.length === 12 && strip(a.rows) === strip(b.rows), a.rows.length + " rows");
ok("without it there is no second forecast", b.rows.every((r) => r.pNew === null));
const own = a.L.meta("own"); ok("one price a minute, none missing", own.length === 130 && own.every((x, i) => !i || x[0] - own[i - 1][0] === M) && own.every((x) => x[1] === priceAt(x[0])), JSON.stringify(own.slice(-3)));
const early = a.rows.filter((r) => r.loggedAt < START + 59 * M), later = a.rows.filter((r) => r.loggedAt > START + 62 * M);
ok("waits for a full hour first", early.length > 2 && early.every((r) => r.pNew === null && r.moveNew === null) && later.length > 5 && later.every((r) => r.pNew != null));
const r = later[later.length - 1], end = Math.floor(r.loggedAt / M), sig = W.sigmaRecent([...Array(130)].map((_, i) => priceAt((end - 129 + i) * M)).slice(-121), 60);
const hand = W.chanceUp({ spot: r.spot + r.basis, target: r.target, secsLeft: (r.close - r.loggedAt) / 1000, sigma: sig }); ok("matches the forecast worked out by hand, up to the minute it was made", Math.abs(hand - r.pNew) < 2e-4 && Math.abs(sig * Math.sqrt(60) - r.moveNew) < 0.02, hand + " " + r.pNew);
ok("saved with the later looks too", later.slice(0, -1).every((x) => x.looks.length === 3 && x.looks.every((l) => l.pNew != null)));
// The exchanges go quiet for 2 minutes, then for 10. Then every call to them fails.
down = () => T > START + 100 * M && T < START + 102.5 * M; let c = await run(await load(), 2.6), after = c.rows.filter((x) => x.loggedAt > START + 104 * M); ok("a hole of 2 minutes is bridged", c.rows.length === 11 && after.length >= 3 && after.every((x) => x.pNew != null), c.rows.length + " " + after.length);
down = () => T > START + 100 * M && T < START + 110.5 * M; c = await run(await load(), 3.5); const gap = c.rows.filter((x) => x.loggedAt > START + 111 * M); ok("a long hole starts the hour again", gap.length >= 6 && gap.some((x) => x.pNew === null) && gap[gap.length - 1].pNew != null && gap.filter((x) => x.loggedAt < START + 169 * M).every((x) => x.pNew === null), JSON.stringify(gap.map((x) => x.pNew)));
down = () => false; const L2 = await load("", (s) => s.replace("async ownDue() {", 'async ownDue() { throw new Error("broken");')), d = await run(L2, 1.6); ok("if the recorder breaks, logging carries on", strip(d.rows) === strip(a.rows.filter((x) => x.close <= d.rows[d.rows.length - 1].close).map((x) => d.rows.find((y) => y.id === x.id && y.result) ? x : { ...d.rows.find((y) => y.id === x.id) })) && d.rows.length >= 6, d.rows.length + "");
const perHour = (x) => x.calls.length / 3; ok("a small number of extra requests", perHour(a) - perHour(b) <= 180, perHour(a) + " against " + perHour(b)); console.log("     requests an hour:", Math.round(perHour(b)), "before,", Math.round(perHour(a)), "after");
finish();
