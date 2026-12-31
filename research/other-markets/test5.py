import sys; PARTX=sys.argv[1]; sys.argv=['score.py',PARTX]+sys.argv[2:]
exec(open('/home/claude/other/score.py').read().split('PB=[(1')[0]); D={k:v for k,v in D.items() if v[0] not in('KXBTCD','KXCRYPTOLEAD15M')}
R=[]
for k,(s,o,c,a,q) in D.items():
    w=res[k]
    for r in q:
        m=(r[0]-o)//60
        if not 1<=m<=13 or r[4] is None or r[8] is None: continue
        yb,nb=round(100*r[4],1),round(100*(1-r[8]),1); j=(a[:,0]>60*m)&(a[:,0]<=60*m+60); z=a[j]
        for up,b in((True,yb),(False,nb)):
            if not 1<=b<=98: continue
            sp=np.where(up,z[:,1],100-z[:,1]); hit=(z[:,2]<0)==up; first=bool((hit&(sp<=b+.01)).any()); last=bool((sp<b-.01).any()); v=(100 if up==w else 0)-b; R.append((s,o,m,b,first,last,v))
R=pd.DataFrame(R,columns='s o m b first last v'.split()); R['day']=day(R.o); R['g']=R.s.map(grp); R.to_pickle(f't5_{PARTX}.pkl')
def show(nm,q):
    for c in('first','last'):
        f=q[q[c]]; r,e=ratio(f.v,np.ones(len(f)),f.day); print(f'{nm:16s} {c:5s} offers {len(q):7d} filled {100*q[c].mean():4.0f}%  per filled {r:+6.2f} ± {e:.2f}')
show('gold',R[R.s=='KXGOLD15M']); show('all but gold',R[R.s!='KXGOLD15M']); show('all markets',R)
for g in list(G)[:4]: show(g,R[R.g==g])
