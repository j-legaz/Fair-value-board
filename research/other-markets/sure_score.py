import sys,os,pickle,math,numpy as np,pandas as pd
used={}
for part in('look','shut'):
    for f in os.listdir(part):
        for k,v in pickle.load(open(f'{part}/{f}','rb')).items(): used[k]=part
wt=set(pickle.load(open('wti_shut.pkl','rb'))[1]); A=[]
for s in sys.argv[1:]:
    m=pd.read_pickle(f'M/{s}.pkl'); D=pickle.load(open(f'sure/{s}.pkl','rb')); m=m[m.tk.isin(D)]
    for t,o,y in zip(m.tk,m.o,m.result=='yes'):
        r=next((r for r in D[t] if r[0]==o+480 and r[4] is not None and r[8] is not None),None)
        if r is None: continue
        u,d=round(100*r[8],1),round(100*(1-r[4]),1)
        if u==d or not 95<=max(u,d)<100: continue
        p=max(u,d); w=(u>d)==y; b=round(100*r[4],1) if u>d else round(100*(1-r[8]),1); A.append((s,o,t,p,w,(100 if w else 0)-p-7*p/100*(1-p/100),b,'look' if used.get(t)=='look' else 'shut' if t in wt else 'rest'))
A=pd.DataFrame(A,columns='s o t p w r bid part'.split()); A.to_pickle('sure_bets.pkl')
def show(n,q):
    if not len(q): return
    se=math.sqrt((q.p*(100-q.p)).sum())/len(q); g=(q.r-q.r.mean()).groupby((q.o-18000)//86400).sum(); sd=math.sqrt((g**2).sum())/len(q); print(f'{n:34s} bets {len(q):5d} lost {int((~q.w).sum()):3d} expected {((100-q.p)/100).sum():6.1f}  paid {q.p.mean():.1f}  a bet {q.r.mean():+.2f} ± {1.96*max(se,sd):.2f}')
for s in sys.argv[1:]:
    q=A[A.s==s]
    for part in('look','shut','rest'): show(s+' '+part,q[q.part==part])
    show(s+' all',q); 
q=A[A.s!='KXWTI15M']; show('others, not looked at',q[q.part=='rest']) if len(q) else None
