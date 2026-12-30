# Screens an idea against the demo bot's rule on last summer's prices, before it gets a shadow run. Paper only.
#   python3 -I screen.py /path/to/Kalshi-BTC/data            scores the rules below (README.md says how to get the data)
# Every rule is scored on the same windows in dollars a window at $100 a bet: the asking price it would pay, Kalshi's fee on the whole order, $0 for no bet.
import sys, gzip, json, math
import numpy as np, pandas as pd

STAKE = 100.0
def order_fee(n, p): return math.ceil(7 * n * p / 100 * (1 - p / 100) - 1e-9)          # cents
def many(p):
    n = int(STAKE * 100 // p)
    while n > 0 and n * p + order_fee(n, p) > STAKE * 100: n -= 1
    return n
def take(p, won): n = many(p); return ((100 * n if won else 0) - n * p - order_fee(n, p)) / 100   # pays the asking price
def rest(p, won): n = int(STAKE * 100 // p); return ((100 * n if won else 0) - n * p) / 100        # a waiting offer that was taken: no fee

# One window w: w.up (did Up win), w.mins[1..15] = (ask low, high, last, bid low, high, last) for Up in cents, w.lead(m) = Bitcoin against the target m minutes
# in, in dollars, w.move = the usual 1-minute move in dollars as known at 2 minutes, w.move_at(m) = the same m minutes in, w.high = high volatility.
def ask(w, m, side):                                     # price to buy that side at the end of minute m
    q = w.mins[m]
    return None if q is None else q[2] if side == "up" else round(100 - q[5], 1)
def low(w, m, side):                                     # its lowest price inside minute m
    q = w.mins[m]
    return None if q is None else q[0] if side == "up" else round(100 - q[4], 1)
def bot_side(w):
    u, d = ask(w, 2, "up"), ask(w, 2, "down")
    return None if u is None or u == d or max(u, d) > 55 else "up" if u > d else "down"
def rest_then_pay(w, side, start, end, off=1, past=0):   # offer `off` cents under the price at minute `start`; bought at the price of minute `end` if not taken
    at, won = ask(w, start, side) - off, (side == "up") == w.up
    lows = [low(w, m, side) for m in range(start + 1, end + 1)]
    if any(x is None for x in lows): return None
    if any(0 < x <= at - past for x in lows): return rest(at, won)
    p = ask(w, end, side)
    return take(p, won) if 0 < p <= 99 else 0.0

def champion(w): s = bot_side(w); return take(ask(w, 2, s), (s == "up") == w.up) if s else 0.0
def h1(w): s = bot_side(w); return rest_then_pay(w, s, 2, 5) if s else 0.0
def h1_strict(w): s = bot_side(w); return rest_then_pay(w, s, 2, 5, past=1) if s else 0.0
def early_side(w): z = w.lead(5) / (w.move_at(5) * math.sqrt(5)); return "up" if z >= 1 else "down" if z <= -1 else None
def e1(w):
    s = early_side(w)
    if s is None: return 0.0
    p = ask(w, 5, s)
    return None if p is None else take(p, (s == "up") == w.up) if 0 < p <= 99 else 0.0

# A new idea: write its hypothesis in the ledger first, then add one function here (dollars, 0.0 for no bet, None if it can't be known). One change at a time.
RULES = [("Champion: favorite up to 55c", champion), ("H1 rest first, then pay up", h1), ("   strict fills (its lower bound)", h1_strict), ("E1 big early move, 5 min", e1)]

class Window:
    def __init__(s, o, up, mins, px, base, ew): s.o, s.up, s.mins, s.px, s.base, s.ew = o, up, mins, px, base, ew
    def lead(s, m): return s.px[s.o + 60 * (m - 1)] - s.base
    def move_at(s, m): return s.ew[s.o + 60 * (m - 1)]
    @property
    def move(s): return s.move_at(2)
    @property
    def high(s): return s.move / s.base >= 0.0006        # a usual 1-minute move of 0.06% or more

def load(root):
    sec = lambda x: ((pd.to_datetime(x, utc=True) - pd.Timestamp("1970-01-01", tz="UTC")) // pd.Timedelta("1s")).astype("int64")
    t = pd.read_parquet(root + "/kalshi_btc15_t600_training.parquet", columns=["market_start", "kalshi_outcome_up"]); result = dict(zip(sec(t.market_start), t.kalshi_outcome_up.astype(int)))
    c = pd.read_parquet(root + "/external/btc_usd_1m_coinbase.parquet"); c.index = sec(c.ts); c = c[~c.index.duplicated()].sort_index(); c = c.reindex(pd.RangeIndex(c.index[0], c.index[-1] + 60, 60))
    close = c.close.ffill(limit=3); ew = np.sqrt((close.diff() ** 2).ewm(alpha=0.06, min_periods=60).mean()); avg = c[["open", "high", "low", "close"]].mean(axis=1)
    px, ew, avg = ({k: v for k, v in s.items() if v == v} for s in (close, ew, avg)); out = []
    def num(q, k): v = q.get(k) if q.get(k) is not None else q.get(k + "_dollars"); return None if v is None else round(float(v) * 1000) / 10
    with gzip.open(root + "/raw/kalshi_btc15/candlesticks.jsonl.gz", "rt") as f:
        for line in f:
            d = json.loads(line); o = int(d["params"]["start_ts"]); mins = [None] * 16
            for k in d["response"].get("candlesticks", []):
                m = (int(k["end_period_ts"]) - o) // 60
                if 1 <= m <= 15:
                    v = [num(k[q], x) for q in ("yes_ask", "yes_bid") for x in ("low", "high", "close")]; mins[m] = None if any(x is None for x in v) else v
            if o in result and all(mins[1:8]) and o - 60 in avg and all(o + 60 * i in px and o + 60 * i in ew for i in range(7)): out.append(Window(o, result[o] == 1, mins, px, avg[o - 60], ew))
    return sorted(out, key=lambda w: w.o)

def drop(v): c = np.cumsum(v); return float((np.maximum.accumulate(np.r_[0, c])[1:] - c).max())
def sure(v): return float(v.mean() * math.sqrt(len(v)) / v.std(ddof=1)) if v.std() > 0 else 0.0     # over 2: more than luck usually gives
def report(ws, rules):
    V = [[f(w) for w in ws] for _, f in rules]; ok = [i for i in range(len(ws)) if all(v[i] is not None for v in V)]
    ws = [ws[i] for i in ok]; V = [np.array([v[i] for i in ok], float) for v in V]; b = V[0]
    hi = np.array([w.high for w in ws]); half = np.arange(len(ws)) < len(ws) // 2; day = np.array([(w.o - 14400) // 86400 for w in ws])
    print(len(ws), "windows on", len(set(day)), "days;", int(hi.sum()), "in high volatility")
    for (name, _), v in zip(rules, V):
        n = int((v != 0).sum()); best5 = np.sort(v)[:-5].sum() / len(v)
        print(f"\n{name}\n   {v.mean():+.2f} a window | {n} bets, {int((v > 0).sum())} won, {v[v != 0].mean() if n else 0:+.2f} a bet | without its 5 best windows {best5:+.2f} | low volatility {v[~hi].mean():+.2f}, high {v[hi].mean():+.2f} | worst drop ${drop(v):.0f}")
        if v is b: continue
        d = v - b; g = pd.DataFrame({"d": d, "g": day}).groupby("g").d.agg(["sum", "size"]); k = len(g); give = 1.96 * math.sqrt(((g["sum"] - g["size"] * d.mean()) ** 2).sum() * k / (k - 1)) / len(d)
        share = n / max(int((b != 0).sum()), 1)
        print(f"   lead {d.mean():+.2f} ± {give:.2f} | halves {d[half].mean():+.2f} / {d[~half].mean():+.2f} | without the 5 windows that helped it most {np.sort(d)[:-5].mean():+.2f} | beyond luck (over 2): own profit {sure(v):+.1f}, lead {sure(d):+.1f}")
        if share < 0.98: print(f"   it bets {100 * share:.0f}% as often; betting that much less at random would lead by {b.mean() * (share - 1):+.2f}")
if __name__ == "__main__": report(load(sys.argv[1].rstrip("/")), RULES)
