# Second count of four cells from a table built by other code (fade/D.pkl, from audit/F.pkl). Whole period it covers.
import pickle, numpy as np, pandas as pd
b = pickle.load(open('/home/claude/fade/D.pkl', 'rb'))['BTC']; b = b[(b.o >= 1765829700) & (b.o <= 1798657200)].reset_index(drop=True)
fee = lambda p: 7 * p * (100 - p) / 10000
def cell(name, mu, md, k):
    u, d = b[f'u{k}'], b[f'd{k}']; mu = mu & u.between(0.01, 99.99); md = md & d.between(0.01, 99.99)
    p = np.r_[u[mu].values, d[md].values]; w = np.r_[b.up[mu].values, ~b.up[md].values]; x = np.where(w, 100, 0) - p - fee(p); print(f'{name}: {len(p):,} bets, won {w.mean()*100:.1f}% at {p.mean():.1f}c, {x.mean():+.2f}')
cell('N1 95-99c with 2 min left', b.u13.between(95, 99), b.d13.between(95, 99), 13)
cell('N11 5c or less with 1 min left', b.u14 <= 5, b.d14 <= 5, 14)
prev = b.up.shift(1); chain = b.o.diff() == 900
cell('N8 last window side, minute 1', chain & (prev == True), chain & (prev == False), 1)
s = b.s; below = (np.ceil(s / 1000) * 1000 - s <= 100) & (s % 1000 != 0); above = (s - np.floor(s / 1000) * 1000 <= 100)
cell('N6 both together', above & ~below, below & ~above, 1)
