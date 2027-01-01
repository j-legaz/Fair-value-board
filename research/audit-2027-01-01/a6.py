# Is the recent improvement a market-wide change (every favorite, every minute) or only this one rule?
import sys,warnings; warnings.filterwarnings('ignore'); sys.path.insert(0,'/home/claude/audit'); from core import *
per=lambda b:{'before Nov':b[b.month<'2026-11'],'Nov 1-Dec 22':b[(b.month>='2026-11')&(b.o<T0)],'live':b[b.live]}
def show(nm,b):
    P=per(b); print(f'  {nm:26s}'+' | '.join(f'{k}: {len(q):5d} bets {q.w.mean():5.1%} {q.r.mean():+5.1f} ± {ci(q):3.1f}' for k,q in P.items()))
print('Favorite at 2 minutes, by price band'); 
for lo,hi in((50,55),(55,60),(60,70),(70,80),(80,99),(50,99)): show(f'{lo+1}-{hi}c',bets(lo=lo,hi=hi))
print('Favorite up to 55c at other minutes'); 
for m in(1,2,3,4,5,6,8,10): show(f'minute {m}',bets(m=m))
print('Favorite 51-60c at 2 minutes and at every minute 1-8 pooled')
show('51-60c, minute 2',bets(lo=50,hi=60)); allm=pd.concat([bets(m=m) for m in range(1,9)]); show('up to 55c, minutes 1-8',allm)
print('Underdog at 2 minutes (the other side of the same windows), up to 55c favorite:')
b=bets(); b2=b.copy(); b2['p']=np.minimum(b.u2,b.d2); b2['w']=~b.w; b2['r']=np.where(b2.w,100,0)-b2.p-cent(b2.p); show('underdog 46-50c',b2)
print('Week by week since October (rule at the mark):'); A=bets(); A['wk']=pd.to_datetime(A.o-18000,unit='s').dt.to_period('W-SUN').astype(str)
for w,g in A[A.month>='2026-10'].groupby('wk'): print(f'     {w}  {len(g):4d} bets {int(g.w.sum()):4d} won {g.w.mean():6.1%} {g.r.mean():+6.1f} ± {ci(g):4.1f}')
# how much of any improvement is the spread? cost of crossing
F['sp']=F.u2+F.d2-100; print('average gap between the two asking prices at 2 min (all windows):',{k:round(v,2) for k,v in F.groupby(np.where(F.month<'2026-11','before Nov',np.where(F.o<T0,'Nov 1-Dec 22','live'))).sp.mean().items()})
