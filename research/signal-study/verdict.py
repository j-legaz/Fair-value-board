import pandas as pd,numpy as np,re
from scipy.stats import norm
R=pd.read_pickle('R.pkl'); F=pd.read_pickle('FRESH.pkl').set_index(['signal','sec']); B=pd.read_pickle('BIG2.pkl').set_index(['signal','sec']); bar=norm.isf(.05/len(R))
def ok_sets(s): 
    v=[(float(a),int(b)) for a,b in re.findall(r':([+-][\d.]+)\((\d+)\)',s)]; return all(a>0 for a,b in v if b>=300)
def verdict(r):
    if r.zjudge>=bar and r.pl_j>0 and r.pl_j>r.fav_j+1e-9 and r.pl_j>r.cha_j and ok_sets(r.sets) and r.zlag>=2: return 'ADOPT'
    if r.njudge<1000: return 'KEEP (thin)'
    if r.zjudge>=2 and r.pl_j>0: return 'KEEP'
    return 'KILL'
R['verdict']=R.apply(verdict,axis=1); print('bar',bar.round(2)); print('all pairs',R.verdict.value_counts().to_dict())
print(R[R.zjudge>=bar][['signal','sec','zjudge','pl_j','fav_j','cha_j','zlag','sets','verdict']].round(3).to_string())
best=R.sort_values('ztune',ascending=False).drop_duplicates('signal'); best=best.sort_values('zjudge',ascending=False); print('one moment a signal, picked on the tuning part:',best.verdict.value_counts().to_dict())
print(best[best.verdict!='KILL'][['signal','sec','dir','njudge','zjudge','hit_j','pl_t','pl_j','fav_j','cha_j','verdict']].round(2).to_string())
print('adding the signal made Kalshi\'s forecast better in the later part:',(R.brier<0).sum(),'of',len(R),' median change',R.brier.median().round(3),'best',R.brier.min().round(2),'worst',R.brier.max().round(2),'(x1000; Kalshi itself is about 187 to 222)')
R.to_pickle('V.pkl'); best.to_pickle('Vbest.pkl')
order={'ADOPT':0,'KEEP':1,'KEEP (thin)':2,'KILL':3}
def row(r):
    f=F.loc[(r.signal,r.sec)] if (r.signal,r.sec) in F.index else None; b=B.loc[(r.signal,r.sec)] if (r.signal,r.sec) in B.index else None
    return f"| {r.signal} | {r.sec//60} min, {r.dir} | {r.ntune:,} / {r.njudge:,} | {r.hit_t:.1f} / {r.hit_j:.1f} | {r.pl_t:+.1f} / **{r.pl_j:+.1f}** ± {1.96*r.se_j:.1f} | {r.cha_j:+.1f} | {r.fav_j:+.1f} | {r.zjudge:+.1f} | {r.verdict} |"
best['o']=best.verdict.map(order); open('table.md','w').write('\n'.join(row(r) for r in best.sort_values(['o','zjudge'],ascending=[True,False]).itertuples())); print(open('table.md').read())
