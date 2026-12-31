import sys,os,pickle,math,numpy as np,pandas as pd
FAKE='fake' in sys.argv; rng=np.random.default_rng(3)
M=pd.read_pickle('/home/claude/kal/M.pkl'); M=M[M.result.isin(['yes','no'])].drop_duplicates('o'); res=dict(zip(M.tk,M.result)); vol=dict(zip(M.tk,M.vol)); C=pickle.load(open('/home/claude/kal/C.pkl','rb')); S=pickle.load(open('sample.pkl','rb'))
fee1=lambda p:math.ceil(7*(p/100)*(1-p/100)-1e-9); feeb=lambda p:7*(p/100)*(1-p/100)
D={}
for f in sorted(os.listdir('full')): D.update(pickle.load(open('full/'+f,'rb')))
got=set(D); B=[t for t in S['B'] if t in got]; A=[t for t in S['A'] if t in got]
print('windows with every trade',len(D),'random',len(B),'of',len(S['B']),'record C bets',len(A),'of',len(S['A']))
r=[abs(D[t][1][:,2]).sum()/vol[t] for t in B if vol.get(t)]; print('contracts against Kalshi volume: median',np.median(r).round(3),'lowest tenth',np.quantile(r,.1).round(3)); print('trades a window: median',np.median([len(D[t][1]) for t in B]))
def win(t):
    if not FAKE: return res[t]=='yes'
    q=next((50*(r[8]+1-(1-r[4])) for r in C.get(t,[]) if r[0]==D[t][0]+120 and r[8] is not None and r[4] is not None),50); return rng.random()<q/100
W={t:win(t) for t in D}; mid=np.median([D[t][0] for t in D]); day=lambda o:(o-18000)//86400
def ratio(x,n,g,z=1.96):
    r=x.sum()/n.sum(); e=pd.Series(x-r*n).groupby(np.asarray(g)).sum(); k=len(e); return r,(z*math.sqrt((e**2).sum()*k/(k-1))/n.sum() if k>1 else float('nan'))
# ---- test 3
PB=[(1,20),(20,50),(50,80),(80,99.0001)]; MB=[(0,120),(120,300),(300,600),(600,900)]; R=[]
for t in B:
    o,a=D[t]; yes=a[:,2]>0; n=abs(a[:,2]); paid=np.where(yes,a[:,1],100-a[:,1]); won=yes==W[t]; mk=(paid-np.where(won,100.,0.))*n
    for pi,(p0,p1) in enumerate(PB):
        for mi,(m0,m1) in enumerate(MB):
            k=(paid>=p0)&(paid<p1)&(a[:,0]>=m0)&(a[:,0]<m1); R.append((o,pi,mi,mk[k].sum(),n[k].sum(),k.sum(),(n[k]*7*paid[k]/100*(1-paid[k]/100)).sum()))
R=pd.DataFrame(R,columns='o pi mi x n k fee'.split()); R['day']=day(R.o)
print('\nTEST 3 what the resting side makes, cents a contract (no fee), 95% range'); r,e=ratio(R.x.values,R.n.values,R.day); print(f' everything {r:+.3f} ± {e:.3f} on {R.n.sum():,.0f} contracts; buyers lose that plus a fee of {R.fee.sum()/R.n.sum():.2f}')
H=R.groupby('o')[['x','n']].sum().reset_index(); q=H.x/H.n.where(H.n>0); print(f' each window counted once {q.mean():+.3f} ± {1.96*q.std()/len(q)**.5:.3f}')
for pi,(p0,p1) in enumerate(PB):
    for mi,(m0,m1) in enumerate(MB):
        q=R[(R.pi==pi)&(R.mi==mi)&(R.n>0)]
        if len(q)<10: continue
        r,e=ratio(q.x.values,q.n.values,q.day); r3,e3=ratio(q.x.values,q.n.values,q.day,2.97); h=[ratio(z.x.values,z.n.values,z.day)[0] for z in(q[q.o<mid],q[q.o>=mid])]; w=(q.x/q.n); print(f' buyer paid {p0:3.0f}-{p1:3.0f}c, minute {m0//60:2d}-{m1//60:2d}: {r:+6.2f} ± {e:4.2f}  halves {h[0]:+6.2f} {h[1]:+6.2f}  share of contracts {100*q.n.sum()/R.n.sum():4.1f}%  window-equal {w.mean():+6.2f} ± {1.96*w.std()/len(w)**.5:4.2f}  {"LEAD" if r>e3 and min(h)>0 else ""}')
# ---- test 4
R=[]
for t in A:
    o,a=D[t]; q=next((round(100*r[8],1),round(100*(1-r[4]),1)) for r in C[t] if r[0]==o+120 and r[8] is not None and r[4] is not None); up=q[0]>q[1]; ask=max(q); off=round(ask-1,1)
    k=(a[:,0]>120)&(a[:,0]<=840); z=a[k]; sp=np.where(up,z[:,1],100-z[:,1]); hit=(z[:,2]<0)==up; n=abs(z[:,2]); eps=.01      # hit: the taker bought the other side, so a bid on ours was sold to
    any_=(hit&(sp<=off+eps)).any(); buyat=(~hit&(sp<=off+eps)).any(); thr=(sp<off-eps).any(); at=n[hit&(abs(sp-off)<=eps)].sum(); w=W[t]==up; R.append((o,ask,w,any_,thr,at>=8000 or thr,buyat,at,(100 if w else 0)-off,(100 if w else 0)-ask-fee1(ask),(100 if w else 0)-ask-feeb(ask)))
R=pd.DataFrame(R,columns='o ask w any through line cross at off pay payb'.split()); R['day']=day(R.o); one=np.ones(len(R)); g=lambda x,s=R:ratio(np.asarray(x,float),np.ones(len(s)),s.day)
print('\nTEST 4 record C, 1 cent under the asking price at 2 minutes'); print(' orders',len(R),f'won {100*R.w.mean():.1f}%','paying the ask: %+.2f ± %.2f'%g(R.pay),'($100 order fee %+.2f ± %.2f)'%g(R.payb))
for c,nm in(('any','any trade at the offer'),('cross','a buyer paid the offer or less'),('line','8,000 contracts first'),('through','a trade below it')):
    F=R[R[c]]; per=np.where(R[c],R.off,0.); print(f' {nm:32s} filled {100*R[c].mean():5.1f}%  won if filled {100*F.w.mean():5.1f}%  won if not {100*R[~R[c]].w.mean():5.1f}%','  a filled offer %+.2f ± %.2f'%g(F.off,F),'  an order %+.2f ± %.2f'%g(per),'  against paying %+.2f ± %.2f'%g(per-R.pay),'($100 fee %+.2f ± %.2f)'%g(per-R.payb))
print(' contracts sold to buyers at the offer price, among filled: median',R['at'][R['any']].median())
