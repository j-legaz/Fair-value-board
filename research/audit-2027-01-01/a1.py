# Part 1: the live record against Kalshi's own record. Every board row since Dec 22, 8:30 PM ET.
import pickle,math,numpy as np,pandas as pd
M,C=pickle.load(open('live.pkl','rb'))[:2]
X=pd.read_pickle('/home/claude/fwd/X4.pkl')[['close','result','loggedAt','upAsk','downAsk','upSize','downSize','target','final','spot']]
N=pd.read_csv('board_new.csv'); B=pd.concat([X,N],ignore_index=True).drop_duplicates('close').sort_values('close').reset_index(drop=True)
B['o']=(B.close//1000-900).astype(int); B['lag']=(B.loggedAt-(B.close-780000))/1000
K=pd.DataFrame(M); K=K[K.result.isin(['yes','no'])].copy()
def q(tk,s):
    c=C.get(tk,{}).get(s); 
    return (np.nan,np.nan) if not c or c[3] is None or c[7] is None else (round(100*c[7],1),round(100*(1-c[3]),1))
K['ku'],K['kd']=zip(*[q(t,120) for t in K.tk]); K['kres']=np.where(K.result=='yes','up','down')
fee=lambda p:np.ceil(7*p/100*(1-p/100)-1e-9)
print('Kalshi settled windows since Dec 22 8:30 PM ET:',len(K),'| board rows:',len(B),'settled',B.result.isin(['up','down']).sum())
J=K.merge(B,on='o',how='outer',indicator=True); print('in both / Kalshi only / board only:',J._merge.value_counts().to_dict())
ko=J[J._merge=='left_only']; print('Kalshi windows the board has no row for:',len(ko)); print(ko[['tk','ku','kd','kres']].to_string() if len(ko) else '')
b=J[J._merge=='both'].copy(); s=b[b.result_y.isin(['up','down'])]
print('SETTLEMENT: rows with a board result',len(s),'| board result != Kalshi official result:',(s.result_y!=s.kres).sum())
f=s[s.final_y.notna()&s.final_x.notna()]; print('closing average: compared',len(f),'differ by over 1 cent:',(abs(f.final_y-f.final_x)>.011).sum(),'| target compared',s.target.notna().sum(),'differ',(abs(s.target-s.strike.astype(float))>.011).sum())
print('TIMING: seconds after the 2-minute mark: within 1s',(b.lag.abs()<1).sum(),'| 1-10s',((b.lag>=1)&(b.lag<10)).sum(),'| over 10s',(b.lag>=10).sum(),'| before the mark',(b.lag<0).sum(),'| max',b.lag.max().round(0)); late=b[b.lag>=10]; print('late rows by day',late.groupby(pd.to_datetime(late.o-18000,unit='s').dt.strftime('%m-%d')).size().to_dict(),'last late row',pd.to_datetime(late.o.max()-18000,unit='s'))
print('   every logged price is read at loggedAt, which is before the close in',(b.loggedAt<b.close).sum(),'of',len(b))
# the bets
s=s.copy(); s['bp']=s[['upAsk','downAsk']].max(axis=1); s['bbet']=(s.bp<=55)&(s.upAsk!=s.downAsk); s['bside']=np.where(s.upAsk>s.downAsk,'up','down'); s['bw']=s.bside==s.kres; s['br']=np.where(s.bw,100,0)-s.bp-fee(s.bp)
s['kp']=s[['ku','kd']].max(axis=1); s['kbet']=(s.kp<=55)&(s.ku!=s.kd)&s.kp.notna(); s['kside']=np.where(s.ku>s.kd,'up','down'); s['kw']=s.kside==s.kres; s['kr']=np.where(s.kw,100,0)-s.kp-fee(s.kp)
def line(nm,r,w): n=len(r); print(f'  {nm:58s} {n:4d} bets {int(w.sum()):3d} won {w.mean():.1%}  {r.mean():+.2f} ± {1.96*r.std(ddof=1)/math.sqrt(n):.1f}  total {r.sum():+.0f}')
print('RECORDS'); A=s[s.bbet]; line('board as logged (all)',A.br,A.bw); on=A[A.lag<10]; line('board, logged on time only',on.br,on.bw); lt=A[A.lag>=10]; line('board, logged late',lt.br,lt.bw)
Kb=s[s.kbet]; line("Kalshi's minute record at the exact mark, same windows",Kb.kr,Kb.kw)
allk=K.copy(); allk['kp']=allk[['ku','kd']].max(axis=1); allk=allk[(allk.kp<=55)&(allk.ku!=allk.kd)&allk.kp.notna()]; allk['w']=np.where(allk.ku>allk.kd,'up','down')==allk.kres; allk['r']=np.where(allk.w,100,0)-allk.kp-fee(allk.kp); line("Kalshi's minute record, every Kalshi window",allk.r,allk.w)
print('RECONCILE board bets vs at-the-mark bets'); both=s[s.bbet&s.kbet]; bo=s[s.bbet&~s.kbet]; kk=s[~s.bbet&s.kbet]
line('bet in both',both.br,both.bw); line('   same windows at Kalshi minute price',both.kr,both.kw); print('   of these: same side',(both.bside==both.kside).sum(),'same price',(both.bp==both.kp).sum(),'price diff board-minus-Kalshi:',(both.bp-both.kp).value_counts().sort_index().to_dict())
line('board bet, no bet at the mark',bo.br,bo.bw); print('     late',(bo.lag>=10).sum(),'on time',(bo.lag<10).sum()); line('bet at the mark, board made none',kk.kr,kk.kw); print('     late',(kk.lag>=10).sum(),'on time',(kk.lag<10).sum())
pd.set_option('display.width',250)
print(bo.assign(t=pd.to_datetime(bo.o-18000,unit='s').dt.strftime('%m-%d %H:%M'))[['t','lag','upAsk','downAsk','ku','kd','kres','br']].to_string(index=False))
print(kk.assign(t=pd.to_datetime(kk.o-18000,unit='s').dt.strftime('%m-%d %H:%M'))[['t','lag','upAsk','downAsk','ku','kd','kres','kr']].to_string(index=False))
# price agreement on on-time rows, all windows
ot=s[(s.lag<10)&s.ku.notna()]; du=ot.upAsk-ot.ku; dd=ot.downAsk-ot.kd; fav=np.where(ot.ku>=ot.kd,du,dd)
print('PRICE DEFINITION, on-time windows',len(ot),': board book read vs Kalshi minute record. Up ask equal',(du==0).mean().round(3),'within 1c',(du.abs()<=1).mean().round(3),'| favorite side: mean diff',fav.mean().round(3),'equal',(fav==0).mean().round(3),'within 1c',(np.abs(fav)<=1).mean().round(3),'over 3c',(np.abs(fav)>3).sum())
o5=ot[(ot[['ku','kd']].max(axis=1)<=57)]; fav5=np.where(o5.ku>=o5.kd,o5.upAsk-o5.ku,o5.downAsk-o5.kd); print('   near the rule (favorite 57c or less at the mark)',len(o5),'mean diff',fav5.mean().round(3),'dist',pd.Series(fav5).value_counts().sort_index().to_dict())
s.to_pickle('joined.pkl'); K.to_pickle('K.pkl')
