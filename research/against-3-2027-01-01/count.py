import pandas as pd,numpy as np,pickle,warnings; warnings.filterwarnings('ignore')
from data import feat
C='SOL XRP DOGE HYPE BNB ZEC NEAR'.split(); F='EURUSD GBPUSD USDJPY USDCAD AUDUSD USDMXN INX'.split(); Q=[]
for x in C+F:
    M=pd.read_pickle(f'/home/claude/other/M/KX{x}15M.pkl'); M=M[M.result.isin(['yes','no'])&M.strike.notna()].drop_duplicates('o'); D=feat(pd.DataFrame(dict(o=M.o,s=M.strike.astype(float),up=M.result=='yes',vol=M.vol.astype(float),tk=M.tk,c=M.c,st=M.s)))
    k=(D.n>=3)&D.jump&D.vola.notna()&(D.h>=12)&(D.h<18); q=D[k].assign(mk=x); print(x,len(D),'runs',(D.n>=3).sum(),'qualify',k.sum(),q.day.min(),q.day.max()); Q.append(q)
Q=pd.concat(Q); Q.to_pickle('Q.pkl'); print('to download',len(Q),'| before the archive cut',(Q.st<1795564800).sum())
