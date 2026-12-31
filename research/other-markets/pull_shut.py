import sys,os,time,pickle,random,json,concurrent.futures as cf,numpy as np,pandas as pd; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get; from pull1h import ts
kx3.GAP[0]=0.05; CUT=1795564800; PART=sys.argv[1]; NW=int(sys.argv[2]); ONLY=sys.argv[3].split(',') if len(sys.argv)>3 else None      # PART: look or shut
SKIP={'KXKPOWMID15M','KXBTC15M','KXGBPUSD15MTEST'}; f=lambda x:None if x is None else float(x)
T=[]
for fn in sorted(os.listdir('M')):
    s=fn[:-4]
    if s in SKIP or (ONLY and s not in ONLY): continue
    m=pd.read_pickle('M/'+fn)
    if not len(m): continue
    m=m[m.result.isin(['yes','no'])]; ev=m.drop_duplicates('ev').sort_values('c'); k=int(len(ev)*.7); p=ev.iloc[:k] if PART=='look' else ev.iloc[k:]; n=600 if s=='KXGOLD15M' else 30 if s=='KXCRYPTOLEAD15M' else NW
    pick=set(p.ev.sample(min(n,len(p)),random_state=23)); q=m[m.ev.isin(pick)]; T+=[(s,a,int(b),int(c),int(d)) for a,b,c,d in zip(q.tk,q.o,q.c,q.s)]
random.Random(5).shuffle(T)
def slim(c):
    g=lambda d,k:f((d or {}).get(k+'_dollars',(d or {}).get(k))); b,a=c.get('yes_bid'),c.get('yes_ask'); return [c['end_period_ts']]+[g(b,k) for k in('open','low','high','close')]+[g(a,k) for k in('open','low','high','close')]
def one(w):
    s,tk,o,c,st=w; old=st<CUT; out=[]; cur=None
    for _ in range(120):
        a=get('/historical/trades' if old else '/markets/trades',ticker=tk,limit=1000,cursor=cur); t=a.get('trades')
        if t is None: return w,None,None
        out+=[(ts(x['created_time'])-o,100*float(x['yes_price_dollars']),float(x['count_fp'])*(1 if x['taker_outcome_side']=='yes' else -1)) for x in t if not x.get('is_block_trade')]; cur=a.get('cursor')
        if not cur: break
    d=get(f'/historical/markets/{tk}/candlesticks',start_ts=o,end_ts=c,period_interval=1) if old else get('/markets/candlesticks',market_tickers=tk,start_ts=o,end_ts=c,period_interval=1)
    if d.get('_error'): return w,None,None
    k=(d.get('candlesticks') if old else ((d.get('markets') or [{}])[0].get('candlesticks'))) or []
    return w,np.array(out,dtype='float32').reshape(-1,3)[::-1],[slim(x) for x in k if o<x['end_period_ts']<=c]
os.makedirs(PART,exist_ok=True); have=set()
for g in os.listdir(PART): have|=set(pickle.load(open(f'{PART}/{g}','rb')))
T=[w for w in T if w[1] not in have]; t0=time.time(); print(PART,'windows to pull',len(T),flush=True); buf={}; part=len(os.listdir(PART)); bad=0
with cf.ThreadPoolExecutor(16) as ex:
    for i,(w,a,k) in enumerate(ex.map(one,T),1):
        if a is None: bad+=1
        else: buf[w[1]]=(w[0],w[2],w[3],a,k)
        if len(buf)>=1000 or i==len(T): pickle.dump(buf,open(f'{PART}/p{part:03d}.pkl','wb')); part+=1; buf={}; print(i,'of',len(T),round(time.time()-t0),'s, requests',kx3.N,'bad',bad,flush=True)
