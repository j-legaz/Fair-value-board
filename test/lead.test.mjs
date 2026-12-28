// Who moves first. Made-up trades with a known delay must come out at that delay, and the measuring must never touch the logger's own work.
import http from "http"; import { load, storage, ok, finish } from "./lib.mjs";
const NAMES = "leadOf, leadReport, movesOf, LEAD_GOAL, LEAD_SECS, LEAD_PAIRS", W = await load(NAMES), M15 = 9e5, START = Date.parse("2027-01-04T05:00:00Z");
// one path for the price; each feed shows it some seconds late
let seed = 9; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, path = new Map(), T0 = START / 1000 - 4000; { let x = 50000; for (let s = 0; s < 40000; s++) path.set(T0 + s, (x += (rnd() - 0.5) * 12)); }
const at = (sec, late) => path.get(Math.floor(sec) - late), tape = (from, n, late, scale = 1, off = 0) => Array.from({ length: n }, (_, i) => [(from + i) * 1000 + 400, off + scale * at(from + i, late)]);
const from = START / 1000, one = W.leadOf({ coinbase: tape(from - 60, 230, 0), binance: tape(from - 60, 230, 1), kraken: tape(from - 60, 230, 3), bitstamp: null, kalshi: tape(from - 60, 230, 4, 0.05, -2450) }, from * 1000), rep = W.leadReport([one, one, one]);
ok("finds each delay", rep["coinbase>binance"].best === 1 && rep["coinbase>kraken"].best === 3 && rep["binance>kraken"].best === 2 && rep["coinbase>kalshi"].best === 4 && rep["kraken>kalshi"].best === 1, JSON.stringify(Object.fromEntries(Object.entries(rep).map(([k, v]) => [k, v.best]))));
ok("a perfect copy matches fully, at its own delay only", rep["coinbase>kraken"].curve[13] > 0.95 && rep["coinbase>kraken"].same < 0.25, JSON.stringify(rep["coinbase>kraken"]));
ok("a missing feed is left out, not guessed", !("coinbase>bitstamp" in rep) && one.moved.bitstamp === null); ok("no trades, no answer", Object.keys(W.leadOf({ coinbase: [], binance: tape(from, 150, 0) }, from * 1000).c).length === 0);
const turned = W.leadOf({ coinbase: tape(from - 60, 230, 2), binance: tape(from - 60, 230, 0) }, from * 1000); ok("the other way round is below zero", W.leadReport([turned])["coinbase>binance"].best === -2);
ok("trades after the last second are not used", JSON.stringify(W.movesOf([...tape(from - 60, 210, 0), [(from + 150) * 1000, 9e9]], from * 1000)) === JSON.stringify(W.movesOf(tape(from - 60, 210, 0), from * 1000)));

// on the logger's own clock, against stand-in feeds in each source's own format
const J = (r, o, code = 200) => { r.statusCode = code; r.setHeader("content-type", "application/json"); r.end(JSON.stringify(o)); }, iso = (t) => new Date(t).toISOString(); let NOW = 0, down = false, asked = [];
const srv = http.createServer((q, r) => { const u = new URL(q.url, "http://x"), p = u.pathname, t = NOW, sec = Math.floor(t / 1000), cl = Math.floor(t / M15) * M15 + M15, x = at(sec, 0), list = (late, n = 230) => tape(sec - n, n, late).map(([a, b]) => [a, b.toFixed(2)]);
  if (/trades|Trades|transactions|klines/.test(p)) { asked.push([t, p]); if (down) return J(r, { error: 1 }, 500); }
  if (p.endsWith("/BTC-USD/trades")) return J(r, list(0).map(([a, b], i) => ({ trade_id: i, side: "buy", size: "0.1", price: b, time: iso(a) })).reverse());
  if (p.endsWith("/public/Trades")) return J(r, { error: [], result: { XXBTZUSD: list(2).filter(([a]) => a / 1000 >= +u.searchParams.get("since")).map(([a, b]) => [b, "0.1", a / 1000, "b", "m", "", 1]), last: "1" } });
  if (p.includes("/transactions/btcusd")) return J(r, list(3).map(([a, b]) => ({ date: String(Math.floor(a / 1000)), tid: "1", amount: "0.1", type: "0", price: b })).reverse());
  if (p.endsWith("/klines")) { const s = +u.searchParams.get("startTime") / 1000; return J(r, Array.from({ length: sec - s }, (_, i) => [(s + i) * 1000, "1", "1", "1", at(s + i, 1).toFixed(2), "1", (s + i) * 1000 + 999, "1", 1, "1", "1", "0"])); }
  if (p.endsWith("/markets/trades")) return J(r, { cursor: "", trades: list(4).map(([a, b]) => ({ created_time: iso(a), yes_price_dollars: ((+b - 49000) / 2500).toFixed(4), taker_outcome_side: "yes", count_fp: "5.00", is_block_trade: false })).reverse() });
  if (p.endsWith("/candles")) return J(r, Array.from({ length: 125 }, (_, i) => { const m = Math.floor(t / 6e4) - i - 4; return [m * 60, 0, 0, 0, at(m * 60 + 60, 0), 1]; }));
  if (p.endsWith("/ticker")) return J(r, { bid: x - 1, ask: x + 1, price: x }); if (p.endsWith("/Ticker")) return J(r, { result: { X: { b: [x - 1], a: [x + 1], c: [x] } } }); if (p.includes("/ticker/btcusd")) return J(r, { bid: x - 1, ask: x + 1, last: x });
  if (p.endsWith("/markets")) return J(r, { markets: [{ ticker: "KXBTC15M-T" + cl, floor_strike: at((cl - M15) / 1000, 0), close_time: iso(cl), open_time: iso(cl - M15), yes_ask_dollars: "0.55", no_ask_dollars: "0.47", status: "active" }] });
  if (p.endsWith("/orderbook")) return J(r, { orderbook_fp: { yes_dollars: [["0.53", "5"]], no_dollars: [["0.45", "5"]] } }); if (p.includes("/candlesticks")) return J(r, { candlesticks: [] });
  J(r, { market: { result: "yes", expiration_value: "50000" } }); }).listen(0); await new Promise((d) => srv.on("listening", d));
const B = "http://127.0.0.1:" + srv.address().port, env = { KALSHI_BASE: B + "/k", COINBASE_BASE: B + "/c", KRAKEN_BASE: B + "/kr", BITSTAMP_BASE: B + "/b", BINANCE_BASE: B + "/bn" };
async function run(hours, change) { const L = await load(NAMES, change), s = storage(), log = new L.BoardLog(s.ctx, env); NOW = START + 5e3; log.now = () => NOW; const real = Date.now; Date.now = () => NOW; asked = [];
  try { await log.wake(); const end = START + hours * 36e5; while (s.clock.alarm != null && s.clock.alarm < end) { NOW = Math.max(NOW + 1, s.clock.alarm); s.clock.alarm = null; await log.alarm(); } return { log, s, rows: (await log.read(-1)).rows, lead: await log.lead(), asked }; } finally { Date.now = real; } }
const off = await run(3, (x) => x.replace("async leadDue() {", "async leadDue() { return Infinity;")), on = await run(3), P = on.lead.pairs;
ok("the logger's rows are the same, to the last digit, with and without it", off.rows.length === 12 && JSON.stringify(off.rows) === JSON.stringify(on.rows), [off.rows.length, on.rows.length]);
ok("the tournament's picks are the same too", JSON.stringify(off.s.db.prepare("SELECT * FROM picks").all()) === JSON.stringify(on.s.db.prepare("SELECT * FROM picks").all()));
ok("two readings a window", on.lead.readings === 24, on.lead.readings); ok("reads every source's own format and finds its delay", P["coinbase>binance"].best === 1 && P["coinbase>kraken"].best === 2 && P["coinbase>bitstamp"].best === 3 && P["coinbase>kalshi"].best === 4 && P["binance>kalshi"].best === 3, JSON.stringify(Object.fromEntries(Object.entries(P).map(([k, v]) => [k, v.best]))));
ok("the answer is short", JSON.stringify(on.lead).length < 6000, JSON.stringify(on.lead).length);
{ const text = await on.log.csv(0), l = text.trim().split("\n"), h = l[0].split(","), r = on.rows.slice().sort((x, y) => x.close - y.close), one = Object.fromEntries(l[6].split(",").map((v, i) => [h[i], v])), k = r[5], five = k.looks.find((x) => x.s === 300);
  ok("the short list has every window, in order, with the saved numbers", l.length === 13 && l.every((x) => x.split(",").length === h.length) && +one.close === k.close && +one.pUp === k.pUp && one.result === (k.result ?? "") && +one.upAsk300 === five.upAsk && +one.spot300 === five.spot && +one.target === k.target, JSON.stringify([l.length, one]));
  ok("the short list can start later", (await on.log.csv(r[8].close)).trim().split("\n").length === 4); ok("the short list is short", text.length / 13 < 330, text.length / 13); }
down = true; const dark = await run(2); ok("if every trade list fails, the board still logs every window", dark.rows.length === 8 && Object.keys(dark.lead.pairs).length === 0); down = false;
const few = await run(3, (x) => x.replace("LEAD_GOAL = 1000", "LEAD_GOAL = 5")); ok("stops at its goal", few.lead.readings === 5, few.lead.readings);
const got = async (u) => (await W.default.fetch(new Request("http://b.test" + u), {})).status; ok("visitors get the result, never the trade lists", (await got("/lead")) === 503 && (await got("/feed/tape/coinbase")) === 404 && (await got("/feed/coinbase/trades")) === 404);
srv.close(); finish();
