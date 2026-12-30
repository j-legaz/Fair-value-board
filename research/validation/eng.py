import pandas as pd,numpy as np,math,pickle
from scipy.special import ndtr
M=pd.read_pickle('/home/claude/kal/M.pkl'); C=pickle.load(open('/home/claude/kal/C.pkl','rb'))
fee=lambda p:math.ceil(7*(p/100)*(1-p/100)-1e-9)
def sec_grid(S,a,b,maxold=30):
    idx=np.arange(a,b+1); out={}
    for ex in('cb','kr'):
        s=S[ex]; s=s[(s.index>=a-maxold)&(s.index<=b)]; pos=np.searchsorted(s.index.values,idx,side='right')-1; v=np.where(pos>=0,s.values[np.maximum(pos,0)],np.nan); old=idx-np.where(pos>=0,s.index.values[np.maximum(pos,0)],-1e9); v[old>maxold]=np.nan; out[ex]=v
    return idx,out
lam=.94**np.arange(120)
def sigma(cl):   # minute closes oldest first; dollars over one second
    d=np.diff(cl[-121:])[::-1]; 
    if len(d)<30 or np.isnan(d).any(): return np.nan
    w=lam[:len(d)]; return max(math.sqrt((w*d*d).sum()/w.sum()),cl[-1]*2/60000)/math.sqrt(60)
def cand(tk,o,s):
    for r in C.get(tk,[]):
        if r[0]==o+s and r[8] is not None and r[4] is not None: return round(100*r[8],1),round(100*(1-r[4]),1)
    return np.nan,np.nan
def run(P,sig_close,wins,looks=(120,300,420,600),lags=(0,4),pre=None):
    """P: Series second->price (our price). sig_close: Series minute-end second -> close. wins: rows of M."""
    pv=P.values; p0=P.index[0]; g=lambda t:pv[t-p0] if 0<=t-p0<len(pv) else np.nan
    sv=sig_close; bas=[]; rows=[]
    for r in wins.itertuples():
        o=r.o; tgt=r.strike; b=np.nan
        a=o-60-p0; 
        if pre is not None: m=pre.get(o,np.nan)
        else: m=np.nanmean(pv[a:a+60]) if a>=0 and a+60<=len(pv) and np.isfinite(pv[a:a+60]).sum()>40 else np.nan
        if tgt and np.isfinite(m) and abs(tgt-m)<.003*tgt: b=tgt-m; bas.append((o,b))
        near=[x for t,x in bas if t>o-10800][-8:]; bs=float(np.median(near)) if near else 0.0
        e=dict(tk=r.tk,o=o,c=r.c,target=tgt,final=r.final,y=r.result=='yes',basis=bs,b=b)
        for s in looks:
            sp=g(o+s); up,dn=cand(r.tk,o,s); e[f'sp{s}']=sp; e[f'up{s}']=up; e[f'dn{s}']=dn
            for L in lags:
                end=o+s-60*L; cl=sv.reindex(np.arange(end-60*120,end+1,60)).values; sg=sigma(cl); e[f'sg{s}_{L}']=sg*math.sqrt(60)
                left=900-s; e[f'p{s}_{L}']=float(ndtr((sp+bs-tgt)/(sg*math.sqrt(left-40)))) if np.isfinite(sp) and np.isfinite(sg) and tgt else np.nan
        rows.append(e)
    return pd.DataFrame(rows)
def bets(d,pc,s=120,m=3,cap=None,fav=False):
    out=[];ix=[]
    for i,u,dn,p,y in zip(d.index,d[f'up{s}'],d[f'dn{s}'],d[pc] if pc else np.zeros(len(d)),d.y):
        if not(0<u<100 and 0<dn<100): continue
        if fav:
            if u==dn or max(u,dn)>(cap or 100): continue
            sd=0 if u>dn else 1; a=max(u,dn)
            if a+fee(a)>=100: continue
        else:
            if p!=p: continue
            e=[100*p-u-fee(u),100*(1-p)-dn-fee(dn)]; sd=0 if e[0]>=e[1] else 1; a=(u,dn)[sd]
            if round(e[sd],2)<m: continue
        out.append((100 if (sd==0)==y else 0)-a-fee(a)); ix.append(i)
    return np.array(out,float),ix
def st(x,days=None):
    n=len(x)
    if n<2: return f'{n:5d} bets'
    x=np.asarray(x); s=f'{n:5d} bets {x.mean():+6.2f} ± {1.96*x.std(ddof=1)/math.sqrt(n):4.1f}'
    if days is not None:
        g=pd.DataFrame(dict(x=x-x.mean(),d=days)).groupby('d').x.sum().values; k=len(g); s+=f' (by day ± {1.96*math.sqrt((g**2).sum()*k/max(k-1,1))/n:4.1f})'
    return s
