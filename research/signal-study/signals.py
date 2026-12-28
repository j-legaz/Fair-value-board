"""Every signal, defined once. All arrays are indexed by 1-minute candle; the value at i uses candles 0..i only.
A decision at time t may read index i where candle i closed at or before t (i.e. candle start <= t-60)."""
import numpy as np,pandas as pd
def ewm(x,span): return pd.Series(x).ewm(span=span,adjust=False).mean().values
def rma(x,n): return pd.Series(x).ewm(alpha=1/n,adjust=False).mean().values
def sma(x,n): return pd.Series(x).rolling(n).mean().values
def sd(x,n): return pd.Series(x).rolling(n).std(ddof=0).values
def lag(x,k): return np.r_[np.full(k,np.nan),x[:-k]]
def rsi(c,n):
    d=np.r_[0,np.diff(c)]; u,v=rma(np.maximum(d,0),n),rma(np.maximum(-d,0),n); return 100*u/np.where(u+v==0,1,u+v)
def stoch(h,l,c,n=14,k=3):
    H=pd.Series(h).rolling(n).max().values; L=pd.Series(l).rolling(n).min().values; return sma(100*(c-L)/np.where(H-L==0,1,H-L),k)
def streak(c):
    s=np.sign(np.r_[0,np.diff(c)]); o=np.zeros(len(c))
    for i in range(1,len(c)): o[i]=(o[i-1]+s[i]) if s[i]!=0 and np.sign(o[i-1]) in(0,s[i]) else s[i]
    return o
def candle(o,h,l,c,v,sg,pre):
    """Signals that mean the same thing on any candle size. sg = expected size of one candle's move, in dollars."""
    S={}
    S[pre+'RSI 7']=(rsi(c,7)-50)/50; S[pre+'RSI 14']=(rsi(c,14)-50)/50; S[pre+'Stochastic 14/3']=(stoch(h,l,c)-50)/50
    e5,e15=ewm(c,5),ewm(c,15); S[pre+'EMA 5/15 gap']=(e5-e15)/sg; S[pre+'SMA 5/15 gap']=(sma(c,5)-sma(c,15))/sg
    g=np.sign(e5-e15); fresh=np.zeros(len(c)); 
    for k in(0,1,2): fresh=np.where((fresh==0)&(lag(g,k) if k else g).astype(float).__ne__(lag(g,k+1)),g,fresh)
    S[pre+'EMA 5/15 fresh cross']=np.nan_to_num(fresh)
    m=ewm(c,12)-ewm(c,26); H=m-ewm(m,9); S[pre+'MACD histogram']=H/sg; S[pre+'MACD histogram slope']=(H-lag(H,1))/sg
    mid,s=sma(c,20),sd(c,20); S[pre+'Bollinger %B']=(c-mid)/np.where(s==0,np.nan,2*s)
    w=4*s/mid; rk=pd.Series(w).rolling(240 if pre=='' else 96).rank(pct=True).values; S[pre+'Bollinger squeeze break']=np.where(rk<=.2,np.sign(c-lag(c,3 if pre=='' else 1)),0.)
    tr=np.maximum(h-l,np.maximum(abs(h-lag(c,1)),abs(l-lag(c,1)))); a=rma(np.nan_to_num(tr,nan=0),14); ar=pd.Series(a/c).rolling(1440 if pre=='' else 288).rank(pct=True).values
    S[pre+'ATR regime x last move']=(ar-.5)*2*np.sign(c-lag(c,5 if pre=='' else 1))
    rg=np.where(h-l==0,np.nan,h-l); wk=((np.minimum(o,c)-l)-(h-np.maximum(o,c)))/rg; S[pre+'Wick ratio (lower - upper)']=pd.Series(np.nan_to_num(wk)).rolling(3 if pre=='' else 1).mean().values
    S[pre+'Closes in a row']=np.clip(streak(c),-6,6)
    vr=v/lag(sma(v,30 if pre=='' else 12),1); S[pre+'Volume spike x its direction']=np.where(vr>=2,np.sign(c-o)*np.log(np.maximum(vr,1)),0.)
    return S,dict(width_rank=rk,atr_rank=ar,vol_ratio=vr)
def build(b):
    """b: frame indexed by candle start (seconds), no gaps: open high low close volume taker_buy_volume"""
    o,h,l,c,v,tb=[b[k].values.astype(float) for k in('open','high','low','close','volume','taker_buy_volume')]; ts=b.index.values
    d=np.r_[0,np.diff(c)]; sg=np.maximum(np.sqrt(pd.Series(d*d).ewm(alpha=.06,adjust=True).mean().values),c*2e-5)
    S={}
    for n in(1,3,5,15): S[f'Rate of change {n} min']=(c-lag(c,n))/(sg*np.sqrt(n))
    a,ctx=candle(o,h,l,c,v,sg,''); S.update(a)
    day=ts//86400; pv=pd.Series((h+l+c)/3*v).groupby(day).cumsum().values/pd.Series(v).groupby(day).cumsum().values; S['Distance from day VWAP']=(c-pv)/(sg*np.sqrt(60))
    rv=pd.Series((h+l+c)/3*v).rolling(60).sum().values/pd.Series(v).rolling(60).sum().values; S['Distance from 60-min VWAP']=(c-rv)/(sg*np.sqrt(60))
    for n in(1,5,15): S[f'Buyer/seller trade flow {n} min']=(2*pd.Series(tb).rolling(n).sum().values/np.maximum(pd.Series(v).rolling(n).sum().values,1e-9)-1)
    # 5-minute candles, aligned to the clock; value becomes readable at the 1-minute candle that ends the 5
    k=(ts//300); f=b.groupby(k).agg(open=('open','first'),high=('high','max'),low=('low','min'),close=('close','last'),volume=('volume','sum'),n=('close','size'))
    fc=f.close.values.astype(float); fd=np.r_[0,np.diff(fc)]; fs=np.maximum(np.sqrt(pd.Series(fd*fd).ewm(alpha=.06,adjust=True).mean().values),fc*4e-5)
    F,fx=candle(f.open.values.astype(float),f.high.values.astype(float),f.low.values.astype(float),fc,f.volume.values.astype(float),fs,'5m ')
    pos=(ts+60)//300-1; first=f.index.values[0]; ix=pos-first; ok=(ix>=0)
    for q,x in F.items(): S[q]=np.where(ok,x[np.clip(ix,0,len(x)-1)],np.nan)
    ctx.update(sg=sg,close=c); return pd.DataFrame(S,index=ts),pd.DataFrame(ctx,index=ts)
