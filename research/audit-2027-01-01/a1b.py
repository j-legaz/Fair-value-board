# Part 1b: were the board's logged prices really there? Real trades on Kalshi in the seconds after each on-time bet was logged.
import pickle,math,calendar,time,numpy as np,pandas as pd
M,C,T=pickle.load(open('live.pkl','rb')); s=pd.read_pickle('joined.pkl'); tkof={m['o']:m['tk'] for m in M}
def ts(x): return calendar.timegm(time.strptime(x[:19],'%Y-%m-%dT%H:%M:%S'))+float('0.'+x[20:26].rstrip('Z') if len(x)>20 else 0)
TR={}
for tk,tr in T.items():
    if tr: TR[tk]=pd.DataFrame([(ts(a),100*b,c,d) for a,b,c,d,e in tr if not e],columns=['t','yes','n','taker']).sort_values('t')
A=s[s.bbet&(s.lag<10)].copy(); out=[]
for r in A.itertuples():
    tr=TR.get(tkof[r.o]); t0=r.loggedAt/1000
    if tr is None: out.append((r.o,)+(np.nan,)*9); continue
    side='yes' if r.bside=='up' else 'no'; x=tr[tr.taker==side].copy(); x['px']=x.yes if side=='yes' else 100-x.yes
    def win(a,b): q=x[(x.t>t0+a)&(x.t<=t0+b)]; return q
    q2,q5,q10=win(0,2),win(0,5),win(0,10); need=math.floor(10000/(r.bp+7*r.bp/100*(1-r.bp/100)))
    at=lambda q:q[q.px<=r.bp+1e-6].n.sum()
    # a market order for $100 arriving 0.3 s after the read: it pays what the next real buyers of this side paid, contract for contract
    q=x[(x.t>t0+.3)&(x.t<=t0+10)]; c=q.n.cumsum(); take=np.minimum(q.n,np.maximum(0,need-(c-q.n))); paid=(take*q.px).sum()/take.sum() if take.sum()>0 else np.nan; got=take.sum()
    first=q.px.iloc[0] if len(q) else np.nan; tfirst=q.t.iloc[0]-t0 if len(q) else np.nan
    b=tr[(tr.t>t0-2)&(tr.t<=t0)]; out.append((r.o,len(q2),at(q2),at(q5),at(q10),first,tfirst,paid,got,need))
O=pd.DataFrame(out,columns='o n2 at2 at5 at10 first tfirst paid got need'.split()); A=A.merge(O,on='o'); print('on-time board bets',len(A),'with trade data',A.n2.notna().sum())
k=A[A.n2.notna()]; print('real buyers of the same side paid the logged price or less: within 2s in',(k.at2>0).sum(),'| 5s',(k.at5>0).sum(),'| 10s',(k.at10>0).sum(),'of',len(k)); print('  at least a $100 order\'s worth bought at the logged price or less: within 2s',(k.at2>=k.need).sum(),'| 5s',(k.at5>=k.need).sum(),'| 10s',(k.at10>=k.need).sum())
print('  contracts bought at the logged price or less in 5s: median',k.at5.median().round(0),'10th pct',k.at5.quantile(.1).round(0))
d=(k['first']-k.bp); print('first real purchase of that side, 0.3s or more after the read: came after',k.tfirst.median().round(2),'s (median); price against the logged ask:',d.round(0).value_counts().sort_index().to_dict(),'mean',d.mean().round(3))
pp=k[k.got>=k.need*.999]; dd=pp.paid-pp.bp; print('a $100 market order sent then, paying what the next real buyers paid: filled in full within 10s in',len(pp),'of',len(k),'| average paid above the logged ask',dd.mean().round(3),'cents | worse by 1c or more in',(dd>=1).sum(),'| better by 1c or more in',(dd<=-1).sum())
fee=lambda p:np.ceil(7*p/100*(1-p/100)-1e-9); k=k.copy(); k['pay']=np.where(k.got>=k.need*.999,k.paid,k.bp); k['r2']=np.where(k.bw,100,0)-k.pay-fee(k.bp); print('  on-time record at the logged price %+.2f; at what real buyers then paid %+.2f (same %d bets)'%(k.br.mean(),k.r2.mean(),len(k)))
k['slip']=k.pay-k.bp; print('  slippage by result: winners %+.3f, losers %+.3f'%(k[k.bw].slip.mean(),k[~k.bw].slip.mean()))
# the knife-edge windows: which price was real?
print('KNIFE-EDGE on-time windows (board and minute record disagree on bet or side): trades in the 3s before and 3s after the 2-minute mark')
d=s[(s.lag<10)&(s.bbet|s.kbet)&((s.bbet!=s.kbet)|(s.bside!=s.kside))]
for r in d.itertuples():
    tr=TR.get(tkof[r.o]); m=r.o+120
    if tr is None: print(r.o,'no trades pulled'); continue
    def desc(q): 
        y=q[q.taker=='yes']; n=q[q.taker=='no']; return f"Up bought {y.n.sum():7.0f} at {y.yes.min() if len(y) else float('nan'):.0f}-{y.yes.max() if len(y) else float('nan'):.0f} | Down bought {n.n.sum():7.0f} at {(100-n.yes).min() if len(n) else float('nan'):.0f}-{(100-n.yes).max() if len(n) else float('nan'):.0f}"
    print(pd.to_datetime(r.o-18000,unit='s').strftime('%m-%d %H:%M'),f'board {r.upAsk:.0f}/{r.downAsk:.0f} read at +{r.lag:.2f}s, minute record {r.ku:.0f}/{r.kd:.0f}, result {r.kres} || before: {desc(tr[(tr.t>m-3)&(tr.t<=m)])} || after: {desc(tr[(tr.t>m)&(tr.t<=m+3)])}')
