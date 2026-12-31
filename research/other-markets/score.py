import sys,os,pickle,math,numpy as np,pandas as pd
PART=[a for a in sys.argv[1:] if a!='fake'][0]; FAKE='fake' in sys.argv; rng=np.random.default_rng(3)
G={'coins':'KXETH15M KXSOL15M KXXRP15M KXDOGE15M KXHYPE15M KXBNB15M KXZEC15M KXNEAR15M KXCRYPTOLEAD15M','metals+energy':'KXGOLD15M KXSILVER15M KXPLATINUM15M KXPALLADIUM15M KXCOPPER15M KXWTI15M KXBRENT15M KXNATGAS15M','currencies':'KXEURUSD15M KXGBPUSD15M KXUSDJPY15M KXUSDCAD15M KXAUDUSD15M KXUSDMXN15M','stocks+rates':'KXINX15M KX2YRRATE15M KX5YRRATE15M KX10YRRATE15M KX30YRRATE15M','hourly BTC':'KXBTCD'}
G={k:v.split() for k,v in G.items()}; grp={s:k for k,v in G.items() for s in v}
M=pd.concat([pd.read_pickle('M/'+f).assign(s=f[:-4]) for f in os.listdir('M') if len(pd.read_pickle('M/'+f))]); M=M[M.result.isin(['yes','no'])]; res=dict(zip(M.tk,M.result=='yes'))
D={}
for f in sorted(os.listdir(PART)): D.update(pickle.load(open(f'{PART}/{f}','rb')))
D={k:v for k,v in D.items() if v[2]-v[1]==900}
if os.path.exists(f'hourly_{PART}.pkl'):
    for k,(o,c,st,r,a) in pickle.load(open(f'hourly_{PART}.pkl','rb')).items(): D[k]=('KXBTCD',o,c,a,[]); res[k]=r=='yes'
def at(k,o,m): return next(((round(100*r[8],1),round(100*(1-r[4]),1)) for r in k if r[0]==o+60*m and r[8] is not None and r[4] is not None),None)
if FAKE:      # results drawn from the last price near the 2-minute mark (15-minute markets) or the middle of the window
    for k,(s,o,c,a,q) in D.items():
        p=at(q,o,2); y=(p[0]+100-p[1])/200 if p else (a[len(a)//2,1]/100 if len(a) else .5); res[k]=rng.random()<y
fee=lambda p:7*(p/100)*(1-p/100); fee1=lambda p:math.ceil(7*(p/100)*(1-p/100)-1e-9); day=lambda o:(o-18000)//86400
def ratio(x,n,g,z=1.96):
    x,n=np.asarray(x,float),np.asarray(n,float); r=x.sum()/n.sum(); e=pd.Series(x-r*n).groupby(np.asarray(g)).sum(); k=len(e); return r,(z*math.sqrt((e**2).sum()*k/(k-1))/n.sum() if k>1 else float('nan'))
PB=[(1,20),(20,50),(50,80),(80,99.0001)]; MB=[(0,120),(120,300),(300,600),(600,900)]; R=[]; CELL=[]; B=[]; O=[]; SP=[]
# three windows in a row, from the full list of results
run={}
for s,m in M[M.c-M.o==900].groupby('s'):
    m=m.sort_values('c'); c=m.c.values; y=(m.result=='yes').values
    for i in range(3,len(m)):
        if c[i-1]==c[i]-900 and c[i-2]==c[i]-1800 and c[i-3]==c[i]-2700 and y[i-1]==y[i-2]==y[i-3]: run[m.tk.values[i]]=not y[i-1]
for k,(s,o,c,a,q) in D.items():
    yes=a[:,2]>0; n=abs(a[:,2]); cap=np.minimum(n,100); paid=np.where(yes,a[:,1],100-a[:,1]); w=res[k]; mk=paid-np.where(yes==w,100.,0.); f=7*paid/100*(1-paid/100); ln=c-o
    R.append((s,o,(mk*cap).sum(),cap.sum(),(f*cap).sum(),(mk*n).sum(),n.sum(),(f*n).sum(),len(a)))
    for pi,(p0,p1) in enumerate(PB):
        for mi,(m0,m1) in enumerate(MB):
            j=(paid>=p0)&(paid<p1)&(a[:,0]>=m0*ln/900)&(a[:,0]<m1*ln/900)
            if j.any(): CELL.append((s,o,pi,mi,(mk*cap)[j].sum(),cap[j].sum(),(f*cap)[j].sum()))
    if s in('KXCRYPTOLEAD15M','KXBTCD'): continue
    def bet(nm,up,p):
        if 0<p<100: B.append((s,o,nm,p,up==w,(100 if up==w else 0)-p-fee(p),(100 if up==w else 0)-p-fee1(p)))
    p=at(q,o,2)
    if p and 0<p[0]<100 and 0<p[1]<100:
        SP.append((s,p[0]+p[1]-100))
        if p[0]!=p[1]:
            up=p[0]>p[1]; h=max(p); bet('every favorite',up,h)
            if h<=55:
                bet('favorite to 55',up,h); off=round(h-1,1); j=(a[:,0]>120)&(a[:,0]<=840); z=a[j]; sp=np.where(up,z[:,1],100-z[:,1]); hit=(z[:,2]<0)==up; anyf=bool((hit&(sp<=off+.01)).any()); thr=bool((sp<off-.01).any() or (~hit&(sp<=off+.01)).any()); v=(100 if up==w else 0); O.append((s,o,anyf,thr,v-off,v-h-fee(h),up==w))
        if k in run: bet('against 3',run[k],p[0] if run[k] else p[1])
        j=(a[:,0]>60)&(a[:,0]<=120); u=n[j&yes][-1000:].sum(); d=n[j&~yes][-1000:].sum()
        if u+d>=50 and max(u,d)/(u+d)>=.65: bet('with the rush',u>d,p[0] if u>d else p[1])
    p=at(q,o,8)
    if p and p[0]!=p[1] and 95<=max(p)<100: bet('95 and up, minute 8',p[0]>p[1],max(p))
R=pd.DataFrame(R,columns='s o x n f xa na fa t'.split()); R['day']=day(R.o); R['g']=R.s.map(grp); CELL=pd.DataFrame(CELL,columns='s o pi mi x n f'.split()); CELL['day']=day(CELL.o); CELL['g']=CELL.s.map(grp); B=pd.DataFrame(B,columns='s o b a w p p1'.split()); B['day']=day(B.o); B['g']=B.s.map(grp); O=pd.DataFrame(O,columns='s o any thr off pay w'.split()); O['day']=day(O.o); O['g']=O.s.map(grp); SP=pd.DataFrame(SP,columns='s sp'.split()).groupby('s').sp.agg(['median','mean'])
if __name__=='__main__':
    print('windows',len(R),'markets',R.s.nunique(),'trades',R.t.sum()); print('\nTEST 1: the resting side, cents a contract, no fee (each trade at most 100 contracts); z = size over luck')
    T=[]
    for s in [x for v in G.values() for x in v]:
        q=R[(R.s==s)&(R.n>0)]
        if len(q)<20: continue
        r,e=ratio(q.x,q.n,q.day); ra,ea=ratio(q.xa,q.na,q.day); f=q.f.sum()/q.n.sum(); se=e/1.96; T.append(s); sp=SP['median'].get(s,float('nan')); print(f'{s:16s} {len(q):5d} win {q.t.median():6.0f} trades  spread {sp:4.1f}  sellers {r:+6.2f} ± {e:4.2f} z {r/se:+5.1f}  buyers after fee {-r-f:+6.2f} z {(-r-f)/se:+5.1f}  all contracts {ra:+6.2f} ± {ea:4.2f}', 'SELLER LEAD' if r/se>3.3 else 'BUYER LEAD' if (-r-f)/se>3.3 else '')
    for g in list(G)+['all 15-minute']:
        q=R[(R.g==g)] if g in G else R[R.s!='KXBTCD']
        if len(q): r,e=ratio(q.x,q.n,q.day); ra,ea=ratio(q.xa,q.na,q.day); print(f'  {g:14s} sellers {r:+.2f} ± {e:.2f}  buyers after fee {-r-q.f.sum()/q.n.sum():+.2f}   all contracts {ra:+.2f} ± {ea:.2f}')
    print('\nTEST 2: five bets, $100 order fee')
    def line(q): return f'{len(q):6d} bets won {100*q.w.mean():5.1f}% paid {q.a.mean():5.1f}  {q.p.mean():+6.2f} ± {ratio(q.p,np.ones(len(q)),q.day)[1]:5.2f}  (one contract {q.p1.mean():+.2f})'
    for b in B.b.unique():
        q=B[B.b==b]; print(f'{b:20s} all        ',line(q))
        for g in list(G)[:4]:
            h=q[q.g==g]
            if len(h)>5: print(f'{"":20s} {g:12s}',line(h))
        for s,h in q.groupby('s'):
            if len(h)<20: continue
            r,e=ratio(h.p,np.ones(len(h)),h.day)
            if r/(e/1.96)>2: print(f'      {s:16s}',line(h),f'z {r/(e/1.96):.1f}','LEAD' if r/(e/1.96)>3.6 else '')
    print('\nTEST 3: cells by group (sellers; buyers after fee), z in brackets, only |z|>2 and leads')
    for g in G:
        for pi in range(4):
            for mi in range(4):
                q=CELL[(CELL.g==g)&(CELL.pi==pi)&(CELL.mi==mi)]
                if len(q)<30: continue
                r,e=ratio(q.x,q.n,q.day); se=e/1.96; bf=-r-q.f.sum()/q.n.sum()
                if abs(r/se)>2 or bf/se>1.5: print(f'  {g:14s} paid {PB[pi][0]:.0f}-{PB[pi][1]:.0f}, part {mi+1}: sellers {r:+6.2f} (z {r/se:+.1f}), buyers after fee {bf:+6.2f} (z {bf/se:+.1f}), {len(q)} windows','SELLER LEAD' if r/se>3.4 else 'BUYER LEAD' if bf/se>3.4 else '')
    print('\nTEST 4: 1 cent under on the favorite to 55')
    for g in list(G)[:4]+['all']:
        q=O if g=='all' else O[O.g==g]
        if len(q)<20: continue
        one=np.ones(len(q)); 
        for c in('any','thr'):
            per=np.where(q[c],q.off,0.); print(f'  {g:14s} {c}: orders {len(q)} filled {100*q[c].mean():.0f}% won if filled {100*q[q[c]].w.mean():.1f}%  an order {ratio(per,one,q.day)[0]:+.2f} ± {ratio(per,one,q.day)[1]:.2f}  paying {q.pay.mean():+.2f}  difference {ratio(per-q.pay,one,q.day)[0]:+.2f} ± {ratio(per-q.pay,one,q.day)[1]:.2f}')
