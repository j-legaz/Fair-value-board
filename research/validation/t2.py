import sys; sys.path.insert(0,'/home/claude/kal'); from eng import *
D=pd.read_pickle('D.pkl'); LIVE=1797985800
D['day']=(D.o-18000)//86400; pre=D[(D.set.isin(['dec1','dec2']))&(D.o<1797989400)]; liv=D[D.o>=1797989400]
print('pre-live December: windows',len(pre),'BTC median',pre.target.median(),pre.target.min(),pre.target.max(),pd.to_datetime(pre.o.min(),unit='s'),pd.to_datetime(pre.o.max(),unit='s'),'days',pre.day.nunique())
def tab(d,nm):
    print('\n',nm,len(d))
    for m in(0,1,2,3,4,5,7):
        for L in(4,0):
            x,ix=bets(d,f'p120_{L}',m=m); print(f'   {m}c+ lag{L}: {st(x,d.day.loc[ix].values)}',end=' |')
        print()
    for s in(300,420,600):
        x,ix=bets(d,f'p{s}_4',s=s,m=3); print(f'   3c at {s//60} min: {st(x,d.day.loc[ix].values)}')
    for cap in(100,60,58,55,52): x,ix=bets(d,None,fav=True,cap=cap); print(f'   favorite up to {cap}: {st(x,d.day.loc[ix].values)}  won {np.mean(x>0):.1%}')
    ok=d[d.p120_4.notna()&d.up120.notna()]; k=(ok.up120+100-ok.dn120)/200; y=ok.y.astype(float); print('   forecast error: board lag4 %.4f, fresh %.4f, Kalshi %.4f (%d)'%(((ok.p120_4-y)**2).mean(),((ok.p120_0-y)**2).mean(),((k-y)**2).mean(),len(ok)))
tab(pre,'PRE-LIVE DECEMBER ~$46k'); tab(liv,'LIVE DAYS rebuilt')
