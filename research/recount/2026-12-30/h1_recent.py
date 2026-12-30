# The bot's rule and H1 on Kalshi's own minute records, Nov 26 to Dec 30, 2026. Written separately from the board's code. Paper only.
import json, math, numpy as np, datetime
W = sorted(json.load(open("kalshi.json")).values(), key=lambda x: x["close"]); fee = lambda n, p: math.ceil(7 * n * p / 100 * (1 - p / 100) - 1e-9)
def many(p):
    n = int(10000 // p)
    while n * p + fee(n, p) > 10000: n -= 1
    return n
def pay(p, won): n = many(p); return ((100 * n if won else 0) - n * p - fee(n, p)) / 100
def wait(p, won, share=0): n = int(10000 // p); f = share * 7 * n * p / 100 * (1 - p / 100); return ((100 * n if won else 0) - n * p - f) / 100
def one(w, past=0, share=0):
    m = w["mins"]; u, d = m[1][2], round(100 - m[1][5], 1)
    if u == d or max(u, d) > 55 or min(u, d) <= 0: return 0.0, 0.0, None
    up = u > d; p = max(u, d); won = (w["result"] == "yes") == up; b = pay(p, won); q = m[2:5]
    if any(x is None for x in q): return b, None, None
    low = min(v for v in ((x[0] if up else round(100 - x[4], 1)) for x in q) if v > 0)
    if low <= p - 1 - past: return b, wait(p - 1, won, share), True
    a = q[2][2] if up else round(100 - q[2][5], 1); return b, (pay(a, won) if 0 < a <= 99 else 0.0), False
W = [w for w in W if w["result"] in ("yes", "no") and w["mins"][1]]
day = np.array([datetime.datetime.fromtimestamp(w["close"] - 900 - 18000, datetime.timezone.utc).strftime("%m-%d") for w in W])
def stat(v, days):
    g = sorted(set(days)); k = len(g); s = np.array([v[days == x].sum() for x in g]); c = np.array([(days == x).sum() for x in g]); return 1.96 * math.sqrt(((s - c * v.mean()) ** 2).sum() * k / (k - 1)) / len(v)
def show(name, keep, **k):
    r = [one(w, **k) for w, z in zip(W, keep) if z]; ok = [i for i, x in enumerate(r) if x[1] is not None]; b = np.array([r[i][0] for i in ok]); h = np.array([r[i][1] for i in ok]); dd = day[keep][ok]; l = h - b; t = [r[i][2] for i in ok if r[i][2] is not None]
    sd = max(l.std(ddof=1), stat(l, dd) * math.sqrt(len(l)) / 1.96); so = max(h.std(ddof=1), stat(h, dd) * math.sqrt(len(l)) / 1.96)
    print(f"{name}: {len(l)} windows, {(b != 0).sum()} bets, taken {sum(t)} | bot {b.mean():+.2f} a window | H1 {h.mean():+.2f} | lead {l.mean():+.2f} +/- {stat(l, dd):.2f} | spread lead ${sd:.2f}, own ${so:.2f} | at 3,000 windows: lead passes {2*sd/3000**.5:.2f}, caught 4 in 5 {2.8*sd/3000**.5:.2f}; own passes {2*so/3000**.5:.2f}, caught {2.8*so/3000**.5:.2f} = {2.8*so/3000**.5/(b!=0).mean():.2f} a bet")
c = np.array([w["close"] for w in W]); allw = np.ones(len(W), bool); L = 1797985800 + 0  # board's first window closed Dec 22, 8:45 PM ET
print(datetime.datetime.fromtimestamp(c[0], datetime.timezone.utc), datetime.datetime.fromtimestamp(c[-1], datetime.timezone.utc))
show("all", allw); show("before the board", c < L); show("board's days", c >= L); show("strict fills, all", allw, past=1); show("quarter fee, all", allw, share=0.25); show("full fee, all", allw, share=1.0)
