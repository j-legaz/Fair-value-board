# last summer's archive (someone else's copy) against Kalshi's own records fetched today
import sys,gzip,json,re; sys.path.insert(0,'/home/claude/kal'); from eng import *
K=M.set_index('tk'); f=lambda x:None if x is None else round(float(x),4)
n=bad=cells=wrong=0; ends=0; miss=0; ex=[]
for l in gzip.open('/home/claude/hist/J0shusmc_Kalshi-BTC/x/candlesticks.jsonl.gz','rt'):
    d=json.loads(l); tk=re.search(r'KXBTC15M-[A-Z0-9]+-[0-9]+',d['endpoint']).group(0)
    if tk not in C: miss+=1; continue
    mine={r[0]:r for r in C[tk]}; o=K.o.get(tk); n+=1; b=0
    for c in d['response'].get('candlesticks',[]):
        r=mine.get(c['end_period_ts'])
        if r is None: 
            if o<c['end_period_ts']<=o+900: b+=1; 
            continue
        g=lambda q,k:f((c.get(q) or {}).get(k,(c.get(q) or {}).get(k+'_dollars')))
        for i,(q,k) in enumerate((('yes_bid','open'),('yes_bid','low'),('yes_bid','high'),('yes_bid','close'),('yes_ask','open'),('yes_ask','low'),('yes_ask','high'),('yes_ask','close'))):
            cells+=1
            if g(q,k)!=f(r[1+i]): wrong+=1; b+=1
    bad+=b>0
    if b and len(ex)<3: ex.append(tk)
print('windows compared',n,'not fetched yet',miss,'| windows with any difference',bad,ex,'| prices compared',cells,'different',wrong)
d=pd.read_pickle('/home/claude/bt/df.pkl').drop_duplicates('tk'); j=d.merge(M,on='tk',how='left',suffixes=('','_k')); print('targets',len(j),'found',j.strike.notna().sum(),'same',(abs(j.k-j.strike)<.006).sum(),'results same',((j.y==1)==(j.result=='yes')).sum())
G=pd.read_pickle('/home/claude/flat/G.pkl'); s=G[(G.set=='summer')&(G.m==2)]; mo=M.drop_duplicates('o').set_index('o'); q=[cand(mo.tk.get(o),o,120) if o in mo.index else (np.nan,np.nan) for o in s.o]; u=np.array([a for a,_ in q]); v=np.array([b for _,b in q]); ok=~np.isnan(u); print('both archives at 2 minutes: windows',len(s),'with Kalshi record',ok.sum(),'asks identical',((abs(s.up.values-u)<.06)&(abs(s.dn.values-v)<.06))[ok].sum(),'results same',((s.y.values==1)==np.array([mo.result.get(o)=='yes' for o in s.o]))[ok].sum())
