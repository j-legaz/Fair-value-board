"""Forward record E: near-certain favorites in oil, gas and metals. Paper only, public data, no login, places nothing.
The rule was frozen on Dec 31, 2026, before its first window: bitcoin-board/forward-records.md in the project. Don't change it here.

  python3 -I score.py day 2027-01-01 [2027-01-05]   one line for each New York day, to append to bitcoin-board/forward-e.md
  python3 -I score.py sum FILE                      totals from those lines (any text file that holds them)
  python3 -I score.py all 2027-03-15 [FILE]         the final recount from Kalshi's record, from the first day on; saves the lines to FILE
"""
import sys, os, math, datetime as dt, concurrent.futures as cf
from zoneinfo import ZoneInfo
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kalshi
from kalshi import get

MARKETS = {"WTI": "KXWTI15M", "Brent": "KXBRENT15M", "gas": "KXNATGAS15M", "gold": "KXGOLD15M", "silver": "KXSILVER15M", "copper": "KXCOPPER15M", "platinum": "KXPLATINUM15M", "palladium": "KXPALLADIUM15M"}
START, END, GOAL, LEAST, MINUTE = dt.date(2027, 1, 1), dt.date(2027, 3, 15), 4600, 95, 8
NY = ZoneInfo("America/New_York"); kalshi.GAP[0] = 0.08
ts = lambda s: int(dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp())
edge = lambda d: int(dt.datetime(d.year, d.month, d.day, tzinfo=NY).timestamp())      # midnight in New York
fee = lambda p: 7 * p / 100 * (1 - p / 100)
fee1 = lambda p: math.ceil(fee(p) - 1e-9)
HEAD = "day,windows,bets,lost,cents,luck,cents_whole_fee,bought30,over100,got,got_cents,got_luck," + ",".join(MARKETS)

def need(d):
    if d.get("_error"): sys.exit("Kalshi did not answer: " + str(d)[:200])
    return d

def windows(series, a, b, cut):      # every window that opened from a to b, settled or not
    out = {}
    if b + 900 + 86400 > cut:
        c = None
        while True:
            d = need(get("/markets", series_ticker=series, min_close_ts=a + 1, max_close_ts=b + 901, limit=1000, cursor=c)); m = d.get("markets") or []; c = d.get("cursor")
            for x in m: out[x["ticker"]] = x
            if not c or not m: break
    if a < cut:
        c = None
        while True:
            d = need(get("/historical/markets", series_ticker=series, limit=1000, cursor=c)); m = d.get("markets") or []; c = d.get("cursor")
            for x in m: out.setdefault(x["ticker"], x)
            if not c or not m or max(ts(x["close_time"]) for x in m) < a: break
    r = [(x["ticker"], ts(x["open_time"]), ts(x["close_time"]), x.get("result"), ts(x["settlement_ts"]) if x.get("settlement_ts") else None) for x in out.values()]
    return sorted((x for x in r if a <= x[1] < b and x[2] - x[1] == 900), key=lambda x: x[1])

def price(c):      # the asking price of each side at the end of that minute
    f = lambda d, k: None if (v := (d or {}).get(k + "_dollars", (d or {}).get(k))) is None else float(v)
    ask, bid = f(c.get("yes_ask"), "close"), f(c.get("yes_bid"), "close")
    return None if ask is None or bid is None else (round(100 * ask, 1), round(100 * (1 - bid), 1))

def quotes(w, cut):      # ticker -> (up, down) at the end of minute 8
    old = [x for x in w if x[4] and x[4] < cut]; new = [x for x in w if x not in old]; out = {}; jobs = []; part = []
    for x in new:
        if part and (x[2] - part[0][1] > 18000 or len(part) >= 20): jobs.append(part); part = []
        part.append(x)
    if part: jobs.append(part)
    def many(p): return [(m["market_ticker"], m.get("candlesticks") or []) for m in need(get("/markets/candlesticks", market_tickers=",".join(x[0] for x in p), start_ts=p[0][1], end_ts=p[-1][2], period_interval=1)).get("markets") or []]
    def single(x): return [(x[0], need(get(f"/historical/markets/{x[0]}/candlesticks", start_ts=x[1], end_ts=x[2], period_interval=1)).get("candlesticks") or [])]
    at = {x[0]: x[1] + 60 * MINUTE for x in w}
    with cf.ThreadPoolExecutor(8) as ex:
        for got in ex.map(lambda j: j[0](j[1]), [(many, p) for p in jobs] + [(single, x) for x in old]):
            for t, cs in got:
                q = next((price(c) for c in cs if c["end_period_ts"] == at.get(t)), None)
                if q: out[t] = q
    return out

def bet(q):      # (side is up, asking price) or None
    p = max(q); return (q[0] > q[1], p) if q[0] != q[1] and LEAST <= p < 100 else None

def bought(x, up, p, cut):      # contracts others bought on that side, at that price or lower, in the 30 seconds after the mark
    a = x[1] + 60 * MINUTE; d = get("/historical/trades" if x[4] and x[4] < cut else "/markets/trades", ticker=x[0], limit=1000, min_ts=a, max_ts=a + 31)
    n = 0.
    for t in d.get("trades") or []:
        when = dt.datetime.fromisoformat(t["created_time"].replace("Z", "+00:00")).timestamp(); yes = 100 * float(t["yes_price_dollars"])
        if not t.get("is_block_trade") and a < when <= a + 30 and (t["taker_outcome_side"] == "yes") == up and (yes if up else 100 - yes) <= p + .05: n += float(t["count_fp"])
    return n

def days(first, last):
    cut = ts(need(get("/historical/cutoff"))["market_settled_ts"]); D = [first + dt.timedelta(i) for i in range((last - first).days + 1)]; L = {d: dict(windows=0, bets=0, lost=0, cents=0., luck=0., whole=0., b30=0, o100=0, got=0, gc=0., gl=0., m={}) for d in D}; open_ = []
    for name, series in MARKETS.items():
        w = windows(series, edge(first), edge(last + dt.timedelta(1)), cut); q = quotes(w, cut); B = []
        for x in w:
            d = dt.datetime.fromtimestamp(x[1], NY).date(); L[d]["windows"] += 1
            if x[3] not in ("yes", "no"): open_.append(x[0]); continue
            if x[0] in q and (b := bet(q[x[0]])): B.append((d, x, *b))
        with cf.ThreadPoolExecutor(6) as ex: N = list(ex.map(lambda y: bought(y[1], y[2], y[3], cut), B))
        for (d, x, up, p), n in zip(B, N):
            r, win = L[d], up == (x[3] == "yes"); c = (100 if win else 0) - p - fee(p); r["bets"] += 1; r["lost"] += not win; r["cents"] += c; r["luck"] += p * (100 - p); r["whole"] += (100 if win else 0) - p - fee1(p); r["b30"] += n > 0; r["o100"] += n >= 100; k = min(math.floor(n), math.floor(10000 / (p + fee(p)))); r["got"] += k; r["gc"] += k * c; r["gl"] += k * k * p * (100 - p)      # k: what a $100 order could have had of the contracts others bought
            v = r["m"].setdefault(name, [0, 0, 0.]); v[0] += 1; v[1] += not win; v[2] += c
    if open_: print("NOT SETTLED YET, run these days again later:", len(open_), open_[:4], file=sys.stderr)
    return [",".join(map(str, [d, r["windows"], r["bets"], r["lost"], round(r["cents"], 2), round(r["luck"], 1), r["whole"].__round__(1), r["b30"], r["o100"], r["got"], round(r["gc"], 1), round(r["gl"])] + [":".join(map(str, (v[0], v[1], round(v[2], 2)))) if (v := r["m"].get(n)) else "0:0:0" for n in MARKETS])) for d, r in L.items()]

def total(lines):
    R = {}
    for l in lines:
        f = l.strip().strip("`").split(",")
        if len(f) == 12 + len(MARKETS) and f[0][:2] == "20": R[f[0]] = f      # a day written twice counts once, the later line
    R = [R[d] for d in sorted(R)]; n = sum(int(f[2]) for f in R)
    if not n: return print("No bets yet.", len(R), "days scored.")
    lost, cents, luck, whole = sum(int(f[3]) for f in R), *(sum(float(f[i]) for f in R) for i in (4, 5, 6)); mean = cents / n
    byday = math.sqrt(sum((float(f[4]) - mean * int(f[2])) ** 2 for f in R) * (len(R) / (len(R) - 1) if len(R) > 1 else 1)) / n; implied = math.sqrt(luck) / n; give = 1.96 * max(byday, implied)
    print(f"{R[0][0]} to {R[-1][0]}: {len(R)} days, {n} of {GOAL} bets, {n - lost} won, {lost} lost")
    print(f"average {mean:+.2f} cents a contract, range +/- {give:.2f}; whole-cent fee {whole / n:+.2f}; half a cent dearer {mean - .5:+.2f}; $100 a bet about ${mean:+.2f} each")
    print(f"others bought at that price or lower within 30 seconds after {100 * sum(int(f[7]) for f in R) / n:.0f}% of bets, 100 contracts or more after {100 * sum(int(f[8]) for f in R) / n:.0f}%")
    got, gc, gl = (sum(float(f[i]) for f in R) for i in (9, 10, 11))
    if got: m30 = gc / got; day30 = math.sqrt(sum((float(f[10]) - m30 * float(f[9])) ** 2 for f in R) * (len(R) / (len(R) - 1) if len(R) > 1 else 1)) / got; print(f"counting only contracts that really changed hands in those 30 seconds, up to $100 a bet: {got:.0f} contracts, {m30:+.2f} cents each, range +/- {1.96 * max(day30, math.sqrt(gl) / got):.2f}, ${gc / 100:+.0f} in all")
    for i, m in enumerate(MARKETS):
        v = [list(map(float, f[12 + i].split(":"))) for f in R]; k = sum(x[0] for x in v); print(f"  {m:10s} {k:5.0f} bets, {sum(x[1] for x in v):3.0f} lost, {sum(x[2] for x in v) / k if k else 0:+.2f}")
    done = n >= GOAL or R[-1][0] >= str(END)
    print("VERDICT DUE on this half of the rule: " + ("not proven, fewer than " + str(GOAL) + " bets" if n < GOAL else "passes" if mean > give else "does not pass") + " (recount with 'all' first). A pass also needs the order-book half: /metals on the board, and the pass mark in forward-records.md" if done else "No verdict before " + str(GOAL) + " bets or " + str(END) + ". This is a progress report.")

if __name__ == "__main__":
    a = sys.argv[1:]; day = dt.date.fromisoformat
    if a[:1] == ["day"] and len(a) > 1: print(HEAD); print("\n".join(days(day(a[1]), day(a[-1]))))
    elif a[:1] == ["sum"] and len(a) == 2: total(open(a[1], encoding="utf-8"))
    elif a[:1] == ["all"] and len(a) > 1:
        L = days(START, day(a[1])); open(a[2], "w").write(HEAD + "\n" + "\n".join(L) + "\n") if len(a) > 2 else None; total(L)
    else: print(__doc__)
