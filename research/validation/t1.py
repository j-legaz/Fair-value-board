import sys; sys.path.insert(0,'/home/claude/kal'); from eng import *
S=pd.read_pickle('/home/claude/tick/S.pkl'); X=pd.read_pickle('/home/claude/fwd/X4.pkl'); X['c']=(X.close//1000).astype(int)
def build(a,b):
    idx,v=sec_grid(S,a,b); P=pd.Series(np.nanmean(np.vstack([v['cb'],v['kr']]),axis=0),index=idx); cb=pd.Series(v['cb'],index=idx); q=cb[cb.index%60==0].ffill(limit=3); return P,q
R=[]
for nm,a,b in(('dec1','2026-12-07','2026-12-09'),('dec2','2026-12-12','2026-12-30'),('sep','2026-09-01','2026-09-15'),('sepoct','2026-09-17','2026-10-31')):
    a=pd.Timestamp(a).timestamp(); b=pd.Timestamp(b).timestamp(); P,mc=build(int(a),int(b)-1); w=M[(M.o>=a+3600*2.2)&(M.c<=b)]; d=run(P,mc,w); d['set']=nm; R.append(d); print(nm,len(w),'windows, usable',d.p120_0.notna().sum(),'quotes',d.up120.notna().sum(),flush=True)
D=pd.concat(R,ignore_index=True); D.to_pickle('/home/claude/kal/D.pkl')
J=D.merge(X[['c','pUp','pNew','move','spot','upAsk','downAsk','loggedAt','close']],on='c'); J=J[(J.loggedAt-(J.close-900000))<121500]
print('overlap with on-time live windows',len(J)); 
for a in('p120_0','p120_4'):
    e=(J[a]-J.pUp).abs(); print(a,'vs logged forecast: mean gap %.4f, 95%% within %.4f, corr %.4f'%(e.mean(),e.quantile(.95),J[a].corr(J.pUp)))
e=(J.sp120+0-J.spot).abs(); print('spot gap $ median %.2f 95%% %.2f'%(e.median(),e.quantile(.95)),'move ratio',(J.sg120_4/J.move).median().round(3),(J.sg120_0/J.move).median().round(3))
