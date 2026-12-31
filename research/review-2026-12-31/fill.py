import pickle,numpy as np,pandas as pd,math
A=pd.read_pickle('sure_bets.pkl'); T=pickle.load(open('real/tr.pkl','rb')); A=A[A.t.isin(T)].copy(); M='WTI BRENT NATGAS GOLD SILVER COPPER PLATINUM PALLADIUM'.split()
fee=lambda p:7*p/100*(1-p/100); A['day']=(A.o-18000)//86400
up=[]
for s in A.s.unique():
    d=pickle.load(open(f'sure/{s}.pkl','rb'))
    for i,t,o,p in A[A.s==s][['t','o','p']].itertuples():
        r=next(r for r in d[t] if r[0]==o+480); up.append((i,100*r[8]>100*(1-r[4])))
A['up']=pd.Series(dict(up)); R=[]
for t,p,u in zip(A.t,A.p,A.up):
    a,cut=T[t]; buy=(a[:,3]==1)==u; sp=np.where(u,a[:,1],100-a[:,1]); sec=a[:,0]-480; x=[]
    for w in(10,30,60):
        j=buy&(sec>0)&(sec<=w); k=j&(sp<=p+.05); h=j&(sp<=p+1.05)&(sp<99.95); x+=[a[k,2].sum(),(a[k,2]*sp[k]).sum(),a[h,2].sum(),(a[h,2]*sp[h]).sum()]
    j=buy&(sec>0)&(sec<=60); R.append(x+[a[j,2].sum(),(sp[j]>p+.05).mean() if j.any() else np.nan,cut])
C=[f'{k}{w}' for w in(10,30,60) for k in('n','c','hn','hc')]+['any60','above','cut']; A[C]=np.array(R,float); A.to_pickle('real/fill.pkl'); Q=A[A.part!='look']
def ratio(x,n,d): r=x.sum()/n.sum(); e=(x-r*n).groupby(d).sum(); k=len(e); return r,1.96*math.sqrt((e**2).sum()*k/(k-1))/n.sum()
def show(nm,q):
    base=(np.where(q.w,100,0)-q.p-fee(q.p)); print(f'{nm:10s} bets {len(q):5d} on paper {base.mean():+.2f}',end='')
    for w in(10,30,60):
        g=q[q[f'n{w}']>=1]; av=g[f'c{w}']/g[f'n{w}']; n=np.minimum(g[f'n{w}'],np.floor(10000/(g.p+fee(g.p)))); pay=(np.where(g.w,100,0)-av-fee(av))*n; r,e=ratio(pay,n,g.day); one=pd.Series(np.where(g.w,100,0)-g.p-fee(g.p),index=g.index)
        print(f' | {w}s: any {len(g)/len(q):.0%} median {q[f"n{w}"].median():.0f} full$100 {(q[f"n{w}"]>=np.floor(10000/(q.p+fee(q.p)))).mean():.0%} per contract {r:+.2f} ± {e:.2f} each bet equal {one.mean():+.2f} $ {pay.sum()/100:.0f}',end='')
    print()
for s in M: show(s,Q[Q.s=='KX'+s+'15M'])
show('ALL',Q); show('not filled60',Q[Q.n60<1]); 
f=Q[Q.n30<1]; print('no one bought in 30 s:',len(f),'won',f.w.mean().round(4),'paper',round((np.where(f.w,100,0)-f.p-fee(f.p)).mean(),2)); g=Q[Q.n30>=1]; print('someone bought',len(g),'won',g.w.mean().round(4),'needed',((g.p+fee(g.p))/100).mean().round(4),'paper',round((np.where(g.w,100,0)-g.p-fee(g.p)).mean(),2))
for w in(30,60):
    g=Q[Q[f'hn{w}']>=1]; av=g[f'hc{w}']/g[f'hn{w}']; n=np.minimum(g[f'hn{w}'],102); pay=(np.where(g.w,100,0)-av-fee(av))*n; print(w,'up to 1c more',ratio(pay,n,g.day),'share',len(g)/len(Q),'median',Q[f'hn{w}'].median())
