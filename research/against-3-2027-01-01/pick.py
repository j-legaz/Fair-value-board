import io,contextlib,itertools,pickle,warnings,numpy as np,pandas as pd; warnings.filterwarnings('ignore')
with contextlib.redirect_stdout(io.StringIO()): from old import X,ci as cio
from run import bet,ci; from data import T0,METALS
Ds=pickle.load(open('D.pkl','rb')); S=X.set_index('o').s
def more(X):
    o=X.o.values; g=lambda k:X.set_index('o').s.reindex(o-k).values; s=X.s.values; X=X.copy(); X['m1']=np.abs(s/g(900)-1)*100; X['m2']=np.abs(g(900)/g(1800)-1)*100; X['m3']=np.abs(g(1800)/g(2700)-1)*100; X['r3']=np.abs((s/g(2700)-1)*100)/X.vola; X['r1']=X.m1/X.vola; X['tr4']=(s/g(14400)-s/g(2700))*100; X['wk']=pd.to_datetime(X.o,unit='s',utc=True).dt.tz_convert('America/New_York').dt.dayofweek; return X
X=more(X)
def conds(D):
    last=np.array([bool(v) if v is not None and v==v else False for v in D['last']]); td=np.where(last,D.tr4,-D.tr4); c=dict(
     n4=D.n>=4,n5=D.n>=5,n6=D.n>=6,exactly3=D.n==3,jumpy=D.jump.astype(bool)&D.vola.notna(),calm=~D.jump.astype(bool)&D.vola.notna(),after_ups=last,after_downs=~last,night=D.h<6,morning=(D.h>=6)&(D.h<12),afternoon=(D.h>=12)&(D.h<18),evening=D.h>=18,weekend=D.wk>=5,weekday=D.wk<5,
     small_run=D.r3<1.8,mid_run=(D.r3>=1.8)&(D.r3<3),big_run=D.r3>=3,very_big_run=D.r3>=5,last_small=D.r1<.5,last_big=D.r1>=1.5,growing=(D.m1>D.m2)&(D.m2>D.m3),shrinking=(D.m1<D.m2)&(D.m2<D.m3),last_over_0_2=D.m1>.2,with_trend=td>0,against_trend=td<0,stretched=td>.5)
    return {k:np.asarray(v,bool) for k,v in c.items()}
H=X[(X.o<1765400000)&(X.y>=2021)]; base=((H.n>=3)&H.vola.notna()&(H.mv!=0)).values; c=conds(H); R=[]
keys=list(c); combos=[(k,) for k in keys]+list(itertools.combinations(keys,2))
for k in combos:
    m=base.copy()
    for j in k: m&=c[j]
    if m.sum()<1000: continue
    q=H[m]; R.append((k,len(q),q.rev.mean(),cio(q)))
R=pd.DataFrame(R,columns='k n rev pm'.split()).sort_values('rev',ascending=False).reset_index(drop=True); q=H[base]; print('all 3+ runs 2021-2025: %.1f ± %.1f (%d); conditions ranked %d'%(q.rev.mean(),cio(q),len(q),len(R)))
cc={k:conds(D) for k,D in Ds.items()}
def kal(m,k,yr=False):
    D=Ds[m]; z=D.n.values>=3
    for j in k: z=z&cc[m][j]
    last=np.array([bool(v) if v is not None and v==v else False for v in D['last']]); return bet(D,z,~last)
f=lambda q:f'{q.r.mean():+5.1f} ± {ci(q):3.1f} ({len(q)})' if len(q)>19 else f'({len(q)})'
Xk=X[X.o>=1765400000]; ck=conds(Xk); bk=((Xk.n>=3)&Xk.vola.notna()&(Xk.mv!=0)).values; rows=[]
for r in R.itertuples():
    b=kal('BTC',r.k); y=b[b.o<T0]; m=bk.copy()
    for j in r.k: m&=ck[j]
    rows.append((y.r.mean(),y.a.mean(),Xk[m].rev.mean(),len(y)))
R[['kal','paid','rev_k','nk']]=rows
print('\nfive that reversed most in 2021-2025 | reversed then | reversed in the Kalshi year | paid | Kalshi year c a bet | Ethereum | metals | live')
for r in R.head(5).itertuples(): b=kal('BTC',r.k); print(' + '.join(r.k),f'| {r.rev:.1f} ± {r.pm:.1f} ({r.n}) | {r.rev_k:.1f} | {r.paid:.1f} |',f(b[b.o<T0]),'|',f(kal('ETH',r.k)),'|',f(pd.concat([kal(x,r.k) for x in METALS])),'|',f(b[b.o>=T0]))
g=R[R.nk>=300]; print('\nlink across',len(g),'conditions: older years reversal vs Kalshi-year reversal',np.corrcoef(g.rev,g.rev_k)[0,1].round(2),'| vs Kalshi-year profit',np.corrcoef(g.rev,g.kal)[0,1].round(2))
print('top fifth by older years: average Kalshi-year result %.2f, bottom fifth %.2f'%(g.sort_values('rev').tail(len(g)//5).kal.mean(),g.sort_values('rev').head(len(g)//5).kal.mean()))
print('\nbest five of the Kalshi year, and what they did before'); 
for r in g.sort_values('kal',ascending=False).head(6).itertuples(): print(' + '.join(r.k),f'Kalshi year {r.kal:+.1f} ({r.nk}), reversed {r.rev_k:.1f} | 2021-2025 reversed {r.rev:.1f} ± {r.pm:.1f}, rank {r.Index+1} of {len(R)}')
