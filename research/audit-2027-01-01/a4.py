# Streaks: are the runs of wins longer or fewer than independent bets would give?
import sys; sys.path.insert(0,'/home/claude/audit'); from core import *
rng=np.random.default_rng(11)
def runs(w):
    w=np.asarray(w,bool); ch=np.flatnonzero(np.diff(w))+1; b=np.r_[0,ch,len(w)]; L=np.diff(b); v=w[b[:-1]]; return L,v
def longest(w,val=True): L,v=runs(w); return int(L[v==val].max()) if (v==val).any() else 0
def test(nm,w,p=None,sims=20000):
    w=np.asarray(w,bool); n=len(w); W=int(w.sum()); Lz=n-W; L,v=runs(w); R=len(L); ER=1+2*W*Lz/n; VR=2*W*Lz*(2*W*Lz-n)/(n*n*(n-1)); z=(R-ER)/math.sqrt(VR)
    ph=W/n; sim=rng.random((sims,n))<(ph if p is None else np.asarray(p)[None,:]); lw=np.array([longest(x) for x in sim]); ll=np.array([longest(x,False) for x in sim]); n5=np.array([(lambda a:((a[0][a[1]])>=5).sum())(runs(x)) for x in sim[:4000]])
    ow,ol=longest(w),longest(w,False); o5=int((L[v]>=5).sum())
    print(f'{nm}: {n} bets, {W} won ({ph:.1%}) | runs observed {R}, expected {ER:.1f} ± {math.sqrt(VR):.1f}, z {z:+.2f} (fewer runs than expected = streakier)')
    print(f'    longest winning run {ow}; coin flips at this win rate give {lw.mean():.1f} on average, {ow} or longer in {np.mean(lw>=ow):.0%} | longest losing run {ol}; expected {ll.mean():.1f}, that long or longer in {np.mean(ll>=ol):.0%} | winning runs of 5+: {o5}, expected {n5.mean():.1f}, that many or more in {np.mean(n5>=o5):.0%}')
    x=w-w.mean(); ac=[float((x[k:]*x[:-k]).sum()/(x*x).sum()) for k in(1,2,3)]; print('    win after win/after loss, bets 1,2,3 back: '+' | '.join(f'lag {k}: after a win {w[k:][w[:-k]].sum()}/{w[:-k].sum()} = {w[k:][w[:-k]].mean():.1%}, after a loss {w[k:][~w[:-k]].sum()}/{(~w[:-k]).sum()} = {w[k:][~w[:-k]].mean():.1%}, corr {ac[k-1]:+.3f} ± {1.96/math.sqrt(n-k):.3f}' for k in(1,2,3)))
    print('    every run, in order (W wins, L losses):',' '.join(('W' if a else 'L')+str(b) for b,a in zip(L,v)))
A=bets(); L=A[A.live].sort_values('o'); B=A[~A.live].sort_values('o')
test('LIVE, Kalshi minute record at the mark',L.w.values)
h=pd.read_pickle('hybrid.pkl').sort_values('o'); test('LIVE, rule run properly (board read on time, minute record where late)',h.w.values)
s=pd.read_pickle('joined.pkl'); b=s[s.bbet].sort_values('o'); test('LIVE, board as logged',b.bw.values)
f=L[L.o>=FWD]; print('forward record A at the mark',len(f),int(f.w.sum())); fb=b[b.o>=FWD]; test('LIVE, forward record A as logged (since Dec 30, 2:30 PM ET)',fb.bw.values,sims=20000)
print(); w=B.w.values; n=len(w); x=w-w.mean(); print('YEAR BEFORE',n,'bets: corr of a win with the win 1,2,3 bets earlier:',[f'{(x[k:]*x[:-k]).sum()/(x*x).sum():+.4f}' for k in(1,2,3)],'± %.4f'%(1.96/math.sqrt(n)))
for k in(1,2,3): print(f'    lag {k}: after a win {w[k:][w[:-k]].sum()}/{w[:-k].sum()} = {w[k:][w[:-k]].mean():.2%} | after a loss {w[k:][~w[:-k]].sum()}/{(~w[:-k]).sum()} = {w[k:][~w[:-k]].mean():.2%}')
adj=(B.o.values[1:]-B.o.values[:-1])==900; print('    next window is also a bet',adj.sum(),': after a win',w[1:][adj&w[:-1]].mean().round(4),int((adj&w[:-1]).sum()),'after a loss',w[1:][adj&~w[:-1]].mean().round(4),int((adj&~w[:-1]).sum()))
Lr,v=runs(w); R=len(Lr); W=w.sum(); Lz=n-W; ER=1+2*W*Lz/n; VR=2*W*Lz*(2*W*Lz-n)/(n*n*(n-1)); print('    runs observed',R,'expected',round(ER,1),'z',round((R-ER)/math.sqrt(VR),2),'| longest winning run in the year',Lr[v].max(),'longest losing',Lr[~v].max())
# profit streakiness: does a good stretch predict the next stretch? blocks of 20 bets through the year
r=B.r.values; k=20; m=len(r)//k; bl=r[:m*k].reshape(m,k).mean(1); c=np.corrcoef(bl[:-1],bl[1:])[0,1]; print(f'    blocks of 20 bets ({m}): does one block predict the next? corr {c:+.3f} ± {1.96/math.sqrt(m):.3f}; after a block above +10c ({(bl[:-1]>10).sum()}), the next averages {bl[1:][bl[:-1]>10].mean():+.2f}; after any block {bl.mean():+.2f}')
# in the year: how often a stretch of this many bets looked this good
for nm,nb,m_ in(('minute record',len(L),L.r.mean()),('rule run properly',185,5.57),('board on time',170,7.96),('board as logged',189,9.00)):
    c=np.r_[0,r.cumsum()]; roll=(c[nb:]-c[:-nb])/nb; good=roll>=m_; starts=np.flatnonzero(good); sep=int((np.diff(starts)>nb).sum()+1) if len(starts) else 0; print(f'    year: stretches of {nb} bets averaging {m_:+.2f} or more: {good.mean():.2%} of all stretches, {sep} separate non-overlapping times; best ever {roll.max():+.2f}')
