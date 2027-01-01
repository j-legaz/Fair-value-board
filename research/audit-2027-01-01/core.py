import math,numpy as np,pandas as pd
F=pd.read_pickle('/home/claude/audit/F.pkl'); T0=1797989400; FWD=1798659000
ys=pd.read_pickle('/home/claude/trend/year.pkl')[['o','s']].rename(columns={'s':'ys'}); F=F.merge(ys,on='o',how='left'); F['s']=np.where(F.ys.notna()|(F.o>ys.o.max()),np.where(F.ys.notna(),F.ys,F.s),np.nan)
cent=lambda p:np.ceil(7*p/100*(1-p/100)-1e-9); exact=lambda p:7*p/100*(1-p/100)
S=pd.Series(F.s.values,index=F.o.values); S=S[~S.index.duplicated()]
def at(o,k): return S.reindex(np.asarray(o)-k).values
F['ret']=(at(F.o,-900)/F.s-1)*1e4                       # this window's own move, basis points (known after)
F['vol1h']=np.nanmean(np.abs(np.vstack([(at(F.o,900*(k-1))/at(F.o,900*k)-1)*1e4 for k in(1,2,3,4)])),axis=0)   # typical 15-minute move over the hour before, known at the open
F['tr1h']=(F.s/at(F.o,3600)-1)*1e4; F['tr4h']=(F.s/at(F.o,14400)-1)*1e4
U=pd.Series(F.up.values,index=F.o.values); F['prevup']=U.reindex(F.o.values-900).values
t=pd.to_datetime(F.o,unit='s',utc=True).dt.tz_convert('America/New_York'); F['hour']=t.dt.hour; F['dow']=t.dt.dayofweek; F['day']=t.dt.strftime('%Y-%m-%d'); F['month']=t.dt.strftime('%Y-%m'); F['t']=t.dt.tz_localize(None)
def bets(m=2,lo=50,hi=55,fee=cent,df=None):
    d=(F if df is None else df); u,dn=d[f'u{m}'],d[f'd{m}']; k=u.notna()&dn.notna()&(u!=dn)&(np.minimum(u,dn)>0); a=d[k].copy(); a['p']=np.maximum(a[f'u{m}'],a[f'd{m}']); a=a[(a.p>lo)&(a.p<=hi)&(a.p+cent(a.p)<100)].copy()
    a['side']=a[f'u{m}']>a[f'd{m}']; a['w']=a.up==a.side; a['r']=np.where(a.w,100,0)-a.p-fee(a.p); a['live']=a.o>=T0; return a.reset_index(drop=True)
def ci(q,col='r'):
    if len(q)<2: return np.nan
    e=(q[col]-q[col].mean()).groupby(q.day).sum(); n=len(e)
    return 1.96*math.sqrt((e**2).sum()*n/(n-1))/len(q) if n>1 else 1.96*q[col].std(ddof=1)/math.sqrt(len(q))
def se(q,col='r'): return ci(q,col)/1.96
def row(nm,q): return f'{nm:34s} {len(q):5d} bets {int(q.w.sum()):5d} won {q.w.mean():6.1%}  {q.r.mean():+6.2f} ± {ci(q):.1f}' if len(q)>1 else f'{nm:34s} {len(q):5d} bets'
