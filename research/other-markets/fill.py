import os,pickle,numpy as np,pandas as pd
A=pd.read_pickle('sure_bets.pkl'); A=A[A.s=='KXWTI15M'].set_index('t'); D={}
for part in('look','shut'):
    for f in os.listdir(part):
        for k,v in pickle.load(open(f'{part}/{f}','rb')).items():
            if k in A.index: D[k]=v
R=[]; m=pd.read_pickle('M/KXWTI15M.pkl').set_index('tk')
for t,(s,o,c,a,q) in D.items():
    b=A.loc[t]; r=next(r for r in q if r[0]==o+480); up=100*r[8]>100*(1-r[4]); sp=np.where(up,a[:,1],100-a[:,1]); buy=(a[:,2]>0)==up; n=abs(a[:,2])
    x={}
    for w in(10,30,60):
        j=(a[:,0]>480)&(a[:,0]<=480+w)&buy; x[f'any{w}']=j.any(); x[f'at{w}']=n[j&(sp<=b.p+.05)].sum(); x[f'first{w}']=sp[j][0] if j.any() else np.nan
    x['p']=b.p; x['w']=b.w; R.append(x)
R=pd.DataFrame(R); print('oil bets with every trade saved',len(R))
for w in(10,30,60): print(f'within {w} s after minute 8: someone bought that side in {100*R[f"any{w}"].mean():.0f}%, first price against the ask {(R[f"first{w}"]-R.p).median():+.1f} (mean {(R[f"first{w}"]-R.p).mean():+.2f}); contracts bought at the ask or lower: median {R[f"at{w}"].median():.0f}, at least 100 in {100*(R[f"at{w}"]>=100).mean():.0f}%')
