import pickle,math,numpy as np,pandas as pd,warnings; warnings.filterwarnings('ignore')
from data import T0,METALS; from run import ci,fee
Ds=pickle.load(open('D.pkl','rb')); A=pickle.load(open('A.pkl','rb')); R=pd.read_pickle('R.pkl'); B=Ds['BTC']; mid=np.median(B.o[B.o<T0]); rng=np.random.default_rng(7)
# 1. fair-price world: redraw every Bitcoin window's result from its price (middle of bid and ask at the bet's minute); held-to-end bets only
hold=[n for n in R.name if A['BTC'][n][0]!='new: early exit' and 'sell at' not in n and not n.startswith('first time') and 'minute' not in n]
pre=[];rs=[]
for n in hold:
    q=A['BTC'][n][1]; q=q[q.o<T0]
    if len(q)<300: continue
    i=q.i.values; u=B.u2.values[i]; d=B.d2.values[i]; mu=(u+100-d)/200; up=B.up.values[i]; side=np.where(q.w,up,~up).astype(bool); pw=np.where(side,mu,1-mu)
    dd=pd.factorize(q.day)[0]; pre.append((i,side,mu,q.c.values,(q.o<mid).values,1.96*q.r.std()/len(q)**.5)); rs.append((n,q.r.mean(),100*pw.mean()-q.c.mean()))
print('held-to-end variations at minute 2 with 300+ bets:',len(pre)); 
N=len(B); S=3000; win=0; bt=[]; cnt=[]; ta=[]; nm=[x[0] for x in rs]; J=nm.index('jumpy, noon to 6 PM'); jb=[]
real=np.array([x[1] for x in rs]); hw=np.array([p[5] for p in pre]); realt=real/(hw/1.96); print('real: above zero',(real>0).sum(),'| beyond its range',(real>hw).sum(),'| best t',realt.max().round(2),nm[int(realt.argmax())])
for _ in range(S):
    r=rng.random(N); m=[];b2=[]
    for i,s,mu,c,h,_h in pre: p=np.where((r[i]<mu)==s,100.,0.)-c; m.append(p.mean()); b2.append(p[h].mean()>0 and p[~h].mean()>0)
    m=np.array(m); t=m/(hw/1.96); bt.append(t.max()); cnt.append(((m>hw)&np.array(b2)).sum()); ta.append((m>0).sum())
print('fair prices: best t median %.2f, 95th %.2f, 99th %.2f | a variation beyond its range with both halves above zero: %.1f%% of worlds | above zero: median %d, 95th %d'%(np.median(bt),np.quantile(bt,.95),np.quantile(bt,.99),100*np.mean(np.array(cnt)>0),np.median(ta),np.quantile(ta,.95)))
print('chance fair prices give a best t of %.2f or more: %.2f%%'%(realt[J],100*np.mean(np.array(bt)>=realt[J])))
# 2. harder world: a real lean everywhere worth x cents before costs (the base rule's own, +1.1), no extra for any split
base=A['BTC']['3+ in a row, as the board does it'][1]; base=base[base.o<T0]; i=base.i.values; L=Ds['BTC']['last'].values; n3=B.n.values>=3
def lean(x):
    bt=[];ok=[]
    last=np.array([bool(v) if v is not None and v==v else False for v in L]); mu0=np.nan_to_num((B.u2.values+100-B.d2.values)/200,nan=.5); mu1=np.clip(np.where(n3,np.where(last,mu0-x/100,mu0+x/100),mu0),0,1)
    for _ in range(2000):
        r=rng.random(N); m=np.array([(np.where((r[i]<mu1[i])==s,100.,0.)-c).mean() for i,s,mu,c,h,_h in pre]); bt.append((m/(hw/1.96)).max())
    return np.mean(np.array(bt)>=realt[J])*100
mu=(B.u2.values[i]+100-B.d2.values[i])/200; opp=np.where(base.w,B.up.values[i],~B.up.values[i]).astype(bool); edge=100*(base.w.values-np.where(opp,mu,1-mu)).mean(); print('the lean itself before costs, all 3+ bets: %.2f cents; cost %.2f'%(edge,(base.c-100*np.where(opp,mu,1-mu)).mean()))
print('if that lean is the same everywhere: best t this big in %.1f%% of worlds'%lean(edge))
# 3. shape of it
def sub(k,f,m=2):
    D=Ds[k]; from run import bet
    L=D['last'].values; kn=np.array([v is not None and v==v for v in L]); last=np.array([bool(v) if x else False for v,x in zip(L,kn)]); return bet(D,kn&(D.n.values>=3)&f(D),~last,k=m)
ln=lambda q:f'{q.r.mean():+5.1f} ± {ci(q):4.1f} ({len(q)})' if len(q)>=20 else f'  --  ({len(q)})'
yr=lambda q:q[q.o<T0]
met=lambda f,m=2:pd.concat([sub(x,f,m) for x in METALS])
print('\nby hour of day (ET), jumpy only | Bitcoin year | Ethereum | metals')
for h0 in range(0,24,2): f=lambda D:D.jump.values.astype(bool)&D.vola.notna().values&(D.h.values>=h0)&(D.h.values<h0+2); print(f'{h0:02d}-{h0+2:02d}',ln(yr(sub('BTC',f))),'|',ln(sub('ETH',f)),'|',ln(met(f)))
JA=lambda D:D.jump.values.astype(bool)&D.vola.notna().values&(D.h.values>=12)&(D.h.values<18)
print('\nby minute'); 
for m in(1,2,3,4,5,6,8,10): print(m,ln(yr(sub('BTC',JA,m))),'|',ln(sub('ETH',JA,m)),'|',ln(met(JA,m)))
print('\nby how jumpy (quarter of the year), noon-6')
for lo,hi in((0,.25),(.25,.5),(.5,.75),(.75,1)):
    f=lambda D:(D.vola.rank(pct=True).values>lo)&(D.vola.rank(pct=True).values<=hi)&(D.h.values>=12)&(D.h.values<18); print(lo,hi,ln(yr(sub('BTC',f))),'|',ln(sub('ETH',f)),'|',ln(met(f)))
print('\nrun length'); 
for a,b in((1,1),(2,2),(3,3),(4,4),(5,20)):
    from run import bet
    def g(k):
        D=Ds[k]; L=D['last'].values; kn=np.array([v is not None and v==v for v in L]); last=np.array([bool(v) if x else False for v,x in zip(L,kn)]); return bet(D,kn&(D.n.values>=a)&(D.n.values<=b)&JA(D),~last)
    print(a,b,ln(yr(g('BTC'))),'|',ln(g('ETH')),'|',ln(pd.concat([g(x) for x in METALS])))
q=yr(sub('BTC',JA)); q['mon']=q.day.str[:7]; print('\nby month Bitcoin',q.groupby('mon').r.agg(['size','mean']).round(1).T.to_string()); e=sub('ETH',JA); e['mon']=e.day.str[:7]; print('Ethereum',e.groupby('mon').r.agg(['size','mean']).round(1).T.to_string())
print('metals one by one',{x:ln(sub(x,JA)) for x in METALS})
wk=lambda D:JA(D)&(D.wk.values<5); we=lambda D:JA(D)&(D.wk.values>=5); print('weekday',ln(yr(sub('BTC',wk))),'|',ln(sub('ETH',wk)),' weekend',ln(yr(sub('BTC',we))),'|',ln(sub('ETH',we)))
lv=sub('BTC',JA); lv=lv[lv.o>=T0]; print('live',len(lv),int(lv.w.sum()),lv.r.sum(),ln(lv)); T1=1798469100; z=lv[lv.o>=T1]; print('since Dec 28 9:45',ln(z),z.r.sum())
m=B.set_index('o'); s=set(q.o)&set(e.o); print('Ethereum bets at the same moment as a Bitcoin bet',len(s),'of',len(e),'| not at the same moment',ln(e[~e.o.isin(q.o)]))
