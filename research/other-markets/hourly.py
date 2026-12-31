import sys,os,time,pickle,random,datetime as dt,concurrent.futures as cf,numpy as np; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get; from pull1h import ts
import pandas as pd
kx3.GAP[0]=0.05; CUT=1795564800; PART=sys.argv[1]; NH=int(sys.argv[2]); A=int(dt.datetime(2025,12,12,tzinfo=dt.timezone.utc).timestamp()); Z=int(dt.datetime(2026,12,31,12,tzinfo=dt.timezone.utc).timestamp())
H=list(range(A,Z,3600)); k=int(len(H)*.7); H=H[:k] if PART=='look' else H[k:]; random.Random(31).shuffle(H)
MON='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split()
def name(c):      # event name: the closing hour in New York time
    d=pd.Timestamp(c,unit='s',tz='UTC').tz_convert('America/New_York'); return f'KXBTCD-{d:%y}{MON[d.month-1]}{d:%d}{d:%H}'
def ev(c):
    e=name(c); R=[]; cur=None
    while True:
        d=get('/historical/markets' if c+3600<CUT else '/markets',event_ticker=e,limit=1000,cursor=cur)
        if d.get('_error'): return c,None
        R+=[(x['ticker'],int(pd.Timestamp(x['open_time']).timestamp()),int(pd.Timestamp(x['close_time']).timestamp()),x.get('floor_strike'),x.get('result')) for x in d.get('markets') or [] if float(x.get('volume_fp') or 0)>0]; cur=d.get('cursor')
        if not cur: break
    return c,R
def tr(w):
    tk,o,c,k,r=w; out=[]; cur=None; old=c+7200<CUT
    for _ in range(60):
        a=get('/historical/trades' if old else '/markets/trades',ticker=tk,limit=1000,cursor=cur); t=a.get('trades')
        if t is None: return w,None
        out+=[(ts(x['created_time'])-o,100*float(x['yes_price_dollars']),float(x['count_fp'])*(1 if x['taker_outcome_side']=='yes' else -1)) for x in t if not x.get('is_block_trade')]; cur=a.get('cursor')
        if not cur: break
    return w,np.array(out,dtype='float32').reshape(-1,3)[::-1]
t0=time.time(); W=[]; n=0
with cf.ThreadPoolExecutor(6) as ex:
    for c,R in ex.map(ev,H[:NH*2]):
        if R and any(x[2]-x[1]==3600 for x in R): W+=[x for x in R if x[2]-x[1]==3600 and x[4] in('yes','no')]; n+=1
        if n>=NH: break
print(PART,'hours',n,'strikes that traded',len(W),round(time.time()-t0),'s',flush=True); D={}
with cf.ThreadPoolExecutor(16) as ex:
    for i,(w,a) in enumerate(ex.map(tr,W),1):
        if a is not None: D[w[0]]=(w[1],w[2],w[3],w[4],a)
        if i%1000==0 or i==len(W): pickle.dump(D,open(f'hourly_{PART}.pkl','wb')); print(i,'of',len(W),round(time.time()-t0),'s',kx3.N,flush=True)
