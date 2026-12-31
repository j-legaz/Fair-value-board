import numpy as np,pandas as pd,math
A=pd.read_pickle('sure_bets.pkl').sort_values(['o','s']); Q=A[A.part!='look']; print('bets',len(Q),'lost',(~Q.w).sum())
def runs(w):
    m=c=0
    for x in w: c=0 if x else c+1; m=max(m,c)
    return m
print('longest losing run, all eight in time order',runs(Q.w),'| by market',{s[2:-3]:runs(g.w) for s,g in Q.groupby('s')})
g=Q.groupby('o'); L=g.w.apply(lambda w:(~w).sum()); n=g.size(); print('windows',len(n),'bets at once max',n.max(),'| losses in one window:',L.value_counts().sort_index().to_dict())
Q=Q.assign(day=(Q.o-18000)//86400); d=Q.groupby('day'); print('losses in one day max',d.w.apply(lambda w:(~w).sum()).max(),'bets a day median',d.size().median(),'max',d.size().max(),'last weeks',d.size().tail(30).median())
fee=lambda p:7*p/100*(1-p/100)
def sim(Q,bal0=10000,share=.01,cap=100,stop=None,atonce=99,comp=True):
    b=bal0;pk=b;dd=0;ddp=0;res=0;day=None;lost=0;full=0;st=0;skipped=0;worst=0;hits=0;run=0
    for o,x in Q.groupby('o',sort=True):
        dy=(o-18000)//86400
        if dy!=day: day=dy;dl=0;off=False;full=min(cap,share*(b if comp else bal0))
        k=0;pl=0
        for p,w in zip(x.p,x.w):
            size=min(cap,share*(b if comp else bal0)); n=math.floor(size*100/(p+fee(p)))
            if n<1: continue
            if stop and dl-(k+1)*size< -stop*size-1e-9: skipped+=1; continue
            k+=1; pl+=((100 if w else 0)-p-fee(p))*n/100
        b+=pl; dl+=pl; worst=min(worst,dl); pk=max(pk,b); dd=max(dd,pk-b); ddp=max(ddp,(pk-b)/pk)
    return dict(end=round(b),profit=round(b-bal0),worst_drop=round(dd),pct=round(100*ddp,1),worst_day=round(worst),skipped=skipped)
for bal in(1000,10000): 
    print('start',bal,'1% no stop',sim(Q,bal),'| stop 10 bets',sim(Q,bal,stop=10),'| stop 3',sim(Q,bal,stop=3))
# future two months redrawn: true chance = price (no edge) and price+edge
rng=np.random.default_rng(5); days=[x for _,x in Q[Q.o>=1792555200].groupby('day')]; print('days since all eight',len(days))
def boot(adj,nd=60,N=3000):
    out=[]
    for _ in range(N):
        pick=[days[i] for i in rng.integers(0,len(days),nd)]; tot=0;pk=0;dd=0;mr=c=0;wd=0
        for x in pick:
            dl=0
            for r_,w in zip(x.r,x.w):
                r=(r_-adj)*100/97.2; dl+=r; tot+=r; pk=max(pk,tot); dd=max(dd,pk-tot); c=0 if w else c+1; mr=max(mr,c)
            wd=min(wd,dl)
        out.append((tot,dd,mr,wd))
    o=np.array(out); return dict(total=np.percentile(o[:,0],[5,50,95]).round(),drop=np.percentile(o[:,1],[50,95,99]).round(),run=np.percentile(o[:,2],[50,95,99]),day=np.percentile(o[:,3],[50,5,1]).round())
m=np.mean([r for x in days for r in x.r]); print('mean in those days',round(m,2)); print('as the past',boot(0)); print('no edge',boot(m)); print('edge -0.5',boot(m+.5))
