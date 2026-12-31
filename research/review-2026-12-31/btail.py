# Tail of record D's rule (95 cents or more at minute 8) on Bitcoin over the year, and of the bot's rule, from saved minute prices
import pickle,math,numpy as np,pandas as pd
M=pd.read_pickle('/home/claude/kal/M.pkl'); M=M[M.result.isin(['yes','no'])].drop_duplicates('o').sort_values('o'); C=pickle.load(open('/home/claude/kal/C.pkl','rb')); fee=lambda p:7*p/100*(1-p/100)
def at(tk,o,s): return next(((100*x[8],100*(1-x[4])) for x in C.get(tk,[]) if x[0]==o+s and x[8] is not None and x[4] is not None),None)
def run(s,keep):
    R=[]
    for tk,o,r in zip(M.tk,M.o,M.result):
        q=at(tk,o,s)
        if not q or q[0]==q[1] or not keep(max(q)): continue
        p=max(q); w=(q[0]>q[1])==(r=='yes'); R.append((o,p,w,(100 if w else 0)-p-fee(p)))
    return pd.DataFrame(R,columns='o p w u'.split())
def tail(nm,q,bal=10000):
    c=m=0
    for w in q.w: c=0 if w else c+1; m=max(m,c)
    for stop in(None,10):
        b=pk=bal;dd=0;day=None;dl=0;worst=0;hit=set();ds=0
        for o,p,w in zip(q.o,q.p,q.w):
            d=(o-18000)//86400
            if d!=day: day=d;dl=0
            size=min(100,.01*b); n=math.floor(size*100/(p+fee(p)))
            if stop and dl-size< -stop*size-1e-9: hit.add(d); continue
            g=((100 if w else 0)-p-fee(p))*n/100; b+=g; dl+=g; worst=min(worst,dl); pk=max(pk,b); dd=max(dd,(pk-b))
        print(nm,'stop',stop,'bets',len(q),'lost',(~q.w).sum(),'avg',round(q.u.mean(),2),'longest losing run',m,'end',round(b),'worst drop',round(dd),'worst day',round(worst),'days stopped',len(hit),'of',q.o.map(lambda o:(o-18000)//86400).nunique())
tail('near-certain, Bitcoin',run(480,lambda p:95<=p<100)); tail('bot rule 55c',run(120,lambda p:p<=55))
