# 2026-12-30: what one "per window" dollar is, what run A can detect, and how often a rolling 100-bet total crosses zero. Paper only.
import sys, math, json
sys.path.insert(0, "/home/claude/cycle2")
import numpy as np, screen as S
ws = S.load("/home/claude/cycle2/kbtc/a/data")
R = {"champ": S.champion, "h1": S.h1, "e1": S.e1}
V = {k: [f(w) for w in ws] for k, f in R.items()}
ok = [i for i in range(len(ws)) if all(V[k][i] is not None for k in V)]; ws = [ws[i] for i in ok]; V = {k: np.array([v[i] for i in ok]) for k, v in V.items()}
n = len(ws); day = np.array([(w.o - 14400) // 86400 for w in ws]); days = sorted(set(day))
def sdd(v):  # spread of one window, letting a day's windows move together
    k = len(days); s = np.array([v[day == g].sum() for g in days]); c = np.array([(day == g).sum() for g in days])
    return math.sqrt(((s - c * v.mean()) ** 2).sum() * k / (k - 1)) / math.sqrt(len(v))
print("== 1. units, last summer,", n, "windows")
def price(w, k):
    if k == "e1": s = S.early_side(w); return S.ask(w, 5, s)
    return S.ask(w, 2, S.bot_side(w))
for k in ("champ", "e1"):
    v = V[k]; b = v != 0; P = [price(ws[i], k) for i in np.where(b)[0]]; N = np.array([S.many(p) for p in P]); won = v[b] > 0
    one = np.array([(100 if w else 0) - p - math.ceil(7 * p / 100 * (1 - p / 100) - 1e-9) for p, w in zip(P, won)]); cc = np.array([(100 if w else 0) - p - math.ceil(700 * p / 100 * (1 - p / 100) - 1e-9) / 100 for p, w in zip(P, won)])
    cost = np.array([(m * p + S.order_fee(m, p)) / 100 for m, p in zip(N, P)])
    print(f"{k}: total ${v.sum():,.0f} | per window {v.mean():+.3f} = {v.sum():,.0f}/{n} | bets {b.sum()} ({100*b.mean():.1f}% of windows) | per $100 bet {v[b].mean():+.2f} | contracts a bet {N.mean():.1f} | cents a contract at $100 {100*v[b].sum()/N.sum():+.2f} | return on money staked {100*v[b].sum()/cost.sum():+.2f}% | ONE contract, whole-cent fee {one.mean():+.2f}c a bet, {one.sum()/n:+.3f}c a window | one contract, fee to a hundredth of a cent {cc.mean():+.2f}c")
print("\n== 2. smallest effect at 3,000 windows")
T = 3000
for name, v in [("H1 lead over the bot's rule", V["h1"] - V["champ"]), ("H1 own profit", V["h1"]), ("bot's rule own profit", V["champ"]), ("E1 own profit (merged, for reference)", V["e1"]), ("E1 lead (merged, for reference)", V["e1"] - V["champ"])]:
    a, b = v.std(ddof=1), sdd(v); s = max(a, b); f = (V["champ"] != 0).mean() if "E1" not in name else (V["e1"] != 0).mean()
    print(f"{name}: spread ${a:.2f} (by days ${b:.2f}) | passes at {2*s/math.sqrt(T):.2f} a window | caught 4 in 5 at {2.8*s/math.sqrt(T):.2f} = {2.8*s/math.sqrt(T)/f:.2f} per $100 bet")
print("\n== 3. how often a rolling 100-bet total crosses zero (last summer's bets, in order)")
def roll(v, need=100):
    b = v[v != 0]; idx = np.where(v != 0)[0]
    if len(b) < need + 1: return None
    c = np.r_[0, np.cumsum(b)]; s = c[need:] - c[:-need]; return s, idx[need - 1:]
def crossings(s, band=0.0):
    st = 0; out = []
    for i, x in enumerate(s):
        new = 1 if x > band else -1 if x < -band else st
        if st and new != st: out.append(i)
        st = new or st
    return out
fav = np.array([S.take(max(S.ask(w, 2, "up"), S.ask(w, 2, "down")), (S.ask(w, 2, "up") > S.ask(w, 2, "down")) == w.up) if S.ask(w, 2, "up") != S.ask(w, 2, "down") and max(S.ask(w,2,"up"),S.ask(w,2,"down")) < 99 else 0.0 for w in ws])
fair = lambda v: np.where(v != 0, v - v[v != 0].mean(), 0.0)
span = n / 96
for name, v in [("bot's rule", V["champ"]), ("the same, no edge", fair(V["champ"])), ("big early move", V["e1"]), ("the same, no edge", fair(V["e1"])), ("every favorite", fav)]:
    s, at = roll(v); sd = v[v != 0].std() * 10
    res = []
    for band in (0, 0.25, 0.5, 1.0):
        x = crossings(s, band * sd); blocks = len({at[i] // 24 for i in x}); res.append(f"{band}: {len(x)/span:.2f} a day, in {100*blocks/(n/24):.0f}% of 6-hour checks")
    print(f"{name} ({(v!=0).sum()/span:.0f} bets a day, luck's usual size of 100 bets ${sd:.0f}) | " + " | ".join(res))
