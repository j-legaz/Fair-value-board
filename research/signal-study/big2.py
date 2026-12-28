# Same two-year test, twice as strict: (a) result measured on Binance itself, (b) result on Bitstamp with Binance's fresher price also in the baseline.
import numpy as np,pandas as pd
from scipy.special import ndtr
from scipy.stats import norm
S=pd.read_pickle('S.pkl'); bn=pd.read_pickle('bn.pkl').set_index('ts'); bs=pd.read_pickle('bs.pkl'); X=pd.read_pickle('X.pkl')
op=np.arange(1736294400,int(bs.index[-1])-900,900); op=op[op%900==0]
bav=(bn.open+bn.high+bn.low+bn.close)/4; adj=(bs.c.reindex(bn.index)/bn.close).shift(1).rolling(60,min_periods=30).median()
def irls(B,y):
    g=np.zeros(B.shape[1])
    for _ in range(15):
        h=1/(1+np.exp(-B@g)); w=h*(1-h); g+=np.linalg.solve((B*w[:,None]).T@B+1e-9*np.eye(len(g)),B.T@(y-h))
    return g
out=[]
if __name__!="__main__": S=S.iloc[:0:1] if False else S
for sec in(120,300):
    t=op+sec; A=S.reindex(t-60); sgb=X.sg.reindex(t-60).values; cb=bn.close.reindex(t-60).values
    zb=(cb-bav.reindex(op-60).values)/(sgb*np.sqrt((900-sec-40)/60)); yb=(bav.reindex(op+840).values>=bav.reindex(op-60).values)*1.; rb=np.sign(bav.reindex(op+840).values-cb)
    tg,fi,sp=bs.avg.reindex(op-60).values,bs.avg.reindex(op+840).values,bs.c.reindex(t-60).values; z1=(sp-tg)/(sgb*np.sqrt((900-sec-40)/60)); f2=cb*adj.reindex(t-60).values; z2=(f2-tg)/(sgb*np.sqrt((900-sec-40)/60)); ys=(fi>=tg)*1.; rs=np.sign(fi-f2)
    for tag,Zs,y,rem in(('binance',[zb],yb,rb),('bitstamp',[z1,z2],ys,rs)):
        C=[np.ones(len(op))]
        for z in Zs: z=np.clip(z,-3,3); C+= [z,z**3/9]
        B=np.c_[tuple(C)]; ok=np.isfinite(B).all(1); yr=op>=1767225600
        g=irls(B[ok&~yr],y[ok&~yr]); h=1/(1+np.exp(-np.where(np.isfinite(B),B,0)@g))
        for nm in S.columns:
            x=A[nm].values.astype(float); k=ok&np.isfinite(x); tu,ju=k&~yr,k&yr; lim=np.nanpercentile(abs(x[tu]),99); x=np.clip(x,-lim,lim)/np.sqrt(np.mean(np.clip(x[tu],-lim,lim)**2))
            def zz(m):
                w=h[m]*(1-h[m]); b=np.linalg.solve((B[m]*w[:,None]).T@B[m],(B[m]*w[:,None]).T@x[m]); r=x[m]-B[m]@b; return (r*(y[m]-h[m])).sum()/np.sqrt((r*r*w).sum())
            a,b=zz(tu),zz(ju); d=np.sign(a) or 1; on=k&(abs(x)>=max(np.quantile(abs(x[tu]),2/3),1e-9)); hit=lambda m:(np.sign(x[m&on])*d==rem[m&on]).mean()*100
            out.append(dict(tag=tag,signal=nm,sec=sec,dir='follow' if d>0 else 'fade',z25=abs(a),z26=b*d,hit25=hit(~yr),hit26=hit(yr)))
R=pd.DataFrame(out); P=R[R.tag=='binance'].merge(R[R.tag=='bitstamp'],on=['signal','sec'],suffixes=('','_s')); P['worst']=P[['z26','z26_s']].min(axis=1); P.loc[P.dir!=P.dir_s,'worst']=0
P.to_pickle('BIG2.pkl'); pd.set_option('display.width',220); print(P.sort_values('worst',ascending=False)[['signal','sec','dir','dir_s','z25','z26','z25_s','z26_s','hit25','hit26','hit25_s','hit26_s']].round(2).to_string(index=False)); print('bar',norm.isf(.05/len(P)).round(2),len(P))
