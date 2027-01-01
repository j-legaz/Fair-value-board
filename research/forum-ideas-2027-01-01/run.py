# Forum ideas, scored once by the rules in plan.md. Read only.
import pickle, math, numpy as np, pandas as pd
M = pd.read_pickle('/home/claude/kal/M.pkl'); C = pickle.load(open('/home/claude/kal/C.pkl', 'rb'))
M = M[M.result.isin(['yes', 'no']) & M.strike.notna()].sort_values('o').reset_index(drop=True)
N = len(M); K = 15  # minutes 1..14 used, index by minute
nan = np.nan
bc = np.full((N, K), nan); bl = bc.copy(); bh = bc.copy(); ac = bc.copy(); al = bc.copy(); ah = bc.copy(); pl = bc.copy(); ph = bc.copy()
for i, (tk, o) in enumerate(zip(M.tk, M.o)):
    for r in C.get(tk, []):
        k = (r[0] - o) // 60
        if 1 <= k <= 14:
            f = lambda x: nan if x is None else 100 * x
            bc[i, k], bl[i, k], bh[i, k] = f(r[4]), f(r[2]), f(r[3]); ac[i, k], al[i, k], ah[i, k] = f(r[8]), f(r[6]), f(r[7]); pl[i, k], ph[i, k] = f(r[10]), f(r[11])
up = (M.result == 'yes').values; o = M.o.values; s = M.strike.astype(float).values
day = ((o - 18000) // 86400)
# asks and bids of each side at each minute's end; lows of the ask within the minute
UA, DA = ac, 100 - bc            # cost to buy Up / Down
UB, DB = bc, 100 - ac            # what a seller of Up / Down gets
UAL, DAL = al, 100 - bh          # lowest ask within the minute
UPL, DPL = pl, 100 - ph          # lowest trade print, seen from each side
ok = lambda p: np.isfinite(p) & (p > 0) & (p < 100)
fee100 = lambda p: 7 * p * (100 - p) / 100 / 100 * 1.0   # cents, p in cents
fee1 = lambda p: np.ceil(np.round(7 * p * (100 - p) / 10000, 6))
half = o < np.median(o)

def stat(pnl, d, h):
    pnl = np.asarray(pnl, float); n = len(pnl)
    if n < 2: return dict(n=n)
    m = pnl.mean(); g = pd.DataFrame({'d': d, 'x': pnl - m}).groupby('d').x.sum().values; D = len(g)
    se = math.sqrt(D / max(D - 1, 1) * (g ** 2).sum()) / n
    return dict(n=n, m=m, r=1.96 * se, z=m / se if se else nan, h1=pnl[h].mean() if h.any() else nan, h2=pnl[~h].mean() if (~h).any() else nan)

OUT = []
def show(name, idx, price, win, fee=True, extra=''):
    """idx: window rows, price: cents paid, win: bool. Two fee versions."""
    idx = np.asarray(idx); price = np.asarray(price, float); win = np.asarray(win, bool)
    if len(idx) == 0: print(f'{name}: no bets'); OUT.append((name, 0)); return
    raw = np.where(win, 100, 0) - price
    a = stat(raw - (fee100(price) if fee else 0), day[idx], half[idx]); b = stat(raw - (fee1(price) if fee else 0), day[idx], half[idx])
    if a['n'] < 2: print(f'{name}: {a["n"]} bets'); return
    print(f'{name}: {a["n"]:,} bets, won {win.mean()*100:.1f}% at {price.mean():.1f}c | $100 fee {a["m"]:+.2f} +/- {a["r"]:.2f} (z {a["z"]:+.1f}; halves {a["h1"]:+.2f}, {a["h2"]:+.2f}) | one contract {b["m"]:+.2f} +/- {b["r"]:.2f} {extra}')
    OUT.append((name, a['n'], round(win.mean() * 100, 1), round(price.mean(), 1), round(a['m'], 2), round(a['r'], 2), round(a['z'], 1), round(a['h1'], 2), round(a['h2'], 2), round(b['m'], 2), round(b['r'], 2)))
def showpnl(name, idx, pnl, extra=''):
    idx = np.asarray(idx); a = stat(pnl, day[idx], half[idx])
    if a['n'] < 2: print(f'{name}: {a["n"]} bets'); return
    print(f'{name}: {a["n"]:,} bets | {a["m"]:+.2f} +/- {a["r"]:.2f} (z {a["z"]:+.1f}; halves {a["h1"]:+.2f}, {a["h2"]:+.2f}) {extra}')
    OUT.append((name, a['n'], None, None, round(a['m'], 2), round(a['r'], 2), round(a['z'], 1), round(a['h1'], 2), round(a['h2'], 2)))

print('windows', N, pd.to_datetime(o[0], unit='s'), pd.to_datetime(o[-1], unit='s'), 'with a price at minute 2:', int(ok(UA[:, 2]).sum()))
R = np.arange(N)
def both(mask_u, mask_d, k):
    """bets on Up where mask_u, Down where mask_d, at minute k"""
    iu = R[mask_u & ok(UA[:, k])]; idn = R[mask_d & ok(DA[:, k])]
    return np.concatenate([iu, idn]), np.concatenate([UA[iu, k], DA[idn, k]]), np.concatenate([up[iu], ~up[idn]])

print('\n== N1 late favorite')
for k in (13, 14):
    for lo in (95, 90):
        i, p, w = both((UA[:, k] >= lo) & (UA[:, k] <= 99), (DA[:, k] >= lo) & (DA[:, k] <= 99), k); show(f'N1 {lo}-99c with {15-k} min left', i, p, w)
ii, pp, ww = [], [], []
for i in R:
    for k in (12, 13, 14):
        if 95 <= UA[i, k] <= 99: ii.append(i); pp.append(UA[i, k]); ww.append(up[i]); break
        if 95 <= DA[i, k] <= 99: ii.append(i); pp.append(DA[i, k]); ww.append(not up[i]); break
show('N1 first time at 95-99c, minutes 12-14', ii, pp, ww)

print('\n== N2 both sides under $1')
tot = UA + DA; m = ok(UA) & ok(DA); print('minute-ends with both prices:', int(m.sum()), '| sum under 100c:', int((m & (tot < 100)).sum()), '| under 99:', int((m & (tot < 99)).sum()), '| under 97:', int((m & (tot < 97)).sum()), '| typical sum:', np.nanmedian(tot[m]), '| share at 101 or more: %.1f%%' % ((tot[m] >= 101).mean() * 100))
w = np.argwhere(m & (tot < 100)); prof = 100 - tot[w[:, 0], w[:, 1]] - fee100(UA[w[:, 0], w[:, 1]]) - fee100(DA[w[:, 0], w[:, 1]])
if len(w): print('  after both $100-order fees: %d pairs, %.2fc a pair on average, %d above zero; windows touched %d' % (len(w), prof.mean(), (prof > 0).sum(), len(set(w[:, 0]))))

print('\n== N3 two-leg dump hedge, N4 panic fade')
def legs(drop):
    L = []
    for i in R:
        for k in range(2, 9):
            hit = None
            for side, A in (('u', UA), ('d', DA)):
                if ok(A[i, k]) and ok(A[i, k - 1]) and A[i, k - 1] - A[i, k] >= drop: hit = (side, A[i, k]); break
            if hit: L.append((i, k, hit[0], hit[1])); break
    return L
for drop in (10, 15, 20):
    L = legs(drop); idx = [x[0] for x in L]
    p1 = np.array([x[3] for x in L]); w1 = np.array([up[x[0]] if x[2] == 'u' else not up[x[0]] for x in L])
    show(f'N4a buy after a {drop}c one-minute drop, hold', idx, p1, w1)
    for mode in ('ask', 'wait'):
        pnl = []; nh = 0
        for (i, k, side, p) in L:
            O, OL = (DA, DAL) if side == 'u' else (UA, UAL); lim = 95 - p; won = up[i] if side == 'u' else not up[i]; done = False
            for j in range(k + 1, 15):
                if mode == 'ask' and ok(O[i, j]) and O[i, j] <= lim: pnl.append(100 - p - O[i, j] - fee100(p) - fee100(O[i, j])); done = True; break
                if mode == 'wait' and lim >= 1 and np.isfinite(OL[i, j]) and OL[i, j] <= lim: pnl.append(100 - p - lim - fee100(p)); done = True; break
            if not done: pnl.append((100 if won else 0) - p - fee100(p))
            nh += done
        showpnl(f'N3 {drop}c drop, second leg {"at the ask" if mode == "ask" else "waiting order"} (target 95c)', idx, pnl, extra=f'| hedged {nh} of {len(L)} ({nh/len(L)*100:.0f}%)')
L = legs(15); pnl = []; ns = 0
for (i, k, side, p) in L:
    A, B = (UA, UB) if side == 'u' else (DA, DB); won = up[i] if side == 'u' else not up[i]; sold = False
    for j in range(k + 1, 15):
        if ok(A[i, j]) and A[i, j] >= p + 10 and ok(B[i, j]): pnl.append(B[i, j] - fee100(B[i, j]) - p - fee100(p)); sold = True; break
    if not sold: pnl.append((100 if won else 0) - p - fee100(p))
    ns += sold
showpnl('N4b 15c drop, sold after a 10c recovery', [x[0] for x in L], pnl, extra=f'| sold early {ns} of {len(L)}')

print('\n== N5 1c lottery bids (no fee)')
for px in (1, 2, 3):
    for nm, LU, LD in (('ask reached it', UAL, DAL), ('a trade printed there', UPL, DPL)):
        fu = np.nanmin(LU[:, 1:15], axis=1) <= px; fd = np.nanmin(LD[:, 1:15], axis=1) <= px
        idx = np.concatenate([R[fu], R[fd]]); win = np.concatenate([up[fu], ~up[fd]])
        show(f'N5 waiting buy at {px}c, filled when {nm}', idx, np.full(len(idx), float(px)), win, fee=False, extra=f'| needs {px}% wins')

print('\n== N6 round numbers')
below = (np.ceil(s / 1000) * 1000 - s <= 100) & (s % 1000 != 0); above = (s - np.floor(s / 1000) * 1000 <= 100)
i, p, w = both(np.zeros(N, bool), below, 1); show('N6 target within $100 below a round $1,000: Down', i, p, w)
i, p, w = both(above, np.zeros(N, bool), 1); show('N6 target within $100 above: Up', i, p, w)
i, p, w = both(above & ~below, below & ~above, 1); show('N6 both together', i, p, w)
print('   share of windows that went up: below %.1f%%, above %.1f%%, all %.1f%%' % (up[below].mean() * 100, up[above].mean() * 100, up.mean() * 100))

print('\n== N7 Up against Down at minute 2')
k = 2
for lo, hi in ((0, 100), (0, 20), (20, 40), (40, 60), (60, 80), (80, 100)):
    mu = ok(UA[:, k]) & (UA[:, k] > lo) & (UA[:, k] <= hi); md = ok(DA[:, k]) & (DA[:, k] > lo) & (DA[:, k] <= hi)
    a = np.where(up[mu], 100, 0) - UA[mu, k] - fee100(UA[mu, k]); b = np.where(~up[md], 100, 0) - DA[md, k] - fee100(DA[md, k])
    sa, sb = stat(a, day[mu], half[mu]), stat(b, day[md], half[md]); gap = sb['m'] - sa['m']; rg = math.hypot(sa['r'], sb['r'])
    print(f'  {lo}-{hi}c: Up {sa["m"]:+.2f} +/- {sa["r"]:.2f} ({sa["n"]:,}) | Down {sb["m"]:+.2f} +/- {sb["r"]:.2f} ({sb["n"]:,}) | Down minus Up {gap:+.2f} +/- {rg:.2f}')
    OUT.append((f'N7 {lo}-{hi}c Down minus Up', sa['n'] + sb['n'], None, None, round(gap, 2), round(rg, 2), round(gap / (rg / 1.96), 1) if rg else None, round(sa['m'], 2), round(sb['m'], 2)))

print('\n== N8 follow the last window')
prev = np.r_[False, up[:-1]]; chain = np.r_[False, o[1:] - o[:-1] == 900]
i, p, w = both(chain & prev, chain & ~prev, 1); show('N8 the side that won the last window, minute 1', i, p, w)

print('\n== N9, N10: Bitcoin by the minute')
B = pd.read_csv('/home/claude/btc1m/latest2.csv'); B = B.drop_duplicates('timestamp').set_index('timestamp').close
def px(t): return B.reindex(t - 60).values      # bar stamped t-60 is the minute that ends at t
t2 = o + 120; c0, c1, c5 = px(t2), px(t2 - 60), px(t2 - 300); r1, r5 = c0 - c1, c0 - c5; have = np.isfinite(r1) & np.isfinite(r5)
upm = have & (r1 > 0) & (r5 > 0); dnm = have & (r1 < 0) & (r5 < 0); print('windows with Bitcoin minutes:', int(have.sum()), '| both changes agree:', int((upm | dnm).sum()))
for lo, hi in ((45, 55), (35, 65), (0, 65)):
    i, p, w = both(upm & (UA[:, 2] >= lo) & (UA[:, 2] <= hi), dnm & (DA[:, 2] >= lo) & (DA[:, 2] <= hi), 2); show(f'N9 momentum side at {lo}-{hi}c, minute 2', i, p, w)
t1 = o + 60; a0, a5, a15, a60 = px(t1), px(t1 - 300), px(t1 - 900), px(t1 - 3600); d5, d15, d60 = a0 - a5, a0 - a15, a0 - a60; hv = np.isfinite(d5) & np.isfinite(d15) & np.isfinite(d60)
allup = hv & (d5 > 0) & (d15 > 0) & (d60 > 0); alldn = hv & (d5 < 0) & (d15 < 0) & (d60 < 0); mixed = hv & ~allup & ~alldn & (d5 != 0)
i, p, w = both(allup, alldn, 1); show('N10 5, 15 and 60 minutes agree: that side, minute 1', i, p, w)
i, p, w = both(mixed & (d5 > 0), mixed & (d5 < 0), 1); show('N10 not agreed: the 5-minute side, minute 1', i, p, w)

print('\n== N11 cheap side late')
for k in (13, 14):
    i, p, w = both(UA[:, k] <= 5, DA[:, k] <= 5, k); show(f'N11 any side at 5c or less with {15-k} min left', i, p, w)
pickle.dump(OUT, open('/home/claude/forum/out.pkl', 'wb'))
