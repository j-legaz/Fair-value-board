from fresh import *
import warnings; warnings.filterwarnings('ignore')
S=pd.read_pickle('S.pkl'); names=[c[:-2] for c in E if c.endswith('|0')]
E['z']=0.
for sec in(120,300,420,600): k=E.sec==sec; E.loc[k,'z']=zed(E.open[k].values,sec)
C={'calm (lowest third of the day)':lambda d:d.atr_rank<1/3,'normal':lambda d:(d.atr_rank>=1/3)&(d.atr_rank<2/3),'spiking (top third)':lambda d:d.atr_rank>=2/3,'US session':lambda d:d.us_open,'overnight and evenings, weekdays':lambda d:~d.us_open&~d.weekend,'weekend':lambda d:d.weekend,'near the target':lambda d:abs(d.z)<.35,'middle distance':lambda d:(abs(d.z)>=.35)&(abs(d.z)<1),'far from the target':lambda d:abs(d.z)>=1}
rows=[]
for sec in(120,300):
    d0=E[E.sec==sec]
    for n in names:
        d=d0[d0[n+'|0'].notna()&d0.atr_rank.notna()]
        if len(d)<250: continue
        x=d[n+'|0'].values.astype(float); lim=np.nanpercentile(abs(x),99); x=np.clip(x,-lim,lim); q=d.mid.clip(1,99).values/100; y=d.y.values; zall=info(x,y,q); early=(d.open<1785542400).values
        for c,f in C.items():
            k=f(d).values
            if k.sum()<300: continue
            r=dict(signal=n,sec=sec,ctx=c,n=k.sum(),zall=zall,z=info(x[k],y[k],q[k])); r['z_tune']=info(x[k&early],y[k&early],q[k&early]) if (k&early).sum()>150 else np.nan; r['z_later']=info(x[k&~early],y[k&~early],q[k&~early]) if (k&~early).sum()>150 else np.nan; rows.append(r)
R=pd.DataFrame(rows); n=len(R); print('signal x context cells',n,'bar (both directions)',norm.isf(.025/n).round(2)); R['gain']=abs(R.z)-abs(R.zall); pd.set_option('display.width',220)
R['cons']=np.sign(R.z_tune)*np.sign(R.z_later)*np.minimum(abs(R.z_tune),abs(R.z_later)); print(R.reindex(abs(R.z).sort_values(ascending=False).index).head(24).round(2).to_string(index=False)); print('cells over the bar',(abs(R.z)>norm.isf(.025/n)).sum(),'signals:',len(set(R[abs(R.z)>norm.isf(.025/n)].signal))); R.to_pickle('CTX.pkl')
def pl(d,sd,k): 
    pn=np.where(sd>0,d.pu,d.pd)[k]; w=np.where(sd>0,d.y,1-d.y)[k]; return f"{k.sum():5d} bets {w.mean()*100:5.1f}% {pn.mean():+5.2f} ±{1.96*pn.std()/np.sqrt(max(k.sum(),1)):4.2f}"
print('\nEarly move by context and by entry minute (tuning part | later part)')
for sec in(300,):
    d=E[(E.sec==sec)&E['Rate of change 5 min|0'].notna()]; m=train(['Rate of change 5 min'],300); x=d['Rate of change 5 min|0'].values/m['rms'][0]; on=abs(x)>=m['line'][0][0]; sd=np.sign(x); ea=(d.open<1785542400).values
    for c,f in C.items(): k=f(d).values&on; print(f'  {c:34s}',pl(d,sd,k),'|',pl(d,sd,k&ea),'|',pl(d,sd,k&~ea)) if k.sum()>30 else 0
for sec,n in((120,'2'),(300,'5'),(420,'7'),(600,'10')):
    d=E[(E.sec==sec)&E.sg.notna()]; t=d.open.values+sec; mv=(bn.close.reindex(t-60).values-bn.close.reindex(d.open.values-60).values)/(d.sg.values*np.sqrt(sec/60)); ea=(d.open<1785542400).values; q=d.mid.clip(1,99).values/100
    k=abs(mv)>=1; print('  move since the start, at minute',n,'z beyond Kalshi',info(np.clip(mv,-3,3),d.y.values,q).round(2),'|',pl(d,np.sign(mv),k),'|',pl(d,np.sign(mv),k&ea),'|',pl(d,np.sign(mv),k&~ea))
print('\nFade by context, 2 minutes in')
for nm in('5m Stochastic 14/3','5m RSI 7'):
    d=E[(E.sec==120)&E[nm+'|0'].notna()]; m=train([nm],120); x=-d[nm+'|0'].values/m['rms'][0]; on=abs(x)>=m['line'][0][0]; sd=np.sign(x); ea=(d.open<1785542400).values; q=d.mid.clip(1,99).values/100
    for c,f in C.items(): k=f(d).values; print(f'  {nm:20s} {c:34s} z {info(x[k],d.y.values[k],q[k]):+.2f}',pl(d,sd,k&on),'|',pl(d,sd,k&on&ea),'|',pl(d,sd,k&on&~ea))
print('\nCombination: early move, split by whether the last hour was pushing the same way')
d=E[(E.sec==300)&E['Rate of change 5 min|0'].notna()&E['5m Stochastic 14/3|0'].notna()]; m=train(['Rate of change 5 min'],300); x=d['Rate of change 5 min|0'].values/m['rms'][0]; on=abs(x)>=m['line'][0][0]; sd=np.sign(x); ea=(d.open<1785542400).values
o5=S['5m Stochastic 14/3'].reindex(d.open.values-60).values; o7=S['5m RSI 7'].reindex(d.open.values-60).values
for nm,o in(('Stochastic at the start',o5),('RSI 7 at the start',o7)):
    for t,k in(('move goes against the last hour',-np.sign(o)==sd),('move goes with the last hour',np.sign(o)==sd)): print(f'  {nm:24s} {t:34s}',pl(d,sd,k&on),'|',pl(d,sd,k&on&ea),'|',pl(d,sd,k&on&~ea))
