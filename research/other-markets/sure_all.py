import sys,os,pickle,time,concurrent.futures as cf,pandas as pd; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get; kx3.GAP[0]=0.05; CUT=1795564800; S=sys.argv[1:]; os.makedirs('sure',exist_ok=True)
f=lambda x:None if x is None else float(x)
def slim(c):
    g=lambda d,k:f((d or {}).get(k+'_dollars',(d or {}).get(k))); b,a=c.get('yes_bid'),c.get('yes_ask'); return [c['end_period_ts']]+[g(b,k) for k in('open','low','high','close')]+[g(a,k) for k in('open','low','high','close')]
for s in S:
    m=pd.read_pickle(f'M/{s}.pkl'); m=m[m.result.isin(['yes','no'])&(m.c-m.o==900)].sort_values('c'); fn=f'sure/{s}.pkl'; D=pickle.load(open(fn,'rb')) if os.path.exists(fn) else {}; q=m[~m.tk.isin(D)]; t0=time.time()
    new=q[q.s>=CUT]; old=q[q.s<CUT].sample(frac=1,random_state=2)
    def h(r): d=get(f'/historical/markets/{r.tk}/candlesticks',start_ts=r.o,end_ts=r.c,period_interval=1); return [(r.tk,d.get('candlesticks'))]
    def b(x): d=get('/markets/candlesticks',market_tickers=','.join(x.tk),start_ts=int(x.o.min()),end_ts=int(x.c.max()),period_interval=1); return [(y['market_ticker'],y.get('candlesticks')) for y in d.get('markets') or []]
    parts=[]; cur=[]      # neighbours only, so that a batch stays under the size limit
    for r in new.itertuples():
        if cur and (r.c-cur[0].o>18000 or len(cur)>=20): parts.append(pd.DataFrame(cur)); cur=[]
        cur.append(r)
    if cur: parts.append(pd.DataFrame(cur))
    with cf.ThreadPoolExecutor(16) as ex:
        for i,out in enumerate(ex.map(lambda j:j[0](j[1]),[(b,x) for x in parts]+[(h,r) for r in old.itertuples()]),1):
            for t,c in out:
                if c is not None: D[t]=[slim(x) for x in c]
            if i%3000==0: pickle.dump(D,open(fn,'wb')); print(s,i,len(D),round(time.time()-t0),'s',flush=True)
    pickle.dump(D,open(fn,'wb')); print(s,'have',len(D),'of',len(m),round(time.time()-t0),'s',flush=True)
