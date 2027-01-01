# Breakdowns and mechanism tests. Minute record at the mark, live period against the year before. Counts behind every rate.
import sys,warnings; warnings.filterwarnings('ignore'); sys.path.insert(0,'/home/claude/audit'); from core import *
A=pd.read_pickle('A.pkl'); L=A[A.live]; B=A[~A.live]
def two(nm,groups,pool=None):
    print(nm); out=[]
    for g,(a,b) in groups.items():
        print(f'     {g:34s} live {len(a):3d} won {int(a.w.sum()):3d} {a.w.mean() if len(a) else float("nan"):6.1%} {a.r.mean() if len(a) else float("nan"):+6.1f} | year {len(b):4d} won {int(b.w.sum()):4d} {b.w.mean():6.1%} {b.r.mean():+5.1f} ± {ci(b):.1f}'); out.append((len(a),a.w.sum(),a.r.sum(),len(b),b.r.mean(),se(b)))
    # does the live record differ across the groups more than luck? chi-square on wins against each bet's own break-even
    n=np.array([x[0] for x in out]); w=np.array([x[1] for x in out]); k=n>0; p=w.sum()/n.sum(); chi=(((w[k]-n[k]*p)**2)/(n[k]*p*(1-p))).sum(); df=k.sum()-1
    from math import gamma
    def chi2sf(x,df,N=200000):
        rng=np.random.default_rng(1); return float(np.mean(rng.chisquare(df,N)>=x))
    yb=np.array([x[4] for x in out]); ys=np.array([x[5] for x in out]); ychi=(((yb-np.average(yb,weights=1/ys**2))/ys)**2).sum()
    print(f'       live: groups differ? chi-square {chi:.1f} on {df} df, p={chi2sf(chi,df):.2f} | year: chi-square {ychi:.1f} on {df} df, p={chi2sf(ychi,df):.2f}')
def split(col,cuts,names):
    g={}; 
    for i,nm in enumerate(names):
        lo=cuts[i-1] if i>0 else -np.inf; hi=cuts[i] if i<len(cuts) else np.inf; g[nm]=(L[(L[col]>lo)&(L[col]<=hi)],B[(B[col]>lo)&(B[col]<=hi)])
    return g
q=B.vol1h.quantile([1/3,2/3]).values; two(f'VOLATILITY before the bet (typical 15-min move over the hour before; thirds of the year: up to {q[0]:.1f}bp, to {q[1]:.1f}bp, above)',split('vol1h',q,['calm','middle','jumpy']))
A['atr']=A.tr1h.abs(); L=A[A.live]; B=A[~A.live]; q=B.atr.quantile([1/3,2/3]).values; two(f'TREND STRENGTH (size of the hour\'s move before the bet; thirds: {q[0]:.0f}bp, {q[1]:.0f}bp)',split('atr',q,['flat hour','middle','strong hour']))
two('TREND DIRECTION',{'favorite with the hour\'s trend':(L[L.trw>0],B[B.trw>0]),'favorite against it':(L[L.trw<0],B[B.trw<0])})
two('LAST WINDOW',{'favorite = last window\'s direction':(L[L.cont==True],B[B.cont==True]),'favorite = the reverse':(L[L.cont==False],B[B.cont==False])})
two('PRICE BAND',{'51 to 52c':(L[L.p<=52],B[B.p<=52]),'53 to 55c':(L[L.p>52],B[B.p>52])})
two('TIME OF DAY (New York)',{f'{lo:02d}-{hi:02d}h':(L[(L.hour>=lo)&(L.hour<hi)],B[(B.hour>=lo)&(B.hour<hi)]) for lo,hi in((0,6),(6,12),(12,18),(18,24))})
two('DAY OF WEEK',{nm:(L[L.dow==d],B[B.dow==d]) for d,nm in enumerate('Mon Tue Wed Thu Fri Sat Sun'.split())})
two('WEEKEND',{'Mon-Fri':(L[L.dow<5],B[B.dow<5]),'Sat-Sun':(L[L.dow>=5],B[B.dow>=5])})
print('MECHANISM 1, underreaction to a fast early move. How the favorite got there during minute 2:')
two('   emergence',{'new favorite (other side led at 1 min)':(L[L.p1<=50],B[B.p1<=50]),'same favorite, price within 2c':(L[(L.p1>50)&(L.p1<=L.p+2)],B[(B.p1>50)&(B.p1<=B.p+2)]),'was a bigger favorite, fell back':(L[L.p1>L.p+2],B[B.p1>B.p+2])})
two('   speed of the move in minute 2',{'jumped 6c or more':(L[L.em>=6],B[B.em>=6]),'rose 1 to 5c':(L[(L.em>=1)&(L.em<6)],B[(B.em>=1)&(B.em<6)]),'flat or fell':(L[L.em<1],B[B.em<1])})
print('MECHANISM 2, favorites in general underpriced (reverse favorite-longshot). Favorite at 2 minutes by price band:')
g={}
for lo,hi in((50,55),(55,60),(60,70),(70,80),(80,90),(90,99)):
    b=bets(lo=lo,hi=hi); g[f'{lo+1} to {hi}c']=(b[b.live],b[~b.live])
two('   bands',g)
print('MECHANISM 3, retail flow. Who was buying during minute 2 (takers):')
two('   flow',{'most buying on the favorite (65%+)':(L[L.flow>=.65],B[B.flow>=.65]),'balanced':(L[(L.flow>.35)&(L.flow<.65)],B[(B.flow>.35)&(B.flow<.65)]),'most buying on the other side':(L[L.flow<=.35],B[B.flow<=.35])})
print('MECHANISM 4, fee and rounding: year with the whole-cent fee %.2f, with the exact fee %.2f; live %.2f / %.2f. Break-even win rate at 51..55c with a 2c fee: 53,54,55,56,57%%'%(B.r.mean(),(np.where(B.w,100,0)-B.p-exact(B.p)).mean(),L.r.mean(),(np.where(L.w,100,0)-L.p-exact(L.p)).mean()))
print('MECHANISM 5, a bigger market. Median contracts per window by month, and the rule by how busy the hour before was:'); F['pv']=pd.Series(F.vol.values,index=F.o.values).rolling(4).sum().shift(1).reindex(F.o.values).values
print('    ',{m:int(g.vol.median()/1000) for m,g in F.groupby('month')},'(thousands)')
A=A.merge(F[['o','pv']],on='o',how='left'); L=A[A.live]; B=A[~A.live]; q=B.pv.quantile([.2,.4,.6,.8]).values; two('   busy-ness of the hour before (fifths of the year)',split('pv',q,['quietest fifth','2nd','3rd','4th','busiest fifth']))
late=B[B.month>='2026-11']; early=B[B.month<'2026-11']; d=late.r.mean()-early.r.mean(); s_=math.hypot(se(late),se(early)); print(f'   Nov 1 to Dec 22 (before the board): {row("",late)} | before Nov: {early.r.mean():+.2f} ± {ci(early):.1f} ({len(early)}) | difference {d:+.2f}, z {d/s_:.2f}')
print('MECHANISM 6, holiday markets: same dates a year ago', row('',A[(A.day>='2025-12-22')&(A.day<='2026-01-01')]),'| Thanksgiving week 2026',row('',A[(A.day>='2026-11-23')&(A.day<='2026-11-29')]),'| July 1-7',row('',A[(A.day>='2026-07-01')&(A.day<='2026-07-07')]))
print('SHAPE BY MINUTE: the same rule (favorite up to 55c) at the end of each minute')
for m in range(1,14):
    b=bets(m=m); a,c=b[b.live],b[~b.live]; print(f'     minute {m:2d}: live {len(a):3d} won {int(a.w.sum()):3d} {a.w.mean():6.1%} {a.r.mean():+6.1f} ± {ci(a):4.1f} | year {len(c):4d} won {c.w.mean():6.1%} {c.r.mean():+5.1f} ± {ci(c):.1f}')
