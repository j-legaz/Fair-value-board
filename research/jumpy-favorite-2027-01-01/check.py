# Second count of the year's key figures from a price table built by other code (Kalshi's raw candles, as in forum/run.py),
# and how often a stretch as long as the live one did as well.
import pickle, math, numpy as np, pandas as pd, warnings; warnings.filterwarnings('ignore')
T0 = 1797989400; fee1 = lambda p: np.ceil(np.round(7 * p * (100 - p) / 10000, 6))
M = pd.read_pickle('/home/claude/kal/M.pkl'); C = pickle.load(open('/home/claude/kal/C.pkl', 'rb')); M = M[M.result.isin(['yes', 'no']) & M.strike.notna() & (M.o < T0)].sort_values('o')
R = []
for tk, o, y in zip(M.tk, M.o, M.result):
    for r in C.get(tk, []):
        if (r[0] - o) // 60 == 2 and r[8] is not None and r[4] is not None: R.append((o, round(100 * r[8], 1), round(100 * (1 - r[4]), 1), y == 'yes')); break
K = pd.DataFrame(R, columns=['o', 'u', 'd', 'up']); K = K[K.u.between(0.01, 99.99) & K.d.between(0.01, 99.99) & (K.u != K.d)]
Y = pickle.load(open('out.pkl', 'rb'))['year'][['o', 'sig']]; K = K.merge(Y, on='o'); K = K[np.isfinite(K.sig)]
K['p'] = np.maximum(K.u, K.d); K['w'] = np.where(K.u > K.d, K.up, ~K.up); K['x'] = np.where(K.w, 100, 0) - K.p - fee1(K.p); j = K.sig >= 0.0006
print(f'second count, {len(K):,} windows: favorite jumpy {j.sum():,} bets {K.x[j].mean():+.2f} | calm {(~j).sum():,} bets {K.x[~j].mean():+.2f} | the bets it adds {(j & (K.p > 55)).sum():,} bets, won {K.w[j & (K.p > 55)].mean()*100:.1f}%, {K.x[j & (K.p > 55)].mean():+.2f}')
# other lines for "jumpy": is the answer the same at 0.05%, 0.08%, 0.10%? (shown, not picked)
for cut in (0.0005, 0.0008, 0.0010): m = (K.sig >= cut) & (K.p > 55); print(f'   favorite above 55c when the move is {cut*100:.2f}% or more: {m.sum():,} bets, {K.x[m].mean():+.2f}')
# stretches of the year as long as the live one: jumpy favorite (438 bets, +2.59) and the added bets (351 bets, +1.16)
for nm, m, n, live in (('jumpy favorite', j, 438, 2.59), ('the added bets', j & (K.p > 55), 351, 1.16)):
    x = K.x[m].values; cs = np.r_[0, np.cumsum(x)]; roll = (cs[n:] - cs[:-n]) / n; print(f'{nm}: {len(roll):,} stretches of {n} bets in the year; share at {live:+.2f} or better: {(roll >= live).mean()*100:.1f}% | best {roll.max():+.1f}, worst {roll.min():+.1f}')
