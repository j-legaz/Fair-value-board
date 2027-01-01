import sys,time,calendar,pickle; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get; kx3.GAP[0]=.15
ts=lambda s:calendar.timegm(time.strptime(s[:19],'%Y-%m-%dT%H:%M:%S')); f=lambda x:None if x is None else float(x)
d=get('/markets',series_ticker='KXBTC15M',min_close_ts=1798823700+901,max_close_ts=int(time.time()),limit=200)
R=[]
for x in sorted(d['markets'],key=lambda x:x['open_time']):
    o=ts(x['open_time']); 
    if x.get('result') not in('yes','no'): print('open still',x['ticker']); continue
    c=get('/markets/candlesticks',market_tickers=x['ticker'],start_ts=o,end_ts=o+900,period_interval=1)['markets'][0]['candlesticks']; a={}
    for q in c:
        k=(q['end_period_ts']-o)//60; b,s=q['yes_bid'].get('close_dollars'),q['yes_ask'].get('close_dollars')
        if 1<=k<=14 and b is not None and s is not None: a[f'u{k}']=round(100*float(s),1); a[f'd{k}']=round(100*(1-float(b)),1)
    R.append(dict(o=o,s=float(x['floor_strike']),up=x['result']=='yes',vol=f(x.get('volume_fp')),**a))
pickle.dump(R,open('new.pkl','wb')); print(len(R),[(time.strftime('%H:%M',time.localtime(r['o'])),r['up'],r.get('u2'),r.get('d2')) for r in R])
