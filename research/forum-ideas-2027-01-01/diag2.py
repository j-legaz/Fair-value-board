import pickle, numpy as np, pandas as pd
exec(open('run.py').read().split("OUT = []")[0])
R=np.arange(N); mon=pd.to_datetime(o,unit='s').strftime('%Y-%m'); rows=[]
for side,PL,AL,win in (('u',UPL,UAL,up),('d',DPL,DAL,~up)):
    first=np.full(N,-1)
    for k in range(1,15):
        m=(first<0)&(PL[:,k]<=1); first[m]=k
    f=first>0; rows.append(pd.DataFrame({'mon':mon[f],'k':first[f],'w':win[f],'ask':AL[R[f],first[f]]<=1,'day':day[f]}))
t=pd.concat(rows); t['open']=t.k<=2
print('all prints at 1c or less, by month: fills, wins, cents a fill'); g=t.groupby('mon').w.agg(['size','sum']); g['c']=(g['sum']*100/g['size']-1).round(2); print(g.T.to_string())
print('\nfirst two minutes only (freak prints at the open), by month:'); print(t[t.open].groupby('mon').w.agg(['size','sum']).T.to_string())
x=t[~t.open]; print('\nwithout the first two minutes: fills %d, won %.2f%%, cents a fill %+.2f' % (len(x), x.w.mean()*100, x.w.mean()*100-1))
for nm,q in (('ask also at 1c',x[x.ask]),('ask above 1c',x[~x.ask])): print('  ',nm,len(q),'won %.2f%%'%(q.w.mean()*100))
last=t[t.mon>='2026-10']; print('\nOct-Dec 2026: fills %d, won %.2f%% ; without first two minutes %d, won %.2f%% ; ask above 1c only %d won %.2f%%' % (len(last), last.w.mean()*100, (~last.open).sum(), last[~last.open].w.mean()*100, ((~last.open)&(~last.ask)).sum(), last[(~last.open)&(~last.ask)].w.mean()*100))
