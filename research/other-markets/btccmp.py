import pickle,os,sys,math,numpy as np,pandas as pd; sys.argv=['score.py','look']
exec(open('score.py').read().split('PB=[')[0])
S=pickle.load(open('../trades/sample.pkl','rb')); X={}
for f in sorted(os.listdir('../trades/full')): X.update(pickle.load(open('../trades/full/'+f,'rb')))
b=pd.read_pickle('/home/claude/kal/M.pkl'); rb=dict(zip(b.tk,b.result=='yes')); R=[]
for t in S['B']:
    o,a=X[t]; yes=a[:,2]>0; n=abs(a[:,2]); cap=np.minimum(n,100); paid=np.where(yes,a[:,1],100-a[:,1]); mk=paid-np.where(yes==rb[t],100.,0.); f=7*paid/100*(1-paid/100); R.append((day(o),(mk*cap).sum(),cap.sum(),(f*cap).sum()))
R=np.array(R); r,e=ratio(R[:,1],R[:,2],R[:,0]); print(f'Bitcoin, trades capped at 100: sellers {r:+.2f} ± {e:.2f}, fee {R[:,3].sum()/R[:,2].sum():.2f}')
