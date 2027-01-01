# Live period, from Kalshi's own public record: every window's official result, every minute's bid and ask, and the real trades around the 2-minute mark
import sys,time,calendar,pickle,math; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get; kx3.GAP[0]=.12
ts=lambda s:calendar.timegm(time.strptime(s[:19],'%Y-%m-%dT%H:%M:%S')); f=lambda x:None if x is None else float(x); A0=1797989400
M={};cur=None
while True:
    d=get('/markets',series_ticker='KXBTC15M',min_close_ts=A0+900,max_close_ts=int(time.time())+900,limit=1000,cursor=cur)
    for x in d['markets']:
        M[x['ticker']]=dict(tk=x['ticker'],o=ts(x['open_time']),c=ts(x['close_time']),result=x.get('result'),strike=x.get('floor_strike'),final=f(x.get('expiration_value') or None),vol=f(x.get('volume_fp')),settled=x.get('settlement_ts'),status=x.get('status'))
    cur=d.get('cursor')
    if not cur: break
M=sorted(M.values(),key=lambda x:x['o']); print('markets',len(M),flush=True); C={}
for i in range(0,len(M),20):
    x=M[i:i+20]; op={m['tk']:m['o'] for m in x}; d=get('/markets/candlesticks',market_tickers=','.join(op),start_ts=x[0]['o'],end_ts=x[-1]['o']+900,period_interval=1)
    for m in d.get('markets') or []:
        o=op[m['market_ticker']]; C[m['market_ticker']]={c['end_period_ts']-o:[f(c['yes_bid'].get(k+'_dollars')) for k in('open','low','high','close')]+[f(c['yes_ask'].get(k+'_dollars')) for k in('open','low','high','close')]+[f(c.get('volume_fp'))] for c in m['candlesticks'] if o<c['end_period_ts']<=o+900}
print('candles',len(C),flush=True); pickle.dump((M,C),open('live.pkl','wb')); T={}
for m in M:
    c=C.get(m['tk'],{}).get(120)
    if not c or c[3] is None or c[7] is None: continue
    u,dn=100*c[7],100*(1-c[3])
    if max(u,dn)>58.01: continue
    tr=[];cur=None
    for _ in range(30):
        d=get('/markets/trades',ticker=m['tk'],limit=1000,min_ts=m['o']+100,max_ts=m['o']+185,cursor=cur); x=d.get('trades') or []
        tr+=[(x_['created_time'],float(x_['yes_price_dollars']),float(x_['count_fp']),x_.get('taker_outcome_side') or x_.get('taker_side'),bool(x_.get('is_block_trade'))) for x_ in x]; cur=d.get('cursor')
        if not cur or not x: break
    T[m['tk']]=tr
print('trades',len(T),sum(map(len,T.values())),kx3.N,flush=True); pickle.dump((M,C,T),open('live.pkl','wb'))
