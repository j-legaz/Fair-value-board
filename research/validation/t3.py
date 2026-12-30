import sys; sys.path.insert(0,'/home/claude/kal'); from eng import *
b=pd.read_pickle('/home/claude/study/bs.pkl'); b=b[b.index>=1790000000]; a0=int(b.index[0])+60; n=int(b.index[-1])+60-a0+1; arr=np.full(n,np.nan); arr[(b.index.values+60-a0)]=b.c.values; P=pd.Series(arr,index=np.arange(a0,a0+n)); mc=pd.Series(b.c.values,index=b.index.values+60)
w=M[(M.o>=pd.Timestamp('2026-11-25').timestamp())&(M.c<=b.index[-1])]; pre={int(t)+60:v for t,v in b.avg.items()}
d=run(P,mc,w,pre=pre); d['day']=(d.o-18000)//86400; d.to_pickle('Dbs.pkl')
def tab(d,nm):
    print('\n',nm,len(d),'median BTC',round(d.target.median()),'days',d.day.nunique())
    for m in(0,3,5):
        for L in(4,0): x,ix=bets(d,f'p120_{L}',m=m); print(f'   {m}c+ lag{L}: {st(x,d.day.loc[ix].values)}',end=' |')
        print()
    x,ix=bets(d,'p300_4',s=300,m=3); print('   3c at 5 min',st(x,d.day.loc[ix].values))
    for cap in(100,60,58,55,52): x,ix=bets(d,None,fav=True,cap=cap); print(f'   favorite up to {cap}: {st(x,d.day.loc[ix].values)}  won {np.mean(x>0):.1%}')
    ok=d[d.p120_4.notna()&d.up120.notna()]; k=(ok.up120+100-ok.dn120)/200; y=ok.y.astype(float); print('   error: board lag4 %.4f fresh %.4f Kalshi %.4f (%d)'%(((ok.p120_4-y)**2).mean(),((ok.p120_0-y)**2).mean(),((k-y)**2).mean(),len(ok)))
c1=pd.Timestamp('2026-12-04T05:00').timestamp()
tab(d[(d.o>=c1)&(d.o<1797989400)],'Dec 4 to Dec 22 before the board, minute prices (Bitstamp)'); tab(d[d.o<c1],'Nov 25 to Dec 3 (~$60k)')
T=pd.read_pickle('D.pkl'); s=set(T[T.p120_4.notna()].o); tab(d[(d.o>=c1)&(d.o<1797989400)&d.o.isin(s)],'same windows as the second-level test'); tab(d[(d.o>=c1)&(d.o<1797989400)&~d.o.isin(s)],'the other December windows (no second-level prices)')
m=d.merge(T[['o','p120_4']].rename(columns={'p120_4':'q'}),on='o'); print('minute vs second-level forecast gap',(m.p120_4-m.q).abs().mean().round(4))
