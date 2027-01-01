# 1) how close the rebuilt prices are to Kalshi's own minute record; 2) does the second of the bet matter
import pickle,math,numpy as np,pandas as pd
C=pickle.load(open('/home/claude/kal/C.pkl','rb')); M=pd.read_pickle('/home/claude/kal/M.pkl').drop_duplicates('o').set_index('tk'); Z=np.load('sample_seconds.npz',allow_pickle=True); S=pickle.load(open('/home/claude/trades/sample.pkl','rb')); T=list(Z['tickers']); O=Z['open']; U=Z['up_ask']; D=Z['down_ask']; A=Z['age']
d=[];fav=[];by={}
for j,t in enumerate(T):
    for x in C.get(t,[]):
        m=x[0]-O[j]
        if m%60==0 and 60<=m<=840 and x[8] is not None and x[4] is not None and not np.isnan(U[j,m-1]):
            ua,da=100*x[8],100*(1-x[4]); d.append((U[j,m-1]-ua,D[j,m-1]-da,A[j,m-1],O[j])); fav.append((ua>da)==(U[j,m-1]>D[j,m-1]) if ua!=da and U[j,m-1]!=D[j,m-1] else np.nan)
d=np.array(d); e=np.abs(d[:,:2]).max(axis=1); late=d[:,3]>=1782864000; print('minute marks compared',len(d),'| rebuilt ask minus Kalshi\'s: mean',d[:,0].mean().round(2),d[:,1].mean().round(2),'| within 1¢',np.mean(e<=1.01).round(3),'within 2¢',np.mean(e<=2.01).round(3),'3¢+ off',np.mean(e>=3).round(3),'| same favorite',np.nanmean(fav).round(3)); print(' since July (busy):',np.mean(e[late]<=1.01).round(3),np.mean(e[late]>=3).round(3),'| before:',np.mean(e[~late]<=1.01).round(3),np.mean(e[~late]>=3).round(3),'| typical age of the last trade s',np.median(d[:,2]).round(1),np.median(d[late,2]).round(1))
fee=lambda p:np.ceil(7*p/100*(1-p/100)-1e-9); up=np.array([M.result[t]=='yes' for t in T]); rnd=np.isin(T,S['B']); day=(O-18000)//86400
def bet(s,mask,lim=55,lo=0):
    u,dn=U[:,s-1],D[:,s-1]; ok=mask&~np.isnan(u)&~np.isnan(dn)&(u!=dn)&(A[:,s-1]<=20); p=np.maximum(u,dn); ok&=(p<=lim)&(p>=lo)&(np.minimum(u,dn)>0); side=u>dn; w=side==up; r=np.where(w,100,0)-p-fee(p); return ok,side,r,w
def ci(r,dd): e=pd.Series(r-r.mean()).groupby(dd).sum(); n=len(e); return 1.96*math.sqrt((e**2).sum()*n/(n-1))/len(r)
print('random windows',rnd.sum()); ok0,s0,r0,w0=bet(120,rnd)
for s in(60,90,105,115,120,125,135,150,180,240,300,420,600):
    ok,sd,r,w=bet(s,rnd); both=ok&ok0; print(f' favorite to 55¢ bought at {s//60}:{s%60:02d}: {ok.sum():4d} bets {w[ok].mean():.1%} won {r[ok].mean():+.1f} ± {ci(r[ok],day[ok]):.1f} | same pick as at 2:00 in {np.mean(sd[both]==s0[both]):.0%} of shared windows ({both.sum()})')
# flicker: how often the favorite side changes within 5 seconds of the mark, all windows with the bet
k=ok0; flips=[np.mean((U[k,s-1]>D[k,s-1])!=s0[k]) for s in(115,118,122,125)]; print('favorite at 55¢ or less at 2:00: other side was the favorite at 1:55, 1:58, 2:02, 2:05 in',np.round(flips,3))
