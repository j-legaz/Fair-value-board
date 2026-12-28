# How high does the best z climb by pure luck across every signal and both moments, if Kalshi's price is exactly right?
import numpy as np,pandas as pd
from fresh import *
S=pd.read_pickle('S.pkl'); F=pd.read_pickle('FRESH.pkl'); M=pd.read_pickle('M.pkl'); names=[c[:-2] for c in E if c.endswith('|0')]
rng=np.random.default_rng(7); Xs=[]; opens=np.sort(E.open.unique()); pos={o:i for i,o in enumerate(opens)}
u=rng.random((4000,len(opens))); Z=[]
for sec in(120,300):
    d=E[E.sec==sec]; p=d.mid.clip(1,99).values/100; ix=d.open.map(pos).values; Y=(u[:,ix]<p)*1.-p
    for n in names:
        x=d[n+'|0'].values.astype(float); k=np.isfinite(x)
        if k.sum()<250: continue
        l=np.nanpercentile(abs(x),99); x=np.where(k,np.clip(x,-l,l),0.); Z.append((Y@x)/np.sqrt((x*x*p*(1-p)).sum()))
Z=np.array(Z); print('tests',len(Z)); one=Z.max(0); two=abs(Z).max(0)
print('best z by luck, direction fixed in advance: half the time above',np.median(one).round(2),' 1 in 20 above',np.quantile(one,.95).round(2),' 1 in 100',np.quantile(one,.99).round(2)); print('direction free: 1 in 20 above',np.quantile(two,.95).round(2))
for z in(3.2,3.32,3.37,3.63,5.43): print(z,'chance that the best of all tests reaches it by luck',(one>=z).mean().round(4),'direction free',(two>=z).mean().round(4))
