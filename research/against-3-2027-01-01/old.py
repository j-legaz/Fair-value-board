import pandas as pd,numpy as np,math
a=pd.read_csv('/home/claude/bs/h.csv.gz'); b=pd.read_csv('/home/claude/btc1m/latest2.csv'); d=pd.concat([a,b]).drop_duplicates('timestamp',keep='last').sort_values('timestamp'); d=d[d.timestamp>=1451606400]; d['timestamp']=d.timestamp.astype('int64')
print('minutes',len(d),pd.to_datetime(d.timestamp.iloc[[0,-1]],unit='s').tolist())
m=pd.Series(d[['open','high','low','close']].mean(axis=1).values,index=d.timestamp.values); liq=pd.Series(d.volume.values,index=d.timestamp.values)
g=np.arange(d.timestamp.iloc[0]//900*900+900,d.timestamp.iloc[-1],900); S=m.reindex(g-60).values            # average price of the minute before each quarter hour: the target and the closing average
X=pd.DataFrame(dict(o=g[:-1],s=S[:-1],e=S[1:])); X['mv']=(X.e/X.s-1)*100; X['up']=X.e>=X.s; good=X.mv.notna()
v=X.mv.abs(); X['vola']=v.shift(1).rolling(8,min_periods=6).mean(); up=X.up.values; n=np.zeros(len(X),int)
for i in range(1,len(X)):
    if not good[i-1]: n[i]=0
    elif n[i-1]>0 and up[i-1]==up[i-2]: n[i]=n[i-1]+1
    else: n[i]=1
X['n']=n; X['last']=np.r_[False,up[:-1]]; t=pd.to_datetime(X.o,unit='s',utc=True).dt.tz_convert('America/New_York'); X['h']=t.dt.hour; X['y']=t.dt.year; X['day']=t.dt.strftime('%Y-%m-%d'); X=X[good&(X.y>=2016)]; X['era']=np.where(X.o>=1765400000,'Kalshi year',X.y.astype(str))
X['jump']=X.vola>X.groupby('era').vola.transform('median'); X['rev']=(X.up!=X['last'])*100.; R=X[(X.n>=3)&X.vola.notna()&(X.mv!=0)]
def ci(q):
    e=(q.rev-q.rev.mean()).groupby(q.day).sum(); k=len(e); return 1.96*math.sqrt((e**2).sum()*k/(k-1))/len(q)
ln=lambda q:f'{q.rev.mean():5.1f} ± {ci(q):3.1f} ({len(q)})'
A=R.jump&(R.h>=12)&(R.h<18); O=R.jump&~((R.h>=12)&(R.h<18)); C=~R.jump&(R.h>=12)&(R.h<18)
print('how often the next window goes the other way after 3+ the same (%)\nera | jumpy, noon-6 | jumpy, other hours | calm, noon-6 | gap jumpy noon-6 minus other hours')
def gap(q): a,b=q[A.loc[q.index]],q[O.loc[q.index]]; return f'{a.rev.mean()-b.rev.mean():+5.1f} ± {math.hypot(ci(a),ci(b)):3.1f}'
for e,q in R.groupby('era'): print(e,'|',ln(q[A.loc[q.index]]),'|',ln(q[O.loc[q.index]]),'|',ln(q[C.loc[q.index]]),'|',gap(q))
P=R[R.era!='Kalshi year']
for nm,q in(('2016-2025 before Kalshi',P),('2021-2025',P[P.y>=2021]),('2023-2025',P[P.y>=2023])): print(nm,'|',ln(q[A.loc[q.index]]),'|',ln(q[O.loc[q.index]]),'|',ln(q[C.loc[q.index]]),'|',gap(q))
print('\njumpy, by two-hour block: 2021-2025 | Kalshi year')
for h in range(0,24,2): f=lambda q:q[q.jump&(q.h>=h)&(q.h<h+2)]; print(f'{h:02d}-{h+2:02d}',ln(f(P[P.y>=2021])),'|',ln(f(R[R.era=='Kalshi year'])))
print('\njumpy noon-6 by run length, 2021-2025 | Kalshi year')
Z=X[X.vola.notna()&(X.mv!=0)&X.jump&(X.h>=12)&(X.h<18)]
for a,b in((1,1),(2,2),(3,3),(4,4),(5,99)): f=lambda q:q[(q.n>=a)&(q.n<=b)]; print(a,ln(f(Z[(Z.y>=2021)&(Z.era!='Kalshi year')])),'|',ln(f(Z[Z.era=='Kalshi year'])))
