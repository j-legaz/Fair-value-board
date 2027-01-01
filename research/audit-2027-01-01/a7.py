import sys,warnings; warnings.filterwarnings('ignore'); sys.path.insert(0,'/home/claude/audit'); from core import *
A=pd.read_pickle('A.pkl'); A['atr']=A.tr1h.abs(); B=A[~A.live]; q=B.atr.quantile([1/3,2/3]).values; h=B.o<B.o.median()
print('trend-strength thirds in each half of the year:',[(nm,[f'{g[(g.atr>lo)&(g.atr<=hi)].r.mean():+.1f} ({((g.atr>lo)&(g.atr<=hi)).sum()})' for lo,hi in((-1,q[0]),(q[0],q[1]),(q[1],1e9))]) for nm,g in(('first half',B[h]),('second half',B[~h]))])
# selection: the best-looking minute in a stretch as long as the live period, through the year
W=F[F.o<T0].reset_index(drop=True); n=912; res=[]; cols={m:bets(m=m,df=W)[['o','r']] for m in range(1,11)}
idx={m:(c.o.values,np.r_[0,c.r.values.cumsum()]) for m,c in cols.items()}
for s in range(0,len(W)-n,48):
    a,b=W.o[s],W.o[s+n-1]; best=-99; m2=np.nan; pos=0
    for m,(o,c) in idx.items():
        i,j=np.searchsorted(o,a),np.searchsorted(o,b,side='right')
        if j-i>=30:
            v=(c[j]-c[i])/(j-i); best=max(best,v); pos+=v>0
            if m==2: m2=v
    res.append((best,m2,pos))
R=np.array(res); print(f'stretches of 912 windows through the year: {len(R)} | the 2-minute rule alone reached +3.69 in {np.mean(R[:,1]>=3.69):.1%} | the BEST of minutes 1-10 reached +3.69 in {np.mean(R[:,0]>=3.69):.1%}, +5.57 in {np.mean(R[:,0]>=5.57):.1%}, +5.9 in {np.mean(R[:,0]>=5.9):.1%} | median best minute {np.median(R[:,0]):+.2f}')
# record A: where it stands and what it needs
s=pd.read_pickle('joined.pkl'); b=s[s.bbet&(s.o>=FWD)].sort_values('o'); k=s[s.kbet&(s.o>=FWD)]
print('RECORD A as logged:',len(b),'bets',int(b.bw.sum()),'won, total',b.br.sum(),'avg %+.2f ± %.1f'%(b.br.mean(),1.96*b.br.std(ddof=1)/math.sqrt(len(b))),'| by the minute record:',len(k),int(k.kw.sum()),'avg %+.2f'%k.kr.mean())
f36=b[b.close<=1798813440000]; print('  check against the board\'s own report at 14:24Z (36 bets, 24 won, +426c):',len(f36),int(f36.bw.sum()),f36.br.sum())
cost=(pd.read_pickle('A.pkl').query('~live').p+2).mean(); n=300
for Wn in range(160,190):
    m=100*Wn/n-cost; sd=100*math.sqrt(Wn/n*(1-Wn/n)); rg=1.96*sd/math.sqrt(n)
    if Wn in(165,166,181,182,183): print(f'  {Wn} wins of 300: average {m:+.2f}, range ± {rg:.2f} ->','PASS' if m>rg else ('DEAD (at or below zero)' if m<=0 else 'not proven'))
print('  average cost with fee',round(cost,2),'| so far',int(b.bw.sum()),'of',len(b),'-> of the remaining',300-len(b),': pass needs about',182-int(b.bw.sum()),'wins (%.1f%%), dead at'%(100*(182-b.bw.sum())/(300-len(b))),165-int(b.bw.sum()),'or fewer (%.1f%%)'%(100*(165-b.bw.sum())/(300-len(b))))
from math import erf,sqrt
Phi=lambda z:0.5*(1+erf(z/sqrt(2))); se300=49.6/sqrt(300)
for mu in(-2.6,0,3.7,5.6,8):
    print(f'  if the true edge is {mu:+.1f}c: pass {1-Phi((5.55-mu)/se300):.0%}, dead {Phi((0-mu)/se300):.0%}, not proven {Phi((5.55-mu)/se300)-Phi((0-mu)/se300):.0%}')
print('  bets needed to confirm a true +3.7c with 80%% power: %d (about %d days at 19 a day); a true +5.6c: %d'%(((1.96+.84)*49.6/3.7)**2,((1.96+.84)*49.6/3.7)**2/19.3,((1.96+.84)*49.6/5.6)**2))
# shrinkage: what a year of history says about the true edge of a stretch that looked like this
for nm,obs,nb in(('minute record',3.69,186),('rule run properly',5.57,185)):
    for tau in(0.44,1.0,2.0): se2=(49.6**2)/nb; print(f'  {nm}: if the true edge wanders by {tau}c between stretches, best estimate now {-2.62+tau*tau/(tau*tau+se2)*(obs+2.62):+.2f}c')
