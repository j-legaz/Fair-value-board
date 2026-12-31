import sys; sys.argv=['x']
exec(open('score34.py').read().split('# ---- test 3')[0])
# check of the fill count against Kalshi's minute records: did the asking price come down to the offer?
ok=n=0; f=0
for t in A:
    o,a=D[t]; q=next((round(100*r[8],1),round(100*(1-r[4]),1)) for r in C[t] if r[0]==o+120 and r[8] is not None and r[4] is not None); up=q[0]>q[1]; off=round(max(q)-1,1)
    lows=[(100*r[6] if up else 100*(1-r[3])) for r in C[t] if o+120<r[0]<=o+840 and r[6] is not None and r[3] is not None]
    if not lows: continue
    m=min(lows)<=off+.01; k=(a[:,0]>120)&(a[:,0]<=840); z=a[k]; sp=np.where(up,z[:,1],100-z[:,1]); hit=(z[:,2]<0)==up; c=(~hit&(sp<=off+.01)).any(); ok+=m==c; n+=1; f+=m
print('fills by minute records',round(100*f/n,1),'% ; same answer as the trades in',ok,'of',n)
# looked at afterwards: the buyer's result before the fee, by size of the trade
R=[]; Z=[(0,10),(10,100),(100,1000),(1000,5000),(5000,1e12)]
for t in B:
    o,a=D[t]; yes=a[:,2]>0; n=abs(a[:,2]); paid=np.where(yes,a[:,1],100-a[:,1]); g=(np.where(yes==W[t],100.,0.)-paid)*n; fe=n*7*paid/100*(1-paid/100)
    for i,(x,y) in enumerate(Z): k=(n>=x)&(n<y); R.append((o,i,g[k].sum(),n[k].sum(),k.sum(),fe[k].sum()))
R=pd.DataFrame(R,columns='o i g n k fe'.split()); R['day']=day(R.o)
for i,(x,y) in enumerate(Z):
    q=R[(R.i==i)&(R.n>0)]; r,e=ratio(q.g.values,q.n.values,q.day); h=[ratio(z.g.values,z.n.values,z.day)[0] for z in(q[q.o<mid],q[q.o>=mid])]; print(f'trades of {x:.0f} to {y:.0f} contracts: buyer before fee {r:+.2f} ± {e:.2f}, after fee {r-q.fe.sum()/q.n.sum():+.2f}, halves {h[0]:+.2f} {h[1]:+.2f}, {q.k.sum():,.0f} trades, {100*q.n.sum()/R.n.sum():.0f}% of contracts')
# favorites against long shots, buyer before fee
