// Kalshi's order book, 5 prices deep at each look, saved beside the windows. It must never change what the logger already saves.
import { load, ok, finish, storage } from "./lib.mjs";
const M = 6e4, W9 = 9e5, RD = Date, START = RD.parse("2027-07-10T15:58:30Z"), J = JSON.stringify; let T = START, log = [];
globalThis.Date = class extends RD { constructor(...a) { a.length ? super(...a) : super(T); } static now() { return T; } };
const iso = (t) => new RD(t).toISOString(), priceAt = (t) => 90000 + ((Math.floor(t / M) * 7919) % 101) - 50 + 0.5;
// The book changes every minute, and every fourth window it is thin: two buyers of Up, one seller.
const thin = (close) => (close / W9) % 4 === 0, bump = (t) => Math.floor(t / M) % 3;
const bookAt = (t, close) => thin(close) ? { yes_dollars: [["0.50", "20"], ["0.53", "50.5"]], no_dollars: [["0.45", "5"]] }
  : { yes_dollars: [["0.40", "7"], ["0.47", "60"], ["0.49", "10"], ["0.50", "20"], ["0.51", "30"], ["0.52", "40"], ["0.53", String(50 + bump(t))]], no_dollars: [["0.30", "9"], ["0.41", "15"], ["0.42", "25"], ["0.43", "35"], ["0.44", "45"], ["0.45", String(5.25 + bump(t))]] };
const want = (t, close) => thin(close) ? { up: [[55, 5]], down: [[47, 50.5], [50, 20]] } : { up: [[55, 5.25 + bump(t)], [56, 45], [57, 35], [58, 25], [59, 15]], down: [[47, 50 + bump(t)], [48, 40], [49, 30], [50, 20], [51, 10]] };
globalThis.fetch = async (u) => {
  u = new URL(u); const R = (o) => new Response(J(o)), close = Math.floor(T / W9) * W9 + W9, p = u.pathname, x = priceAt(T); log.push(p);
  if (p.endsWith("/candles")) return R([...Array(125)].map((_, i) => { const s = Math.floor(T / M) * 60 - 60 * (i + 1); return [s, 0, 0, 0, 90000 + ((s / 60) % 9) * 5, 1]; }));
  if (p.endsWith("/ticker")) return R({ bid: x - 1, ask: x + 1, price: x }); if (p.endsWith("/Ticker")) return R({ result: { X: { b: [x - 1], a: [x + 1], c: [x] } } }); if (p.includes("/ticker/btcusd")) return R({ bid: x - 1, ask: x + 1, last: x });
  if (p.endsWith("/markets")) return R({ markets: [{ ticker: "KXBTC15M-" + close, floor_strike: 90000, close_time: iso(close), open_time: iso(close - W9), yes_ask_dollars: "0.55", no_ask_dollars: "0.47", status: "active" }] });
  if (p.endsWith("/orderbook")) return R({ orderbook_fp: bookAt(T, close) });
  if (p.endsWith("/candlesticks")) return R({ candlesticks: [] });
  return R({ market: { ticker: "x", result: "yes", expiration_value: "90020" } });
};
async function run(W, hours) {
  T = START; log = []; const s = storage(), L = new W.BoardLog(s.ctx, {}); await L.wake(); const end = START + hours * 36e5;
  for (let i = 0; i < 20000 && s.clock.alarm <= end; i++) { T = Math.max(T, s.clock.alarm); const before = T; await L.alarm(); if (s.clock.alarm <= before) throw new Error("the alarm did not move on"); }
  const all = (q) => { try { return s.db.prepare(q).all(); } catch { return null; } };
  return { L, db: s.db, rows: J(all("SELECT id, close, data FROM rows ORDER BY close")), picks: J(all("SELECT close, data FROM picks ORDER BY close")), books: all("SELECT close, s, data FROM books ORDER BY close, s"), calls: log.length, list: (await L.read(-1)).rows.sort((a, b) => a.close - b.close) };
}
const off = (s) => { const n = s.split("this.saveBook(").length - 1; if (n !== 2) throw new Error("saveBook is called " + n + " times"); return s.replaceAll("this.saveBook(", "(() => {})("); };
const W = await load(), a = await run(W, 3), b = await run(await load("", off), 3);
ok("the saved windows are exactly the same with and without it", a.list.length === 12 && a.rows === b.rows, a.list.length + " rows");
ok("so are the tournament's picks, and it asks the feeds for nothing more", a.picks === b.picks && a.calls === b.calls, a.calls + " against " + b.calls);
ok("without it nothing is saved", b.books === null || b.books.length === 0);
const full = a.list.filter((r) => (r.looks || []).length === 3), key = (r) => r.close + "/" + r.s, by = new Map(a.books.map((r) => [key(r), JSON.parse(r.data)]));
ok("a book at 2, 5, 7 and 10 minutes for every window", full.length >= 10 && full.every((r) => [120, 300, 420, 600].every((s) => by.has(r.close + "/" + s))) && a.books.length === a.list.reduce((n, r) => n + 1 + (r.looks || []).length, 0), a.books.length + " books");
ok("each one is the book as it stood at that look, worked out by hand", a.books.every((r) => { const d = JSON.parse(r.data), w = want(d.t, r.close); return J([d.up, d.down]) === J([w.up, w.down]) && d.t > r.close - W9 + r.s * 1000 - 1 && d.t < r.close - W9 + r.s * 1000 + 40e3; }), J(a.books[4]));
ok("five prices a side, cheapest first, or fewer when the book is thin", a.books.some((r) => !thin(r.close) && JSON.parse(r.data).up.length === 5 && JSON.parse(r.data).down.length === 5) && a.books.some((r) => thin(r.close) && JSON.parse(r.data).up.length === 1 && JSON.parse(r.data).down.length === 2) && a.books.every((r) => ["up", "down"].every((k) => JSON.parse(r.data)[k].every((x, i, l) => !i || x[0] > l[i - 1][0]))));
ok("its first price and size are the ones saved with the window", a.list.every((r) => { const d = by.get(r.close + "/120"); return d.up[0][0] === r.upAsk && d.down[0][0] === r.downAsk && d.up[0][1] === r.upSize && d.down[0][1] === r.downSize && (r.looks || []).every((l) => { const x = by.get(r.close + "/" + l.s); return x.up[0][0] === l.upAsk && x.down[0][0] === l.downAsk && x.t === l.t; }); }));
// the short export
const csv = (await a.L.bookCsv(0)).split("\n"), head = "close,s,t,up1,upSize1,up2,upSize2,up3,upSize3,up4,upSize4,up5,upSize5,down1,downSize1,down2,downSize2,down3,downSize3,down4,downSize4,down5,downSize5";
const one = a.books.find((r) => !thin(r.close) && r.s === 300), d1 = JSON.parse(one.data), line = [one.close, 300, d1.t, ...d1.up.flat(), ...d1.down.flat()].join(","), t1 = a.books.find((r) => thin(r.close)), dt = JSON.parse(t1.data);
ok("the export has one line a look", csv[0] === head && csv.length === a.books.length + 2 && csv[csv.length - 1] === "" && csv.includes(line) && csv.slice(1, -1).every((l) => l.split(",").length === 23), csv[1]);
ok("a thin book leaves blanks", csv.includes([t1.close, t1.s, dt.t, 55, 5, "", "", "", "", "", "", "", "", 47, 50.5, 50, 20, "", "", "", "", "", ""].join(",")), csv.find((l) => l.startsWith(t1.close + "," + t1.s)));
const mid = a.list[5].close; ok("since leaves out the earlier windows", (await a.L.bookCsv(mid)).split("\n").length - 2 === a.books.filter((r) => r.close > mid).length && (await a.L.bookCsv(9e15)) === head + "\n");
// nothing saved is ever changed
a.L.saveBook(one.close, 300, { close: one.close, t: 1, book: { up: [[1, 1]], down: [] } }); ok("a saved book is never overwritten", a.db.prepare("SELECT data FROM books WHERE close = ? AND s = 300").get(one.close).data === one.data);
a.L.saveBook(one.close + W9 * 99, 120, { close: one.close, t: 1, book: { up: [], down: [] } }); a.L.saveBook(5, 120, null); ok("a look at another window is not saved", a.db.prepare("SELECT COUNT(*) AS n FROM books").get().n === a.books.length);
// if its table can't be written, the logger carries on as before
const c = await run(await load("", (s) => { const x = s.replace("INSERT OR IGNORE INTO books (close, s, data)", "INSERT OR IGNORE INTO nowhere (close, s, data)"); if (x === s) throw new Error("the insert moved"); return x; }), 3);
ok("if saving it fails, the windows are still saved the same", c.rows === a.rows && c.picks === a.picks && c.books.length === 0 && (await c.L.bookCsv(0)) === head + "\n");
const e = await run(await load("", (s) => s.replace("CREATE TABLE IF NOT EXISTS books (", "CREATE TABLE IF NOT EXISTS books ((")), 1); ok("or if its table can't be made", e.books === null && e.list.length === 4 && e.rows === J(JSON.parse(a.rows).slice(0, 4).map((r, i) => ({ ...r, data: JSON.parse(e.rows)[i].data }))) && (await e.L.bookCsv(0)) === head + "\n", e.list.length + "");
// through the front door
const env = { BOARD_LOG: { idFromName: () => 1, get: () => a.L } }, res = await W.default.fetch(new Request("https://b.test/book.csv?since=" + mid), env), txt = await res.text();
ok("the page's address serves it as text", res.status === 200 && /text\/plain/.test(res.headers.get("content-type")) && txt === (await a.L.bookCsv(mid)) && (await W.default.fetch(new Request("https://b.test/book.csv"), {})).status === 503, res.status + " " + txt.slice(0, 60));
finish();
