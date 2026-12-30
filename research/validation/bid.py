import sys; sys.path.insert(0,'/home/claude/kal'); from eng import *
def table(cap=55,sel=None,wait_to=840,off=1):
    R=[]
    for r in M.itertuples():
        cs=C.get(r.tk)
        if not cs or r.result not in('yes','no'): continue
        by={c[0]-r.o:c for c in cs}; q=by.get(120)
        if not q or q[8] is None or q[4] is None: continue
        u,d=round(100*q[8],1),round(100*(1-q[4]),1)
        if not(0<u<100 and 0<d<100) or u==d or max(u,d)>cap: continue
        up=u>d; a=max(u,d); b=a-off; won=(r.result=='yes')==up; low=[]; f3=None; ft=None
        for s in range(180,wait_to+1,60):
            c=by.get(s)
            if not c: continue
            v=100*c[6] if up else 100*(1-c[3])   # lowest ask / highest bid in that minute
            if c[6] is None or c[3] is None: continue
            if v<=b+1e-6 and v>0 and ft is None: ft=s
            low.append(v)
        thr=min([v for v in low if v>0],default=999)<b-.5
        R.append((r.o,r.strike,a,won,ft,thr,d+u))
    T=pd.DataFrame(R,columns='o btc ask won ft thru two'.split()); T['take']=np.where(T.won,100,0)-T.ask-T.ask.map(fee); T['fill']=T.ft.notna(); T['bid']=np.where(T.fill,np.where(T.won,100,0)-(T.ask-off),0.0); T['day']=(T.o-18000)//86400; return T
if __name__=='__main__':
    for off in(1,2):
        T=table(55,off=off); print(f'\nfavorite up to 55c, offer {off}c under, resting to 1 minute before the close; {len(T)} orders')
        for nm,k in(('all',T.o>0),('before Dec 4',T.o<1796360400),('Dec 4-22 (~$47k)',(T.o>=1796360400)&(T.o<1797989400)),('live days',T.o>=1797989400)):
            t=T[k]; f=t[t.fill]; n=t[~t.fill]
            if len(t)<20: continue
            df=(t.bid-t['take']); print(f'  {nm}: orders {len(t)}, filled {len(f)/len(t):.1%} (by 3 min later {np.mean(t.ft<=300):.1%}; price went past it {t.thru.mean():.1%}) | paying the ask {st(t["take"].values)} | filled offers {st(f.bid.values)}, won {f.won.mean():.1%} | unfilled {len(n)}, won {n.won.mean() if len(n) else 0:.1%} | per order offer minus ask {df.mean():+.2f} ± {1.96*df.std()/len(t)**.5:.2f}')
