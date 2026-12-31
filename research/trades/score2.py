import sys; sys.argv=[a for a in sys.argv]
from score1 import *
from scipy.optimize import minimize
from scipy.special import expit,logit
Z=X[(X.ua>0)&(X.ua<100)&(X.da>0)&(X.da<100)&(X.o<live0)].copy(); Z['m']=((Z.ua+100-Z.da)/200).clip(.01,.99); al=(Z.bup+Z.bdn); Z['sh']=np.where(al>=50,Z.bup/al.where(al>0),.5)
Z['f1']=Z.sh-.5; Z['f2']=Z.tsh-.5; Z['f3']=Z.bsh-.5; Z['f4']=Z.dp/10; Z=Z.sort_values('o'); cut=np.quantile(Z.o,.6); A,Bt=Z[Z.o<cut],Z[Z.o>=cut]; F=['f1','f2','f3','f4']
def fit(A,F,y=None,b=None):       # logistic, Newton steps, a touch of shrinkage on the flow weights
    x=np.c_[np.ones(len(A)),logit(A.m),A[F]]; y=A.up.values.astype(float) if y is None else y; b=np.r_[0,1,np.zeros(len(F))] if b is None else b; r=np.r_[0,0,np.full(len(F),2e-4*len(A))]
    for _ in range(12):
        q=expit(x@b); b=b+np.linalg.solve((x*(q*(1-q))[:,None]).T@x+np.diag(r),x.T@(y-q)-r*b)
    return b
pr=lambda b,Q,F:expit(np.c_[np.ones(len(Q)),logit(Q.m),Q[F]]@b)
b0,b1=fit(A,[]),fit(A,F); br=lambda p,Q:((p-Q.up)**2)
k,p0,p1=br(Bt.m,Bt),br(pr(b0,Bt,[]),Bt),br(pr(b1,Bt,F),Bt); print('\nTEST 2 windows fitted',len(A),'scored',len(Bt),'\n weights',b1.round(3)); print(' error: Kalshi',k.mean().round(5),' price refitted',p0.mean().round(5),' with flow',p1.mean().round(5))
d=(p0-p1); print(' gain from flow',f'{1e4*d.mean():+.2f} ± {1e4*ci(d,Bt.day):.2f} (x 0.0001)',' against Kalshi',f'{1e4*(k-p1).mean():+.2f} ± {1e4*ci(k-p1,Bt.day):.2f}')
rng=np.random.default_rng(5); G=[]; pa,pb=pr(b0,A,[]),pr(b0,Bt,[])      # luck: results redrawn from the price alone, everything fitted and scored again
for i in range(400):
    ya=(rng.random(len(A))<pa).astype(float); yb=(rng.random(len(Bt))<pb).astype(float); c0,c1=fit(A,[],ya),fit(A,F,ya); G.append((((pr(c0,Bt,[])-yb)**2)-((pr(c1,Bt,F)-yb)**2)).mean())
print(' luck does as well',np.mean(np.array(G)>=d.mean()))
P=pr(b1,Bt,F)*100; eu=P-Bt.ua-Bt.ua.map(feeb); ed=100-P-Bt.da-Bt.da.map(feeb); side=pd.Series(np.where(np.maximum(eu,ed)>=3,np.where(eu>=ed,1.,0.),np.nan),index=Bt.index); b=bets(Bt,side); print(' bets at 3 cents or more:',st(b),'| $100 order fee',st(b,'pb')) if len(b)>5 else print(' bets at 3 cents or more:',len(b))
