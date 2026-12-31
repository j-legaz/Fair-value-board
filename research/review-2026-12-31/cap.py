import numpy as np,pandas as pd,math
A=pd.read_pickle('real/fill.pkl'); Q=A[A.part!='look']; fee=lambda p:7*p/100*(1-p/100); N0=Q[Q.o>=1792555200]; days=N0.day.nunique()
def ratio(x,n,d): r=x.sum()/n.sum(); e=(x-r*n).groupby(d).sum(); k=len(e); return r,1.96*math.sqrt((e**2).sum()*k/(k-1))/n.sum()
u=(np.where(Q.w,100,0)-Q.p-fee(Q.p))
print('priced at the quote, contracts really bought in 30 s; days with all eight',days)
for d in(25,50,100,250,500,1000,2500):
    want=np.floor(d*100/(Q.p+fee(Q.p)))
    for lab,av in(('30s',Q.n30),('10s',Q.n10)):
        n=np.minimum(np.floor(av),want); r,e=ratio(u*n,n,Q.day); z=(u*n)[Q.o>=1792555200].sum()/100/days; print(f'${d} {lab}: share of the order filled {n.sum()/want.sum():.0%}, whole {np.mean(n>=want):.0%}, {r:+.2f} ± {e:.2f} a contract, ${z:.2f} a day',end=' | ')
    print()
n=np.minimum(np.floor(Q.n30),np.floor(10000/(Q.p+fee(Q.p)))); 
for c in(0,.1,.2,.3,.5,1): r,e=ratio((u-c)*n,n,Q.day); print('paying',c,'more:',round(r,2),'±',round(e,2),end=' | ')
print(); h=Q.o.median(); print('halves',[tuple(round(v,2) for v in ratio((u*n)[g],n[g],Q.day[g])) for g in(Q.o<h,Q.o>=h)]); x=Q[Q.s!='KXWTI15M'].index; print('without WTI',ratio((u*n)[x],n[x],Q.day[x]))
s=(u*n).groupby(Q.day).sum()/100; c=s.cumsum(); print('worst drop $',(c.cummax()-c).max().round(0),'worst day',s.min().round(0),'total',s.sum().round(0),'contracts a bet',n.mean().round(0),'n days',len(s)); print('spread per contract-weighted: range at 4,600 signals',round(ratio(u*n,n,Q.day)[1]*math.sqrt(len(Q)/4600),2), 'bets with a fill',(n>0).mean())
print(Q.groupby('s').n30.quantile([.25,.5,.75]).unstack().round(0))
