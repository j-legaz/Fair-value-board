# last trade each second, Coinbase and Kraken (exchange time), and 1-minute closes. Downloaded files are data only.
import pandas as pd,numpy as np,glob,sys
S={}
for ex,pat in(('cb','coinbase_BTC-USD_*'),('kr','kraken_BTC_USD_*')):
    parts=[]
    for f in sorted(glob.glob('/home/claude/tick/'+pat)):
        d=pd.read_parquet(f,columns=['timestamp_ms','exchange_ts','price']); t=d.exchange_ts.where(d.exchange_ts>0,d.timestamp_ms).values; o=np.argsort(t,kind='stable'); sec=(t[o]+999)//1000   # price known by the end of second "sec"
        s=pd.Series(d.price.values[o],index=sec).groupby(level=0).last(); parts.append(s)
    s=pd.concat(parts); s=s[~s.index.duplicated(keep='last')].sort_index(); S[ex]=s; print(ex,len(s),s.index.min(),s.index.max(),flush=True)
pd.to_pickle(S,'/home/claude/tick/S.pkl')
