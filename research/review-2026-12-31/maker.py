# Offering instead of paying, on the near-certain favorite in the eight markets. Minute 8 to one minute before the close. Fill only if the asking price came down to the offer.
import pickle,numpy as np,pandas as pd,math
A=pd.read_pickle('sure_bets.pkl'); Q=A[A.part!='look'].copy(); day=(Q.o-18000)//86400
D={}
for s in Q.s.unique():
    d=pickle.load(open(f'sure/{s}.pkl','rb')); D.update({t:d[t] for t in Q.t[Q.s==s]})
def ci(p): g=(p-p.mean()).groupby(day).sum(); k=len(g); return 1.96*math.sqrt((g**2).sum()*k/(k-1))/len(p)
fee=lambda p:7*p/100*(1-p/100)
base=pd.Series(np.where(Q.w,100,0)-Q.p-fee(Q.p),index=Q.index); print('paying',round(base.mean(),2),'±',round(ci(base),2))
def lowask(t,o,up,frm):      # lowest asking price for our side in each later minute
    out=[]
    for r in D[t]:
        if o+frm<r[0]<=o+840:
            v=[x for x in (r[5:9] if up else r[1:5]) if x is not None]
            if v: out.append((r[0],100*min(v) if up else 100*(1-max(v))))
    return out
up=[]
for t,o,p in zip(Q.t,Q.o,Q.p):
    r=next(r for r in D[t] if r[0]==o+480); up.append(abs(100*r[8]-p)<.06 and 100*r[8]>100*(1-r[4]))
Q['up']=up; la=[lowask(t,o,u,480) for t,o,u in zip(Q.t,Q.o,Q.up)]; Q['low']=[min([x for _,x in l],default=999) for l in la]
for nm,off in(('1¢ under the ask',Q.p-1),('0.5¢ under',Q.p-.5),('at the best bid',Q.bid),('at the bid, only if within 2¢',Q.bid.where(Q.p-Q.bid<=2.01))):
    ok=off.notna(); f=ok&(Q.low<=off+.01); strict=ok&(Q.low<off-.01); pl=pd.Series(np.where(Q.w,100,0)-off,index=Q.index)
    for lab,g in(('ask reached it',f),('ask went past it',strict)):
        per=pl.where(g,0.); d=per-base; print(f'{nm:32s} {lab:18s} filled {g.sum()/ok.sum():.0%} | won if filled {Q.w[g].mean():.1%} not {Q.w[ok&~g].mean():.1%} | a filled offer {pl[g].mean():+.2f} | an order {per[ok].mean():+.2f} ± {ci(per):.2f} | against paying {d[ok].mean():+.2f} ± {ci(d):.2f}')
