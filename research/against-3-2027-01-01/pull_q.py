# minute prices for the qualifying windows only; waits as Kalshi's rate-limit headers ask
import sys,time,pickle,concurrent.futures as cf,pandas as pd; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get; kx3.GAP[0]=.08; CUT=1795564800
Q=pd.read_pickle('Q.pkl'); f=lambda x:None if x is None else float(x)
def one(w):
    tk,o,c,st=w; old=st<CUT
    d=get(f'/historical/markets/{tk}/candlesticks',start_ts=o,end_ts=c,period_interval=1) if old else get('/markets/candlesticks',market_tickers=tk,start_ts=o,end_ts=c,period_interval=1)
    if d.get('_error'): return tk,None
    k=(d.get('candlesticks') if old else ((d.get('markets') or [{}])[0].get('candlesticks'))) or []; g=lambda d,k:f((d or {}).get(k+'_dollars',(d or {}).get(k)))
    return tk,{(x['end_period_ts']-o)//60:(g(x.get('yes_bid'),'close'),g(x.get('yes_ask'),'close')) for x in k if o<x['end_period_ts']<=c}
W=list(zip(Q.tk,Q.o.astype(int),Q.c.astype(int),Q.st.astype(int))); R={}; t0=time.time(); bad=0
with cf.ThreadPoolExecutor(12) as ex:
    for i,(tk,a) in enumerate(ex.map(one,W),1):
        if a is None: bad+=1
        else: R[tk]=a
        if i%500==0 or i==len(W): pickle.dump(R,open('Qp.pkl','wb')); print(i,'of',len(W),round(time.time()-t0),'s bad',bad,kx3.N,flush=True)
