# Second round, rules R1-R5 in plan.md. Read only.
import pickle, numpy as np, pandas as pd
exec(open('/home/claude/forum/run.py').read().split("print('windows', N")[0])
R = np.arange(N)
def both(mask_u, mask_d, k):
    iu = R[mask_u & ok(UA[:, k])]; idn = R[mask_d & ok(DA[:, k])]
    return np.concatenate([iu, idn]), np.concatenate([UA[iu, k], DA[idn, k]]), np.concatenate([up[iu], ~up[idn]])
B = pd.read_csv('/home/claude/btc1m/latest2.csv').drop_duplicates('timestamp').set_index('timestamp').sort_index()
g = np.arange(B.index.min(), B.index.max() + 60, 60); c = B.close.reindex(g).ffill(); v = B.volume.reindex(g).fillna(0); real = B.close.reindex(g).notna()
# value known at time t = from the bar stamped t-60 (the minute that ends at t)
at = lambda s, t: s.reindex(t - 60).values
prev = np.r_[False, up[:-1]]; chain = np.r_[False, o[1:] - o[:-1] == 900]
m60 = at(c, o) - at(c, o - 60); have = np.isfinite(m60) & at(real, o).astype(bool)
print('== R1 60-second momentum at the open'); i, p, w = both(have & (m60 > 0), have & ~(m60 > 0), 1); show('R1 momentum side, minute 1', i, p, w)
print('== R2 consensus'); agree_u = have & chain & (m60 > 0) & prev; agree_d = have & chain & ~(m60 > 0) & ~prev; i, p, w = both(agree_u, agree_d, 1); show('R2 last winner and momentum agree, minute 1', i, p, w)
print('== R3 wait for 45c')
def bargain(mu, md):
    ii, pp, ww = [], [], []
    for i in R[mu | md]:
        A = UA if mu[i] else DA
        for k in range(1, 13):
            if ok(A[i, k]) and A[i, k] <= 45: ii.append(i); pp.append(A[i, k]); ww.append(up[i] if mu[i] else not up[i]); break
    return ii, pp, ww
i, p, w = bargain(chain & prev, chain & ~prev); show('R3 last winner, first time at 45c or less (minutes 1-12)', i, p, w, extra=f'| of {int(chain.sum())} windows')
i, p, w = bargain(agree_u, agree_d); show('R3 consensus side, first time at 45c or less', i, p, w, extra=f'| of {int((agree_u|agree_d).sum())} windows')
print('== R4 seven-signal vote')
e27, e63 = c.ewm(span=27, adjust=False).mean(), c.ewm(span=63, adjust=False).mean(); s1 = np.sign(e27 - e63).where((e27 - e63).abs() / c > 1e-4, 0)
c3 = c[(c.index + 60) % 180 == 0]; d = c3.diff(); up_ = d.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean(); dn_ = (-d.clip(upper=0)).ewm(alpha=1 / 14, adjust=False).mean(); rsi = (100 - 100 / (1 + up_ / dn_)).reindex(g).ffill(); s2 = pd.Series(np.where(rsi > 55, 1, np.where(rsi < 45, -1, 0)), index=g)
v15 = v.rolling(15).sum(); base = sum(v15.shift(15 * j) for j in range(1, 17)) / 16; mv15 = c / c.shift(15) - 1; s3 = np.sign(mv15).where(v15 >= 1.5 * base, 0)
s4 = np.sign(mv15).where(mv15.abs() > 5e-4, 0)
mm = c.pct_change().ewm(span=5, adjust=False).mean(); s5 = np.sign(mm); s6 = np.sign(mm - mm.shift(5)); s7 = np.sign(np.sign(c.diff()).rolling(5).sum())
V = np.vstack([at(x, o) for x in (s1, s2, s3, s4, s5, s6, s7)]); okv = np.isfinite(V).all(0) & at(real, o).astype(bool); V = np.nan_to_num(V); tot = V.sum(0); maj = np.sign(tot); conf = (V == maj).sum(0) * (maj != 0)
print('windows with all seven signals:', int(okv.sum()), '| agreement counts:', {int(k): int(((conf == k) & okv).sum()) for k in range(0, 8)})
for need in (6, 7):
    i, p, w = both(okv & (conf >= need) & (maj > 0), okv & (conf >= need) & (maj < 0), 1); show(f'R4 {need} or more of 7 agree, minute 1', i, p, w)
print('== R5 lead lock-in'); ii, pp, ww = [], [], []
sp = {k: at(c, o + 60 * k) for k in range(10, 14)}; rl = {k: at(real, o + 60 * k).astype(bool) for k in range(10, 14)}
for i in R:
    for k in range(10, 14):
        x = sp[k][i]
        if not (np.isfinite(x) and rl[k][i]): continue
        lead = (x - s[i]) / s[i]
        if lead >= 0.0015 and 90 <= UA[i, k] <= 98: ii.append(i); pp.append(UA[i, k]); ww.append(up[i]); break
        if lead <= -0.0015 and 90 <= DA[i, k] <= 98: ii.append(i); pp.append(DA[i, k]); ww.append(not up[i]); break
show('R5 0.15% lead and 90-98c, first time in minutes 10-13', ii, pp, ww)
