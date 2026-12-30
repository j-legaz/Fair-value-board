import pickle,pandas as pd,numpy as np
C=pickle.load(open('/home/claude/kal/C.pkl','rb')); M=pd.read_pickle('/home/claude/kal/M.pkl').set_index('c'); X=pd.read_pickle('/home/claude/fwd/X4.pkl'); X['c']=(X.close//1000).astype(int)
J=X.join(M[['tk','strike','final','result','o']],on='c',rsuffix='_k'); print('live windows',len(J),'found at Kalshi',J.tk.notna().sum())
print('target same',(abs(J.target-J.strike)<.006).sum(),'closing average same',(abs(J.final-J.final_k)<.006).sum(),'result same',((J.result=='up')==(J.result_k=='yes')).sum())
def q(tk,o,s,side):
    b={r[0]:r for r in C.get(tk,[])}.get(o+s); 
    if not b: return np.nan
    return round(100*b[8],1) if side=='up' else round(100*(1-b[4]),1)
for s,u,d in((120,'upAsk','downAsk'),(300,'upAsk300','downAsk300'),(420,'upAsk420','downAsk420'),(600,'upAsk600','downAsk600')):
    ku=np.array([q(r.tk,r.o,s,'up') for r in J.itertuples()]); kd=np.array([q(r.tk,r.o,s,'dn') for r in J.itertuples()]); late=(J.loggedAt-(J.close-900000))/1000 if s==120 else None
    ok=J[u].notna().values&~np.isnan(ku); 
    if s==120: ok&=(late.values<=121)
    a=np.r_[J[u].values[ok]-ku[ok],J[d].values[ok]-kd[ok]]; print(f'{s}s: windows {ok.sum()}, ask identical {np.mean(abs(a)<.06):.1%}, within 1c {np.mean(abs(a)<=1.01):.1%}, within 3c {np.mean(abs(a)<=3.01):.1%}, mean gap {a.mean():+.2f}, max {abs(a).max():.1f}')
    if s==120: J['ku']=ku; J['kd']=kd; J['late']=late.values
J.to_pickle('/home/claude/kal/J.pkl')
import math; fee=lambda p:math.ceil(7*(p/100)*(1-p/100)-1e-9)
def fav(u,d,y,cap):
    p=np.maximum(u,d); k=(u!=d)&(p<=cap)&(p+np.array([fee(v) if v==v else 9 for v in p])<100); w=((u>d)==y); r=np.where(w,100,0)-p-np.array([fee(v) if v==v else 0 for v in p]); return r[k],k
y=(J.result=='up').values; ot=(J.late<=121).values
for cap in(100,55):
    a,k=fav(J.upAsk.values[ot],J.downAsk.values[ot],y[ot],cap); b,k2=fav(J.ku.values[ot],J.kd.values[ot],y[ot],cap); print('cap',cap,'on-time windows',ot.sum(),'board prices',len(a),round(a.mean(),2),'| Kalshi minute record',len(b),round(b.mean(),2),'same choice',(k==k2).mean().round(3))
