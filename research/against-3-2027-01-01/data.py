import pickle,math,numpy as np,pandas as pd
T0=1797989400; K=range(1,15); cols=[x for k in K for x in(f'u{k}',f'd{k}')]
def feat(D):
    D=D.sort_values('o').drop_duplicates('o').reset_index(drop=True); up=dict(zip(D.o,D.up)); n=[];l=[];l4=[]
    for o in D.o:
        a=up.get(o-900); c=0
        if a is not None:
            c=1
            while up.get(o-900*(c+1))==a and c<12: c+=1
        n.append(c); l.append(a); l4.append(''.join('?' if up.get(o-900*j) is None else 'U' if up[o-900*j] else 'D' for j in range(1,7)))   # newest first
    D['n']=n; D['last']=l; D['pat']=l4
    S=pd.Series(D.s.values,index=D.o.values); g=lambda k:S.reindex(D.o.values-k).values; s=D.s.values
    st=[g(900*j) for j in range(0,10)]; mv=[(st[j]/st[j+1]-1)*100 for j in range(9)]     # mv[0] = last window's move %, known at the open (targets chain)
    a=np.abs(np.vstack(mv[:8])); ok=np.isfinite(a).sum(0)>=6; vol=np.full(len(D),np.nan); vol[ok]=np.nanmean(a[:,ok],axis=0); D['vola']=vol
    D['m1'],D['m2'],D['m3']=[np.abs(x) for x in mv[:3]]; D['r3']=np.abs(mv[0]+mv[1]+mv[2])/vol; D['r1']=D.m1/vol; D['tr4']=(s/g(14400)-1)*100-(s/g(2700)-1)*100   # the 4 hours before the run of three
    V=pd.Series(D.vol.values,index=D.o.values); pv=V.reindex(D.o.values-900).values; med=V.rolling(96,min_periods=40).median().reindex(D.o.values-900).values; D['rv']=pv/med
    t=pd.to_datetime(D.o,unit='s',utc=True).dt.tz_convert('America/New_York'); D['h']=t.dt.hour; D['wk']=t.dt.dayofweek; D['day']=t.dt.strftime('%Y-%m-%d'); D['mon']=t.dt.strftime('%Y-%m')
    D['jump']=D.vola>D.vola[D.o<T0].median(); return D
def btc():
    F=pd.read_pickle('/home/claude/audit/F.pkl')
    ys=pd.read_pickle('/home/claude/trend/year.pkl')[['o','s']].rename(columns={'s':'ys'}); F=F.merge(ys,on='o',how='left'); F['s']=np.where(F.ys.notna(),F.ys,np.where(F.o>ys.o.max(),F.s,np.nan))
    F=pd.concat([F[['o','s','up','vol']+cols],pd.DataFrame(pickle.load(open('new.pkl','rb')))],ignore_index=True); return feat(F)
def eth():
    M=pd.read_pickle('/home/claude/kal/eth/KXETH15M_M.pkl'); C=pickle.load(open('/home/claude/kal/eth/KXETH15M_C.pkl','rb')); R=[]
    for tk,o,s,y,v in zip(M.tk,M.o,M.strike,M.result,M.vol):
        if y not in('yes','no') or s is None: continue
        a={}
        for r in C.get(tk,[]):
            k=(r[0]-o)//60
            if 1<=k<=14 and r[8] is not None and r[4] is not None: a[f'u{k}']=round(100*r[8],1); a[f'd{k}']=round(100*(1-r[4]),1)
        R.append(dict(o=o,s=float(s),up=y=='yes',vol=float(v or 0),**a))
    return feat(pd.DataFrame(R))
def metal(x):
    M=pd.read_pickle(f'/home/claude/other/M/KX{x}15M.pkl'); M=M[M.result.isin(['yes','no'])&M.strike.notna()]; A=pd.read_pickle(f'/home/claude/other/KX{x}15M_all.pkl'); y=dict(zip(M.o,M.result=='yes')); A=A[A.k.between(1,14)]
    uf=A.w.values==A.o.map(y).values; u=np.where(uf,A.p,100+A.sp-A.p).round(1); d=np.where(uf,100+A.sp-A.p,A.p).round(1); A=A.assign(u=u,d=d)
    P=A.pivot_table(index='o',columns='k',values=['u','d'],aggfunc='first'); P.columns=[f'{a}{b}' for a,b in P.columns]; P=P.reset_index()
    D=pd.DataFrame(dict(o=M.o,s=M.strike.astype(float),up=M.result=='yes',vol=M.vol.astype(float))).merge(P,on='o',how='left')
    for c in cols:
        if c not in D: D[c]=np.nan
    return feat(D)
METALS='GOLD SILVER PLATINUM PALLADIUM COPPER WTI BRENT NATGAS'.split()
if __name__=='__main__':
    d=dict(BTC=btc(),ETH=eth(),**{m:metal(m) for m in METALS}); pickle.dump(d,open('D.pkl','wb'))
    for k,v in d.items(): print(k,len(v),v.day.iloc[0],v.day.iloc[-1],'priced at 2:',v.u2.notna().sum(),'3+ runs',(v.n>=3).sum(),'up share',v.up.mean().round(3))
