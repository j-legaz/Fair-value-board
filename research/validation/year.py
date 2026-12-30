import sys; sys.path.insert(0,'/home/claude/kal'); from eng import *; import bid
def fav_tab(cap):
    R=[]
    for r in M.itertuples():
        if r.tk not in C or r.result not in('yes','no'): continue
        u,d=cand(r.tk,r.o,120)
        if not(0<u<100 and 0<d<100) or u==d or max(u,d)>cap: continue
        a=max(u,d); w=(u>d)==(r.result=='yes'); R.append((r.o,r.strike,a,w,(100 if w else 0)-a-fee(a)))
    T=pd.DataFrame(R,columns='o btc a w p'.split()); T['day']=(T.o-18000)//86400; return T[T.a+T.a.map(fee)<100]
have=sum(t in C for t in M.tk); print('windows with prices',have,pd.to_datetime(min(o for t,o in zip(M.tk,M.o) if t in C),unit='s'))
A=fav_tab(100); F=A[A.a<=55]; cut=1797989400
for nm,T in(('55c favorite',F),('any favorite',A)):
    print(nm,'before the board:',st(T.p[T.o<cut].values,T.day[T.o<cut].values),f'won {T.w[T.o<cut].mean():.1%}','| since',st(T.p[T.o>=cut].values,T.day[T.o>=cut].values))
    g=T.assign(mo=pd.to_datetime(T.o-18000,unit='s').dt.strftime('%Y-%m')).groupby('mo'); print('  by month: '+'; '.join(f'{k} {st(x.p.values)} BTC {x.btc.median()/1000:.0f}k' for k,x in g))
for lo,hi in((0,45),(45,52),(52,62),(62,70),(70,80),(80,200)):
    t=F[(F.btc>=lo*1000)&(F.btc<hi*1000)&(F.o<cut)]; 
    if len(t)>50: print(f'  55c favorite with Bitcoin at ${lo}-{hi}k, before the board: {st(t.p.values,t.day.values)}')
print('cutoffs before the board:',{c:st(A.p[(A.o<cut)&(A.a<=c)].values) for c in(52,55,58,60)})
q=F[F.o<cut].p.values; n=150; r=np.convolve(q,np.ones(n)/n,'valid'); print('stretches of 150 bets averaging +8.3 or better: %.2f%% of %d'%(100*np.mean(r>=8.27),len(r)),'best',r.max().round(1))
for off in(1,2):
    T=bid.table(55,off=off); t=T[T.o<cut]; f=t[t.fill]; u=t[~t.fill]; df=t.bid-t['take']; print(f'offers {off}c under, 55c favorite, before the board: orders {len(t)}, taken {t.fill.mean():.1%} (within 3 min {np.mean(t.ft<=300):.1%}) | paying {st(t["take"].values,t.day.values)} | taken offers {st(f.bid.values,f.day.values)} | not taken {len(u)}, won {u.won.mean():.1%} | per order {df.mean():+.2f} ± {1.96*df.std()/len(t)**.5:.2f}')
T=bid.table(100); T=T[T.o<cut]; f=T[T.fill]; u=T[~T.fill]; df=T.bid-T['take']; print(f'offers 1c under, any favorite: orders {len(T)}, taken {T.fill.mean():.1%} | paying {st(T["take"].values)} | taken {st(f.bid.values)} | not taken won {u.won.mean():.1%} | per order {df.mean():+.2f} ± {1.96*df.std()/len(T)**.5:.2f}')
