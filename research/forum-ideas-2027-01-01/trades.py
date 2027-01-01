# For windows where a trade printed at 1c or less on a side while its lowest ask that minute was above 1c:
# how many contracts were sold there in that minute, and did the side win? Read only, Kalshi's public trades.
import sys, pickle, time, numpy as np, pandas as pd
sys.path.insert(0, '/home/claude'); import kx2; kx2.GAP[0] = .18
exec(open('/home/claude/forum/run.py').read().split("OUT = []")[0])
R = np.arange(N); FROM = 1796101200   # Dec 1, 2026, 00:00 ET... windows opening from here
L = []
for side, PL, AL, win in (('u', UPL, UAL, up), ('d', DPL, DAL, ~up)):
    first = np.full(N, -1)
    for k in range(1, 15):
        m = (first < 0) & (PL[:, k] <= 1); first[m] = k
    for i in R[(first > 0) & (o >= FROM)]:
        k = first[i]
        if not (AL[i, k] <= 1): L.append((i, side, int(k), bool(win[i])))
print('to check', len(L), flush=True); out = []; t0 = time.time()
for n, (i, side, k, w) in enumerate(L):
    tk = M.tk[i]; cur = None; vol = 0.0; cnt = 0; big = 0.0; pages = 0; more = True; tfirst = None; buys = 0.0
    while more and pages < 30:
        x = kx2.get('/markets/trades', ticker=tk, limit=1000, min_ts=int(o[i] + 60 * (k - 1)), max_ts=int(o[i] + 60 * k), cursor=cur); tr = x.get('trades') or []; pages += 1
        for t in tr:
            y = 100 * float(t['yes_price_dollars']); p = y if side == 'u' else 100 - y; ts = t.get('taker_outcome_side') or t.get('taker_side'); sell = (ts == 'no') if side == 'u' else (ts == 'yes'); c = float(t['count_fp'])
            if p <= 1 + 1e-6:
                if sell: vol += c; cnt += 1; big = max(big, c)
                else: buys += c
        cur = x.get('cursor'); more = bool(cur and tr)
    out.append(dict(i=int(i), tk=tk, side=side, k=k, won=w, sold=vol, trades=cnt, biggest=big, bought=buys, pages=pages, err=x.get('_error')))
    if n % 40 == 0: print(n, tk, side, k, w, vol, cnt, buys, round(time.time() - t0), 's', flush=True); pickle.dump(out, open('/home/claude/forum/tr.pkl', 'wb'))
pickle.dump(out, open('/home/claude/forum/tr.pkl', 'wb')); print('done', len(out), round(time.time() - t0), 's')
