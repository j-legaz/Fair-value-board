from fresh import *
import warnings; warnings.filterwarnings('ignore')
rng=np.random.default_rng(3)
def day_ci(pn,o):
    g=pd.DataFrame(dict(p=pn,d=o//86400)).groupby('d').p.agg(['sum','size']); a,b=g['sum'].values,g['size'].values; ix=rng.integers(0,len(a),(4000,len(a))); m=a[ix].sum(1)/b[ix].sum(1); return np.quantile(m,[.025,.975]).round(2),(m<=0).mean()
d5=E[(E.sec==300)&E['Rate of change 5 min|0'].notna()].copy(); q=d5.mid.clip(1,99).values/100; y=d5.y.values; lm=np.log(q/(1-q))
m=train(['Rate of change 5 min'],300); L=m['line'][0][0]; x=d5['Rate of change 5 min|0'].values/m['rms'][0]; X1=np.clip(x,-3,3)
print('A. early move. firing line in units of expected 5-min move:',round(L*m['rms'][0],2),' top tenth:',round(m['line'][1][0]*m['rms'][0],2))
w=q*(1-q); 
def partial(a,ctrl):
    B=np.c_[tuple(ctrl)]; b=np.linalg.solve((B*w[:,None]).T@B,(B*w[:,None]).T@a); r=a-B@b; return info(r,y,q)
print('information beyond Kalshi:',round(info(X1,y,q),2),'| after allowing for "strong favorites are underpriced":',round(partial(X1,[lm]),2),'| favorite strength alone:',round(info(lm,y,q),2),'| favorite strength after the early move:',round(partial(lm,[X1]),2))
for n in('MACD histogram','RSI 7','5m MACD histogram slope','MACD histogram slope','Stochastic 14/3','Bollinger %B','Rate of change 3 min','Buyer/seller trade flow 5 min','5m RSI 7','5m Stochastic 14/3','Lean on favorite: US session'):
    a=d5[n+'|0'].fillna(0).values; a=a/np.sqrt(np.mean(a**2)); print(f'   {n:34s} alone {info(a,y,q):+5.2f}   once the early move is known {partial(a,[X1,lm]):+5.2f}')
sd=np.sign(x); pn=np.where(sd>0,d5.pu,d5.pd); win=np.where(sd>0,y,1-y)
def show(k,t): 
    c,pr=day_ci(pn[k],d5.open.values[k]); print(f"   {t:34s} {k.sum():5d} bets, won {win[k].mean()*100:5.1f}%, paid {np.where(sd>0,d5.up,d5.dn)[k].mean():5.1f}, {pn[k].mean():+5.2f}¢ (by-day range {c[0]:+.2f} to {c[1]:+.2f}, below zero {pr:.3f}) favorite same windows {d5.favpnl.values[k].mean():+5.2f} champion {d5.chpnl.values[k].mean():+5.2f} agrees with favorite {(np.sign(d5.mid.values-50)==sd)[k].mean()*100:.0f}%")
show(abs(x)>=L,'all'); show(abs(x)<L,'the smaller moves')
for g in('summer','sept','dec','live'): show((abs(x)>=L)&(d5.set==g).values,g)
mo=pd.to_datetime(d5.open,unit='s').dt.strftime('%m').values
for g in('06','07','08'): show((abs(x)>=L)&(mo==g),'month '+g)
for a,b in((0,.5),(.5,1),(1,1.5),(1.5,2),(2,3),(3,99)): show((abs(x)>=a)&(abs(x)<b),f'move {a}-{b} x its usual size')
pay=np.where(sd>0,d5.up,d5.dn)
for a,b in((0,50),(50,70),(70,80),(80,90),(90,95),(95,101)): show((abs(x)>=L)&(pay>=a)&(pay<b),f'price paid {a}-{b}')
show(d5.mid.values!=50,'side of move, every window'); f=np.sign(d5.mid.values-50); 
for a,b in((50,60),(60,70),(70,80),(80,90),(90,95),(95,101)):
    s0=(np.maximum(d5.mid,100-d5.mid)>=a)&(np.maximum(d5.mid,100-d5.mid)<b); print('   favorite at',a,b,s0.sum(),d5.favpnl[s0].mean().round(2),'mid',np.maximum(d5.mid,100-d5.mid)[s0].mean().round(1),'won',(np.where(d5.mid>50,y,1-y)[s0].mean()*100).round(1))
x1=d5['Rate of change 5 min|1'].values/m['rms'][0]; k=abs(x1)>=L; p1=np.where(x1>0,d5.pu,d5.pd); print('   candles one minute older:',np.nansum(k),'bets',np.nanmean(p1[k]).round(2),'z beyond Kalshi',info(np.nan_to_num(np.clip(x1,-3,3)),y,q).round(2))
print('\nB. fade the last hour, 2 minutes in')
d2=E[(E.sec==120)&E['5m RSI 7|0'].notna()].copy(); q=d2.mid.clip(1,99).values/100; y=d2.y.values
for n in('5m Stochastic 14/3','5m RSI 7','5m RSI 14'):
    m=train([n],120); x=-np.clip(d2[n+'|0'].values,-m['lim'][0],m['lim'][0])/m['rms'][0]; sd=np.sign(x); pn=np.where(sd>0,d2.pu,d2.pd); win=np.where(sd>0,y,1-y); d5=d2; print(n,'lines',(m['line'][:,0]*m['rms'][0]).round(3),'z',info(x,y,q).round(2))
    for i,t in((0,'top third'),(1,'top tenth')): 
        k=abs(x)>=m['line'][i][0]; show(k,t)
        for g in('summer','sept','live'): show(k&(d2.set==g).values,'  '+g)
