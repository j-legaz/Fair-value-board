import numpy as np,pandas as pd,math
from scipy.stats import norm
A=pd.read_pickle('real/fill.pkl').sort_values(['o','s']); fee=lambda p:7*p/100*(1-p/100); Q=A[A.part!='look']; u=np.where(Q.w,100,0)-Q.p-fee(Q.p); n=np.minimum(np.floor(Q.n30),np.floor(10000/(Q.p+fee(Q.p))))
# look sample by group for the record, and noise of best-of-N for the realistic figure
se=.44/1.96; z=.60/se
for N in(1,4,28,135): m=np.random.default_rng(1).standard_normal((40000,N)).max(1); print('realistic +0.60: best of',N,'typical',round(np.median(m)*se,2),'chance',round(1-(1-norm.sf(z))**N,4))
# pass chances at 4,600 bets
s=.58/1.96
for t in(-.3,0,.3,.45,.6,.8,1.0): print('true',t,'pass (>=0.60 and beyond range)',round(norm.sf((.60-t)/s),2),'dead (<=0)',round(norm.cdf((0-t)/s),2))
# correlation between markets: chance of losses together
g=Q.groupby('o'); two=g.filter(lambda x:len(x)>1); pl=two.groupby('o').w.apply(lambda w:(~w).sum()); print('windows with 2+ bets',two.o.nunique(),'with 2+ losses',(pl>=2).sum(),'expected if independent',round(sum(1-np.prod(x.p/100+.004)-sum((1-(p/100+.004))*np.prod([q/100+.004 for j,q in enumerate(x.p) if j!=i]) for i,p in enumerate(x.p)) for _,x in two.groupby('o')),1))
# simulated losing streaks and drops: outcomes redrawn from the prices (no edge before the fee), losses grouped as seen by drawing whole windows
rng=np.random.default_rng(7); W=[(x.p.values,x.w.values) for _,x in Q[Q.o>=1792555200].groupby('o')]
def sim(kind,M=4000,bets=4600,stake=100):
    out=[]
    for _ in range(M):
        eq=pk=dd=0;run=mr=0;k=0
        while k<bets:
            p,w=W[rng.integers(len(W))]; 
            if kind=='price': w=rng.random(len(p))<p/100-.0
            for a,b in zip(p,w):
                eq+=((100 if b else 0)-a-fee(a))*stake/97.3; run=0 if b else run+1; mr=max(mr,run); pk=max(pk,eq); dd=max(dd,pk-eq); k+=1
        out.append((mr,dd,eq))
    o=np.array(out); return 'streak median/95/99',np.percentile(o[:,0],[50,95,99]),'drop',np.percentile(o[:,1],[50,95,99]).round(),'end',np.percentile(o[:,2],[5,50,95]).round()
print('no edge (win as often as the price says)',sim('price',1500)); print('as in the past',sim('seen',1500))
# daily stops
d=Q.assign(u=u,day=(Q.o-18000)//86400)
for k in(2,3,4,5,10):
    tot=0;hit=0;worst=0
    for _,x in d.groupby('day'):
        s_=0;stop=False
        for o,y in x.groupby('o'):
            if stop: break
            s_+=y.u.sum()*100/97.3
            if s_<=-k*97.3*100/97.3*1.0: stop=True
        hit+=stop; tot+=s_/100; worst=min(worst,s_/100)
    print(f'stop after losing {k} full bets: days stopped {hit} of {d.day.nunique()}, total ${tot*1:.0f} per $1 contract x100 -> ${tot*100:.0f}, worst day ${worst*100:.0f}')
