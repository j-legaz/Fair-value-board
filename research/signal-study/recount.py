# Separate recount, written from the plain-English rule and not from the study code. Prices: Binance closes. Only periods the board's code did not cover.
import pandas as pd,numpy as np,math
E=pd.read_pickle('E.pkl'); c=pd.read_pickle('bn.pkl').set_index('ts').close.to_dict(); o=pd.read_pickle('bn.pkl').set_index('ts'); avg=((o.open+o.high+o.low+o.close)/4).to_dict()
def rsi7(op):
    m=[c.get(op-300*i-60) for i in range(24,-1,-1)]
    if None in m: return None
    u=d=0
    for i in range(1,25):
        g=m[i]-m[i-1]; u=max(g,0) if i==1 else u+(max(g,0)-u)/7; d=max(-g,0) if i==1 else d+(max(-g,0)-d)/7
    return 100*u/(u+d) if u+d else 50
def jump(t):
    e=n=0; 
    for i in range(1,121):
        a,b=c.get(t-60*i),c.get(t-60*i-60)
        if a is None or b is None: return None
        w=.94**(i-1); e+=w*(a-b)**2; n+=w
    return math.sqrt(e/n)
fee=lambda p:math.ceil(7*p/100*(1-p/100)-1e-9); out=[]
for r in E[E.sec.isin([120,300])].itertuples():
    op=int(r.open); t=op+int(r.sec); s=c.get(t-60); j=jump(t); q=rsi7(op); a=avg.get(op-60)
    if None in(s,j,q,a): continue
    sides={}
    if r.sec==300:
        z=(s-a)/(j*math.sqrt(5)); side=1 if z>=1 else -1 if z<=-1 else 0
        if side: sides['early5']=side; 
        if side and ((side>0)==(q<50)): sides['early5back']=side
        if side and not((side>0)==(q<50)): sides['(early move with the hour)']=side
    elif q>=66: sides['fadehour']=-1
    elif q<=34: sides['fadehour']=1
    for k,v in sides.items(): p=r.up if v>0 else r.dn; out.append((k,r.set,op,int((r.y==1)==(v>0)),p+fee(p)))
R=pd.DataFrame(out,columns='id set open won cost'.split()); R['pl']=100*R.won-R.cost
g=lambda z:pd.Series(dict(bets=len(z),won=round(100*z.won.mean(),1),cost=round(z.cost.mean(),1),cents=round(z.pl.mean(),2),range=round(1.96*z.pl.std()/len(z)**.5,2),total=round(z.pl.sum()/100,2)))
print(R.groupby(['id','set']).apply(g).to_string()); print('\noutside the summer'); print(R[R.set!='summer'].groupby('id').apply(g).to_string()); print('\nall'); print(R.groupby('id').apply(g).to_string()); R.to_pickle('RECOUNT.pkl')
