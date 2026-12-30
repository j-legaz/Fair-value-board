import sys,pickle,time; sys.path.insert(0,'/home/claude'); import kx2,pandas as pd
R=[]; 
for path,kw in(('/markets',dict(status='settled')),('/historical/markets',{})):
    cur=None; n=0
    while True:
        d=kx2.get(path,series_ticker='KXBTC15M',limit=1000,cursor=cur,**kw)
        if d.get('_error'): print('ERR',d); break
        m=d.get('markets') or []; n+=1
        R+=[(x['ticker'],x['open_time'],x['close_time'],x.get('floor_strike'),x.get('expiration_value'),x.get('result'),float(x.get('volume_fp') or 0),x.get('settlement_ts')) for x in m]
        cur=d.get('cursor')
        if not cur or not m: break
    print(path,n,len(R),flush=True)
M=pd.DataFrame(R,columns='tk open close strike final result vol settled'.split()).drop_duplicates('tk'); M['o']=pd.to_datetime(M.open).astype('int64')//10**9; M['c']=pd.to_datetime(M.close).astype('int64')//10**9; M['final']=pd.to_numeric(M.final,errors='coerce'); M=M.sort_values('c').reset_index(drop=True); M.to_pickle('M.pkl')
print(len(M),M.open.min(),M.close.max()); g=M.copy(); g['mo']=g.close.str[:7]; print(g.groupby('mo').agg(n=('tk','size'),lo=('strike','min'),med=('strike','median'),hi=('strike','max'),res=('result',lambda s:s.isin(['yes','no']).mean()),nof=('final',lambda s:s.isna().sum()),nos=('strike',lambda s:s.isna().sum())).round(2).to_string())
g['d']=g.close.str[:10]; q=g[g.close>'2026-10-20'].groupby('d').strike.median(); print(q.round(0).astype('Int64').to_string())
