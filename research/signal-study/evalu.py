import numpy as np,pandas as pd,sys
from scipy.stats import norm
D=pd.read_pickle('E.pkl'); names=[c[:-2] for c in D if c.endswith('|0')]
AUG=1785542400; assert str(pd.to_datetime(AUG,unit='s'))[:10]=='2026-08-01'
def split(z):
    t=z.open
    if (t<AUG).sum()>=500: return t<AUG
    if (t<1790000000).sum()>=500: return t<1790300000     # starts late August: tune through September, judge December on
    q=t.sort_values().iloc[len(t)//2]; return t<q          # short record: first half / second half
def info(x,y,p): return (x*(y-p)).sum()/np.sqrt((x*x*p*(1-p)).sum())
def prep(z,col,tu):
    x=z[col].values.astype(float); a=x[tu]; lim=np.nanpercentile(abs(a),99); x=np.clip(x,-lim,lim); s=np.sqrt(np.nanmean(x[tu]**2)); return x/(s if s>0 else 1)
def one(sig,sec,lagk=0,sub=None,fix=None):
    col=f'{sig}|{lagk}'
    if col not in D: return None
    z=D[(D.sec==sec)&D[col].notna()]; 
    if sub is not None: z=z[sub.reindex(z.index)]
    if len(z)<250: return None
    tu=split(z).values if fix is None else (z.open<fix).values; ju=~tu
    if tu.sum()<100 or ju.sum()<100: return None
    x=prep(z,col,tu); y=z.y.values; p=z.mid.clip(1,99).values/100; zt=info(x[tu],y[tu],p[tu]); d=1 if zt>=0 else -1
    x=x*d; line=np.quantile(abs(x[tu]),2/3); line=max(line,1e-9); on=abs(x)>=line; side=np.where(on,np.sign(x),0)
    pn=np.where(side>0,z.pu,np.where(side<0,z.pd,0.)); win=np.where(side>0,y,1-y); r=dict(signal=sig,sec=sec,lag=lagk,dir='follow' if d>0 else 'fade',ntune=tu.sum(),njudge=ju.sum(),ztune=abs(zt),zjudge=info(x[ju],y[ju],p[ju]))
    for nm,m in(('t',tu),('j',ju)):
        q=m&on; r.update({f'bets_{nm}':q.sum(),f'hit_{nm}':win[q].mean()*100,f'pl_{nm}':pn[q].mean(),f'se_{nm}':pn[q].std()/np.sqrt(max(q.sum(),1)),f'fav_{nm}':z.favpnl.values[q].mean(),f'cha_{nm}':z.chpnl.values[q].mean(),f'favhit_{nm}':np.where(z.mid.values>50,y,1-y)[q].mean()*100})
    q=ju&on; 
    for b,c in(('fav','favpnl'),('cha','chpnl')): e=pn[q]-z[c].values[q]; r['d'+b]=e.mean(); r['zd'+b]=e.mean()/(e.std()/np.sqrt(len(e))) if e.std()>0 else 0
    r['sets']=' '.join(f"{s}:{info(x[k],y[k],p[k]):+.1f}({k.sum()})" for s in('summer','sept','dec','live') for k in[ju&(z.set==s).values] if k.sum()>=100)
    # calibration: Kalshi price nudged by the signal, fitted on the tuning part, against Kalshi's price alone (Brier x1000, minus = better)
    L=np.log(p/(1-p)); b=0.
    for _ in range(8): h=1/(1+np.exp(-(L+b*x))); b+=(x[tu]*(y[tu]-h[tu])).sum()/((x[tu]**2*h[tu]*(1-h[tu])).sum())
    h=1/(1+np.exp(-(L+b*x))); r['brier']=(((h-y)**2-(p-y)**2)[ju]).mean()*1000; r['b']=b*d; r['line']=line
    eu,ed=h*100-z.up.values,(1-h)*100-z.dn.values; f=lambda c:np.ceil(7*c/100*(1-c/100)-1e-9); vs=np.where(eu-f(z.up.values)>=0,1,np.where(ed-f(z.dn.values)>=0,-1,0)); q=ju&(vs!=0); v=np.where(vs>0,z.pu,z.pd)[q]; r['vbets']=len(v); r['vpl']=v.mean() if len(v) else np.nan
    return r
if __name__=='__main__':
    R=pd.DataFrame([r for s in names for sec in(120,300) for r in[one(s,sec)] if r]); R1=pd.DataFrame([r for s in names for sec in(120,300) for r in[one(s,sec,1)] if r])
    R=R.merge(R1[['signal','sec','zjudge']].rename(columns=dict(zjudge='zlag')),on=['signal','sec'],how='left'); R.to_pickle('R.pkl')
    n=len(R); bar=norm.isf(.05/n); print('signal/moment pairs judged',n,'bar',round(bar,2)); pd.set_option('display.width',250)
    print(R.sort_values('zjudge',ascending=False)[['signal','sec','dir','ntune','njudge','ztune','zjudge','zlag','hit_t','hit_j','bets_j','pl_t','pl_j','se_j','fav_j','cha_j','favhit_j','brier','sets']].round(2).to_string(index=False))
    print('judged z: mean',R.zjudge.mean().round(2),'share above 0',(R.zjudge>0).mean().round(2),'above 2:',(R.zjudge>2).sum(),'below -2:',(R.zjudge<-2).sum()); print('profit above zero in judged part',(R.pl_j>0).sum(),'of',n)
