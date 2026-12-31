import sys; sys.path.insert(0,'/home/claude'); import kx3,time,pickle,os,random,calendar,concurrent.futures as cf,numpy as np,pandas as pd
from kx3 import get
from pull1h import ts
kx3.GAP[0]=0.052; CUT=1795564800
M=pd.read_pickle('/home/claude/kal/M.pkl'); M=M[M.result.isin(['yes','no'])].drop_duplicates('o'); M=M[M.o+900<CUT]; C=pickle.load(open('/home/claude/kal/C.pkl','rb'))
def at2(tk,o): return next(((round(100*r[8],1),round(100*(1-r[4]),1)) for r in C.get(tk,[]) if r[0]==o+120 and r[8] is not None and r[4] is not None),None)
W=[(a,int(b)) for a,b in zip(M.tk,M.o)]; rng=random.Random(11); rng.shuffle(W); B=W[:1200]; inB={x[0] for x in B}
def isA(w): q=at2(*w); return bool(q) and 0<q[0]<100 and 0<q[1]<100 and q[0]!=q[1] and max(q)<=55
A=[w for w in W if isA(w)][:1200]; T=B+[w for w in A if w[0] not in inB]; pickle.dump(dict(B=[x[0] for x in B],A=[x[0] for x in A]),open('sample.pkl','wb'))
# interleave, so that stopping early still leaves a fair sample of both
E=[w for w in A if w[0] not in inB]; T=[]; i=j=0
while i<len(B) or j<len(E):
    if i<len(B): T.append(B[i]); i+=1
    if j<len(E): T.append(E[j]); j+=1
def one(w):
    tk,o=w; out=[]; c=None
    for _ in range(80):
        a=get('/historical/trades',ticker=tk,limit=1000,cursor=c); t=a.get('trades')
        if t is None: return tk,o,None
        out+=[(ts(x['created_time'])-o,100*float(x['yes_price_dollars']),float(x['count_fp'])*(1 if x['taker_outcome_side']=='yes' else -1)) for x in t if not x.get('is_block_trade')]; c=a.get('cursor')
        if not c: break
    return tk,o,np.array(out,dtype='float32').reshape(-1,3)[::-1]
os.makedirs('full',exist_ok=True); have=set()
for f in os.listdir('full'): have|=set(pickle.load(open('full/'+f,'rb')))
T=[w for w in T if w[0] not in have]; t0=time.time(); print('full windows to pull',len(T),flush=True); buf={}; n=0; bad=0; part=len(os.listdir('full'))
with cf.ThreadPoolExecutor(16) as ex:
    for tk,o,r in ex.map(one,T):
        n+=1
        if r is None: bad+=1
        else: buf[tk]=(o,r)
        if len(buf)>=150 or n==len(T): pickle.dump(buf,open(f'full/p{part:03d}.pkl','wb')); part+=1; buf={}; print(n,'of',len(T),round(time.time()-t0),'s, requests',kx3.N,'bad',bad,flush=True)
