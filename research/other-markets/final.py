import os,pickle,math,numpy as np,pandas as pd
A=pd.read_pickle('sure_bets.pkl'); fee1=lambda p:math.ceil(7*p/100*(1-p/100)-1e-9); A['r1']=np.where(A.w,100,0)-A.p-A.p.map(fee1); N=A[A.part!='look']
def show(n,q,c='r'):
    se=math.sqrt((q.p*(100-q.p)).sum())/len(q); g=(q[c]-q[c].mean()).groupby((q.o-18000)//86400).sum(); sd=math.sqrt((g**2).sum())/len(q); print(f'{n:34s} {len(q):5d} bets, lost {int((~q.w).sum()):3d} against {((100-q.p)/100).sum():5.1f}  {q[c].mean():+.2f} ± {1.96*max(se,sd):.2f}')
show('all 8, never-seen windows',N); show('  one contract, whole-cent fee',N,'r1'); mid=N.o.median(); show('  first half',N[N.o<mid]); show('  second half',N[N.o>=mid])
P=N.copy(); P['r']=np.where(P.w,100,0)-(P.p+.5)-7*P.p/100*(1-P.p/100); show('  if it costs half a cent more',P); P['r']-=.5; show('  if it costs a cent more',P)
et=pd.to_datetime(N.o,unit='s').dt.strftime('%Y-%m'); print(N.groupby(et).agg(n=('w','size'),lost=('w',lambda x:(~x).sum()),r=('r','mean')).round(2).T.to_string())
# $100 a bet: whole contracts, fee on the order rounded up to a cent
Q=A[A.o>=1792540800].sort_values('o').copy()      # since all eight run (Oct 21)
for nm,q in(('never-seen windows',N.sort_values('o')),('since all eight run, Oct 21',Q)):
    n=np.floor(10000/(q.p+7*q.p/100*(1-q.p/100))); f=np.ceil(n*7*q.p/100*(1-q.p/100)); d=(np.where(q.w,100,0)*n-n*q.p-f)/100; e=d.groupby(q.o).sum().cumsum(); days=(q.o.max()-q.o.min())/86400; dd=(e.cummax()-e).max(); dy=d.groupby((q.o-18000)//86400).sum(); print(f'{nm}: {len(q)} bets, {len(q)/days:.0f} a day, ${d.sum():.0f}, ${d.mean():.2f} a bet, worst drop ${dd:.0f}, worst day ${dy.min():.0f}, days ahead {100*(dy>0).mean():.0f}%, most at once {q.groupby("o").size().max()} bets')
# can it be bought? every trade saved in the look and shut samples
D={}
for part in('look','shut'):
    for f in os.listdir(part):
        for k,v in pickle.load(open(f'{part}/{f}','rb')).items():
            if v[0] in set(A.s): D[k]=v
B=A.set_index('t'); R=[]
for t,(s,o,c,a,q) in D.items():
    if t not in B.index: continue
    b=B.loc[t]; r=next(r for r in q if r[0]==o+480); up=100*r[8]>100*(1-r[4]); sp=np.where(up,a[:,1],100-a[:,1]); buy=(a[:,2]>0)==up; n=abs(a[:,2]); j=(a[:,0]>480)&(a[:,0]<=510)&buy; R.append((s,j.any(),(sp[j][0]-b.p) if j.any() else np.nan,n[j&(sp<=b.p+.05)].sum(),b.w))
R=pd.DataFrame(R,columns='s any slip n w'.split()); print('\nin the 30 seconds after the mark'); print(R.groupby('s').agg(bets=('any','size'),bought=('any','mean'),slip=('slip','mean'),contracts=('n','median'),over100=('n',lambda x:(x>=100).mean())).round(2).to_string())
