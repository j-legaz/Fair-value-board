# sizing and "always switch to the best one" on Bitcoin's year and the live days
import pickle,numpy as np,pandas as pd,warnings; warnings.filterwarnings('ignore')
from data import T0; from run import fee,ci
A=pickle.load(open('A.pkl','rb')); D=pickle.load(open('D.pkl','rb'))['BTC']; q=A['BTC']['3+ in a row, as the board does it'][1].copy(); q['n']=D.n.values[q.i.values]
dd=lambda x:(x.cumsum().cummax().clip(lower=0)-x.cumsum()).max()
def sz(nm,w):
    for p,z in(('year',q[q.o<T0]),('live',q[q.o>=T0])):
        s=w(z); per=(7*z.a/100*(1-z.a/100)); r=(np.where(z.w,100,0)-z.a-per)/(z.a+per)*s    # dollars, stake s, $100-order fee
        r=pd.Series(r); print(f'{nm:44s} {p} bets {len(z):5d} staked ${s.sum():>9,.0f} result ${r.sum():>8,.0f} = {100*r.sum()/s.sum():+5.1f}% of money staked, worst drop ${dd(r):,.0f}, biggest bet ${s.max():,.0f}')
sz('$20 every bet',lambda z:pd.Series(20.,index=z.index)); sz('double each time the run goes on (20,40,80..)',lambda z:20.*2**(z.n.clip(upper=12)-3)); sz('add $20 each time the run goes on',lambda z:20.*(z.n-2)); sz('half each time the run goes on',lambda z:20./2**(z.n-3))
# walk forward: each month use the variation with the best average so far (100+ bets), held-to-end and exits alike
M=sorted(D.mon.unique()); out=[];ch=[]
al={n:v[1].assign(mon=D.mon.values[v[1].i.values]) for n,v in A['BTC'].items()}
for j,m in enumerate(M[2:],2):
    b=[(x.r[x.mon<m].mean(),n) for n,x in al.items() if (x.mon<m).sum()>=100]; s,n=max(b); x=al[n]; z=x[x.mon==m]; out.append(z); ch.append((m,n,round(s,1),len(z),round(z.r.mean(),1)))
o=pd.concat(out); print('\nswitch every month to the best so far:',len(o),'bets %+.2f ± %.2f'%(o.r.mean(),ci(o))); [print('  ',c) for c in ch]
R=pd.read_pickle('R.pkl'); ok=R[R.n>=300]; print('\nvariations',len(R),'| with 300+ bets',len(ok),'| Bitcoin year above zero',(ok.y>0).sum(),'| beyond range',(ok.y>ok.pm).sum(),list(ok.name[ok.y>ok.pm]),'| below zero beyond range',(ok.y<-ok.pm).sum(),'| above zero on both halves, Ethereum and metals',list(ok.name[(ok.h1>0)&(ok.h2>0)&(ok.eth>0)&(ok.met>0)]))
print('new ones',(R.group.str.startswith('new')).sum(),'old ones',(R.group.str.startswith('old')).sum()); g=ok; print('link halves',np.corrcoef(g.h1,g.h2)[0,1].round(2),'BTC-ETH',np.corrcoef(g.y,g.eth)[0,1].round(2),'BTC-metals',np.corrcoef(g.y,g.met)[0,1].round(2)); g=g[g.nl>=20]; print('BTC year-live',np.corrcoef(g.y,g.live)[0,1].round(2),len(g))
l=q[q.o>=T0]; print('live base at minute mark',len(l),l.w.sum(),l.r.sum(),round(l.r.mean(),1),round(ci(l),1))
