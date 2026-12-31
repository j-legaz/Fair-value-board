# Every "taken" paper offer against Kalshi's own trades. (1) the 1,200-window sample; (2) every live window since Dec 22.
import sys,os,pickle,math,time,calendar,numpy as np,pandas as pd; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get; kx3.GAP[0]=.12
C=pickle.load(open('/home/claude/kal/C.pkl','rb')); S=pickle.load(open('sample.pkl','rb')); D={}
for f in sorted(os.listdir('full')): D.update(pickle.load(open('full/'+f,'rb')))
def pick(c,o):
    q=next(((round(100*r[8],1),round(100*(1-r[4]),1)) for r in c if r[0]==o+120 and r[8] is not None and r[4] is not None),None)
    if not q or q[0]==q[1] or max(q)>55 or min(q)<=0: return None
    return q[0]>q[1],round(max(q)-1,1)
def hitmin(c,o,up,off):      # first later minute (to one minute before the close) in which the asking price came down to the offer; r: ts, bid ohlc, ask ohlc
    for r in c:
        if o+120<r[0]<=o+840:
            a=(100*r[7-0] if up else 100*(1-r[3-0])) if False else (100*min(x for x in r[5:9] if x is not None) if up else 100*(1-max(x for x in r[1:5] if x is not None)))
            if a<=off+.01: return r[0]
    return None
def judge(z,up,off):      # z: cols sec, yes price, signed contracts (+ the buyer took Up)
    sp=np.where(up,z[:,1],100-z[:,1]); hit=(z[:,2]<0)==up; n=abs(z[:,2]); return hit&(sp<=off+.01),n,sp
R=[]
for t in S['A']:
    if t not in D: continue
    o,a=D[t]; p=pick(C[t],o)
    if not p: continue
    up,off=p; m=hitmin(C[t],o,up,off)
    if m is None: continue
    k=(a[:,0]>120)&(a[:,0]<=840); h,n,sp=judge(a[k],up,off); naive=(abs(a[k][:,1]-off)<.01).any() ; first=a[k][:,0]<=m-o; R.append((up,h.any(),h[first].any(),n[h].sum(),(sp<off-.01).any(),n[h&(sp>=off-.01)].sum(),(abs(a[k][:,1]-off)<.01).any() and up))
R=pd.DataFrame(R,columns='up any inmin vol through at naive'.split()); print('sample: taken',len(R),'| with a sale at our price or lower',R['any'].sum(),'| already in the minute it was taken',R.inmin.sum(),'| sold through',R.through.sum(),'| contracts median',R.vol.median(),'least',R.vol.min(),'| Down bets',(~R.up).sum(),'| Up-price-only match would miss',(~R.naive).sum())
if 'live' in sys.argv:
    def ts(s): h,_,f=s.rstrip('Z').partition('.'); return calendar.timegm(time.strptime(h,'%Y-%m-%dT%H:%M:%S'))+(float('0.'+f) if f else 0.)
    M=[];cur=None;A0=1797989400
    while True:
        d=get('/markets',series_ticker='KXBTC15M',min_close_ts=A0+900,max_close_ts=int(time.time())-60,limit=1000,cursor=cur); M+=[(x['ticker'],calendar.timegm(time.strptime(x['open_time'],'%Y-%m-%dT%H:%M:%SZ')),x.get('result')) for x in d['markets']]; cur=d.get('cursor')
        if not cur: break
    M=sorted(set(M),key=lambda x:x[1]); K={}; f=lambda x:None if x is None else float(x)
    for i in range(0,len(M),20):
        x=M[i:i+20]; op={m[0]:m[1] for m in x}; d=get('/markets/candlesticks',market_tickers=','.join(op),start_ts=x[0][1],end_ts=x[-1][1]+900,period_interval=1)
        for m in d.get('markets') or []: o=op[m['market_ticker']]; K[m['market_ticker']]=[[c['end_period_ts']]+[f(c['yes_bid'].get(k+'_dollars')) for k in('open','low','high','close')]+[f(c['yes_ask'].get(k+'_dollars')) for k in('open','low','high','close')] for c in m['candlesticks'] if o<c['end_period_ts']<=o+900]
    L=[];orders=0
    for t,o,r in M:
        p=pick(K.get(t,[]),o)
        if not p: continue
        orders+=1; up,off=p; m=hitmin(K[t],o,up,off)
        if m is None: continue
        z=[];cur=None
        for _ in range(12):
            d=get('/markets/trades',ticker=t,limit=1000,min_ts=max(o+120,m-60),max_ts=min(m,o+840),cursor=cur); z+=[(ts(q['created_time'])-o,100*float(q['yes_price_dollars']),float(q['count_fp'])*(1 if q['taker_outcome_side']=='yes' else -1)) for q in d.get('trades') or [] if not q.get('is_block_trade')]; cur=d.get('cursor')
            if not cur: break
        z=np.array(z).reshape(-1,3); h,n,sp=judge(z,up,off); L.append((o,up,h.any(),n[h].sum(),(abs(z[:,1]-off)<.01).any()))
    L=pd.DataFrame(L,columns='o up any vol yesprice'.split()); L.to_pickle('opp/fills_live.pkl')
    for nm,q in(('all live',L),('record C, since Dec 30 3:15 PM',L[L.o>=1798661700]),('last 58',L.tail(58))): print(nm,'orders' if nm=='all live' else '',orders if nm=='all live' else '','taken',len(q),'with a real sale in that minute',q['any'].sum(),'median contracts',q.vol.median(),'least',q.vol.min(),'| Down bets',(~q.up).sum(),'| no trade if only the Up price is searched',(~q.yesprice).sum())
