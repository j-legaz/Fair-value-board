// 15-minute fair-value board, as one file for Cloudflare Workers.
// It serves the board page, fetches public Bitcoin prices and Kalshi's public market data for it,
// and logs every 15-minute window by itself on a timer, whether or not anyone has the page open.
// It only reads public data. It holds no keys, cannot log in anywhere and cannot place orders.
import { DurableObject } from "cloudflare:workers";

const BASES = {
  KALSHI_BASE: "https://external-api-read.kalshi.com/trade-api/v2", // Kalshi's address for questions, since Dec 24, 2026
  KALSHI_OLD: "https://external-api.kalshi.com/trade-api/v2", // its older one, asked only if the first fails. It stops answering on Jan 14, 2027, 3:00 AM ET
  COINBASE_BASE: "https://api.exchange.coinbase.com",
  KRAKEN_BASE: "https://api.kraken.com",
  BITSTAMP_BASE: "https://www.bitstamp.net",
  BINANCE_BASE: "https://data-api.binance.vision", // Binance's address for public prices only
};
const TICKER = /^KXBTC15M-[A-Z0-9-]{4,40}$/; // only this one Kalshi series can be asked for
const TRADES = /^trades\/(KXBTC15M-[A-Z0-9-]{4,40})\/(\d{10})$/; // a window's public trades since a time
const METAL = /^(deep|ended)\/(KX(?:WTI|BRENT|NATGAS|GOLD|SILVER|COPPER|PLATINUM|PALLADIUM)15M-[A-Z0-9-]{4,40})$/; // the oil, gas and metals test: a window's order book, and its result
const PAST = /^path\/(KXBTC15M-[A-Z0-9-]{4,40})\/(\d{10})$/; // a finished window's minute-by-minute prices, with the time it closed
const OLD_ENDS = Date.UTC(2027, 0, 14, 8);
const oldUsed = { times: 0, last: null, why: null }; // how often the older address had to be asked since the last restart. It should stay 0
const cache = new Map(); // url -> [time, answer]; keeps the board gentle with the sources

// Coinbase's 1-minute prices for the last two hours. Asked for without times, its answer can be several minutes old.
function candlesQuery() {
  const end = Math.floor(Date.now() / 60e3) * 60e3, iso = (t) => encodeURIComponent(new Date(t).toISOString());
  return "/products/BTC-USD/candles?granularity=60&start=" + iso(end - 130 * 60e3) + "&end=" + iso(end);
}

// The only addresses this Worker will ever fetch. Each entry is [url, how long an answer is reused, in ms].
function upstream(route, env) {
  const base = (k) => String((env && env[k]) || BASES[k]).replace(/\/+$/, "");
  const fixed = {
    coinbase: [base("COINBASE_BASE") + "/products/BTC-USD/ticker", 2000],
    candles: [base("COINBASE_BASE") + candlesQuery(), 30000],
    candlesPlain: [base("COINBASE_BASE") + "/products/BTC-USD/candles?granularity=60", 30000], // no times: rarely refused, but can be several minutes old
    kraken: [base("KRAKEN_BASE") + "/0/public/Ticker?pair=XBTUSD", 2000],
    bitstamp: [base("BITSTAMP_BASE") + "/api/v2/ticker/btcusd/", 2000],
    markets: [base("KALSHI_BASE") + "/markets?series_ticker=KXBTC15M&status=open&limit=20", 2000],
  };
  if (Object.hasOwn(fixed, route)) return fixed[route];
  const cut = route.indexOf("/"), kind = route.slice(0, cut), ticker = route.slice(cut + 1);
  if (cut > 0 && (kind === "market" || kind === "book") && TICKER.test(ticker))
    return [base("KALSHI_BASE") + "/markets/" + ticker + (kind === "book" ? "/orderbook" : ""), 2000];
  const trades = TRADES.exec(route);
  if (trades) return [base("KALSHI_BASE") + "/markets/trades?ticker=" + trades[1] + "&min_ts=" + trades[2] + "&limit=1000", 2000];
  const metal = METAL.exec(route);
  if (metal) return [base("KALSHI_BASE") + "/markets/" + metal[2] + (metal[1] === "deep" ? "/orderbook?depth=" + DEEP_LEVELS : ""), 2000];
  const past = PAST.exec(route);
  if (past) return [base("KALSHI_BASE") + "/series/KXBTC15M/markets/" + past[1] + "/candlesticks?start_ts=" + (past[2] - 840) + "&end_ts=" + past[2] + "&period_interval=1", 2000];
  return null;
}

async function ask(url) {
  try {
    const r = await fetch(url, {
      headers: { "user-agent": "fair-value-board/1.0", accept: "application/json" },
      signal: AbortSignal.timeout(7000),
    });
    const body = await r.text();
    if (!r.ok) return { ok: false, err: "HTTP " + r.status };
    return /^\s*[\[{]/.test(body) ? { ok: true, body } : { ok: false, err: "not a data answer" };
  } catch (e) {
    return { ok: false, err: String((e && e.message) || e).slice(0, 120) };
  }
}

// Fetches one source. Always answers {ok, body} or {ok, err}; the page shows err in its feed table.
async function get(route, env) {
  const target = upstream(route, env);
  if (!target) return { ok: false, err: "unknown feed" };
  const [url, keep] = target, hit = cache.get(url), now = Date.now();
  if (hit && now - hit[0] < keep) return hit[1];
  let answer = await ask(url);
  const main = String((env && env.KALSHI_BASE) || BASES.KALSHI_BASE), old = String((env && env.KALSHI_OLD) || (env && env.KALSHI_BASE ? "" : BASES.KALSHI_OLD));
  if (!answer.ok && answer.err !== "HTTP 429" && old && now < OLD_ENDS && url.startsWith(main)) { const again = await ask(old + url.slice(main.length)); if (again.ok) { Object.assign(oldUsed, { times: oldUsed.times + 1, last: now, why: answer.err }); answer = again; } }
  if (answer.ok) cache.set(url, [now, answer]);
  if (cache.size > 200) cache.clear();
  return answer;
}

// Coinbase's price history. It often refuses exact times ("429") when many Cloudflare users ask at once, so the plain request is the backup.
async function history(env) {
  const exact = await get("candles", env);
  if (exact.ok) return exact;
  const plain = await get("candlesPlain", env);
  return plain.ok ? { ...plain, plain: true } : exact;
}

// The same, for the page only: when Coinbase's list ends 2 or more minutes ago, the missing minutes come from the ones the board notes itself.
async function historyFilled(env) {
  const a = await history(env);
  if (!a.ok || !env.BOARD_LOG) return a;
  try {
    const rows = JSON.parse(a.body), t = Date.now(), newest = Math.max(...rows.map((r) => +r[0]));
    if (!(Math.floor(t / 60e3) - 1 - newest / 60 >= 2)) return a;
    const more = (await logger(env).ownMinutes()).map(([end, p]) => [end / 1000 - 60, p, p, p, p, 0]).filter((r) => r[0] > newest && r[0] * 1000 + 60e3 <= t).reverse();
    return more.length ? { ...a, body: JSON.stringify([...more, ...rows]) } : a;
  } catch { return a; }
}

// ---------- the model, copied from the board page when this file is built, so both always agree
const WINDOW = 900e3, MIN_EDGE = 3, SNAP_AFTER = 120, SNAP_BEFORE = 120;      // a window is logged once: from 2 minutes in, until 2 minutes are left
const VER = 2;                                      // version of the math. Rows from different versions are never counted together.
const PRE = 60, BASIS_KEEP = 8, LAMBDA = 0.94;
const closeOf = (t) => Math.floor(t / WINDOW) * WINDOW + WINDOW;
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - p : p;
}
// sigma: typical move in dollars over one second. avgSoFar: the average price since the last minute began.
function chanceUp({spot, target, secsLeft, sigma, avgSoFar}) {
  if (![spot, target, secsLeft, sigma].every(isFinite) || sigma <= 0) return null;
  let mean = spot, sd;
  if (secsLeft >= 60) sd = sigma * Math.sqrt(secsLeft - 40);          // drift until the last minute, then an average over it
  else {
    const seen = 60 - Math.max(secsLeft, 0);
    mean = (seen * (isFinite(avgSoFar) ? avgSoFar : spot) + Math.max(secsLeft, 0) * spot) / 60;
    sd = sigma * Math.sqrt(Math.pow(Math.max(secsLeft, 0), 3) / 3) / 60;
  }
  if (sd < 1e-9) return mean >= target ? 1 : 0;
  return 1 - normCdf((target - mean) / sd);
}
// Kalshi's fee on one contract, in cents: 7% x price x (1 - price), rounded up to a whole cent per order.
const fee = (priceCents) => Math.ceil(7 * (priceCents / 100) * (1 - priceCents / 100) - 1e-9);
function verdict(pUp, upAsk, downAsk) {
  const side = (fair, ask) => ask > 0 && ask < 100 ? {fair, ask, fee: fee(ask), edge: fair - ask - fee(ask)} : {fair, ask: null, fee: null, edge: null};
  const up = side(pUp * 100, upAsk), down = side((1 - pUp) * 100, downAsk);
  let pick = null;
  if (up.edge != null && up.edge >= MIN_EDGE && (down.edge == null || up.edge >= down.edge)) pick = "up";
  else if (down.edge != null && down.edge >= MIN_EDGE) pick = "down";
  return {up, down, pick};
}
function sigmaFromSeries(prices, stepSecs) {
  const d = [];
  for (let i = 1; i < prices.length; i++) d.push(prices[i] - prices[i - 1]);
  if (d.length < 8) return null;
  const m = d.reduce((a, b) => a + b, 0) / d.length;
  return Math.sqrt(d.reduce((a, b) => a + (b - m) * (b - m), 0) / (d.length - 1)) / Math.sqrt(stepSecs);
}
// The same thing with recent minutes counting more: each older minute gets 6% less weight. Needs one price a minute.
// Checked on 67,000 past windows (2025 to choose it, 2026 to confirm it) against counting the last hour equally.
function sigmaRecent(prices, stepSecs) {
  let sum = 0, all = 0, w = 1, n = 0;
  for (let i = prices.length - 1; i > 0 && n < 120; i--, n++) { const d = prices[i] - prices[i - 1]; sum += w * d * d; all += w; w *= LAMBDA; }
  if (n < 30) return null;
  return Math.max(Math.sqrt(sum / all), prices[prices.length - 1] * 2 / 60000) / Math.sqrt(stepSecs);     // never call the market dead still
}
function median(a) { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function bestKalshi(m) {
  const c = (s) => { const v = parseFloat(s); return isFinite(v) && v > 0 ? Math.round(v * 1000) / 10 : null; };
  return {ticker: m.ticker, target: +m.floor_strike, close: Date.parse(m.close_time), open: Date.parse(m.open_time), upAsk: c(m.yes_ask_dollars), downAsk: c(m.no_ask_dollars), status: m.status};
}
// The open contract for right now, from Kalshi's market list. One whose target is not set yet does not count.
function openMarket(j, t) {
  const m = (j.markets || []).map(bestKalshi).filter((m) => m.close > t && !(m.open > t) && m.target > 0).sort((a, b) => a.close - b.close)[0];
  if (!m) throw new Error("no open 15-minute market");
  return m;
}
// Kalshi lists only buyers. A seller of Up at 27 is a buyer of Down at 73.
function bookSides(j) {
  const lv = (a) => (a || []).map(([p, n]) => [Math.round(parseFloat(p) * 1000) / 10, parseFloat(n)]).filter(([p, n]) => p > 0 && n > 0);
  const yes = lv(j.orderbook_fp?.yes_dollars), no = lv(j.orderbook_fp?.no_dollars);
  const bids = yes.slice(-5).reverse(), asks = no.slice(-5).reverse().map(([p, n]) => [Math.round((100 - p) * 10) / 10, n]);
  return {bids, asks, upSize: asks[0] ? asks[0][1] : null, downSize: bids[0] ? bids[0][1] : null, upAsk: asks[0] ? asks[0][0] : null, downAsk: bids[0] ? Math.round((100 - bids[0][0]) * 10) / 10 : null};
}
function hourOf(j) { return [...j].sort((a, b) => a[0] - b[0]).slice(-61); }
// Coinbase's finished 1-minute prices, oldest first. The minute still running is left out.
function minutesOf(j, t) { return [...j].filter((r) => r[0] * 1000 + 60e3 <= t).sort((a, b) => a[0] - b[0]).slice(-121); }
// One exchange's price: halfway between its best buyer and seller, which is what Kalshi's index is built from. "last" is its last trade.
function quote(name, j) {
  const k = name === "kraken" ? Object.values(j.result)[0] : null;
  const [bid, ask, last] = k ? [k.b?.[0], k.a?.[0], k.c?.[0]] : name === "coinbase" ? [j.bid, j.ask, j.price] : [j.bid, j.ask, j.last];
  const b = +bid, a = +ask, l = +last > 0 ? +last : null;
  return {mid: b > 0 && a >= b && (a - b) / b < 0.005 ? (a + b) / 2 : l, last: l};
}
// Kalshi's target is its index's own average over the minute before the window opened. Our prices over that same minute show
// how far our exchanges sit from the index. samples: [{t, p}]. Returns dollars to add to our price, or null if it can't be measured.
function measureBasis(samples, open, target) {
  const s = samples.filter((x) => x.t >= open - PRE * 1000 && x.t <= open);
  if (s.length < 4 || s[s.length - 1].t - s[0].t < PRE * 1000 * 0.6) return null;
  const b = target - s.reduce((a, x) => a + x.p, 0) / s.length;
  return Math.abs(b) < target * 0.003 ? +b.toFixed(2) : null;
}
// list: [{close, b}]. The middle of the last 8 measurements from the past 3 hours; zero until there is one.
function basisOf(list, t) {
  const near = (list || []).filter((x) => x.close > t - 3 * 3600e3).slice(-BASIS_KEEP).map((x) => x.b);
  return near.length ? {v: +median(near).toFixed(2), n: near.length} : {v: 0, n: 0};
}
const rowId = (close, ticker) => (ticker || "w") + "-" + new Date(close).toISOString().slice(0, 16).replace(/[-:T]/g, "");
// more: whatever else was seen at that moment, saved with the row so a wrong call can be explained later
function makeRow(v, pick, source, more) {
  const side = pick === "up" ? v.v.up : pick === "down" ? v.v.down : null;
  if (pick && (!side || side.ask == null)) return null;
  return {id: rowId(v.close, v.ticker), ticker: v.ticker, close: v.close, loggedAt: v.t, pUp: +v.pUp.toFixed(4), upAsk: v.upAsk, downAsk: v.downAsk,
          pick, cost: side ? +(side.ask + side.fee).toFixed(2) : null, edge: side ? +side.edge.toFixed(2) : null, result: null, pnl: null, source, ver: VER, ...more};
}
function bookResult(r, wentUp) {
  r.result = wentUp ? "up" : "down";
  r.pnl = r.pick ? +((r.pick === r.result ? 100 : 0) - r.cost).toFixed(2) : null;
  return r;
}

// ---------- the background logger: one small saved log with its own alarm clock
const MIN = 60e3;
const SETTLE_WAIT = [5e3, 10e3, 20e3, 30e3, MIN, 2 * MIN, 5 * MIN, 15 * MIN]; // how long to wait before asking Kalshi for a result again
const GIVE_UP = 3 * 24 * 60 * MIN; // stop asking about a window after three days
// The best prices on each side as [cents a buyer pays, contracts for sale at that price], cheapest first.
const BOOK_DEEP = 5;
const bookLevels = (b) => ({ up: b.asks.slice(0, BOOK_DEEP), down: b.bids.slice(0, BOOK_DEEP).map(([p, n]) => [Math.round((100 - p) * 10) / 10, n]) });
const LOOKS = [300, 420, 600]; // extra looks at 5, 7 and 10 minutes in, saved with the row. They never place a paper bet.
const LOOK_GRACE = 60; // seconds a late look is still worth taking
const CENTS_OFF = [1, 2]; // how far under the asking price each paper offer is
const PULL = 60e3; // paper offers are pulled a minute before the window closes
const OFFER_TRIES = 12; // how often to ask for a finished window's prices before leaving its paper offers unscored
const MOST = 5000; // the most rows the page is sent
const HISTORY_OLD = 15; // minutes. Older price history than this is not used. At 15 it adds about 0.001 to a forecast error of 0.225 (67,981 past windows).
const SLOT = (PRE * 1000) / 6; // our own price is noted six times in the minute before each window opens
const QUICK = [2e3, 5]; // after a failed reading: how soon to try again, and how many times before it slows to every 15 seconds
const TARDY = 10e3; // a price read more than this long after its moment is late. It is saved as it was read, but the page and "late" in /stats never count it at that price. Decided Jan 1, 2027
const lateBy = (r, l) => (l ? l.t : r.loggedAt) - (r.close - WINDOW + (l ? l.s : SNAP_AFTER) * 1000);
const OWN_KEEP = 130; // how many of our own minutes are kept
const OWN_NEED = 61; // how many in a row the fresh-price forecast needs: an hour of moves
const OWN_LATE = 20e3; // a minute's price is only taken this soon after the minute ended

// The side the board thinks is worth more than it costs, by any amount, and paper offers a little under its asking price.
function placeOffers(o, s) {
  const v = verdict(o.pUp, o.upAsk, o.downAsk), side = (v.up.edge ?? -99) >= (v.down.edge ?? -99) ? "up" : "down", b = v[side];
  if (b.edge == null || b.edge < 0) return null;
  const at = CENTS_OFF.map((off) => Math.round((b.ask - off) * 10) / 10);
  return at.some((p) => p < 1) ? null : { s, t: o.t, side, ask: b.ask, edge: +b.edge.toFixed(2), at };
}
// Whether each offer would have been filled, from Kalshi's minute-by-minute prices. touched: a seller came down to its price, so
// it may have filled. passed: sellers went below its price, so it must have. Returns false if a minute is missing.
function scoreOffers(o, candles, close) {
  const from = Math.ceil((o.t - 2e3) / 60e3) * 60 + 60, to = (close - PULL) / 1000, by = new Map((candles || []).map((c) => [c.end_period_ts, c]));
  let low = Infinity;
  for (let e = from; e <= to; e += 60) {
    const c = by.get(e), v = c && Math.round(parseFloat(o.side === "up" ? c.yes_ask?.low_dollars : c.yes_bid?.high_dollars) * 1000) / 10;
    if (!c || !isFinite(v)) return false;
    const ask = o.side === "up" ? v : Math.round((100 - v) * 10) / 10;
    if (ask > 0) low = Math.min(low, ask);
  }
  o.touched = o.at.map((p) => low <= p);
  o.passed = o.at.map((p) => low < p);
  return true;
}

// ---------- Kalshi's prices minute by minute, and the shadow run: ideas scored against the demo bot's rule. Paper only: it reads what was
// saved and works out what each rule would have made. It places nothing, and neither the demo bot nor the board's own bet ever reads it.
const MINUTE_ROOM = [690, 815], MINUTE_EACH = 4, MINUTE_TRIES = 4, MINUTE_BACK = 10 * 864e5; // seconds into a window when nothing else is due; windows fetched at a time; tries for each; how far back
// Up's asking price (low, high, last) and buying price (low, high, last) in each of a window's 15 minutes, in cents. null where Kalshi has none.
function packMinutes(candles, close) {
  const by = new Map((candles || []).map((c) => [c.end_period_ts, c])), cents = (q, k) => { const v = Math.round(parseFloat(q?.[k + "_dollars"] ?? q?.[k]) * 1000) / 10; return isFinite(v) ? v : NaN; };
  return Array.from({ length: 15 }, (_, i) => { const c = by.get(close / 1000 - 840 + 60 * i), v = c && ["yes_ask", "yes_bid"].flatMap((q) => ["low", "high", "close"].map((k) => cents(c[q], k))); return v && v.every(isFinite) ? v : null; });
}
const RUN_FROM = Date.UTC(2026, 11, 30, 19, 30), RUN_STAKE = 100, RUN_CAP = 55, RUN_WINDOWS = 300, RUN_DAYS = 7; // written down Dec 30, 2026, before the first window counted. Never edit a rule that has started: add a new one.
const RUN_GOAL = 3000, RUN_TO = Date.UTC(2027, 1, 4, 5); // the run ends at 3,000 counted windows or with Feb 3, 2027 (ET), whichever comes first. Written down Dec 30, 2026, 2:41 PM ET
const RUN_UNITS = "perWindow: a rule's dollars divided by every counted window, whether it bet or not. perBet: dollars for each $100 order, which is about 180 contracts near 53 cents and 116 near 85. Neither is cents on one $1 contract: the tournament and the forward records use those.";
const RUN_MERGED = "Big early move, 5 minutes, ran here from Dec 30, 2:30 PM ET until John merged it into the tournament's shadow of the same rule the same day. It is judged there only.";
const orderFee = (n, p) => Math.ceil(7 * n * (p / 100) * (1 - p / 100) - 1e-9); // cents, for the whole order
const manyFor = (p) => { let n = Math.floor((RUN_STAKE * 100) / p); while (n > 0 && n * p + orderFee(n, p) > RUN_STAKE * 100) n--; return n; };
const takeAt = (p, won) => { const n = manyFor(p); return ((won ? 100 * n : 0) - n * p - orderFee(n, p)) / 100; }; // dollars, paying the asking price and Kalshi's fee
const restAt = (p, won) => { const n = Math.floor((RUN_STAKE * 100) / p); return ((won ? 100 * n : 0) - n * p) / 100; }; // dollars, when a waiting offer was taken: no fee
const botSide = (r) => (r.upAsk > 0 && r.downAsk > 0 && r.upAsk !== r.downAsk && Math.max(r.upAsk, r.downAsk) <= RUN_CAP ? (r.upAsk > r.downAsk ? "up" : "down") : null);
// The bot's side, offered 1 cent under its asking price until 5 minutes in, then bought at whatever it costs. past: how far below the offer the price must go to count as taken.
function restFirst(r, mins, past) {
  const side = botSide(r); if (!side) return 0;
  const three = mins && mins.slice(2, 5); if (!three || three.some((m) => !m)) return null;
  const at = Math.max(r.upAsk, r.downAsk) - 1, won = r.result === side, low = Math.min(...three.map((m) => (side === "up" ? m[0] : Math.round((100 - m[4]) * 10) / 10)).filter((v) => v > 0));
  if (low <= at - past) return restAt(at, won);
  const ask = side === "up" ? three[2][2] : Math.round((100 - three[2][5]) * 10) / 10;
  return ask > 0 && ask <= 99 ? takeAt(ask, won) : 0;
}
// Dollars each rule would have made in a settled window: 0 for no bet, null if it can't be known.
const RUNNERS = [
  { id: "bot", name: "The demo bot's rule", what: "The favorite at 55¢ or less, 2 minutes in, held to the end.", run: (r) => { const s = botSide(r); return s ? takeAt(Math.max(r.upAsk, r.downAsk), r.result === s) : 0; } },
  { id: "rest", name: "Rest first, then pay up", what: "The same side offered 1¢ under the asking price until 5 minutes in, then bought at whatever it costs. An offer that is taken pays no fee.", run: (r, m) => restFirst(r, m, 0) },
  { id: "restStrict", bound: true, name: "Rest first, strict fills", what: "The same, counted as taken only if the price went 1¢ past the offer. The lower bound of the one above, not a challenger.", run: (r, m) => restFirst(r, m, 1) },
];
const sumOf = (v) => v.reduce((a, b) => a + b, 0), dropOf = (v) => { let c = 0, top = 0, worst = 0; for (const x of v) { c += x; top = Math.max(top, c); worst = Math.max(worst, top - c); } return worst; };
const sure = (v) => { const n = v.length, m = sumOf(v) / n, sd = Math.sqrt(sumOf(v.map((x) => (x - m) ** 2)) / Math.max(1, n - 1)); return n > 1 && sd > 0 ? (m * Math.sqrt(n)) / sd : 0; }; // over 2: more than luck usually gives
// Why the bot's rule lost a bet: the first of these that fits. In usual moves: how far Bitcoin normally goes in the 13 minutes after the bet.
function lossOf(r) {
  const side = botSide(r), way = side === "up" ? 1 : -1, room = r.move * Math.sqrt(13), sells = (r.looks || []).map((l) => 100 - (side === "up" ? l.downAsk : l.upAsk)).filter((v) => isFinite(v));
  if (r.loggedAt - (r.close - WINDOW) > (SNAP_AFTER + 5) * 1000) return "late entry";
  if (way * (r.spot - r.target) < 0) return "Bitcoin was already on the wrong side";
  if (Math.abs(r.final - r.spot) > 2 * room) return "spike: over twice the usual move after the bet";
  if (Math.abs(r.final - r.target) <= 0.25 * room) return "near miss: ended just the wrong side";
  if (Math.max(0, ...sells) >= 70) return "was well ahead (70 cents or more) and gave it back";
  return "drifted across from the right side";
}
// The bot's rule on these rows: what it made, what fees and the spread took, its losing bets by class, and the 5 where Bitcoin went furthest against it.
function lossReport(rows) {
  const bets = rows.filter((r) => botSide(r) && r.final > 0 && r.spot > 0 && r.move > 0).map((r) => { const p = Math.max(r.upAsk, r.downAsk), n = manyFor(p), won = r.result === botSide(r); return { r, p, n, won, made: takeAt(p, won) }; }), lost = bets.filter((b) => !b.won), by = {};
  for (const b of lost) { const k = lossOf(b.r), c = (by[k] ??= { bets: 0, dollars: 0 }); c.bets++; c.dollars += b.made; }
  const against = (b) => Math.abs(b.r.final - b.r.spot) / (b.r.move * Math.sqrt(13));
  return { bets: bets.length, won: bets.length - lost.length, dollars: r1(sumOf(bets.map((b) => b.made)), 2), feesPaid: r1(sumOf(bets.map((b) => orderFee(b.n, b.p) / 100)), 2), spreadPaid: r1(sumOf(bets.map((b) => ((b.r.upAsk + b.r.downAsk - 100) / 200) * b.n)), 2),
    losses: Object.entries(by).map(([why, c]) => ({ why, bets: c.bets, dollars: r1(c.dollars, 2) })).sort((a, b) => a.dollars - b.dollars),
    worst: lost.map((b) => [against(b), b]).sort((a, b) => b[0] - a[0]).slice(0, 5).map(([x, b]) => ({ closed: new Date(b.r.close).toISOString().slice(0, 16) + "Z", side: botSide(b.r), paid: b.p, usualMoves: r1(x), endedBy: r1(Math.abs(b.r.final - b.r.target), 2), jumpy: !calmAt(b.r), why: lossOf(b.r) })) };
}
// rows: settled windows, oldest first, each [row, its minutes]. Every rule is scored on the same windows: one that any rule can't score is left out for all.
function shadowRun(list) {
  const all = list.map(([r, m]) => ({ r, v: RUNNERS.map((x) => x.run(r, m)) })), used = all.filter((x) => x.v.every((v) => v != null)).slice(0, RUN_GOAL), n = used.length;
  const days = n ? (used[n - 1].r.close - (used[0].r.close - WINDOW)) / 864e5 : 0, jumpy = used.map((x) => !calmAt(x.r)), per = (v, keep) => { const w = keep ? v.filter((_, i) => keep(i)) : v; return w.length ? r1(sumOf(w) / w.length, 2) : null; };
  const base = used.map((x) => x.v[0]), table = RUNNERS.map((x, k) => {
    const v = used.map((u) => u.v[k]), bets = v.filter((p) => p !== 0), lead = v.map((p, i) => p - base[i]), best = [...lead].sort((a, b) => b - a).slice(5), m = n ? sumOf(v) / n : 0, b = n ? sumOf(base) / n : 0;
    const out = { id: x.id, name: x.name, what: x.what, ...(x.bound ? { bound: true } : {}), bets: bets.length, won: bets.filter((p) => p > 0).length, dollars: r1(sumOf(v), 2), perWindow: per(v), perBet: bets.length ? r1(sumOf(bets) / bets.length, 2) : null, without5Best: n > 5 ? r1(sumOf([...v].sort((p, q) => q - p).slice(5)) / n, 2) : null, calm: per(v, (i) => !jumpy[i]), jumpy: per(v, (i) => jumpy[i]), worstDrop: r1(dropOf(v), 0) };
    if (!k || x.bound || !n) return out;
    const side = (f) => { const p = per(v, f), q = per(base, f); return p == null || p > 0 || p > q; };
    const rules = { windows: n >= RUN_WINDOWS && days >= RUN_DAYS, ahead: m > b && m - b >= 0.05 * Math.abs(b), aheadWithout5Best: n > 5 && sumOf(best) > 0, bothMarkets: side((i) => jumpy[i]) && side((i) => !jumpy[i]), dropNoWorse: dropOf(v) <= dropOf(base) + 1e-9, profitBeyondLuck: sure(v) > 2, leadBeyondLuck: sure(lead) > 2 };
    return { ...out, lead: r1(m - b, 2), rules, propose: Object.values(rules).every(Boolean) };
  });
  return { windows: n, leftOut: all.filter((x) => x.v.some((v) => v == null)).length, days: r1(days, 1), calmWindows: jumpy.filter((x) => !x).length, jumpyWindows: jumpy.filter(Boolean).length, table };
}

// ---------- the bidding record: the same bets as forward record A, but offered 1 cent under the asking price instead of paying it. Paper only, scored
// from Kalshi's minute prices after a window ends. Written down Dec 30, 2026, before the first window it counts had opened. Never edit it: add a new one.
const BID_FROM = Date.UTC(2026, 11, 30, 20, 15), BID_GOAL = 300, BID_UNDER = 1, BID_CAP = 55;
// true: taken. The lowest asking price later in the window came down to the offer, so everyone waiting at that price was served. false: not taken by a
// minute before the close, when it is pulled. null: a minute is missing and it can't be known.
function bidTaken(side, at, mins) {
  let hole = !mins;
  for (const m of (mins || []).slice(2, 14)) { if (!m) { hole = true; continue; } const low = side === "up" ? m[0] : Math.round((100 - m[4]) * 10) / 10; if (low > 0 && low <= at) return true; }
  return hole ? null : false;
}
// list: settled windows, oldest first, each [row, its minutes]. Stops at the first window whose minutes have not arrived, so none is skipped.
function bidRecord(list, each) {
  const orders = []; let waiting = 0, unknown = 0, taken = 0;
  for (const [r, mins] of list) {
    if (r.close - WINDOW < BID_FROM || !(r.upAsk > 0) || !(r.downAsk > 0) || r.upAsk === r.downAsk || Math.max(r.upAsk, r.downAsk) > BID_CAP) continue;
    if (waiting || !mins) { waiting++; continue; }
    if (taken >= BID_GOAL) break;
    const side = r.upAsk > r.downAsk ? "up" : "down", ask = Math.max(r.upAsk, r.downAsk), won = r.result === side ? 100 : 0, got = bidTaken(side, ask - BID_UNDER, mins);
    if (got == null) { unknown++; continue; }
    if (got) taken++;
    if (each && got) each(r.close, won - (ask - BID_UNDER));
    orders.push({ got, won: won > 0, calm: calmAt(r), offer: got ? won - (ask - BID_UNDER) : 0, pay: won - ask - fee(ask) });
  }
  const filled = orders.filter((o) => o.got), missed = orders.filter((o) => !o.got), gap = sumUp(orders.map((o) => o.offer - o.pay));
  return { rule: "The side that costs more, 2 minutes in, only at 55 cents or less (the bets of record A), offered 1 cent under its asking price and pulled a minute before the close. Taken only if the asking price came down to the offer. No fee when taken; no bet when not. Windows that open from Dec 30, 3:15 PM ET. Judged once, at the goal in taken offers: passes only if perBet is above zero by more than give. offerMinusPaying, for every order, taken or not, answers whether offering beats paying the asking price.",
    goal: BID_GOAL, orders: orders.length, taken: filled.length, ...sumUp(filled.map((o) => o.offer)), notTaken: { orders: missed.length, wouldHaveWon: missed.filter((o) => o.won).length }, calm: sumUp(filled.filter((o) => o.calm).map((o) => o.offer)), jumpy: sumUp(filled.filter((o) => !o.calm).map((o) => o.offer)),
    offerMinusPaying: { orders: gap.bets, cents: gap.cents, perOrder: orders.length ? r1(gap.cents / orders.length, 2) : null, give: gap.give }, waitingForMinutes: waiting, cantBeKnown: unknown };
}

// ---------- forward record D, the near-certain favorite: 8 minutes in, the side that costs more, only at 95 cents or more, held to the end. Paper only,
// read from Kalshi's own minute prices after a window ends. John asked for it by name on Dec 30, 2026, ahead of his freeze. It makes 13 live against his cap of 12 until he says which one leaves. Written down before the first
// window it counts had opened. Never edit it: add a new one.
const SURE_FROM = Date.UTC(2026, 11, 31, 3), SURE_TO = Date.UTC(2027, 8, 1, 4), SURE_GOAL = 2800, SURE_LEAST = 95, SURE_MINUTE = 8, SURE_WAIT = 3 * 60 * MIN;
const sureFee = (p) => Math.round(700 * (p / 100) * (1 - p / 100)) / 100; // cents a contract as on a $100 order, to the hundredth. The fee for one contract rounded up to a cent is shown beside it
// m: Kalshi's prices for minute 8, as packMinutes keeps them. The bet, or null for none.
function sureBet(m) {
  const up = m[2], down = Math.round((100 - m[5]) * 10) / 10, ask = Math.max(up, down);
  return up !== down && ask >= SURE_LEAST && ask + sureFee(ask) < 100 ? { side: up > down ? "up" : "down", ask } : null;
}
// list: settled windows, oldest first, {close, result, calm, m}: m is null if that minute never came, undefined if the window's minutes are not in yet.
// It stops at the first window still waiting, so none is skipped; after three hours a window without its minute is counted as unknown instead.
function sureRecord(list, t, each) {
  const bets = [], old = []; let windows = 0, waiting = 0, unknown = 0;
  const made = (x, b) => { const won = x.result === b.side ? 100 : 0; return { won: won > 0, ask: b.ask, calm: x.calm, net: won - b.ask - sureFee(b.ask), whole: won - b.ask - fee(b.ask) }; };
  for (const x of list) {
    const open = x.close - WINDOW, b = x.m ? sureBet(x.m) : null;
    if (open < SURE_FROM) { if (b) old.push(made(x, b)); continue; }
    if (open >= SURE_TO || bets.length >= SURE_GOAL) break;
    if (waiting || (x.m === undefined && t - x.close < SURE_WAIT)) { waiting++; continue; }
    windows++;
    if (!x.m) { unknown++; continue; }
    if (b) { const q = made(x, b); bets.push(q); if (each) each(x.close, q.net); }
  }
  // The range luck alone could explain. With few losses the spread seen so far is far too small, so until there are 10 the one its prices imply is used if larger.
  const sum = (l) => { const n = l.length, avg = (k) => (n ? sumOf(l.map((q) => q[k])) / n : null), m = avg("net"), lost = l.filter((q) => !q.won).length, seen = n > 1 ? sumOf(l.map((q) => (q.net - m) ** 2)) / (n - 1) : 0, priced = n ? sumOf(l.map((q) => q.ask * (100 - q.ask))) / n : 0; return { bets: n, won: n - lost, cents: r1(n ? m * n : 0), perBet: r1(m, 2), give: n >= 20 ? r1(1.96 * Math.sqrt((lost < 10 ? Math.max(seen, priced) : seen) / n), 2) : null, paid: r1(avg("ask")), needWon: r1(n ? sumOf(l.map((q) => q.ask + sureFee(q.ask))) / n : null, 1), perBetWholeCentFee: r1(avg("whole"), 2) }; };
  const all = sum(bets), over = bets.length >= SURE_GOAL || t >= SURE_TO + SURE_WAIT;
  return { name: "Near-certain favorite", rule: "At the end of minute 8, the side that costs more, only if its asking price is 95 cents or more; one $1 contract at that price, with Kalshi's fee as on a $100 order, held to the end. Windows that open from Dec 30, 10 PM ET. Judged once, at the goal in bets or on the end date: passes only if perBet is above zero by more than give. Short of the goal by then, it is not proven.",
    from: new Date(SURE_FROM).toISOString().slice(0, 16) + "Z", ends: { bets: SURE_GOAL, by: "2027-08-31, 11:59 PM ET" }, windows, ...all, calm: sum(bets.filter((q) => q.calm)), jumpy: sum(bets.filter((q) => !q.calm)), waitingForMinutes: waiting, cantBeKnown: unknown,
    verdict: !over ? null : bets.length < SURE_GOAL ? "not proven" : all.perBet > all.give ? "passed" : "did not pass", before: { note: "Windows of the board's first days, from before the start. Not counted.", ...sum(old) } };
}

// ---------- the audit at /audit: every saved window checked again from its own numbers, and the plain list of the board's bets. It changes nothing.
function auditOf(all, t) {
  const rows = all.filter((r) => r.ver === VER).sort((a, b) => a.close - b.close), done = rows.filter((r) => r.result), at = (c) => new Date(c).toISOString().slice(0, 16) + "Z", has = new Set(rows.map((r) => r.close)), bad = {};
  const look = (name, list, right) => { const wrong = list.filter((r) => !right(r)); bad[name] = { checked: list.length, wrong: wrong.length, ...(wrong.length ? { which: wrong.slice(0, 20).map((r) => at(r.close)) } : {}) }; };
  const priced = (r) => { const v = verdict(r.pUp, r.upAsk, r.downAsk); return v.pick ? v[v.pick] : null; }, near = (a, b, d = 0.011) => Math.abs(a - b) < d;
  const missing = []; for (let c = rows.length ? rows[0].close : 0; rows.length && c < rows[rows.length - 1].close; c += WINDOW) if (!has.has(c)) missing.push(at(c));
  look("the result agrees with Kalshi's target and closing average", done.filter((r) => r.final > 0 && r.target > 0), (r) => (r.final >= r.target ? "up" : "down") === r.result);
  const next = new Map(rows.map((r) => [r.close - WINDOW, r.target]));
  look("the closing average is the next window's target", done.filter((r) => r.final > 0 && next.get(r.close) > 0), (r) => near(r.final, next.get(r.close)));
  look("the bet is the one the 3 cent rule gives", rows, (r) => (verdict(r.pUp, r.upAsk, r.downAsk).pick ?? null) === (r.pick ?? null));
  const bets = rows.filter((r) => r.pick);
  look("the bet's edge is 3 cents or more", bets, (r) => r.edge >= MIN_EDGE - 1e-9 && near(r.edge, priced(r)?.edge ?? NaN));
  look("the bet's cost is its asking price plus the fee", bets, (r) => near(r.cost, (priced(r)?.ask ?? NaN) + (priced(r)?.fee ?? NaN)));
  look("the bet's profit follows from its result", bets.filter((r) => r.result), (r) => near(r.pnl, (r.pick === r.result ? 100 : 0) - r.cost));
  look("no window is saved twice", [{ close: 0, n: rows.length }], () => has.size === rows.length);
  const lines = bets.filter((r) => r.result).map((r) => [at(r.close), r.pick, r.pick === "up" ? r.upAsk : r.downAsk, r1(r.cost - (r.pick === "up" ? r.upAsk : r.downAsk)), r.edge, r.result, r.pnl].join(","));
  return { what: "Every window this version saved, checked again from its own saved numbers. Paper only.", at: new Date(t).toISOString(), logged: rows.length, settled: done.length, waiting: rows.filter((r) => !r.result).map((r) => at(r.close) + (r.close > t ? " still open" : " closed, waiting for Kalshi's result")), firstClose: rows.length ? at(rows[0].close) : null, missing, olderVersionRows: all.length - rows.length, checks: bad,
    threeCentRule: sumUp(bets.filter((r) => r.result).map((r) => r.pnl)), line: "window close, side, asking price, fee, edge, result, profit (cents)", bets: lines };
}

// The all-time figures as the page counts them: late windows at Kalshi's own price from the 2-minute mark, or left out where the forecast decides.
function lateReport(all, marks) {
  const at = new Map(marks.filter(([, s]) => s === SNAP_AFTER).map(([close,, up, down]) => [close, up > 0 && down > 0 ? [up, down] : null])), done = all.filter((r) => r.ver === VER && r.result);
  const run = (rule, keep = () => true) => sumUp(done.flatMap((r) => { const late = at.has(r.close), q = late ? rule === "fav" ? at.get(r.close) : null : [r.upAsk, r.downAsk], b = q && keep(q) && betAt(r.pUp, q[0], q[1], rule); return b ? [(b.side === r.result ? 100 : 0) - b.cost] : []; }));
  const gone = done.filter((r) => at.has(r.close));
  return { about: "Windows whose prices were read more than 10 seconds late. Saved rows and every running test are unchanged. asThePageCounts: rules that go by the price alone use Kalshi's own price from the 2-minute mark, rules that use the forecast leave these windows out. allTime above still has them at their late prices.",
    windows: gone.length, withKalshisPrice: gone.filter((r) => at.get(r.close)).length, lateLooks: marks.filter(([, s]) => s !== SNAP_AFTER).length, last: gone.length ? new Date(Math.max(...gone.map((r) => r.close))).toISOString() : null,
    asThePageCounts: { edge3: run(MIN_EDGE), anyEdge: run(0), favorite: run("fav"), favoriteAt55orLess: run("fav", (q) => Math.max(...q) <= COIN) } };
}

// ---------- the report at /stats: health, results and running tests in one short answer. It reads saved rows and changes nothing.
const FRESH_GOAL = 500; // windows. Decided Dec 28, 2026, before the first was saved: the fresh-price forecast replaces the current one only if its error is lower by then
const COIN = 55, COIN_FROM = Date.UTC(2026, 11, 27, 20), COIN_GOAL = 500, LATE = 420, LATE_GOAL = 3000, NEAR7_FROM = Date.UTC(2026, 11, 28, 21, 15), NEAR7_GOAL = 500; // the page's three running tests. A test checks that these match it
// Two forward records, written down Dec 30, 2026, 1:46 PM ET, before the first window they count had opened. Each has its own count and verdict: never add them together.
const FORWARD_FROM = Date.UTC(2026, 11, 30, 19, 30), FORWARD_GOAL = 300, FORWARD_EDGE = 5;
// One pretend contract. rule: the least edge in cents, or "fav" for whichever side costs more.
function betAt(pUp, upAsk, downAsk, rule) {
  const v = verdict(pUp, upAsk, downAsk);
  if (v.up.edge == null || v.down.edge == null) return null;
  const side = rule === MIN_EDGE ? v.pick : rule === "fav" ? (upAsk > downAsk ? "up" : downAsk > upAsk ? "down" : null) : v.up.edge >= v.down.edge ? "up" : "down", b = v[side];
  if (!b || (rule !== "fav" && Math.round(b.edge * 100) / 100 < rule)) return null;
  return { side, cost: b.ask + b.fee, edge: b.edge };
}
const r1 = (x, d = 1) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
// won, total and average in cents, and how far luck alone could move the average (95%)
function sumUp(list) {
  const n = list.length, total = list.reduce((a, b) => a + b, 0), avg = n ? total / n : null;
  const range = n >= 20 ? 1.96 * Math.sqrt(list.reduce((a, b) => a + (b - avg) * (b - avg), 0) / (n - 1) / n) : null;
  return { bets: n, won: list.filter((x) => x > 0).length, cents: r1(total), perBet: r1(avg), give: r1(range) };
}
// Two forecasts of the same windows. t: how many times larger the gap is than luck usually makes it; above 2 either way means something.
function compare(list, a, b) {
  const d = list.map((x) => (a(x) - x.y) ** 2 - (b(x) - x.y) ** 2), n = d.length, m = d.reduce((s, x) => s + x, 0) / n;
  return n < 2 ? null : r1(m / Math.sqrt(d.reduce((s, x) => s + (x - m) * (x - m), 0) / (n - 1) / n), 1);
}
// Kalshi's published hours: open around the clock, except Thursdays from 3 to 5 AM New York time. It lists no windows then, so there is nothing to log.
const NY_HOUR = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hourCycle: "h23" });
const shutAt = (close) => { const h = new Date(close - WINDOW).getUTCHours(); if (h < 7 || h > 9) return false; const p = NY_HOUR.formatToParts(close - WINDOW), v = (k) => p.find((x) => x.type === k).value; return v("weekday") === "Thu" && +v("hour") >= 3 && +v("hour") < 5; };
function shutBetween(from, to) { const out = []; for (let c = closeOf(from); c <= to; c += WINDOW) if (shutAt(c)) out.push(c); return out; }
const errorOf = (list, f) => (list.length ? r1(list.reduce((s, x) => s + (f(x) - x.y) ** 2, 0) / list.length, 4) : null);
function reportOn(all, { t, since, missed, shut, lastMiss, own }) {
  const rows = all.filter((r) => r.ver === VER).sort((a, b) => a.close - b.close), done = rows.filter((r) => r.result), last = rows[rows.length - 1], day = (list) => list.filter((r) => r.close > t - 24 * 60 * MIN);
  const at = (r, s) => (s === SNAP_AFTER ? r : (r.looks || []).find((l) => l.s === s)), y = (r) => (r.result === "up" ? 1 : 0), mid = (l) => (l.upAsk + 100 - l.downAsk) / 200;
  const pnl = (r, rule, s = SNAP_AFTER) => { const l = at(r, s), b = l && betAt(l.pUp, l.upAsk, l.downAsk, rule); return b ? (b.side === r.result ? 100 : 0) - b.cost : null; };
  const run = (list, rule, s) => sumUp(list.map((r) => pnl(r, rule, s)).filter((x) => x != null)), three = (list) => ({ edge3: run(list, MIN_EDGE), anyEdge: run(list, 0), favorite: run(list, "fav") });
  const split = (keys, f) => Object.fromEntries(keys.map((k) => [k, run(done.filter((r) => f(r) === k), MIN_EDGE)]));
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }), blocks = ["12-6 AM ET", "6 AM-noon ET", "noon-6 PM ET", "6 PM-midnight ET"], moods = ["under 0.04%", "0.04-0.06%", "0.06-0.09%", "over 0.09%"];
  const mood = (r) => { const m = (100 * r.move) / r.spot; return moods[m < 0.04 ? 0 : m < 0.06 ? 1 : m < 0.09 ? 2 : 3]; };
  const calls = done.map((r) => ({ p: Math.max(r.pUp, 1 - r.pUp), w: (r.pUp >= 0.5) === (r.result === "up") ? 1 : 0 })), mean = (l, k) => r1((100 * l.reduce((s, x) => s + x[k], 0)) / l.length);
  const forward = (rule, keep, name) => { const bets = done.filter((r) => r.close - WINDOW >= FORWARD_FROM && keep(r)).map((r) => [pnl(r, rule), calmAt(r)]).filter(([x]) => x != null).slice(0, FORWARD_GOAL), of = (f) => sumUp(bets.filter(f).map(([x]) => x)); return { rule: name + " Windows that open from Dec 30, 2:30 PM ET. Judged once, at the goal in bets, on its own: passes only if perBet is above zero by more than give.", goal: FORWARD_GOAL, ...of(() => true), calm: of(([, c]) => c), jumpy: of(([, c]) => !c) }; };
  const today = day(rows), fresh = done.filter((r) => r.pNew != null).slice(0, FRESH_GOAL).map((r) => ({ y: y(r), a: r.pUp, b: r.pNew, k: mid(r) }));
  const claimed = done.map((r) => betAt(r.pUp, r.upAsk, r.downAsk, MIN_EDGE)).filter(Boolean);
  return {
    about: "Paper results, one $1 contract a bet, after Kalshi's fee, in cents. give: the range luck alone could explain, plus or minus. Forecast error: lower is better.",
    at: new Date(t).toISOString(),
    health: { lastWindowLogged: last ? new Date(last.close).toISOString() : null, minutesSinceLogged: last ? r1((t - last.loggedAt) / MIN) : null, loggingSince: since ? new Date(since).toISOString() : null, missedEver: missed, kalshiClosed: shut || 0, lastMissWhy: missed ? lastMiss : null,
      unsettledOver1Hour: rows.filter((r) => !r.result && r.close < t - 60 * MIN).length, ownMinutesSaved: own.length, ownNewestSecondsOld: own.length ? Math.round((t - own[own.length - 1][0]) / 1000) : null,
      kalshiOldAddress: { ...oldUsed, last: oldUsed.last && new Date(oldUsed.last).toISOString() },
      last24h: { windowsPossible: 96 - shutBetween(t - 24 * 60 * MIN, t).length, logged: today.length, loggedOver5sLate: today.filter((r) => r.loggedAt - (r.close - WINDOW + SNAP_AFTER * 1000) > 5000).length, staleHistory: today.filter((r) => r.behind >= 3).length, withFreshForecast: today.filter((r) => r.pNew != null).length,
        missingALook: today.filter((r) => r.close < t && (r.looks || []).length < LOOKS.length).length } },
    settled: done.length, allTime: { ...three(done), edge3Skipped: done.length - claimed.length, edge3Expected: r1(claimed.reduce((s, b) => s + b.edge, 0) / (claimed.length || 1)) }, last24h: { settled: day(done).length, ...three(day(done)) },
    edge3By: { time: split(blocks, (r) => blocks[Math.floor(+clock.format(r.close - WINDOW) / 6)]), typicalMove: split(moods, mood), side: Object.fromEntries(["up", "down"].map((k) => [k, run(done.filter((r) => betAt(r.pUp, r.upAsk, r.downAsk, MIN_EDGE)?.side === k), MIN_EDGE)])) },
    calibration: [50, 60, 70, 80, 90].map((lo) => calls.filter((c) => c.p * 100 >= lo && (c.p * 100 < lo + 10 || lo === 90))).filter((l) => l.length).map((l) => ({ said: mean(l, "p"), got: mean(l, "w"), windows: l.length })),
    byMinute: [SNAP_AFTER, ...LOOKS].map((s) => { const l = done.filter((r) => at(r, s)).map((r) => ({ y: y(r), a: at(r, s).pUp, k: mid(at(r, s)) })); return { minute: s / 60, windows: l.length, boardError: errorOf(l, (x) => x.a), kalshiError: errorOf(l, (x) => x.k), t: compare(l, (x) => x.a, (x) => x.k), edge3: run(done, MIN_EDGE, s) }; }),
    tests: {
      freshPrices: { windows: fresh.length, goal: FRESH_GOAL, currentError: errorOf(fresh, (x) => x.a), freshError: errorOf(fresh, (x) => x.b), kalshiError: errorOf(fresh, (x) => x.k), t: compare(fresh, (x) => x.b, (x) => x.a) },
      favoriteAt55orLess: { goal: COIN_GOAL, ...sumUp(done.filter((r) => r.close - WINDOW >= COIN_FROM && r.upAsk != null && r.downAsk != null && Math.max(r.upAsk, r.downAsk) <= COIN).map((r) => pnl(r, "fav")).filter((x) => x != null).slice(0, COIN_GOAL)) },
      favoriteAt7Minutes: { goal: LATE_GOAL, ...run(done.filter((r) => [SNAP_AFTER, LATE].every((s) => { const l = at(r, s), b = l && betAt(l.pUp, l.upAsk, l.downAsk, "fav"); return b && b.cost < 100; })).slice(0, LATE_GOAL), "fav", LATE) },
      favoriteAt55orLessAt7Minutes: { rule: "Judged once, at the goal in bets. Passes only if perBet is above zero by more than give.", goal: NEAR7_GOAL, ...sumUp(done.filter((r) => { const l = at(r, LATE); return r.close - WINDOW >= NEAR7_FROM && l && l.upAsk != null && l.downAsk != null && Math.max(l.upAsk, l.downAsk) <= COIN; }).map((r) => pnl(r, "fav", LATE)).filter((x) => x != null).slice(0, NEAR7_GOAL)) },
      forwardFavoriteAt55orLess: forward("fav", (r) => r.upAsk != null && r.downAsk != null && Math.max(r.upAsk, r.downAsk) <= COIN, "The side that costs more, 2 minutes in, only at 55 cents or less."),
      forward5CentEdge: forward(FORWARD_EDGE, () => true, "The side worth at least 5 cents more than its price and fee by our forecast, 2 minutes in."),
    },
  };
}

// ---------- the tournament: other strategies tried on every live window beside the board's own. Shadows only: nothing here can touch the
// board's bet, its saved rows, its paper offers or its running tests. The rules were fixed on Dec 28, 2026, before the first window counted.
// A shadow is judged after 7, 14, 21 and 28 days and at no other time, only on windows that opened after it was written down here.
// checks: a longer trial, one check a week. Its share of luck is split over more checks, so each of its checks is harder to pass.
const DAY = 24 * 60 * MIN, CHECK_EVERY = 7 * DAY, CHECKS = 4, CAP = 12, OUTSIDE = 4, STABLE = CAP - OUTSIDE, LEAST_WINDOWS = 300, LEAST_BETS = 30, LEAST_MOOD = 50;
// John's cap of Dec 30, 2026: 12 live shadows in the whole project. OUTSIDE: rest first, the bidding record and the near-certain favorite (all in /shadows), which run beside the tournament,
// and forward record E, the near-certain favorite in oil, gas and metals, which is scored from Kalshi's public record (research/forward-e) and not by this board.
// These five made the least a bet in the tournament that day. They were cut to fit the cap, which is no verdict on their ideas; their records stay.
const CUTS = { from: Date.UTC(2026, 11, 30, 21), ids: ["jumpy3", "mix1", "fresh3", "amfav", "fav"], why: "cut to John's cap of 12 shadows: one of the five that made the least a bet. Not a verdict" };
// John's word of Dec 31, 2026, 2 PM ET: "With the rush" leaves to make room for record E. It ends like the five, and its record stays.
const OUT = { from: Date.UTC(2026, 11, 31, 20), ids: ["flow"], why: "taken out on John's word to make room for the oil, gas and metals test. It lost 3.4¢ a bet over a year of past trades" };
const GONE = [CUTS, OUT];
// The near-certain favorite made 13. John's word of Dec 30, 2026, 10:04 PM ET: 13 run until the checks of Jan 4, then the weakest leaves. Nobody is replaced
// before that, so if a check retires one, that is the one. If not, once every shadow has had its first check, the one with the lowest average a bet goes.
const ROOM_AT = Date.UTC(2027, 0, 4, 19, 45), ROOM_WHY = "cut to John's cap of 12 shadows after the Jan 4 checks: it made the least a bet. Not a verdict";
const LUCK = 0.05; // the chance of a lucky winner we accept, shared out between every strategy ever tried and its four checks
const CALM = 0.0006; // calm: a typical 1-minute move under 0.06% of the price, the same line as the page's calm and jumpy card
const LEAN = 0.04; // a strategy with no forecast of its own says Kalshi's middle price plus 4 points for its side: about 1.5 cents a bet after costs
const midOf = (c) => (c.upAsk + 100 - c.downAsk) / 200, calmAt = (c) => c.move / c.spot < CALM, near01 = (p) => Math.min(0.99, Math.max(0.01, p));
const etHour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }), etDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const etSeen = new Map(); // the hour and date in New York, worked out once for each hour
function et(t) { const k = Math.floor(t / 36e5); let v = etSeen.get(k); if (!v) { if (etSeen.size > 9000) etSeen.clear(); etSeen.set(k, (v = { h: +etHour.format(t), day: etDay.format(t) })); } return v; }
const hourET = (t) => et(t).h;
// Bets when a side is worth at least this many cents more than its price and fee, going by p, the chance of Up.
const byEdge = (c, p, least, n = () => 1) => { if (p == null) return null; const b = betAt(p, c.upAsk, c.downAsk, 0); return b && Math.round(b.edge * 100) / 100 >= least ? { p, side: b.side, n: n(b.edge) } : { p, side: null }; };
// Takes a side for its own reason, or neither.
const lean = (c, side) => { const m = midOf(c); return { p: side ? near01(m + (side === "up" ? LEAN : -LEAN)) : m, side }; };
const favoriteOf = (c) => (c.upAsk > c.downAsk ? "up" : c.downAsk > c.upAsk ? "down" : null), other = (side) => side && (side === "up" ? "down" : "up");
const logit = (p) => Math.log(near01(p) / (1 - near01(p))), halfKalshi = (c) => (c.pNew == null ? null : 1 / (1 + Math.exp(-(logit(c.pNew) + logit(midOf(c))) / 2)));
// The first 2 minutes were a big move for this market: which way, or null.
const bigStart = (c) => { const z = (c.spot - c.target) / (c.move * Math.sqrt(2)); return z > 1.5 ? "up" : z < -1.5 ? "down" : null; };
// How the last three windows ended, from the targets alone: a window's closing average is the next one's target. null if one is missing.
const lastThree = (c) => { const t = c.targets.slice(0, 4); return t.length < 4 || t.some((x) => x == null) ? null : [0, 1, 2].map((i) => (t[i] >= t[i + 1] ? "up" : "down")); };

// How hard the last hours pushed one way, 0 to 100: RSI(7) on 5-minute closes, up to the moment the window opened. Over 50 is up.
// own: our saved minutes, [end of minute, price]. null unless there are 20 closes in a row, each no more than 2 minutes old at its mark.
const HOUR_NEED = 20, HOUR_MOST = 25;
function pushOf(own, open) {
  const at = new Map(own), list = [];
  for (let i = 0; i < HOUR_MOST; i++) { const t = open - i * 5 * MIN, p = at.get(t) ?? at.get(t - MIN) ?? at.get(t - 2 * MIN); if (p == null) break; list.unshift(p); }
  if (list.length < HOUR_NEED) return null;
  let up = 0, down = 0;
  for (let i = 1; i < list.length; i++) { const d = list[i] - list[i - 1], a = Math.max(d, 0), b = Math.max(-d, 0); up = i === 1 ? a : up + (a - up) / 7; down = i === 1 ? b : down + (b - down) / 7; }
  return up + down > 0 ? (100 * up) / (up + down) : 50;
}
// By 5 minutes the price has moved at least as far from the target as it usually does in 5 minutes: which way, or null.
const earlyMove = (c) => { const z = (c.spot - c.target) / (c.move * Math.sqrt(5)); return z >= 1 ? "up" : z <= -1 ? "down" : null; };

// The first is the champion, the next STABLE start, and the rest wait on the bench in this order. Never edit one that has started: add a new one.
// at: seconds into the window. run(c): {p: chance of Up, side, n: contracts}, or null if something it needs is missing.
// when: a specialist's own windows; it is only judged, and could only run, in those. past: cents a bet on 6,257 windows, Jun 27 to Sep 3, 2026.
const ENTRANTS = [
  { id: "edge3", name: "3¢ rule", family: "champion", at: SNAP_AFTER, past: -3.0, why: "Our forecast beats Kalshi's price by enough to pay the costs.", run: (c) => byEdge(c, c.pUp, 3) },
  { id: "five3", name: "3¢ at 5 minutes", family: "timing", at: 300, past: 0.7, why: "Same rule, 3 minutes later. By then our forecast has less guessing in it, and a gap to Kalshi's price is more often Kalshi being slow.", run: (c) => byEdge(c, c.pUp, 3) },
  { id: "five6", name: "6¢ at 5 minutes", family: "timing", at: 300, past: 1.7, why: "At 5 minutes, only the biggest gaps. Small gaps are mostly noise, so fewer bets should each be better.", run: (c) => byEdge(c, c.pUp, 6) },
  { id: "fresh3", name: "Fresh prices", family: "forecast", at: SNAP_AFTER, past: -2.1, why: "Same rule on the forecast made from our own minute prices. Price history 3 to 5 minutes old misjudges how jumpy the market is.", run: (c) => byEdge(c, c.pNew, 3) },
  { id: "mix1", name: "Half Kalshi", family: "forecast", at: SNAP_AFTER, past: -0.2, why: "Averages our fresh forecast with Kalshi's price and asks for 1 cent. Kalshi's price is the better forecast, so only strong disagreements should be bet.", run: (c) => byEdge(c, halfKalshi(c), 1) },
  { id: "edge6", name: "6¢ rule", family: "threshold", at: SNAP_AFTER, past: -1.3, why: "Asks for twice the gap. The champion's small gaps are mostly our own error.", run: (c) => byEdge(c, c.pUp, 6) },
  { id: "fav", name: "Always the favorite", family: "favorite", at: SNAP_AFTER, past: -2.1, why: "People overpay for long shots, so the likelier side should win more often than its price says.", run: (c) => lean(c, favoriteOf(c)) },
  { id: "fade3", name: "Against 3 in a row", family: "mean reversion", at: SNAP_AFTER, past: -2.6, why: "After three windows the same way, the next went the other way 53.7% of the time in two years of prices.", run: (c) => { const s = lastThree(c); return s && lean(c, s.every((x) => x === s[0]) ? other(s[0]) : null); } },
  { id: "keepgoing", name: "With a big first move", family: "momentum", at: SNAP_AFTER, past: -2.4, why: "A first 2 minutes 1.5 times the usual move is news arriving, and Kalshi's price may not have caught up.", run: (c) => lean(c, bigStart(c)) },
  { id: "jumpy3", name: "3¢, jumpy markets only", family: "volatility", at: SNAP_AFTER, past: 0.6, why: "When prices jump, other traders are slower to reprice. In calm markets it sits out.", run: (c) => (calmAt(c) ? { p: c.pUp, side: null } : byEdge(c, c.pUp, 3)) },
  { id: "flow", name: "With the rush", family: "order flow", at: SNAP_AFTER, flow: true, past: null, why: "When 65% or more of the contracts bought in the last minute were on one side, those buyers know something the price doesn't show yet.",
    run: (c) => { const f = c.flow; if (!f) return null; const all = f.up + f.down; return lean(c, all < 50 ? null : f.up / all >= 0.65 ? "up" : f.down / all >= 0.65 ? "down" : null); } },
  { id: "size3", name: "3¢, sized by the gap", family: "sizing", at: SNAP_AFTER, past: -1.5, why: "The champion's bets, with half a contract under 5 cents of edge, one up to 8 and two above. Bigger gaps should be better bets. Averages about one contract.", run: (c) => byEdge(c, c.pUp, 3, (e) => (e < 5 ? 0.5 : e < 8 ? 1 : 2)) },
  { id: "amfav", name: "Favorite, 6 AM to noon ET", family: "time of day", at: SNAP_AFTER, past: -2.5, why: "Our forecast has done worst from 6 AM to noon Eastern, so follow the market's favorite then instead.", when: (c) => { const h = hourET(c.close - 1); return h >= 6 && h < 12; }, run: (c) => lean(c, favoriteOf(c)) },
  // From the indicator study of Dec 28, 2026: 64 signals tried. John gave these three 56 days instead of 28 that same day, before any of them was judged.
  // The first two passed on later data. The third predicts direction but hasn't proved a profit.
  { id: "early5", name: "Big early move, 5 min", family: "momentum", at: 300, checks: 8, past: 1.9, why: "When the price has already moved a full 5-minute move from the target, Kalshi's favorite has been priced about 4 points too low.", run: (c) => lean(c, earlyMove(c)) },
  { id: "early5back", name: "Early move against the hour", family: "momentum", at: 300, checks: 8, hour: true, past: 3.5, why: "The same big early move, only when it goes against the last hour's push. Hourly pushes tend to come back, so the move has help.", run: (c) => { if (c.push == null) return null; const s = earlyMove(c); return lean(c, s && (s === "up") === c.push < 50 ? s : null); } },
  { id: "fadehour", name: "Fade the last hour", family: "mean reversion", at: SNAP_AFTER, checks: 8, hour: true, past: 0.1, why: "After a hard push one way over the last hour (RSI over 66 or under 34), the next stretch went the other way 53.6% of the time in two years of prices.", run: (c) => (c.push == null ? null : lean(c, c.push >= 66 ? "down" : c.push <= 34 ? "up" : null)) },
  // The bench. Several are the champion with one or two settings changed: when it bets, how big a gap it asks for, which forecast it goes by, how much it bets.
  { id: "mix5", name: "Half Kalshi at 5 minutes", family: "timing", at: 300, past: 1.1, why: "Joins the two changes that helped most in old data: betting later, and giving Kalshi's price half the say.", run: (c) => byEdge(c, halfKalshi(c), 1) },
  { id: "hold5", name: "3¢ at 2 and at 5 minutes", family: "timing", at: 300, past: 1.0, why: "Bets at 5 minutes only if the same side was also a 3 cent bet at 2. A gap that lasts is less likely to be noise.", run: (c) => { const a = byEdge(c.first, c.first.pUp, 3), b = byEdge(c, c.pUp, 3); return b && b.side && b.side !== (a && a.side) ? { p: b.p, side: null } : b; } },
  { id: "overshoot", name: "Fade Kalshi's overshoot", family: "order flow", at: 300, past: 0.4, why: "If Kalshi's price moved 5 points more than Bitcoin explains between 2 and 5 minutes, eager buyers pushed it too far.", run: (c) => { const d = midOf(c) - midOf(c.first) - (c.pUp - c.first.pUp); return lean(c, d > 0.05 ? "down" : d < -0.05 ? "up" : null); } },
  { id: "fav7", name: "Favorite at 7 minutes", family: "favorite", at: LATE, past: -0.2, why: "The favorite again, once the lead has held for 7 minutes.", run: (c) => lean(c, favoriteOf(c)) },
  { id: "five8", name: "8¢ at 5 minutes", family: "threshold", at: 300, past: 1.9, why: "Only very big gaps at 5 minutes, in case even 6 cents lets in too much noise.", run: (c) => byEdge(c, c.pUp, 8) },
  { id: "mix5b", name: "Half Kalshi at 5 min, 3¢", family: "timing", at: 300, past: 2.3, why: "Half Kalshi at 5 minutes, asking for 3 cents: very few bets, only where our forecast disagrees most.", run: (c) => byEdge(c, halfKalshi(c), 3) },
  { id: "size5", name: "3¢ at 5 min, sized by gap", family: "sizing", at: 300, past: 1.2, why: "Later betting, with half, one or two contracts as the gap grows.", run: (c) => byEdge(c, c.pUp, 3, (e) => (e < 5 ? 0.5 : e < 8 ? 1 : 2)) },
  { id: "edge8", name: "8¢ rule", family: "threshold", at: SNAP_AFTER, past: 1.0, why: "At 2 minutes, only very big gaps.", run: (c) => byEdge(c, c.pUp, 8) },
  { id: "five3f", name: "Fresh prices at 5 minutes", family: "timing", at: 300, past: 0.5, why: "Joins later betting with the fresh-price forecast.", run: (c) => byEdge(c, c.pNew, 3) },
  { id: "pm3", name: "3¢, noon to 6 PM ET only", family: "time of day", at: SNAP_AFTER, past: -2.0, why: "The champion's best hours so far. It sits out the rest of the day.", run: (c) => { const h = hourET(c.close - 1); return h >= 12 && h < 18 ? byEdge(c, c.pUp, 3) : { p: c.pUp, side: null }; } },
  { id: "mix3", name: "Half Kalshi, 3¢", family: "forecast", at: SNAP_AFTER, past: 0.4, why: "Half Kalshi at 2 minutes with the champion's 3 cents: rare bets on the strongest disagreements.", run: (c) => byEdge(c, halfKalshi(c), 3) },
  { id: "fadestart", name: "Against a big first move", family: "mean reversion", at: SNAP_AFTER, past: -2.3, why: "A first 2 minutes 1.5 times the usual move is often overdone and partly comes back.", run: (c) => lean(c, other(bigStart(c))) },
];
const entrant = (id) => ENTRANTS.find((x) => x.id === id), CHAMPION = ENTRANTS[0].id;
// Contracts bought on each side in the last minute, from Kalshi's public list of trades. null if there is no list.
function flowOf(j) {
  if (!Array.isArray(j && j.trades)) return null;
  const f = { up: 0, down: 0 };
  for (const x of j.trades) { const side = x.taker_outcome_side ?? x.taker_side, n = parseFloat(x.count_fp ?? x.count); if (n > 0 && !x.is_block_trade) { if (side === "yes") f.up += n; else if (side === "no") f.down += n; } }
  return f;
}
// What gets saved for one strategy in one window: [chance of Up] if it passed, or [chance, side, cost with fee, contracts] if it bet.
function pickOf(x, c) {
  const r = x.run(c), p = r && +r.p.toFixed(4), ask = r && (r.side === "up" ? c.upAsk : r.side === "down" ? c.downAsk : null);
  if (!r || !(p >= 0 && p <= 1)) return null;
  return ask > 0 && ask + fee(ask) < 100 ? [p, r.side, +(ask + fee(ask)).toFixed(2), r.n ?? 1] : [p];
}
const centsOf = (q, up) => (q[1] ? q[3] * (((q[1] === "up") === up ? 100 : 0) - q[2]) : 0);
// How far a strategy's stated chances sit from what happened, in points: the average gap over the five bands of the page's calibration table.
function missOf(list) {
  const bands = [0, 1, 2, 3, 4].map(() => [0, 0, 0]);
  for (const [p, up] of list) { const b = bands[Math.min(4, Math.floor((Math.max(p, 1 - p) - 0.5) * 10 + 1e-9))]; b[0]++; b[1] += Math.max(p, 1 - p); b[2] += (p >= 0.5) === up ? 1 : 0; }
  return list.length ? (100 * bands.reduce((s, b) => s + Math.abs(b[1] - b[2]), 0)) / list.length : null;
}
// One strategy against the champion on the same windows. list: [{close, up, calm, mine, champ}], mine and champ as saved by pickOf.
function duel(list) {
  const n = list.length, bets = [], byDay = {}, byBlock = {}, mood = { calm: [0, 0], jumpy: [0, 0] };
  let mine = 0, champ = 0, sum = 0, squares = 0, contracts = 0;
  for (const x of list) {
    const a = centsOf(x.mine, x.up), b = centsOf(x.champ, x.up), d = a - b, m = mood[x.calm ? "calm" : "jumpy"], { h, day } = et(x.close - 1), block = Math.floor(h / 6);
    mine += a; champ += b; sum += d; squares += d * d; m[0]++; m[1] += d;
    byDay[day] = (byDay[day] || 0) + d; byBlock[block] = (byBlock[block] || 0) + d;
    if (x.mine[1]) { bets.push(a / x.mine[3]); contracts += x.mine[3]; }
  }
  const lead = n ? sum / n : 0, sd = n > 1 ? Math.sqrt((squares - n * lead * lead) / (n - 1)) : 0, s = sumUp(bets), best = (o) => Math.max(0, ...Object.values(o));
  return { windows: n, bets: bets.length, won: s.won, cents: r1(mine), perBet: contracts ? r1(mine / contracts) : null, give: s.give, champCents: r1(champ), lead: r1(lead, 2), z: sd > 0 ? r1(lead / (sd / Math.sqrt(n)), 2) : 0,
    miss: r1(missOf(list.map((x) => [x.mine[0], x.up]))), champMiss: r1(missOf(list.map((x) => [x.champ[0], x.up]))), calm: [mood.calm[0], r1(mood.calm[1])], jumpy: [mood.jumpy[0], r1(mood.jumpy[1])], noBestDay: r1(sum - best(byDay)), noBestBlock: r1(sum - best(byBlock)) };
}
// How many times luck's usual size a lead must be, so that a strategy no better than the champion passes only this often.
function zFor(chance) { let a = 0, b = 10; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (1 - normCdf(m) > chance) a = m; else b = m; } return b; }
// need: the bar for one check. tries: every strategy ever started. A former champion waiting to come back is one known rival, so it has its own, lower bar.
const checksOf = (e) => entrant(e.id)?.checks ?? CHECKS;
const barFor = (e, tries) => { const k = e.checks.length + 1; return zFor(e.back ? LUCK / (k * (k + 1)) : LUCK / (checksOf(e) * Math.max(1, tries))); };
// The decision at a check. s: duel's answer.
function ruling(e, s, need) {
  const special = !!entrant(e.id)?.when, failed = [];
  if (s.windows < LEAST_WINDOWS) failed.push("fewer than " + LEAST_WINDOWS + " windows");
  if (s.bets < LEAST_BETS) failed.push("fewer than " + LEAST_BETS + " bets");
  if (!(s.z >= need)) failed.push("lead within luck");
  if (!(s.perBet > s.give)) failed.push("own profit within luck"); // beating a losing champion by sitting out is not enough
  if (!special && !(s.calm[0] >= LEAST_MOOD && s.jumpy[0] >= LEAST_MOOD && s.calm[1] > 0 && s.jumpy[1] > 0)) failed.push("not ahead in both calm and jumpy markets");
  if (!(s.noBestDay > 0)) failed.push("needs its best day");
  if (!special && !(s.noBestBlock > 0)) failed.push("needs its best 6 hours of the day");
  if (!(s.miss <= s.champMiss)) failed.push("stated chances less accurate");
  if (!failed.length) return { what: "promoted", failed };
  if (!e.back && s.windows >= LEAST_WINDOWS && s.bets >= LEAST_BETS) {
    if (s.z <= -1 && s.miss > s.champMiss) return { what: "retired", failed, why: "clearly worse than the champion on profit and on its stated chances" };
    if (s.perBet + s.give < 0) return { what: "retired", failed, why: "it loses by more than luck explains, so its idea is wrong" };
  }
  if (!e.back && e.checks.length + 1 >= checksOf(e)) return { what: "retired", failed, why: "no proof after " + 7 * checksOf(e) + " days" };
  return { what: "stays", failed };
}
// The list of who is running. next: when the next window opens. Everyone starts there, so nobody is judged on a window seen before.
const running = (st) => st.list.filter((e) => !e.to), champOf = (st) => st.champs[st.champs.length - 1].id, triesOf = (st) => st.list.filter((e) => !e.back).length;
const benchOf = (st) => ENTRANTS.slice(1).filter((x) => !GONE.some((g) => g.ids.includes(x.id)) && !st.list.some((e) => e.id === x.id) && x.id !== champOf(st)).map((x) => x.id);
// John, Dec 31, 2026: the forecast is no better than Kalshi's price, so no more versions of it. Nothing joins from the bench from here on; the list only gets shorter. Those that run finish their trials by the rules they started with.
const BENCH_SHUT = Date.UTC(2026, 11, 31, 20);
function refill(st, next) { if (st.list.length && next >= BENCH_SHUT) return st; for (const id of benchOf(st)) { if (running(st).length >= STABLE) break; st.list.push({ id, from: next, checks: [] }); } return st; }
// Ends the shadows on the cut lists with the last window they took part in, once. Nobody replaces them. true if anything changed.
function trim(st, next) { let any = false; for (const g of GONE) for (const e of running(st)) if (!e.back && g.ids.includes(e.id) && e.from < g.from) { e.to = next; e.why = g.why; any = true; } return any; }
// next: the last window it takes part in. windowsOf: as for the judge. Once the list is back to its size this never does anything again.
function makeRoom(st, t, next, windowsOf) {
  const on = running(st);
  if (t < ROOM_AT || on.length <= STABLE || on.some((e) => !e.back && !e.checks.length && e.from <= ROOM_AT - CHECK_EVERY)) return false;
  const each = on.filter((e) => !e.back && e.checks.length).map((e) => [e, duel(windowsOf(e, Infinity, champOf(st)))]).filter(([, d]) => d.bets).sort((a, b) => a[1].perBet - b[1].perBet || a[1].cents - b[1].cents); // the averages the card shows
  for (const [e] of each.slice(0, on.length - STABLE)) { e.to = next; e.why = ROOM_WHY; }
  return each.length > 0;
}
const newStable = (next) => refill({ champs: [{ id: CHAMPION, from: next }], list: [] }, next);
// Judges everyone whose check is due. windowsOf(e, end): that strategy's windows up to end, or null while some are still unsettled. Returns true if anything changed.
function judge(st, t, next, windowsOf) {
  const tries = triesOf(st), champ = champOf(st), done = [];
  for (const e of running(st)) {
    const end = e.from + (e.checks.length + 1) * CHECK_EVERY;
    if (t < end) continue;
    const list = windowsOf(e, end, champ);
    if (!list) continue;
    const need = r1(barFor(e, tries), 2), s = duel(list), r = ruling(e, s, need);
    done.push({ e, s, r });
    e.checks.push({ at: end, against: champ, tries, need, ...s, what: r.what, failed: r.failed });
  }
  const winners = done.filter((x) => x.r.what === "promoted").sort((a, b) => b.s.z - a.s.z), top = winners.find((x) => !entrant(x.e.id)?.when);
  for (const { e, r } of done) {
    if (r.what === "retired") { e.to = next; e.why = r.why; }
    else if (r.what === "promoted" && entrant(e.id)?.when) e.alongside = e.alongside ?? next; // a specialist runs beside the champion, in its own hours only
  }
  if (top) { // the old champion stays as a shadow, so a new one that fades can be replaced by it
    top.e.to = next; top.e.why = "promoted to champion";
    st.champs.push({ id: top.e.id, from: next });
    st.list.push({ id: champ, from: next, checks: [], back: true });
  }
  if (done.length) refill(st, next);
  return done.length > 0;
}
// For the page's card: how many cents ahead of the champion a strategy would have to be today, over the windows it has had, to reach its bar. It is the
// judge's own test (z at or above need) turned into money. Shown only; the judge never reads it.
function needsOf(list, need) {
  const n = list.length, d = list.map((x) => centsOf(x.mine, x.up) - centsOf(x.champ, x.up)), mean = n ? sumOf(d) / n : 0, sd = n > 1 ? Math.sqrt(sumOf(d.map((v) => (v - mean) ** 2)) / (n - 1)) : 0;
  return sd > 0 ? r1(need * sd * Math.sqrt(n)) : null;
}
// The table for the report: the champion first, then everyone else by profit. bars: with what each one needs, for the page.
function standings(st, t, windowsOf, bars = false) {
  const champ = champOf(st), iso = (x) => new Date(x).toISOString().slice(0, 16) + "Z", tries = triesOf(st);
  const line = (e, s) => ({ id: e.id, name: entrant(e.id)?.name ?? e.id, since: iso(e.from), days: r1((t - e.from) / DAY), windows: s.windows, bets: s.bets, won: s.won, cents: s.cents, perBet: s.perBet, give: s.give });
  const since = st.champs[0].from, own = { id: champ, from: since }, rest = running(st).map((e) => { const list = windowsOf(e, Infinity, champ), s = duel(list), need = r1(barFor(e, tries), 2); return { ...line(e, s), champCents: s.champCents, z: s.z, ...(e.back ? { formerChampion: true } : checksOf(e) !== CHECKS ? { trialDays: 7 * checksOf(e), need: r1(barFor(e, tries), 2) } : {}), ...(e.alongside ? { alongside: iso(e.alongside) } : {}), nextCheck: iso(e.from + (e.checks.length + 1) * CHECK_EVERY), ...(bars ? { need, needs: needsOf(list, need) } : {}) }; });
  const events = [...st.list.flatMap((e) => [{ t: e.from, id: e.id, what: e.back ? "stays on as a shadow" : "started" }, ...(e.to ? [{ t: e.to, id: e.id, what: e.why }] : [])])].filter((x) => x.t !== since).sort((a, b) => b.t - a.t).slice(0, 12).map((x) => ({ ...x, t: iso(x.t) }));
  return { started: iso(since), champion: champ, shadows: rest.length, everTried: tries, leadNeeded: r1(zFor(LUCK / (CHECKS * Math.max(1, tries))), 2), bench: t >= BENCH_SHUT ? [] : benchOf(st), table: [line(own, duel(windowsOf(own, Infinity, champ))), ...rest.sort((a, b) => b.cents - a.cents)], events };
}

// ---------- the anomaly flag at /anomaly: what should wake the improvement agent before its daily run. Written down in John's charter, Dec 30, 2026: a
// strategy's rolling 100-bet result crossing zero in either direction, a feed outage, or a scoring mismatch. It is worked out from what is already saved,
// so it keeps no state, changes nothing and gives the same answer whoever asks.
const ROLL = 100, FLAG_HOURS = 6.5, FLAG_MOST = 24 * 14;
// bets: [window close, made], oldest first. The total of the last 100 at every bet from the 100th on, and each time it went from one side of zero to the other.
function rollOf(bets, since) {
  let sum = 0, side = 0, last = null; const crossed = [];
  bets.forEach(([close, made], i) => {
    sum += made; if (i >= ROLL) sum -= bets[i - ROLL][1];
    if (i < ROLL - 1) return;
    last = r1(sum, 2); const now = last > 0 ? 1 : last < 0 ? -1 : side; // exactly zero is still the side it came from
    if (side && now !== side && close > since) crossed.push({ close, now: now > 0 ? "above zero" : "below zero", last100: last });
    side = now;
  });
  return { bets: bets.length, last100: last, crossed };
}
// d.rows: saved windows. d.list: settled ones with Kalshi's minutes, oldest first. d.picks: what the tournament's strategies did. d.st: who is running.
function anomalyOf(d, t, hours) {
  const since = t - hours * 60 * MIN, at = (c) => new Date(c).toISOString().slice(0, 16) + "Z", rows = d.rows.filter((r) => r.ver === VER).sort((a, b) => a.close - b.close), done = rows.filter((r) => r.result), last = rows[rows.length - 1], why = [];
  const line = (id, name, unit, bets) => ({ id, name, unit, ...rollOf(bets, since) }), all = [];
  all.push(line("edge3", "3¢ rule, the board's bet", "cents", done.filter((r) => r.pick).map((r) => [r.close, r.pnl])));
  const b5 = done.filter((r) => r.close - WINDOW >= FORWARD_FROM).map((r) => [r, betAt(r.pUp, r.upAsk, r.downAsk, FORWARD_EDGE)]).filter(([, b]) => b).slice(0, FORWARD_GOAL);
  all.push(line("edge5", "5¢ edge, forward record", "cents", b5.map(([r, b]) => [r.close, (b.side === r.result ? 100 : 0) - b.cost])));
  all.push(line("bot", "The demo bot's rule", "dollars at $100 a bet", d.list.map(([r, m]) => [r.close, RUNNERS[0].run(r, m)]).filter(([, v]) => v)));
  const counted = d.list.filter(([r]) => r.close - WINDOW >= RUN_FROM && r.close - WINDOW < RUN_TO), rest = RUNNERS.find((x) => x.id === "rest");
  all.push(line("rest", rest.name, "dollars at $100 a bet", counted.map(([r, m]) => [r.close, rest.run(r, m)]).filter(([, v]) => v)));
  const bids = []; bidRecord(d.list, (close, made) => bids.push([close, made])); all.push(line("bid", "Bidding 1¢ under", "cents", bids));
  const sures = []; sureRecord(d.list.map(([r, m]) => ({ close: r.close, result: r.result, calm: calmAt(r), m: m ? m[SURE_MINUTE - 1] : undefined })), t, (close, made) => sures.push([close, made])); all.push(line("sure", "Near-certain favorite", "cents", sures));
  if (d.st) for (const e of running(d.st)) all.push(line(e.id, entrant(e.id)?.name ?? e.id, "cents", done.filter((r) => r.close - WINDOW >= e.from && d.picks.get(r.close)?.[e.id]?.[1]).map((r) => [r.close, centsOf(d.picks.get(r.close)[e.id], r.result === "up")])));
  const crossings = all.flatMap(({ id, name, unit, crossed }) => crossed.map((c) => ({ id, name, unit, ...c, close: at(c.close) }))).sort((a, b) => (a.close < b.close ? -1 : 1));
  for (const id of new Set(crossings.map((c) => c.id))) { const l = crossings.filter((c) => c.id === id), c = l[l.length - 1]; why.push("crossing: " + c.name + ", last 100 bets now " + c.now + " (" + (c.last100 > 0 ? "+" : "") + c.last100 + " " + c.unit + (l.length > 1 ? ", " + l.length + " crossings" : "") + ")"); }
  // the feed
  const saved = new Set(rows.map((r) => r.close)), gone = []; for (let c = rows.length ? Math.max(rows[0].close, Math.ceil(since / WINDOW) * WINDOW) : Infinity; c < (last ? last.close : 0); c += WINDOW) if (!saved.has(c)) gone.push(at(c));
  const quiet = last ? r1((t - last.loggedAt) / MIN) : null, stuck = rows.filter((r) => !r.result && r.close < t - 60 * MIN && r.close > t - GIVE_UP - DAY).map((r) => at(r.close)), noLook = rows.filter((r) => r.close > since && r.close < t && (r.looks || []).length < LOOKS.length).map((r) => at(r.close)), own = d.own.length ? Math.round((t - d.own[d.own.length - 1][0]) / 1000) : null;
  const noMinutes = counted.filter(([r, m]) => !m && r.close < t - 3 * 60 * MIN && r.close > since - 3 * 60 * MIN).map(([r]) => at(r.close));
  if (quiet == null || quiet > 20) why.push("feed: nothing logged for " + quiet + " minutes");
  if (gone.length) why.push("feed: " + gone.length + " windows never logged, first " + gone[0]);
  if (stuck.length) why.push("feed: " + stuck.length + " windows still without a result an hour after they closed, first " + stuck[0]);
  if (noLook.length) why.push("feed: " + noLook.length + " windows lack a later look, first " + noLook[0]);
  if (own == null || own > 300) why.push("feed: the board's own minute prices are " + own + " seconds old");
  if (noMinutes.length) why.push("feed: " + noMinutes.length + " windows still without Kalshi's minute prices after 3 hours, first " + noMinutes[0]);
  // the scoring: the audit's checks on every saved window, and the tournament's own copy of the 3 cent rule against the board's bet
  const checks = auditOf(d.rows, t).checks, wrong = Object.entries(checks).filter(([, x]) => x.wrong).map(([k, x]) => ({ check: k, wrong: x.wrong, which: (x.which || []).slice(0, 5) }));
  const both = rows.filter((r) => d.picks.get(r.close)?.edge3), off = both.filter((r) => { const q = d.picks.get(r.close).edge3; return (q[1] ?? null) !== (r.pick ?? null) || (q[1] && Math.abs(q[2] - r.cost) > 0.011); });
  if (off.length) wrong.push({ check: "the tournament's copy of the 3 cent rule is the board's bet", wrong: off.length, which: off.slice(0, 5).map((r) => at(r.close)) });
  for (const x of wrong) why.push("scoring: " + x.wrong + " wrong in \"" + x.check + "\", first " + x.which[0]);
  return { flag: why.length > 0, why, at: at(t), since: at(since), hours, rule: "Flag when, since that time, a strategy's last 100 bets went from one side of zero to the other or the feed failed, or when any saved window fails a scoring check. Paper only.",
    crossings: crossings.slice(-20), feed: { minutesSinceLogged: quiet, neverLogged: gone.length, noResultAfterAnHour: stuck.length, missingALook: noLook.length, ownPriceSecondsOld: own, noMinutesAfter3Hours: noMinutes.length }, scoring: { windows: rows.length, checks: Object.keys(checks).length + 1, compared: both.length, wrong },
    rolling: all.map(({ id, unit, bets, last100 }) => ({ id, bets, last100, unit })) };
}

// ---------- who moves first. Twice a window, the last 2.5 minutes of trades on four exchanges and on Kalshi are put on one clock, second by
// second, and compared at every delay from 10 seconds before to 10 after. Only a measurement: it is saved on its own and nothing bets on it.
// It stops after LEAD_GOAL readings. Leads under a second can't be seen this way; a robot working in seconds couldn't use them either.
const LEAD_AT = [440, 640], LEAD_GRACE = 15, LEAD_SECS = 150, LAGS = 10, LEAD_GOAL = 1000;
const LEAD_PAIRS = [["coinbase", "binance"], ["coinbase", "kraken"], ["coinbase", "bitstamp"], ["binance", "kraken"], ["binance", "bitstamp"], ["coinbase", "kalshi"], ["binance", "kalshi"], ["kraken", "kalshi"], ["bitstamp", "kalshi"]];
// Where each list of trades is, from a time in seconds, and how to read it as [time in ms, price], oldest first.
const TAPES = {
  coinbase: [(b) => b.COINBASE_BASE + "/products/BTC-USD/trades?limit=1000", (j) => j.map((x) => [Date.parse(x.time), +x.price]).reverse()],
  kraken: [(b, from) => b.KRAKEN_BASE + "/0/public/Trades?pair=XBTUSD&since=" + from, (j) => Object.values(j.result).find(Array.isArray).map((x) => [x[2] * 1000, +x[0]])],
  bitstamp: [(b) => b.BITSTAMP_BASE + "/api/v2/transactions/btcusd/?time=hour", (j) => j.map((x) => [+x.date * 1000, +x.price]).reverse()],
  binance: [(b, from) => b.BINANCE_BASE + "/api/v3/klines?symbol=BTCUSDT&interval=1s&limit=300&startTime=" + from * 1000, (j) => j.map((x) => [+x[6], +x[4]])],
  kalshi: [(b, from, ticker) => b.KALSHI_BASE + "/markets/trades?ticker=" + ticker + "&min_ts=" + (from + 50) + "&limit=1000", (j) => j.trades.filter((x) => !x.is_block_trade).map((x) => [Date.parse(x.created_time), 100 * parseFloat(x.yes_price_dollars)]).reverse()],
};
// One list of trades, or the reason there is none. Kalshi's comes newest first in pages of 1,000, which can be under a minute, so up to 6 are read.
async function tapeOf(url, read, pages) {
  let out = [], cursor = "";
  for (let i = 0; i < pages; i++) {
    const a = await ask(url + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "")); if (!a.ok) return out.length ? out : a.err;
    try { const j = JSON.parse(a.body); out = [...read(j), ...out]; cursor = j.cursor; } catch { return out.length ? out : "not in the expected form"; }
    if (!cursor) break;
  }
  return out;
}
// The move in each second: in hundredths of a percent, or in cents for Kalshi. null until the list has begun.
function movesOf(list, from, cents) {
  const a = list.filter((x) => x[0] > 0 && x[1] > 0).sort((x, y) => x[0] - y[0]), out = []; let i = 0, p = null, was = null;
  for (let s = -1; s < LEAD_SECS; s++) { while (i < a.length && a[i][0] < from + (s + 1) * 1000) p = a[i++][1]; if (s >= 0) out.push(p == null || was == null ? null : cents ? p - was : 1e4 * Math.log(p / was)); was = p; }
  return out;
}
// How well b's move matches a's move k seconds earlier, for k from -LAGS to LAGS. Over zero seconds: a went first. null if either stood still.
function matchAt(a, b) {
  const size = (x) => Math.sqrt(x.reduce((q, v) => q + (v || 0) ** 2, 0)), n = size(a) * size(b), seen = (x) => x.filter((v) => v != null).length;
  if (!(n > 0) || seen(a) < 60 || seen(b) < 60) return null;
  return Array.from({ length: 2 * LAGS + 1 }, (_, j) => { let q = 0; for (let s = 0; s < a.length; s++) { const y = b[s + j - LAGS]; if (a[s] != null && y != null) q += a[s] * y; } return Math.round((1e4 * q) / n) / 1e4; });
}
function leadOf(tapes, from) {
  const m = Object.fromEntries(Object.entries(tapes).map(([k, l]) => [k, l && movesOf(l, from, k === "kalshi")])), c = {};
  for (const [a, b] of LEAD_PAIRS) { const r = m[a] && m[b] && matchAt(m[a], m[b]); if (r) c[a + ">" + b] = r; }
  return { moved: Object.fromEntries(Object.entries(m).map(([k, l]) => [k, l ? l.filter((v) => v).length : null])), c };
}
// Every reading counts the same. after: the match when b comes 1 to 5 seconds later. before: when it comes 1 to 5 seconds earlier.
function leadReport(rows) {
  const near = (c, sign) => [1, 2, 3, 4, 5].reduce((q, k) => q + c[LAGS + sign * k], 0);
  const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length, pairs = {};
  for (const [a, b] of LEAD_PAIRS) {
    const l = rows.map((r) => r.c[a + ">" + b]).filter(Boolean); if (!l.length) continue;
    const curve = l[0].map((_, i) => mean(l.map((c) => c[i]))), gap = l.map((c) => near(c, 1) - near(c, -1)), g = mean(gap), sd = Math.sqrt(gap.reduce((q, x) => q + (x - g) ** 2, 0) / Math.max(1, l.length - 1) / l.length), mid = curve.slice(LAGS - 5, LAGS + 6).map((x) => Math.max(0, x)), all = mid.reduce((x, y) => x + y, 0);
    pairs[a + ">" + b] = { readings: l.length, best: curve.indexOf(Math.max(...curve)) - LAGS, center: all > 0 ? +(mid.reduce((q, x, i) => q + x * (i - 5), 0) / all).toFixed(2) : null, same: +curve[LAGS].toFixed(3), after: +near(curve, 1).toFixed(3), before: +near(curve, -1).toFixed(3), t: sd > 0 ? +(g / sd).toFixed(1) : null, curve: curve.map((x) => +x.toFixed(3)) };
  }
  return pairs;
}

// Every saved window as one short line, for studies. Empty where a number is missing.
const CSV_ROW = ["close", "ver", "result", "target", "final", "loggedAt", "spot", "move", "moveNew", "pUp", "pNew", "upAsk", "downAsk", "upSize", "downSize"], CSV_LOOK = ["spot", "pUp", "pNew", "upAsk", "downAsk"];
function csvOf(rows) {
  const cell = (v) => (v == null || typeof v === "object" ? "" : String(v).replace(/[,\n\r]/g, " "));
  const at = (r, s) => (r.looks || []).find((x) => x.s === s) || {}; // the typical move at each look comes last, so older columns keep their places
  return [[...CSV_ROW, ...LOOKS.flatMap((s) => CSV_LOOK.map((k) => k + s)), ...LOOKS.map((s) => "move" + s)].join(","), ...rows.map((r) => [...CSV_ROW.map((k) => cell(r[k])), ...LOOKS.flatMap((s) => CSV_LOOK.map((k) => cell(at(r, s)[k]))), ...LOOKS.map((s) => cell(at(r, s).move))].join(","))].join("\n") + "\n";
}

// ---------- the oil, gas and metals test (forward record E): how much could really have been bought
// At the end of minute 8 the order books of the eight markets are saved, 10 prices deep on each side, and each paper order gets only what was for sale.
// Nothing here bets, and no other test reads it. The rule and the pass mark: bitcoin-board/forward-records.md in the project.
const METALS = { WTI: "KXWTI15M", Brent: "KXBRENT15M", gas: "KXNATGAS15M", gold: "KXGOLD15M", silver: "KXSILVER15M", copper: "KXCOPPER15M", platinum: "KXPLATINUM15M", palladium: "KXPALLADIUM15M" };
const DEEP_LEVELS = 10, DEEP_AT = 480, DEEP_GRACE = 20, DEEP_FROM = Date.UTC(2027, 0, 1, 5), DEEP_TO = Date.UTC(2027, 2, 16, 4), DEEP_ORDER = 100; // seconds into the window; the first and last moment a counted window may open; dollars an order
const NY_CLOSE = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "2-digit", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const metalTicker = (series, close) => { const p = Object.fromEntries(NY_CLOSE.formatToParts(close).map((x) => [x.type, x.value])); return series + "-" + p.year + p.month.toUpperCase() + p.day + p.hour + p.minute + "-" + p.minute; };
const finer = (p) => 7 * (p / 100) * (1 - p / 100); // the fee in cents a contract on an order of this size
// All levels on offer for each side, cheapest first: a seller of Up at 97 is a buyer of Down at 3.
function deepSides(j) {
  const lv = (a) => (a || []).map(([p, n]) => [Math.round(1000 - parseFloat(p) * 1000) / 10, Math.round(parseFloat(n) * 100) / 100]).filter(([p, n]) => p > 0 && p < 100 && n > 0).sort((x, y) => x[0] - y[0]).slice(0, DEEP_LEVELS);
  return { up: lv(j.orderbook_fp?.no_dollars), down: lv(j.orderbook_fp?.yes_dollars) };
}
const metalBet = (b) => { const u = b?.up?.[0]?.[0], d = b?.down?.[0]?.[0]; if (!u || !d || u === d) return null; const side = u > d ? "up" : "down", ask = Math.max(u, d); return ask >= SURE_LEAST && ask < 100 ? { side, ask, levels: b[side] } : null; };
// What an order gets, in whole contracts, fee included: at the asking price only (room = 0), or at prices up to that many cents above it.
function fillOf(levels, dollars, room) {
  let left = dollars * 100, n = 0, cost = 0;
  for (const [p, size] of levels) {
    if (p > levels[0][0] + room + 1e-6) break;
    const each = p + finer(p), k = Math.min(Math.floor(size + 1e-6), Math.floor(left / each + 1e-6));
    n += k; cost += k * each; left -= k * each;
  }
  return { n, cost };
}
// Profit per contract bought, with its 95% range: the larger of the one from the results, each New York day as a block, and the one the prices imply.
function perContract(list) {
  const N = list.reduce((s, x) => s + x.n, 0); if (!N) return { orders: 0, contracts: 0 };
  const pay = (x) => (x.won ? 100 * x.n : 0) - x.cost, r = list.reduce((s, x) => s + pay(x), 0) / N, days = {};
  for (const x of list) days[x.day] = (days[x.day] || 0) + pay(x) - r * x.n;
  const k = Object.keys(days).length, a = k > 1 ? 1.96 * Math.sqrt((Object.values(days).reduce((s, e) => s + e * e, 0) * k) / (k - 1)) / N : null, b = 1.96 * Math.sqrt(list.reduce((s, x) => s + x.n * x.n * x.ask * (100 - x.ask), 0)) / N;
  return { orders: list.length, days: k, contracts: N, lost: list.filter((x) => !x.won).length, lossesItsPricesImply: r1(list.reduce((s, x) => s + (100 - x.ask) / 100, 0)), dollars: r1((r * N) / 100, 2), centsAContract: r1(r, 2), give: r1(Math.max(a || 0, b), 2) };
}
// What the report needs from one saved window: how many books were read, and the paper orders.
const metalWindow = (w) => ({ close: w.close, late: w.late, read: Object.values(w.books).filter((b) => b && b.up).length, bets: Object.entries(w.books).map(([k, b]) => ({ k, b: metalBet(b), res: w.results[k] })).filter((x) => x.b) });
function metalsReport(windows, t) {
  const nyDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }), mid = (l) => (l.length ? [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)] : null);
  const of = (list) => {
    const bets = list.flatMap((w) => w.bets.map((x) => ({ ...x, day: nyDay.format(w.close - WINDOW) }))), done = bets.filter((x) => x.res === "yes" || x.res === "no");
    const line = (room, l = done) => perContract(l.map((x) => ({ ...fillOf(x.b.levels, DEEP_ORDER, room), won: (x.res === "yes") === (x.b.side === "up"), ask: x.b.ask, day: x.day })).filter((x) => x.n > 0));
    const size = (x, room) => x.b.levels.filter(([p]) => p <= x.b.ask + room + 1e-6).reduce((s, [, n]) => s + Math.floor(n + 1e-6), 0), share = (f) => (bets.length ? Math.round((100 * bets.filter(f).length) / bets.length) : null), full = (x) => Math.floor((DEEP_ORDER * 100) / (x.b.ask + finer(x.b.ask)));
    return { windows: list.length, booksRead: list.reduce((s, w) => s + w.read, 0), latestSecondsAfterTheMark: list.length ? r1(Math.max(...list.map((w) => w.late))) : null, bets: bets.length, settled: done.length,
      atTheAskingPrice: line(0), upToHalfACentMore: line(0.5), upToOneCentMore: line(1),
      forSale: { typicalAtTheAskingPrice: mid(bets.map((x) => size(x, 0))), typicalWithinOneCent: mid(bets.map((x) => size(x, 1))), percentWithAFull100DollarsAtTheAskingPrice: share((x) => size(x, 0) >= full(x)), percentWithinOneCent: share((x) => size(x, 1) >= full(x)) },
      markets: Object.fromEntries(Object.keys(METALS).map((k) => { const l = bets.filter((x) => x.k === k), r = line(0, l.filter((x) => done.includes(x))); return [k, { bets: l.length, lost: r.lost ?? 0, typicalAtTheAskingPrice: mid(l.map((x) => size(x, 0))), typicalWithinOneCent: mid(l.map((x) => size(x, 1))), centsAContract: r.centsAContract ?? null }]; })) };
  };
  const counted = windows.filter((w) => w.close - WINDOW >= DEEP_FROM && w.close - WINDOW < DEEP_TO);
  return { about: "Paper only. Oil, gas and metals: at the end of minute 8, buy the side that costs more if it asks 95 cents or more, $" + DEEP_ORDER + " an order, and only what the saved order book had for sale. Cents a contract bought, after the fee. No verdict before the goal; the pass mark is in forward-records.md.", at: new Date(t).toISOString(), countsWindowsFrom: new Date(DEEP_FROM).toISOString(), counted: of(counted), beforeTheStart: of(windows.filter((w) => w.close - WINDOW < DEEP_FROM)) };
}

export class BoardLog extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS rows (id TEXT PRIMARY KEY, close INTEGER NOT NULL, open INTEGER NOT NULL, tries INTEGER NOT NULL, retry INTEGER NOT NULL, data TEXT NOT NULL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS by_close ON rows (close)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS still_open ON rows (retry) WHERE open = 1");
    this.sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS picks (close INTEGER PRIMARY KEY, data TEXT NOT NULL)"); // what each strategy in the tournament said and bet in each window
    if (this.meta("since") != null && this.meta("ver") !== VER) { // new math: start a fresh count, and keep every old row
      this.meta("ver", VER);
      this.meta("since", this.now());
      this.meta("missed", 0);
      this.meta("lastMiss", null);
      this.changed();
      this.kick = true;
    }
  }
  now() { return Date.now(); }
  meta(k, v) {
    if (v === undefined) { const r = this.sql.exec("SELECT v FROM meta WHERE k = ?", k).toArray()[0]; return r ? JSON.parse(r.v) : null; }
    this.sql.exec("INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)", k, JSON.stringify(v));
  }
  // row: the scorecard row that was added or updated, if any
  changed(row) {
    const v = (this.meta("v") || 0) + 1;
    this.meta("v", v);
    if (row && this.kept) { this.kept.set(row.id, { v, row }); if (this.kept.size > MOST) this.kept.delete(this.kept.keys().next().value); }
  }

  // Makes sure the alarm clock is running. The page and a timer both call this, so it restarts if it ever stops.
  async wake() {
    const t = this.now();
    if (this.meta("since") == null) {
      const close = closeOf(t);
      this.meta("since", t);
      this.meta("ver", VER);
      this.meta("seen", t <= close - SNAP_BEFORE * 1000 ? close - WINDOW : close); // the last window already dealt with
      this.changed();
    }
    const at = await this.ctx.storage.getAlarm();
    if ((this.kick || at == null || at < t - MIN) && !this.busy) await this.ctx.storage.setAlarm(t + 50);
  }

  // The saved count of missed windows has always included the hours Kalshi is closed. It stays as it is; here those are taken out and told apart.
  // A Thursday on which a window was logged in those hours counts as open, so a real miss can't hide there.
  gaps() {
    const stored = this.meta("missed") || 0, since = this.meta("since"), seen = this.meta("seen");
    if (!stored || since == null || seen == null) return { missed: stored, shut: 0 };
    if (this.shutSeen !== seen) {
      const by = {};
      for (const c of shutBetween(since, seen)) (by[Math.floor(c / 864e5)] ??= []).push(c);
      this.shut = Object.values(by).reduce((n, l) => n + (this.sql.exec("SELECT COUNT(*) AS n FROM rows WHERE close >= ? AND close <= ?", l[0], l[l.length - 1]).toArray()[0].n ? 0 : l.length), 0);
      this.shutSeen = seen;
    }
    return { missed: Math.max(0, stored - this.shut), shut: Math.min(stored, this.shut) };
  }

  // What the page shows. If nothing changed since version v, the rows are left out. With part, only the rows changed since v are sent.
  // Rows are read from storage once and then kept in memory, so many pages or requests cannot use up the daily limit on reads.
  async read(v, part) {
    await this.wake();
    const version = this.meta("v") || 0;
    const gaps = this.gaps(), out = { v: version, since: this.meta("since"), ...gaps, lastMiss: gaps.missed ? this.meta("lastMiss") : null, basis: basisOf(this.meta("basis"), this.now()), next: await this.ctx.storage.getAlarm() };
    if (v !== version) {
      this.load(version);
      out.part = !!part && v >= this.keptFrom && v < version;
      out.rows = [...this.kept.values()].filter((x) => !out.part || x.v > v).map((x) => x.row);
      out.marks = this.marks();
    }
    return out;
  }

  load(version) {
    if (this.kept) return;
    this.kept = new Map(this.sql.exec("SELECT data FROM rows ORDER BY close DESC LIMIT " + MOST).toArray().reverse().map((r) => { const row = JSON.parse(r.data); return [row.id, { v: version, row }]; }));
    this.keptFrom = version;
  }

  // Every look that was taken late, with Kalshi's own asking prices at that moment: [close, seconds in, up, down]. null until the saved minutes have them.
  marks() {
    this.load(this.meta("v") || 0);
    this.seenMinutes ??= new Map();
    const list = [...this.kept.values()].map((x) => x.row).filter((r) => r.ver === VER).flatMap((r) => [...(lateBy(r) > TARDY ? [SNAP_AFTER] : []), ...(r.looks || []).filter((l) => lateBy(r, l) > TARDY).map((l) => l.s)].map((s) => [r.close, s]));
    return list.map(([close, s]) => {
      if (!this.seenMinutes.has(close)) { let x = null; try { x = this.sql.exec("SELECT data FROM minutes WHERE close = ? AND data IS NOT NULL", close).toArray()[0]; } catch {} if (x) this.seenMinutes.set(close, JSON.parse(x.data)); }
      const m = this.seenMinutes.get(close)?.[s / 60 - 1]; return [close, s, m ? m[2] : null, m ? Math.round((100 - m[5]) * 10) / 10 : null];
    });
  }

  // A short report worked out from every saved row, so the board can be checked without reading them all.
  async audit() { const { rows } = await this.read(-1); return auditOf(rows, this.now()); }
  async report() {
    const { rows, since, missed, shut, lastMiss } = await this.read(-1);
    const out = reportOn(rows, { t: this.now(), since, missed, shut, lastMiss, own: this.meta("own") || [] });
    try { out.late = lateReport(rows, this.marks()); } catch {}
    try { const { counted: { markets, ...m }, countsWindowsFrom } = this.metalsNow(); out.metals = { rule: "Oil, gas and metals (forward record E), real order books: 95 cents or more at the end of minute 8, $100 an order. The full report is at /metals. No verdict before 4,600 bets or Mar 15, 2027.", countsWindowsFrom, ...m }; } catch {}
    try { const st = this.meta("stable"); out.tournament = st ? standings(st, this.now(), (e, end, champ) => this.windowsOf(e, end, champ)) : null; } catch (e) { out.tournament = { error: String((e && e.message) || e).slice(0, 120) }; }
    return out;
  }

  // The whole tournament: every idea with its reason, every check ever made, and what each strategy did in the last few windows.
  async tournament(last) {
    await this.wake();
    this.load(this.meta("v") || 0);
    const st = this.meta("stable");
    if (!st) return { started: null };
    const status = (id) => (champOf(st) === id ? "champion" : running(st).some((e) => e.id === id) ? "running" : st.list.some((e) => e.id === id) ? "retired" : "bench"), picks = this.picks(), results = new Map([...this.kept.values()].map((x) => [x.row.close, x.row.result]));
    return { ...standings(st, this.now(), (e, end, champ) => this.windowsOf(e, end, champ), true), champions: st.champs, history: st.list, cap: { shadows: CAP, here: STABLE, outside: OUTSIDE, ...(running(st).length > STABLE ? { note: running(st).length + OUTSIDE + " strategies run for now, one over the limit of 12. Four of them run outside this table. After the checks on Jan 4 the one with the lowest average a bet here leaves, unless a check retires one first." } : {}) }, sure: this.sure(true), left: st.list.filter((e) => e.to).map((e) => ({ id: e.id, name: entrant(e.id)?.name ?? e.id, until: new Date(e.to).toISOString().slice(0, 16) + "Z", why: e.why, record: e.record ?? "its last window has not settled yet" })), ideas: ENTRANTS.map(({ id, name, family, at, past, why }) => ({ id, name, family, status: status(id), secondsIn: at, backtestCentsPerBet: past, why })),
      lastWindows: last ? [...picks].slice(-last).map(([close, q]) => ({ close, result: results.get(close) ?? null, q })) : [] };
  }
  // What every strategy did, by window, oldest first. Read from storage once and then kept in memory.
  picks() {
    this.seenPicks ??= new Map(this.sql.exec("SELECT close, data FROM picks ORDER BY close DESC LIMIT " + MOST).toArray().reverse().map((r) => [r.close, JSON.parse(r.data)]));
    return this.seenPicks;
  }
  // Runs the tournament's strategies that act at this moment, on exactly what the board just saw, and saves what they said. It comes after
  // the board has saved its own row, and it can never throw. What is saved is never changed afterwards.
  async shade(row, s, seen) {
    try {
      const open = row.close - WINDOW, st = this.meta("stable") ?? newStable(row.close);
      const had = st.list.length;
      if (refill(st, row.close).list.length > had || this.meta("stable") == null) this.meta("stable", st); // the first window to count is the next one
      const ids = [...new Set([champOf(st), ...running(st).filter((e) => e.from <= open).map((e) => e.id)])].map(entrant).filter((x) => x && x.at === s);
      if (st.champs[0].from > open || !ids.length) return;
      const before = new Map(this.sql.exec("SELECT data FROM rows WHERE close >= ? AND close < ?", row.close - 4 * WINDOW, row.close).toArray().map((r) => { const x = JSON.parse(r.data); return [x.close, x.target]; }));
      const both = { close: row.close, target: row.target, targets: [row.target, ...[1, 2, 3, 4].map((i) => before.get(row.close - i * WINDOW) ?? null)] }, c = { ...seen, ...both, first: { ...row, ...both } };
      if (ids.some((x) => x.flow)) { const a = await get("trades/" + row.ticker + "/" + Math.floor(this.now() / 1000 - 60), this.env); try { c.flow = a.ok ? flowOf(JSON.parse(a.body)) : null; } catch { c.flow = null; } }
      const old = this.sql.exec("SELECT data FROM picks WHERE close = ?", row.close).toArray()[0], q = old ? JSON.parse(old.data) : {};
      if (ids.some((x) => x.hour)) { c.push = pushOf(this.meta("own") || [], open); if (c.push != null) q.$push ??= +c.push.toFixed(1); }
      if (c.flow) q.$flow ??= [Math.round(c.flow.up), Math.round(c.flow.down)]; // contracts bought on each side in the last minute, kept so the order-flow idea can be checked
      for (const x of ids) { if (q[x.id]) continue; try { const r = x.when && !x.when(c) ? null : pickOf(x, c); if (r) q[x.id] = r; } catch {} }
      this.sql.exec("INSERT OR REPLACE INTO picks (close, data) VALUES (?, ?)", row.close, JSON.stringify(q));
      const all = this.picks();
      all.set(row.close, q);
      if (all.size > MOST) all.delete(all.keys().next().value);
    } catch {}
  }
  // Takes a reading of who moves first when one is due, and says when the next one is. A feed that fails is left out of that reading.
  async leadDue() {
    const t = this.now(), close = closeOf(t), open = close - WINDOW;
    this.sql.exec("CREATE TABLE IF NOT EXISTS lead (t INTEGER PRIMARY KEY, data TEXT NOT NULL)");
    this.leadCount ??= this.sql.exec("SELECT COUNT(*) AS n FROM lead").toArray()[0].n;
    if (this.leadCount >= LEAD_GOAL) return Infinity;
    for (const s of LEAD_AT) {
      const at = open + s * 1000;
      if (t < at) return at;
      if (t > at + LEAD_GRACE * 1000 || this.leadLast >= at) continue;
      this.leadLast = at;
      const rec = this.sql.exec("SELECT data FROM rows WHERE close = ?", close).toArray()[0], ticker = rec && JSON.parse(rec.data).ticker, from = Math.floor(t / 1000) - 3 - LEAD_SECS;
      const b = Object.fromEntries(Object.keys(BASES).map((k) => [k, String((this.env && this.env[k]) || BASES[k]).replace(/\/+$/, "")]));
      const tapes = Object.fromEntries(await Promise.all(Object.entries(TAPES).map(async ([k, [url, read]]) => { if (k === "kalshi" && !TICKER.test(ticker || "")) return [k, "no market yet"]; if (k === "binance" && this.env && this.env.KALSHI_BASE && !this.env.BINANCE_BASE) return [k, "off in tests"]; try { return [k, await tapeOf(url(b, from - 60, ticker), read, k === "kalshi" ? 6 : 1)]; } catch (e) { return [k, String((e && e.message) || e).slice(0, 60)]; } })));
      const why = Object.fromEntries(Object.entries(tapes).filter(([, l]) => !Array.isArray(l))); for (const k in why) tapes[k] = null;
      this.sql.exec("INSERT OR IGNORE INTO lead (t, data) VALUES (?, ?)", at, JSON.stringify({ ...leadOf(tapes, from * 1000), ...(Object.keys(why).length ? { why } : {}) }));
      this.leadCount++;
    }
    const now = this.now(), start = closeOf(now) - WINDOW;
    for (const s of LEAD_AT) if (start + s * 1000 > now) return start + s * 1000;
    return start + WINDOW + LEAD_AT[0] * 1000;
  }
  // since: only windows that close after this time, in ms. Read straight from storage, so it isn't limited to what the page keeps.
  // Kalshi's order book at each look: the 5 best prices on each side. It has a table of its own, so the saved windows stay exactly as they
  // were, and nothing reads it to decide a bet. What is saved is never changed afterwards, and it can never throw.
  saveBook(close, s, o) {
    try {
      if (!o || o.close !== close || !o.book) return;
      this.sql.exec("CREATE TABLE IF NOT EXISTS books (close INTEGER NOT NULL, s INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (close, s))");
      this.sql.exec("INSERT OR IGNORE INTO books (close, s, data) VALUES (?, ?, ?)", close, s, JSON.stringify({ t: o.t, up: o.book.up, down: o.book.down }));
    } catch {}
  }
  // The eight order books at the end of minute 8, and later how those windows settled. A table of its own; the books are never changed once saved.
  deepTable() { if (!this.deepMade) { this.sql.exec("CREATE TABLE IF NOT EXISTS deep (close INTEGER PRIMARY KEY, done INTEGER NOT NULL, tries INTEGER NOT NULL, retry INTEGER NOT NULL, late REAL NOT NULL, books TEXT NOT NULL, results TEXT NOT NULL)"); this.deepMade = true; } }
  async deepDue() {
    const t = this.now(), close = closeOf(t), at = close - WINDOW + DEEP_AT * 1000;
    if (t < at) return at;
    if (at - DEEP_AT * 1000 >= DEEP_TO) return Infinity;
    if (t <= at + DEEP_GRACE * 1000 && this.deepLast !== close) {
      this.deepLast = close; this.deepTable();
      const got = await Promise.all(Object.entries(METALS).map(async ([k, s]) => { const a = await ask(upstream("deep/" + metalTicker(s, close), this.env)[0]); try { return [k, a.ok ? deepSides(JSON.parse(a.body)) : { why: a.err }]; } catch { return [k, { why: "not readable" }]; } }));
      if (got.some(([, b]) => b.up)) this.sql.exec("INSERT OR IGNORE INTO deep (close, done, tries, retry, late, books, results) VALUES (?, 0, 0, ?, ?, ?, '{}')", close, close + 20e3, (this.now() - at) / 1000, JSON.stringify(Object.fromEntries(got)));
    }
    return close + DEEP_AT * 1000;
  }
  // How the windows with a bet settled, one window at a time. It sets no alarm.
  async deepSettle() {
    this.deepTable();
    const w = this.sql.exec("SELECT close, tries, books, results FROM deep WHERE done = 0 AND retry <= ? ORDER BY retry LIMIT 1", this.now()).toArray()[0]; if (!w) return;
    const books = JSON.parse(w.books), results = JSON.parse(w.results), want = Object.keys(METALS).filter((k) => metalBet(books[k]) && !results[k]);
    await Promise.all(want.map(async (k) => { const a = await ask(upstream("ended/" + metalTicker(METALS[k], w.close), this.env)[0]); try { const r = a.ok && JSON.parse(a.body).market.result; if (r === "yes" || r === "no") results[k] = r; } catch {} }));
    const left = want.some((k) => !results[k]);
    this.sql.exec("UPDATE deep SET done = ?, tries = tries + 1, retry = ?, results = ? WHERE close = ?", left && w.tries < 60 ? 0 : 1, this.now() + (w.tries < 5 ? MIN : 30 * MIN), JSON.stringify(results), w.close);
  }
  deepRows(since) { this.deepTable(); return this.sql.exec("SELECT close, late, books, results FROM deep WHERE close > ? ORDER BY close", since).toArray().map((r) => ({ close: r.close, late: r.late, books: JSON.parse(r.books), results: JSON.parse(r.results) })); }
  // Finished windows are read from storage once and then kept in memory, without the side that isn't bought.
  metalsNow() {
    this.deepTable(); this.metalKept ??= new Map();
    for (const r of this.sql.exec("SELECT close, done, late, books, results FROM deep WHERE close > ? ORDER BY close", this.metalTo || 0).toArray()) { this.metalKept.set(r.close, metalWindow({ close: r.close, late: r.late, books: JSON.parse(r.books), results: JSON.parse(r.results) })); this.metalOpen ??= null; if (!r.done && this.metalOpen == null) this.metalOpen = r.close; }
    this.metalTo = this.metalOpen == null ? Math.max(this.metalTo || 0, ...this.metalKept.keys()) : this.metalOpen - 1; this.metalOpen = null; // the next read starts at the first window that was still open
    return metalsReport([...this.metalKept.values()], this.now());
  }
  async metals() { await this.wake(); return this.metalsNow(); }
  // One line a market and window: prices for sale on each side, cheapest first, as price:contracts. bets: only the lines with a paper order.
  async metalsCsv(since, bets) {
    const deep = (l) => (l || []).map(([p, n]) => p + ":" + n).join(" "), out = ["close,market,secondsLate,side,ask,atAsk,result,up,down"];
    for (const w of this.deepRows(since)) for (const k of Object.keys(METALS)) { const b = w.books[k], x = metalBet(b); if (!b?.up || (bets && !x)) continue; out.push([w.close, k, r1(w.late), x ? x.side : "", x ? x.ask : "", x ? x.levels[0][1] : "", (x && w.results[k]) || "", deep(b.up), deep(b.down)].join(",")); }
    return out.join("\n") + "\n";
  }
  // The board's own minute prices, for filling the end of Coinbase's list on the page.
  async ownMinutes() { return this.meta("own") || []; }
  // The saved order books as short lines, one a look: each price is followed by the contracts for sale at it. since: as for the windows.
  async bookCsv(since) {
    const cols = ["up", "down"].flatMap((k) => [...Array(BOOK_DEEP)].flatMap((_, i) => [k + (i + 1), k + "Size" + (i + 1)]));
    let list = [];
    try { list = this.sql.exec("SELECT close, s, data FROM books WHERE close > ? ORDER BY close, s", since).toArray(); } catch {}
    return [["close", "s", "t", ...cols].join(","), ...list.map((r) => { const b = JSON.parse(r.data); return [r.close, r.s, b.t, ...["up", "down"].flatMap((k) => [...Array(BOOK_DEEP)].flatMap((_, i) => (b[k] || [])[i] || ["", ""]))].join(","); })].join("\n") + "\n";
  }
  // Kalshi's prices minute by minute for settled windows, newest first, a few at a time and only while nothing else is due. It has a table of its own,
  // sets no alarm, and what is saved is never changed afterwards.
  async minutesDue() {
    const t = this.now(), close = closeOf(t), s = (t - (close - WINDOW)) / 1000;
    if (s < MINUTE_ROOM[0] || s > MINUTE_ROOM[1] || this.minutesFull === close) return;
    this.sql.exec("CREATE TABLE IF NOT EXISTS minutes (close INTEGER PRIMARY KEY, tries INTEGER NOT NULL, data TEXT)");
    const list = this.sql.exec("SELECT r.close AS close, r.data AS data, m.tries AS tries FROM rows r LEFT JOIN minutes m ON m.close = r.close WHERE r.open = 0 AND r.close > ? AND r.close < ? AND (m.close IS NULL OR (m.data IS NULL AND m.tries < ?)) ORDER BY r.close DESC LIMIT ?", t - MINUTE_BACK, t - MIN, MINUTE_TRIES, MINUTE_EACH).toArray();
    if (!list.length) { this.minutesFull = close; return; }
    await Promise.all(list.map(async (x) => {
      const row = JSON.parse(x.data), tries = (x.tries || 0) + 1; let mins = null;
      if (row.ver === VER && row.result) { const a = await get("path/" + row.ticker + "/" + row.close / 1000, this.env); try { if (a.ok) mins = packMinutes(JSON.parse(a.body).candlesticks, row.close); } catch {} }
      const whole = mins && mins.slice(1, 14).every(Boolean), some = mins && mins.some(Boolean), data = whole || (some && tries >= MINUTE_TRIES) ? JSON.stringify(mins) : null;
      this.sql.exec("INSERT INTO minutes (close, tries, data) VALUES (?, ?, ?) ON CONFLICT (close) DO UPDATE SET tries = excluded.tries, data = excluded.data WHERE minutes.data IS NULL", x.close, tries, data);
      if (data && (lateBy(row) > TARDY || (row.looks || []).some((l) => lateBy(row, l) > TARDY))) this.changed(); // so that open pages ask for the price this window was missing
    }));
  }
  // The shadow run at /shadows. counted: windows that opened after the rules were written down. seen: earlier ones, for background only.
  shadows() {
    let list = [];
    try { list = this.sql.exec("SELECT r.data AS data, m.data AS mins FROM rows r LEFT JOIN minutes m ON m.close = r.close WHERE r.open = 0 ORDER BY r.close").toArray().map((x) => [JSON.parse(x.data), x.mins ? JSON.parse(x.mins) : null]).filter(([r]) => r.ver === VER && r.result && r.upAsk > 0 && r.downAsk > 0); } catch {}
    const isNew = ([r]) => r.close - WINDOW >= RUN_FROM && r.close - WINDOW < RUN_TO, before = ([r]) => r.close - WINDOW < RUN_FROM, day = this.now() - 864e5, rows = list.map(([r]) => r), waiting = list.filter((x) => isNew(x) && !x[1]).length;
    return { what: "Paper only. Dollars a settled window at $" + RUN_STAKE + " a bet, after the asking price and Kalshi's fee, on the same windows for every rule. A proposal needs every rule true, and John decides. Nothing is promoted by itself.", from: new Date(RUN_FROM).toISOString().slice(0, 16) + "Z", units: RUN_UNITS, ends: { windows: RUN_GOAL, by: "2027-02-03, 11:59 PM ET" }, merged: RUN_MERGED, needs: { windows: RUN_WINDOWS, days: RUN_DAYS }, at: new Date(this.now()).toISOString().slice(0, 16) + "Z", waitingForMinutes: waiting,
      counted: shadowRun(list.filter(isNew)), last24h: shadowRun(list.filter(([r]) => r.close > day)), seen: shadowRun(list.filter(before)), bid: bidRecord(list), sure: this.sure(), bot: { last24h: lossReport(rows.filter((r) => r.close > day)), sinceStart: lossReport(rows) } };
  }
  // Forward record D, read from the saved windows and minutes. Only the few fields it needs are taken out, since it will run for months.
  // full: with every bet on every saved window, before the start too, and how many older windows still lack Kalshi's minute prices. For the page only.
  sure(full = false) {
    let list = [];
    try { list = this.sql.exec("SELECT r.close AS close, json_extract(r.data, '$.ver') AS ver, json_extract(r.data, '$.result') AS result, json_extract(r.data, '$.move') AS move, json_extract(r.data, '$.spot') AS spot, m.data IS NOT NULL AS got, json_extract(m.data, '$[" + (SURE_MINUTE - 1) + "]') AS m FROM rows r LEFT JOIN minutes m ON m.close = r.close WHERE r.open = 0 ORDER BY r.close").toArray(); } catch { return null; }
    const all = list.filter((x) => x.ver === VER && x.result).map((x) => ({ close: x.close, result: x.result, calm: calmAt(x), m: x.m ? JSON.parse(x.m) : x.got ? null : undefined })), record = sureRecord(all, this.now());
    return full ? { ...record, all: all.slice(-MOST).flatMap((x) => { const b = x.m && sureBet(x.m); return b ? [[x.close, b.side, b.ask]] : []; }), noPrices: all.slice(-MOST).filter((x) => x.m === undefined && this.now() - x.close > SURE_WAIT).length } : record;
  }
  // What should wake the improvement agent early. hours: how far back to look.
  async anomaly(hours) {
    await this.wake(); this.load(this.meta("v") || 0);
    let list = []; try { list = this.sql.exec("SELECT r.data AS data, m.data AS mins FROM rows r LEFT JOIN minutes m ON m.close = r.close WHERE r.open = 0 ORDER BY r.close").toArray().map((x) => [JSON.parse(x.data), x.mins ? JSON.parse(x.mins) : null]).filter(([r]) => r.ver === VER && r.result && r.upAsk > 0 && r.downAsk > 0); } catch {}
    return anomalyOf({ rows: [...this.kept.values()].map((x) => x.row), list, picks: this.picks(), st: this.meta("stable"), own: this.meta("own") || [] }, this.now(), hours);
  }
  // The saved minutes as short lines, one a window: 15 minutes of Up's asking price (low, high, last) and buying price (low, high, last).
  minutesCsv(since) {
    let list = []; try { list = this.sql.exec("SELECT close, data FROM minutes WHERE data IS NOT NULL AND close > ? ORDER BY close", since).toArray(); } catch {}
    return ["close," + Array.from({ length: 15 }, (_, i) => ["askLow", "askHigh", "ask", "bidLow", "bidHigh", "bid"].map((k) => k + (i + 1)).join(",")).join(","), ...list.map((x) => x.close + "," + JSON.parse(x.data).map((m) => (m || ["", "", "", "", "", ""]).join(",")).join(","))].join("\n") + "\n";
  }
  async csv(since) { return csvOf(this.sql.exec("SELECT data FROM rows WHERE close > ? ORDER BY close", since).toArray().map((r) => JSON.parse(r.data))); }
  async lead() {
    await this.wake();
    let rows = []; try { rows = this.sql.exec("SELECT t, data FROM lead ORDER BY t").toArray().map((r) => ({ t: r.t, ...JSON.parse(r.data) })); } catch {}
    const half = rows.length >> 1, iso = (r) => r && new Date(r.t).toISOString().slice(0, 16) + "Z";
    return { what: "Who moves first, by the second. a>b: over zero means a goes first.", readings: rows.length, goal: LEAD_GOAL, secondsEach: LEAD_SECS, first: iso(rows[0]), last: iso(rows[rows.length - 1]), secondsWithAMove: rows.length ? rows[rows.length - 1].moved : null, notRead: (rows.length && rows[rows.length - 1].why) || null, pairs: leadReport(rows), centerByHalf: Object.fromEntries(Object.entries(leadReport(rows.slice(0, half))).map(([k, v]) => [k, [v.center, leadReport(rows.slice(half))[k]?.center ?? null]])) };
  }

  // The settled windows a strategy and the champion both took part in, up to end. null if one is still unsettled and a check has to wait for it.
  windowsOf(e, end, champ) {
    this.load(this.meta("v") || 0);
    const out = [], picks = this.picks();
    for (const { row } of this.kept.values()) {
      if (row.ver !== VER || row.close - WINDOW < e.from || row.close > end) continue;
      const q = picks.get(row.close);
      if (!q || !q[e.id] || !q[champ]) continue;
      if (row.result) out.push({ close: row.close, up: row.result === "up", calm: calmAt(row), mine: q[e.id], champ: q[champ] });
      else if (end < Infinity && this.now() < end + 6 * 60 * MIN) return null;
    }
    return out;
  }
  // Once the last window of a shadow that left has settled, its whole record is saved with it, so it outlives the rows kept in memory.
  keepRecords(st, t) {
    let any = false;
    for (const e of st.list) { if (!e.to || e.record || t < e.to) continue; const list = this.windowsOf(e, e.to, e.why === "promoted to champion" ? e.checks[e.checks.length - 1].against : champOf(st)); if (!list) continue; e.record = duel(list); any = true; }
    return any;
  }
  judgeDue() {
    const st = this.meta("stable"), t = this.now();
    if (st && trim(st, closeOf(t) - (this.picks().has(closeOf(t)) ? 0 : WINDOW))) this.meta("stable", st); // the last window they bet in
    if (st && this.keepRecords(st, t)) this.meta("stable", st);
    if (st && running(st).some((e) => t >= e.from + (e.checks.length + 1) * CHECK_EVERY) && judge(st, t, closeOf(t), (e, end, champ) => this.windowsOf(e, end, champ))) this.meta("stable", st);
    if (st && makeRoom(st, t, closeOf(t) - (this.picks().has(closeOf(t)) ? 0 : WINDOW), (e, end, champ) => this.windowsOf(e, end, champ))) this.meta("stable", st);
  }

  async alarm() {
    this.busy = true;
    this.kick = false;
    let next;
    try { await this.settleDue(); next = Math.min(await this.sampleDue(), await this.logDue(), await this.lookDue()); }
    catch (e) { next = this.now() + 30e3; this.meta("why", String((e && e.message) || e).slice(0, 120)); }
    // Last, and on its own: noting the minute can never hold up or stop the logging above.
    const deep = this.deepDue().catch(() => Infinity); // beside the next line, so that neither waits for the other
    try { next = Math.min(next, await this.ownDue()); } catch {}
    try { this.judgeDue(); } catch {}
    try { next = Math.min(next, await this.leadDue()); } catch {}
    next = Math.min(next, await deep);
    try { await this.minutesDue(); } catch {}
    try { await this.deepSettle(); } catch {}
    this.busy = false;
    const due = this.sql.exec("SELECT MIN(retry) AS t FROM rows WHERE open = 1").toArray()[0]?.t;
    await this.ctx.storage.setAlarm(Math.max(this.now() + 1000, due == null ? next : Math.min(next, due)));
  }

  // Asks Kalshi how each finished window settled, and books the paper result. Then scores its paper offers, if it has any.
  async settleDue() {
    for (const { id, tries, data } of this.sql.exec("SELECT id, tries, data FROM rows WHERE open = 1 AND retry <= ? ORDER BY retry LIMIT 5", this.now()).toArray()) {
      const row = JSON.parse(data);
      if (row.result) { await this.scoreDue(id, row); continue; }
      const a = await get("market/" + row.ticker, this.env);
      let result = "", final = NaN;
      try { if (a.ok) { const m = JSON.parse(a.body).market; result = m.result; final = parseFloat(String(m.expiration_value).replace(/[$,]/g, "")); } } catch {}
      const t = this.now();
      if (result === "yes" || result === "no") {
        if (row.ver === VER && final > 0) row.final = final; // the index average Kalshi settled on
        bookResult(row, result === "yes");
        if (row.offers) this.sql.exec("UPDATE rows SET tries = 0, retry = ?, data = ? WHERE id = ?", t + 1000, JSON.stringify(row), id);
        else this.sql.exec("UPDATE rows SET open = 0, data = ? WHERE id = ?", JSON.stringify(row), id);
        this.changed(row);
      } else if (t - row.close > GIVE_UP) this.sql.exec("UPDATE rows SET open = 0 WHERE id = ?", id);
      else this.sql.exec("UPDATE rows SET tries = tries + 1, retry = ? WHERE id = ?", t + SETTLE_WAIT[Math.min(tries, SETTLE_WAIT.length - 1)], id);
    }
  }

  async scoreDue(id, row) {
    const a = await get("path/" + row.ticker + "/" + row.close / 1000, this.env);
    let done = false;
    try { if (a.ok) { const c = JSON.parse(a.body).candlesticks; done = row.offers.map((o) => scoreOffers(o, c, row.close)).every(Boolean); } } catch {}
    const tries = this.sql.exec("SELECT tries FROM rows WHERE id = ?", id).toArray()[0].tries;
    if (done || tries + 1 >= OFFER_TRIES) {
      this.sql.exec("UPDATE rows SET open = 0, data = ? WHERE id = ?", JSON.stringify(row), id);
      this.changed(row);
    } else this.sql.exec("UPDATE rows SET tries = tries + 1, retry = ? WHERE id = ?", this.now() + SETTLE_WAIT[Math.min(tries, SETTLE_WAIT.length - 1)], id);
  }

  // Logs the current window once it is 2 minutes old, counts any window that slipped by, and says when to look again.
  async logDue() {
    const t = this.now(), close = closeOf(t), late = t > close - SNAP_BEFORE * 1000;
    let seen = this.meta("seen");
    const last = late ? close : close - WINDOW, gone = Math.round((last - seen) / WINDOW); // windows that can no longer be logged
    if (gone > 0) {
      this.meta("missed", (this.meta("missed") || 0) + gone);
      this.meta("lastMiss", (gone === 1 && this.meta("why")) || "the logger was not running");
      this.meta("seen", (seen = last));
      this.meta("why", "");
      this.changed();
    }
    const nextWindow = close + SNAP_AFTER * 1000;
    if (seen >= close) return nextWindow;
    const from = close - WINDOW + SNAP_AFTER * 1000;
    if (t < from) return from;
    try {
      const row = await this.snapshot(close);
      this.sql.exec("INSERT OR IGNORE INTO rows (id, close, open, tries, retry, data) VALUES (?, ?, 1, 0, ?, ?)", row.id, row.close, row.close + 5e3, JSON.stringify(row));
      this.meta("seen", close);
      this.meta("why", "");
      this.changed(row);
      this.saveBook(close, SNAP_AFTER, this.lastLook);
      await this.shade(row, SNAP_AFTER, row);
      return nextWindow;
    } catch (e) {
      this.meta("why", String((e && e.message) || e).slice(0, 120));
      return Math.min(this.again("log" + close), Math.max(this.now() + 1000, close - SNAP_BEFORE * 1000 + 500)); // try again shortly
    }
  }

  // Our own price in the minute before the next window opens, to compare with the target Kalshi sets from that same minute.
  async sampleDue() {
    const t = this.now(), close = closeOf(t), from = close - PRE * 1000;
    if (t >= from && t < close - 1000) {
      const pre = this.meta("pre"), list = pre && pre.close === close ? pre.list : [];
      if (!list.length || t - list[list.length - 1].t >= SLOT * 0.8) {
        const p = await this.prices();
        if (p.mid != null) { list.push({ t: this.now(), p: +p.mid.toFixed(2) }); this.meta("pre", { close, list }); }
        if (list.length === 1 || list.length === 4) await this.minutes().catch(() => {}); // save fresh price history ahead of the next window
      }
    }
    const now = this.now(), end = closeOf(now);
    for (let k = 0; k < 6; k++) { const at = end - PRE * 1000 + SLOT * (k + 0.5); if (at > now + 200) return at; }
    return end + WINDOW - PRE * 1000 + SLOT / 2;
  }

  // Our own price history: the middle of the three exchanges, noted as each minute ends. Coinbase's is usually 3 to 5 minutes behind.
  async ownDue() {
    const t = this.now(), end = Math.floor(t / MIN) * MIN, list = this.meta("own") || [];
    if (t - end <= OWN_LATE && !(list.length && list[list.length - 1][0] >= end)) {
      const p = await this.prices();
      if (p.mid != null) this.meta("own", [...list, [end, +p.mid.toFixed(2)]].slice(-OWN_KEEP));
    }
    return Math.floor(this.now() / MIN) * MIN + MIN;
  }
  // The typical move from those minutes, up to now. The minute that just ended may not be saved yet, so the price in hand stands for it.
  // null until there is an hour without a hole of more than 3 minutes.
  ownSigma(t, mid) {
    const end = Math.floor(t / MIN) * MIN;
    let list = this.meta("own") || [];
    if (t - end <= OWN_LATE && !(list.length && list[list.length - 1][0] >= end)) list = [...list, [end, mid]];
    for (let i = list.length - 1; i > 0; i--) if (list[i][0] - list[i - 1][0] > 3 * MIN) { list = list.slice(i); break; }
    if (list.length < OWN_NEED || t - list[list.length - 1][0] > 2 * MIN) return null;
    return sigmaRecent(list.map((x) => x[1]), 60);
  }

  // When to try a failed reading again: in 2 seconds, five times over, then every 15. what: the reading, so that each one starts afresh.
  again(what) {
    const kind = what.slice(0, 3), x = (this.fails ??= {})[kind]?.what === what ? this.fails[kind] : (this.fails[kind] = { what, n: 0 });
    return this.now() + (x.n++ < QUICK[1] ? QUICK[0] : 15e3);
  }

  // Looks again at 5, 7 and 10 minutes in and saves what it saw with the row.
  async lookDue() {
    const t = this.now(), close = closeOf(t), open = close - WINDOW;
    for (const s of LOOKS) {
      const at = open + s * 1000;
      if (t < at) return at;
      if (t > at + LOOK_GRACE * 1000) continue;
      const rec = this.sql.exec("SELECT id, data FROM rows WHERE close = ?", close).toArray()[0], row = rec && JSON.parse(rec.data);
      if (row && (row.ver !== VER || (row.looks || []).some((l) => l.s === s))) continue;
      if (!row) return t + 15e3;
      try {
        const o = await this.observe(close);
        row.looks = [...(row.looks || []), { s, t: o.t, spot: o.more.spot, basis: o.more.basis, move: o.more.move, pUp: +o.pUp.toFixed(4), upAsk: o.upAsk, downAsk: o.downAsk, pOld: o.more.pOld, behind: o.more.behind, pNew: o.more.pNew }];
        const offer = s === LOOKS[0] ? placeOffers(o, s) : null;
        if (offer) row.offers = [...(row.offers || []), offer];
        this.sql.exec("UPDATE rows SET data = ? WHERE id = ?", JSON.stringify(row), rec.id);
        this.changed(row);
        this.saveBook(close, s, o);
        await this.shade(row, s, row.looks[row.looks.length - 1]);
      } catch { return this.again("look" + close + "/" + s); }
    }
    return close + LOOKS[0] * 1000;
  }

  async need(route, name) {
    const a = await get(route, this.env);
    if (!a.ok) throw new Error(name + ": " + a.err);
    return JSON.parse(a.body);
  }

  // Finished 1-minute prices, oldest first: the newest Coinbase will give, joined to what was saved earlier. Throws if they end too long ago.
  async minutes() {
    const a = await history(this.env), t = this.now(), saved = this.meta("history") || [];
    let got = [];
    try { if (a.ok) got = JSON.parse(a.body).map((r) => [+r[0], +r[4]]).filter((r) => r[0] * 1000 + MIN <= t && r[1] > 0).sort((x, y) => x[0] - y[0]); } catch {}
    if (a.plain) got.pop(); // its newest minute may have been unfinished when Coinbase stored the answer
    let all = [...new Map(a.plain ? [...got, ...saved] : [...saved, ...got])].sort((x, y) => x[0] - y[0]);
    for (let i = all.length - 1; i > 0; i--) if (all[i][0] - all[i - 1][0] > 180) { all = all.slice(i); break; } // nothing from before a hole
    all = all.slice(-130);
    if (got.length) this.meta("history", all);
    const behind = all.length ? Math.floor(t / MIN) - 1 - all[all.length - 1][0] / 60 : Infinity;
    if (behind > HISTORY_OLD) throw new Error("Coinbase history: " + (a.ok ? "too old" : a.err));
    return { rows: all.map(([s, c]) => [s, 0, 0, 0, c]), behind };
  }

  // The three exchanges. mid and last are the middle one of the three; null if fewer than two answered.
  async prices() {
    const names = ["coinbase", "kraken", "bitstamp"];
    const got = await Promise.all(names.map(async (n) => { try { return quote(n, await this.need(n, n)); } catch { return { mid: null, last: null }; } }));
    const mid = (k) => { const a = got.map((q) => q[k]).filter((p) => p > 0); return a.length < 2 ? null : median(a); };
    return { mid: mid("mid"), last: mid("last"), each: Object.fromEntries(names.map((n, i) => [n, got[i].mid])) };
  }

  // One look at every feed, worked out with the same math the page uses.
  async observe(close) {
    const [p, past, markets] = await Promise.all([this.prices(), this.minutes(), this.need("markets", "Kalshi")]);
    if (p.mid == null) throw new Error("fewer than two exchange prices");
    const market = openMarket(markets, this.now());
    if (market.close !== close) throw new Error("Kalshi's open window is not the current one");
    const book = bookSides(await this.need("book/" + market.ticker, "Kalshi order book"));
    const upAsk = book.upAsk ?? market.upAsk, downAsk = book.downAsk ?? market.downAsk;
    if (upAsk == null || downAsk == null) throw new Error("nobody was selling one of the sides");

    // how far our prices sat from Kalshi's index in the minute before this window opened
    const open = close - WINDOW, pre = this.meta("pre");
    let list = this.meta("basis") || [];
    if (pre && pre.close === open && !list.some((x) => x.close === close)) {
      const b = measureBasis(pre.list, open, market.target);
      if (b != null) this.meta("basis", (list = [...list, { close, b }].slice(-BASIS_KEEP)));
    }
    const t = this.now(), secsLeft = (close - t) / 1000, basis = basisOf(list, t);
    const minutes = minutesOf(past.rows, t), behind = past.behind; // minutes missing from the end of the price history
    const sigma = sigmaRecent(minutes.map((r) => +r[4]), 60);
    const pUp = chanceUp({ spot: p.mid + basis.v, target: market.target, secsLeft, sigma });
    if (pUp == null) throw new Error("not enough price history");
    // the first version's answer to the same question, so the change can be judged on the same windows
    const pOld = chanceUp({ spot: p.last ?? p.mid, target: market.target, secsLeft, sigma: sigmaFromSeries(hourOf(past.rows).map((r) => +r[4]), 60) });
    // The same forecast from our own fresh minutes. It is only saved, to be scored beside the real one. Nothing bets on it.
    let own = null, pNew = null;
    try { own = this.ownSigma(t, p.mid); if (own != null) pNew = chanceUp({ spot: p.mid + basis.v, target: market.target, secsLeft, sigma: own }); } catch {}
    return { t, close, secsLeft, ticker: market.ticker, pUp, upAsk, downAsk, book: bookLevels(book), more: { spot: +p.mid.toFixed(2), ...p.each, target: market.target, basis: basis.v, basisN: basis.n,
      move: +(sigma * Math.sqrt(60)).toFixed(2), upSize: book.upSize, downSize: book.downSize, pOld: pOld == null ? null : +pOld.toFixed(4), behind, pNew: pNew == null ? null : +pNew.toFixed(4), moveNew: own == null ? null : +(own * Math.sqrt(60)).toFixed(2) } };
  }

  async snapshot(close) {
    const o = await this.observe(close);
    if (o.secsLeft < SNAP_BEFORE) throw new Error("the feeds answered too late");
    o.v = verdict(o.pUp, o.upAsk, o.downAsk);
    const offer = placeOffers(o, SNAP_AFTER);
    this.lastLook = o;
    return makeRow(o, o.v.pick, "cloud", offer ? { ...o.more, offers: [offer] } : o.more);
  }
}
// The log lives in one place, near the US East Coast.
const logger = (env) => env.BOARD_LOG.get(env.BOARD_LOG.idFromName("main"), { locationHint: "enam" });

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });

async function handle(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "read only" }, 405);
  const url = new URL(request.url), path = url.pathname;

  if (path === "/" || path === "/board.html")
    return new Response(PAGE, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-robots-tag": "noindex",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        // The page may only talk to this Worker.
        "content-security-policy":
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      },
    });

  if (path === "/feed/ping") return json({ ok: true, bundle: true, log: env.BOARD_LOG ? true : "its storage is not set up (wrangler.jsonc was not used)" });

  // The shared scorecard. Read only: nothing on the web can add, change or clear rows.
  if (path === "/log") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    const v = parseInt(url.searchParams.get("v"), 10);
    try { return json(await logger(env).read(Number.isFinite(v) ? v : -1, url.searchParams.get("part") === "1")); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }

  if (path === "/stats") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    try { return json(await logger(env).report()); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }

  // Every saved window checked again, and the plain list of the board's bets.
  if (path === "/audit") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    try { return json(await logger(env).audit()); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }

  // The tournament in full. ?last=96 adds what every strategy did in the last 96 windows.
  if (path === "/tournament") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    const last = parseInt(url.searchParams.get("last"), 10);
    try { return json(await logger(env).tournament(last > 0 ? Math.min(last, 700) : 0)); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }

  // Every window as one short line. ?since=1798464600000 gives only the ones that closed after that time.
  if (path === "/rows.csv") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    const since = parseInt(url.searchParams.get("since"), 10);
    try { return new Response(await logger(env).csv(Number.isFinite(since) ? since : 0), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } }); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }

  // Kalshi's order book at each look, 5 prices deep on each side, as short lines. ?since= works as for /rows.csv.
  if (path === "/book.csv") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    const since = parseInt(url.searchParams.get("since"), 10);
    try { return new Response(await logger(env).bookCsv(Number.isFinite(since) ? since : 0), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } }); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }

  // The shadow run: ideas against the demo bot's rule, on paper. And Kalshi's prices minute by minute, as short lines (?since= works as for /rows.csv).
  if (path === "/shadows") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    try { return json(await logger(env).shadows()); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }
  // The anomaly flag: is there a reason to look before the next daily run? ?hours= sets how far back (6.5 unless asked, two weeks at most).
  if (path === "/anomaly") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    const hours = parseFloat(url.searchParams.get("hours"));
    try { return json(await logger(env).anomaly(hours > 0 ? Math.min(hours, FLAG_MOST) : FLAG_HOURS)); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }
  if (path === "/minutes.csv") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    const since = parseInt(url.searchParams.get("since"), 10);
    try { return new Response(await logger(env).minutesCsv(Number.isFinite(since) ? since : 0), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } }); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }

  // Who moves first: Coinbase, Binance, Kraken, Bitstamp or Kalshi, by the second.
  if (path === "/lead") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    try { return json(await logger(env).lead()); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }

  // The oil, gas and metals test: a short report, and every saved order book. ?bets=1 gives only the lines with a paper order.
  if (path === "/metals" || path === "/metals.csv") {
    if (!env.BOARD_LOG) return json({ error: "background logging is not set up" }, 503);
    const since = parseInt(url.searchParams.get("since"), 10);
    try { return path === "/metals" ? json(await logger(env).metals()) : new Response(await logger(env).metalsCsv(Number.isFinite(since) ? since : 0, url.searchParams.get("bets") === "1"), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } }); }
    catch (e) { return json({ error: String((e && e.message) || e).slice(0, 120) }, 502); }
  }

  // Everything the board needs for one refresh, in one request.
  if (path === "/feed/all") {
    const routes = { coinbase: "coinbase", kraken: "kraken", bitstamp: "bitstamp", markets: "markets" };
    if (url.searchParams.get("candles") === "1") routes.candles = "candles";
    const book = url.searchParams.get("book"), settle = url.searchParams.get("settle");
    if (book && TICKER.test(book)) routes.book = "book/" + book;
    if (settle && TICKER.test(settle)) routes.market = "market/" + settle;
    const keys = Object.keys(routes), answers = await Promise.all(keys.map((k) => (k === "candles" ? historyFilled(env) : get(routes[k], env))));
    return json({ t: Date.now(), feeds: Object.fromEntries(keys.map((k, i) => [k, answers[i]])) });
  }

  // One feed at a time, in the source's own format.
  if (path.startsWith("/feed/") && !path.startsWith("/feed/trades/")) { // the trade list is only for the tournament
    const a = await get(path.slice(6), env);
    if (a.ok) return new Response(a.body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    return json({ error: a.err }, a.err === "unknown feed" ? 404 : 502);
  }
  return json({ error: "not found" }, 404);
}

export default {
  fetch: handle,
  // A timer checks every 15 minutes that the logger's alarm clock is still running.
  async scheduled(event, env) { if (env.BOARD_LOG) await logger(env).wake(); },
};

// ---------------------------------------------------------------------------------------------
// The board page itself, as one long line of text. Nothing below needs editing.
const PAGE = "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>15-minute fair-value board<\/title>\n<meta name=\"claude:search\" content=\"A signal board and paper-trading scorecard for 15-minute Bitcoin up-or-down contracts. It shows the Bitcoin price against the contract's target, the time left, an estimated chance of settling up, and whether either side is cheap after fees. Each window is logged with its result so the scorecard shows wins, losses and paper profit. Also called a fair-value calculator, scalp board or prediction-market tracker.\">\n<style>\n:root{--bg:#f6f5f1;--panel:#fff;--ink:#1b1b19;--mute:#6a6963;--line:#dedcd4;--up:#0b7a53;--down:#b3402e;--accent:#2a63c6;--warn:#96690a}\n@media (prefers-color-scheme:dark){:root{--bg:#161615;--panel:#1f1f1d;--ink:#f1f0ea;--mute:#a09e96;--line:#34332f;--up:#35b987;--down:#ee7c69;--accent:#6ea0f2;--warn:#d6a53c}}\n*{box-sizing:border-box}\nbody{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;font-variant-numeric:tabular-nums}\nmain{max-width:980px;margin:0 auto;padding:16px;display:grid;gap:16px}\nh1{font-size:22px;margin:0;font-weight:600}h2{font-size:16px;margin:0 0 10px;font-weight:600}\n.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px;min-width:0}\n.mute{color:var(--mute);font-size:14px}.big{font-size:30px;font-weight:600;line-height:1.15}\nbutton{font:inherit;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:999px;padding:9px 16px;min-height:42px;cursor:pointer}\nbutton.solid{background:var(--ink);color:var(--bg);border-color:var(--ink)}\nbutton:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n[hidden]{display:none!important}\n@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}\n<\/style>\n<\/head>\n<body>\n<main>\n<style>\n.top{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}\n.pill{display:inline-flex;gap:8px;align-items:center;border:1px solid var(--line);border-radius:999px;padding:5px 12px;font-size:13px;color:var(--mute)}\n.pill i{width:8px;height:8px;border-radius:50%;background:var(--mute)}\n.pill.ok i{background:var(--up)}.pill.sim i{background:var(--warn)}\n.banner{border-left:4px solid var(--warn);padding:10px 14px;font-size:14px}\n<\/style>\n<header class=\"top\">\n  <h1>15-minute fair-value board<\/h1>\n  <div class=\"top\"><span class=\"pill\" id=\"modePill\"><i><\/i><span id=\"modeText\">Starting<\/span><\/span><span class=\"mute\" id=\"clock\"><\/span><\/div>\n<\/header>\n<div class=\"card banner\" id=\"simBanner\" hidden>Simulated data. These are made-up prices so you can see how the board works. <button id=\"simOff\">Stop simulation<\/button><\/div>\n<div class=\"card banner\" id=\"note\" hidden><\/div>\n\n<style>\n.tiles{display:grid;gap:1px;grid-template-columns:repeat(2,minmax(0,1fr));background:var(--line);border:1px solid var(--line);border-radius:12px;overflow:hidden}\n@media(min-width:720px){.tiles{grid-template-columns:repeat(5,minmax(0,1fr))}}\n.tile{background:var(--panel);padding:14px;display:grid;gap:2px;align-content:start}\n.tile b{font-size:22px;font-weight:600}\n@media(max-width:719px){.tile:last-child{grid-column:1/-1}}\n.bar{height:6px;border-radius:3px;background:var(--line);overflow:hidden}.bar i{display:block;height:100%;background:var(--accent);width:0}\n<\/style>\n<section aria-label=\"This window\">\n  <div class=\"tiles\">\n    <div class=\"tile\"><span class=\"mute\">Bitcoin now<\/span><b id=\"spot\">\u2013<\/b><span class=\"mute\" id=\"spotNote\">no price yet<\/span><\/div>\n    <div class=\"tile\"><span class=\"mute\">Target<\/span><b id=\"target\">\u2013<\/b><span class=\"mute\">settles up at or above<\/span><\/div>\n    <div class=\"tile\"><span class=\"mute\">Gap to target<\/span><b id=\"gap\">\u2013<\/b><span class=\"mute\" id=\"gapNote\">&nbsp;<\/span><\/div>\n    <div class=\"tile\"><span class=\"mute\">Closes in<\/span><b id=\"left\">\u2013<\/b><div class=\"bar\"><i id=\"leftBar\"><\/i><\/div><\/div>\n    <div class=\"tile\"><span class=\"mute\">Typical 1-minute move<\/span><b id=\"vol\">\u2013<\/b><span class=\"mute\" id=\"volNote\">&nbsp;<\/span><\/div>\n  <\/div>\n<\/section>\n\n<style>\n.fair{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));align-items:start}\ntable{border-collapse:collapse;width:100%;font-size:15px}\nth{font-weight:500;color:var(--mute);font-size:13px;text-align:right;padding:4px 0 6px 10px}\ntd{text-align:right;padding:9px 0 9px 10px;border-top:1px solid var(--line)}\nth:first-child,td:first-child{text-align:left;padding-left:0}\n.verdict{font-size:20px;font-weight:600}.verdict.up{color:var(--up)}.verdict.down{color:var(--down)}\n.scroll{overflow-x:auto}\n<\/style>\n<section class=\"card\" aria-label=\"Fair value\">\n  <div class=\"fair\">\n    <div>\n      <h2>Chance of settling up<\/h2>\n      <div class=\"big\" id=\"pUp\">\u2013<\/div>\n      <p class=\"mute\" id=\"pNote\">Needs a price, a target and the time left.<\/p>\n      <p class=\"verdict\" id=\"verdict\" aria-live=\"polite\">No call yet<\/p>\n      <p class=\"mute\" id=\"verdictNote\">A side counts as cheap only if it beats its price and fee by 3\u00a2 or more.<\/p>\n    <\/div>\n    <div class=\"scroll\">\n      <table>\n        <thead><tr><th>Per $1 contract<\/th><th>Costs now<\/th><th>Worth<\/th><th>Fee<\/th><th>Edge<\/th><\/tr><\/thead>\n        <tbody>\n          <tr><td>Up<\/td><td id=\"upAsk\">\u2013<\/td><td id=\"upFair\">\u2013<\/td><td id=\"upFee\">\u2013<\/td><td id=\"upEdge\">\u2013<\/td><\/tr>\n          <tr><td>Down<\/td><td id=\"dnAsk\">\u2013<\/td><td id=\"dnFair\">\u2013<\/td><td id=\"dnFee\">\u2013<\/td><td id=\"dnEdge\">\u2013<\/td><\/tr>\n        <\/tbody>\n      <\/table>\n      <p class=\"mute\">\u201cWorth\u201d is this board\u2019s estimate, not a fact. Edge is worth minus cost minus fee.<\/p>\n    <\/div>\n  <\/div>\n<\/section>\n\n<style>\n.grid2{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));align-items:start}\nsvg{display:block;width:100%;height:180px}\n.fields{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}\nlabel{display:grid;gap:4px;font-size:14px;color:var(--mute)}\ninput,textarea{font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px;min-height:44px;width:100%}\n.row{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}\n<\/style>\n<div class=\"grid2\">\n  <section class=\"card\" id=\"chartCard\" aria-label=\"Price chart\">\n    <h2>Price against target<\/h2>\n    <svg id=\"chart\" role=\"img\" aria-label=\"Bitcoin price over the last 15 minutes against the target\"><\/svg>\n    <p class=\"mute\" id=\"chartNote\">The dashed line is the target.<\/p>\n  <\/section>\n\n  <section class=\"card\" id=\"manual\" hidden aria-label=\"Your numbers\">\n    <h2>Numbers from Kalshi<\/h2>\n    <p class=\"mute\">Copy these from the contract\u2019s page. The board fills in the time left.<\/p>\n    <div class=\"fields\">\n      <label>Bitcoin price, $<input id=\"mSpot\" inputmode=\"decimal\" autocomplete=\"off\"><\/label>\n      <label>Target price, $<input id=\"mTarget\" inputmode=\"decimal\" autocomplete=\"off\"><\/label>\n      <label>Up costs, \u00a2<input id=\"mUp\" inputmode=\"decimal\" autocomplete=\"off\"><\/label>\n      <label>Down costs, \u00a2<input id=\"mDown\" inputmode=\"decimal\" autocomplete=\"off\"><\/label>\n    <\/div>\n    <div class=\"row\">\n      <button class=\"solid\" id=\"betUp\">Log paper bet: Up<\/button>\n      <button class=\"solid\" id=\"betDown\">Log paper bet: Down<\/button>\n      <button id=\"betPass\">Log a pass<\/button>\n    <\/div>\n    <p class=\"mute\" id=\"manualNote\">&nbsp;<\/p>\n  <\/section>\n\n  <section class=\"card\" id=\"book\" hidden aria-label=\"Order book\">\n    <h2>Kalshi order book, Up side<\/h2>\n    <div class=\"scroll\"><table><thead><tr><th>Side<\/th><th>Price<\/th><th>Contracts<\/th><\/tr><\/thead><tbody id=\"bookRows\"><\/tbody><\/table><\/div>\n  <\/section>\n<\/div>\n\n<style>\n.stats{display:grid;gap:10px 22px;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin-bottom:12px}\n.stats b{display:block;font-size:20px;font-weight:600}\n.win{color:var(--up)}.loss{color:var(--down)}.arrow{font-style:normal;font-size:.8em}#offerRows small{white-space:nowrap}#offerRows small{display:block;font-size:13px;color:var(--mute)}\n#barPickWrap,#logMoodWrap{max-width:260px;margin-bottom:14px}select{font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px;min-height:44px;width:100%}select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n#sizeWrap{max-width:260px;margin-bottom:8px}#growRows small{display:block;font-weight:400;font-size:13px;color:var(--mute)}#growRows td:not(:first-child){white-space:nowrap}@media(max-width:360px){#growRows td{font-size:14px}#growRows td small{white-space:normal}}#growRows tr.now td{font-weight:600}\n:root{--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--s5:#ee7fac;--s6:#008a17;--s7:#6a4ce2}\n@media (prefers-color-scheme:dark){:root{--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s5:#e24d8b;--s6:#0aac23;--s7:#9887ef}}\n#growPicks{display:grid;grid-template-columns:1fr 1fr;gap:10px;max-width:420px;margin-bottom:14px}#growPicks label{margin:0;max-width:none;min-width:0}@media(max-width:360px){#growPicks{grid-template-columns:1fr}}\n#growChart,#btcChart{height:250px;touch-action:pan-y;cursor:crosshair;user-select:none;-webkit-user-select:none}#growChart:focus,#btcChart:focus{outline:none}#growChart:focus-visible,#btcChart:focus-visible{outline:2px solid var(--accent);outline-offset:2px}#growChart text,#btcChart text{font-size:11px;fill:var(--mute)}\n#btcTop{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px}#btcTop b{font-size:24px;font-weight:600}#btcTop span{font-weight:600}#btcChart{height:220px}#btcGoal{display:flex;align-items:center;gap:8px;margin-top:4px}#btcGoal svg{width:24px;height:8px;flex:none}@media(max-width:360px){#btcGoal{font-size:14px;gap:6px}#btcGoal svg{width:20px}}#btcCard .growHead{min-height:50px;line-height:1.35}#btcFrames{grid-template-columns:repeat(5,1fr)}\n#btcLive{display:inline-flex;align-items:center;gap:6px;color:var(--ink);font-weight:600;margin-right:8px}#btcLive[hidden]{display:none}#btcLive i{width:8px;height:8px;border-radius:50%;background:var(--up)}#btcChart .beat{fill:none;stroke:var(--accent);stroke-width:2;opacity:0;transform-box:fill-box;transform-origin:center;animation:beat .9s ease-out}@keyframes beat{from{opacity:.7;transform:scale(1)}to{opacity:0;transform:scale(2.6)}}#btcStats{margin-top:12px}#btcStats small{display:block;font-size:13px;color:var(--mute)}\n.frames{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:10px 0 6px}.frames button{padding:4px 0;min-height:44px;font-size:14px}.frames button[aria-pressed=true]{background:var(--ink);color:var(--panel);border-color:var(--ink);font-weight:600}.frames button:disabled{opacity:.4;cursor:default}.frameNote{font-size:13px;margin:0 0 4px}.frames[hidden]{display:none}#logFrameNote{margin-bottom:14px}\n.growHead{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:40px}.growHead button{white-space:nowrap;min-height:34px;padding:4px 12px;font-size:13px}\n#growLegend div{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--line);font-size:15px}#growLegend svg{width:28px;height:8px;flex:none}#growLegend span{flex:1}#growLegend small{display:block;font-weight:400;font-size:13px;color:var(--mute)}#growLegend div.now{font-weight:600}#growLegend em{font-style:normal;min-width:58px;text-align:right;font-variant-numeric:tabular-nums}@media(max-width:360px){#growLegend div{gap:7px;font-size:14px}#growLegend svg{width:22px}#growLegend em{min-width:50px}}\n#growAll{margin:14px 0}#growAll summary{min-height:44px;padding:10px 0;cursor:pointer}\n#whatIf{border-left:4px solid var(--warn);padding-left:12px;margin:0 0 14px}\ntd button{min-height:34px;padding:4px 10px;font-size:13px}\ntd button.more{border:0;background:none;padding:0;font:inherit;color:inherit;text-decoration:underline;text-decoration-color:var(--mute);text-underline-offset:4px;min-height:28px;white-space:nowrap;text-align:left}\n#logRows td{white-space:nowrap}#logRows td:first-child small{display:block;font-size:13px;color:var(--mute)}#logRows td.detail{white-space:normal}.tight th,.tight #logRows td{font-size:14px}.tight :is(th,td):not(:first-child){padding-left:5px}#logRows td.day{color:var(--mute);font-size:13px;padding-bottom:4px}\ntd.none{color:var(--mute)}td.detail{text-align:left;color:var(--mute);font-size:14px;line-height:1.5;border-top:0;padding-top:0}\n<\/style>\n<section class=\"card\" id=\"btcCard\" aria-label=\"Bitcoin price over time\" hidden>\n  <h2>Bitcoin over time<\/h2>\n  <div id=\"btcTop\"><b id=\"btcPrice\"><\/b><span id=\"btcMove\"><\/span><\/div>\n  <div id=\"btcGoal\"><svg viewBox=\"0 0 24 8\" aria-hidden=\"true\"><line x1=\"0\" x2=\"24\" y1=\"4\" y2=\"4\" stroke=\"var(--ink)\" stroke-width=\"1.5\" stroke-dasharray=\"5 4\"/><\/svg><span id=\"btcTarget\"><\/span><\/div>\n  <div class=\"growHead\"><span><span id=\"btcLive\" hidden><i><\/i>Live<\/span><span class=\"mute\" id=\"btcWhen\"><\/span><\/span><button id=\"btcNow\" hidden>Back to now<\/button><\/div>\n  <svg id=\"btcChart\" role=\"img\" tabindex=\"0\"><\/svg>\n  <div id=\"btcFrames\" class=\"frames\" role=\"group\" aria-label=\"Time frame of the Bitcoin graph\"><\/div>\n  <p class=\"mute frameNote\" id=\"btcFrameNote\" hidden><\/p>\n  <div class=\"stats\" id=\"btcStats\"><div><span class=\"mute\">High<\/span><b id=\"btcHigh\">\u2013<\/b><small id=\"btcHighAt\"><\/small><\/div><div><span class=\"mute\">Low<\/span><b id=\"btcLow\">\u2013<\/b><small id=\"btcLowAt\"><\/small><\/div><\/div>\n  <p class=\"mute\">The dashed line is the target of the window that\u2019s open now. The graph moves every second, with a new price about every 3 seconds, the same one as \u201cBitcoin now\u201d. Tap or drag to look back. The last two hours use Coinbase\u2019s price each minute, and older parts use the five prices saved in each 15-minute window.<\/p>\n<\/section>\n<section class=\"card\" id=\"growCard\" aria-label=\"If you had started with $1,000\" hidden>\n  <h2>If you had started with $1,000<\/h2>\n  <div id=\"growPicks\"><label id=\"sizeWrap\">Bet size<select id=\"sizePick\"><\/select><\/label><label>Market<select id=\"moodPick\"><\/select><\/label><\/div>\n  <svg id=\"growChart\" role=\"img\" tabindex=\"0\"><\/svg>\n  <div id=\"framePick\" class=\"frames\" role=\"group\" aria-label=\"Time frame\"><\/div>\n  <p class=\"mute frameNote\" id=\"frameNote\" hidden><\/p>\n  <div class=\"growHead\"><span class=\"mute\" id=\"growWhen\" aria-live=\"polite\"><\/span><button id=\"growNow\" hidden>Back to now<\/button><\/div>\n  <div id=\"growLegend\"><\/div>\n  <details id=\"growAll\">\n    <summary>Every strategy, with its worst drop<\/summary>\n    <table>\n      <thead><tr><th>Strategy<\/th><th>Balance now<\/th><th>Worst drop<\/th><\/tr><\/thead>\n      <tbody id=\"growRows\"><\/tbody>\n    <\/table>\n    <p class=\"mute\">Worst drop is the furthest the balance fell from its highest point.<\/p>\n  <\/details>\n  <p class=\"mute\" id=\"growNote\"><\/p>\n  <p class=\"mute\">The percentage is the return: how much the $1,000 has grown or shrunk since the start of the graph, after fees. It isn\u2019t a yearly rate. Every time frame starts over at $1,000, so the shorter ones rest on fewer bets.<\/p>\n  <p class=\"mute\">\u201cAlways the favorite\u201d buys whichever side costs more. \u201cFavorite up to 55\u00a2\u201d buys it only when it costs 55\u00a2 or less. The early windows gave us that idea, so its line flatters it. \u201cNear coin flips\u201d below is the fair test. \u201cAgainst 3 in a row\u201d bets the other way after three windows settle the same.<\/p>\n  <p class=\"mute\">\u201c55\u00a2 + against 3\u201d runs those last two side by side out of one $1,000, with half the bet size on each. At $20 a bet, each of them bets $10, also when the other one sits out. When they pick opposite sides it buys both, and the pair loses about 5\u00a2 per $1 contract whoever wins. It is the two averaged. It isn\u2019t a strategy of its own and isn\u2019t in the tournament.<\/p>\n  <p class=\"mute\">\u201cWon\u201d is the share of its bets a strategy has won so far. \u201cTrend\u201d is the share of its last 20, and the arrow shows if that is higher or lower. Twenty bets swing widely on luck: in older results, a hot or cold stretch for the favorite said nothing about its next bet. A high share isn\u2019t profit by itself, because likelier sides cost more. Always buying the favorite needs about 66% to break even.<\/p>\n  <p class=\"mute\">Pretend money and past windows, not a forecast. A short lucky run makes most rows look good, and bigger bets magnify luck both ways.<\/p>\n<\/section>\n\n<style>\n#raceRows td{vertical-align:top}#raceRows td:not(:first-child){white-space:nowrap}#raceRows small{display:block;font-weight:400;font-size:13px;color:var(--mute)}#raceRows tr.now td{font-weight:600}@media(max-width:360px){#raceCard :is(td,th):not(:first-child){padding-left:6px}#raceCard table{font-size:14px}}\n<\/style>\n<section class=\"card\" id=\"raceCard\" aria-label=\"Strategy tournament\" hidden>\n  <h2>Strategy tournament<\/h2>\n  <p class=\"mute\" id=\"raceNote\"><\/p>\n  <table>\n    <thead><tr><th>Strategy<\/th><th>Ahead or behind<\/th><th>Needs<\/th><\/tr><\/thead>\n    <tbody id=\"raceRows\"><\/tbody>\n  <\/table>\n  <p class=\"mute\" id=\"raceNews\" hidden><\/p>\n  <p class=\"mute\" id=\"raceKey\"><\/p>\n  <p class=\"mute\">Getting there isn\u2019t enough. A strategy is judged only on its check days, and it also needs 300 windows, 30 bets, a profit of its own beyond its \u00b1, a lead in both calm and jumpy markets that doesn\u2019t rest on one lucky day, and stated chances at least as accurate. Then it replaces the champion by itself. Until a check says so, no row here is a winner.<\/p>\n<\/section>\n\n<section class=\"card\" id=\"sureCard\" aria-label=\"Near-certain favorite test\" hidden>\n  <h2>Near-certain favorites: 95\u00a2 or more, 8 minutes in<\/h2>\n  <p class=\"mute\" id=\"sureNote\"><\/p>\n  <div class=\"stats\">\n    <div><span class=\"mute\">Bets won<\/span><b id=\"sureWon\">\u2013<\/b><span class=\"mute\" id=\"sureOf\"><\/span><\/div>\n    <div><span class=\"mute\">Needed to break even<\/span><b id=\"sureNeed\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Paper profit, total<\/span><b id=\"sureTotal\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Average per bet<\/span><b id=\"sureAvg\">\u2013<\/b><span class=\"mute\" id=\"sureRange\"><\/span><\/div>\n  <\/div>\n  <p class=\"mute\">The bet: at the end of minute 8, if the side that costs more asks 95\u00a2 or more, buy one $1 contract of it and hold it to the end, with Kalshi\u2019s fee as on a $100 order. Prices come from Kalshi\u2019s own minute record, so a bet shows up a little after its window closes.<\/p>\n  <p class=\"mute\">A win makes about 3\u00a2 and a loss costs about 97\u00a2, so one loss takes back about 33 wins. A long run of wins is normal here and proves nothing.<\/p>\n  <p class=\"mute\">Decided before any of these windows opened: judged once, at 2,800 bets, or on Aug 31, 2027 if that comes first. It passes only if the average is above zero by more than its \u00b1. The idea came from searching old prices, which flatters it. Until the end this is a progress report. The board still bets by the 3\u00a2 rule.<\/p>\n<\/section>\n\n<section class=\"card\" aria-label=\"Scorecard\">\n  <h2>Scorecard<\/h2>\n  <label id=\"barPickWrap\">Least edge, or another rule<select id=\"barPick\"><\/select><\/label>\n  <label id=\"logMoodWrap\">Market<select id=\"logMood\"><\/select><\/label>\n  <div id=\"logFrames\" class=\"frames\" role=\"group\" aria-label=\"Scorecard time range\" hidden><\/div>\n  <p class=\"mute frameNote\" id=\"logFrameNote\" hidden><\/p>\n  <p class=\"mute\" id=\"whatIf\" aria-live=\"polite\" hidden><\/p>\n  <div class=\"stats\">\n    <div><span class=\"mute\">Windows counted<\/span><b id=\"sN\">0<\/b><\/div>\n    <div><span class=\"mute\">Paper bets settled<\/span><b id=\"sBets\">0<\/b><\/div>\n    <div><span class=\"mute\">Bets won<\/span><b id=\"sWin\">\u2013<\/b><\/div>\n    <div class=\"rate\"><span class=\"mute\">Won so far<\/span><b id=\"sRate\">\u2013<\/b><\/div>\n    <div class=\"rate\"><span class=\"mute\">Trend, last 20 bets<\/span><b id=\"sTrend\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Paper profit, total<\/span><b id=\"sTotal\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Average per bet<\/span><b id=\"sPnl\">\u2013<\/b><span class=\"mute\" id=\"sGive\"><\/span><\/div>\n    <div><span class=\"mute\">Forecast error, board<\/span><b id=\"sBrier\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Forecast error, Kalshi<\/span><b id=\"sBrierK\">\u2013<\/b><\/div>\n    <div id=\"sOldBox\" hidden><span class=\"mute\">Forecast error, old math<\/span><b id=\"sBrierOld\">\u2013<\/b><\/div>\n  <\/div>\n  <p class=\"mute\" id=\"tardyNote\" hidden><\/p>\n  <p class=\"mute\" id=\"verNote\" hidden>These rows used the first version\u2019s math. They are kept for comparison and never counted with the new ones.<\/p>\n  <p class=\"mute\">Each paper bet is one $1 contract at the price shown, with Kalshi\u2019s fee. \u201cNo bet\u201d means neither side was cheap enough. Forecast error is lower when a forecast is better; the board has to beat Kalshi\u2019s number to be worth anything. The \u00b1 is the range luck alone could explain, shown from 20 bets.<\/p>\n  <div class=\"scroll\"><table>\n    <thead><tr><th>Closed<\/th><th>Chance up<\/th><th>Paper bet<\/th><th>Result<\/th><th>Profit<\/th><\/tr><\/thead>\n    <tbody id=\"logRows\"><\/tbody>\n  <\/table><\/div>\n  <p class=\"mute\" id=\"logEmpty\">Nothing logged yet.<\/p>\n  <div class=\"row\"><button id=\"copyCsv\">Copy as CSV<\/button><button id=\"verBtn\" hidden><\/button><button id=\"simOn\">Try simulated data<\/button><button id=\"clearLog\">Clear the scorecard<\/button><\/div>\n  <label id=\"csvWrap\" hidden>Copy this text<textarea id=\"csvOut\" rows=\"6\" readonly><\/textarea><\/label>\n  <p class=\"mute\">Every saved record, to recount on your own: <a href=\"/rows.csv\" download=\"windows.csv\">windows<\/a>, <a href=\"/minutes.csv\" download=\"minutes.csv\">prices by the minute<\/a>, <a href=\"/book.csv\" download=\"order-books.csv\">order books<\/a>, <a href=\"/metals.csv\" download=\"oil-gas-metals.csv\">oil, gas and metals books<\/a>.<\/p>\n  <p class=\"mute\" id=\"storeNote\">&nbsp;<\/p>\n<\/section>\n\n<style>\np a[download]{color:inherit}#barMoodWrap{max-width:260px;margin-bottom:14px}#barRows td{white-space:nowrap}#barRows tr.fav td:first-child{white-space:normal}@media(max-width:360px){#barCard :is(td,th):not(:first-child){padding-left:6px}#barCard table{font-size:14px}#barRows td:nth-child(2),#barRows small{white-space:normal}#barRows td:nth-child(2){min-width:58px}}#barRows tr.now td{font-weight:600}#barRows small{display:block;font-weight:400;font-size:13px;color:var(--mute)}\n<\/style>\n<section class=\"card\" id=\"barCard\" aria-label=\"Profit at other thresholds\" hidden>\n  <h2>Profit at other thresholds<\/h2>\n  <label id=\"barMoodWrap\">Market<select id=\"barMood\"><\/select><\/label>\n  <p class=\"mute\" id=\"barNote\"><\/p>\n  <table>\n    <thead><tr><th>Least edge<\/th><th>Won<\/th><th>Profit<\/th><th>Per bet<\/th><\/tr><\/thead>\n    <tbody id=\"barRows\"><\/tbody>\n  <\/table>\n  <p class=\"mute\">The board only bets by the 3\u00a2 rule. The others show what the same windows would have made with an easier or stricter rule: one $1 contract each, at the price 2 minutes in, after Kalshi\u2019s fee. \u201cAlways the favorite\u201d ignores the edge and buys whichever side costs more, in nearly every window. \u201cFavorite up to 55\u00a2\u201d buys it only at 55\u00a2 or less; the early windows gave us that idea, so \u201cNear coin flips\u201d below is its fair test. \u201cAgainst 3 in a row\u201d bets the other way after three windows settle the same. \u201c55\u00a2 + against 3\u201d makes the bets of those last two side by side, so a window can hold two. \u201cNear-certain favorite\u201d buys the favorite 8 minutes in, only at 95\u00a2 or more. The \u00b1 is the range luck alone could explain, shown from 20 bets. \u201cTrend\u201d is the share won of the last 20 bets, with an arrow for higher or lower than so far.<\/p>\n  <p class=\"mute\">The rows share many of the same bets, and one row will always look best, often just by luck. Treat it as an idea to keep testing, not a winner.<\/p>\n<\/section>\n\n<style>\n#moodRows td{vertical-align:top;white-space:nowrap}#moodRows small{display:block;font-weight:400;font-size:13px;color:var(--mute)}#moodRows th{padding-top:18px;text-align:left;font-weight:600;color:inherit;white-space:normal}\n@media(max-width:360px){#moodCard :is(td,th):not(:first-child){padding-left:6px}#moodCard table{font-size:14px}#moodRows small{white-space:normal}}\n<\/style>\n<section class=\"card\" id=\"moodCard\" aria-label=\"Calm and jumpy markets\" hidden>\n  <h2>Calm vs. jumpy markets<\/h2>\n  <p class=\"mute\" id=\"moodNote\"><\/p>\n  <table>\n    <thead><tr><th>Average per bet<\/th><th>Any edge<\/th><th>3\u00a2 rule (now)<\/th><\/tr><\/thead>\n    <tbody id=\"moodRows\"><\/tbody>\n  <\/table>\n  <p class=\"mute\">Only the new windows are a fair test. The dividing line was set just before they began, after looking at the older ones. A clear answer probably needs at least 500 bets of each kind.<\/p>\n  <p class=\"mute\">This only sorts the results. The board bets by the same 3\u00a2 rule in both kinds of market. The \u00b1 is the range luck alone could explain, shown from 20 bets. \u201cTrend\u201d is the share won of the last 20 bets, with an arrow for higher or lower than so far.<\/p>\n<\/section>\n\n<section class=\"card\" id=\"coinCard\" aria-label=\"Near coin flips test\" hidden>\n  <h2>Near coin flips: the favorite at 55\u00a2 or less<\/h2>\n  <p class=\"mute\" id=\"coinNote\" aria-live=\"polite\"><\/p>\n  <div class=\"stats\">\n    <div><span class=\"mute\">Bets won<\/span><b id=\"coinWon\">\u2013<\/b><span class=\"mute\" id=\"coinOf\"><\/span><\/div>\n    <div class=\"rate\"><span class=\"mute\">Trend, last 20 bets<\/span><b id=\"coinTrend\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Needed to break even<\/span><b id=\"coinNeed\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Paper profit, total<\/span><b id=\"coinTotal\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Average per bet<\/span><b id=\"coinAvg\">\u2013<\/b><span class=\"mute\" id=\"coinRange\"><\/span><\/div>\n  <\/div>\n  <p class=\"mute\">The bet: 2 minutes in, if the side that costs more is 55\u00a2 or less, buy one $1 contract of it at the price saved then, after Kalshi\u2019s fee.<\/p>\n  <p class=\"mute\">Decided before any of these windows opened: the first 500 bets are judged once, after about 24 days. It passes only if the average is above zero by more than its \u00b1. Until then this is a progress report.<\/p>\n  <p class=\"mute\">Earlier windows gave us the idea, so they don\u2019t count here. The board still bets by the 3\u00a2 rule.<\/p>\n<\/section>\n\n<style>\n#lateRows td{vertical-align:top}#lateRows small{display:block;font-weight:400;font-size:13px;color:var(--mute)}\n<\/style>\n<section class=\"card\" id=\"lateCard\" aria-label=\"The favorite at 2 and at 7 minutes\" hidden>\n  <h2>The favorite: 2 vs. 7 minutes in<\/h2>\n  <p class=\"mute\" id=\"lateNote\" aria-live=\"polite\"><\/p>\n  <table>\n    <thead><tr><th>Buy the favorite<\/th><th>Won<\/th><th>Per bet<\/th><\/tr><\/thead>\n    <tbody id=\"lateRows\"><\/tbody>\n  <\/table>\n  <p class=\"mute\">Both rows use the same windows: one $1 contract on whichever side cost more at that minute, at the price saved then, after Kalshi\u2019s fee. A window is left out if either minute had no favorite, or no room to win after the fee. \u201cTrend\u201d is the share won of the last 20 bets, with an arrow for higher or lower than so far.<\/p>\n  <p class=\"mute\">Decided before the first window was saved: it is judged once, at 3,000 windows, or about a month. Buying at 7 minutes passes only if its average is above zero by more than its \u00b1. Until then this is a progress report. The board still bets by the 3\u00a2 rule, 2 minutes in.<\/p>\n<\/section>\n\n<style>\n#nearRows td{vertical-align:top;white-space:nowrap}#nearRows small{display:block;font-weight:400;font-size:13px;color:var(--mute)}#nearRows th{padding-top:18px;text-align:left;font-weight:600;color:inherit;white-space:normal}\n<\/style>\n<section class=\"card\" id=\"nearCard\" aria-label=\"The favorite up to 55 cents at 2 and at 7 minutes\" hidden>\n  <h2>Favorite up to 55\u00a2: 2 vs. 7 minutes in<\/h2>\n  <p class=\"mute\" id=\"nearNote\" aria-live=\"polite\"><\/p>\n  <table>\n    <thead><tr><th>Buy it at 55\u00a2 or less<\/th><th>Won<\/th><th>Per bet<\/th><\/tr><\/thead>\n    <tbody id=\"nearRows\"><\/tbody>\n  <\/table>\n  <p class=\"mute\">Each row buys one $1 contract of the side that costs more, only if it costs 55\u00a2 or less at that minute, at the price saved then, after Kalshi\u2019s fee. Few windows are still that close at 7 minutes, so the two rows are mostly different windows. \u201cTrend\u201d is the share won of the last 20 bets, with an arrow for higher or lower than so far.<\/p>\n  <p class=\"mute\">Decided before any of the new windows opened: it is judged once, at 500 bets at 7 minutes, or about two months. Buying at 7 minutes passes only if its average is above zero by more than its \u00b1. Until then this is a progress report. The older windows are only for comparison. The board still bets by the 3\u00a2 rule, 2 minutes in.<\/p>\n<\/section>\n<style>\n#gridWrap{max-width:260px;margin-bottom:14px}#gridCard table{table-layout:fixed;border-collapse:separate;border-spacing:2px;width:100%}#gridCard :is(td,th){padding:6px 2px;text-align:center;border:0;line-height:1.35;white-space:nowrap}#gridCard :is(td,th):first-child{width:17%;text-align:left;white-space:normal}#gridRows th{font-weight:600;color:var(--ink)}\n#gridRows td{border-radius:4px;font-size:14px;color:var(--ink)}#gridRows small{display:block;font-size:12px;font-weight:400}#gridRows td.few{color:var(--mute)}#gridRows td>.arrow{margin-left:3px;font-weight:400}#gridRows td.up{background:rgba(20,150,105,.13)}#gridRows td.down{background:rgba(205,75,55,.12)}#gridRows td.far{font-weight:600}#gridRows td.up.far{background:rgba(20,150,105,.34)}#gridRows td.down.far{background:rgba(205,75,55,.32)}@media(max-width:360px){#gridCard :is(td,th){padding:6px 0}#gridRows td,#gridRows th{font-size:13px}#gridRows small{font-size:11px}#gridCard :is(td,th):first-child{width:14%}#gridRows td:has(>.arrow){font-size:12px}#gridRows td>.arrow{margin-left:1px;font-size:9px}}\n<\/style>\n<section class=\"card\" id=\"gridCard\" aria-label=\"The favorite by price limit and minute\" hidden>\n  <h2>The favorite by price limit and minute<\/h2>\n  <label id=\"gridWrap\">Show<select id=\"gridPick\"><option value=\"pay\">Profit per bet<\/option><option value=\"won\">Share of bets won<\/option><\/select><\/label>\n  <p class=\"mute\" id=\"gridNote\"><\/p>\n  <table>\n    <thead><tr><th scope=\"col\">Limit<\/th><th scope=\"col\">2 min<\/th><th scope=\"col\">5 min<\/th><th scope=\"col\">7 min<\/th><th scope=\"col\">10 min<\/th><\/tr><\/thead>\n    <tbody id=\"gridRows\"><\/tbody>\n  <\/table>\n  <p class=\"mute\" id=\"gridKey\"><\/p>\n  <p class=\"mute\">Each cell buys one $1 contract of the side that costs more at that minute, only if it costs no more than the limit, at the price saved then, after Kalshi\u2019s fee. A higher limit includes all the bets of the lower ones. The minutes don\u2019t cover the same windows, because the later looks were added later.<\/p>\n  <p class=\"mute\">This is a place to look for ideas, not a test. With this many cells a few can look good by luck, and when we tried this on older prices, the best-looking cells didn\u2019t keep it up. The fair tests are the cards above, at 55\u00a2. The board still bets by the 3\u00a2 rule, 2 minutes in.<\/p>\n<\/section>\n\n<section class=\"card\" id=\"offerCard\" aria-label=\"Lower-offer test\" hidden>\n  <h2>Lower-offer test<\/h2>\n  <p class=\"mute\" id=\"offerNote\"><\/p>\n  <div class=\"scroll\"><table id=\"offerTable\">\n    <thead><tr><th>Paper offer<\/th><th>Filled<\/th><th>Average per window<\/th><\/tr><\/thead>\n    <tbody id=\"offerRows\"><\/tbody>\n  <\/table><\/div>\n  <p class=\"mute\">When the board thinks a side is worth more than it costs, by any amount, it also pretends to offer 1\u00a2 and 2\u00a2 less, and leaves the offer up until a minute before the close. The first number counts only sure fills, where sellers went below the offer. The second also counts times they only reached it, when others may have been ahead of you. An unfilled offer counts as 0\u00a2. Paying the asking price includes Kalshi\u2019s fee; waiting offers are counted without one. For the offers, the share won counts only sure fills. \u201cTrend\u201d is the share won of the last 20 bets, with an arrow for higher or lower than so far.<\/p>\n<\/section>\n\n<section class=\"card\" aria-label=\"Data feeds\">\n  <h2>Data feeds<\/h2>\n  <div class=\"scroll\"><table><thead><tr><th>Feed<\/th><th>Status<\/th><\/tr><\/thead><tbody id=\"feedRows\"><\/tbody><\/table><\/div>\n  <div class=\"row\" id=\"awakeRow\" hidden><button id=\"awake\">Keep the screen on<\/button><\/div>\n  <p class=\"mute\" id=\"awakeNote\" hidden>Windows are only logged while this page is open and on screen.<\/p>\n<\/section>\n\n<details class=\"card\">\n  <summary>How it works, and its limits<\/summary>\n  <ul class=\"mute\">\n    <li>A window settles up if Bitcoin\u2019s average price over its last minute is at or above the target.<\/li>\n    <li>The chance of settling up comes from a plain random-walk estimate: how far the price is from the target, how much it usually moves in a minute, and how long is left. It knows nothing the market doesn\u2019t.<\/li>\n    <li>Kalshi settles on the CF Benchmarks index. This board uses the middle of three exchange prices. Each window it compares its own prices with Kalshi\u2019s target over the same minute, and adds the usual difference. What is left can still flip a close call.<\/li>\n    <li>The usual move is measured from Coinbase\u2019s last two hours, with recent minutes counting more.<\/li>\n    <li>The fee is Kalshi\u2019s 7% \u00d7 price \u00d7 (1 \u2212 price), rounded up to a whole cent for a one-contract order.<\/li>\n    <li>Tap a window\u2019s time in the scorecard to see everything that was saved about it.<\/li>\n    <li>Signals and paper results only. Nothing here places orders, and a good paper record is not a promise.<\/li>\n  <\/ul>\n<\/details>\n<\/main>\n\n<script>\n\"use strict\";\nconst $ = (id) => document.getElementById(id);\nconst IN_CLAUDE = typeof window.claude?.use === \"function\";\nconst STALE = 180, KALSHI = \"https://external-api-read.kalshi.com/trade-api/v2\";\nconst LIVE_STALE = 20, QUIET = 15e3;      // live: seconds a Bitcoin price stays good, and ms Kalshi may go without answering\nconst S = {mode: IN_CLAUDE ? \"paper\" : \"live\", proxy: false, buf: [], spot: null, spotAt: 0, sigma: null, sigmaFrom: \"\", market: null, book: null,\n           feeds: {}, rows: [], ver: 2, basis: {v: 0, n: 0}, basisList: [], cloudBasis: null, manual: {spot: \"\", target: \"\", up: \"\", down: \"\"}, typedAt: 0, typedFor: null, sim: null, db: null};\nconst now = () => Date.now();\nconst usd = (v, d = 2) => v == null || !isFinite(v) ? \"\u2013\" : \"$\" + v.toLocaleString(\"en-US\", {minimumFractionDigits: d, maximumFractionDigits: d});\nconst cents = (v, sign) => v == null || !isFinite(v) ? \"\u2013\" : (sign && v > 0 ? \"+\" : v < 0 ? \"\u2212\" : \"\") + Math.abs(v).toFixed(1) + \"\u00a2\";\nconst tidy = (v, sign) => cents(v, sign).replace(\".0\u00a2\", \"\u00a2\");\nconst hm = (t) => new Date(t).toLocaleTimeString([], {hour: \"numeric\", minute: \"2-digit\"});\nconst when = (t) => new Date(t).toDateString() === new Date().toDateString() ? hm(t) : new Date(t).toLocaleDateString([], {month: \"numeric\", day: \"numeric\"}) + \", \" + hm(t);\nconst num = (s) => { const v = parseFloat(String(s).replace(/[$,\u00a2\\s]/g, \"\")); return isFinite(v) ? v : null; };\n\n// ---------- the model (pure functions). The Cloudflare version's background logger is built from this same block.\n//<model>\nconst WINDOW = 900e3, MIN_EDGE = 3, SNAP_AFTER = 120, SNAP_BEFORE = 120;      // a window is logged once: from 2 minutes in, until 2 minutes are left\nconst VER = 2;                                      // version of the math. Rows from different versions are never counted together.\nconst PRE = 60, BASIS_KEEP = 8, LAMBDA = 0.94;\nconst closeOf = (t) => Math.floor(t / WINDOW) * WINDOW + WINDOW;\nfunction normCdf(x) {\n  const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804014327 * Math.exp(-x * x / 2);\n  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));\n  return x > 0 ? 1 - p : p;\n}\n// sigma: typical move in dollars over one second. avgSoFar: the average price since the last minute began.\nfunction chanceUp({spot, target, secsLeft, sigma, avgSoFar}) {\n  if (![spot, target, secsLeft, sigma].every(isFinite) || sigma <= 0) return null;\n  let mean = spot, sd;\n  if (secsLeft >= 60) sd = sigma * Math.sqrt(secsLeft - 40);          // drift until the last minute, then an average over it\n  else {\n    const seen = 60 - Math.max(secsLeft, 0);\n    mean = (seen * (isFinite(avgSoFar) ? avgSoFar : spot) + Math.max(secsLeft, 0) * spot) / 60;\n    sd = sigma * Math.sqrt(Math.pow(Math.max(secsLeft, 0), 3) / 3) / 60;\n  }\n  if (sd < 1e-9) return mean >= target ? 1 : 0;\n  return 1 - normCdf((target - mean) / sd);\n}\n// Kalshi's fee on one contract, in cents: 7% x price x (1 - price), rounded up to a whole cent per order.\nconst fee = (priceCents) => Math.ceil(7 * (priceCents / 100) * (1 - priceCents / 100) - 1e-9);\nfunction verdict(pUp, upAsk, downAsk) {\n  const side = (fair, ask) => ask > 0 && ask < 100 ? {fair, ask, fee: fee(ask), edge: fair - ask - fee(ask)} : {fair, ask: null, fee: null, edge: null};\n  const up = side(pUp * 100, upAsk), down = side((1 - pUp) * 100, downAsk);\n  let pick = null;\n  if (up.edge != null && up.edge >= MIN_EDGE && (down.edge == null || up.edge >= down.edge)) pick = \"up\";\n  else if (down.edge != null && down.edge >= MIN_EDGE) pick = \"down\";\n  return {up, down, pick};\n}\nfunction sigmaFromSeries(prices, stepSecs) {\n  const d = [];\n  for (let i = 1; i < prices.length; i++) d.push(prices[i] - prices[i - 1]);\n  if (d.length < 8) return null;\n  const m = d.reduce((a, b) => a + b, 0) / d.length;\n  return Math.sqrt(d.reduce((a, b) => a + (b - m) * (b - m), 0) / (d.length - 1)) / Math.sqrt(stepSecs);\n}\n// The same thing with recent minutes counting more: each older minute gets 6% less weight. Needs one price a minute.\n// Checked on 67,000 past windows (2025 to choose it, 2026 to confirm it) against counting the last hour equally.\nfunction sigmaRecent(prices, stepSecs) {\n  let sum = 0, all = 0, w = 1, n = 0;\n  for (let i = prices.length - 1; i > 0 && n < 120; i--, n++) { const d = prices[i] - prices[i - 1]; sum += w * d * d; all += w; w *= LAMBDA; }\n  if (n < 30) return null;\n  return Math.max(Math.sqrt(sum / all), prices[prices.length - 1] * 2 / 60000) / Math.sqrt(stepSecs);     // never call the market dead still\n}\nfunction median(a) { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }\nfunction bestKalshi(m) {\n  const c = (s) => { const v = parseFloat(s); return isFinite(v) && v > 0 ? Math.round(v * 1000) / 10 : null; };\n  return {ticker: m.ticker, target: +m.floor_strike, close: Date.parse(m.close_time), open: Date.parse(m.open_time), upAsk: c(m.yes_ask_dollars), downAsk: c(m.no_ask_dollars), status: m.status};\n}\n// The open contract for right now, from Kalshi's market list. One whose target is not set yet does not count.\nfunction openMarket(j, t) {\n  const m = (j.markets || []).map(bestKalshi).filter((m) => m.close > t && !(m.open > t) && m.target > 0).sort((a, b) => a.close - b.close)[0];\n  if (!m) throw new Error(\"no open 15-minute market\");\n  return m;\n}\n// Kalshi lists only buyers. A seller of Up at 27 is a buyer of Down at 73.\nfunction bookSides(j) {\n  const lv = (a) => (a || []).map(([p, n]) => [Math.round(parseFloat(p) * 1000) / 10, parseFloat(n)]).filter(([p, n]) => p > 0 && n > 0);\n  const yes = lv(j.orderbook_fp?.yes_dollars), no = lv(j.orderbook_fp?.no_dollars);\n  const bids = yes.slice(-5).reverse(), asks = no.slice(-5).reverse().map(([p, n]) => [Math.round((100 - p) * 10) / 10, n]);\n  return {bids, asks, upSize: asks[0] ? asks[0][1] : null, downSize: bids[0] ? bids[0][1] : null, upAsk: asks[0] ? asks[0][0] : null, downAsk: bids[0] ? Math.round((100 - bids[0][0]) * 10) / 10 : null};\n}\nfunction hourOf(j) { return [...j].sort((a, b) => a[0] - b[0]).slice(-61); }\n// Coinbase's finished 1-minute prices, oldest first. The minute still running is left out.\nfunction minutesOf(j, t) { return [...j].filter((r) => r[0] * 1000 + 60e3 <= t).sort((a, b) => a[0] - b[0]).slice(-121); }\n// One exchange's price: halfway between its best buyer and seller, which is what Kalshi's index is built from. \"last\" is its last trade.\nfunction quote(name, j) {\n  const k = name === \"kraken\" ? Object.values(j.result)[0] : null;\n  const [bid, ask, last] = k ? [k.b?.[0], k.a?.[0], k.c?.[0]] : name === \"coinbase\" ? [j.bid, j.ask, j.price] : [j.bid, j.ask, j.last];\n  const b = +bid, a = +ask, l = +last > 0 ? +last : null;\n  return {mid: b > 0 && a >= b && (a - b) / b < 0.005 ? (a + b) / 2 : l, last: l};\n}\n// Kalshi's target is its index's own average over the minute before the window opened. Our prices over that same minute show\n// how far our exchanges sit from the index. samples: [{t, p}]. Returns dollars to add to our price, or null if it can't be measured.\nfunction measureBasis(samples, open, target) {\n  const s = samples.filter((x) => x.t >= open - PRE * 1000 && x.t <= open);\n  if (s.length < 4 || s[s.length - 1].t - s[0].t < PRE * 1000 * 0.6) return null;\n  const b = target - s.reduce((a, x) => a + x.p, 0) / s.length;\n  return Math.abs(b) < target * 0.003 ? +b.toFixed(2) : null;\n}\n// list: [{close, b}]. The middle of the last 8 measurements from the past 3 hours; zero until there is one.\nfunction basisOf(list, t) {\n  const near = (list || []).filter((x) => x.close > t - 3 * 3600e3).slice(-BASIS_KEEP).map((x) => x.b);\n  return near.length ? {v: +median(near).toFixed(2), n: near.length} : {v: 0, n: 0};\n}\nconst rowId = (close, ticker) => (ticker || \"w\") + \"-\" + new Date(close).toISOString().slice(0, 16).replace(/[-:T]/g, \"\");\n// more: whatever else was seen at that moment, saved with the row so a wrong call can be explained later\nfunction makeRow(v, pick, source, more) {\n  const side = pick === \"up\" ? v.v.up : pick === \"down\" ? v.v.down : null;\n  if (pick && (!side || side.ask == null)) return null;\n  return {id: rowId(v.close, v.ticker), ticker: v.ticker, close: v.close, loggedAt: v.t, pUp: +v.pUp.toFixed(4), upAsk: v.upAsk, downAsk: v.downAsk,\n          pick, cost: side ? +(side.ask + side.fee).toFixed(2) : null, edge: side ? +side.edge.toFixed(2) : null, result: null, pnl: null, source, ver: VER, ...more};\n}\nfunction bookResult(r, wentUp) {\n  r.result = wentUp ? \"up\" : \"down\";\n  r.pnl = r.pick ? +((r.pick === r.result ? 100 : 0) - r.cost).toFixed(2) : null;\n  return r;\n}\n//<\/model>\nwindow.fvb = {normCdf, chanceUp, fee, verdict, sigmaFromSeries, sigmaRecent, quote, measureBasis, basisOf, S};\n\n// ---------- what the board believes right now\nconst quiet = () => S.mode === \"live\" && (!S.market || now() - Math.min(S.market.at, S.market.close) > QUIET);      // Kalshi has stopped answering, so its last prices no longer count\nconst sell = (ask) => ask > 0 && ask < 100 ? ask : null;                                  // null when nobody is selling\nconst oldBy = (secs) => secs < 90 ? Math.round(secs) + \" s\" : Math.round(secs / 60) + \" min\";\nfunction view() {\n  const t = now();\n  let spot = S.spot, target = null, upAsk = null, downAsk = null, close = closeOf(t), ticker = null, age = (t - S.spotAt) / 1000;\n  const silent = quiet(); let limit = S.mode === \"live\" ? LIVE_STALE : STALE;\n  if (S.market && (S.mode !== \"live\" || S.market.close > t)) ({target, upAsk, downAsk, close, ticker} = S.market);\n  if (silent) upAsk = downAsk = ticker = null;\n  let basis = S.mode === \"live\" ? (cloudOn() && S.cloudBasis) || basisOf(S.basisList, t) : {v: 0, n: 0};\n  if (S.mode === \"paper\" || silent) {\n    const m = S.manual, typed = num(m.spot);\n    if (typed != null) { spot = typed; basis = {v: 0, n: 0}; age = (t - S.typedAt) / 1000; limit = STALE; }\n    target = num(m.target) ?? target; upAsk = num(m.up) ?? upAsk; downAsk = num(m.down) ?? downAsk;\n  }\n  const secsLeft = (close - t) / 1000;\n  const last = S.buf.filter((b) => b.t >= close - 60e3 && b.t <= t);\n  const avgSoFar = last.length ? last.reduce((a, b) => a + b.p, 0) / last.length : spot;\n  const pUp = spot != null && target != null ? chanceUp({spot: spot + basis.v, target, secsLeft, sigma: S.sigma, avgSoFar: avgSoFar + basis.v}) : null;\n  const fresh = age <= limit;\n  return {t, spot, basis, age, fresh, target, upAsk, downAsk, close, ticker, secsLeft, pUp, v: pUp == null ? null : verdict(pUp, fresh ? upAsk : null, fresh ? downAsk : null)};\n}\n\n// ---------- scorecard\nfunction settle(r, wentUp) { save(bookResult(r, wentUp)); }\nfunction logRow(v, pick, manual) {\n  const more = S.mode === \"live\" && !manual ? {spot: +v.spot.toFixed(2), target: v.target, basis: v.basis.v, basisN: v.basis.n, move: +(S.sigma * Math.sqrt(60)).toFixed(2)} : {};\n  const r = makeRow(v, pick, S.mode === \"demo\" ? \"sim\" : manual ? \"typed\" : \"live\", more);\n  if (r && manual) r.id += \"-\" + v.t;      // several typed entries can share a window\n  if (r) save(r);\n  return r;\n}\nfunction save(r) {\n  const i = S.rows.findIndex((x) => x.id === r.id);\n  if (i >= 0) S.rows[i] = r; else S.rows.push(r);\n  S.rows.sort((a, b) => b.close - a.close);\n  keep();\n  if (S.db && r.source !== \"sim\") S.db.doc(\"bets/\" + r.id).set(r).catch(() => { $(\"storeNote\").textContent = \"That row could not be saved to Claude. It is kept in this browser only.\"; });\n  drawLog();\n}\n// This browser keeps its own rows. Rows logged by Cloudflare live there, and made-up rows are never kept.\nfunction keep() { try { localStorage.setItem(\"fvb.rows.v1\", JSON.stringify(S.rows.filter((r) => r.source !== \"cloud\" && r.source !== \"sim\").slice(0, 2000))); } catch {} }\nconst real = (r) => r.source !== \"sim\";\nconst shown = () => S.mode === \"demo\" ? S.rows.filter((r) => !real(r)) : S.rows.filter((r) => real(r) && (r.ver || 1) === S.ver);      // simulated, old and new rows are never counted together\n// A window whose prices were read more than 10 seconds after the 2-minute mark is late, mostly on Dec 23 and 24, 2026. It never counts at its late\n// price. Rules that go by the price alone use Kalshi\u2019s own price from the mark, sent by the host as S.marks. Rules that go by the forecast\n// leave it out, because the forecast was late too. The same goes for the later looks. Decided Jan 1, 2027. Saved rows and the running tests are not changed.\nconst TARDY = 10e3;\nconst lateBy = (r, l) => (l ? l.t : r.loggedAt) - (r.close - WINDOW + (l ? l.s : SNAP_AFTER) * 1000);      // milliseconds. l: one of the later looks\nfunction fair(r) {\n  if (r.source !== \"cloud\" || r.ver !== VER) return r;\n  const late = lateBy(r) > TARDY, looks = (r.looks || []).some((l) => lateBy(r, l) > TARDY); if (!late && !looks) return r;\n  const at = (s) => { const [upAsk, downAsk] = S.marks?.get(r.close + \"/\" + s) || []; return {upAsk: upAsk ?? null, downAsk: downAsk ?? null, late: true}; };\n  return {...r, saved: r, ...(looks ? {looks: r.looks.map((l) => lateBy(r, l) > TARDY ? {...l, ...at(l.s)} : l)} : {}), ...(late ? at(SNAP_AFTER) : {})};\n}\nconst counted = () => shown().map(fair);      // what the scorecard, the thresholds, the $1,000 card and the grid count. The running tests read shown()\nfunction tardyText(rows, looks) {      // one or two sentences for a card, or nothing\n  const n = rows.filter((r) => r.late || (looks && (r.looks || []).some((l) => l.late))).length, bare = rows.filter((r) => r.late && r.result && r.upAsk == null).length, many = (k, one, more) => k.toLocaleString(\"en-US\") + \" \" + (k === 1 ? one : more);\n  return !n ? \"\" : many(n, \"window was\", \"windows were\") + \" read more than 10 seconds late. \" + (looks ? \"Late prices are swapped for Kalshi\u2019s own from the right minute.\" : \"Edge rules leave \" + (n === 1 ? \"it\" : \"them\") + \" out. The other rules use Kalshi\u2019s own price from the 2-minute mark.\") + (bare ? \" For \" + many(bare, \"window\", \"windows\") + \" that price isn\u2019t here, so no rule counts \" + (bare === 1 ? \"it.\" : \"them.\") : \"\");\n}\nconst hitsOf = (bets) => [...bets].sort((a, b) => a.close - b.close).map((r) => r.pick === r.result);      // won or not, oldest first\nfunction stats(rows = shown()) {\n  const settled = rows.filter((r) => r.result), done = settled.filter((r) => !r.late), bets = betsIn(settled), avg = bets.length ? bets.reduce((a, r) => a + r.pnl, 0) / bets.length : null;\n  const brier = (f) => done.length ? done.reduce((a, r) => a + Math.pow(f(r) - (r.result === \"up\" ? 1 : 0), 2), 0) / done.length : null;\n  const mk = done.filter((r) => r.upAsk > 0 && r.downAsk > 0);\n  return {n: rows.filter((r) => !r.out).length, bets: bets.length, won: bets.filter((r) => r.pick === r.result).length, hits: hitsOf(bets), pnl: avg, range: settled.some((r) => r.bets) ? pairRange(bets, avg) : bets.length >= BAR_RANGE ? 1.96 * Math.sqrt(bets.reduce((a, r) => a + (r.pnl - avg) * (r.pnl - avg), 0) / (bets.length - 1) / bets.length) : null, total: bets.length ? bets.reduce((a, r) => a + r.pnl, 0) : null,\n          brierOld: done.length && done.every((r) => r.pOld != null) ? brier((r) => r.pOld) : null,\n          brier: brier((r) => r.pUp), brierK: mk.length === done.length && done.length ? brier((r) => (r.upAsk + 100 - r.downAsk) / 200) : null};\n}\nfunction drawLog() {\n  const min = bar(), mood = S.ver === VER ? S.logMood || \"all\" : \"all\", time = framed(shown().filter((r) => r.result).sort((a, b) => a.close - b.close), S.ver === VER ? S.logFrame : \"all\"), long = time.frame[3];\n  const rows = counted().filter(inMood(mood)).filter((r) => r.close > time.last - time.frame[2]).map((r) => atBar(r, min)), s = stats(rows), body = $(\"logRows\");      // the open window is newer than the last settled one, so it stays\n  $(\"barPickWrap\").hidden = $(\"logMoodWrap\").hidden = S.ver !== VER; $(\"whatIf\").hidden = min === MIN_EDGE && mood === \"all\" && !long; $(\"logFrames\").hidden = S.ver !== VER || !time.last; showFrames(\"logFrames\", \"logFrameNote\", time); if ($(\"logFrames\").hidden) $(\"logFrameNote\").hidden = true;\n  $(\"whatIf\").textContent = (min === MIN_EDGE ? \"\" : \"What if: the board really bets by the \" + MIN_EDGE + \"\u00a2 rule. These are the bets the same windows would have made \" + (min === FAV ? \"by always buying the favorite, the side that costs more\" : min === NEAR ? \"by buying the favorite only when it costs \" + COIN + \"\u00a2 or less\" : min === SURE ? \"by buying the favorite 8 minutes in, only when it costs 95\u00a2 or more\" : min === RUN ? \"by betting the other way after three windows in a row settle the same\" : min === BOTH ? \"by running \u201c\" + barName(NEAR) + \"\u201d and \u201c\" + barName(RUN) + \"\u201d side by side, one $1 contract each\" : min === 0 ? \"with any edge at all\" : \"at \" + min + \"\u00a2\") + \". \" + (min === NEAR ? \"The early windows gave us this idea, so \u201cNear coin flips\u201d below is the fair test. \" : min === RUN ? \"\u201cStrategy tournament\u201d above is the fair test, on windows since Dec 28. \" : min === BOTH ? \"When both bet, the window counts as two bets. On opposite sides one wins and one loses, about 5\u00a2 down for the pair. It has no test of its own: \u201cNear coin flips\u201d and \u201cStrategy tournament\u201d test the two halves. \" : min === SURE ? \"Its own card above is the fair test. Here a single contract pays a fee rounded up to 1\u00a2; that card uses the smaller fee of a bigger order. The newest window is added a little later.\" + (S.race?.sure?.noPrices ? \" \" + S.race.sure.noPrices.toLocaleString(\"en-US\") + \" windows have no minute prices yet and are skipped.\" : \"\") + \" \" : \"\") + (mood === \"all\" && !long ? \"Forecast error and the CSV stay the same.\" : \"\")) +\n    (mood === \"all\" ? \"\" : \"Only \" + mood + \" windows are counted, forecast error included: a typical 1-minute move \" + (mood === \"jumpy\" ? \"of at least\" : \"under\") + \" 0.06% of the price. \u201cCalm vs. jumpy markets\u201d is the fair test of that. \") +\n    (!long ? \"\" : mood === \"all\" ? \"Only windows from the last \" + long + \" are counted, forecast error included. \" : \"Of those, only the last \" + long + \". \") + (mood === \"all\" && !long ? \"\" : \"The CSV keeps every window.\");\n  const tardy = tardyText(rows); $(\"tardyNote\").hidden = !tardy; $(\"tardyNote\").textContent = tardy && tardy + \" Forecast error leaves late windows out.\";\n  drawOffers(); drawBars(); drawMood(); drawCoin(); drawLate(); drawNear(); drawGrid(); drawBitcoin(true); drawGrow(); drawRace();\n  $(\"sN\").textContent = s.n; $(\"sBets\").textContent = s.bets;\n  $(\"sWin\").textContent = s.bets ? s.won + \" of \" + s.bets : \"\u2013\"; $(\"sRate\").textContent = s.bets ? winRate(s.hits).now + \"%\" : \"\u2013\"; trendInto($(\"sTrend\"), s.hits, \"\");\n  $(\"sPnl\").textContent = cents(s.pnl, true); $(\"sPnl\").className = s.pnl > 0 ? \"win\" : s.pnl < 0 ? \"loss\" : \"\"; $(\"sGive\").textContent = s.range == null ? \"\" : \"\u00b1 \" + s.range.toFixed(1) + \"\u00a2\";\n  $(\"sTotal\").textContent = cents(s.total, true); $(\"sTotal\").className = s.total > 0 ? \"win\" : s.total < 0 ? \"loss\" : \"\";\n  $(\"sOldBox\").hidden = s.brierOld == null; $(\"sBrierOld\").textContent = s.brierOld == null ? \"\u2013\" : s.brierOld.toFixed(3);\n  const older = S.rows.filter((r) => real(r) && (r.ver || 1) !== VER), b = $(\"verBtn\");\n  b.hidden = !older.length || S.mode === \"demo\"; b.textContent = S.ver === VER ? \"Show the first version\u2019s scorecard (\" + older.length + \")\" : \"Back to the current scorecard\";\n  $(\"verNote\").hidden = S.ver === VER || S.mode === \"demo\";\n  $(\"sBrier\").textContent = s.brier == null ? \"\u2013\" : s.brier.toFixed(3); $(\"sBrierK\").textContent = s.brierK == null ? \"\u2013\" : s.brierK.toFixed(3);\n  $(\"logEmpty\").hidden = rows.length > 0; $(\"logEmpty\").textContent = mood === \"all\" ? \"Nothing logged yet.\" : \"No \" + mood + \" windows \" + (long ? \"in the last \" + long + \".\" : \"yet.\");\n  let day = new Date().toDateString();\n  body.closest(\"table\").classList.toggle(\"tight\", min === SURE || min === BOTH);      // prices with a decimal, and the sum of two bets, make wider rows\n  body.replaceChildren(...rows.slice(0, 60).map((r) => {\n    const heads = [], d = new Date(r.close - 1).toDateString();      // a heading when the rows move to another day\n    if (d !== day) { day = d; const h = document.createElement(\"tr\"), td = document.createElement(\"td\"); td.colSpan = 5; td.className = \"day\"; td.textContent = new Date(r.close - 1).toLocaleDateString([], {weekday: \"short\", month: \"short\", day: \"numeric\"}); h.append(td); heads.push(h); }\n    const tr = document.createElement(\"tr\"), cell = (txt, cls) => { const td = document.createElement(\"td\"); td.textContent = txt; if (cls) td.className = cls; tr.append(td); return td; };\n    if (r.spot != null) {\n      const b = document.createElement(\"button\"), td = cell(\"\"); b.className = \"more\"; b.textContent = hm(r.close);\n      const open = S.openRow === r.id; b.setAttribute(\"aria-expanded\", open); b.addEventListener(\"click\", () => { S.openRow = open ? null : r.id; drawLog(); }); td.append(b);\n    } else cell(hm(r.close) + (r.source === \"sim\" ? \" (simulated)\" : \"\")); if (r.late) { const tag = document.createElement(\"small\"); tag.textContent = \"late\"; tr.firstChild.append(tag); } cell(Math.round(r.pUp * 100) + \"%\");\n    const said = (b) => (b.pick === \"up\" ? \"Up \" : \"Down \") + tidy(b.cost);\n    if (r.bets?.length > 1) cell(\"\").append(...r.bets.map((b) => { const d = document.createElement(\"div\"); d.textContent = said(b); return d; })); else cell(r.out ? \"\u2013\" : r.pick ? said(r) : \"Pass\");\n    const res = cell(r.result ? (r.result === \"up\" ? \"Up\" : \"Down\") : \"\");\n    if (!r.result && r.source === \"cloud\") res.textContent = r.close < now() ? \"waiting\" : \"open\";\n    else if (!r.result && r.close < now()) for (const [label, up] of [[\"Settled up\", true], [\"Settled down\", false]]) {\n      const b = document.createElement(\"button\"); b.textContent = label; b.addEventListener(\"click\", () => settle(S.rows.find((x) => x.id === r.id), up)); res.append(b, \" \");\n    } else if (!r.result) res.textContent = \"open\";\n    cell(r.pnl != null ? tidy(r.pnl, true) : r.pick ? \"\u2013\" : r.out ? \"left out\" : \"no bet\", r.pnl > 0 ? \"win\" : r.pnl < 0 ? \"loss\" : r.pick ? \"\" : \"none\");\n    if (S.openRow !== r.id || r.spot == null) return [...heads, tr];\n    const extra = document.createElement(\"tr\"), td = document.createElement(\"td\"); td.colSpan = 5; td.className = \"detail\"; td.append(...detail(r.saved || r, r)); extra.append(td);\n    return [...heads, tr, extra];\n  }).flat());\n}\n// Everything saved about one window, in words.\nfunction detail(r, now = r) {      // r: as it was saved. now: with the prices that count, when some were late\n  const line = (txt) => { const d = document.createElement(\"div\"); d.textContent = txt; return d; };\n  const out = [line(\"Bitcoin \" + usd(r.spot) + \", target \" + usd(r.target) + \".\")];\n  out.push(line(r.basisN ? \"Matched to Kalshi\u2019s index by adding \" + signed(r.basis) + \" (from \" + r.basisN + (r.basisN === 1 ? \" window).\" : \" windows).\") : \"No match to Kalshi\u2019s index yet, so nothing was added.\"));\n  out.push(line(\"Typical 1-minute move \" + usd(r.move, 0) + \". Up cost \" + cents(r.upAsk) + (r.upSize != null ? \" (\" + Math.round(r.upSize).toLocaleString(\"en-US\") + \" offered)\" : \"\") + \", Down \" + cents(r.downAsk) + (r.downSize != null ? \" (\" + Math.round(r.downSize).toLocaleString(\"en-US\") + \")\" : \"\") + \".\"));\n  if (now.late) out.push(line(\"These prices were read \" + Math.round(lateBy(r) / 1000) + \" seconds late. \" + (now.upAsk == null ? \"Kalshi\u2019s own price from the 2-minute mark isn\u2019t here, so no rule counts this window.\" : \"At the 2-minute mark Kalshi\u2019s own record had Up at \" + cents(now.upAsk) + \" and Down at \" + cents(now.downAsk) + \".\")));\n  if (now.two) out.push(line(now.two.map((b, k) => barName([NEAR, RUN][k]) + \": \" + (b.pick ? (b.pick === \"up\" ? \"Up\" : \"Down\") + \" for \" + tidy(b.cost) + \" with the fee\" + (b.pnl != null ? \", \" + tidy(b.pnl, true) : \"\") : \"no bet\")).join(\". \") + \".\"));\n  if (r.pOld != null) out.push(line(\"The old math would have said \" + Math.round(r.pOld * 100) + \"% up.\"));\n  for (const l of r.looks || []) out.push(line(\"At \" + Math.round(l.s / 60) + \" min: Bitcoin \" + usd(l.spot) + \", chance up \" + Math.round(l.pUp * 100) + \"%, Up cost \" + cents(l.upAsk) + \", Down \" + cents(l.downAsk) + \".\"));\n  if (r.behind >= 2) out.push(line(\"The price history was \" + r.behind + \" minutes behind, so the usual move is out of date.\"));\n  for (const o of r.offers || []) out.push(line(\"Paper offers at \" + o.s / 60 + \" min: \" + (o.side === \"up\" ? \"Up\" : \"Down\") + \" at \" + o.at.map((p, i) => tidy(p) + (o.touched ? o.passed[i] ? \" (filled)\" : o.touched[i] ? \" (may have filled)\" : \" (not filled)\" : \"\")).join(\" and \") + \", asking price \" + tidy(o.ask) + \".\"));\n  if (r.final != null) out.push(line(\"Kalshi\u2019s closing average: \" + usd(r.final) + \".\"));\n  return out;\n}\n// Two shares of bets won, for every strategy on the page: all its settled bets so far, and its last TREND ones. hits: won or not, oldest first.\nconst TREND = 20;\nfunction winRate(hits) {\n  const share = (a) => Math.round(100 * a.filter(Boolean).length / a.length), now = hits.length ? share(hits) : null, last = hits.length > TREND ? share(hits.slice(-TREND)) : null;\n  return {n: hits.length, now, last, move: last == null ? null : Math.sign(last - now)};\n}\nfunction trendArrow(move) {\n  const a = document.createElement(\"i\"); a.textContent = move > 0 ? \"\u25b2\" : move < 0 ? \"\u25bc\" : \"=\"; a.className = \"arrow \" + (move > 0 ? \"win\" : move < 0 ? \"loss\" : \"\"); a.setAttribute(\"role\", \"img\"); a.setAttribute(\"aria-label\", move > 0 ? \"up\" : move < 0 ? \"down\" : \"level\"); return a;\n}\n// The trend with its arrow: up, down or level against the share won so far.\nfunction trendInto(el, hits, lead = \"trend \") {\n  const t = winRate(hits); el.textContent = t.last == null ? lead + (lead ? \"too few\" : \"\u2013\") : lead + t.last + \"%\\u00a0\";\n  if (t.last != null) el.append(trendArrow(t.move));\n  return el;\n}\nconst trendLine = (hits, lead) => { const small = document.createElement(\"small\"); small.className = \"rate\"; return trendInto(small, hits, lead); };\n// A table cell: the share won, the count, and the trend.\nfunction wonCell(td, hits) {\n  const t = winRate(hits), share = document.createElement(\"span\"), small = document.createElement(\"small\"); share.className = \"rate\"; share.textContent = t.now + \"%\"; small.textContent = hits.filter(Boolean).length.toLocaleString(\"en-US\") + \" of \" + t.n.toLocaleString(\"en-US\"); td.append(share, small, trendLine(hits)); return td;\n}\n// Paper profit if the board had asked for a smaller or bigger edge. Worked out from what each window saved, so no row is changed.\n// The board's own threshold uses the bets it really logged, so that row always matches the scorecard.\nconst BARS = [0, 1, 2, 3, 4, 5, 7, 10], BAR_RANGE = 20;      // edges in cents, and how many bets before a range is shown\nconst FAV = \"fav\", NEAR = \"near\", RUN = \"run\", BOTH = \"both\", SURE = \"sure\", NAMED = [FAV, NEAR, RUN, BOTH, SURE], RULES = [...BARS, ...NAMED];      // the choices on the scorecard's menu and the rows of the thresholds card. NEAR: the favorite at COIN cents or less. RUN: against 3 in a row. BOTH: those two side by side, a bet each. SURE: the near-certain favorite, whose prices come from the host\nconst rulesNow = () => RULES.filter((min) => min !== SURE || S.sureAt);      // left out until its prices are here\nconst favorite = (r) => r.upAsk > r.downAsk ? \"up\" : r.downAsk > r.upAsk ? \"down\" : null;      // the side that costs more\n// Against 3 in a row: the other side, once the three windows just before this one have all settled the same way. It looks at every saved\n// window, whatever market or time range is showing. The results are listed once per redraw, not once per row.\nlet settledAs = null;\nfunction against(r) {\n  if (!settledAs) { settledAs = new Map(shown().filter((x) => x.result).map((x) => [x.close, x.result])); queueMicrotask(() => { settledAs = null; }); }\n  const [a, b, c] = [1, 2, 3].map((n) => settledAs.get(r.close - n * WINDOW));\n  return a && a === b && a === c ? a === \"up\" ? \"down\" : \"up\" : null;\n}\nconst barName = (min) => min === BOTH ? COIN + \"\u00a2 + against 3\" : min === SURE ? \"Near-certain favorite\" : min === RUN ? \"Against 3 in a row\" : min === FAV ? \"Always the favorite\" : min === NEAR ? \"Favorite up to \" + COIN + \"\u00a2\" : min === 0 ? \"Any edge\" : min + \"\u00a2\" + (min === MIN_EDGE ? \" (now)\" : \"\");\n// A copy of a row with the bet another threshold would have made. The row itself is never changed.\nfunction atBar(r, min) {\n  if (r.late && min !== SURE && (typeof min === \"number\" || r.upAsk == null || r.downAsk == null)) return {...r, out: true, pick: null, cost: null, edge: null, pnl: null};      // late: see fair() above\n  if (min === MIN_EDGE) return r;\n  if (min === BOTH) { const two = [NEAR, RUN].map((k) => atBar(r, k)), bets = two.filter((b) => b.pick), sum = (k) => bets.length && bets.every((b) => b[k] != null) ? +bets.reduce((a, b) => a + b[k], 0).toFixed(2) : null; return {...r, two, bets, pick: bets.length ? bets[0].pick : null, cost: sum(\"cost\"), edge: null, pnl: sum(\"pnl\")}; }      // up to two bets in a window\n  if (min === SURE) { const q = S.sureAt?.get(r.close), cost = q ? +(q.ask + fee(q.ask)).toFixed(2) : null; return {...r, pick: q ? q.side : null, cost, edge: null, pnl: q && r.result ? +((q.side === r.result ? 100 : 0) - cost).toFixed(2) : null}; }\n  const v = verdict(r.pUp, r.upAsk, r.downAsk), side = min === RUN ? against(r) : min === FAV || min === NEAR ? favorite(r) : (v.up.edge ?? -99) >= (v.down.edge ?? -99) ? \"up\" : \"down\", b = v[side] || {};\n  const edge = b.edge == null ? null : Math.round(b.edge * 100) / 100, take = edge != null && (min === FAV || min === RUN || (min === NEAR ? Math.max(r.upAsk, r.downAsk) <= COIN : edge >= min)), cost = take ? +(b.ask + b.fee).toFixed(2) : null;\n  return {...r, pick: take ? side : null, cost, edge: take ? edge : null, pnl: take && r.result ? +((side === r.result ? 100 : 0) - cost).toFixed(2) : null};\n}\nconst bar = () => S.ver === VER ? S.bar ?? MIN_EDGE : MIN_EDGE;      // the threshold picked on the scorecard\nconst betsIn = (rows) => rows.flatMap((r) => r.bets || (r.pick ? [r] : []));      // every bet. Only \u201c55\u00a2 + against 3\u201d can have two in a window\n// The \u00b1 when a window can hold two bets: they share one result, so each window counts as one draw.\nfunction pairRange(bets, avg) {\n  const by = new Map(); for (const b of bets) by.set(b.close, (by.get(b.close) || 0) + b.pnl - avg);\n  return bets.length >= BAR_RANGE && by.size > 1 ? 1.96 * Math.sqrt([...by.values()].reduce((a, v) => a + v * v, 0) * by.size / (by.size - 1)) / bets.length : null;\n}\n// done: settled windows. What a threshold would have made on them, one contract a bet.\nfunction tally(done, min) {\n  const bets = betsIn(done.map((r) => atBar(r, min))).sort((a, b) => a.close - b.close), n = bets.length, total = bets.reduce((a, r) => a + r.pnl, 0), avg = n ? total / n : null;\n  const range = min === BOTH ? pairRange(bets, avg) : n >= BAR_RANGE ? 1.96 * Math.sqrt(bets.reduce((a, r) => a + (r.pnl - avg) * (r.pnl - avg), 0) / (n - 1) / n) : null;\n  return {min, n, won: bets.filter((r) => r.pick === r.result).length, hits: bets.map((r) => r.pick === r.result), total, avg, range};\n}\nfunction barStats(rows = counted()) {\n  const done = rows.filter((r) => r.result);\n  return {n: done.length, bars: rulesNow().map((min) => tally(done, min))};\n}\n// Calm or jumpy: the typical 1-minute move saved with a window, as a share of the price. Both numbers below were fixed on Dec 24, 2026,\n// before the first window they test. Moving either one starts a new test.\nconst JUMPY = 0.0006, MOOD_FROM = Date.UTC(2026, 11, 24, 21);      // 0.06%, and the window closing Dec 24, 4:00 PM New York time\nconst jumpy = (r) => r.move > 0 && r.spot > 0 ? r.move / r.spot >= JUMPY : null;      // null: not saved with this window\nfunction moodStats(rows = shown()) {\n  const done = rows.filter((r) => r.result && jumpy(r) != null);\n  return [done.filter((r) => r.close >= MOOD_FROM), done].map((set) => [false, true].map((j) => { const part = set.filter((r) => jumpy(r) === j); return {jumpy: j, windows: part.length, bars: [0, MIN_EDGE].map((min) => tally(part, min))}; }));\n}\n// What $1,000 would be now under each strategy. Every settled window is replayed in order, one bet at a time.\nconst START = 1000, SIZES = [[\"f10\", \"$10 a bet\"], [\"f20\", \"$20 a bet\"], [\"f50\", \"$50 a bet\"], [\"f75\", \"$75 a bet\"], [\"f100\", \"$100 a bet\"], [\"f250\", \"$250 a bet\"], [\"p1\", \"1% of balance\"], [\"p2\", \"2% of balance\"], [\"p5\", \"5% of balance\"], [\"p10\", \"10% of balance\"]];\n// The market menus on the $1,000 card and the thresholds card. Jumpy is defined at JUMPY, above.\nconst MOODS = [[\"all\", \"Both markets\"], [\"jumpy\", \"Jumpy only\"], [\"calm\", \"Calm only\"]];\nconst inMood = (mood) => (r) => mood === \"all\" || jumpy(r) === (mood === \"jumpy\");\nconst moodText = \"Jumpy means a typical 1-minute move of at least 0.06% of the price; calm is anything less. Some of these windows gave us the idea, so the fair test is in \u201cCalm vs. jumpy markets\u201d below.\";\nconst STRATEGIES = [...BARS.map((min) => ({name: min ? \"Edge \" + min + \"\u00a2+\" + (min === MIN_EDGE ? \" (now)\" : \"\") : \"Any edge\", now: min === MIN_EDGE, line: {0: 2, 3: 1, 5: 3}[min], side: (r) => atBar(r, min).pick})),\n  {name: \"Always the favorite\", line: 4, side: favorite},\n  {name: \"Favorite up to 55\u00a2\", line: 6, side: (r) => Math.max(r.upAsk, r.downAsk) <= COIN ? favorite(r) : null},      // the bet of the \u201cNear coin flips\u201d test, on every saved window\n  {name: \"Against 3 in a row\", line: 5, side: (r, i, all) => { const last = all.slice(Math.max(0, i - 3), i); return last.length === 3 && last.every((x, k) => x.result === last[0].result && x.close === r.close - (3 - k) * WINDOW) ? last[0].result === \"up\" ? \"down\" : \"up\" : null; }}];\n// The last two side by side, half the bet on each. For looking only, Jan 1, 2027: it is the average of two results, not a strategy of its own.\nconst PAIR = STRATEGIES.slice(-2); STRATEGIES.push({name: \"55\u00a2 + against 3\", line: 7, part: 1 / PAIR.length, side: (r, i, all) => PAIR.map((x) => x.side(r, i, all))});\n// The most whole contracts a stake can buy, fee included. All in cents.\nfunction buy(stake, ask, offered) {\n  const p = ask / 100, cost = (n) => n * ask + Math.ceil(7 * n * p * (1 - p) - 1e-9);\n  let n = Math.floor(Math.min(offered, stake / (ask + 7 * p * (1 - p))));\n  while (n > 0 && cost(n) > stake + 1e-9) n--;\n  return {n, cost: n > 0 ? cost(n) : 0};\n}\nfunction grow(rows, side, size, part = 1) {      // part: how much of the bet size goes on each bet\n  const path = rows.length ? [START] : [];\n  const hits = [];      // [point on the path, won or not] for each bet\n  let bal = START * 100, top = bal, drop = 0, n = 0;      // drop: the furthest it fell from its highest point\n  rows.forEach((r, i) => {\n    const v = +size.slice(1) * part, had = bal, left = {up: r.upSize ?? Infinity, down: r.downSize ?? Infinity}; let paid = 0;\n    for (const s of [side(r, i, rows)].flat()) {      // one side, none, or a list of sides bought at the same moment, out of the same money and the same contracts on offer\n      const ask = s && sell(s === \"up\" ? r.upAsk : r.downAsk); if (!ask) continue;\n      const b = buy(Math.min(size[0] === \"f\" ? v * 100 : had * v / 100, bal), ask, left[s]); if (!b.n) continue;\n      n++; hits.push([i + 1, s === r.result]); left[s] -= b.n; bal -= b.cost; if (s === r.result) paid += 100 * b.n;\n    }\n    bal += paid; top = Math.max(top, bal); drop = Math.max(drop, top - bal); path.push(bal / 100);\n  });\n  return {now: bal / 100, drop: drop / 100, n, path, hits};      // path: the balance at the start, then after each window\n}\n// Time frames for the $1,000 card and the scorecard, counted back from the latest settled window. On the $1,000 card each one starts over at $1,000.\nconst HOUR = 3600e3, FRAMES = [[\"6h\", \"6H\", 6 * HOUR, \"6 hours\"], [\"12h\", \"12H\", 12 * HOUR, \"12 hours\"], [\"1d\", \"1D\", 24 * HOUR, \"day\"], [\"3d\", \"3D\", 72 * HOUR, \"3 days\"], [\"5d\", \"5D\", 120 * HOUR, \"5 days\"], [\"1w\", \"1W\", 168 * HOUR, \"week\"], [\"1m\", \"1M\", 720 * HOUR, \"30 days\"], [\"all\", \"All\", Infinity, \"\"]];\n// The line graph. at: the point being looked at, or null for the latest.\nconst G = {times: [], lines: [], at: null, left: 46}, DASH = {1: \"\", 2: \"2 4\", 3: \"14 6\", 4: \"12 4 2 4\", 5: \"7 3\", 6: \"\", 7: \"3 3\"};\nconst whenLong = (t) => new Date(t).toLocaleString([], {...(now() - t < 6 * 864e5 ? {weekday: \"short\"} : {month: \"short\", day: \"numeric\"}), hour: \"numeric\", minute: \"2-digit\"});\nfunction svgEl(tag, attrs, txt) { const e = document.createElementNS(\"http://www.w3.org/2000/svg\", tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (txt != null) e.textContent = txt; return e; }\n// Rate of return on the $1,000 start, in percent with one decimal.\nconst growth = (bal) => { const v = Math.round((bal - START) / START * 1000) / 10; return {v, text: (v > 0 ? \"+\" : v < 0 ? \"\u2212\" : \"\") + Math.abs(v).toFixed(1) + \"%\", tone: v > 0 ? \"win\" : v < 0 ? \"loss\" : \"none\"}; };\n// The dollar lines, the times under them and the scales of a line graph. ys: every value it has to fit. base: where the dashed line goes, or null for none.\nfunction axes(W, H, t0, t1, ys, base, ink = \"var(--mute)\") {\n  const R = 8, T = 10, B = 24;\n  let lo = Math.min(...ys), hi = Math.max(...ys); const raw = Math.max(hi - lo, 20) / 5, mag = 10 ** Math.floor(Math.log10(raw)), gap = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw);\n  lo = Math.max(0, Math.floor(lo / gap) * gap); hi = Math.ceil(hi / gap) * gap; if (hi - lo < gap) hi = lo + gap;\n  const L = Math.max(46, usd(hi, 0).length * 6.4 + 12);\n  const X = (t) => L + (t - t0) / (t1 - t0) * (W - L - R), Y = (v) => T + (hi - v) / (hi - lo) * (H - T - B), kids = [];\n  for (let v = lo; v <= hi + gap / 1e3; v += gap) kids.push(svgEl(\"line\", {x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: \"var(--line)\"}), svgEl(\"text\", {x: L - 6, y: Y(v) + 4, \"text-anchor\": \"end\"}, usd(v, 0)));\n  const hours = (t1 - t0) / 3600e3, step = [1 / 12, 1 / 4, 1 / 3, 1 / 2, 1, 2, 3, 6, 12, 24, 48, 96, 168, 336, 504, 720, 1440, 2880, 8760].find((h) => hours / h <= (W - L - R) / (h < 1 ? 60 : 68)) || 17520, day = new Date(t0); day.setHours(0, 0, 0, 0);\n  const mark = (i) => { const d = new Date(day); if (step < 24) d.setMinutes(Math.round(i * step * 60)); else d.setDate(day.getDate() + i * step / 24); return d; }, first = step < 1 ? Math.max(0, Math.floor(((t0 - day) / 3600e3 - 1) / step)) : 0;\n  for (let i = first, d = mark(i); d <= t1 && i < first + 200; d = mark(++i)) {\n    const x = X(+d); if (d < t0 || x < L + 22 || x > W - R - 22) continue;\n    kids.push(svgEl(\"text\", {x, y: H - 6, \"text-anchor\": \"middle\"}, d.toLocaleString([], step < 1 ? {hour: \"numeric\", minute: \"2-digit\"} : step < 24 ? {weekday: \"short\", hour: \"numeric\"} : {month: \"short\", day: \"numeric\"})));\n  }\n  if (base != null) kids.push(svgEl(\"line\", {x1: L, x2: W - R, y1: Y(base), y2: Y(base), stroke: ink, \"stroke-width\": 1.5, \"stroke-dasharray\": \"5 5\", opacity: 0.7}));\n  return {L, X, Y, kids, top: T, bottom: H - B};\n}\nfunction drawLines() {\n  const svg = $(\"growChart\"), W = svg.clientWidth, H = 250, n = G.times.length;\n  if (!W || n < 2) return;\n  const t0 = G.times[0], {L, X, Y, kids, top: T, bottom} = axes(W, H, t0, G.times[n - 1], G.lines.flatMap((l) => l.path).concat(START), START); G.left = L;\n  const every = Math.ceil(n / 400), keep = G.times.map((_, i) => i).filter((i) => i % every === 0 || i === n - 1), at = G.at ?? n - 1;\n  for (const l of [...G.lines].reverse()) kids.push(svgEl(\"polyline\", {points: keep.map((i) => X(G.times[i]).toFixed(1) + \",\" + Y(l.path[i]).toFixed(1)).join(\" \"), fill: \"none\", stroke: \"var(--s\" + l.k + \")\", \"stroke-width\": l.now ? 3 : 2, \"stroke-dasharray\": DASH[l.k], \"stroke-linejoin\": \"round\", \"stroke-linecap\": l.now ? \"round\" : \"butt\"}));\n  if (G.at != null) kids.push(svgEl(\"line\", {x1: X(G.times[at]), x2: X(G.times[at]), y1: T, y2: bottom, stroke: \"var(--mute)\"}));\n  for (const l of [...G.lines].reverse()) kids.push(svgEl(\"circle\", {cx: X(G.times[at]), cy: Y(l.path[at]), r: 4, fill: \"var(--s\" + l.k + \")\", stroke: \"var(--panel)\", \"stroke-width\": 2}));\n  svg.setAttribute(\"viewBox\", \"0 0 \" + W + \" \" + H); svg.replaceChildren(...kids);\n  svg.setAttribute(\"aria-label\", \"Line graph of each strategy\u2019s balance\" + (S.mood === \"jumpy\" || S.mood === \"calm\" ? \", betting only in \" + S.mood + \" markets,\" : \"\") + \" since \" + whenLong(t0) + \". Latest: \" + G.lines.map((l) => l.name + \" \" + usd(l.path[n - 1], 0) + \" (\" + growth(l.path[n - 1]).text + \")\").join(\", \") + \". Use the left and right arrow keys to step through it.\");\n  $(\"growWhen\").textContent = \"Balance \" + (G.at == null ? \"now\" : \"at \" + whenLong(G.times[at])); $(\"growNow\").hidden = G.at == null;\n  $(\"growLegend\").replaceChildren(...G.lines.map((l) => {\n    const d = document.createElement(\"div\"), key = svgEl(\"svg\", {viewBox: \"0 0 28 8\", \"aria-hidden\": \"true\"}), name = document.createElement(\"span\"), v = document.createElement(\"b\"), rate = document.createElement(\"em\"), g = growth(l.path[at]);\n    key.append(svgEl(\"line\", {x1: 1, x2: 27, y1: 4, y2: 4, stroke: \"var(--s\" + l.k + \")\", \"stroke-width\": 3, \"stroke-dasharray\": DASH[l.k]}));\n    const hits = l.hits.filter((h) => h[0] <= at).map((h) => h[1]), small = document.createElement(\"small\"); small.className = \"rate\"; small.textContent = hits.length ? winRate(hits).now + \"% won, \" : \"no bets yet\"; if (hits.length) small.append(...trendLine(hits, \"trend\\u00a0\").childNodes);\n    name.textContent = l.name; name.append(small); v.textContent = usd(l.path[at], 0); rate.textContent = g.text; rate.className = g.tone; if (l.now) d.className = \"now\"; d.append(key, name, v, rate); return d;\n  }));\n}\nfunction lookAt(clientX) {\n  const box = $(\"growChart\").getBoundingClientRect(), n = G.times.length, t = G.times[0] + (clientX - box.left - G.left) / (box.width - G.left - 8) * (G.times[n - 1] - G.times[0]);\n  let best = 0; G.times.forEach((x, i) => { if (Math.abs(x - t) < Math.abs(G.times[best] - t)) best = i; });\n  G.at = best === n - 1 ? null : best; drawLines();\n}\n// Which time frames there is enough history for, and the one in use. every: the settled windows, oldest first.\nfunction framed(every, pick) {\n  const last = every.length ? every[every.length - 1].close : 0, span = every.length ? last - every[0].close + WINDOW : 0;\n  const open = (f) => f[2] === Infinity || span > f[2], frame = FRAMES.find((f) => f[0] === pick && open(f)) || FRAMES[FRAMES.length - 1];      // a time frame opens once there is more history than it covers\n  return {last, open, frame};\n}\nfunction showFrames(pick, note, {open, frame}, list = FRAMES) {\n  list.forEach((f, i) => { const b = $(pick).children[i]; b.disabled = !open(f); b.setAttribute(\"aria-pressed\", String(f === frame)); });\n  const shut = list.filter((f) => !open(f)); $(note).hidden = !shut.length;\n  $(note).textContent = shut.map((f) => f[1]).join(shut.length > 2 ? \", \" : \" and \") + (shut.length === 1 ? \" turns\" : \" turn\") + \" on once the board has more history than that.\";\n}\n// Bitcoin itself: what every window already saved, then the last two hours minute by minute, then every second while this page is open. No feed of its own.\n// kept and minutes: [time, price], oldest first. at: the time being looked at, or null for now. goal: the target last drawn.\nconst COINLINE = {kept: [], minutes: [], pts: [], at: null, left: 46, goal: null}, COIN_FRAMES = [[\"15m\", \"15M\", HOUR / 4, \"15 minutes\"], [\"1h\", \"1H\", HOUR, \"hour\"], ...FRAMES];\nfunction bitcoinPoints(rows) {\n  const seen = new Map();\n  for (const r of rows) if (r.source === \"cloud\" && r.ver === VER) for (const [t, p] of [[r.close - WINDOW, r.target], [r.loggedAt, r.spot], ...(r.looks || []).map((l) => [l.t, l.spot]), [r.close, r.final]]) if (t > 0 && p > 0) seen.set(t, p);\n  return [...seen].sort((a, b) => a[0] - b[0]);\n}\n// The finest prices there are for each minute: seconds, else the minute's own, else what a window saved then.\nfunction bitcoinLine(t) {\n  const fine = S.mode === \"live\" ? S.buf.map((b) => [b.t, b.p]) : [], min = (x) => Math.round(x[0] / 60e3), has = new Set(fine.map(min));\n  const mid = S.mode === \"live\" ? COINLINE.minutes.filter((x) => !has.has(min(x))) : []; for (const x of mid) has.add(min(x));\n  const all = [...COINLINE.kept.filter((x) => !has.has(min(x))), ...mid, ...fine].filter((x) => x[0] <= t).sort((a, b) => a[0] - b[0]), live = S.mode === \"live\" && S.spot > 0 && t - S.spotAt < 20e3;\n  if (live) { while (all.at(-1)?.[0] >= t) all.pop(); all.push([t, S.spot]); } return {all, live};\n}\nfunction drawBitcoin(fresh) {      // fresh: the saved windows changed. Otherwise only the live end moves\n  const c = COINLINE, t = now(), svg = $(\"btcChart\"); if (fresh) c.kept = bitcoinPoints(S.rows);\n  const {all, live} = bitcoinLine(t), {target, close} = view(); c.goal = target;\n  $(\"btcCard\").hidden = S.mode === \"demo\" || all.length < 2; if ($(\"btcCard\").hidden) return;\n  const last = all.at(-1)[0], open = (f) => f[2] === Infinity || last - all[0][0] > f[2], frame = COIN_FRAMES.find((f) => f[0] === (S.btcFrame || \"1h\") && open(f)) || COIN_FRAMES[COIN_FRAMES.length - 1];\n  showFrames(\"btcFrames\", \"btcFrameNote\", {open, frame}, COIN_FRAMES);\n  const seen = all.filter((x) => x[0] >= last - frame[2]), W = svg.clientWidth, H = 220; if (!W || seen.length < 2) return;\n  const prices = seen.map((x) => x[1]), from = seen[0], high = seen[prices.indexOf(Math.max(...prices))], low = seen[prices.indexOf(Math.min(...prices))];\n  const slot = Math.ceil((last - from[0]) / 300e3) * 1e3, part = (x) => Math.floor(x[0] / slot), pts = c.pts = seen.filter((x, i) => i === 0 || i === seen.length - 1 || x === high || x === low || part(x) !== part(seen[i + 1]));      // one price for each slice of the graph\n  const n = pts.length, here = pts[c.at == null ? n - 1 : nearest(pts, c.at)], {L, X, Y, kids, top, bottom} = axes(W, H, from[0], last, target == null ? prices : prices.concat(target), target, \"var(--ink)\"); c.left = L;\n  kids.push(svgEl(\"polyline\", {points: pts.map((x) => X(x[0]).toFixed(1) + \",\" + Y(x[1]).toFixed(1)).join(\" \"), fill: \"none\", stroke: \"var(--accent)\", \"stroke-width\": 2, \"stroke-linejoin\": \"round\", \"stroke-linecap\": \"round\"}));\n  if (c.at != null) kids.push(svgEl(\"line\", {x1: X(here[0]), x2: X(here[0]), y1: top, y2: bottom, stroke: \"var(--mute)\"}));\n  else if (live) kids.push(svgEl(\"circle\", {class: \"beat\", cx: X(here[0]), cy: Y(here[1]), r: 4}));\n  kids.push(svgEl(\"circle\", {cx: X(here[0]), cy: Y(here[1]), r: 4, fill: \"var(--accent)\", stroke: \"var(--panel)\", \"stroke-width\": 2}));\n  const move = (x) => { const d = Math.round((x[1] - from[1]) * 100) / 100, share = Math.round((x[1] - from[1]) / from[1] * 1e4) / 100; return {d, text: (d > 0 ? \"+\" : d < 0 ? \"\u2212\" : \"\") + usd(Math.abs(d)) + \" (\" + (share > 0 ? \"+\" : share < 0 ? \"\u2212\" : \"\") + Math.abs(share).toFixed(2) + \"%)\"}; }, m = move(here);\n  svg.setAttribute(\"viewBox\", \"0 0 \" + W + \" \" + H); svg.replaceChildren(...kids);\n  svg.setAttribute(\"aria-label\", \"Line graph of Bitcoin\u2019s price since \" + whenLong(from[0]) + \". Latest: \" + usd(pts[n - 1][1]) + \", \" + move(pts[n - 1]).text + \". High \" + usd(high[1]) + \", low \" + usd(low[1]) + \".\" + (target == null ? \"\" : \" Dashed line: the target now, \" + usd(target) + \".\") + \" Use the left and right arrow keys to step through it.\");\n  $(\"btcPrice\").textContent = usd(here[1]); $(\"btcMove\").textContent = m.text; $(\"btcMove\").className = m.d > 0 ? \"win\" : m.d < 0 ? \"loss\" : \"\";\n  $(\"btcGoal\").firstElementChild.style.display = target == null ? \"none\" : \"\"; $(\"btcTarget\").textContent = target == null ? \"No target right now\" : \"Target \" + usd(target) + \" until \" + hm(close);\n  const back = c.at != null, said = back ? whenLong(here[0]) + \", change since \" + whenLong(from[0]) : (live ? \"Change since \" : \"Last price \" + whenLong(last) + \", change since \") + whenLong(from[0]), when = $(\"btcWhen\");\n  when.setAttribute(\"aria-live\", back ? \"polite\" : \"off\"); if (when.textContent !== said) when.textContent = said; $(\"btcLive\").hidden = back || !live; $(\"btcNow\").hidden = !back;\n  for (const [id, x] of [[\"btcHigh\", high], [\"btcLow\", low]]) { $(id).textContent = usd(x[1]); $(id + \"At\").textContent = x[0] === last && live ? \"now\" : whenLong(x[0]); }\n}\nconst nearest = (pts, t) => pts.reduce((best, x, i) => Math.abs(x[0] - t) < Math.abs(pts[best][0] - t) ? i : best, 0);\nfunction lookAtBitcoin(i) { const c = COINLINE; c.at = i >= c.pts.length - 1 ? null : c.pts[Math.max(0, i)][0]; drawBitcoin(); }\nfunction pointAtBitcoin(clientX) {\n  const c = COINLINE, box = $(\"btcChart\").getBoundingClientRect(), a = c.pts[0][0], b = c.pts.at(-1)[0]; lookAtBitcoin(nearest(c.pts, a + (clientX - box.left - c.left) / (box.width - c.left - 8) * (b - a)));\n}\nfunction drawGrow() {\n  const every = counted().filter((r) => r.result).sort((a, b) => a.close - b.close), time = framed(every, S.frame), {last, frame} = time;\n  const rows = every.filter((r) => r.close > last - frame[2]), cut = every.length - rows.length, size = S.size || \"f20\", mood = S.mood || \"all\", fits = inMood(mood);\n  $(\"growCard\").hidden = S.ver !== VER || !rows.length; if (!rows.length) return;\n  showFrames(\"framePick\", \"frameNote\", time);\n  $(\"growNote\").textContent = \"Replays the \" + (rows.length === 1 ? \"one settled window\" : rows.length.toLocaleString(\"en-US\") + \" settled windows\") + (frame[3] ? \" from the last \" + frame[3] + \",\" : \"\") + \" since \" + when(rows[0].close - WINDOW) + \". It buys whole contracts at the saved price, never more than were on offer, and pays Kalshi\u2019s fee.\" + (size[0] === \"f\" ? \" When less than a full bet is left, it bets what\u2019s left.\" : \"\") + (tardyText(rows) && \" \" + tardyText(rows))\n    + (mood === \"all\" ? \"\" : \" It bets only in the \" + rows.filter(fits).length.toLocaleString(\"en-US\") + \" \" + mood + \" ones and sits out the rest. \" + moodText);\n  const all = STRATEGIES.map((x) => ({x, g: grow(rows, (r, i) => fits(r) ? x.side(r, i + cut, every) : null, size, x.part)}));      // a run of three may begin before the time frame does\n  G.times = [rows[0].close - WINDOW, ...rows.map((r) => r.close)]; G.lines = all.filter((a) => a.x.line).sort((a, b) => a.x.line - b.x.line).map((a) => ({name: a.x.name, k: a.x.line, now: a.x.now, path: a.g.path, hits: a.g.hits}));\n  if (G.at != null && !(G.at < G.times.length)) G.at = null;\n  drawLines();\n  $(\"growRows\").replaceChildren(...all.map(({x, g}) => {\n    const tr = document.createElement(\"tr\"), gain = Math.round(g.now) - START;\n    const cell = (txt, sub, cls) => { const td = document.createElement(\"td\"), e = document.createElement(\"small\"); td.textContent = txt; if (cls) td.className = cls; if (sub) { e.textContent = sub; td.append(e); } tr.append(td); };\n    if (x.now) tr.className = \"now\";\n    cell(x.name, g.n + (g.n === 1 ? \" bet\" : \" bets\")); if (g.n) { const hits = g.hits.map((h) => h[1]), share = document.createElement(\"span\"); share.className = \"rate\"; share.textContent = \", \" + winRate(hits).now + \"% won\"; tr.firstChild.lastChild.append(share); tr.firstChild.append(trendLine(hits)); } cell(usd(g.now, 0), g.n ? (gain < 0 ? \"\u2212$\" : \"+$\") + Math.abs(gain).toLocaleString(\"en-US\") + \" (\" + growth(g.now).text + \")\" : \"\", gain > 0 ? \"win\" : gain < 0 ? \"loss\" : \"\"); cell(Math.round(g.drop) ? \"\u2212\" + usd(g.drop, 0) : \"$0\");\n    return tr;\n  }));\n}\nfunction drawBars() {\n  const mood = S.barMood || \"all\", set = counted().filter(inMood(mood)), s = barStats(set), tardy = tardyText(set.filter((r) => r.result));\n  $(\"barCard\").hidden = S.ver !== VER || !shown().some((r) => r.result);\n  $(\"barNote\").textContent = \"From \" + s.n + \" settled \" + (mood === \"all\" ? \"\" : mood + \" \") + (s.n === 1 ? \"window.\" : \"windows.\") + \" The edge is how far a side\u2019s worth beats its price plus fee.\" + (tardy ? \" \" + tardy : \"\") + (mood === \"all\" ? \"\" : \" \" + moodText);\n  $(\"barRows\").replaceChildren(...s.bars.map((b) => {\n    const tr = document.createElement(\"tr\"), cell = (txt, cls) => { const td = document.createElement(\"td\"); td.textContent = txt; if (cls) td.className = cls; tr.append(td); return td; }, tone = b.total > 0 ? \"win\" : b.total < 0 ? \"loss\" : \"\";\n    if (b.min === MIN_EDGE) tr.className = \"now\"; if (NAMED.includes(b.min)) tr.className = \"fav\";\n    cell(barName(b.min));\n    if (!b.n) { cell(\"no bets\", \"none\"); cell(\"\u2013\", \"none\"); cell(\"\u2013\", \"none\"); return tr; }\n    wonCell(cell(\"\"), b.hits); cell(cents(b.total, true), tone);\n    const per = cell(cents(b.avg, true), tone), small = document.createElement(\"small\"); small.textContent = b.range == null ? \"too few\" : \"\u00b1 \" + b.range.toFixed(1) + \"\u00a2\"; per.append(small);\n    return tr;\n  }));\n}\nfunction drawMood() {\n  const last = shown().filter((r) => jumpy(r) != null).reduce((a, r) => !a || r.close > a.close ? r : a, null), sets = last ? moodStats() : [];\n  $(\"moodCard\").hidden = S.ver !== VER || !last || !sets[1].some((m) => m.windows);\n  if ($(\"moodCard\").hidden) return;\n  $(\"moodNote\").textContent = \"Jumpy means Bitcoin\u2019s typical 1-minute move is at least 0.06% of its price, or about \" + usd(last.spot * JUMPY, 0) + \" now. The latest window was \" + (jumpy(last) ? \"jumpy\" : \"calm\") + \", at \" + usd(last.move, 0) + \".\";\n  const make = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };\n  const from = new Date(MOOD_FROM).toLocaleString([], {month: \"short\", day: \"numeric\", hour: \"numeric\", minute: \"2-digit\"});\n  $(\"moodRows\").replaceChildren(...sets.flatMap((set, i) => {\n    const head = make(\"tr\"), th = make(\"th\", i ? \"All live windows\" : \"New windows, from \" + from); th.colSpan = 3; th.scope = \"rowgroup\"; head.append(th);\n    return [head, ...set.map((m) => {\n      const tr = make(\"tr\"), name = make(\"td\", m.jumpy ? \"Jumpy\" : \"Calm\"); name.append(make(\"small\", m.windows.toLocaleString(\"en-US\") + (m.windows === 1 ? \" window\" : \" windows\"))); tr.append(name);\n      for (const b of m.bars) {\n        const td = make(\"td\", b.n ? cents(b.avg, true) : \"\u2013\", b.total > 0 ? \"win\" : b.total < 0 ? \"loss\" : \"none\");\n        td.append(make(\"small\", b.n ? b.won + \" of \" + b.n + \" won\" : \"no bets yet\")); if (b.n) td.append(make(\"small\", winRate(b.hits).now + \"% so far\", \"rate\"), trendLine(b.hits), make(\"small\", b.range == null ? \"too few\" : \"\u00b1 \" + b.range.toFixed(1) + \"\u00a2\")); tr.append(td);\n      }\n      return tr;\n    })];\n  }));\n}\n// The favorite, only when it costs 55\u00a2 or less, 2 minutes in. The price, the start and the goal were fixed on Dec 27, 2026, before any window it\n// counts had opened. Only the first COIN_GOAL settled bets ever count. Changing any of the three starts a new test.\nconst COIN = 55, COIN_FROM = Date.UTC(2026, 11, 27, 20), COIN_GOAL = 500;      // cents, windows opening from Dec 27, 3:00 PM New York time, and bets\nfunction coinStats(rows = shown()) {\n  const set = rows.filter((r) => r.result && r.close - 9e5 >= COIN_FROM && r.upAsk != null && r.downAsk != null && Math.max(r.upAsk, r.downAsk) <= COIN && atBar(r, FAV).pick).sort((a, b) => a.close - b.close).slice(0, COIN_GOAL), g = tally(set, FAV);\n  return {...g, need: g.n ? set.reduce((a, r) => a + atBar(r, FAV).cost, 0) / g.n : null, passed: g.n < COIN_GOAL ? null : g.avg > g.range};\n}\nfunction drawCoin() {\n  $(\"coinCard\").hidden = S.mode === \"demo\" || S.ver !== VER || !shown().length;\n  if ($(\"coinCard\").hidden) return;\n  const g = coinStats(), from = new Date(COIN_FROM).toLocaleString([], {month: \"short\", day: \"numeric\", hour: \"numeric\", minute: \"2-digit\"}), tone = g.total > 0 ? \"win\" : g.total < 0 ? \"loss\" : \"\";\n  $(\"coinNote\").textContent = g.passed != null ? \"Judged on its \" + COIN_GOAL + \" bets: it \" + (g.passed ? \"passed.\" : \"did not pass.\") + \" Later bets aren\u2019t counted.\" : g.n ? g.n + \" of \" + COIN_GOAL + \" bets settled, in windows opening from \" + from + \".\" : Date.now() < COIN_FROM ? \"Starts from zero with the window opening \" + from + \".\" : \"Waiting for the first bet to settle, in windows opening from \" + from + \".\";\n  $(\"coinWon\").textContent = g.n ? (100 * g.won / g.n).toFixed(1) + \"%\" : \"\u2013\"; $(\"coinOf\").textContent = g.n ? g.won + \" of \" + g.n : \"\"; $(\"coinNeed\").textContent = g.n ? g.need.toFixed(1) + \"%\" : \"\u2013\"; trendInto($(\"coinTrend\"), g.hits, \"\");\n  $(\"coinTotal\").textContent = g.n ? cents(g.total, true) : \"\u2013\"; $(\"coinAvg\").textContent = cents(g.avg, true); $(\"coinTotal\").className = $(\"coinAvg\").className = tone;\n  $(\"coinRange\").textContent = !g.n ? \"\" : g.range == null ? \"too few for a \u00b1\" : \"\u00b1 \" + g.range.toFixed(1) + \"\u00a2\";\n}\n// Always the favorite, bought at 2 minutes and at 7, on the same windows. The rule and the goal were fixed on Dec 26, 2026, before the\n// first 7-minute price was saved. Changing either one starts a new test.\nconst LATE = 420, LATE_GOAL = 3000;      // seconds into the window, and how many windows before it is judged\nfunction lateStats(rows = shown()) {\n  const pay = (r, seen) => { const b = atBar({...r, upAsk: seen.upAsk, downAsk: seen.downAsk}, FAV); return b.pick && b.cost < 100 ? b.pnl : null; };\n  const pairs = rows.filter((r) => r.result).sort((a, b) => a.close - b.close).flatMap((r) => { const l = (r.looks || []).find((x) => x.s === LATE), two = l && pay(r, r), late = l && pay(r, l); return two == null || late == null ? [] : [[two, late]]; }), n = pairs.length;\n  const sum = (of) => {\n    const x = pairs.map(of), avg = n ? x.reduce((a, v) => a + v, 0) / n : null;\n    return {won: x.filter((v) => v > 0).length, hits: x.map((v) => v > 0), avg, range: n >= BAR_RANGE ? 1.96 * Math.sqrt(x.reduce((a, v) => a + (v - avg) * (v - avg), 0) / (n - 1) / n) : null};\n  };\n  return {n, two: sum((x) => x[0]), late: sum((x) => x[1]), gap: sum((x) => x[1] - x[0])};\n}\nfunction drawLate() {\n  const g = lateStats(), count = (v) => v.toLocaleString(\"en-US\");\n  $(\"lateCard\").hidden = S.mode === \"demo\" || !shown().some((r) => (r.looks || []).some((l) => l.s === LATE));\n  if ($(\"lateCard\").hidden) return;\n  $(\"lateNote\").textContent = !g.n ? \"Waiting for the first window with a 7-minute price to settle.\" : \"From \" + count(g.n) + (g.n === 1 ? \" settled window\" : \" settled windows\") + \" with a 7-minute price\" + (g.n < LATE_GOAL ? \", of the \" + count(LATE_GOAL) + \" needed.\" : \".\");\n  $(\"lateRows\").replaceChildren(...(g.n ? [[\"At 2 minutes\", g.two], [\"At 7 minutes\", g.late], [\"Difference\", g.gap]] : []).map(([name, x]) => {\n    const tr = document.createElement(\"tr\"), cell = (text, cls) => { const td = document.createElement(\"td\"); td.textContent = text; if (cls) td.className = cls; tr.append(td); return td; }, small = document.createElement(\"small\");\n    cell(name); if (x === g.gap) cell(\"\"); else wonCell(cell(\"\"), x.hits);\n    small.textContent = x.range == null ? \"too few\" : \"\u00b1 \" + x.range.toFixed(1) + \"\u00a2\"; cell(cents(x.avg, true), x.avg > 0 ? \"win\" : x.avg < 0 ? \"loss\" : \"\").append(small);\n    return tr;\n  }));\n}\n// The favorite at COIN cents or less, bought at 2 minutes and at 7. The start and the goal were fixed on Dec 28, 2026, before any window it counts\n// had opened. Only the windows up to the NEAR7_GOALth settled bet at 7 minutes ever count. Changing the price, start or goal starts a new test.\nconst NEAR7_FROM = Date.UTC(2026, 11, 28, 21, 15), NEAR7_GOAL = 500;      // windows opening from Dec 28, 4:15 PM New York time, and bets at 7 minutes\nfunction nearStats(rows = shown()) {\n  const pay = (r, seen) => { const b = atBar({...r, upAsk: seen.upAsk, downAsk: seen.downAsk}, NEAR); return b.pick && b.cost < 100 ? b.pnl : null; };\n  const all = rows.filter((r) => r.result).sort((a, b) => a.close - b.close).flatMap((r) => { const l = (r.looks || []).find((x) => x.s === LATE); return l ? [{from: r.close - WINDOW, two: pay(r, r), late: pay(r, l)}] : []; });\n  let bets = 0; const fresh = all.filter((x) => { if (x.from < NEAR7_FROM || bets >= NEAR7_GOAL) return false; if (x.late != null) bets++; return true; });\n  const sum = (set, k) => { const x = set.map((w) => w[k]).filter((v) => v != null), n = x.length, avg = n ? x.reduce((a, v) => a + v, 0) / n : null; return {n, won: x.filter((v) => v > 0).length, hits: x.map((v) => v > 0), avg, range: n >= BAR_RANGE ? 1.96 * Math.sqrt(x.reduce((a, v) => a + (v - avg) * (v - avg), 0) / (n - 1) / n) : null}; };\n  return [fresh, all].map((set) => { const two = sum(set, \"two\"), late = sum(set, \"late\"); return {windows: set.length, two, late, gap: {avg: two.n && late.n ? late.avg - two.avg : null, range: two.range != null && late.range != null ? Math.hypot(two.range, late.range) : null}}; });\n}\n// The favorite at several price limits and minutes, on every settled window. Only for looking: nothing is judged or bet on it.\nconst GRID_CAPS = [52, 53, 54, 55, 56, 58, 60, 65, 70, Infinity], GRID_AT = [120, 300, 420, 600];\nfunction gridStats(rows = counted()) {\n  const done = rows.filter((r) => r.result).sort((a, b) => a.close - b.close), at = GRID_AT.map((s) => done.flatMap((r) => { const seen = s === 120 ? r : (r.looks || []).find((x) => x.s === s); if (!seen || (seen.late && (seen.upAsk == null || seen.downAsk == null))) return []; const b = atBar({...r, upAsk: seen.upAsk, downAsk: seen.downAsk}, FAV); return [b.pick && b.cost < 100 ? {ask: Math.max(seen.upAsk, seen.downAsk), pnl: b.pnl} : null]; }));\n  const cell = (x) => { const n = x.length, avg = n ? x.reduce((a, v) => a + v, 0) / n : null; return {n, avg, move: n > TREND ? Math.sign(+(x.slice(-TREND).reduce((a, v) => a + v, 0) / TREND).toFixed(1) - +avg.toFixed(1)) : null, hits: x.map((v) => v > 0), range: n >= BAR_RANGE ? 1.96 * Math.sqrt(x.reduce((a, v) => a + (v - avg) * (v - avg), 0) / (n - 1) / n) : null}; };\n  return {windows: at.map((a) => a.length), rows: GRID_CAPS.map((cap) => ({cap, cells: at.map((a) => cell(a.filter((x) => x && x.ask <= cap).map((x) => x.pnl)))}))};\n}\nfunction drawGrid() {\n  $(\"gridCard\").hidden = $(\"nearCard\").hidden; if ($(\"gridCard\").hidden) return;\n  const g = gridStats(), count = (v) => v.toLocaleString(\"en-US\"), share = S.gridShow === \"won\", make = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };\n  $(\"gridNote\").textContent = \"Settled windows so far: \" + g.windows.map((n, i) => count(n) + \" at \" + GRID_AT[i] / 60).join(\", \").replace(/, ([^,]*)$/, \" and $1\") + \" minutes.\" + ((t) => t && \" \" + t)(tardyText(counted().filter((r) => r.result), true));\n  $(\"gridKey\").textContent = share ? \"The share of its bets each cell has won, bets won out of bets made, and the trend: the share won of the last 20 bets. A higher limit wins more often but pays less when it wins, so a high share isn\u2019t profit.\" : \"Green made money, red lost it. Darker cells are further from zero than luck alone usually explains (more than their \u00b1). Gray cells have under 20 bets. The arrow says whether the last 20 bets made more (\u25b2) or less (\u25bc) a bet than all of the cell\u2019s bets so far, from the 21st bet on. 20 bets swing widely on luck, so an arrow is not a forecast.\";\n  $(\"gridRows\").replaceChildren(...g.rows.map(({cap, cells}) => {\n    const tr = make(\"tr\"), th = make(\"th\", cap === Infinity ? \"No limit\" : cap + \"\u00a2\"); th.scope = \"row\"; tr.append(th);\n    for (const x of cells) {\n      const few = x.range == null, td = make(\"td\", !x.n ? \"\u2013\" : share ? winRate(x.hits).now + \"%\" : cents(x.avg, true), few ? \"few\" : share ? \"\" : (x.avg > 0 ? \"up\" : x.avg < 0 ? \"down\" : \"\") + (Math.abs(x.avg) > x.range ? \" far\" : \"\")); tr.append(td); if (!x.n) continue; if (!share && x.move != null) td.append(trendArrow(x.move));\n      if (share) td.append(make(\"small\", count(x.hits.filter(Boolean).length) + \"/\" + count(x.n)), trendInto(make(\"small\"), x.hits, \"\"));\n      else td.append(make(\"small\", few ? \"too few\" : \"\u00b1 \" + x.range.toFixed(1)), make(\"small\", count(x.n) + (x.n === 1 ? \" bet\" : \" bets\")));\n    }\n    return tr;\n  }));\n}\nfunction drawNear() {\n  const sets = nearStats(), count = (v) => v.toLocaleString(\"en-US\"), from = new Date(NEAR7_FROM).toLocaleString([], {month: \"short\", day: \"numeric\", hour: \"numeric\", minute: \"2-digit\"}), make = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };\n  $(\"nearCard\").hidden = S.mode === \"demo\" || !shown().some((r) => (r.looks || []).some((l) => l.s === LATE));\n  if ($(\"nearCard\").hidden) return;\n  $(\"nearNote\").textContent = count(sets[0].late.n) + \" of \" + NEAR7_GOAL + \" bets at 7 minutes settled, in windows opening from \" + from + \".\";\n  $(\"nearRows\").replaceChildren(...sets.flatMap((g, i) => {\n    const head = make(\"tr\"), th = make(\"th\", (i ? \"All live windows with a 7-minute price\" : \"New windows, from \" + from) + \" (\" + count(g.windows) + \")\"); th.colSpan = 3; th.scope = \"rowgroup\"; head.append(th);\n    return [head, ...[[\"At 2 minutes\", g.two], [\"At 7 minutes\", g.late], [\"Difference\", g.gap]].map(([name, x]) => {\n      const tr = make(\"tr\"), td = make(\"td\", x.avg == null ? \"\u2013\" : cents(x.avg, true), x.avg > 0 ? \"win\" : x.avg < 0 ? \"loss\" : \"none\");\n      if (x.avg != null) td.append(make(\"small\", x.range == null ? \"too few\" : \"\u00b1 \" + x.range.toFixed(1) + \"\u00a2\"));\n      tr.append(make(\"td\", name), x !== g.gap && x.n ? wonCell(make(\"td\"), x.hits) : make(\"td\", x === g.gap ? \"\" : \"no bets\", x.n === 0 ? \"none\" : \"\"), td); return tr;\n    })];\n  }));\n}\n// The lower-offer test, counted over windows that have settled and been scored.\nfunction offerStats(rows = shown()) {\n  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;\n  return [120, 300].map((s) => {\n    const list = rows.filter((r) => r.result).flatMap((r) => (r.offers || []).filter((o) => o.s === s && o.touched).map((o) => ({o, at: r.close, won: o.side === r.result ? 100 : 0}))).sort((a, b) => a.at - b.at);\n    if (!list.length) return {s, n: 0};\n    const by = (k, i) => ({share: mean(list.map((x) => x.o[k][i] ? 1 : 0)), avg: mean(list.map((x) => x.o[k][i] ? x.won - x.o.at[i] : 0))});\n    const hits = (a) => a.map((x) => x.won > 0);\n    return {s, n: list.length, hits: hits(list), pay: mean(list.map((x) => x.won - x.o.ask - fee(x.o.ask))), offs: [0, 1].map((i) => ({hits: hits(list.filter((x) => x.o.passed[i])), sure: by(\"passed\", i), may: by(\"touched\", i)}))};\n  });\n}\nfunction drawOffers() {\n  const all = offerStats(), tr = (hits, ...cells) => { const e = document.createElement(\"tr\"); e.append(...cells.map((c) => { const td = document.createElement(\"td\"); td.textContent = c; return td; })); if (hits.length) { const small = document.createElement(\"small\"); small.className = \"rate\"; small.textContent = winRate(hits).now + \"% won, \"; small.append(...trendLine(hits).childNodes); e.firstChild.append(small); } return e; };\n  $(\"offerCard\").hidden = S.mode === \"demo\" || !shown().some((r) => r.offers);\n  const n = all.map((g) => g.n);\n  $(\"offerNote\").textContent = n[0] + n[1] ? \"Scored so far: \" + n[0] + \" at 2 minutes and \" + n[1] + \" at 5 minutes. A few hundred of each are needed before the averages mean much.\" : \"Waiting for the first window with offers to close.\";\n  const pct = (v) => Math.round(v * 100) + \"%\", two = (a, b) => a === b ? a : a + \" to \" + b;\n  $(\"offerRows\").replaceChildren(...all.filter((g) => g.n).flatMap((g) => [tr(g.hits, g.s / 60 + \" min, pay the asking price\", \"100%\", cents(g.pay, true)),\n    ...g.offs.map((x, i) => tr(x.hits, g.s / 60 + \" min, offer \" + (i + 1) + \"\u00a2 less\", two(pct(x.sure.share), pct(x.may.share)), two(cents(x.sure.avg, true), cents(x.may.avg, true))))]));\n}\nconst signed = (v) => (v < 0 ? \"\u2212\" : \"+\") + \"$\" + Math.abs(v).toFixed(2);\nfunction csv() {\n  const cols = [\"close\", \"pUp\", \"upAsk\", \"downAsk\", \"pick\", \"cost\", \"edge\", \"result\", \"pnl\", \"source\", \"ver\", \"loggedAt\", \"spot\", \"coinbase\", \"kraken\", \"bitstamp\", \"target\", \"basis\", \"basisN\", \"move\", \"upSize\", \"downSize\", \"pOld\", \"final\"];\n  const look = [\"spot\", \"basis\", \"move\", \"pUp\", \"upAsk\", \"downAsk\", \"pOld\"], at = [300, 600];\n  const offer = [\"side\", \"ask\", \"edge\", \"less1\", \"less1_touched\", \"less1_passed\", \"less2\", \"less2_touched\", \"less2_passed\"], when = [120, 300];\n  const offerCells = (r, s) => { const o = (r.offers || []).find((x) => x.s === s); return o ? [o.side, o.ask, o.edge, ...[0, 1].flatMap((i) => [o.at[i], o.touched?.[i] ?? \"\", o.passed?.[i] ?? \"\"])] : offer.map(() => \"\"); };\n  const get = (r, c) => c === \"close\" || c === \"loggedAt\" ? (r[c] ? new Date(r[c]).toISOString() : \"\") : r[c] ?? \"\";\n  return [[...cols, ...at.flatMap((s) => look.map((c) => c + \"_\" + s / 60 + \"min\")), \"behind\", ...when.flatMap((s) => offer.map((c) => \"offer_\" + c + \"_\" + s / 60 + \"min\")), ...look.map((c) => c + \"_7min\")].join(\",\"),\n          ...shown().map((r) => [...cols.map((c) => get(r, c)), ...at.flatMap((s) => { const l = (r.looks || []).find((x) => x.s === s) || {}; return look.map((c) => l[c] ?? \"\"); }), r.behind ?? \"\", ...when.flatMap((s) => offerCells(r, s)), ...look.map((c) => ((r.looks || []).find((x) => x.s === LATE) || {})[c] ?? \"\")].join(\",\"))].join(\"\\n\");\n}\n\n// ---------- drawing\nfunction draw() {\n  const v = view(), set = (id, txt) => { $(id).textContent = txt; };\n  set(\"clock\", new Date(v.t).toLocaleTimeString());\n  set(\"spot\", usd(v.spot)); set(\"target\", usd(v.target));\n  set(\"spotNote\", v.spot == null ? \"no price yet\" : !v.fresh ? \"price is \" + oldBy(v.age) + \" old\" : S.mode === \"demo\" ? \"simulated\" : \"middle of the live feeds\");\n  const gap = v.spot != null && v.target != null ? v.spot + v.basis.v - v.target : null;\n  set(\"gap\", gap == null ? \"\u2013\" : (gap >= 0 ? \"+\" : \"\u2212\") + usd(Math.abs(gap))); set(\"gapNote\", gap == null ? \"\\u00a0\" : (gap >= 0 ? \"above target\" : \"below target\") + (v.basis.n ? \", index match \" + signed(v.basis.v) : \"\"));\n  const s = Math.max(0, Math.floor(v.secsLeft));\n  set(\"left\", Math.floor(s / 60) + \":\" + String(s % 60).padStart(2, \"0\")); $(\"leftBar\").style.width = Math.min(100, 100 - v.secsLeft / 9) + \"%\";\n  set(\"vol\", S.sigma ? \"\u00b1\" + usd(S.sigma * Math.sqrt(60), 0) : \"\u2013\"); set(\"volNote\", S.sigma ? S.sigmaFrom : \"\\u00a0\");\n  set(\"pUp\", v.pUp == null ? \"\u2013\" : (v.pUp * 100).toFixed(1) + \"%\");\n  set(\"pNote\", v.pUp == null ? \"Needs a price, a target and the time left.\" : !v.fresh ? \"The price is \" + oldBy(v.age) + \" old, so this is rough.\" : \"Chance of settling down: \" + ((1 - v.pUp) * 100).toFixed(1) + \"%\");\n  const x = v.v, el = $(\"verdict\");\n  for (const [k, side, ask] of [[\"up\", x?.up, v.upAsk], [\"dn\", x?.down, v.downAsk]]) {\n    set(k + \"Ask\", ask == null ? \"\u2013\" : cents(ask)); if (side && !v.fresh) side.fair = null; set(k + \"Fair\", side?.fair != null ? cents(side.fair) : \"\u2013\"); set(k + \"Fee\", side?.fee == null ? \"\u2013\" : cents(side.fee));\n    set(k + \"Edge\", side?.edge == null ? \"\u2013\" : cents(side.edge, true)); $(k + \"Edge\").className = side?.edge >= MIN_EDGE ? \"win\" : \"\";\n  }\n  el.className = \"verdict\" + (x?.pick ? \" \" + x.pick : \"\");\n  el.textContent = !x ? \"No call yet\" : !v.fresh ? \"Price too old for a call\" : x.up.ask == null && x.down.ask == null ? \"Add Kalshi\u2019s prices for a call\" : x.pick === \"up\" ? \"Up looks cheap by \" + cents(x.up.edge)\n    : x.pick === \"down\" ? \"Down looks cheap by \" + cents(x.down.edge) : \"No edge. Pass.\";\n  drawChart(v);\n  if (S.mode === \"live\" && (COINLINE.at == null || v.target !== COINLINE.goal)) drawBitcoin();      // looking back holds still, but never beside an old target\n  if (S.mode !== \"paper\" && !(S.mode === \"live\" && cloudOn()) && v.fresh && v.pUp != null && v.ticker && v.upAsk != null && v.downAsk != null && v.secsLeft <= WINDOW / 1000 - SNAP_AFTER && v.secsLeft >= SNAP_BEFORE\n      && !S.rows.some((r) => r.id === rowId(v.close, v.ticker))) logRow(v, x.pick, false);\n  if (S.rows.some((r) => !r.result && r.close < v.t && r.close > v.t - 2000)) drawLog();\n}\nfunction drawChart(v) {\n  const svg = $(\"chart\"), W = svg.clientWidth || 320, H = 180, pts = S.buf.filter((b) => b.t >= v.t - WINDOW);\n  $(\"chartCard\").hidden = pts.length < 2 && S.mode === \"paper\";   // the paper tracker has no second-by-second feed to draw\n  if (pts.length < 2) { svg.replaceChildren(); return; }\n  const ys = pts.map((b) => b.p).concat(v.target ?? []), lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo) * 0.1 || 1;\n  const X = (t) => (t - (v.t - WINDOW)) / WINDOW * W, Y = (p) => H - 8 - (p - (lo - pad)) / (hi - lo + 2 * pad) * (H - 16);\n  const step = Math.ceil(pts.length / 240), line = pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map((b) => X(b.t).toFixed(1) + \",\" + Y(b.p).toFixed(1)).join(\" \");\n  const ns = \"http://www.w3.org/2000/svg\", mk = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };\n  const kids = [mk(\"polyline\", {points: line, fill: \"none\", stroke: \"var(--accent)\", \"stroke-width\": 2, \"stroke-linejoin\": \"round\"})];\n  if (v.target != null) kids.unshift(mk(\"line\", {x1: 0, x2: W, y1: Y(v.target), y2: Y(v.target), stroke: \"var(--mute)\", \"stroke-dasharray\": \"5 5\"}));\n  svg.setAttribute(\"viewBox\", \"0 0 \" + W + \" \" + H); svg.replaceChildren(...kids);\n}\nfunction drawFeeds() {\n  $(\"feedRows\").replaceChildren(...Object.entries(S.feeds).map(([name, f]) => {\n    const tr = document.createElement(\"tr\");\n    const ago = f.at ? \", \" + (now() - f.at < 90e3 ? Math.round((now() - f.at) / 1000) + \"s ago\" : Math.round((now() - f.at) / 60e3) + \" min ago\") : \"\";\n    for (const txt of [name, f.idle ? \"nothing to check\" : f.ok ? \"working\" + ago : \"not working: \" + (f.err || \"no answer\")]) { const td = document.createElement(\"td\"); td.textContent = txt; tr.append(td); }\n    return tr;\n  }));\n  const dead = Object.values(S.feeds).some((f) => !f.ok && !f.idle);\n  if (S.mode === \"live\") { const live = S.spot != null && now() - S.spotAt < 20e3; $(\"modeText\").textContent = live ? \"Live feeds\" : \"No live price\"; $(\"modePill\").className = \"pill\" + (live ? \" ok\" : \"\"); }\n  $(\"note\").hidden = !(S.mode === \"live\" && dead && quiet());\n  if (!$(\"note\").hidden) $(\"note\").textContent = \"Kalshi\u2019s feed isn\u2019t answering, so type the contract\u2019s numbers below. The feed table at the bottom shows what failed.\";\n  $(\"manual\").hidden = !(S.mode === \"paper\" || quiet());\n  $(\"book\").hidden = !(S.mode !== \"paper\" && S.book && !quiet());\n}\nfunction mode() {\n  const names = {live: \"Live feeds\", paper: \"Paper tracker\", demo: \"Simulated\"};\n  $(\"modeText\").textContent = names[S.mode]; $(\"modePill\").className = \"pill\" + (S.mode === \"demo\" ? \" sim\" : S.mode === \"live\" ? \" ok\" : \"\");\n  $(\"simBanner\").hidden = S.mode !== \"demo\"; $(\"simOn\").hidden = S.mode === \"demo\";\n}\n\n// ---------- live feeds (self-hosted page)\nconst feed = (name) => S.feeds[name] || (S.feeds[name] = {ok: false, at: 0, err: \"\", p: null});\nasync function getJson(route, direct) {\n  const r = await fetch(S.proxy ? \"/feed/\" + route : direct, {cache: \"no-store\"});\n  if (!r.ok) { let why = \"\"; try { why = (await r.json()).error || \"\"; } catch {} throw new Error(why ? String(why) : \"HTTP \" + r.status); }\n  return r.json();\n}\nasync function poll(d) {\n  const f = feed(d.name);\n  for (;;) {\n    const r = typeof d.route === \"function\" ? d.route() : d.route;      // a feed with nothing to ask for right now just waits\n    f.idle = r == null;\n    if (S.mode === \"live\" && r != null) try { const j = await getJson(r, typeof d.direct === \"function\" ? d.direct(r) : d.direct); if (S.mode === \"live\") d.use(j, f, r); f.ok = true; f.at = now(); f.err = \"\"; }\n      catch (e) { f.ok = false; f.err = String(e.message || e).slice(0, 80); }\n    await new Promise((r) => setTimeout(r, d.every));\n  }\n}\n// A host that can answer every feed in one go (the Cloudflare version) is asked once every 3 seconds.\nasync function pollBundle(defs) {\n  for (let n = 0; ; n++) {\n    if (S.mode === \"live\") {\n      const want = [], q = [];\n      for (const d of defs) {\n        const r = typeof d.route === \"function\" ? d.route() : d.route, f = feed(d.name);\n        f.idle = r == null;\n        if (r == null || (d.key === \"candles\" && n % 20 && S.sigma)) continue;      // price history once a minute\n        want.push([d, r]);\n        if (d.key === \"book\") q.push(\"book=\" + r.slice(5)); else if (d.key === \"market\") q.push(\"settle=\" + r.slice(7)); else if (d.key === \"candles\") q.push(\"candles=1\");\n      }\n      let got = null, fail = \"\";\n      try { const r = await fetch(\"/feed/all?\" + q.join(\"&\"), {cache: \"no-store\"}); if (!r.ok) throw new Error(\"HTTP \" + r.status); got = (await r.json()).feeds; }\n      catch (e) { fail = String(e.message || e).slice(0, 80); }\n      if (S.mode === \"live\") for (const [d, r] of want) {      // the simulation may have started while this was on its way\n        const f = feed(d.name), part = got?.[d.key];\n        try { if (!part?.ok) throw new Error(part?.err || fail || \"no answer\"); d.use(JSON.parse(part.body), f, r); f.ok = true; f.at = now(); f.err = \"\"; }\n        catch (e) { f.ok = false; f.err = String(e.message || e).slice(0, 80); }\n      }\n    }\n    await new Promise((r) => setTimeout(r, 3000));\n  }\n}\nfunction liveSpot() {\n  const fresh = [\"Coinbase price\", \"Kraken price\", \"Bitstamp price\"].map(feed).filter((f) => f.p > 0 && now() - f.at < 15e3);\n  if (fresh.length) { S.spot = median(fresh.map((f) => f.p)); S.spotAt = now(); }\n}\nlet owedTurn = 0;\nfunction owed() {            // unsettled rows take turns, so one stuck window cannot hold up the rest\n  const list = S.rows.filter((r) => r.ticker && !r.result && r.close < now() - 4000 && r.source === \"live\");\n  return list.length ? list[owedTurn++ % list.length].ticker : null;\n}\nfunction feedDefs() {\n  return [\n    {name: \"Coinbase price\", key: \"coinbase\", route: \"coinbase\", direct: \"https://api.exchange.coinbase.com/products/BTC-USD/ticker\", every: 3000, use: (j, f) => { Object.assign(f, {p: quote(\"coinbase\", j).mid}); liveSpot(); }},\n    {name: \"Kraken price\", key: \"kraken\", route: \"kraken\", direct: \"https://api.kraken.com/0/public/Ticker?pair=XBTUSD\", every: 3000, use: (j, f) => { Object.assign(f, {p: quote(\"kraken\", j).mid}); liveSpot(); }},\n    {name: \"Bitstamp price\", key: \"bitstamp\", route: \"bitstamp\", direct: \"https://www.bitstamp.net/api/v2/ticker/btcusd/\", every: 3000, use: (j, f) => { Object.assign(f, {p: quote(\"bitstamp\", j).mid}); liveSpot(); }},\n    {name: \"Coinbase 1-minute history\", key: \"candles\", route: \"candles\", direct: () => {\n      const end = Math.floor(now() / 60e3) * 60e3, iso = (t) => new Date(t).toISOString();      // asked for without times, the answer can be several minutes old\n      return \"https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60&start=\" + iso(end - 130 * 60e3) + \"&end=\" + iso(end);\n    }, every: 60e3, use: (j) => {\n      const rows = minutesOf(j, now()), s = sigmaRecent(rows.map((r) => +r[4]), 60);\n      const behind = rows.length ? Math.floor(now() / 60e3) - 1 - rows[rows.length - 1][0] / 60 : 0;\n      if (s) { S.sigma = s; S.sigmaFrom = behind >= 2 ? \"price history is \" + behind + \" min behind\" : \"recent minutes count more\"; }\n      if (rows.length) COINLINE.minutes = rows.map((r) => [r[0] * 1000 + 60e3, +r[4]]);\n      if (S.buf.length < 30) S.buf = rows.slice(-16).map((r) => ({t: r[0] * 1000 + 60e3, p: +r[4]})).filter((b) => b.t <= now());\n    }},\n    {name: \"Kalshi market\", key: \"markets\", route: \"markets\", direct: KALSHI + \"/markets?series_ticker=KXBTC15M&status=open&limit=20\", every: 3000, use: (j) => {\n      const open = openMarket(j, now());\n      const same = S.market?.ticker === open.ticker;\n      S.market = {...open, at: now(), upAsk: sell(open.upAsk), downAsk: sell(open.downAsk)};\n      if (!same) {\n        S.book = null;\n        const open = S.market.close - WINDOW, b = measureBasis(S.buf, open, S.market.target);\n        if (b != null) S.basisList = [...S.basisList.filter((x) => x.close !== S.market.close), {close: S.market.close, b}].slice(-BASIS_KEEP);\n      }\n    }},\n    {name: \"Kalshi order book\", key: \"book\", route: () => S.market ? \"book/\" + S.market.ticker : null, direct: (r) => KALSHI + \"/markets/\" + r.slice(5) + \"/orderbook\", every: 5000, use: (j, f, r) => {\n      if (!S.market || r !== \"book/\" + S.market.ticker) return;          // an answer for a window that has already rolled over\n      S.book = bookSides(j);\n      if (j.orderbook_fp) Object.assign(S.market, {at: now(), upAsk: sell(S.book.upAsk), downAsk: sell(S.book.downAsk)});      // no sellers left means no price, not the last one\n      const cell = (t) => { const td = document.createElement(\"td\"); td.textContent = t; return td; };\n      $(\"bookRows\").replaceChildren(...[...S.book.asks.slice().reverse().map((l) => [\"Sellers\", l]), ...S.book.bids.map((l) => [\"Buyers\", l])].map(([side, [p, n]]) => {\n        const tr = document.createElement(\"tr\"); tr.append(cell(side), cell(p + \"\u00a2\"), cell(Math.round(n).toLocaleString(\"en-US\"))); return tr;\n      }));\n    }},\n    {name: \"Kalshi results\", key: \"market\", route: () => { const t = owed(); return t ? \"market/\" + t : null; }, direct: (r) => KALSHI + \"/markets/\" + r.slice(7), every: 5000, use: (j) => {\n      const m = j.market, r = m && S.rows.find((x) => x.ticker === m.ticker && !x.result);\n      if (r && (m.result === \"yes\" || m.result === \"no\")) settle(r, m.result === \"yes\");\n    }},\n  ];\n}\nasync function startLive() {\n  let pong = null;\n  for (let i = 0; i < 3 && !pong; i++) try { pong = await (await fetch(\"/feed/ping\", {cache: \"no-store\"})).json(); } catch { await new Promise((r) => setTimeout(r, 300)); }\n  S.proxy = pong?.ok === true;\n  const defs = feedDefs();\n  if (S.proxy && pong.bundle) pollBundle(defs); else defs.forEach(poll);\n  if (\"wakeLock\" in navigator) { $(\"awakeRow\").hidden = false; $(\"awake\").addEventListener(\"click\", () => awake(!wantAwake)); document.addEventListener(\"visibilitychange\", () => { if (wantAwake && !document.hidden) awake(true); }); }\n  $(\"awakeNote\").hidden = false;\n  if (pong?.log === true) {\n    $(\"clearLog\").hidden = true;                    // the shared scorecard can only be reset from the Cloudflare account\n    document.addEventListener(\"visibilitychange\", () => { if (!document.hidden) syncLog(); });\n    for (;;) { if (!document.hidden) await syncLog(); await new Promise((r) => setTimeout(r, 20e3)); }\n  } else if (typeof pong?.log === \"string\") {       // the storage it needs was not set up when this was deployed\n    const f = feed(LOGGER); f.ok = false; f.err = pong.log;\n  }\n}\n// ---------- the strategy tournament (Cloudflare version): the host runs and judges it, and this card only shows its table. Nothing here changes a bet.\nconst RACE_EVERY = 300e3, dollars = (c) => (c > 0 ? \"+\" : c < 0 ? \"\u2212\" : \"\") + usd(Math.abs(c) / 100);      // how often to ask again, and cents as dollars with a sign\nasync function syncRace() {\n  if (S.raceAsked && now() - S.raceAsked < RACE_EVERY) return;\n  S.raceAsked = now();\n  try { const r = await fetch(\"/tournament\", {cache: \"no-store\"}), j = r.ok ? await r.json() : null; if (Array.isArray(j?.table) && j.table.length > 1) { S.race = j; S.raceAt = now(); takeSure(j.sure); drawLog(); return; } } catch {}      // no answer: the last table stays, with its time\n  drawRace();\n}\n// The near-certain favorite's bets, by window. The first time they come, the scorecard's menu gets the choice.\nfunction takeSure(s) {\n  S.sureAt = Array.isArray(s?.all) ? new Map(s.all.map(([close, side, ask]) => [close, {side, ask}])) : null;\n  if (S.sureAt && ![...$(\"barPick\").options].some((o) => o.value === SURE)) $(\"barPick\").append(new Option(barName(SURE), SURE));\n}\nfunction drawRace() {\n  drawSure();\n  const j = S.race; $(\"raceCard\").hidden = !j || S.mode === \"demo\" || S.ver !== VER; if ($(\"raceCard\").hidden) return;\n  const champ = j.table.find((r) => r.id === j.champion) || j.table[0], rest = j.table.filter((r) => r !== champ).map((r) => ({...r, gap: r.cents - r.champCents})).map((r) => ({...r, part: r.needs > 0 ? r.gap / r.needs : 0})).sort((a, b) => b.part - a.part);\n  const day = (t, more) => new Date(t).toLocaleString([], {month: \"short\", day: \"numeric\", ...more}), next = Math.min(...rest.map((r) => Date.parse(r.nextCheck)).filter((t) => t > 0));\n  $(\"raceNote\").textContent = rest.length + (rest.length === 1 ? \" strategy runs\" : \" strategies run\") + \" beside the champion, the \" + champ.name + \", on the same live windows, all on paper. \" + (isFinite(next) ? \"Next check: \" + day(next, {weekday: \"short\", hour: \"numeric\", minute: \"2-digit\"}) + \". \" : \"\") + \"Updated \" + hm(S.raceAt) + \".\";\n  const each = (r) => r.bets ? r.bets + (r.bets === 1 ? \" bet, \" : \" bets, \") + cents(r.perBet, true) + (r.give == null ? \"\" : \" \u00b1 \" + r.give.toFixed(1) + \"\u00a2\") : \"no bets yet\";\n  const row = (r, gap, needs, cls) => { const tr = document.createElement(\"tr\"); if (cls) tr.className = cls; [[r.name, each(r)], gap, needs].forEach(([big, small, tone]) => { const td = document.createElement(\"td\"); td.textContent = big; if (tone) td.className = tone; if (small) { const s = document.createElement(\"small\"); s.textContent = small; td.append(s); } tr.append(td); }); return tr; };\n  $(\"raceRows\").replaceChildren(row({...champ, name: champ.name + \" (champion)\"}, [\"\u2013\"], [\"\u2013\"], \"now\"), ...rest.map((r) => row(r, [dollars(r.gap), \"\", r.part >= 1 ? \"win\" : \"\"], r.needs == null ? [\"\u2013\", \"too few\"] : [dollars(r.needs), r.part >= 1 ? \"reached\" : r.gap > 0 ? Math.floor(r.part * 100) + \"% there\" : r.gap < 0 ? \"behind\" : \"level\"])));\n  const news = (j.events || []).filter((e) => e.what !== \"started\" && !/^cut .*one of the five/.test(e.what)).slice(0, 3), name = (id) => (j.ideas || []).find((x) => x.id === id)?.name || id;\n  const told = [news.length ? \"Latest: \" + news.map((e) => name(e.id) + \", \" + day(Date.parse(e.t)) + \": \" + e.what).join(\"; \") + \".\" : \"\", j.cap?.note || \"\"].filter(Boolean); $(\"raceNews\").hidden = !told.length; $(\"raceNews\").textContent = told.join(\" \");\n  $(\"raceKey\").textContent = \"Under each name: its bets and its average per bet. \u201cAhead or behind\u201d is a strategy\u2019s profit minus the champion\u2019s on the same windows, at about one $1 contract a bet, after Kalshi\u2019s fee. \u201cNeeds\u201d is how far ahead it has to be today before luck stops being a likely reason. The bar is high because \" + j.everTried + \" ideas have been tried, and with that many one will look good by chance. It rises as windows add up, but a real edge rises faster.\";\n}\n\n// The test of near-certain favorites, worked out by the host from Kalshi's minute prices and sent with the tournament.\nfunction drawSure() {\n  const s = S.race?.sure; $(\"sureCard\").hidden = !s || S.mode === \"demo\" || S.ver !== VER; if ($(\"sureCard\").hidden) return;\n  const from = Date.parse(s.from), count = (v) => v.toLocaleString(\"en-US\"), when = new Date(from).toLocaleString([], {month: \"short\", day: \"numeric\", hour: \"numeric\", minute: \"2-digit\"}), tone = s.cents > 0 ? \"win\" : s.cents < 0 ? \"loss\" : \"\", two = (v) => (v > 0 ? \"+\" : v < 0 ? \"\u2212\" : \"\") + Math.abs(v).toFixed(2) + \"\u00a2\";\n  $(\"sureNote\").textContent = s.verdict ? \"Judged on \" + count(s.bets) + \" bets: it \" + (s.verdict === \"passed\" ? \"passed.\" : s.verdict === \"not proven\" ? \"ran out of time, so it is not proven.\" : \"did not pass.\") + \" Later bets aren\u2019t counted.\" : s.bets ? count(s.bets) + \" of \" + count(s.ends.bets) + \" bets settled, in windows opening from \" + when + \".\" : now() < from ? \"Starts from zero with the window opening \" + when + \".\" : \"Waiting for the first bet to settle, in windows opening from \" + when + \".\";\n  $(\"sureWon\").textContent = s.bets ? (100 * s.won / s.bets).toFixed(1) + \"%\" : \"\u2013\"; $(\"sureOf\").textContent = s.bets ? count(s.won) + \" of \" + count(s.bets) : \"\";\n  $(\"sureNeed\").textContent = s.bets ? s.needWon.toFixed(1) + \"%\" : \"\u2013\"; $(\"sureTotal\").textContent = s.bets ? dollars(s.cents) : \"\u2013\"; $(\"sureTotal\").className = tone;\n  $(\"sureAvg\").textContent = s.bets ? two(s.perBet) : \"\u2013\"; $(\"sureAvg\").className = tone; $(\"sureRange\").textContent = !s.bets ? \"\" : s.give == null ? \"too few for a range\" : \"\u00b1 \" + s.give.toFixed(2) + \"\u00a2\";\n}\n\n// ---------- background logging (Cloudflare version): the host logs and settles every window, and this page only shows it\nconst LOGGER = \"Background logging\";\nconst cloudOn = () => !!S.feeds[LOGGER] && S.feeds[LOGGER].ok && now() - S.feeds[LOGGER].at < 120e3;\nasync function syncLog() {\n  const f = feed(LOGGER);\n  if (S.mode === \"demo\") return;\n  try {\n    const r = await fetch(\"/log?part=1\" + (S.logV ? \"&v=\" + S.logV : \"\"), {cache: \"no-store\"});\n    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || \"HTTP \" + r.status);\n    const j = await r.json();\n    if (S.mode === \"demo\") return;\n    if (j.rows) {\n      const have = new Set(j.rows.map((x) => x.id));\n      S.rows = [...j.rows, ...S.rows.filter((x) => (j.part || x.source !== \"cloud\") && !have.has(x.id))].sort((a, b) => b.close - a.close);\n      if (Array.isArray(j.marks)) S.marks = new Map(j.marks.map(([close, s, up, down]) => [close + \"/\" + s, [up, down]]));      // Kalshi\u2019s own prices for the looks that were late\n      S.logV = j.v; keep(); drawLog();\n    }\n    f.ok = true; f.at = now(); f.err = \"\"; S.cloudBasis = j.basis || null;\n    const miss = j.missed ? \" \" + j.missed + (j.missed === 1 ? \" window\" : \" windows\") + \" missed\" + (j.lastMiss ? \", the last because: \" + j.lastMiss : \"\") + \".\" : \" No windows missed.\";\n    const closed = j.shut ? \" Kalshi was closed for \" + j.shut + \" more: it shuts on Thursdays from 3 to 5 AM New York time.\" : \"\";\n    $(\"storeNote\").textContent = \"Logged by Cloudflare since \" + when(j.since) + \".\" + miss + closed + (j.next ? \" Next check \" + hm(j.next) + \".\" : \"\");\n    $(\"awakeNote\").textContent = \"Cloudflare logs and settles every window by itself. You can close this page.\";\n    syncRace();\n  } catch (e) {\n    f.ok = false; f.err = String(e.message || e).slice(0, 80);\n    $(\"awakeNote\").textContent = \"Background logging isn\u2019t answering, so windows are only logged while this page is open and on screen.\";\n  }\n}\nlet lock = null, wantAwake = false;\nasync function awake(on) {\n  wantAwake = on;\n  try { if (on) lock = await navigator.wakeLock.request(\"screen\"); else { await lock?.release(); lock = null; } }\n  catch { wantAwake = false; lock = null; $(\"awakeNote\").textContent = \"This browser would not keep the screen on. Windows are only logged while this page is open and on screen.\"; }\n  $(\"awake\").textContent = wantAwake ? \"Screen stays on. Tap to stop.\" : \"Keep the screen on\";\n}\n\n// ---------- simulated feed (for trying the board; never mixed with real prices)\nfunction startSim() {\n  if (S.mode !== \"demo\") S.before = {mode: S.mode, buf: S.buf, spot: S.spot, spotAt: S.spotAt, sigma: S.sigma, sigmaFrom: S.sigmaFrom, market: S.market, book: S.book};\n  S.mode = \"demo\"; S.market = null; S.book = null; S.buf = [];\n  S.sim = {p: 46800, sig: 9}; S.sigma = 9; S.sigmaFrom = \"simulated\"; mode(); drawLog();\n}\nfunction stopSim() {\n  Object.assign(S, S.before || {mode: IN_CLAUDE ? \"paper\" : \"live\"}); S.sim = null; S.rows = S.rows.filter((r) => r.source !== \"sim\"); mode(); drawLog();\n}\nfunction simTick(t) {\n  const g = () => { let u = 0; for (let i = 0; i < 6; i++) u += Math.random(); return (u - 3) * Math.SQRT2; };\n  S.sim.p += S.sim.sig * g(); S.spot = S.sim.p; S.spotAt = t;\n  const close = closeOf(t);\n  if (!S.market || S.market.close !== close) {\n    const old = S.market, lastMin = S.buf.filter((b) => old && b.t >= old.close - 60e3 && b.t <= old.close);\n    if (old && lastMin.length) for (const r of S.rows.filter((x) => x.ticker === old.ticker && !x.result)) settle(r, lastMin.reduce((a, b) => a + b.p, 0) / lastMin.length >= old.target);\n    S.market = {ticker: \"SIM\", target: Math.round(S.sim.p * 100) / 100, close, upAsk: null, downAsk: null};\n  }\n  const fair = chanceUp({spot: S.sim.p + 25 * g(), target: S.market.target, secsLeft: (close - t) / 1000, sigma: S.sim.sig * 1.15, avgSoFar: S.sim.p}) * 100;\n  const mid = Math.min(98, Math.max(2, Math.round(fair)));\n  S.market.upAsk = Math.min(99, mid + 1); S.market.downAsk = Math.min(99, 100 - mid + 1);\n}\n\n// ---------- the paper tracker inside Claude: price through the CoinGecko connector, Kalshi numbers typed in\nfunction useChart(payload) {\n  const j = typeof payload === \"string\" ? JSON.parse(payload) : payload, pr = (j?.prices || []).map(Number).filter((p) => p > 0);\n  if (pr.length < 10 || S.mode !== \"paper\") return;\n  const step = (j.endTs - j.startTs) / (pr.length - 1);\n  S.sigma = sigmaFromSeries(pr, step / 1000); S.sigmaFrom = \"from the last day\"; S.spot = pr[pr.length - 1]; S.spotAt = +j.endTs || now();\n  S.buf = pr.map((p, i) => ({t: j.startTs + i * step, p})).filter((b) => b.t >= now() - WINDOW);\n  const f = feed(\"CoinGecko price\"); f.ok = true; f.at = now(); f.err = \"\";\n}\nasync function startClaude() {\n  const f = feed(\"CoinGecko price\"); f.err = \"waiting for the connector\";\n  claude.use(\"db\").then(async (db) => {\n    if (!db) { $(\"storeNote\").textContent = \"Saved in this browser only.\"; return; }\n    try {\n      const snap = await db.collection(\"bets\").get(), have = new Set(S.rows.map((r) => r.id));\n      for (const d of snap.docs || []) { const r = d.data(); if (r?.id && !have.has(r.id)) S.rows.push({...r}); }\n      S.rows.sort((a, b) => b.close - a.close); S.db = db; $(\"storeNote\").textContent = \"Saved to this page in Claude.\"; drawLog();\n    } catch { $(\"storeNote\").textContent = \"Saved in this browser only.\"; }\n  });\n  claude.use(\"mcp\").then((mcp) => {\n    if (!mcp) { f.err = \"connector not available here; type the price instead\"; return; }\n    try {\n      mcp.watchTool(\"CoinGecko\", \"get-coin-market-chart\", {id: \"bitcoin\", days: \"1\"}, (ev) => {\n        if (ev?.type === \"data\") { try { useChart(ev.result?.payload); } catch (e) { f.ok = false; f.err = \"unreadable answer\"; } }\n        else if (ev?.type === \"error\") { f.ok = false; f.err = String(ev.error?.code || ev.code || \"connector error\").slice(0, 60); }\n      }, {refetchInterval: 60000});\n    } catch (e) { f.err = String(e.message || e).slice(0, 60); }\n  });\n}\n\n// ---------- wiring\n// A typed target and prices belong to one window, so they are cleared when the next one starts.\nfunction roll() {\n  const close = closeOf(now()), had = S.manual.target || S.manual.up || S.manual.down; if (S.typedFor === close) return;\n  S.typedFor = close; for (const [id, key] of [[\"mTarget\", \"target\"], [\"mUp\", \"up\"], [\"mDown\", \"down\"]]) S.manual[key] = $(id).value = \"\";\n  if (had) $(\"manualNote\").textContent = \"A new window has started. Type its target and prices.\";\n}\nfunction tick() {\n  const t = now(); roll();\n  if (S.mode === \"demo\") simTick(t);\n  if (S.spot != null && (S.mode !== \"paper\") && t - S.spotAt < 20e3) { S.buf.push({t, p: S.spot}); if (S.buf.length > 1300) S.buf.splice(0, S.buf.length - 1200); }\n  if (S.mode === \"live\" && !S.sigma && S.buf.length > 180) { S.sigma = sigmaFromSeries(S.buf.filter((_, i) => i % 10 === 0).map((b) => b.p), 10); S.sigmaFrom = \"from this session\"; }\n  draw(); drawFeeds();\n}\nfunction manualBet(pick) {\n  roll(); const v = view(), note = $(\"manualNote\");\n  if (v.pUp == null) { note.textContent = \"Add a Bitcoin price and a target first.\"; return; }\n  if (!v.fresh) { note.textContent = \"Type the current Bitcoin price first. The one shown is \" + oldBy(v.age) + \" old.\"; return; }\n  if (pick && (pick === \"up\" ? v.upAsk : v.downAsk) == null) { note.textContent = \"Add what that side costs first.\"; return; }\n  if (v.secsLeft < 5) { note.textContent = \"This window is about to close. Wait for the next one.\"; return; }\n  const before = S.rows.filter((r) => r.source === \"typed\" && r.close === v.close), tap = v.close + \"/\" + pick;\n  if (before.length && !(S.again?.tap === tap && v.t - S.again.t < 6000)) {\n    S.again = {tap, t: v.t}; note.textContent = \"You already logged \" + before.map((r) => r.pick ? (r.pick === \"up\" ? \"Up\" : \"Down\") + \" at \" + tidy(r.cost) : \"a pass\").join(\", \") + \" for this window. Tap again to add this one too.\"; return;\n  }\n  S.again = null; const r = logRow({...v, ticker: null}, pick, true);\n  note.textContent = r ? \"Logged for the window closing at \" + hm(r.close) + \". After it closes, mark how it settled in the scorecard.\" : \"That could not be logged.\";\n}\nfunction start(saved) {\n  try { S.rows = JSON.parse(localStorage.getItem(\"fvb.rows.v1\") || \"[]\").filter((r) => r && r.id && r.close && r.source !== \"sim\"); } catch { S.rows = []; }\n  Object.assign(S.manual, saved?.manual || {}); S.typedFor = saved?.typedFor ?? null;\n  for (const [id, key] of [[\"mSpot\", \"spot\"], [\"mTarget\", \"target\"], [\"mUp\", \"up\"], [\"mDown\", \"down\"]]) {\n    $(id).value = S.manual[key] || \"\";\n    $(id).addEventListener(\"input\", () => { S.manual[key] = $(id).value; if (key === \"spot\") S.typedAt = now(); draw(); });\n  }\n  window.claude?.hot?.snapshot?.(() => ({manual: S.manual, typedFor: S.typedFor}));\n  $(\"betUp\").addEventListener(\"click\", () => manualBet(\"up\")); $(\"betDown\").addEventListener(\"click\", () => manualBet(\"down\")); $(\"betPass\").addEventListener(\"click\", () => manualBet(null));\n  $(\"verBtn\").addEventListener(\"click\", () => { S.ver = S.ver === VER ? 1 : VER; S.openRow = null; drawLog(); });\n  $(\"sizePick\").append(...SIZES.map(([k, name]) => new Option(name, k, k === \"f20\", k === \"f20\")));\n  $(\"sizePick\").addEventListener(\"change\", (e) => { S.size = e.target.value; drawGrow(); });\n  $(\"moodPick\").append(...MOODS.map(([k, name]) => new Option(name, k, k === \"all\", k === \"all\")));\n  $(\"moodPick\").addEventListener(\"change\", (e) => { S.mood = e.target.value; drawGrow(); });\n  $(\"logMood\").append(...MOODS.map(([k, name]) => new Option(name, k, k === \"all\", k === \"all\")));\n  $(\"logMood\").addEventListener(\"change\", (e) => { S.logMood = e.target.value; drawLog(); });\n  $(\"barMood\").append(...MOODS.map(([k, name]) => new Option(name, k, k === \"all\", k === \"all\")));\n  $(\"barMood\").addEventListener(\"change\", (e) => { S.barMood = e.target.value; drawBars(); });\n  $(\"gridPick\").addEventListener(\"change\", (e) => { S.gridShow = e.target.value; drawGrid(); });\n  $(\"growChart\").addEventListener(\"pointerdown\", (e) => lookAt(e.clientX)); $(\"growChart\").addEventListener(\"pointermove\", (e) => { if (e.pointerType === \"mouse\" || e.buttons) lookAt(e.clientX); });\n  $(\"growChart\").addEventListener(\"pointerleave\", (e) => { if (e.pointerType === \"mouse\") { G.at = null; drawLines(); } });\n  $(\"growChart\").addEventListener(\"keydown\", (e) => { const n = G.times.length - 1, d = {ArrowLeft: -1, ArrowRight: 1}[e.key]; if (!d) return; e.preventDefault(); const i = Math.max(0, Math.min(n, (G.at ?? n) + d)); G.at = i === n ? null : i; drawLines(); });\n  const frameButtons = (then, list = FRAMES) => list.map(([k, name,, long]) => { const b = document.createElement(\"button\"); b.textContent = name; b.setAttribute(\"aria-label\", long ? \"Last \" + long : \"All\"); b.addEventListener(\"click\", () => then(k)); return b; });\n  $(\"framePick\").append(...frameButtons((k) => { S.frame = k; G.at = null; drawGrow(); })); $(\"logFrames\").append(...frameButtons((k) => { S.logFrame = k; drawLog(); }));\n  $(\"growNow\").addEventListener(\"click\", () => { G.at = null; drawLines(); }); addEventListener(\"resize\", () => { drawLines(); drawBitcoin(); });\n  $(\"btcChart\").addEventListener(\"pointerdown\", (e) => pointAtBitcoin(e.clientX)); $(\"btcChart\").addEventListener(\"pointermove\", (e) => { if (e.pointerType === \"mouse\" || e.buttons) pointAtBitcoin(e.clientX); });\n  $(\"btcChart\").addEventListener(\"pointerleave\", (e) => { if (e.pointerType === \"mouse\") { COINLINE.at = null; drawBitcoin(); } });\n  $(\"btcChart\").addEventListener(\"keydown\", (e) => { const d = {ArrowLeft: -1, ArrowRight: 1}[e.key]; if (!d) return; e.preventDefault(); const c = COINLINE; lookAtBitcoin((c.at == null ? c.pts.length - 1 : nearest(c.pts, c.at)) + d); });\n  $(\"btcFrames\").append(...frameButtons((k) => { S.btcFrame = k; COINLINE.at = null; drawBitcoin(); }, COIN_FRAMES)); $(\"btcNow\").addEventListener(\"click\", () => { COINLINE.at = null; drawBitcoin(); });\n  $(\"barPick\").append(...rulesNow().map((min) => new Option(barName(min), min, min === MIN_EDGE, min === MIN_EDGE)));\n  $(\"barPick\").addEventListener(\"change\", (e) => { S.bar = NAMED.includes(e.target.value) ? e.target.value : +e.target.value; drawLog(); });\n  $(\"simOn\").addEventListener(\"click\", startSim); $(\"simOff\").addEventListener(\"click\", stopSim);\n  $(\"clearLog\").addEventListener(\"click\", (e) => {\n    const b = e.currentTarget;\n    if (b.dataset.sure !== \"1\") { b.dataset.sure = \"1\"; b.textContent = \"Tap again to clear everything\"; setTimeout(() => { b.dataset.sure = \"\"; b.textContent = \"Clear the scorecard\"; }, 4000); return; }\n    const old = S.rows; S.rows = []; try { localStorage.removeItem(\"fvb.rows.v1\"); } catch {}\n    if (S.db) old.forEach((r) => S.db.doc(\"bets/\" + r.id).delete().catch(() => {}));\n    b.dataset.sure = \"\"; b.textContent = \"Clear the scorecard\"; drawLog();\n  });\n  $(\"copyCsv\").addEventListener(\"click\", async () => {\n    try { await navigator.clipboard.writeText(csv()); $(\"storeNote\").textContent = \"Copied.\"; }\n    catch { $(\"csvWrap\").hidden = false; $(\"csvOut\").value = csv(); $(\"csvOut\").select(); }\n  });\n  mode(); drawLog();\n  if (IN_CLAUDE) startClaude(); else startLive();\n  tick(); setInterval(tick, 1000);\n}\nif (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});\n<\/script>\n<\/body>\n<\/html>\n";
