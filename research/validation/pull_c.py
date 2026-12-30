# 1-minute Kalshi bid/ask and trade bars for every 15-minute window, newest first. Read only.
import sys,pickle,time,os,json; sys.path.insert(0,'/home/claude'); import kx2,pandas as pd, concurrent.futures as cf
kx2.GAP[0]=0.06
M=pd.read_pickle('M.pkl'); CUT=1795564800; f=lambda x: None if x is None else float(x)
def slim(c):
    g=lambda d,k:f((d or {}).get(k+'_dollars',(d or {}).get(k)))
    b,a,p=c.get('yes_bid'),c.get('yes_ask'),c.get('price'); return [c['end_period_ts']]+[g(b,k) for k in('open','low','high','close')]+[g(a,k) for k in('open','low','high','close')]+[g(p,k) for k in('open','low','high','close')]+[f(c.get('volume_fp',c.get('volume')))]
out={}; fn='C.pkl'
if os.path.exists(fn): out=pickle.load(open(fn,'rb'))
settled=M.s
L=M[(settled>=CUT)&~M.tk.isin(out)]; t0=time.time()
def batch(x):
    d=kx2.get('/markets/candlesticks',market_tickers=','.join(x.tk),start_ts=int(x.o.min()),end_ts=int(x.c.max()),period_interval=1); return d
parts=[L.iloc[i:i+20] for i in range(0,len(L),20)]
with cf.ThreadPoolExecutor(4) as ex:
    for x,d in zip(parts,ex.map(batch,parts)):
        if d.get('_error'): print('ERR',d); continue
        o=dict(zip(x.tk,zip(x.o,x.c)))
        for m in d.get('markets') or []:
            t=m['market_ticker']; out[t]=[slim(c) for c in m.get('candlesticks') or [] if o[t][0]<c['end_period_ts']<=o[t][1]]
pickle.dump(out,open(fn,'wb')); print('recent',len(out),round(time.time()-t0),'s',flush=True)
H=M[(settled<CUT)&~M.tk.isin(out)].iloc[::-1]; k=(H.o>=1781480000)&(H.o<1788420000); H=pd.concat([H[k],H[~k]]); n=0
def one(r):
    d=kx2.get(f'/historical/markets/{r.tk}/candlesticks',start_ts=int(r.o),end_ts=int(r.c),period_interval=1); return r.tk,(None if d.get('_error') else [slim(c) for c in d.get('candlesticks') or []]),d.get('_error')
with cf.ThreadPoolExecutor(12) as ex:
    for tk,c,e in ex.map(one,H.itertuples()):
        n+=1
        if c is not None: out[tk]=c
        else: print('miss',tk,e,flush=True) if n%50==0 or n<5 else None
        if n%1500==0: pickle.dump(out,open(fn+'.tmp','wb')); os.replace(fn+'.tmp',fn); print(n,len(out),tk,round(time.time()-t0),'s',flush=True)
pickle.dump(out,open(fn+'.tmp','wb')); os.replace(fn+'.tmp',fn); print('done',len(out),round(time.time()-t0),'s')
