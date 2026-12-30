import sys; sys.path.insert(0,'/home/claude/kal'); from eng import *
D=pd.read_pickle('D.pkl'); L=[120,300,420,600]
for i,(tk,o) in enumerate(zip(D.tk,D.o)):
    if D.up120.isna().iat[i] and tk in C:
        for s in L: D.at[i,f'up{s}'],D.at[i,f'dn{s}']=cand(tk,o,s)
D['day']=(D.o-18000)//86400; D.to_pickle('D2.pkl')
sets=[('Sep 1 to Oct 30 (~$82k), second-level',D.o<1794000000),('Dec 7-8 and 12-22 (~$46k), second-level',(D.o>1794000000)&(D.o<1797989400)),('live days Dec 22-29, rebuilt',D.o>=1797989400)]
for nm,k in sets:
    t=D[k&D.up120.notna()&D.p120_4.notna()]; print('\n',nm,'windows',len(t),'BTC median',round(t.target.median()),'days',t.day.nunique()); h=t.o.median()
    for m in(0,3,5):
        for La in(4,0): x,ix=bets(t,f'p120_{La}',m=m); print(f'   {m}c+ lag{La} {st(x,t.day.loc[ix].values)}',end=' |')
        x,ix=bets(t,'p120_4',m=m); hh=t.o.loc[ix].values<h; print(' halves %.1f %.1f'%(x[hh].mean(),x[~hh].mean()))
    x,ix=bets(t,'p300_4',s=300,m=3); print('   3c at 5 min',st(x,t.day.loc[ix].values))
    for cap in(100,60,58,55,52): x,ix=bets(t,None,fav=True,cap=cap); print(f'   favorite up to {cap} {st(x,t.day.loc[ix].values)} won {np.mean(x>0):.1%}')
    kk=(t.up120+100-t.dn120)/200; y=t.y.astype(float); print('   error board %.4f fresh %.4f Kalshi %.4f'%(((t.p120_4-y)**2).mean(),((t.p120_0-y)**2).mean(),((kk-y)**2).mean()))
