import pickle,math,numpy as np,pandas as pd
from run import ci,fee
Q=pd.read_pickle('Q.pkl'); P=pickle.load(open('Qp.pkl','rb')); B=pickle.load(open('A.pkl','rb'))['BTC']['jumpy, noon to 6 PM'][1]; R=[]
for t,o,up,l,mk,day,n in zip(Q.tk,Q.o,Q.up,Q['last'],Q.mk,Q.day,Q.n):
    b,a=P.get(t,{}).get(2,(None,None)) 
    if a is None or b is None: continue
    u,d=100*a,100*(1-b)
    if not(0<u<100 and 0<d<100): continue
    s=not l; p=u if s else d; w=bool(up)==s; c=p+float(fee(p))
    if c<100: R.append(dict(mk=mk,o=o,day=day,a=p,w=w,r=100*w-c,ex=100*w-p-7*p/100*(1-p/100),n=n,sp=u+d-100))
R=pd.DataFrame(R); R['fx']=~R.mk.isin('SOL XRP DOGE HYPE BNB ZEC NEAR'.split()); R['same']=R.o.isin(B.o)
f=lambda q:f'{len(q)} bets, {int(q.w.sum())} won, paid {q.a.mean():.1f}, {q.r.mean():+.2f} ± {ci(q):.2f} (order fee {q.ex.mean():+.2f})'
print('pulled',len(P),'of',len(Q),'scored',len(R)); a=R[R.fx]; b=R[~R.fx&~R.same]
print('(a) currencies and S&P  ',f(a)); print('(b) coins, Bitcoin had no bet',f(b)); print('(a)+(b) the check',f(R[R.fx|~R.same])); print('(c) all coins',f(R[~R.fx])); print('    coins, same moment as Bitcoin',f(R[~R.fx&R.same]))
for m,q in R.groupby('mk',sort=False): print('  ',m,f(q))
base=pickle.load(open('A.pkl','rb'))['BTC']['3+ in a row, as the board does it'][1]; y=base[base.o<1797989400]; print('base: needs',y.c.mean().round(1),'won',100*y.w.mean().round(4)); l=base[base.o>=1797989400]; print('live',len(l),int(l.w.sum()),l.r.sum(),round(l.r.mean(),1),round(ci(l),1))
