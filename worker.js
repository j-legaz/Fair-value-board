// 15-minute fair-value board, as one file for Cloudflare Workers.
// It serves the board page, fetches public Bitcoin prices and Kalshi's public market data for it,
// and logs every 15-minute window by itself on a timer, whether or not anyone has the page open.
// It only reads public data. It holds no keys, cannot log in anywhere and cannot place orders.
import { DurableObject } from "cloudflare:workers";

const BASES = {
  KALSHI_BASE: "https://external-api.kalshi.com/trade-api/v2",
  COINBASE_BASE: "https://api.exchange.coinbase.com",
  KRAKEN_BASE: "https://api.kraken.com",
  BITSTAMP_BASE: "https://www.bitstamp.net",
};
const TICKER = /^KXBTC15M-[A-Z0-9-]{4,40}$/; // only this one Kalshi series can be asked for
const PAST = /^path\/(KXBTC15M-[A-Z0-9-]{4,40})\/(\d{10})$/; // a finished window's minute-by-minute prices, with the time it closed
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
  const past = PAST.exec(route);
  if (past) return [base("KALSHI_BASE") + "/series/KXBTC15M/markets/" + past[1] + "/candlesticks?start_ts=" + (past[2] - 840) + "&end_ts=" + past[2] + "&period_interval=1", 2000];
  return null;
}

// Fetches one source. Always answers {ok, body} or {ok, err}; the page shows err in its feed table.
async function get(route, env) {
  const target = upstream(route, env);
  if (!target) return { ok: false, err: "unknown feed" };
  const [url, keep] = target, hit = cache.get(url), now = Date.now();
  if (hit && now - hit[0] < keep) return hit[1];
  let answer;
  try {
    const r = await fetch(url, {
      headers: { "user-agent": "fair-value-board/1.0", accept: "application/json" },
      signal: AbortSignal.timeout(7000),
    });
    const body = await r.text();
    if (!r.ok) answer = { ok: false, err: "HTTP " + r.status };
    else if (!/^\s*[\[{]/.test(body)) answer = { ok: false, err: "not a data answer" };
    else answer = { ok: true, body };
  } catch (e) {
    answer = { ok: false, err: String((e && e.message) || e).slice(0, 120) };
  }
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
const LOOKS = [300, 600]; // extra looks at 5 and 10 minutes in, saved with the row. They never place a paper bet.
const LOOK_GRACE = 60; // seconds a late look is still worth taking
const CENTS_OFF = [1, 2]; // how far under the asking price each paper offer is
const PULL = 60e3; // paper offers are pulled a minute before the window closes
const OFFER_TRIES = 12; // how often to ask for a finished window's prices before leaving its paper offers unscored
const MOST = 5000; // the most rows the page is sent
const HISTORY_OLD = 15; // minutes. Older price history than this is not used. At 15 it adds about 0.001 to a forecast error of 0.225 (67,981 past windows).
const SLOT = (PRE * 1000) / 6; // our own price is noted six times in the minute before each window opens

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

export class BoardLog extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS rows (id TEXT PRIMARY KEY, close INTEGER NOT NULL, open INTEGER NOT NULL, tries INTEGER NOT NULL, retry INTEGER NOT NULL, data TEXT NOT NULL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS by_close ON rows (close)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS still_open ON rows (retry) WHERE open = 1");
    this.sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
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

  // What the page shows. If nothing changed since version v, the rows are left out. With part, only the rows changed since v are sent.
  // Rows are read from storage once and then kept in memory, so many pages or requests cannot use up the daily limit on reads.
  async read(v, part) {
    await this.wake();
    const version = this.meta("v") || 0;
    const out = { v: version, since: this.meta("since"), missed: this.meta("missed") || 0, lastMiss: this.meta("lastMiss"), basis: basisOf(this.meta("basis"), this.now()), next: await this.ctx.storage.getAlarm() };
    if (v !== version) {
      if (!this.kept) {
        this.kept = new Map(this.sql.exec("SELECT data FROM rows ORDER BY close DESC LIMIT " + MOST).toArray().reverse().map((r) => { const row = JSON.parse(r.data); return [row.id, { v: version, row }]; }));
        this.keptFrom = version;
      }
      out.part = !!part && v >= this.keptFrom && v < version;
      out.rows = [...this.kept.values()].filter((x) => !out.part || x.v > v).map((x) => x.row);
    }
    return out;
  }

  async alarm() {
    this.busy = true;
    this.kick = false;
    let next;
    try { await this.settleDue(); next = Math.min(await this.sampleDue(), await this.logDue(), await this.lookDue()); }
    catch (e) { next = this.now() + 30e3; this.meta("why", String((e && e.message) || e).slice(0, 120)); }
    finally { this.busy = false; }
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
      return nextWindow;
    } catch (e) {
      this.meta("why", String((e && e.message) || e).slice(0, 120));
      return Math.min(this.now() + 15e3, Math.max(this.now() + 1000, close - SNAP_BEFORE * 1000 + 500)); // try again shortly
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

  // Looks again at 5 and 10 minutes in and saves what it saw with the row.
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
        row.looks = [...(row.looks || []), { s, t: o.t, spot: o.more.spot, basis: o.more.basis, move: o.more.move, pUp: +o.pUp.toFixed(4), upAsk: o.upAsk, downAsk: o.downAsk, pOld: o.more.pOld, behind: o.more.behind }];
        const offer = s === LOOKS[0] ? placeOffers(o, s) : null;
        if (offer) row.offers = [...(row.offers || []), offer];
        this.sql.exec("UPDATE rows SET data = ? WHERE id = ?", JSON.stringify(row), rec.id);
        this.changed(row);
      } catch { return this.now() + 15e3; }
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
    return { t, close, secsLeft, ticker: market.ticker, pUp, upAsk, downAsk, more: { spot: +p.mid.toFixed(2), ...p.each, target: market.target, basis: basis.v, basisN: basis.n,
      move: +(sigma * Math.sqrt(60)).toFixed(2), upSize: book.upSize, downSize: book.downSize, pOld: pOld == null ? null : +pOld.toFixed(4), behind } };
  }

  async snapshot(close) {
    const o = await this.observe(close);
    if (o.secsLeft < SNAP_BEFORE) throw new Error("the feeds answered too late");
    o.v = verdict(o.pUp, o.upAsk, o.downAsk);
    const offer = placeOffers(o, SNAP_AFTER);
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

  // Everything the board needs for one refresh, in one request.
  if (path === "/feed/all") {
    const routes = { coinbase: "coinbase", kraken: "kraken", bitstamp: "bitstamp", markets: "markets" };
    if (url.searchParams.get("candles") === "1") routes.candles = "candles";
    const book = url.searchParams.get("book"), settle = url.searchParams.get("settle");
    if (book && TICKER.test(book)) routes.book = "book/" + book;
    if (settle && TICKER.test(settle)) routes.market = "market/" + settle;
    const keys = Object.keys(routes), answers = await Promise.all(keys.map((k) => (k === "candles" ? history(env) : get(routes[k], env))));
    return json({ t: Date.now(), feeds: Object.fromEntries(keys.map((k, i) => [k, answers[i]])) });
  }

  // One feed at a time, in the source's own format.
  if (path.startsWith("/feed/")) {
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
const PAGE = "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>15-minute fair-value board<\/title>\n<meta name=\"claude:search\" content=\"A signal board and paper-trading scorecard for 15-minute Bitcoin up-or-down contracts. It shows the Bitcoin price against the contract's target, the time left, an estimated chance of settling up, and whether either side is cheap after fees. Each window is logged with its result so the scorecard shows wins, losses and paper profit. Also called a fair-value calculator, scalp board or prediction-market tracker.\">\n<style>\n:root{--bg:#f6f5f1;--panel:#fff;--ink:#1b1b19;--mute:#6a6963;--line:#dedcd4;--up:#0b7a53;--down:#b3402e;--accent:#2a63c6;--warn:#96690a}\n@media (prefers-color-scheme:dark){:root{--bg:#161615;--panel:#1f1f1d;--ink:#f1f0ea;--mute:#a09e96;--line:#34332f;--up:#35b987;--down:#ee7c69;--accent:#6ea0f2;--warn:#d6a53c}}\n*{box-sizing:border-box}\nbody{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;font-variant-numeric:tabular-nums}\nmain{max-width:980px;margin:0 auto;padding:16px;display:grid;gap:16px}\nh1{font-size:22px;margin:0;font-weight:600}h2{font-size:16px;margin:0 0 10px;font-weight:600}\n.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px;min-width:0}\n.mute{color:var(--mute);font-size:14px}.big{font-size:30px;font-weight:600;line-height:1.15}\nbutton{font:inherit;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:999px;padding:9px 16px;min-height:42px;cursor:pointer}\nbutton.solid{background:var(--ink);color:var(--bg);border-color:var(--ink)}\nbutton:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n[hidden]{display:none!important}\n@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}\n<\/style>\n<\/head>\n<body>\n<main>\n<style>\n.top{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}\n.pill{display:inline-flex;gap:8px;align-items:center;border:1px solid var(--line);border-radius:999px;padding:5px 12px;font-size:13px;color:var(--mute)}\n.pill i{width:8px;height:8px;border-radius:50%;background:var(--mute)}\n.pill.ok i{background:var(--up)}.pill.sim i{background:var(--warn)}\n.banner{border-left:4px solid var(--warn);padding:10px 14px;font-size:14px}\n<\/style>\n<header class=\"top\">\n  <h1>15-minute fair-value board<\/h1>\n  <div class=\"top\"><span class=\"pill\" id=\"modePill\"><i><\/i><span id=\"modeText\">Starting<\/span><\/span><span class=\"mute\" id=\"clock\"><\/span><\/div>\n<\/header>\n<div class=\"card banner\" id=\"simBanner\" hidden>Simulated data. These are made-up prices so you can see how the board works. <button id=\"simOff\">Stop simulation<\/button><\/div>\n<div class=\"card banner\" id=\"note\" hidden><\/div>\n\n<style>\n.tiles{display:grid;gap:1px;grid-template-columns:repeat(2,minmax(0,1fr));background:var(--line);border:1px solid var(--line);border-radius:12px;overflow:hidden}\n@media(min-width:720px){.tiles{grid-template-columns:repeat(5,minmax(0,1fr))}}\n.tile{background:var(--panel);padding:14px;display:grid;gap:2px;align-content:start}\n.tile b{font-size:22px;font-weight:600}\n@media(max-width:719px){.tile:last-child{grid-column:1/-1}}\n.bar{height:6px;border-radius:3px;background:var(--line);overflow:hidden}.bar i{display:block;height:100%;background:var(--accent);width:0}\n<\/style>\n<section aria-label=\"This window\">\n  <div class=\"tiles\">\n    <div class=\"tile\"><span class=\"mute\">Bitcoin now<\/span><b id=\"spot\">\u2013<\/b><span class=\"mute\" id=\"spotNote\">no price yet<\/span><\/div>\n    <div class=\"tile\"><span class=\"mute\">Target<\/span><b id=\"target\">\u2013<\/b><span class=\"mute\">settles up at or above<\/span><\/div>\n    <div class=\"tile\"><span class=\"mute\">Gap to target<\/span><b id=\"gap\">\u2013<\/b><span class=\"mute\" id=\"gapNote\">&nbsp;<\/span><\/div>\n    <div class=\"tile\"><span class=\"mute\">Closes in<\/span><b id=\"left\">\u2013<\/b><div class=\"bar\"><i id=\"leftBar\"><\/i><\/div><\/div>\n    <div class=\"tile\"><span class=\"mute\">Typical 1-minute move<\/span><b id=\"vol\">\u2013<\/b><span class=\"mute\" id=\"volNote\">&nbsp;<\/span><\/div>\n  <\/div>\n<\/section>\n\n<style>\n.fair{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));align-items:start}\ntable{border-collapse:collapse;width:100%;font-size:15px}\nth{font-weight:500;color:var(--mute);font-size:13px;text-align:right;padding:4px 0 6px 10px}\ntd{text-align:right;padding:9px 0 9px 10px;border-top:1px solid var(--line)}\nth:first-child,td:first-child{text-align:left;padding-left:0}\n.verdict{font-size:20px;font-weight:600}.verdict.up{color:var(--up)}.verdict.down{color:var(--down)}\n.scroll{overflow-x:auto}\n<\/style>\n<section class=\"card\" aria-label=\"Fair value\">\n  <div class=\"fair\">\n    <div>\n      <h2>Chance of settling up<\/h2>\n      <div class=\"big\" id=\"pUp\">\u2013<\/div>\n      <p class=\"mute\" id=\"pNote\">Needs a price, a target and the time left.<\/p>\n      <p class=\"verdict\" id=\"verdict\" aria-live=\"polite\">No call yet<\/p>\n      <p class=\"mute\" id=\"verdictNote\">A side counts as cheap only if it beats its price and fee by 3\u00a2 or more.<\/p>\n    <\/div>\n    <div class=\"scroll\">\n      <table>\n        <thead><tr><th>Per $1 contract<\/th><th>Costs now<\/th><th>Worth<\/th><th>Fee<\/th><th>Edge<\/th><\/tr><\/thead>\n        <tbody>\n          <tr><td>Up<\/td><td id=\"upAsk\">\u2013<\/td><td id=\"upFair\">\u2013<\/td><td id=\"upFee\">\u2013<\/td><td id=\"upEdge\">\u2013<\/td><\/tr>\n          <tr><td>Down<\/td><td id=\"dnAsk\">\u2013<\/td><td id=\"dnFair\">\u2013<\/td><td id=\"dnFee\">\u2013<\/td><td id=\"dnEdge\">\u2013<\/td><\/tr>\n        <\/tbody>\n      <\/table>\n      <p class=\"mute\">\u201cWorth\u201d is this board\u2019s estimate, not a fact. Edge is worth minus cost minus fee.<\/p>\n    <\/div>\n  <\/div>\n<\/section>\n\n<style>\n.grid2{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));align-items:start}\nsvg{display:block;width:100%;height:180px}\n.fields{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}\nlabel{display:grid;gap:4px;font-size:14px;color:var(--mute)}\ninput,textarea{font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px;min-height:44px;width:100%}\n.row{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}\n<\/style>\n<div class=\"grid2\">\n  <section class=\"card\" id=\"chartCard\" aria-label=\"Price chart\">\n    <h2>Price against target<\/h2>\n    <svg id=\"chart\" role=\"img\" aria-label=\"Bitcoin price over the last 15 minutes against the target\"><\/svg>\n    <p class=\"mute\" id=\"chartNote\">The dashed line is the target.<\/p>\n  <\/section>\n\n  <section class=\"card\" id=\"manual\" hidden aria-label=\"Your numbers\">\n    <h2>Numbers from Kalshi<\/h2>\n    <p class=\"mute\">Copy these from the contract\u2019s page. The board fills in the time left.<\/p>\n    <div class=\"fields\">\n      <label>Bitcoin price, $<input id=\"mSpot\" inputmode=\"decimal\" autocomplete=\"off\"><\/label>\n      <label>Target price, $<input id=\"mTarget\" inputmode=\"decimal\" autocomplete=\"off\"><\/label>\n      <label>Up costs, \u00a2<input id=\"mUp\" inputmode=\"decimal\" autocomplete=\"off\"><\/label>\n      <label>Down costs, \u00a2<input id=\"mDown\" inputmode=\"decimal\" autocomplete=\"off\"><\/label>\n    <\/div>\n    <div class=\"row\">\n      <button class=\"solid\" id=\"betUp\">Log paper bet: Up<\/button>\n      <button class=\"solid\" id=\"betDown\">Log paper bet: Down<\/button>\n      <button id=\"betPass\">Log a pass<\/button>\n    <\/div>\n    <p class=\"mute\" id=\"manualNote\">&nbsp;<\/p>\n  <\/section>\n\n  <section class=\"card\" id=\"book\" hidden aria-label=\"Order book\">\n    <h2>Kalshi order book, Up side<\/h2>\n    <div class=\"scroll\"><table><thead><tr><th>Side<\/th><th>Price<\/th><th>Contracts<\/th><\/tr><\/thead><tbody id=\"bookRows\"><\/tbody><\/table><\/div>\n  <\/section>\n<\/div>\n\n<style>\n.stats{display:grid;gap:10px 22px;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin-bottom:12px}\n.stats b{display:block;font-size:20px;font-weight:600}\n.win{color:var(--up)}.loss{color:var(--down)}\n#barPickWrap{max-width:260px;margin-bottom:14px}select{font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px;min-height:44px;width:100%}select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n#sizeWrap{max-width:260px;margin-bottom:8px}#growRows small{display:block;font-weight:400;font-size:13px;color:var(--mute)}#growRows td:not(:first-child){white-space:nowrap}@media(max-width:360px){#growRows td{font-size:14px}}#growRows tr.now td{font-weight:600}\n#whatIf{border-left:4px solid var(--warn);padding-left:12px;margin:0 0 14px}\ntd button{min-height:34px;padding:4px 10px;font-size:13px}\ntd button.more{border:0;background:none;padding:0;font:inherit;color:inherit;text-decoration:underline;text-decoration-color:var(--mute);text-underline-offset:4px;min-height:28px;white-space:nowrap;text-align:left}\n#logRows td{white-space:nowrap}#logRows td.detail{white-space:normal}#logRows td.day{color:var(--mute);font-size:13px;padding-bottom:4px}\ntd.none{color:var(--mute)}td.detail{text-align:left;color:var(--mute);font-size:14px;line-height:1.5;border-top:0;padding-top:0}\n<\/style>\n<section class=\"card\" id=\"growCard\" aria-label=\"If you had started with $1,000\" hidden>\n  <h2>If you had started with $1,000<\/h2>\n  <label id=\"sizeWrap\">Bet size<select id=\"sizePick\"><\/select><\/label>\n  <table>\n    <thead><tr><th>Strategy<\/th><th>Balance now<\/th><th>Worst drop<\/th><\/tr><\/thead>\n    <tbody id=\"growRows\"><\/tbody>\n  <\/table>\n  <p class=\"mute\" id=\"growNote\"><\/p>\n  <p class=\"mute\">\u201cAlways the favorite\u201d buys whichever side costs more. \u201cAgainst 3 in a row\u201d bets the other way after three windows settle the same.<\/p>\n  <p class=\"mute\">Pretend money and past windows, not a forecast. A short lucky run makes most rows look good, and bigger bets magnify luck both ways.<\/p>\n<\/section>\n\n<section class=\"card\" aria-label=\"Scorecard\">\n  <h2>Scorecard<\/h2>\n  <label id=\"barPickWrap\">Bet when the edge is at least<select id=\"barPick\"><\/select><\/label>\n  <p class=\"mute\" id=\"whatIf\" aria-live=\"polite\" hidden><\/p>\n  <div class=\"stats\">\n    <div><span class=\"mute\">Windows logged<\/span><b id=\"sN\">0<\/b><\/div>\n    <div><span class=\"mute\">Paper bets settled<\/span><b id=\"sBets\">0<\/b><\/div>\n    <div><span class=\"mute\">Bets won<\/span><b id=\"sWin\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Paper profit, total<\/span><b id=\"sTotal\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Average per bet<\/span><b id=\"sPnl\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Forecast error, board<\/span><b id=\"sBrier\">\u2013<\/b><\/div>\n    <div><span class=\"mute\">Forecast error, Kalshi<\/span><b id=\"sBrierK\">\u2013<\/b><\/div>\n    <div id=\"sOldBox\" hidden><span class=\"mute\">Forecast error, old math<\/span><b id=\"sBrierOld\">\u2013<\/b><\/div>\n  <\/div>\n  <p class=\"mute\" id=\"verNote\" hidden>These rows used the first version\u2019s math. They are kept for comparison and never counted with the new ones.<\/p>\n  <p class=\"mute\">Each paper bet is one $1 contract at the price shown, with Kalshi\u2019s fee. \u201cNo bet\u201d means neither side was cheap enough. Forecast error is lower when a forecast is better; the board has to beat Kalshi\u2019s number to be worth anything.<\/p>\n  <div class=\"scroll\"><table>\n    <thead><tr><th>Closed<\/th><th>Chance up<\/th><th>Paper bet<\/th><th>Result<\/th><th>Profit<\/th><\/tr><\/thead>\n    <tbody id=\"logRows\"><\/tbody>\n  <\/table><\/div>\n  <p class=\"mute\" id=\"logEmpty\">Nothing logged yet.<\/p>\n  <div class=\"row\"><button id=\"copyCsv\">Copy as CSV<\/button><button id=\"verBtn\" hidden><\/button><button id=\"simOn\">Try simulated data<\/button><button id=\"clearLog\">Clear the scorecard<\/button><\/div>\n  <label id=\"csvWrap\" hidden>Copy this text<textarea id=\"csvOut\" rows=\"6\" readonly><\/textarea><\/label>\n  <p class=\"mute\" id=\"storeNote\">&nbsp;<\/p>\n<\/section>\n\n<style>\n#barRows td{white-space:nowrap}@media(max-width:360px){#barCard :is(td,th):not(:first-child){padding-left:6px}#barCard table{font-size:14px}}#barRows tr.now td{font-weight:600}#barRows small{display:block;font-weight:400;font-size:13px;color:var(--mute)}\n<\/style>\n<section class=\"card\" id=\"barCard\" aria-label=\"Profit at other thresholds\" hidden>\n  <h2>Profit at other thresholds<\/h2>\n  <p class=\"mute\" id=\"barNote\"><\/p>\n  <table>\n    <thead><tr><th>Least edge<\/th><th>Won<\/th><th>Profit<\/th><th>Per bet<\/th><\/tr><\/thead>\n    <tbody id=\"barRows\"><\/tbody>\n  <\/table>\n  <p class=\"mute\">The board only bets by the 3\u00a2 rule. The others show what the same windows would have made with an easier or stricter rule: one $1 contract each, at the price saved when the window was logged, after Kalshi\u2019s fee. The \u00b1 is the range luck alone could explain, shown from 20 bets.<\/p>\n  <p class=\"mute\">The rows share many of the same bets, and one row will always look best, often just by luck. Treat it as an idea to keep testing, not a winner.<\/p>\n<\/section>\n\n<section class=\"card\" id=\"offerCard\" aria-label=\"Lower-offer test\" hidden>\n  <h2>Lower-offer test<\/h2>\n  <p class=\"mute\" id=\"offerNote\"><\/p>\n  <div class=\"scroll\"><table>\n    <thead><tr><th>Paper offer<\/th><th>Filled<\/th><th>Average per window<\/th><\/tr><\/thead>\n    <tbody id=\"offerRows\"><\/tbody>\n  <\/table><\/div>\n  <p class=\"mute\">When the board thinks a side is worth more than it costs, by any amount, it also pretends to offer 1\u00a2 and 2\u00a2 less, and leaves the offer up until a minute before the close. The first number counts only sure fills, where sellers went below the offer. The second also counts times they only reached it, when others may have been ahead of you. An unfilled offer counts as 0\u00a2. Paying the asking price includes Kalshi\u2019s fee; waiting offers are counted without one.<\/p>\n<\/section>\n\n<section class=\"card\" aria-label=\"Data feeds\">\n  <h2>Data feeds<\/h2>\n  <div class=\"scroll\"><table><thead><tr><th>Feed<\/th><th>Status<\/th><\/tr><\/thead><tbody id=\"feedRows\"><\/tbody><\/table><\/div>\n  <div class=\"row\" id=\"awakeRow\" hidden><button id=\"awake\">Keep the screen on<\/button><\/div>\n  <p class=\"mute\" id=\"awakeNote\" hidden>Windows are only logged while this page is open and on screen.<\/p>\n<\/section>\n\n<details class=\"card\">\n  <summary>How it works, and its limits<\/summary>\n  <ul class=\"mute\">\n    <li>A window settles up if Bitcoin\u2019s average price over its last minute is at or above the target.<\/li>\n    <li>The chance of settling up comes from a plain random-walk estimate: how far the price is from the target, how much it usually moves in a minute, and how long is left. It knows nothing the market doesn\u2019t.<\/li>\n    <li>Kalshi settles on the CF Benchmarks index. This board uses the middle of three exchange prices. Each window it compares its own prices with Kalshi\u2019s target over the same minute, and adds the usual difference. What is left can still flip a close call.<\/li>\n    <li>The usual move is measured from Coinbase\u2019s last two hours, with recent minutes counting more.<\/li>\n    <li>The fee is Kalshi\u2019s 7% \u00d7 price \u00d7 (1 \u2212 price), rounded up to a whole cent for a one-contract order.<\/li>\n    <li>Tap a window\u2019s time in the scorecard to see everything that was saved about it.<\/li>\n    <li>Signals and paper results only. Nothing here places orders, and a good paper record is not a promise.<\/li>\n  <\/ul>\n<\/details>\n<\/main>\n\n<script>\n\"use strict\";\nconst $ = (id) => document.getElementById(id);\nconst IN_CLAUDE = typeof window.claude?.use === \"function\";\nconst STALE = 180, KALSHI = \"https://external-api.kalshi.com/trade-api/v2\";\nconst LIVE_STALE = 20, QUIET = 15e3;      // live: seconds a Bitcoin price stays good, and ms Kalshi may go without answering\nconst S = {mode: IN_CLAUDE ? \"paper\" : \"live\", proxy: false, buf: [], spot: null, spotAt: 0, sigma: null, sigmaFrom: \"\", market: null, book: null,\n           feeds: {}, rows: [], ver: 2, basis: {v: 0, n: 0}, basisList: [], cloudBasis: null, manual: {spot: \"\", target: \"\", up: \"\", down: \"\"}, typedAt: 0, typedFor: null, sim: null, db: null};\nconst now = () => Date.now();\nconst usd = (v, d = 2) => v == null || !isFinite(v) ? \"\u2013\" : \"$\" + v.toLocaleString(\"en-US\", {minimumFractionDigits: d, maximumFractionDigits: d});\nconst cents = (v, sign) => v == null || !isFinite(v) ? \"\u2013\" : (sign && v > 0 ? \"+\" : v < 0 ? \"\u2212\" : \"\") + Math.abs(v).toFixed(1) + \"\u00a2\";\nconst tidy = (v, sign) => cents(v, sign).replace(\".0\u00a2\", \"\u00a2\");\nconst hm = (t) => new Date(t).toLocaleTimeString([], {hour: \"numeric\", minute: \"2-digit\"});\nconst when = (t) => new Date(t).toDateString() === new Date().toDateString() ? hm(t) : new Date(t).toLocaleDateString([], {month: \"numeric\", day: \"numeric\"}) + \", \" + hm(t);\nconst num = (s) => { const v = parseFloat(String(s).replace(/[$,\u00a2\\s]/g, \"\")); return isFinite(v) ? v : null; };\n\n// ---------- the model (pure functions). The Cloudflare version's background logger is built from this same block.\n//<model>\nconst WINDOW = 900e3, MIN_EDGE = 3, SNAP_AFTER = 120, SNAP_BEFORE = 120;      // a window is logged once: from 2 minutes in, until 2 minutes are left\nconst VER = 2;                                      // version of the math. Rows from different versions are never counted together.\nconst PRE = 60, BASIS_KEEP = 8, LAMBDA = 0.94;\nconst closeOf = (t) => Math.floor(t / WINDOW) * WINDOW + WINDOW;\nfunction normCdf(x) {\n  const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804014327 * Math.exp(-x * x / 2);\n  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));\n  return x > 0 ? 1 - p : p;\n}\n// sigma: typical move in dollars over one second. avgSoFar: the average price since the last minute began.\nfunction chanceUp({spot, target, secsLeft, sigma, avgSoFar}) {\n  if (![spot, target, secsLeft, sigma].every(isFinite) || sigma <= 0) return null;\n  let mean = spot, sd;\n  if (secsLeft >= 60) sd = sigma * Math.sqrt(secsLeft - 40);          // drift until the last minute, then an average over it\n  else {\n    const seen = 60 - Math.max(secsLeft, 0);\n    mean = (seen * (isFinite(avgSoFar) ? avgSoFar : spot) + Math.max(secsLeft, 0) * spot) / 60;\n    sd = sigma * Math.sqrt(Math.pow(Math.max(secsLeft, 0), 3) / 3) / 60;\n  }\n  if (sd < 1e-9) return mean >= target ? 1 : 0;\n  return 1 - normCdf((target - mean) / sd);\n}\n// Kalshi's fee on one contract, in cents: 7% x price x (1 - price), rounded up to a whole cent per order.\nconst fee = (priceCents) => Math.ceil(7 * (priceCents / 100) * (1 - priceCents / 100) - 1e-9);\nfunction verdict(pUp, upAsk, downAsk) {\n  const side = (fair, ask) => ask > 0 && ask < 100 ? {fair, ask, fee: fee(ask), edge: fair - ask - fee(ask)} : {fair, ask: null, fee: null, edge: null};\n  const up = side(pUp * 100, upAsk), down = side((1 - pUp) * 100, downAsk);\n  let pick = null;\n  if (up.edge != null && up.edge >= MIN_EDGE && (down.edge == null || up.edge >= down.edge)) pick = \"up\";\n  else if (down.edge != null && down.edge >= MIN_EDGE) pick = \"down\";\n  return {up, down, pick};\n}\nfunction sigmaFromSeries(prices, stepSecs) {\n  const d = [];\n  for (let i = 1; i < prices.length; i++) d.push(prices[i] - prices[i - 1]);\n  if (d.length < 8) return null;\n  const m = d.reduce((a, b) => a + b, 0) / d.length;\n  return Math.sqrt(d.reduce((a, b) => a + (b - m) * (b - m), 0) / (d.length - 1)) / Math.sqrt(stepSecs);\n}\n// The same thing with recent minutes counting more: each older minute gets 6% less weight. Needs one price a minute.\n// Checked on 67,000 past windows (2025 to choose it, 2026 to confirm it) against counting the last hour equally.\nfunction sigmaRecent(prices, stepSecs) {\n  let sum = 0, all = 0, w = 1, n = 0;\n  for (let i = prices.length - 1; i > 0 && n < 120; i--, n++) { const d = prices[i] - prices[i - 1]; sum += w * d * d; all += w; w *= LAMBDA; }\n  if (n < 30) return null;\n  return Math.max(Math.sqrt(sum / all), prices[prices.length - 1] * 2 / 60000) / Math.sqrt(stepSecs);     // never call the market dead still\n}\nfunction median(a) { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }\nfunction bestKalshi(m) {\n  const c = (s) => { const v = parseFloat(s); return isFinite(v) && v > 0 ? Math.round(v * 1000) / 10 : null; };\n  return {ticker: m.ticker, target: +m.floor_strike, close: Date.parse(m.close_time), open: Date.parse(m.open_time), upAsk: c(m.yes_ask_dollars), downAsk: c(m.no_ask_dollars), status: m.status};\n}\n// The open contract for right now, from Kalshi's market list. One whose target is not set yet does not count.\nfunction openMarket(j, t) {\n  const m = (j.markets || []).map(bestKalshi).filter((m) => m.close > t && !(m.open > t) && m.target > 0).sort((a, b) => a.close - b.close)[0];\n  if (!m) throw new Error(\"no open 15-minute market\");\n  return m;\n}\n// Kalshi lists only buyers. A seller of Up at 27 is a buyer of Down at 73.\nfunction bookSides(j) {\n  const lv = (a) => (a || []).map(([p, n]) => [Math.round(parseFloat(p) * 1000) / 10, parseFloat(n)]).filter(([p, n]) => p > 0 && n > 0);\n  const yes = lv(j.orderbook_fp?.yes_dollars), no = lv(j.orderbook_fp?.no_dollars);\n  const bids = yes.slice(-5).reverse(), asks = no.slice(-5).reverse().map(([p, n]) => [Math.round((100 - p) * 10) / 10, n]);\n  return {bids, asks, upSize: asks[0] ? asks[0][1] : null, downSize: bids[0] ? bids[0][1] : null, upAsk: asks[0] ? asks[0][0] : null, downAsk: bids[0] ? Math.round((100 - bids[0][0]) * 10) / 10 : null};\n}\nfunction hourOf(j) { return [...j].sort((a, b) => a[0] - b[0]).slice(-61); }\n// Coinbase's finished 1-minute prices, oldest first. The minute still running is left out.\nfunction minutesOf(j, t) { return [...j].filter((r) => r[0] * 1000 + 60e3 <= t).sort((a, b) => a[0] - b[0]).slice(-121); }\n// One exchange's price: halfway between its best buyer and seller, which is what Kalshi's index is built from. \"last\" is its last trade.\nfunction quote(name, j) {\n  const k = name === \"kraken\" ? Object.values(j.result)[0] : null;\n  const [bid, ask, last] = k ? [k.b?.[0], k.a?.[0], k.c?.[0]] : name === \"coinbase\" ? [j.bid, j.ask, j.price] : [j.bid, j.ask, j.last];\n  const b = +bid, a = +ask, l = +last > 0 ? +last : null;\n  return {mid: b > 0 && a >= b && (a - b) / b < 0.005 ? (a + b) / 2 : l, last: l};\n}\n// Kalshi's target is its index's own average over the minute before the window opened. Our prices over that same minute show\n// how far our exchanges sit from the index. samples: [{t, p}]. Returns dollars to add to our price, or null if it can't be measured.\nfunction measureBasis(samples, open, target) {\n  const s = samples.filter((x) => x.t >= open - PRE * 1000 && x.t <= open);\n  if (s.length < 4 || s[s.length - 1].t - s[0].t < PRE * 1000 * 0.6) return null;\n  const b = target - s.reduce((a, x) => a + x.p, 0) / s.length;\n  return Math.abs(b) < target * 0.003 ? +b.toFixed(2) : null;\n}\n// list: [{close, b}]. The middle of the last 8 measurements from the past 3 hours; zero until there is one.\nfunction basisOf(list, t) {\n  const near = (list || []).filter((x) => x.close > t - 3 * 3600e3).slice(-BASIS_KEEP).map((x) => x.b);\n  return near.length ? {v: +median(near).toFixed(2), n: near.length} : {v: 0, n: 0};\n}\nconst rowId = (close, ticker) => (ticker || \"w\") + \"-\" + new Date(close).toISOString().slice(0, 16).replace(/[-:T]/g, \"\");\n// more: whatever else was seen at that moment, saved with the row so a wrong call can be explained later\nfunction makeRow(v, pick, source, more) {\n  const side = pick === \"up\" ? v.v.up : pick === \"down\" ? v.v.down : null;\n  if (pick && (!side || side.ask == null)) return null;\n  return {id: rowId(v.close, v.ticker), ticker: v.ticker, close: v.close, loggedAt: v.t, pUp: +v.pUp.toFixed(4), upAsk: v.upAsk, downAsk: v.downAsk,\n          pick, cost: side ? +(side.ask + side.fee).toFixed(2) : null, edge: side ? +side.edge.toFixed(2) : null, result: null, pnl: null, source, ver: VER, ...more};\n}\nfunction bookResult(r, wentUp) {\n  r.result = wentUp ? \"up\" : \"down\";\n  r.pnl = r.pick ? +((r.pick === r.result ? 100 : 0) - r.cost).toFixed(2) : null;\n  return r;\n}\n//<\/model>\nwindow.fvb = {normCdf, chanceUp, fee, verdict, sigmaFromSeries, sigmaRecent, quote, measureBasis, basisOf, S};\n\n// ---------- what the board believes right now\nconst quiet = () => S.mode === \"live\" && (!S.market || now() - Math.min(S.market.at, S.market.close) > QUIET);      // Kalshi has stopped answering, so its last prices no longer count\nconst sell = (ask) => ask > 0 && ask < 100 ? ask : null;                                  // null when nobody is selling\nconst oldBy = (secs) => secs < 90 ? Math.round(secs) + \" s\" : Math.round(secs / 60) + \" min\";\nfunction view() {\n  const t = now();\n  let spot = S.spot, target = null, upAsk = null, downAsk = null, close = closeOf(t), ticker = null, age = (t - S.spotAt) / 1000;\n  const silent = quiet(); let limit = S.mode === \"live\" ? LIVE_STALE : STALE;\n  if (S.market && (S.mode !== \"live\" || S.market.close > t)) ({target, upAsk, downAsk, close, ticker} = S.market);\n  if (silent) upAsk = downAsk = ticker = null;\n  let basis = S.mode === \"live\" ? (cloudOn() && S.cloudBasis) || basisOf(S.basisList, t) : {v: 0, n: 0};\n  if (S.mode === \"paper\" || silent) {\n    const m = S.manual, typed = num(m.spot);\n    if (typed != null) { spot = typed; basis = {v: 0, n: 0}; age = (t - S.typedAt) / 1000; limit = STALE; }\n    target = num(m.target) ?? target; upAsk = num(m.up) ?? upAsk; downAsk = num(m.down) ?? downAsk;\n  }\n  const secsLeft = (close - t) / 1000;\n  const last = S.buf.filter((b) => b.t >= close - 60e3 && b.t <= t);\n  const avgSoFar = last.length ? last.reduce((a, b) => a + b.p, 0) / last.length : spot;\n  const pUp = spot != null && target != null ? chanceUp({spot: spot + basis.v, target, secsLeft, sigma: S.sigma, avgSoFar: avgSoFar + basis.v}) : null;\n  const fresh = age <= limit;\n  return {t, spot, basis, age, fresh, target, upAsk, downAsk, close, ticker, secsLeft, pUp, v: pUp == null ? null : verdict(pUp, fresh ? upAsk : null, fresh ? downAsk : null)};\n}\n\n// ---------- scorecard\nfunction settle(r, wentUp) { save(bookResult(r, wentUp)); }\nfunction logRow(v, pick, manual) {\n  const more = S.mode === \"live\" && !manual ? {spot: +v.spot.toFixed(2), target: v.target, basis: v.basis.v, basisN: v.basis.n, move: +(S.sigma * Math.sqrt(60)).toFixed(2)} : {};\n  const r = makeRow(v, pick, S.mode === \"demo\" ? \"sim\" : manual ? \"typed\" : \"live\", more);\n  if (r && manual) r.id += \"-\" + v.t;      // several typed entries can share a window\n  if (r) save(r);\n  return r;\n}\nfunction save(r) {\n  const i = S.rows.findIndex((x) => x.id === r.id);\n  if (i >= 0) S.rows[i] = r; else S.rows.push(r);\n  S.rows.sort((a, b) => b.close - a.close);\n  keep();\n  if (S.db && r.source !== \"sim\") S.db.doc(\"bets/\" + r.id).set(r).catch(() => { $(\"storeNote\").textContent = \"That row could not be saved to Claude. It is kept in this browser only.\"; });\n  drawLog();\n}\n// This browser keeps its own rows. Rows logged by Cloudflare live there, and made-up rows are never kept.\nfunction keep() { try { localStorage.setItem(\"fvb.rows.v1\", JSON.stringify(S.rows.filter((r) => r.source !== \"cloud\" && r.source !== \"sim\").slice(0, 2000))); } catch {} }\nconst real = (r) => r.source !== \"sim\";\nconst shown = () => S.mode === \"demo\" ? S.rows.filter((r) => !real(r)) : S.rows.filter((r) => real(r) && (r.ver || 1) === S.ver);      // simulated, old and new rows are never counted together\nfunction stats(rows = shown()) {\n  const done = rows.filter((r) => r.result), bets = done.filter((r) => r.pick);\n  const brier = (f) => done.length ? done.reduce((a, r) => a + Math.pow(f(r) - (r.result === \"up\" ? 1 : 0), 2), 0) / done.length : null;\n  const mk = done.filter((r) => r.upAsk > 0 && r.downAsk > 0);\n  return {n: rows.length, bets: bets.length, won: bets.filter((r) => r.pick === r.result).length, pnl: bets.length ? bets.reduce((a, r) => a + r.pnl, 0) / bets.length : null, total: bets.length ? bets.reduce((a, r) => a + r.pnl, 0) : null,\n          brierOld: done.length && done.every((r) => r.pOld != null) ? brier((r) => r.pOld) : null,\n          brier: brier((r) => r.pUp), brierK: mk.length === done.length && done.length ? brier((r) => (r.upAsk + 100 - r.downAsk) / 200) : null};\n}\nfunction drawLog() {\n  const min = bar(), rows = shown().map((r) => atBar(r, min)), s = stats(rows), body = $(\"logRows\");\n  $(\"barPickWrap\").hidden = S.ver !== VER; $(\"whatIf\").hidden = min === MIN_EDGE;\n  $(\"whatIf\").textContent = \"What if: the board really bets by the \" + MIN_EDGE + \"\u00a2 rule. These are the bets the same windows would have made \" + (min === 0 ? \"with any edge at all\" : \"at \" + min + \"\u00a2\") + \". Forecast error and the CSV stay the same.\";\n  drawOffers(); drawBars(); drawGrow();\n  $(\"sN\").textContent = s.n; $(\"sBets\").textContent = s.bets;\n  $(\"sWin\").textContent = s.bets ? s.won + \" of \" + s.bets : \"\u2013\";\n  $(\"sPnl\").textContent = cents(s.pnl, true); $(\"sPnl\").className = s.pnl > 0 ? \"win\" : s.pnl < 0 ? \"loss\" : \"\";\n  $(\"sTotal\").textContent = cents(s.total, true); $(\"sTotal\").className = s.total > 0 ? \"win\" : s.total < 0 ? \"loss\" : \"\";\n  $(\"sOldBox\").hidden = s.brierOld == null; $(\"sBrierOld\").textContent = s.brierOld == null ? \"\u2013\" : s.brierOld.toFixed(3);\n  const older = S.rows.filter((r) => real(r) && (r.ver || 1) !== VER), b = $(\"verBtn\");\n  b.hidden = !older.length || S.mode === \"demo\"; b.textContent = S.ver === VER ? \"Show the first version\u2019s scorecard (\" + older.length + \")\" : \"Back to the current scorecard\";\n  $(\"verNote\").hidden = S.ver === VER || S.mode === \"demo\";\n  $(\"sBrier\").textContent = s.brier == null ? \"\u2013\" : s.brier.toFixed(3); $(\"sBrierK\").textContent = s.brierK == null ? \"\u2013\" : s.brierK.toFixed(3);\n  $(\"logEmpty\").hidden = rows.length > 0;\n  let day = new Date().toDateString();\n  body.replaceChildren(...rows.slice(0, 60).map((r) => {\n    const heads = [], d = new Date(r.close - 1).toDateString();      // a heading when the rows move to another day\n    if (d !== day) { day = d; const h = document.createElement(\"tr\"), td = document.createElement(\"td\"); td.colSpan = 5; td.className = \"day\"; td.textContent = new Date(r.close - 1).toLocaleDateString([], {weekday: \"short\", month: \"short\", day: \"numeric\"}); h.append(td); heads.push(h); }\n    const tr = document.createElement(\"tr\"), cell = (txt, cls) => { const td = document.createElement(\"td\"); td.textContent = txt; if (cls) td.className = cls; tr.append(td); return td; };\n    if (r.spot != null) {\n      const b = document.createElement(\"button\"), td = cell(\"\"); b.className = \"more\"; b.textContent = hm(r.close);\n      const open = S.openRow === r.id; b.setAttribute(\"aria-expanded\", open); b.addEventListener(\"click\", () => { S.openRow = open ? null : r.id; drawLog(); }); td.append(b);\n    } else cell(hm(r.close) + (r.source === \"sim\" ? \" (simulated)\" : \"\")); cell(Math.round(r.pUp * 100) + \"%\");\n    cell(r.pick ? (r.pick === \"up\" ? \"Up \" : \"Down \") + tidy(r.cost) : \"Pass\");\n    const res = cell(r.result ? (r.result === \"up\" ? \"Up\" : \"Down\") : \"\");\n    if (!r.result && r.source === \"cloud\") res.textContent = r.close < now() ? \"waiting\" : \"open\";\n    else if (!r.result && r.close < now()) for (const [label, up] of [[\"Settled up\", true], [\"Settled down\", false]]) {\n      const b = document.createElement(\"button\"); b.textContent = label; b.addEventListener(\"click\", () => settle(S.rows.find((x) => x.id === r.id), up)); res.append(b, \" \");\n    } else if (!r.result) res.textContent = \"open\";\n    cell(r.pnl != null ? tidy(r.pnl, true) : r.pick ? \"\u2013\" : \"no bet\", r.pnl > 0 ? \"win\" : r.pnl < 0 ? \"loss\" : r.pick ? \"\" : \"none\");\n    if (S.openRow !== r.id || r.spot == null) return [...heads, tr];\n    const extra = document.createElement(\"tr\"), td = document.createElement(\"td\"); td.colSpan = 5; td.className = \"detail\"; td.append(...detail(r)); extra.append(td);\n    return [...heads, tr, extra];\n  }).flat());\n}\n// Everything saved about one window, in words.\nfunction detail(r) {\n  const line = (txt) => { const d = document.createElement(\"div\"); d.textContent = txt; return d; };\n  const out = [line(\"Bitcoin \" + usd(r.spot) + \", target \" + usd(r.target) + \".\")];\n  out.push(line(r.basisN ? \"Matched to Kalshi\u2019s index by adding \" + signed(r.basis) + \" (from \" + r.basisN + (r.basisN === 1 ? \" window).\" : \" windows).\") : \"No match to Kalshi\u2019s index yet, so nothing was added.\"));\n  out.push(line(\"Typical 1-minute move \" + usd(r.move, 0) + \". Up cost \" + cents(r.upAsk) + (r.upSize != null ? \" (\" + Math.round(r.upSize).toLocaleString(\"en-US\") + \" offered)\" : \"\") + \", Down \" + cents(r.downAsk) + (r.downSize != null ? \" (\" + Math.round(r.downSize).toLocaleString(\"en-US\") + \")\" : \"\") + \".\"));\n  if (r.pOld != null) out.push(line(\"The old math would have said \" + Math.round(r.pOld * 100) + \"% up.\"));\n  for (const l of r.looks || []) out.push(line(\"At \" + Math.round(l.s / 60) + \" min: Bitcoin \" + usd(l.spot) + \", chance up \" + Math.round(l.pUp * 100) + \"%, Up cost \" + cents(l.upAsk) + \", Down \" + cents(l.downAsk) + \".\"));\n  if (r.behind >= 2) out.push(line(\"The price history was \" + r.behind + \" minutes behind, so the usual move is out of date.\"));\n  for (const o of r.offers || []) out.push(line(\"Paper offers at \" + o.s / 60 + \" min: \" + (o.side === \"up\" ? \"Up\" : \"Down\") + \" at \" + o.at.map((p, i) => tidy(p) + (o.touched ? o.passed[i] ? \" (filled)\" : o.touched[i] ? \" (may have filled)\" : \" (not filled)\" : \"\")).join(\" and \") + \", asking price \" + tidy(o.ask) + \".\"));\n  if (r.final != null) out.push(line(\"Kalshi\u2019s closing average: \" + usd(r.final) + \".\"));\n  return out;\n}\n// Paper profit if the board had asked for a smaller or bigger edge. Worked out from what each window saved, so no row is changed.\n// The board's own threshold uses the bets it really logged, so that row always matches the scorecard.\nconst BARS = [0, 1, 2, 3, 4, 5, 7, 10], BAR_RANGE = 20;      // edges in cents, and how many bets before a range is shown\nconst barName = (min) => min === 0 ? \"Any edge\" : min + \"\u00a2\" + (min === MIN_EDGE ? \" (now)\" : \"\");\n// A copy of a row with the bet another threshold would have made. The row itself is never changed.\nfunction atBar(r, min) {\n  if (min === MIN_EDGE) return r;\n  const v = verdict(r.pUp, r.upAsk, r.downAsk), side = (v.up.edge ?? -99) >= (v.down.edge ?? -99) ? \"up\" : \"down\", b = v[side];\n  const edge = b.edge == null ? null : Math.round(b.edge * 100) / 100, take = edge != null && edge >= min, cost = take ? +(b.ask + b.fee).toFixed(2) : null;\n  return {...r, pick: take ? side : null, cost, edge: take ? edge : null, pnl: take && r.result ? +((side === r.result ? 100 : 0) - cost).toFixed(2) : null};\n}\nconst bar = () => S.ver === VER ? S.bar ?? MIN_EDGE : MIN_EDGE;      // the threshold picked on the scorecard\nfunction barStats(rows = shown()) {\n  const done = rows.filter((r) => r.result);\n  return {n: done.length, bars: BARS.map((min) => {\n    const bets = done.map((r) => atBar(r, min)).filter((r) => r.pick), n = bets.length, total = bets.reduce((a, r) => a + r.pnl, 0), avg = n ? total / n : null;\n    const range = n >= BAR_RANGE ? 1.96 * Math.sqrt(bets.reduce((a, r) => a + (r.pnl - avg) * (r.pnl - avg), 0) / (n - 1) / n) : null;\n    return {min, n, won: bets.filter((r) => r.pick === r.result).length, total, avg, range};\n  })};\n}\n// What $1,000 would be now under each strategy. Every settled window is replayed in order, one bet at a time.\nconst START = 1000, SIZES = [[\"f10\", \"$10 a bet\"], [\"f20\", \"$20 a bet\"], [\"f50\", \"$50 a bet\"], [\"f100\", \"$100 a bet\"], [\"p1\", \"1% of the balance\"], [\"p2\", \"2% of the balance\"], [\"p5\", \"5% of the balance\"], [\"p10\", \"10% of the balance\"]];\nconst STRATEGIES = [...BARS.map((min) => ({name: min ? \"Edge \" + min + \"\u00a2+\" + (min === MIN_EDGE ? \" (now)\" : \"\") : \"Any edge\", now: min === MIN_EDGE, side: (r) => atBar(r, min).pick})),\n  {name: \"Always the favorite\", side: (r) => r.upAsk > r.downAsk ? \"up\" : r.downAsk > r.upAsk ? \"down\" : null},\n  {name: \"Against 3 in a row\", side: (r, i, all) => { const last = all.slice(Math.max(0, i - 3), i); return last.length === 3 && last.every((x, k) => x.result === last[0].result && x.close === r.close - (3 - k) * WINDOW) ? last[0].result === \"up\" ? \"down\" : \"up\" : null; }}];\n// The most whole contracts a stake can buy, fee included. All in cents.\nfunction buy(stake, ask, offered) {\n  const p = ask / 100, cost = (n) => n * ask + Math.ceil(7 * n * p * (1 - p) - 1e-9);\n  let n = Math.floor(Math.min(offered, stake / (ask + 7 * p * (1 - p))));\n  while (n > 0 && cost(n) > stake + 1e-9) n--;\n  return {n, cost: n > 0 ? cost(n) : 0};\n}\nfunction grow(rows, side, size) {\n  let bal = START * 100, top = bal, drop = 0, n = 0;      // drop: the furthest it fell from its highest point\n  rows.forEach((r, i) => {\n    const s = side(r, i, rows), ask = s && sell(s === \"up\" ? r.upAsk : r.downAsk);\n    if (!ask) return;\n    const v = +size.slice(1), b = buy(size[0] === \"f\" ? Math.min(v * 100, bal) : bal * v / 100, ask, (s === \"up\" ? r.upSize : r.downSize) ?? Infinity);\n    if (!b.n) return;\n    n++; bal += (s === r.result ? 100 * b.n : 0) - b.cost; top = Math.max(top, bal); drop = Math.max(drop, top - bal);\n  });\n  return {now: bal / 100, drop: drop / 100, n};\n}\nfunction drawGrow() {\n  const rows = shown().filter((r) => r.result).sort((a, b) => a.close - b.close), size = S.size || \"f20\";\n  $(\"growCard\").hidden = S.ver !== VER || !rows.length; if (!rows.length) return;\n  $(\"growNote\").textContent = \"Replays the \" + rows.length + \" settled windows since \" + when(rows[0].close - WINDOW) + \". It buys whole contracts at the saved price, never more than were on offer, and pays Kalshi\u2019s fee. Worst drop is the furthest the balance fell from its highest point.\";\n  $(\"growRows\").replaceChildren(...STRATEGIES.map((x) => {\n    const g = grow(rows, x.side, size), tr = document.createElement(\"tr\"), gain = Math.round(g.now) - START;\n    const cell = (txt, sub, cls) => { const td = document.createElement(\"td\"), e = document.createElement(\"small\"); td.textContent = txt; if (cls) td.className = cls; if (sub) { e.textContent = sub; td.append(e); } tr.append(td); };\n    if (x.now) tr.className = \"now\";\n    cell(x.name, g.n + (g.n === 1 ? \" bet\" : \" bets\")); cell(usd(g.now, 0), g.n ? (gain < 0 ? \"\u2212$\" : \"+$\") + Math.abs(gain).toLocaleString(\"en-US\") : \"\", gain > 0 ? \"win\" : gain < 0 ? \"loss\" : \"\"); cell(Math.round(g.drop) ? \"\u2212\" + usd(g.drop, 0) : \"$0\");\n    return tr;\n  }));\n}\nfunction drawBars() {\n  const s = barStats();\n  $(\"barCard\").hidden = S.ver !== VER || !s.n;\n  $(\"barNote\").textContent = \"From \" + s.n + (s.n === 1 ? \" settled window.\" : \" settled windows.\") + \" The edge is how far a side\u2019s worth beats its price plus fee.\";\n  $(\"barRows\").replaceChildren(...s.bars.map((b) => {\n    const tr = document.createElement(\"tr\"), cell = (txt, cls) => { const td = document.createElement(\"td\"); td.textContent = txt; if (cls) td.className = cls; tr.append(td); return td; }, tone = b.total > 0 ? \"win\" : b.total < 0 ? \"loss\" : \"\";\n    if (b.min === MIN_EDGE) tr.className = \"now\";\n    cell(barName(b.min));\n    if (!b.n) { cell(\"no bets\", \"none\"); cell(\"\u2013\", \"none\"); cell(\"\u2013\", \"none\"); return tr; }\n    cell(b.won + \" of \" + b.n); cell(cents(b.total, true), tone);\n    const per = cell(cents(b.avg, true), tone), small = document.createElement(\"small\"); small.textContent = b.range == null ? \"too few\" : \"\u00b1 \" + b.range.toFixed(1) + \"\u00a2\"; per.append(small);\n    return tr;\n  }));\n}\n// The lower-offer test, counted over windows that have settled and been scored.\nfunction offerStats(rows = shown()) {\n  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;\n  return [120, 300].map((s) => {\n    const list = rows.filter((r) => r.result).flatMap((r) => (r.offers || []).filter((o) => o.s === s && o.touched).map((o) => ({o, won: o.side === r.result ? 100 : 0})));\n    if (!list.length) return {s, n: 0};\n    const by = (k, i) => ({share: mean(list.map((x) => x.o[k][i] ? 1 : 0)), avg: mean(list.map((x) => x.o[k][i] ? x.won - x.o.at[i] : 0))});\n    return {s, n: list.length, pay: mean(list.map((x) => x.won - x.o.ask - fee(x.o.ask))), offs: [0, 1].map((i) => ({sure: by(\"passed\", i), may: by(\"touched\", i)}))};\n  });\n}\nfunction drawOffers() {\n  const all = offerStats(), tr = (...cells) => { const e = document.createElement(\"tr\"); e.append(...cells.map((c) => { const td = document.createElement(\"td\"); td.textContent = c; return td; })); return e; };\n  $(\"offerCard\").hidden = S.mode === \"demo\" || !shown().some((r) => r.offers);\n  const n = all.map((g) => g.n);\n  $(\"offerNote\").textContent = n[0] + n[1] ? \"Scored so far: \" + n[0] + \" at 2 minutes and \" + n[1] + \" at 5 minutes. A few hundred of each are needed before the averages mean much.\" : \"Waiting for the first window with offers to close.\";\n  const pct = (v) => Math.round(v * 100) + \"%\", two = (a, b) => a === b ? a : a + \" to \" + b;\n  $(\"offerRows\").replaceChildren(...all.filter((g) => g.n).flatMap((g) => [tr(g.s / 60 + \" min, pay the asking price\", \"100%\", cents(g.pay, true)),\n    ...g.offs.map((x, i) => tr(g.s / 60 + \" min, offer \" + (i + 1) + \"\u00a2 less\", two(pct(x.sure.share), pct(x.may.share)), two(cents(x.sure.avg, true), cents(x.may.avg, true))))]));\n}\nconst signed = (v) => (v < 0 ? \"\u2212\" : \"+\") + \"$\" + Math.abs(v).toFixed(2);\nfunction csv() {\n  const cols = [\"close\", \"pUp\", \"upAsk\", \"downAsk\", \"pick\", \"cost\", \"edge\", \"result\", \"pnl\", \"source\", \"ver\", \"loggedAt\", \"spot\", \"coinbase\", \"kraken\", \"bitstamp\", \"target\", \"basis\", \"basisN\", \"move\", \"upSize\", \"downSize\", \"pOld\", \"final\"];\n  const look = [\"spot\", \"basis\", \"move\", \"pUp\", \"upAsk\", \"downAsk\", \"pOld\"], at = [300, 600];\n  const offer = [\"side\", \"ask\", \"edge\", \"less1\", \"less1_touched\", \"less1_passed\", \"less2\", \"less2_touched\", \"less2_passed\"], when = [120, 300];\n  const offerCells = (r, s) => { const o = (r.offers || []).find((x) => x.s === s); return o ? [o.side, o.ask, o.edge, ...[0, 1].flatMap((i) => [o.at[i], o.touched?.[i] ?? \"\", o.passed?.[i] ?? \"\"])] : offer.map(() => \"\"); };\n  const get = (r, c) => c === \"close\" || c === \"loggedAt\" ? (r[c] ? new Date(r[c]).toISOString() : \"\") : r[c] ?? \"\";\n  return [[...cols, ...at.flatMap((s) => look.map((c) => c + \"_\" + s / 60 + \"min\")), \"behind\", ...when.flatMap((s) => offer.map((c) => \"offer_\" + c + \"_\" + s / 60 + \"min\"))].join(\",\"),\n          ...shown().map((r) => [...cols.map((c) => get(r, c)), ...at.flatMap((s) => { const l = (r.looks || []).find((x) => x.s === s) || {}; return look.map((c) => l[c] ?? \"\"); }), r.behind ?? \"\", ...when.flatMap((s) => offerCells(r, s))].join(\",\"))].join(\"\\n\");\n}\n\n// ---------- drawing\nfunction draw() {\n  const v = view(), set = (id, txt) => { $(id).textContent = txt; };\n  set(\"clock\", new Date(v.t).toLocaleTimeString());\n  set(\"spot\", usd(v.spot)); set(\"target\", usd(v.target));\n  set(\"spotNote\", v.spot == null ? \"no price yet\" : !v.fresh ? \"price is \" + oldBy(v.age) + \" old\" : S.mode === \"demo\" ? \"simulated\" : \"middle of the live feeds\");\n  const gap = v.spot != null && v.target != null ? v.spot + v.basis.v - v.target : null;\n  set(\"gap\", gap == null ? \"\u2013\" : (gap >= 0 ? \"+\" : \"\u2212\") + usd(Math.abs(gap))); set(\"gapNote\", gap == null ? \"\\u00a0\" : (gap >= 0 ? \"above target\" : \"below target\") + (v.basis.n ? \", index match \" + signed(v.basis.v) : \"\"));\n  const s = Math.max(0, Math.floor(v.secsLeft));\n  set(\"left\", Math.floor(s / 60) + \":\" + String(s % 60).padStart(2, \"0\")); $(\"leftBar\").style.width = Math.min(100, 100 - v.secsLeft / 9) + \"%\";\n  set(\"vol\", S.sigma ? \"\u00b1\" + usd(S.sigma * Math.sqrt(60), 0) : \"\u2013\"); set(\"volNote\", S.sigma ? S.sigmaFrom : \"\\u00a0\");\n  set(\"pUp\", v.pUp == null ? \"\u2013\" : (v.pUp * 100).toFixed(1) + \"%\");\n  set(\"pNote\", v.pUp == null ? \"Needs a price, a target and the time left.\" : !v.fresh ? \"The price is \" + oldBy(v.age) + \" old, so this is rough.\" : \"Chance of settling down: \" + ((1 - v.pUp) * 100).toFixed(1) + \"%\");\n  const x = v.v, el = $(\"verdict\");\n  for (const [k, side, ask] of [[\"up\", x?.up, v.upAsk], [\"dn\", x?.down, v.downAsk]]) {\n    set(k + \"Ask\", ask == null ? \"\u2013\" : cents(ask)); if (side && !v.fresh) side.fair = null; set(k + \"Fair\", side?.fair != null ? cents(side.fair) : \"\u2013\"); set(k + \"Fee\", side?.fee == null ? \"\u2013\" : cents(side.fee));\n    set(k + \"Edge\", side?.edge == null ? \"\u2013\" : cents(side.edge, true)); $(k + \"Edge\").className = side?.edge >= MIN_EDGE ? \"win\" : \"\";\n  }\n  el.className = \"verdict\" + (x?.pick ? \" \" + x.pick : \"\");\n  el.textContent = !x ? \"No call yet\" : !v.fresh ? \"Price too old for a call\" : x.up.ask == null && x.down.ask == null ? \"Add Kalshi\u2019s prices for a call\" : x.pick === \"up\" ? \"Up looks cheap by \" + cents(x.up.edge)\n    : x.pick === \"down\" ? \"Down looks cheap by \" + cents(x.down.edge) : \"No edge. Pass.\";\n  drawChart(v);\n  if (S.mode !== \"paper\" && !(S.mode === \"live\" && cloudOn()) && v.fresh && v.pUp != null && v.ticker && v.upAsk != null && v.downAsk != null && v.secsLeft <= WINDOW / 1000 - SNAP_AFTER && v.secsLeft >= SNAP_BEFORE\n      && !S.rows.some((r) => r.id === rowId(v.close, v.ticker))) logRow(v, x.pick, false);\n  if (S.rows.some((r) => !r.result && r.close < v.t && r.close > v.t - 2000)) drawLog();\n}\nfunction drawChart(v) {\n  const svg = $(\"chart\"), W = svg.clientWidth || 320, H = 180, pts = S.buf.filter((b) => b.t >= v.t - WINDOW);\n  $(\"chartCard\").hidden = pts.length < 2 && S.mode === \"paper\";   // the paper tracker has no second-by-second feed to draw\n  if (pts.length < 2) { svg.replaceChildren(); return; }\n  const ys = pts.map((b) => b.p).concat(v.target ?? []), lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo) * 0.1 || 1;\n  const X = (t) => (t - (v.t - WINDOW)) / WINDOW * W, Y = (p) => H - 8 - (p - (lo - pad)) / (hi - lo + 2 * pad) * (H - 16);\n  const step = Math.ceil(pts.length / 240), line = pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map((b) => X(b.t).toFixed(1) + \",\" + Y(b.p).toFixed(1)).join(\" \");\n  const ns = \"http://www.w3.org/2000/svg\", mk = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };\n  const kids = [mk(\"polyline\", {points: line, fill: \"none\", stroke: \"var(--accent)\", \"stroke-width\": 2, \"stroke-linejoin\": \"round\"})];\n  if (v.target != null) kids.unshift(mk(\"line\", {x1: 0, x2: W, y1: Y(v.target), y2: Y(v.target), stroke: \"var(--mute)\", \"stroke-dasharray\": \"5 5\"}));\n  svg.setAttribute(\"viewBox\", \"0 0 \" + W + \" \" + H); svg.replaceChildren(...kids);\n}\nfunction drawFeeds() {\n  $(\"feedRows\").replaceChildren(...Object.entries(S.feeds).map(([name, f]) => {\n    const tr = document.createElement(\"tr\");\n    const ago = f.at ? \", \" + (now() - f.at < 90e3 ? Math.round((now() - f.at) / 1000) + \"s ago\" : Math.round((now() - f.at) / 60e3) + \" min ago\") : \"\";\n    for (const txt of [name, f.idle ? \"nothing to check\" : f.ok ? \"working\" + ago : \"not working: \" + (f.err || \"no answer\")]) { const td = document.createElement(\"td\"); td.textContent = txt; tr.append(td); }\n    return tr;\n  }));\n  const dead = Object.values(S.feeds).some((f) => !f.ok && !f.idle);\n  if (S.mode === \"live\") { const live = S.spot != null && now() - S.spotAt < 20e3; $(\"modeText\").textContent = live ? \"Live feeds\" : \"No live price\"; $(\"modePill\").className = \"pill\" + (live ? \" ok\" : \"\"); }\n  $(\"note\").hidden = !(S.mode === \"live\" && dead && quiet());\n  if (!$(\"note\").hidden) $(\"note\").textContent = \"Kalshi\u2019s feed isn\u2019t answering, so type the contract\u2019s numbers below. The feed table at the bottom shows what failed.\";\n  $(\"manual\").hidden = !(S.mode === \"paper\" || quiet());\n  $(\"book\").hidden = !(S.mode !== \"paper\" && S.book && !quiet());\n}\nfunction mode() {\n  const names = {live: \"Live feeds\", paper: \"Paper tracker\", demo: \"Simulated\"};\n  $(\"modeText\").textContent = names[S.mode]; $(\"modePill\").className = \"pill\" + (S.mode === \"demo\" ? \" sim\" : S.mode === \"live\" ? \" ok\" : \"\");\n  $(\"simBanner\").hidden = S.mode !== \"demo\"; $(\"simOn\").hidden = S.mode === \"demo\";\n}\n\n// ---------- live feeds (self-hosted page)\nconst feed = (name) => S.feeds[name] || (S.feeds[name] = {ok: false, at: 0, err: \"\", p: null});\nasync function getJson(route, direct) {\n  const r = await fetch(S.proxy ? \"/feed/\" + route : direct, {cache: \"no-store\"});\n  if (!r.ok) { let why = \"\"; try { why = (await r.json()).error || \"\"; } catch {} throw new Error(why ? String(why) : \"HTTP \" + r.status); }\n  return r.json();\n}\nasync function poll(d) {\n  const f = feed(d.name);\n  for (;;) {\n    const r = typeof d.route === \"function\" ? d.route() : d.route;      // a feed with nothing to ask for right now just waits\n    f.idle = r == null;\n    if (S.mode === \"live\" && r != null) try { const j = await getJson(r, typeof d.direct === \"function\" ? d.direct(r) : d.direct); if (S.mode === \"live\") d.use(j, f, r); f.ok = true; f.at = now(); f.err = \"\"; }\n      catch (e) { f.ok = false; f.err = String(e.message || e).slice(0, 80); }\n    await new Promise((r) => setTimeout(r, d.every));\n  }\n}\n// A host that can answer every feed in one go (the Cloudflare version) is asked once every 3 seconds.\nasync function pollBundle(defs) {\n  for (let n = 0; ; n++) {\n    if (S.mode === \"live\") {\n      const want = [], q = [];\n      for (const d of defs) {\n        const r = typeof d.route === \"function\" ? d.route() : d.route, f = feed(d.name);\n        f.idle = r == null;\n        if (r == null || (d.key === \"candles\" && n % 20 && S.sigma)) continue;      // price history once a minute\n        want.push([d, r]);\n        if (d.key === \"book\") q.push(\"book=\" + r.slice(5)); else if (d.key === \"market\") q.push(\"settle=\" + r.slice(7)); else if (d.key === \"candles\") q.push(\"candles=1\");\n      }\n      let got = null, fail = \"\";\n      try { const r = await fetch(\"/feed/all?\" + q.join(\"&\"), {cache: \"no-store\"}); if (!r.ok) throw new Error(\"HTTP \" + r.status); got = (await r.json()).feeds; }\n      catch (e) { fail = String(e.message || e).slice(0, 80); }\n      if (S.mode === \"live\") for (const [d, r] of want) {      // the simulation may have started while this was on its way\n        const f = feed(d.name), part = got?.[d.key];\n        try { if (!part?.ok) throw new Error(part?.err || fail || \"no answer\"); d.use(JSON.parse(part.body), f, r); f.ok = true; f.at = now(); f.err = \"\"; }\n        catch (e) { f.ok = false; f.err = String(e.message || e).slice(0, 80); }\n      }\n    }\n    await new Promise((r) => setTimeout(r, 3000));\n  }\n}\nfunction liveSpot() {\n  const fresh = [\"Coinbase price\", \"Kraken price\", \"Bitstamp price\"].map(feed).filter((f) => f.p > 0 && now() - f.at < 15e3);\n  if (fresh.length) { S.spot = median(fresh.map((f) => f.p)); S.spotAt = now(); }\n}\nlet owedTurn = 0;\nfunction owed() {            // unsettled rows take turns, so one stuck window cannot hold up the rest\n  const list = S.rows.filter((r) => r.ticker && !r.result && r.close < now() - 4000 && r.source === \"live\");\n  return list.length ? list[owedTurn++ % list.length].ticker : null;\n}\nfunction feedDefs() {\n  return [\n    {name: \"Coinbase price\", key: \"coinbase\", route: \"coinbase\", direct: \"https://api.exchange.coinbase.com/products/BTC-USD/ticker\", every: 3000, use: (j, f) => { Object.assign(f, {p: quote(\"coinbase\", j).mid}); liveSpot(); }},\n    {name: \"Kraken price\", key: \"kraken\", route: \"kraken\", direct: \"https://api.kraken.com/0/public/Ticker?pair=XBTUSD\", every: 3000, use: (j, f) => { Object.assign(f, {p: quote(\"kraken\", j).mid}); liveSpot(); }},\n    {name: \"Bitstamp price\", key: \"bitstamp\", route: \"bitstamp\", direct: \"https://www.bitstamp.net/api/v2/ticker/btcusd/\", every: 3000, use: (j, f) => { Object.assign(f, {p: quote(\"bitstamp\", j).mid}); liveSpot(); }},\n    {name: \"Coinbase 1-minute history\", key: \"candles\", route: \"candles\", direct: () => {\n      const end = Math.floor(now() / 60e3) * 60e3, iso = (t) => new Date(t).toISOString();      // asked for without times, the answer can be several minutes old\n      return \"https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60&start=\" + iso(end - 130 * 60e3) + \"&end=\" + iso(end);\n    }, every: 60e3, use: (j) => {\n      const rows = minutesOf(j, now()), s = sigmaRecent(rows.map((r) => +r[4]), 60);\n      const behind = rows.length ? Math.floor(now() / 60e3) - 1 - rows[rows.length - 1][0] / 60 : 0;\n      if (s) { S.sigma = s; S.sigmaFrom = behind >= 2 ? \"price history is \" + behind + \" min behind\" : \"recent minutes count more\"; }\n      if (S.buf.length < 30) S.buf = rows.slice(-16).map((r) => ({t: r[0] * 1000 + 60e3, p: +r[4]})).filter((b) => b.t <= now());\n    }},\n    {name: \"Kalshi market\", key: \"markets\", route: \"markets\", direct: KALSHI + \"/markets?series_ticker=KXBTC15M&status=open&limit=20\", every: 3000, use: (j) => {\n      const open = openMarket(j, now());\n      const same = S.market?.ticker === open.ticker;\n      S.market = {...open, at: now(), upAsk: sell(open.upAsk), downAsk: sell(open.downAsk)};\n      if (!same) {\n        S.book = null;\n        const open = S.market.close - WINDOW, b = measureBasis(S.buf, open, S.market.target);\n        if (b != null) S.basisList = [...S.basisList.filter((x) => x.close !== S.market.close), {close: S.market.close, b}].slice(-BASIS_KEEP);\n      }\n    }},\n    {name: \"Kalshi order book\", key: \"book\", route: () => S.market ? \"book/\" + S.market.ticker : null, direct: (r) => KALSHI + \"/markets/\" + r.slice(5) + \"/orderbook\", every: 5000, use: (j, f, r) => {\n      if (!S.market || r !== \"book/\" + S.market.ticker) return;          // an answer for a window that has already rolled over\n      S.book = bookSides(j);\n      if (j.orderbook_fp) Object.assign(S.market, {at: now(), upAsk: sell(S.book.upAsk), downAsk: sell(S.book.downAsk)});      // no sellers left means no price, not the last one\n      const cell = (t) => { const td = document.createElement(\"td\"); td.textContent = t; return td; };\n      $(\"bookRows\").replaceChildren(...[...S.book.asks.slice().reverse().map((l) => [\"Sellers\", l]), ...S.book.bids.map((l) => [\"Buyers\", l])].map(([side, [p, n]]) => {\n        const tr = document.createElement(\"tr\"); tr.append(cell(side), cell(p + \"\u00a2\"), cell(Math.round(n).toLocaleString(\"en-US\"))); return tr;\n      }));\n    }},\n    {name: \"Kalshi results\", key: \"market\", route: () => { const t = owed(); return t ? \"market/\" + t : null; }, direct: (r) => KALSHI + \"/markets/\" + r.slice(7), every: 5000, use: (j) => {\n      const m = j.market, r = m && S.rows.find((x) => x.ticker === m.ticker && !x.result);\n      if (r && (m.result === \"yes\" || m.result === \"no\")) settle(r, m.result === \"yes\");\n    }},\n  ];\n}\nasync function startLive() {\n  let pong = null;\n  for (let i = 0; i < 3 && !pong; i++) try { pong = await (await fetch(\"/feed/ping\", {cache: \"no-store\"})).json(); } catch { await new Promise((r) => setTimeout(r, 300)); }\n  S.proxy = pong?.ok === true;\n  const defs = feedDefs();\n  if (S.proxy && pong.bundle) pollBundle(defs); else defs.forEach(poll);\n  if (\"wakeLock\" in navigator) { $(\"awakeRow\").hidden = false; $(\"awake\").addEventListener(\"click\", () => awake(!wantAwake)); document.addEventListener(\"visibilitychange\", () => { if (wantAwake && !document.hidden) awake(true); }); }\n  $(\"awakeNote\").hidden = false;\n  if (pong?.log === true) {\n    $(\"clearLog\").hidden = true;                    // the shared scorecard can only be reset from the Cloudflare account\n    document.addEventListener(\"visibilitychange\", () => { if (!document.hidden) syncLog(); });\n    for (;;) { if (!document.hidden) await syncLog(); await new Promise((r) => setTimeout(r, 20e3)); }\n  } else if (typeof pong?.log === \"string\") {       // the storage it needs was not set up when this was deployed\n    const f = feed(LOGGER); f.ok = false; f.err = pong.log;\n  }\n}\n// ---------- background logging (Cloudflare version): the host logs and settles every window, and this page only shows it\nconst LOGGER = \"Background logging\";\nconst cloudOn = () => !!S.feeds[LOGGER] && S.feeds[LOGGER].ok && now() - S.feeds[LOGGER].at < 120e3;\nasync function syncLog() {\n  const f = feed(LOGGER);\n  if (S.mode === \"demo\") return;\n  try {\n    const r = await fetch(\"/log?part=1\" + (S.logV ? \"&v=\" + S.logV : \"\"), {cache: \"no-store\"});\n    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || \"HTTP \" + r.status);\n    const j = await r.json();\n    if (S.mode === \"demo\") return;\n    if (j.rows) {\n      const have = new Set(j.rows.map((x) => x.id));\n      S.rows = [...j.rows, ...S.rows.filter((x) => (j.part || x.source !== \"cloud\") && !have.has(x.id))].sort((a, b) => b.close - a.close);\n      S.logV = j.v; keep(); drawLog();\n    }\n    f.ok = true; f.at = now(); f.err = \"\"; S.cloudBasis = j.basis || null;\n    const miss = j.missed ? \" \" + j.missed + (j.missed === 1 ? \" window\" : \" windows\") + \" missed\" + (j.lastMiss ? \", the last because: \" + j.lastMiss : \"\") + \".\" : \" No windows missed.\";\n    $(\"storeNote\").textContent = \"Logged by Cloudflare since \" + when(j.since) + \".\" + miss + (j.next ? \" Next check \" + hm(j.next) + \".\" : \"\");\n    $(\"awakeNote\").textContent = \"Cloudflare logs and settles every window by itself. You can close this page.\";\n  } catch (e) {\n    f.ok = false; f.err = String(e.message || e).slice(0, 80);\n    $(\"awakeNote\").textContent = \"Background logging isn\u2019t answering, so windows are only logged while this page is open and on screen.\";\n  }\n}\nlet lock = null, wantAwake = false;\nasync function awake(on) {\n  wantAwake = on;\n  try { if (on) lock = await navigator.wakeLock.request(\"screen\"); else { await lock?.release(); lock = null; } }\n  catch { wantAwake = false; lock = null; $(\"awakeNote\").textContent = \"This browser would not keep the screen on. Windows are only logged while this page is open and on screen.\"; }\n  $(\"awake\").textContent = wantAwake ? \"Screen stays on. Tap to stop.\" : \"Keep the screen on\";\n}\n\n// ---------- simulated feed (for trying the board; never mixed with real prices)\nfunction startSim() {\n  if (S.mode !== \"demo\") S.before = {mode: S.mode, buf: S.buf, spot: S.spot, spotAt: S.spotAt, sigma: S.sigma, sigmaFrom: S.sigmaFrom, market: S.market, book: S.book};\n  S.mode = \"demo\"; S.market = null; S.book = null; S.buf = [];\n  S.sim = {p: 46800, sig: 9}; S.sigma = 9; S.sigmaFrom = \"simulated\"; mode(); drawLog();\n}\nfunction stopSim() {\n  Object.assign(S, S.before || {mode: IN_CLAUDE ? \"paper\" : \"live\"}); S.sim = null; S.rows = S.rows.filter((r) => r.source !== \"sim\"); mode(); drawLog();\n}\nfunction simTick(t) {\n  const g = () => { let u = 0; for (let i = 0; i < 6; i++) u += Math.random(); return (u - 3) * Math.SQRT2; };\n  S.sim.p += S.sim.sig * g(); S.spot = S.sim.p; S.spotAt = t;\n  const close = closeOf(t);\n  if (!S.market || S.market.close !== close) {\n    const old = S.market, lastMin = S.buf.filter((b) => old && b.t >= old.close - 60e3 && b.t <= old.close);\n    if (old && lastMin.length) for (const r of S.rows.filter((x) => x.ticker === old.ticker && !x.result)) settle(r, lastMin.reduce((a, b) => a + b.p, 0) / lastMin.length >= old.target);\n    S.market = {ticker: \"SIM\", target: Math.round(S.sim.p * 100) / 100, close, upAsk: null, downAsk: null};\n  }\n  const fair = chanceUp({spot: S.sim.p + 25 * g(), target: S.market.target, secsLeft: (close - t) / 1000, sigma: S.sim.sig * 1.15, avgSoFar: S.sim.p}) * 100;\n  const mid = Math.min(98, Math.max(2, Math.round(fair)));\n  S.market.upAsk = Math.min(99, mid + 1); S.market.downAsk = Math.min(99, 100 - mid + 1);\n}\n\n// ---------- the paper tracker inside Claude: price through the CoinGecko connector, Kalshi numbers typed in\nfunction useChart(payload) {\n  const j = typeof payload === \"string\" ? JSON.parse(payload) : payload, pr = (j?.prices || []).map(Number).filter((p) => p > 0);\n  if (pr.length < 10 || S.mode !== \"paper\") return;\n  const step = (j.endTs - j.startTs) / (pr.length - 1);\n  S.sigma = sigmaFromSeries(pr, step / 1000); S.sigmaFrom = \"from the last day\"; S.spot = pr[pr.length - 1]; S.spotAt = +j.endTs || now();\n  S.buf = pr.map((p, i) => ({t: j.startTs + i * step, p})).filter((b) => b.t >= now() - WINDOW);\n  const f = feed(\"CoinGecko price\"); f.ok = true; f.at = now(); f.err = \"\";\n}\nasync function startClaude() {\n  const f = feed(\"CoinGecko price\"); f.err = \"waiting for the connector\";\n  claude.use(\"db\").then(async (db) => {\n    if (!db) { $(\"storeNote\").textContent = \"Saved in this browser only.\"; return; }\n    try {\n      const snap = await db.collection(\"bets\").get(), have = new Set(S.rows.map((r) => r.id));\n      for (const d of snap.docs || []) { const r = d.data(); if (r?.id && !have.has(r.id)) S.rows.push({...r}); }\n      S.rows.sort((a, b) => b.close - a.close); S.db = db; $(\"storeNote\").textContent = \"Saved to this page in Claude.\"; drawLog();\n    } catch { $(\"storeNote\").textContent = \"Saved in this browser only.\"; }\n  });\n  claude.use(\"mcp\").then((mcp) => {\n    if (!mcp) { f.err = \"connector not available here; type the price instead\"; return; }\n    try {\n      mcp.watchTool(\"CoinGecko\", \"get-coin-market-chart\", {id: \"bitcoin\", days: \"1\"}, (ev) => {\n        if (ev?.type === \"data\") { try { useChart(ev.result?.payload); } catch (e) { f.ok = false; f.err = \"unreadable answer\"; } }\n        else if (ev?.type === \"error\") { f.ok = false; f.err = String(ev.error?.code || ev.code || \"connector error\").slice(0, 60); }\n      }, {refetchInterval: 60000});\n    } catch (e) { f.err = String(e.message || e).slice(0, 60); }\n  });\n}\n\n// ---------- wiring\n// A typed target and prices belong to one window, so they are cleared when the next one starts.\nfunction roll() {\n  const close = closeOf(now()), had = S.manual.target || S.manual.up || S.manual.down; if (S.typedFor === close) return;\n  S.typedFor = close; for (const [id, key] of [[\"mTarget\", \"target\"], [\"mUp\", \"up\"], [\"mDown\", \"down\"]]) S.manual[key] = $(id).value = \"\";\n  if (had) $(\"manualNote\").textContent = \"A new window has started. Type its target and prices.\";\n}\nfunction tick() {\n  const t = now(); roll();\n  if (S.mode === \"demo\") simTick(t);\n  if (S.spot != null && (S.mode !== \"paper\") && t - S.spotAt < 20e3) { S.buf.push({t, p: S.spot}); if (S.buf.length > 1300) S.buf.splice(0, S.buf.length - 1200); }\n  if (S.mode === \"live\" && !S.sigma && S.buf.length > 180) { S.sigma = sigmaFromSeries(S.buf.filter((_, i) => i % 10 === 0).map((b) => b.p), 10); S.sigmaFrom = \"from this session\"; }\n  draw(); drawFeeds();\n}\nfunction manualBet(pick) {\n  roll(); const v = view(), note = $(\"manualNote\");\n  if (v.pUp == null) { note.textContent = \"Add a Bitcoin price and a target first.\"; return; }\n  if (!v.fresh) { note.textContent = \"Type the current Bitcoin price first. The one shown is \" + oldBy(v.age) + \" old.\"; return; }\n  if (pick && (pick === \"up\" ? v.upAsk : v.downAsk) == null) { note.textContent = \"Add what that side costs first.\"; return; }\n  if (v.secsLeft < 5) { note.textContent = \"This window is about to close. Wait for the next one.\"; return; }\n  const before = S.rows.filter((r) => r.source === \"typed\" && r.close === v.close), tap = v.close + \"/\" + pick;\n  if (before.length && !(S.again?.tap === tap && v.t - S.again.t < 6000)) {\n    S.again = {tap, t: v.t}; note.textContent = \"You already logged \" + before.map((r) => r.pick ? (r.pick === \"up\" ? \"Up\" : \"Down\") + \" at \" + tidy(r.cost) : \"a pass\").join(\", \") + \" for this window. Tap again to add this one too.\"; return;\n  }\n  S.again = null; const r = logRow({...v, ticker: null}, pick, true);\n  note.textContent = r ? \"Logged for the window closing at \" + hm(r.close) + \". After it closes, mark how it settled in the scorecard.\" : \"That could not be logged.\";\n}\nfunction start(saved) {\n  try { S.rows = JSON.parse(localStorage.getItem(\"fvb.rows.v1\") || \"[]\").filter((r) => r && r.id && r.close && r.source !== \"sim\"); } catch { S.rows = []; }\n  Object.assign(S.manual, saved?.manual || {}); S.typedFor = saved?.typedFor ?? null;\n  for (const [id, key] of [[\"mSpot\", \"spot\"], [\"mTarget\", \"target\"], [\"mUp\", \"up\"], [\"mDown\", \"down\"]]) {\n    $(id).value = S.manual[key] || \"\";\n    $(id).addEventListener(\"input\", () => { S.manual[key] = $(id).value; if (key === \"spot\") S.typedAt = now(); draw(); });\n  }\n  window.claude?.hot?.snapshot?.(() => ({manual: S.manual, typedFor: S.typedFor}));\n  $(\"betUp\").addEventListener(\"click\", () => manualBet(\"up\")); $(\"betDown\").addEventListener(\"click\", () => manualBet(\"down\")); $(\"betPass\").addEventListener(\"click\", () => manualBet(null));\n  $(\"verBtn\").addEventListener(\"click\", () => { S.ver = S.ver === VER ? 1 : VER; S.openRow = null; drawLog(); });\n  $(\"sizePick\").append(...SIZES.map(([k, name]) => new Option(name, k, k === \"f20\", k === \"f20\")));\n  $(\"sizePick\").addEventListener(\"change\", (e) => { S.size = e.target.value; drawGrow(); });\n  $(\"barPick\").append(...BARS.map((min) => new Option(barName(min), min, min === MIN_EDGE, min === MIN_EDGE)));\n  $(\"barPick\").addEventListener(\"change\", (e) => { S.bar = +e.target.value; drawLog(); });\n  $(\"simOn\").addEventListener(\"click\", startSim); $(\"simOff\").addEventListener(\"click\", stopSim);\n  $(\"clearLog\").addEventListener(\"click\", (e) => {\n    const b = e.currentTarget;\n    if (b.dataset.sure !== \"1\") { b.dataset.sure = \"1\"; b.textContent = \"Tap again to clear everything\"; setTimeout(() => { b.dataset.sure = \"\"; b.textContent = \"Clear the scorecard\"; }, 4000); return; }\n    const old = S.rows; S.rows = []; try { localStorage.removeItem(\"fvb.rows.v1\"); } catch {}\n    if (S.db) old.forEach((r) => S.db.doc(\"bets/\" + r.id).delete().catch(() => {}));\n    b.dataset.sure = \"\"; b.textContent = \"Clear the scorecard\"; drawLog();\n  });\n  $(\"copyCsv\").addEventListener(\"click\", async () => {\n    try { await navigator.clipboard.writeText(csv()); $(\"storeNote\").textContent = \"Copied.\"; }\n    catch { $(\"csvWrap\").hidden = false; $(\"csvOut\").value = csv(); $(\"csvOut\").select(); }\n  });\n  mode(); drawLog();\n  if (IN_CLAUDE) startClaude(); else startLive();\n  tick(); setInterval(tick, 1000);\n}\nif (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});\n<\/script>\n<\/body>\n<\/html>\n";
