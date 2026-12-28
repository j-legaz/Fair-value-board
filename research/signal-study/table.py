import json,gzip,csv,math,collections,numpy as np,pandas as pd
from scipy.special import ndtr
from signals import build
bn=pd.read_pickle('bn.pkl').set_index('ts'); S,X=build(bn)
# independent leak check: rebuild with everything after a cut replaced by garbage; values up to the cut must not move
rng=np.random.default_rng(1); bad=0
for cut in rng.integers(20000,300000,4):
    z=bn.iloc[:300000].copy(); y=z.iloc[cut:]; 
    for q in('open','high','low','close','volume','taker_buy_volume'): z.iloc[cut:,z.columns.get_loc(q)]=y[q].values*rng.uniform(.5,1.5,len(y))
    s2,_=build(z); a,b=S.iloc[cut-600:cut].values,s2.iloc[cut-600:cut].values; bad+=int((~np.isclose(a,b,equal_nan=True,rtol=1e-9,atol=1e-9)).sum())
print('signals',S.shape[1],'values changed by scrambling the future:',bad)
s=pd.read_csv('/home/claude/btc1m/latest2.csv').drop_duplicates('timestamp').set_index('timestamp').sort_index(); s=s.reindex(range(int(s.index[0]),int(s.index[-1])+60,60)); s.close=s.close.ffill()
for c in('open','high','low'): s[c]=s[c].fillna(s.close)
bs=pd.DataFrame(dict(c=s.close,avg=(s.open+s.high+s.low+s.close)/4)); d=np.r_[0,np.diff(s.close.values)]; bs['ev']=pd.Series(d*d).ewm(alpha=.06,adjust=True).mean().values
bna=(bn.open+bn.high+bn.low+bn.close)/4
def fv(sp,tg,ev,sec): return ndtr((sp-tg)/(np.maximum(np.sqrt(ev),sp*2/60000)*np.sqrt((900-sec-40)/60)))
def prices(op):
    """target and final from the last-minute average before the open and the close (exchange stand-in for Kalshi's index)"""
    return bs.avg.reindex(op-60).values,bs.avg.reindex(op+840).values
rows=[]
# set 1: summer
seen=set()
for l in gzip.open('/home/claude/hist/theruviparambil_kalshi-btc-15m/r/data/windows.jsonl.gz','rt'):
    w=json.loads(l); op=int(pd.Timestamp(w['close']).timestamp())-900
    if op in seen: continue
    seen.add(op); Q={15-int(k):v for k,v in w['q'].items()}
    for sec in(120,300,420,600):
        q=Q.get(sec//60); p=Q.get(sec//60-1); p2=Q.get(sec//60-2)
        if not q or not(0<q[1]<=1 and 0<=q[0]<1) or q[1]<=q[0]: continue
        f=lambda z:(z[0]+z[1])/2*100 if z and 0<z[1]<=1 else np.nan
        rows.append(('summer',op,sec,w['y'],q[1]*100,100-q[0]*100,f(p),f(p2),np.nan,np.nan))
# set 2: September tape
q=collections.defaultdict(list)
for x in csv.DictReader(open('/home/claude/astanwa/kalshi-pair-tape/data/quotes.csv')):
    if x['yes_bid'] and x['yes_ask']: q[int(float(x['window_ts']))].append((float(x['secs_in']),float(x['yes_bid']),float(x['yes_ask'])))
res={int(x['window_ts']):x['result'] for x in csv.DictReader(open('/home/claude/astanwa/kalshi-pair-tape/data/btc15pair.csv')) if x['result'] in('yes','no')}
how=collections.Counter()
for op,v in q.items():
    v.sort(); tg,fi=prices(np.array([op])); last=[z for z in v if 840<=z[0]<=905]
    if op in res: y=int(res[op]=='yes'); how['given']+=1
    elif last and last[-1][2]<.08: y=0; how['last price']+=1
    elif last and last[-1][1]>.92: y=1; how['last price']+=1
    elif np.isfinite(fi[0]) and abs(fi[0]-tg[0])>.0003*tg[0]: y=int(fi[0]>=tg[0]); how['exchange']+=1
    else: how['dropped']+=1; continue
    for sec in(120,300,420,600):
        z=[k for k in v if sec<=k[0]<=sec+35]      # first look at or after the moment, so candles closed at the moment are older than the price
        if not z or z[0][2]<=z[0][1]: continue
        k=z[0]; pr=[g for g in v if k[0]-140<=g[0]<=k[0]-60]; m=lambda g:(g[1]+g[2])*50
        rows.append(('sept',op,sec,y,k[2]*100,100-k[1]*100,m(pr[-1]) if pr else np.nan,m(pr[0]) if pr else np.nan,np.nan,np.nan))
print('september results from',dict(how))
# set 3: December tape, 5 minutes in
o=json.load(open('/home/claude/dirtyracer11/kalshi-btc-moniter/research-status/live-paper.json'))['observations']
for w in o.values():
    e=w.get('quoteEvidence')
    if not e or w.get('predictionOutcome') not in('yes','no') or not 0<e['signalYesAsk']<=1 or e['signalYesAsk']<=e['signalYesBid']: continue
    rows.append(('dec',w['close']-900,300,int(w['predictionOutcome']=='yes'),e['signalYesAsk']*100,100-e['signalYesBid']*100,np.nan,(e['previousYesBid']+e['previousYesAsk'])*50,np.nan,np.nan))
# set 4: the board's own log
T=pd.read_pickle('/home/claude/pm/T.pkl')
for r in T.itertuples():
    op=int(r.close)//1000-900; m0=(r.upAsk+100-r.downAsk)/2
    rows.append(('live',op,120,r.y,r.upAsk,r.downAsk,np.nan,np.nan,r.us,r.ds))
    for sec,u,dn in((300,r.u5,r.d5),(420,r.u7,r.d7),(600,r.u10,r.d10)):
        if u==u and dn==dn: rows.append(('live',op,sec,r.y,u,dn,np.nan,m0 if sec==300 else np.nan,np.nan,np.nan))
D=pd.DataFrame(rows,columns='set open sec y up dn m1 m2 us ds'.split()).sort_values(['open','sec','set']).drop_duplicates(['open','sec'],keep='first').reset_index(drop=True)
t=D.open.values+D.sec.values
for k in(0,1): # k=1: candles one full minute older, the strict version
    A=S.reindex(t-60-60*k).reset_index(drop=True); A.columns=[f'{c}|{k}' for c in A.columns]; D=pd.concat([D,A],axis=1)
B=X.reindex(t-60).reset_index(drop=True); D=pd.concat([D,B[['width_rank','atr_rank','vol_ratio','sg']]],axis=1)
D['tg'],D['fi']=prices(D.open.values); D['sp']=bs.c.reindex(t-60).values; ev=bs.ev.reindex(t-60).values
D['pfv']=fv(D.sp.values,D.tg.values,ev,D.sec.values); D['pold']=fv(D.sp.values,D.tg.values,bs.ev.reindex(t-300).values,D.sec.values)
b2=bna.reindex(D.open.values-60).values; D['pfb']=ndtr((bn.close.reindex(t-60).values-b2)/(D.sg.values*np.sqrt((900-D.sec.values-40)/60)))
D['mid']=(D.up+100-D.dn)/2; D['spread']=D.up+D.dn-100
D.to_pickle('D.pkl'); S.to_pickle('S.pkl'); X.to_pickle('X.pkl'); bs.to_pickle('bs.pkl')
print(D.groupby(['set','sec']).agg(n=('y','size'),up=('y','mean'),spread=('spread','mean'),first=('open','min'),last=('open','max')).assign(first=lambda z:pd.to_datetime(z['first'],unit='s'),last=lambda z:pd.to_datetime(z['last'],unit='s')).to_string())
k=D.fi.notna(); print('exchange stand-in agrees with Kalshi result',((D.fi>=D.tg)==(D.y==1))[k].groupby(D.set[k]).mean().to_dict())
print('mid calibration', D.groupby(['set','sec']).apply(lambda z:pd.Series(dict(brier=((z.mid/100-z.y)**2).mean(),fv=((z.pfb-z.y)**2).mean()))).round(4).T.to_string())
