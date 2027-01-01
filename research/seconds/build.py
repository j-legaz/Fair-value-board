# Second-by-second Kalshi prices rebuilt from its trade record. A buyer of Up at p shows the Up ask was p; a buyer of Down shows the Down ask was 100-p.
# If one side has no buyer in the last 20 seconds, its ask is taken from the other side (the two asks add to about 101).
import pickle,os,numpy as np,pandas as pd
def asks(sec,yp,up,grid,stale=20):
    o=np.argsort(sec,kind='stable'); sec,yp,up=sec[o],yp[o],up[o]; n=len(sec); idx=np.arange(n)
    lu=np.maximum.accumulate(np.where(up,idx,-1)); ld=np.maximum.accumulate(np.where(~up,idx,-1)); i=np.searchsorted(sec,grid,side='right')-1; ok=i>=0; i0=np.where(ok,i,0)
    a=lu[i0]; b=ld[i0]; ua=np.where(ok&(a>=0),yp[np.maximum(a,0)],np.nan); da=np.where(ok&(b>=0),100-yp[np.maximum(b,0)],np.nan); tu=np.where(ok&(a>=0),sec[np.maximum(a,0)],-1e9); td=np.where(ok&(b>=0),sec[np.maximum(b,0)],-1e9)
    su=(grid-tu)>stale; sd=(grid-td)>stale; ua2=np.where(su&~sd,101-da,ua); da2=np.where(sd&~su,101-ua,da); both=su&sd; ua2=np.where(both&(tu>=td),ua,ua2); da2=np.where(both&(tu>=td),101-ua,da2); ua2=np.where(both&(tu<td),101-da,ua2); da2=np.where(both&(tu<td),da,da2)
    age=np.minimum(grid-tu,grid-td); return ua2.astype('float32'),da2.astype('float32'),age.astype('float32')
if __name__=='__main__':
    D={}
    for f in sorted(os.listdir('/home/claude/trades/full')): D.update(pickle.load(open('/home/claude/trades/full/'+f,'rb')))
    S=pickle.load(open('/home/claude/trades/sample.pkl','rb')); print({k:(type(v),len(v)) for k,v in S.items()})
    G=np.arange(1,901,dtype=float); T=sorted(D,key=lambda t:D[t][0]); U=np.full((len(T),900),np.nan,'float32'); Dn=U.copy(); A=U.copy()
    for j,t in enumerate(T):
        o,a=D[t]
        if len(a): U[j],Dn[j],A[j]=asks(a[:,0].astype(float),a[:,1].astype(float),a[:,2]>0,G)
    np.savez_compressed('sample_seconds.npz',tickers=np.array(T),open=np.array([D[t][0] for t in T]),up_ask=U,down_ask=Dn,age=A); print('sample',U.shape,'file MB',round(os.path.getsize('sample_seconds.npz')/1e6,1))
    F=pickle.load(open('/home/claude/trades/flow1.pkl','rb')); T2=sorted(F,key=lambda t:F[t][0]); G2=np.arange(90,121,dtype=float); U2=np.full((len(T2),31),np.nan,'float32'); D2=U2.copy(); A2=U2.copy(); first=np.zeros(len(T2),'float32')
    for j,t in enumerate(T2):
        o,a=F[t]
        if len(a): U2[j],D2[j],A2[j]=asks(a[:,0].astype(float),a[:,1].astype(float),a[:,3]>0,G2); first[j]=a[:,0].min() if len(a)>=1000 else 60
        else: first[j]=999
    np.savez_compressed('year_seconds_90_120.npz',tickers=np.array(T2),open=np.array([F[t][0] for t in T2]),up_ask=U2,down_ask=D2,age=A2,covered_from=first); print('year',U2.shape,'covered from second, share of windows: 90s',np.mean(first<=90).round(3),'100s',np.mean(first<=100).round(3),'110s',np.mean(first<=110).round(3),'115s',np.mean(first<=115).round(3))
