# Part 3: did the market change? Bets of the rule, live period against the year before, side by side. Minute record at the mark for both.
import sys,warnings; warnings.filterwarnings('ignore'); sys.path.insert(0,'/home/claude/audit'); from core import *
A=bets(); A['spread']=(A.u2+A.d2-100).round(1); A['p1']=np.where(A.side,A.u1,A.d1); A['em']=A.p-A.p1; A['flow']=np.where(A.side,A.bu,A.bd)/(A.bu+A.bd); A['trw']=np.where(A.side,A.tr1h,-A.tr1h); A['cont']=A.prevup==A.side
L=A[A.live]; B=A[~A.live]; W=F[F.o>=T0]; WB=F[F.o<T0]
print('bets per 100 windows: live %.1f (%d of %d), year %.1f (%d of %d)'%(100*len(L)/len(W),len(L),len(W),100*len(B)/len(WB),len(B),len(WB)))
def share(col,vals,fmt=str):
    print(f'  {col}:'); 
    for v in vals:
        a,b=L[L[col]==v],B[B[col]==v]; print(f'     {fmt(v):>8s}  live {len(a):3d} ({len(a)/len(L):5.1%}) won {int(a.w.sum()):3d} {a.w.mean() if len(a) else float("nan"):6.1%} {a.r.mean() if len(a) else float("nan"):+6.1f} | year {len(b):4d} ({len(b)/len(B):5.1%}) won {b.w.mean():6.1%} {b.r.mean():+5.1f} ± {ci(b):.1f}')
share('p',[51,52,53,54,55],lambda v:f'{v:.0f}c'); share('spread',[1,2,3],lambda v:f'gap {v:.0f}c')
def cmp(nm,col,fmt='%.1f'):
    a,b=L[col].dropna(),B[col].dropna(); from math import sqrt
    # two-sample KS by hand
    xs=np.sort(np.r_[a,b]); ks=np.max(np.abs(np.searchsorted(np.sort(a),xs,side='right')/len(a)-np.searchsorted(np.sort(b),xs,side='right')/len(b))); en=sqrt(len(a)*len(b)/(len(a)+len(b))); lam=(en+.12+.11/en)*ks; pk=min(1,2*sum((-1)**(j-1)*math.exp(-2*lam*lam*j*j) for j in range(1,100)))
    print(f'  {nm:46s} live median {fmt%a.median():>8s} (25-75%: {fmt%a.quantile(.25)} to {fmt%a.quantile(.75)}) | year {fmt%b.median():>8s} ({fmt%b.quantile(.25)} to {fmt%b.quantile(.75)}) | same shape? p={pk:.2f}')
print('How the bets look, then and now'); cmp('typical 15-min move, hour before (basis points)','vol1h'); cmp('this window\'s own move, size (bp)','ret'); L_=L.assign(a=L.ret.abs()); 
for nm,col in(('favorite\'s price a minute earlier (cents)','p1'),('change in its price during minute 2','em'),('share of minute-2 buying on the favorite','flow'),('hour\'s trend in the favorite\'s direction (bp)','trw'),('contracts traded in the window','vol')): cmp(nm,col,'%.2f' if col=='flow' else '%.0f' if col=='vol' else '%.1f')
print('  |own move| median: live %.1f year %.1f; all windows (not just bets) vol1h median: live %.2f, year %.2f, Dec 1-22 %.2f, last Dec 22-Jan 1 %.2f'%(L.ret.abs().median(),B.ret.abs().median(),W.vol1h.median(),WB.vol1h.median(),F[(F.o>=T0-22*86400)&(F.o<T0)].vol1h.median(),F[(F.day>='2025-12-22')&(F.day<='2026-01-01')].vol1h.median()))
hb=[(0,6),(6,12),(12,18),(18,24)]; print('  time of day (New York):'); 
for lo,hi in hb:
    a,b=L[(L.hour>=lo)&(L.hour<hi)],B[(B.hour>=lo)&(B.hour<hi)]; print(f'     {lo:02d}-{hi:02d}h  live {len(a):3d} ({len(a)/len(L):5.1%}) won {int(a.w.sum()):3d} {a.w.mean():6.1%} {a.r.mean():+6.1f} | year {len(b):4d} ({len(b)/len(B):5.1%}) won {b.w.mean():6.1%} {b.r.mean():+5.1f} ± {ci(b):.1f}')
print('  day of week:'); 
for d,nm in enumerate('Mon Tue Wed Thu Fri Sat Sun'.split()):
    a,b=L[L.dow==d],B[B.dow==d]; print(f'     {nm}  live {len(a):3d} won {int(a.w.sum()):3d} {a.w.mean():6.1%} {a.r.mean():+6.1f} | year {len(b):4d} won {b.w.mean():6.1%} {b.r.mean():+5.1f} ± {ci(b):.1f}')
print('BY MONTH (minute record at the mark, one contract, whole-cent fee)'); eq=0
for m,g in A.groupby('month'):
    eq+=g.r.sum(); print(f'     {m}  {len(g):4d} bets {int(g.w.sum()):4d} won {g.w.mean():6.1%}  {g.r.mean():+6.2f} ± {ci(g):4.1f}   running total {eq:+8.0f}c')
g=A[(A.day>='2026-12-01')&(A.o<T0)]; print('     Dec 1-22, 2026 before the board:',row('',g)); g=A[(A.day>='2025-12-22')&(A.day<='2026-01-01')]; print('     same dates a year ago (Dec 22, 2025 to Jan 1, 2026):',row('',g))
# break point: best recent start, and luck bar
r=A.sort_values('o').r.values; n=len(r); o=A.sort_values('o').o.values
def scan(r):
    c=np.r_[0,r.cumsum()]; N=np.arange(100,3001,10); m=len(r); rec=(c[m]-c[m-N])/N; old=c[m-N]/(m-N); z=(rec-old)/(r.std()*np.sqrt(1/N+1/(m-N))); j=z.argmax(); return z[j],N[j],rec[j],old[j]
z,N,rec,old=scan(r); rng=np.random.default_rng(6); pr=(A.sort_values('o').p.values+cent(A.sort_values('o').p.values)); q=(pr+r.mean())/100; sim=[scan(np.where(rng.random(n)<q,100,0)-pr)[0] for _ in range(3000)]
print(f'BREAK POINT: the best-looking recent start is the last {N} bets, from {pd.to_datetime(o[n-N]-18000,unit="s")}: {rec:+.2f} against {old:+.2f} before (z {z:.2f}). A year of pure luck shows a break this strong in {np.mean(np.array(sim)>=z):.1%} of tries')
# any break anywhere (not just at the end): largest two-sided split
c=np.r_[0,r.cumsum()]; k=np.arange(300,n-99); zz=((c[n]-c[k])/(n-k)-c[k]/k)/(r.std()*np.sqrt(1/k+1/(n-k))); j=np.abs(zz).argmax(); print(f'   strongest split anywhere: at {pd.to_datetime(o[k[j]]-18000,unit="s")}: after {(c[n]-c[k[j]])/(n-k[j]):+.2f} ({n-k[j]} bets), before {c[k[j]]/k[j]:+.2f}; z {zz[j]:+.2f}')
A.to_pickle('A.pkl')
