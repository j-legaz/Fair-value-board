import sys; sys.path.insert(0,'/home/claude/kal'); from eng import *
D=pd.read_pickle('D.pkl'); X=pd.read_pickle('/home/claude/fwd/X4.pkl')
for s in(120,300,420,600):
    e=(D[f'p{s}_4']-D[f'p{s}_0']).abs().dropna()*100; print(f'{s//60} min: {len(e)} windows, stale vs fresh chance: typical {e.median():.2f} pts, mean {e.mean():.2f}, 95% within {e.quantile(.95):.1f}, worst {e.max():.1f}')
y=D.y.astype(float); ok=D.p120_4.notna()&D.p120_0.notna(); d=((D.p120_4-y)**2-(D.p120_0-y)**2)[ok]; print('error stale %.5f fresh %.5f diff %.5f t %.1f n %d'%(((D.p120_4-y)**2)[ok].mean(),((D.p120_0-y)**2)[ok].mean(),d.mean(),d.mean()/d.std()*len(d)**.5,ok.sum()))
L=X[X.pNew.notna()]; e=(L.pUp-L.pNew).abs()*100; print('live windows with both',len(L),'mean gap %.2f 95%% %.1f worst %.1f'%(e.mean(),e.quantile(.95),e.max())); L=L.assign(d=pd.to_datetime(L.close-900000,unit='ms').dt.strftime('%m-%d')); print(e.groupby(L.d).mean().round(2).to_dict())
def pk(p,u,d,m=3):
    if not(0<u<100 and 0<d<100): return None
    a=[100*p-u-fee(u),100*(1-p)-d-fee(d)]; s=0 if a[0]>=a[1] else 1; return ('up','down')[s] if round(a[s],2)>=m else None
a=[pk(r.pUp,r.upAsk,r.downAsk) for r in L.itertuples()]; b=[pk(r.pNew,r.upAsk,r.downAsk) for r in L.itertuples()]; print('3c picks now',sum(x is not None for x in a),'fresh',sum(x is not None for x in b),'same',sum(x==y and x is not None for x,y in zip(a,b)),'opposite',sum(x is not None and y is not None and x!=y for x,y in zip(a,b)))
print('\nshape: error when the spread is multiplied by k (fresh prices, all rebuilt windows)')
from scipy.special import ndtri
for s in(120,300,600):
    p=D[f'p{s}_0'].clip(.0005,.9995); o=p.notna(); zz=ndtri(p[o]); yy=y[o]; print(s//60,'min',{k:round(float(((ndtr(zz/k)-yy)**2).mean()),5) for k in(.8,.85,.9,.95,1,1.05,1.1)})
