import sys,pickle,math,numpy as np,pandas as pd
FAKE='fake' in sys.argv
M=pd.read_pickle('/home/claude/kal/M.pkl'); M=M[M.result.isin(['yes','no'])].drop_duplicates('o').sort_values('o'); C=pickle.load(open('/home/claude/kal/C.pkl','rb')); D=pickle.load(open('flow1.pkl','rb')); live0=1797989400
fee1=lambda p:math.ceil(7*(p/100)*(1-p/100)-1e-9); feeb=lambda p:7*(p/100)*(1-p/100)
R=[]
for tk,o,res in zip(M.tk,M.o,M.result):
    if tk not in D: continue
    t=D[tk][1]; a=next(((round(100*r[8],1),round(100*(1-r[4]),1)) for r in C.get(tk,[]) if r[0]==o+120 and r[8] is not None and r[4] is not None),None)
    s=t[:,2]; up=s[t[:,3]==1].sum(); dn=s[t[:,3]==0].sum(); big=s>=250; bu=s[big&(t[:,3]==1)].sum(); bd=s[big&(t[:,3]==0)].sum(); n=len(t)
    R.append((o,res=='yes',a[0] if a else np.nan,a[1] if a else np.nan,up,dn,n,(t[:,3]==1).mean() if n else .5,(bu/(bu+bd)) if bu+bd>0 else .5,bu+bd,(t[0,1]-t[-1,1]) if n else 0.,t[:,0].min() if n else np.nan,t[:,0].max() if n else np.nan))
X=pd.DataFrame(R,columns='o up ua da bup bdn n tsh bsh bvol dp t0 t1'.split()); X['day']=(X.o-18000)//86400
if FAKE:      # placebo: outcomes drawn from Kalshi's own middle price, to check the code
    rng=np.random.default_rng(3); X['up']=rng.random(len(X))<((X.ua+100-X.da)/200).fillna(.5)
def ci(p,day,z=1.96): g=(p-p.mean()).groupby(day).sum(); k=len(g); return z*math.sqrt((g**2).sum()*k/(k-1))/len(p) if k>1 else float('nan')
def st(B,c='p'): return f'{len(B):6d} bets  won {100*B.w.mean():5.1f}%  paid {B.a.mean():5.1f}  {B[c].mean():+6.2f} ± {ci(B[c],B.day):.2f}'
def bets(X,side):       # side: Series of 1 (Up), 0 (Down), nan
    B=X[side.notna()].copy(); s=side[side.notna()]==1; B['a']=np.where(s,B.ua,B.da); B=B[(B.a>0)&(B.a<100)]; s=s[B.index]; B['w']=np.where(s,B.up,~B.up).astype(bool)
    B['f1']=B.a.map(fee1); B['fb']=B.a.map(feeb); B=B[B.a+B.f1<100]; B['p']=np.where(B.w,100,0)-B.a-B.f1; B['pb']=np.where(B.w,100,0)-B.a-B.fb; return B
if __name__=='__main__':
    print('windows',len(X),'with a 2-minute price',X.ua.notna().sum(),'no trades',(X.n==0).sum(),'list cut at 1,000',(X.n>=990).mean().round(3)); print(pd.to_datetime(X.o.min(),unit='s'),pd.to_datetime(X.o.max(),unit='s'))
    al=X.bup+X.bdn; side=pd.Series(np.where(al<50,np.nan,np.where(X.bup/al>=.65,1.,np.where(X.bdn/al>=.65,0.,np.nan))),index=X.index); B=bets(X,side); Y,L=B[B.o<live0],B[B.o>=live0]; mid=np.median(X.o[X.o<live0])
    print('\nTEST 1 with the rush, one-contract fee\n year  ',st(Y),'\n half 1',st(Y[Y.o<mid]),'\n half 2',st(Y[Y.o>=mid]),'\n $100 order fee',st(Y,'pb'),'\n since Dec 22 8:30 PM',st(L)); T=L[L.o>=1798469100]; print(' since the tournament start',st(T) if len(T) else '')
    g=Y.groupby(pd.to_datetime(Y.o-18000,unit='s').dt.strftime('%Y-%m')).p.agg(['count','mean']).round(1); print(g.T.to_string())
    B2=bets(X,1-side); Y2=B2[B2.o<live0]; print(' the other side',st(Y2),'\n   $100 order fee',st(Y2,'pb'))
