import sys; sys.path.insert(0,'/home/claude'); import kx3,time,pickle,os,random,calendar,concurrent.futures as cf,numpy as np,pandas as pd,threading
from kx3 import get
kx3.GAP[0]=0.052
M=pd.read_pickle('/home/claude/kal/M.pkl'); M=M[M.result.isin(['yes','no'])].drop_duplicates('o')
def ts(s):      # 2026-12-14T09:31:59.995687Z
    h,_,f=s.rstrip('Z').partition('.'); return calendar.timegm(time.strptime(h,'%Y-%m-%dT%H:%M:%S'))+(float('0.'+f) if f else 0.)
def one(tk,o):
    a=get('/historical/trades' if o<1795564800 else '/markets/trades',ticker=tk,limit=1000,min_ts=o+60,max_ts=o+120); t=a.get('trades')
    if t is None: return tk,o,None,str(a)[:80]
    r=np.array([(ts(x['created_time'])-o,100*float(x['yes_price_dollars']),float(x['count_fp']),1. if x['taker_outcome_side']=='yes' else 0.) for x in t if not x.get('is_block_trade')],dtype='float32').reshape(-1,4)
    return tk,o,r,bool(a.get('cursor'))
F='flow1.pkl'; D=pickle.load(open(F,'rb')) if os.path.exists(F) else {}
W=[(a,int(b)) for a,b in zip(M.tk,M.o) if a not in D]; random.Random(7).shuffle(W); W.sort(key=lambda x:x[1]>=1795564800); L=threading.Lock(); t0=time.time(); bad=0
print('to pull',len(W),flush=True)
with cf.ThreadPoolExecutor(16) as ex:
    for i,(tk,o,r,m) in enumerate(ex.map(lambda w:one(*w),W),1):
        if r is None: bad+=1; print('bad',tk,m,flush=True) if bad<10 else None
        else: D[tk]=(o,r,m)
        if i%2000==0 or i==len(W): pickle.dump(D,open(F+'.t','wb')); os.replace(F+'.t',F); print(i,'of',len(W),round(time.time()-t0),'s, requests',kx3.N,'bad',bad,flush=True)
