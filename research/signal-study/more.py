import json,glob,numpy as np,pandas as pd
D=pd.read_pickle('D.pkl'); bn=pd.read_pickle('bn.pkl').set_index('ts'); X=pd.read_pickle('X.pkl'); bs=pd.read_pickle('bs.pkl')
R='/home/claude/mannoj93-spec/jbm-desk-data/data/'
def ser(name,key):
    r=[]
    for p in sorted(glob.glob(R+'series/'+name+'/*.jsonl')):
        for l in open(p):
            z=json.loads(l); 
            if z.get('sym','BTCUSDT')!='BTCUSDT': continue
            r.append((z['t']//1000//60*60,z['f'][key]))
    q=pd.Series(dict(r)).sort_index(); return q
def bars(name):
    r={}
    for p in sorted(glob.glob(R+'prices/'+name+'/*.jsonl')):
        for l in open(p):
            for z in json.loads(l)['bars']: r[z[0]//1000]=z
    q=pd.DataFrame(list(r.values())); q.index=(q[0]//1000).astype('int64'); return q.sort_index()
ix=bn.index; sg=X.sg.reindex(ix); px=bn.close; M=pd.DataFrame(index=ix)
def dev(a,b): # gap between two exchanges against its own last hour, in units of a 1-minute move
    g=np.log(a/b); return (g-g.shift(1).rolling(60,min_periods=40).median())/(sg/px)
M['Binance ahead of Bitstamp']=dev(px,bs.c.reindex(ix))
cb=pd.read_parquet('/home/claude/hist/J0shusmc_Kalshi-BTC/x/btc_usd_1m_coinbase.parquet'); cb.index=pd.to_datetime(cb.ts,utc=True).astype('int64')//10**(9 if pd.to_datetime(cb.ts,utc=True).dt.unit=='ns' else {'us':6,'ms':3,'s':0}[pd.to_datetime(cb.ts,utc=True).dt.unit])
h=json.load(open('/home/claude/dirtyracer11/kalshi-btc-moniter/research-status/spot-horizons.json'))['rows']; h=pd.Series({int(k):v['close'] for k,v in h.items()}).sort_index()
def chk(c,n):
    r=np.log(c.reindex(ix)).diff(); q=np.log(px).diff(); print(n,len(c),pd.to_datetime([c.index[0],c.index[-1]],unit='s').tolist(),{k:round(q.shift(k).corr(r),3) for k in(-1,0,1)},'(k=1: Binance a minute earlier)')
chk(cb.close,'coinbase summer'); chk(h,'coinbase december')
c=pd.concat([cb.close,h]).groupby(level=0).last().reindex(ix)
M['Coinbase ahead of Binance']=dev(c,px); M['Coinbase ahead of Bitstamp']=dev(c,bs.c.reindex(ix))
pp=bars('binance_klines_1m_BTCUSDT_perp'); print('perp',len(pp),pd.to_datetime([pp.index[0],pp.index[-1]],unit='s').tolist())
pc=pp[4].reindex(ix); v,tb=pp[5].reindex(ix),pp[8].reindex(ix); print('perp fields',pp.iloc[0].tolist()[:10])
for n in(1,5,15): M[f'Futures buyer/seller flow {n} min']=2*tb.rolling(n).sum()/v.rolling(n).sum()-1
M['Futures ahead of spot']=dev(pc,px)
ff=lambda q,lagm: q.reindex(ix.union(q.index)).ffill(limit=90 if lagm else None).reindex(ix).shift(lagm)  # shift = minutes held back so it was certainly published
fu=ser('binance_funding_settled','funding_settled_8h'); print('funding',len(fu),fu.describe()[['mean','std']].tolist()); M['Funding rate (last settled)']=ff(fu,0).where(ix>=fu.index[0])
oi=ser('binance_openInterestHist_5m','sumOpenInterest'); print('open interest',len(oi),pd.to_datetime([oi.index[0],oi.index[-1]],unit='s').tolist())
O=ff(oi,5); 
for n in(5,15,60): M[f'Open interest change {n} min']=np.log(O/O.shift(n))*1e4
M['Open interest change 15 x price move']=M['Open interest change 15 min']*np.sign(np.log(px/px.shift(15)))
for a,nm in(('globalLongShortAccountRatio','All accounts'),('topLongShortAccountRatio','Top accounts'),('topLongShortPositionRatio','Top positions')):
    q=np.log(ff(ser('binance_'+a+'_5m','longShortRatio'),5)); M[f'Long/short ratio: {nm}']=(q-q.rolling(1440,min_periods=720).mean())/q.rolling(1440,min_periods=720).std(); M[f'Long/short 15-min change: {nm}']=(q-q.shift(15))/q.rolling(1440,min_periods=720).std()
M.to_pickle('M.pkl'); t=D.open.values+D.sec.values
for k in(0,1):
    A=M.reindex(t-60-60*k).reset_index(drop=True); A.columns=[f'{c}|{k}' for c in A.columns]; D=pd.concat([D,A],axis=1)
lm=np.log(D.mid.clip(1,99)/(100-D.mid.clip(1,99)))
D['Kalshi price change 1 min|0']=D.mid-D.m1; D['Kalshi price change 2-3 min|0']=D.mid-D.m2
D['Kalshi best-offer size imbalance|0']=np.log(D.ds.clip(lower=1)/D.us.clip(lower=1)) # more Down than Up offered -> reads as demand for Up
fav=np.sign(D.mid-50); ny=pd.to_datetime(D.open,unit='s',utc=True).dt.tz_convert('America/New_York'); hr=ny.dt.hour+ny.dt.minute/60; wk=ny.dt.dayofweek>=5; D['us_open']=((hr>=9.5)&(hr<16)&~wk).values; D['weekend']=wk.values
D['Lean on favorite: strength|0']=lm; D['Lean on favorite: wide spread|0']=fav*(D.spread-1.0)
D['Lean on favorite: high ATR|0']=lm*(D.atr_rank-.5); D['Lean on favorite: narrow bands|0']=lm*(.5-D.width_rank); D['Lean on favorite: US session|0']=lm*np.where(D.us_open,.5,-.5); D['Lean on favorite: weekend|0']=lm*np.where(wk,.5,-.5)
T=pd.read_pickle('/home/claude/pm/T.pkl'); T['open']=T.close//1000-900; mp=T.set_index('open').pUp; q=(D.set=='live')&(D.sec==120); D.loc[q,'pold']=D.open[q].map(mp).values
fee=lambda p:np.ceil(7*(p/100)*(1-p/100)-1e-9); D['pu']=100*D.y-D.up-fee(D.up); D['pd']=100*(1-D.y)-D.dn-fee(D.dn)
D['favpnl']=np.where(D.mid>50,D.pu,np.where(D.mid<50,D.pd,0.)); eu=100*D.pold-D.up-fee(D.up); ed=100*(1-D.pold)-D.dn-fee(D.dn); D['chside']=np.where((eu>=3)&(eu>=ed),1,np.where(ed>=3,-1,0)); D['chpnl_here']=np.where(D.chside>0,D.pu,np.where(D.chside<0,D.pd,0.))
c2=D[D.sec==120].set_index('open'); D['chpnl']=D.open.map(c2.chpnl_here).fillna(D.chpnl_here); D['chbet']=D.open.map((c2.chside!=0)).fillna(D.chside!=0).astype(bool)
D.to_pickle('E.pkl'); n=[c for c in D if c.endswith('|0')]; print(len(n),'signals')
print(D.groupby(['set','sec'])[[c for c in n if c in [m+'|0' for m in M.columns] or 'Kalshi' in c]].count().T.to_string())
