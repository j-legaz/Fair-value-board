import sys,warnings; warnings.filterwarnings('ignore'); sys.path.insert(0,'/home/claude/audit'); from core import *
# selection across the scorecard's own grid: limits x minutes, through the year, in stretches as long as the live period
W=F[F.o<T0].reset_index(drop=True); n=912; cells={}
for m in(2,5,7,10):
    for hi in(52,53,54,55,56,57,58,60,65):
        c=bets(m=m,hi=hi,df=W); cells[(m,hi)]=(c.o.values,np.r_[0,c.r.values.cumsum()])
res=[]
for s in range(0,len(W)-n,48):
    a,b=W.o[s],W.o[s+n-1]; v={}
    for k,(o,c) in cells.items():
        i,j=np.searchsorted(o,a),np.searchsorted(o,b,side='right')
        if j-i>=30: v[k]=(c[j]-c[i])/(j-i)
    res.append((max(v.values()),max(x for k,x in v.items() if k[0]==2),v.get((2,55),np.nan)))
R=np.array(res); print(f'{len(R)} stretches of 912 windows. Best cell of the scorecard grid (9 limits x 4 minutes, 30+ bets): median {np.median(R[:,0]):+.2f}; reached +3.69 in {np.mean(R[:,0]>=3.69):.0%}, +5.57 in {np.mean(R[:,0]>=5.57):.0%}, +9.0 in {np.mean(R[:,0]>=9.0):.0%} | best limit at 2 minutes only: median {np.median(R[:,1]):+.2f}; +3.69 in {np.mean(R[:,1]>=3.69):.0%}, +5.57 in {np.mean(R[:,1]>=5.57):.0%}, +9.0 in {np.mean(R[:,1]>=9.0):.1%} | the 55c/2-minute cell itself: +3.69 in {np.nanmean(R[:,2]>=3.69):.1%}')
# live: the same grid by the minute record
print('live period, same grid by the minute record (cents a bet, bets):')
for m in(2,5,7,10): print('   minute',m,' '.join(f'{hi}c:{(lambda q:f"{q.r.mean():+.1f}({len(q)})")(bets(m=m,hi=hi).query("live"))}' for hi in(52,53,54,55,56,57,58,60,65)))
# early move in Bitcoin itself at the 2-minute look: board rows to Dec 30 only (spot and target were saved)
s=pd.read_pickle('joined.pkl'); k=s[s.kbet&(s.lag<10)&s.spot.notna()].copy(); k['mv']=(k.spot-k.target)/k.target*1e4*np.where(k.kside=='up',1,-1); q=k.mv.quantile([1/3,2/3]).values
print('EARLY MOVE in Bitcoin toward the favorite at the look (on-time board rows to Dec 30, bets at the mark):',len(k),'thirds at',q.round(2),'bp')
for nm,g in(('smallest or against',k[k.mv<=q[0]]),('middle',k[(k.mv>q[0])&(k.mv<=q[1])]),('largest',k[k.mv>q[1]])): print(f'     {nm:22s} {len(g):3d} bets {int(g.kw.sum()):3d} won {g.kw.mean():.1%} {g.kr.mean():+.1f}')
# depth at entry: board bets, winners vs losers
b=s[s.bbet&(s.lag<10)].copy(); b['size']=np.where(b.bside=='up',b.upSize,b.downSize); print('contracts for sale at the logged ask, on-time bets: winners median',b[b.bw]['size'].median().round(0),'losers',b[~b.bw]['size'].median().round(0)); q=b['size'].quantile([1/3,2/3]).values
for nm,g in(('thin',b[b['size']<=q[0]]),('middle',b[(b['size']>q[0])&(b['size']<=q[1])]),('deep',b[b['size']>q[1]])): print(f'     {nm:8s} {len(g):3d} bets {int(g.bw.sum()):3d} won {g.bw.mean():.1%} {g.br.mean():+.1f}')
