# last summer rebuilt from Kalshi's own records: targets, results, quotes. Bitcoin: Bitstamp minute closes (1:1 with the board's replica)
import sys; sys.path.insert(0,'/home/claude/kal'); from eng import *
b=pd.read_pickle('/home/claude/study/bs.pkl'); b=b[(b.index>=1781300000)&(b.index<1788500000)]; a0=int(b.index[0])+60; n=int(b.index[-1])+60-a0+1; arr=np.full(n,np.nan); arr[(b.index.values+60-a0)]=b.c.values; P=pd.Series(arr,index=np.arange(a0,a0+n)); mc=pd.Series(b.c.values,index=b.index.values+60); mc=mc[~mc.index.duplicated()]
w=M[(M.o>=pd.Timestamp('2026-06-15').timestamp())&(M.c<=pd.Timestamp('2026-09-04').timestamp())]; pre={int(t)+60:v for t,v in b.avg.items()}
d=run(P,mc,w,pre=pre); d['day']=(d.o-18000)//86400; d.to_pickle('Dsum.pkl'); d=d[d.up120.notna()]; print('summer windows',len(d),'BTC',round(d.target.min()),round(d.target.median()),round(d.target.max()))
half=d.o.median(); 
for nm,k in(('all',d.o>0),('to Aug 20',d.o<1787198400),('first half',d.o<half),('second half',d.o>=half)):
    t=d[k]; print(nm,len(t)); 
    for m in(0,3,5): 
        for L in(4,0): x,ix=bets(t,f'p120_{L}',m=m); print(f'   {m}c+ lag{L} {st(x,t.day.loc[ix].values)}',end=' |')
        print()
    x,ix=bets(t,'p300_4',s=300,m=3); print('   3c at 5 min',st(x,t.day.loc[ix].values)); 
    for cap in(100,60,58,55,52): x,ix=bets(t,None,fav=True,cap=cap); print(f'   favorite up to {cap} {st(x,t.day.loc[ix].values)} won {np.mean(x>0):.1%}')
ok=d[d.p120_4.notna()]; k=(ok.up120+100-ok.dn120)/200; y=ok.y.astype(float); print('error board %.4f Kalshi %.4f n %d'%(((ok.p120_4-y)**2).mean(),((k-y)**2).mean(),len(ok)))
