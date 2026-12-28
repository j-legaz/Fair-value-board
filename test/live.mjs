// Checks the real sources: Coinbase's price history is up to date, and a finished Kalshi window can be scored. Run: node test/run.mjs --live
// Needs api.exchange.coinbase.com and external-api-read.kalshi.com. Kalshi often answers "429" in a cloud session; this waits and asks again.
import { load, ok, finish } from "./lib.mjs";
const W = await load("scoreOffers, get, minutesOf"), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const patient = async (ask) => { let r; for (let i = 0; i < 50; i++) { if (i) await wait(1000 + Math.random() * 3000); r = await ask().catch(() => null); if (r) return r; } return null; };
const a = await W.get("candles", {}), m = a.ok ? W.minutesOf(JSON.parse(a.body), Date.now()) : [], behind = m.length ? Math.floor(Date.now() / 6e4) - 1 - m.at(-1)[0] / 60 : null;
ok("Coinbase history is at most 1 minute behind", behind != null && behind <= 1, behind + " " + (a.err || ""));
const j = await patient(async () => { const x = await (await fetch("https://external-api-read.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&status=settled&limit=1")).json(); return x.markets?.length ? x : null; });
if (!j) console.log("COULD NOT CHECK Kalshi: it kept refusing. Try again later."); else { const x = j.markets[0], close = Date.parse(x.close_time), p = await patient(async () => { const r = await W.get("path/" + x.ticker + "/" + close / 1000, {}); return r.ok ? r : null; });
  if (!p) console.log("COULD NOT CHECK a finished window: Kalshi kept refusing. Try again later.");
  const o = { side: "up", t: close - 9e5 + 120400, at: [45, 20] }; if (p) ok("a finished Kalshi window can be scored", W.scoreOffers(o, JSON.parse(p.body).candlesticks, close) === true && o.touched?.length === 2); }
finish();
