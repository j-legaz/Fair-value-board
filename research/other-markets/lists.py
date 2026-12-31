import sys,time,json,pickle,os; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get; import pandas as pd, concurrent.futures as cf
kx3.GAP[0]=0.2; S=[x['ticker'] for x in json.load(open('series.json')) if x.get('frequency')=='fifteen_min' and x['ticker']!='KXBTC15M']; t0=time.time(); os.makedirs('M',exist_ok=True)
def one(s):
    fn=f'M/{s}.pkl'
    if os.path.exists(fn): return s,pd.read_pickle(fn)
    R=[]
    for path,kw in(('/markets',dict(status='settled')),('/historical/markets',{})):
        c=None
        while True:
            d=get(path,series_ticker=s,limit=1000,cursor=c,**kw)
            if d.get('_error'): return s,str(d)[:200]
            m=d.get('markets') or []; R+=[(x['ticker'],x['event_ticker'],x['open_time'],x['close_time'],x.get('floor_strike'),x.get('strike_type'),x.get('result'),float(x.get('volume_fp') or 0),x.get('settlement_ts')) for x in m]; c=d.get('cursor')
            if not c or not m: break
    f=pd.DataFrame(R,columns='tk ev open close strike st result vol settled'.split()).drop_duplicates('tk')
    if len(f):
        for a,b in(('open','o'),('close','c'),('settled','s')): f[b]=pd.to_datetime(f[a],format='ISO8601').astype('datetime64[s, UTC]').astype('int64')
        f=f.sort_values('c').reset_index(drop=True)
    f.to_pickle(fn); return s,f
with cf.ThreadPoolExecutor(6) as ex:
    for s,f in ex.map(one,S):
        if isinstance(f,str): print(s,'ERR',f,flush=True); continue
        if not len(f): print(f'{s:18s} never traded',flush=True); continue
        k=f.result.isin(['yes','no']); print(f'{s:18s} markets {len(f):6d} events {f.ev.nunique():6d}  {f.open.min()[:10]} to {f.close.max()[:10]}  median volume {f.vol.median():10,.0f}  traded {100*(f.vol>0).mean():3.0f}%  yes/no {k.mean():.2f}  total {f.vol.sum()/1e6:9.1f}M  {round(time.time()-t0)}s',flush=True)
print('done',kx3.N,round(time.time()-t0))
