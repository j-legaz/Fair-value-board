# One table for every window since Dec 10, 2025: official result, target, and both asking prices at the end of every minute (Kalshi's minute record)
import pickle,numpy as np,pandas as pd
M=pd.read_pickle('/home/claude/kal/M.pkl'); C=pickle.load(open('/home/claude/kal/C.pkl','rb')); LM,LC=pickle.load(open('live.pkl','rb'))[:2]
rows={}
for tk,o,s,r,v in zip(M.tk,M.o,M.strike,M.result,M.vol):
    if r not in('yes','no') or s is None: continue
    c={x[0]-o:x for x in C.get(tk,[])}; a=[np.nan]*28
    for m in range(1,15):
        x=c.get(60*m)
        if x and x[8] is not None and x[4] is not None: a[2*m-2]=round(100*x[8],1); a[2*m-1]=round(100*(1-x[4]),1)
    rows[o]=[o,float(s),r=='yes',float(v or 0)]+a
for m in LM:
    if m['result'] not in('yes','no') or m['strike'] is None: continue
    c=LC.get(m['tk'],{}); a=[np.nan]*28
    for k in range(1,15):
        x=c.get(60*k)
        if x and x[7] is not None and x[3] is not None: a[2*k-2]=round(100*x[7],1); a[2*k-1]=round(100*(1-x[3]),1)
    rows[m['o']]=[m['o'],float(m['strike']),m['result']=='yes',float(m['vol'] or 0)]+a
F=pd.DataFrame(list(rows.values()),columns=['o','s','up','vol']+[x for k in range(1,15) for x in(f'u{k}',f'd{k}')]).sort_values('o').reset_index(drop=True)
Y=pd.read_pickle('/home/claude/trend/year.pkl')[['o','bu','bd','u2','d2']].rename(columns={'u2':'yu2','d2':'yd2'}); F=F.merge(Y,on='o',how='left')
print(len(F),pd.to_datetime(F.o.iloc[[0,-1]],unit='s').tolist(),'minute-2 asks agree with year.pkl:',((F.u2==F.yu2)|F.yu2.isna()|F.u2.isna()).mean().round(4),'missing u2',F.u2.isna().sum()); F.to_pickle('F.pkl')
