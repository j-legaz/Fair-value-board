# Joins the Binance 1-minute files into bn.pkl. Usage: python3 make_candles.py <folder of btcusdt-historical-data>
import pandas as pd,glob,sys
b=pd.concat([pd.read_csv(p) for p in sorted(glob.glob(sys.argv[1]+'/1m/202[4-9]/*/*.csv')) if '/2024/' not in p or '/2024/12/' in p]).drop_duplicates('timestamp').sort_values('timestamp')
b['ts']=(b.timestamp//1000).astype('int64'); assert (b.ts.diff().dropna()==60).all(),'gap in the candles'
b[['ts','open','high','low','close','volume','trade_count','taker_buy_volume']].to_pickle('bn.pkl')
