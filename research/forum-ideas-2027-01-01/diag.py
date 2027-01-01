import pickle, numpy as np, pandas as pd, sys
exec(open('run.py').read().split("OUT = []")[0])
R=np.arange(N); mon=pd.to_datetime(o,unit='s').strftime('%Y-%m')
print('exact zeros in lowest trade price:', int((pl==0).sum()), '| lowest print <=1c:', int((pl<=1).sum()), '| highest print >=99c:', int((ph>=99).sum()), '| minutes with a print:', int(np.isfinite(pl).sum()), 'of', int(np.isfinite(ac).sum()))
for px in (1,):
    for side,PL,AL,win in (('Up',UPL,UAL,up),('Down',DPL,DAL,~up)):
        first=np.full(N,-1)
        for k in range(1,15):
            m=(first<0)&(PL[:,k]<=px); first[m]=k
        f=first>0; print(f'\n{side}: windows with a print at {px}c or less: {f.sum():,}, won {win[f].mean()*100:.2f}%')
        t=pd.DataFrame({'k':first[f],'w':win[f],'askl':AL[R[f],first[f]],'mon':mon[f]})
        print(' by first minute of the print:'); print(t.groupby('k').w.agg(['size','sum','mean']).round(3).T.to_string())
        t['ask_not_there']=~(t.askl<=px)
        print(' print at the price while the lowest ask in that minute was above it:'); print(t.groupby('ask_not_there').w.agg(['size','sum','mean']).round(3).to_string())
        e=t[t.ask_not_there]; print(' those, by first minute:'); print(e.groupby('k').w.agg(['size','sum']).T.to_string()); print(' those, by month:'); print(e.groupby('mon').w.agg(['size','sum']).T.to_string())
