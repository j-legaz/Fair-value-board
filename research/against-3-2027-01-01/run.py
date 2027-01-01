import pickle,math,numpy as np,pandas as pd,warnings; warnings.filterwarnings('ignore')
from data import T0,METALS
Ds=pickle.load(open('D.pkl','rb')); fee=lambda p:np.ceil(7*p/100*(1-p/100)-1e-9)
def asks(D,side,k):
    u,d=D[f'u{k}'].values,D[f'd{k}'].values; ok=(u>0)&(u<100)&(d>0)&(d<100); a=np.where(side,u,d); return np.where(ok,a,np.nan)
def bids(D,side,k): u,d=D[f'u{k}'].values,D[f'd{k}'].values; return np.where(side,100-d,100-u)       # what our side can be sold for
def bet(D,mask,side,k=2,cap=(0,100),tp=None,sl=None,at=None,dip=None):
    a=np.full(len(D),np.nan); m0=np.full(len(D),k)
    if dip:                                     # first minute 2..8 at which our side asks dip or less
        for j in range(8,1,-1): x=asks(D,side,j); h=x<=dip; a=np.where(h,x,a); m0=np.where(h,j,m0)
    else: a=asks(D,side,k); a=np.where((a>cap[0])&(a<=cap[1]),a,np.nan)
    c=a+fee(a); ok=mask&np.isfinite(a)&(c<100); w=(D.up.values==side); r=np.where(w,100.,0.)-c
    if tp or sl or at:
        done=np.zeros(len(D),bool)
        for j in range(k+1,(at or 14)+1):
            b=bids(D,side,j); g=np.isfinite(b)&(b>0)&(b<100)&~done; hit=np.zeros(len(D),bool)
            if tp: hit|=g&(b>=a+tp)
            if sl: hit|=g&(b<=a-sl)
            if at and j==at: hit|=g
            r=np.where(hit,b-fee(b)-c,r); done|=hit
    Q=pd.DataFrame(dict(i=np.arange(len(D)),o=D.o.values,day=D.day.values,a=a,w=w,r=r,c=c))[ok]; return Q
def V(D):
    """every variation: name -> (group, bets)"""
    L=D['last'].values; known=np.array([x is not None and x==x for x in L]); last=np.array([bool(x) if k else False for x,k in zip(L,known)]); opp=~last; n=D.n.values; r3=n>=3; J=D.jump.values.astype(bool)&D.vola.notna().values; Cm=~D.jump.values.astype(bool)&D.vola.notna().values; h,wk=D.h.values,D.wk.values; z={}
    def add(g,nm,mask,side=opp,**kw): z[nm]=(g,bet(D,mask&known,side,**kw))
    add('base','3+ in a row, as the board does it',r3)
    for x in(1,2,4,5,6,7): add('old: length',f'{x}+ in a row',n>=x)
    for x in(3,4,5,6): add('old: length',f'exactly {x} (one bet a run)' if x==3 else f'exactly {x}',n==x)
    for k in(1,*range(3,15)): add('old: minute',f'at minute {k}',r3,k=k)
    for c in((0,20),(0,25),(0,30),(0,35),(0,40),(0,45),(0,50),(0,55),(0,60),(0,70),(20,45),(30,50),(45,55),(50,60),(50,100),(55,100),(60,100),(70,100)): add('old: price',f'our side {c[0]}-{c[1]}c',r3,cap=c)
    for nm,f in dict(jumpy=J,calm=Cm,night=h<6,morning=(h>=6)&(h<12),afternoon=(h>=12)&(h<18),evening=h>=18,weekend=wk>=5,weekday=wk<5).items(): add('old: market and time',nm,r3&f)
    add('old: direction','after ups (bet Down)',r3&last); add('old: direction','after downs (bet Up)',r3&~last)
    R3,R1=D.r3.values,D.r1.values
    for nm,lo,hi in(('small run',0,1.8),('middling run',1.8,3),('big run',3,99),('very big run',5,99)): add('old: size',nm,r3&(R3>=lo)&(R3<hi))
    add('old: size','last window small',r3&(R1<.5)); add('old: size','last window big',r3&(R1>=1.5))
    for x in(4,5):
        for c in(50,60): add('old: two conditions',f'{x}+, our side up to {c}c',n>=x,cap=(0,c))
        add('old: two conditions',f'{x}+ jumpy',(n>=x)&J); add('old: two conditions',f'{x}+ calm',(n>=x)&Cm); add('old: two conditions',f'{x}+ big run',(n>=x)&(R3>=3))
    P=D.pat.values; cnt=lambda p,m:(p[:m].count('U'),p[:m].count('D')); full=lambda m:np.array(['?' not in p[:m] for p in P])
    def most(m,q): u=np.array([cnt(p,m)[0] for p in P]); f=full(m); return f&((u==q)|(u==m-q)),(u<m/2)     # bet against the majority
    for m,q in((4,3),(5,4),(6,5)): f,s=most(m,q); add('new: pattern',f'exactly {q} of the last {m} the same',f,side=s)
    for m,q in((5,4),(6,5)): u=np.array([cnt(p,m)[0] for p in P]); f=full(m); add('new: pattern',f'at least {q} of the last {m} the same',f&((u>=q)|(u<=m-q)),side=u<m/2)
    brk=np.array([('?' not in p[:4]) and p[1]==p[2]==p[3]!=p[0] for p in P]); add('new: pattern','run of 3 just broke: bet it keeps reversing',brk,side=last); add('new: pattern','run of 3 just broke: bet the run resumes',brk,side=opp)
    alt=np.array([p[:4] in('UDUD','DUDU') for p in P]); add('new: pattern','four alternating: bet it alternates again',alt,side=opp); add('new: pattern','four alternating: bet a repeat',alt,side=last)
    add('new: pattern','WITH 3 in a row (the opposite bet)',r3,side=last)
    m1,m2,m3=D.m1.values,D.m2.values,D.m3.values; add('new: shape','each move bigger than the last',r3&(m1>m2)&(m2>m3)); add('new: shape','each move smaller than the last',r3&(m1<m2)&(m2<m3)); add('new: shape','last window barely settled (under 0.02%)',r3&(m1<.02)); add('new: shape','last window over 0.2%',r3&(m1>.2))
    t4=D.tr4.values; td=np.where(last,t4,-t4); add('new: trend','run goes with the 4 hours before it',r3&(td>0)); add('new: trend','run goes against the 4 hours before it',r3&(td<0)); add('new: trend','run stretches a strong 4-hour move (over 0.5%)',r3&(td>.5))
    rv=D.rv.values; add('new: volume','heavy betting last window (1.3x usual)',r3&(rv>1.3)); add('new: volume','light betting last window (0.8x usual)',r3&(rv<.8))
    a1,a2=asks(D,opp,1),asks(D,opp,2); add('new: inside the window','our side rose from minute 1 to 2',r3&(a2>a1)); add('new: inside the window','our side fell from minute 1 to 2',r3&(a2<a1)); add('new: inside the window','our side fell 10c+ from minute 1 to 2',r3&(a2<=a1-10))
    for k in(3,5,7,10): add('new: inside the window',f'wait until our side leads at minute {k}',r3,k=k,cap=(50,100))
    for k in(5,7): add('new: inside the window',f'our side 50-70c at minute {k}',r3,k=k,cap=(50,70))
    for x in(40,30,20,10): add('new: wait for a dip',f'first time our side is {x}c or less, minutes 2-8',r3,dip=x)
    for x in(10,20,30): add('new: early exit',f'sell at +{x}c',r3,tp=x)
    for x in(15,25): add('new: early exit',f'sell at -{x}c',r3,sl=x)
    add('new: early exit','sell at +20c or -20c',r3,tp=20,sl=20); add('new: early exit','sell at +30c or -15c',r3,tp=30,sl=15)
    for k in(5,7,10): add('new: early exit',f'always sell at minute {k}',r3,at=k)
    c30=(0,30); add('new: two or more conditions','30c or less, jumpy',r3&J,cap=c30); add('new: two or more conditions','30c or less, calm',r3&Cm,cap=c30); add('new: two or more conditions','30c or less, 4+',n>=4,cap=c30); add('new: two or more conditions','40c or less, 4+',n>=4,cap=(0,40)); add('new: two or more conditions','40c or less, 5+',n>=5,cap=(0,40)); add('new: two or more conditions','30c or less, after downs (bet Up)',r3&~last,cap=c30); add('new: two or more conditions','30c or less, after ups (bet Down)',r3&last,cap=c30)
    add('new: two or more conditions','30c or less, sell at +20c',r3,cap=c30,tp=20); add('new: two or more conditions','30c or less, sell at +30c',r3,cap=c30,tp=30); add('new: two or more conditions','30c or less, big run',r3&(R3>=3),cap=c30); add('new: two or more conditions','30c or less, against the 4 hours before',r3&(td<0),cap=c30)
    add('new: two or more conditions','4+, jumpy, 50c or less',(n>=4)&J,cap=(0,50)); add('new: two or more conditions','4+, jumpy, noon to 6 PM',(n>=4)&J&(h>=12)&(h<18)); add('new: two or more conditions','jumpy, noon to 6 PM',r3&J&(h>=12)&(h<18)); add('new: two or more conditions','4+, jumpy, after downs (bet Up)',(n>=4)&J&~last); add('new: two or more conditions','4+, jumpy, after ups (bet Down)',(n>=4)&J&last)
    return z
def ci(q):
    if len(q)<20: return np.nan
    e=(q.r-q.r.mean()).groupby(q.day).sum(); k=len(e); return 1.96*math.sqrt((e**2).sum()*k/(k-1))/len(q) if k>1 else np.nan
if __name__=='__main__':
    A={k:V(D) for k,D in Ds.items()}; pickle.dump(A,open('A.pkl','wb')); B=Ds['BTC']; mid=np.median(B.o[B.o<T0]); rows=[]
    for nm,(g,q) in A['BTC'].items():
        y=q[q.o<T0]; l=q[q.o>=T0]; e=A['ETH'][nm][1]; m=pd.concat([A[x][nm][1].assign(day=lambda z:z.day) for x in METALS]); ms=[A[x][nm][1].r.mean() for x in METALS]
        rows.append(dict(group=g,name=nm,n=len(y),paid=y.a.mean(),won=100*y.w.mean(),y=y.r.mean(),pm=ci(y),h1=y.r[y.o<mid].mean(),h2=y.r[y.o>=mid].mean(),eth=e.r.mean(),epm=ci(e),ne=len(e),met=m.r.mean(),mpm=ci(m),nm=len(m),mpos=sum(x>0 for x in ms),nl=len(l),live=l.r.mean(),lpm=ci(l)))
    R=pd.DataFrame(rows); R.to_pickle('R.pkl'); pd.set_option('display.width',260,'display.max_rows',300,'display.max_colwidth',60)
    for g,x in R.groupby('group',sort=False): print('\n##',g); print(x.drop(columns='group').round(1).to_string(index=False))
