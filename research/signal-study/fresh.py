# Weights learned on Jan 2025 - Jun 26 2026 (before any Kalshi window here); judged on every Kalshi window after it.
import numpy as np,pandas as pd
from scipy.stats import norm
from irls_only import irls
E=pd.read_pickle('E.pkl'); S=pd.read_pickle('S.pkl'); bn=pd.read_pickle('bn.pkl').set_index('ts'); bs=pd.read_pickle('bs.pkl'); X=pd.read_pickle('X.pkl'); CUT=1782400000
bav=(bn.open+bn.high+bn.low+bn.close)/4
def zed(op,sec): t=op+sec; return ((bn.close.reindex(t-60).values-bav.reindex(op-60).values)/(X.sg.reindex(t-60).values*np.sqrt((900-sec-40)/60))).clip(-3,3)
base=lambda z:np.c_[np.ones(len(z)),z,z**3/9]
def train(names,sec):
    op=np.arange(1736294400,CUT-1800,900); A=S[names].reindex(op+sec-60).values; z=zed(op,sec); y=(bav.reindex(op+840).values>=bav.reindex(op-60).values)*1.
    lim=np.nanpercentile(abs(A),99,axis=0); rms=np.sqrt(np.nanmean(np.clip(A,-lim,lim)**2,axis=0)); B=np.c_[base(z),np.clip(A,-lim,lim)/rms]; k=np.isfinite(B).all(1); return dict(names=names,sec=sec,lim=lim,rms=rms,g=irls(B[k],y[k]),line=np.quantile(abs(np.clip(A,-lim,lim)/rms)[k],[2/3,.9],axis=0))
def apply(m,d):
    A=np.clip(d[[n+'|0' for n in m['names']]].values.astype(float),-m['lim'],m['lim'])/m['rms']; L=np.c_[base(zed(d.open.values,m['sec'])),A]; v=L@m['g']; return 1/(1+np.exp(-v)),A
fee=lambda p:np.ceil(7*(p/100)*(1-p/100)-1e-9)
def bets(p,d,least):
    eu=100*p-d.up-fee(d.up); ed=100*(1-p)-d.dn-fee(d.dn); s=np.where((eu>=least)&(eu>=ed),1,np.where(ed>=least,-1,0)); return s,np.where(s>0,d.pu,np.where(s<0,d.pd,0.))
info=lambda x,y,p:(x*(y-p)).sum()/np.sqrt((x*x*p*(1-p)).sum())
def line(s,pn,d,ref): 
    k=s!=0; w=np.where(s>0,d.y,1-d.y)[k]; e=pn-ref; return f"{k.sum():5d} bets {w.mean()*100:5.1f}% {pn[k].mean():+6.2f} ±{1.96*pn[k].std()/np.sqrt(k.sum()):4.2f}"
if __name__=='__main__':
    TA=[c for c in S.columns]; rows=[]
    for sec in(120,300):
        d0=E[(E.sec==sec)].copy()
        for n in TA:
            d=d0[d0[n+'|0'].notna()]; m=train([n],sec); p,A=apply(m,d); w=m['g'][3]; x=A[:,0]*np.sign(w); q=d.mid.clip(1,99).values/100; y=d.y.values
            r=dict(signal=n,sec=sec,dir='follow' if w>0 else 'fade',weight=abs(w),n=len(d),z=info(x,y,q)); L=np.log(q/(1-q)); bb=0.
            for _ in range(6): h=1/(1+np.exp(-(L+bb*x))); bb+=(x*(y-h)).sum()/(x*x*h*(1-h)).sum()
            r['left']=bb/abs(w)
            for tag,i in(('third',0),('tenth',1)):
                on=abs(x)>=m['line'][i][0]; s=np.where(on,np.sign(x),0); pn=np.where(s>0,d.pu,np.where(s<0,d.pd,0.)); k=s!=0; r.update({'n_'+tag:k.sum(),'hit_'+tag:np.where(s>0,y,1-y)[k].mean()*100,'pl_'+tag:pn[k].mean(),'se_'+tag:pn[k].std()/np.sqrt(k.sum()),'fav_'+tag:d.favpnl.values[k].mean(),'ch_'+tag:d.chpnl.values[k].mean()})
            r['sets']=' '.join(f"{g}:{info(x[k],y[k],q[k]):+.1f}" for g in('summer','sept','dec','live') for k in[(d.set==g).values] if k.sum()>99); rows.append(r)
    R=pd.DataFrame(rows).sort_values('z',ascending=False); R.to_pickle('FRESH.pkl'); pd.set_option('display.width',260); print(R.round(2).to_string(index=False)); print('bar for',len(R),norm.isf(.05/len(R)).round(2))
