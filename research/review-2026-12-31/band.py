import pickle,math,numpy as np,pandas as pd
M=pd.read_pickle('/home/claude/kal/M.pkl'); M=M[M.result.isin(['yes','no'])].drop_duplicates('o').sort_values('o'); C=pickle.load(open('/home/claude/kal/C.pkl','rb')); fee=lambda p:7*p/100*(1-p/100); R=[]
for tk,o,r in zip(M.tk,M.o,M.result):
    c=C.get(tk) or []
    for s in(120,300,480):
        x=next((x for x in c if x[0]==o+s and x[8] is not None and x[4] is not None),None)
        if not x: continue
        u,d=100*x[8],100*(1-x[4]); p=max(u,d)
        if u==d or p>=100: continue
        up=u>d; off=p-1; v=[(100*min(z for z in y[5:9] if z is not None) if up else 100*(1-max(z for z in y[1:5] if z is not None))) for y in c if o+s<y[0]<=o+840 and any(z is not None for z in (y[5:9] if up else y[1:5]))]
        w=up==(r=='yes'); f=bool(v) and min(v)<=off+.01; pay=(100 if w else 0)-p-fee(p); R.append((o,s,p,w,f,pay,((100 if w else 0)-off) if f else 0.))
R=pd.DataFrame(R,columns='o s p w f pay off'.split()); R['g']=R.off-R.pay; R['d']=(R.o-18000)//86400
def ci(q): e=(q.g-q.g.mean()).groupby(q.d).sum(); k=len(e); return 1.96*math.sqrt((e**2).sum()*k/(k-1))/len(q)
for s in(120,300,480):
    for lo,hi in((50,60),(60,70),(70,80),(80,90),(90,95),(95,100)):
        q=R[(R.s==s)&(R.p>=lo)&(R.p<hi)]
        if len(q)>300: print(s//60,'min',lo,hi,len(q),f'filled {q.f.mean():.0%} pay {q.pay.mean():+.2f} offer {q.off.mean():+.2f} gap {q.g.mean():+.2f} ± {ci(q):.2f}')
