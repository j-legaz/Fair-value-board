import pandas as pd,numpy as np,math
J=pd.read_pickle('/home/claude/kal/J.pkl').sort_values('c').reset_index(drop=True); J['Y']=J.result_k=='yes'; fee=lambda p:math.ceil(7*(p/100)*(1-p/100)-1e-9)
def rule(r,m):
    u,d=r.upAsk,r.downAsk
    if m in('fav','f55'):
        if u==d or (m=='f55' and max(u,d)>55): return None
        s='up' if u>d else 'down'; a=max(u,d); return s,a
    e=[100*r.pUp-u-fee(u),100*(1-r.pUp)-d-fee(d)]; k=0 if e[0]>=e[1] else 1
    return (('up','down')[k],(u,d)[k]) if round(e[k],2)>=m else None
def score(n,m):
    x=[]; w=0
    for r in J.head(n).itertuples():
        q=rule(r,m)
        if not q: continue
        win=(q[0]=='up')==r.Y; w+=win; x.append((100 if win else 0)-q[1]-fee(q[1]))
    x=np.array(x); return len(x),w,round(x.sum(),1),round(x.mean(),1)
def a3(n):
    t=J.head(n); y=t.Y.values; o=t.c.values; x=[]; w=0
    for i in range(3,n):
        if o[i]-o[i-3]==2700 and y[i-1]==y[i-2]==y[i-3]: s='down' if y[i-1] else 'up'; a=t.downAsk.values[i] if s=='down' else t.upAsk.values[i]; win=(s=='up')==y[i]; w+=win; x.append((100 if win else 0)-a-fee(a))
    return len(x),w,round(sum(x),1)
T=[('Dec 24, 164 windows','any edge',164,0,(77,47,None,6.5)),('Dec 25, 221','any edge',221,0,(100,59,None,None)),('Dec 25, 221','favorite',221,'fav',(221,150,None,None)),('Dec 25, 221','3c',221,3,(27,18,None,None)),('Dec 26, 327','favorite',327,'fav',(327,226,None,2.8)),('Dec 26, 327','any edge',327,0,(145,80,None,.1)),('Dec 26, 327','3c',327,3,(43,26,None,-.5)),('Dec 27, 442','favorite',442,'fav',(442,305,1378,3.1)),('Dec 27, 442','55c favorite',442,'f55',(96,66,1304,None)),('Dec 28, 517','3c',517,3,(85,51,-207.3,None)),('Dec 28, 517','any edge',517,0,(245,130,-879.9,None)),('Dec 28, 517','favorite',517,'fav',(517,351,939.1,1.8)),('Dec 29, 642','3c',642,3,(97,58,-275,-2.8)),('Dec 29, 642','any edge',642,0,(307,162,-1219,-4.0)),('Dec 29, 642','favorite',642,'fav',(642,429,329,.5)),('Dec 30, 732','3c',732,3,(112,None,None,-3.0)),('Dec 30, 732','55c favorite',732,'f55',(150,95,None,8.3))]
print('time of window n:',{n:pd.to_datetime(J.c[n-1]-18000,unit='s').strftime('%m-%d %H:%M') for n in(164,221,327,442,517,642,732)})
for nm,s,n,m,q in T:
    g=score(n,m); ok=all(b is None or abs(a-b)<=(.051 if i==3 else 1.01 if i==2 else 0) for i,(a,b) in enumerate(zip(g,q))); print('OK ' if ok else 'DIFF',nm,s,'published',q,'recount',g)
print('against 3 at 221',a3(221),'published 29 of 51')
k=J.head(732); mid=(k.upAsk+100-k.downAsk)/200; y=k.Y.astype(float); print('forecast error board %.4f Kalshi %.4f'%(((k.pUp-y)**2).mean(),((mid-y)**2).mean()))
b=[(r,rule(r,3)) for r in J.itertuples()]; b=[(r,q) for r,q in b if q]; print('3c bets',len(b)); pd.DataFrame([(pd.to_datetime(r.c,unit='s').strftime('%Y-%m-%dT%H:%MZ'),q[0],q[1],fee(q[1]),'up' if r.Y else 'down',(100 if (q[0]=='up')==r.Y else 0)-q[1]-fee(q[1])) for r,q in b],columns='close side ask fee result pnl'.split()).to_csv('/home/claude/kal/bets3.csv',index=False)
