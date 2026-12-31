import sys,pickle,time,concurrent.futures as cf,pandas as pd; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get; kx3.GAP[0]=0.1; CUT=1795564800
f=lambda x:None if x is None else float(x)
def slim(c):
    g=lambda d,k:f((d or {}).get(k+'_dollars',(d or {}).get(k))); b,a=c.get('yes_bid'),c.get('yes_ask'); return [c['end_period_ts']]+[g(b,k) for k in('open','low','high','close')]+[g(a,k) for k in('open','low','high','close')]
m=pd.read_pickle('M/KXWTI15M.pkl'); m=m[m.result.isin(['yes','no'])&(m.c-m.o==900)].sort_values('c'); k=int(len(m)*.7); q=m.iloc[k:].sample(1500,random_state=41).sort_values('c'); D={}
old=q[q.s<CUT]; new=q[q.s>=CUT]; print(len(old),len(new),flush=True)
def h(r): d=get(f'/historical/markets/{r.tk}/candlesticks',start_ts=r.o,end_ts=r.c,period_interval=1); return [(r.tk,d.get('candlesticks'))]
def b(x): d=get('/markets/candlesticks',market_tickers=','.join(x.tk),start_ts=int(x.o.min()),end_ts=int(x.c.max()),period_interval=1); return [(y['market_ticker'],y.get('candlesticks')) for y in d.get('markets') or []] or [('ERR',str(d)[:200])]
jobs=[(h,r) for r in old.itertuples()]+[(b,new.iloc[i:i+8]) for i in range(0,len(new),8)]
with cf.ThreadPoolExecutor(8) as ex:
    for out in ex.map(lambda j:j[0](j[1]),jobs):
        for t,c in out:
            if t=='ERR': print(c,flush=True)
            elif c is not None: D[t]=[slim(x) for x in c]
O=dict(zip(q.tk,zip(q.o,q.result=='yes'))); pickle.dump((D,O),open('wti_shut.pkl','wb')); print('have',len(D),'of',len(q)); W=[]
for t,(o,y) in O.items():
    r=next((r for r in D.get(t,[]) if r[0]==o+480 and r[4] is not None and r[8] is not None),None)
    if r is None: continue
    u,d=round(100*r[8],1),round(100*(1-r[4]),1)
    if u!=d and 95<=max(u,d)<100: p=max(u,d); w=(u>d)==y; W.append((o,p,w,(100 if w else 0)-p-7*p/100*(1-p/100)))
W=pd.DataFrame(W,columns='o p w r'.split()); print('WTI 95 and up at minute 8: bets',len(W),'won',W.w.sum(),'paid',W.p.mean().round(2),'a bet',W.r.mean().round(2),'±',round(1.96*W.r.std()/len(W)**.5,2))
