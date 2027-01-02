import pickle, json, math, numpy as np, pandas as pd, warnings; warnings.filterwarnings('ignore')
T0 = 1797989400
fee1 = lambda p: np.ceil(np.round(7 * p * (100 - p) / 10000, 6)); fee100 = lambda p: 7 * p * (100 - p) / 10000
def stat(x, day):
    x = np.asarray(x, float); n = len(x)
    if n < 2: return (n, np.nan, np.nan)
    m = x.mean(); g = pd.Series(x - m).groupby(np.asarray(day)).sum().values; k = len(g); return (n, m, 1.96 * math.sqrt(k / max(k - 1, 1) * (g ** 2).sum()) / n)
def line(nm, T, half=None):
    """T: frame with p (cents paid), w (won), day"""
    if len(T) < 2: print(f'{nm}: {len(T)} bets'); return
    raw = np.where(T.w, 100, 0) - T.p; a = stat(raw - fee1(T.p), T.day); b = stat(raw - fee100(T.p), T.day); h = ''
    if half is not None: x = (raw - fee1(T.p)); h = f' | halves {x[T.o < half].mean():+.2f}, {x[T.o >= half].mean():+.2f}'
    print(f'{nm}: {a[0]:,} bets, won {T.w.mean()*100:.1f}% at {T.p.mean():.1f}c | {a[1]:+.2f} +/- {a[2]:.2f} (total {(raw - fee1(T.p)).sum():+.0f}c){h} | $100-order fee {b[1]:+.2f} +/- {b[2]:.2f}')
def rules(W):
    """W: o, u, d (cents at 2 minutes), up, jumpy, run3 (True/False/None: the side the last three all took), day. Returns frames of bets."""
    ok = W.u.between(0.01, 99.99) & W.d.between(0.01, 99.99); favup = W.u > W.d; tie = W.u == W.d; fp = np.maximum(W.u, W.d)
    W = W.assign(p=fp, side=np.where(favup, 'u', 'd')); F = W[ok & ~tie].copy(); F['w'] = np.where(F.side == 'u', F.up, ~F.up)
    A = W[ok & W.run3.notna()].drop(columns=['p', 'side']).copy(); A['side'] = np.where(A.run3.astype(bool), 'd', 'u'); A['p'] = np.where(A.side == 'u', A.u, A.d); A['w'] = np.where(A.side == 'u', A.up, ~A.up)
    return F, A
def report(tag, W, half=None):
    F, A = rules(W); J = W.jumpy.reindex(F.index); known = J.notna(); Jb = J.fillna(False).astype(bool)
    print(f'\n===== {tag}: {len(W):,} windows, {int(known.sum()):,} with the typical move known, jumpy {Jb[known].mean()*100:.1f}%')
    line('always the favorite, all markets', F[known], half); line('  FJ jumpy only', F[known & Jb], half); line('  calm only', F[known & ~Jb], half)
    xj = (np.where(F.w, 100, 0) - F.p - fee1(F.p)); a, b = stat(xj[(known & Jb).values], F.day[known & Jb]), stat(xj[(known & ~Jb).values], F.day[known & ~Jb]); print(f'  jumpy minus calm: {a[1]-b[1]:+.2f} +/- {math.hypot(a[2], b[2]):.2f}')
    F55 = F[F.p <= 55]; add = F[known & Jb & (F.p > 55)]; line('F55 favorite up to 55c', F55, half); line('A3 against 3 in a row', A, half)
    line('THE BETS IT ADDS: jumpy, favorite above 55c', add, half)
    for lo, hi in ((55, 65), (65, 80), (80, 100)): line(f'    of those, favorite at {lo}-{hi}c', add[(add.p > lo) & (add.p <= hi)], half)
    line('  same price, calm markets (not added)', F[known & ~Jb & (F.p > 55)], half)
    two = pd.concat([F55, A]); three = pd.concat([F55, add, A]); line('TWO together, as now', two, half); line('THREE together (favorite counted once)', three, half)
    opp = add.merge(A[['o', 'side']], on='o', suffixes=('', '_a')); print(f'  added bets in a window where A3 also bets: {len(opp)}, on opposite sides {int((opp.side != opp.side_a).sum())}')
    d2 = two.assign(x=np.where(two.w, 100, 0) - two.p - fee1(two.p)).groupby('day').x.sum(); d3 = three.assign(x=np.where(three.w, 100, 0) - three.p - fee1(three.p)).groupby('day').x.sum()
    dd = lambda s: (s.cumsum().cummax().clip(lower=0) - s.cumsum()).max(); print(f'  bets a day: two {len(two)/W.day.nunique():.1f}, three {len(three)/W.day.nunique():.1f} | worst drop, one contract a bet: two {dd(d2):.0f}c, three {dd(d3):.0f}c | losing days: two {(d2<0).sum()} of {len(d2)}, three {(d3<0).sum()} of {len(d3)}')
    return F, A, add
# ---------- the past year
b = pickle.load(open('/home/claude/fade/D.pkl', 'rb'))['BTC']; b = b.sort_values('o').reset_index(drop=True)
upm = dict(zip(b.o, b.up))
def run3(o):
    r = [upm.get(o - 900 * j) for j in (1, 2, 3)]
    return (bool(r[0]) if (None not in r and r[0] == r[1] == r[2]) else None)
Bs = pd.read_csv('/home/claude/btc1m/latest2.csv').drop_duplicates('timestamp').set_index('timestamp').sort_index(); g = np.arange(Bs.index.min(), Bs.index.max() + 60, 60); c = Bs.close.reindex(g); real = c.notna(); c = c.ffill()
r2 = np.log(c / c.shift(1)).fillna(0).values ** 2; w = 0.94 ** np.arange(120); sig = np.sqrt(np.convolve(r2, w, mode='full')[:len(r2)] / w.sum()); gap = (~real).rolling(120).sum().values
SIG = pd.Series(np.where(gap <= 12, sig, np.nan), index=g)          # unknown if over a tenth of the two hours is missing
Y = pd.DataFrame(dict(o=b.o, u=b.u2, d=b.d2, up=b.up.astype(bool), day=b.day)); s2 = SIG.reindex(Y.o.values + 120 - 60).values; Y['sig'] = s2; Y['jumpy'] = pd.Series(np.where(np.isfinite(s2), s2 >= 0.0006, np.nan), dtype=object).where(np.isfinite(s2)); Y['run3'] = [run3(o) for o in Y.o]
year = Y[Y.o < T0].reset_index(drop=True); half = year.o.median()
Fy, Ay, addy = report('PAST YEAR, before the board', year, half)
print('  by quarter, the bets it adds:'); q = addy.assign(x=np.where(addy.w, 100, 0) - addy.p - fee1(addy.p), q=pd.to_datetime(addy.o, unit='s').dt.to_period('Q').astype(str)).groupby('q').x.agg(['size', 'mean']).round(2); print(q.T.to_string())
# ---------- live, as the page counts
d = json.load(open('/home/claude/late/real.json')); rows = sorted(d['rows'], key=lambda r: r['close']); marks = {(m[0], m[1]): (m[2], m[3]) for m in d['marks']}
L = []
for r in rows:
    if r.get('result') not in ('up', 'down'): continue
    o = r['close'] // 1000 - 900; late = (r['loggedAt'] - (r['close'] - 900000 + 120000)) > 10000; u, dn = r.get('upAsk'), r.get('downAsk')
    if late: u, dn = marks.get((r['close'], 120), (None, None))
    mv, sp = r.get('move'), r.get('spot')
    L.append(dict(o=o, u=u if u is not None else np.nan, d=dn if dn is not None else np.nan, up=r['result'] == 'up', late=late, jumpy=(mv / sp >= 0.0006) if (mv and sp) else None, sigb=(mv / sp) if (mv and sp) else np.nan))
W = pd.DataFrame(L); W['day'] = pd.to_datetime(W.o - 18000, unit='s').dt.strftime('%Y-%m-%d'); res = dict(zip(W.o, W.up))
def run3l(o):
    r = [res.get(o - 900 * j) for j in (1, 2, 3)]
    return (bool(r[0]) if (None not in r and r[0] == r[1] == r[2]) else None)
W['run3'] = [run3l(o) for o in W.o]; W['jumpy'] = W.jumpy.astype(object)
print('\nlive windows', len(W), 'from', pd.to_datetime(W.o.min() - 18000, unit='s'), 'to', pd.to_datetime(W.o.max() + 900 - 18000, unit='s'), 'ET | late', int(W.late.sum()))
Fl, Al, addl = report('LIVE, first 912 windows, as the page counts', W)
two = pd.concat([Fl[Fl.p <= 55], Al]); x = np.where(two.w, 100, 0) - two.p - fee1(two.p); print(f'CHECK two together: {len(two)} bets, {int(two.w.sum())} won, {x.sum():+.1f}c (must be 378, 225, +1630.4)')
# does the rebuilt typical move match the board's own?
m = W.merge(Y[['o', 'sig']], on='o'); m = m[np.isfinite(m.sig) & np.isfinite(m.sigb)]; print(f'\nrebuilt move against the board\'s own, {len(m)} windows in both: same side of the 0.06% line in {((m.sig >= 0.0006) == (m.sigb >= 0.0006)).mean()*100:.0f}%, correlation {np.corrcoef(m.sig, m.sigb)[0,1]:.2f}, typical ratio {np.median(m.sig / m.sigb):.2f}')
pickle.dump(dict(year=year, W=W), open('out.pkl', 'wb'))
