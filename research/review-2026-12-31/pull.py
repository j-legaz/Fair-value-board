# Trades in the 90 seconds after the minute-8 mark, for every past bet of the rule. Read only.
import sys,os,pickle,time,calendar,concurrent.futures as cf,numpy as np,pandas as pd; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get; kx3.GAP[0]=0.06
A=pd.read_pickle('sure_bets.pkl'); F='real/tr.pkl'; D=pickle.load(open(F,'rb')) if os.path.exists(F) else {}; CUT=1795564800
def ts(s): h,_,f=s.rstrip('Z').partition('.'); return calendar.timegm(time.strptime(h,'%Y-%m-%dT%H:%M:%S'))+(float('0.'+f) if f else 0.)
def one(x):
    t,o=x; a=get('/historical/trades' if o+900<CUT else '/markets/trades',ticker=t,limit=1000,min_ts=o+480,max_ts=o+570); r=a.get('trades')
    if r is None: return t,None
    return t,(np.array([(ts(x['created_time'])-o,100*float(x['yes_price_dollars']),float(x['count_fp']),1. if x['taker_outcome_side']=='yes' else 0.) for x in r if not x.get('is_block_trade')],dtype='float32').reshape(-1,4),bool(a.get('cursor')))
W=[(t,o) for t,o in zip(A.t,A.o) if t not in D]; W.sort(key=lambda x:x[1]); t0=time.time(); bad=0
with cf.ThreadPoolExecutor(10) as ex:
    for i,(t,r) in enumerate(ex.map(one,W),1):
        if r is None: bad+=1
        else: D[t]=r
        if i%1000==0 or i==len(W): pickle.dump(D,open(F+'.t','wb')); os.replace(F+'.t',F); print(i,len(W),round(time.time()-t0),'s bad',bad,flush=True)
