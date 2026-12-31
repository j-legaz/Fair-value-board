import sys,pickle,math,numpy as np,pandas as pd
s=sys.argv[1]; m=pd.read_pickle(f'M/{s}.pkl'); D=pickle.load(open(f'sure/{s}.pkl','rb')); R=[]
for t,o,y,v in zip(m.tk,m.o,m.result=='yes',m.vol):
    for r in D.get(t,[]):
        if r[4] is None or r[8] is None: continue
        k=(r[0]-o)//60; u,d=round(100*r[8],1),round(100*(1-r[4]),1)
        if u!=d and 0<max(u,d)<100: p=max(u,d); w=(u>d)==y; R.append((t,o,k,p,w,(100 if w else 0)-p-7*p/100*(1-p/100),u+d-100))
R=pd.DataFrame(R,columns='t o k p w r sp'.split()); R['day']=(R.o-18000)//86400; R.to_pickle(f'{s}_all.pkl')
def c(q):
    if len(q)<30: return '    few     '
    se=math.sqrt((q.p*(100-q.p)).sum())/len(q); g=(q.r-q.r.mean()).groupby(q.day).sum(); return f'{q.r.mean():+5.2f}±{1.96*max(se,math.sqrt((g**2).sum())/len(q)):.2f}({len(q)})'
print(s,'favorite bought at the ask, $100 order fee: rows = price, columns = minute'); bands=[(50,60),(60,70),(70,80),(80,85),(85,90),(90,95),(95,97),(97,98.5),(98.5,100)]
ks=[2,4,5,6,7,8,9,10,11,12,13]; print('           '+''.join(f'{k:>18d}' for k in ks))
for a,b in bands: print(f'{a:5}-{b:<5}'+''.join(f'{c(R[(R.k==k)&(R.p>=a)&(R.p<b)]):>18s}' for k in ks))
print('95 and up  '+''.join(f'{c(R[(R.k==k)&(R.p>=95)]):>18s}' for k in ks))
q=R[(R.k==8)&(R.p>=95)]; et=pd.to_datetime(q.o,unit='s').dt.tz_localize('UTC').dt.tz_convert('America/New_York')
print('\nminute 8, 95 and up, by month'); print(q.groupby(et.dt.strftime('%Y-%m')).agg(n=('w','size'),lost=('w',lambda x:(~x).sum()),paid=('p','mean'),r=('r','mean')).round(2).to_string())
h=et.dt.hour//4*4; print(q.groupby(h).agg(n=('w','size'),lost=('w',lambda x:(~x).sum()),paid=('p','mean'),r=('r','mean'),sp=('sp','median')).round(2).to_string()); print(q.groupby(et.dt.day_name()).agg(n=('w','size'),lost=('w',lambda x:(~x).sum()),r=('r','mean')).round(2).to_string())
print('spread of these', q.sp.describe().round(2).to_dict())
