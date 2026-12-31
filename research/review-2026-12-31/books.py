import json,collections,statistics as st,math
S=collections.defaultdict(list); fee=lambda p:7*p/100*(1-p/100); H=[]
for l in open('/home/claude/other/book_now.jsonl'):
    r=json.loads(l)
    if r.get('none') is not None: continue
    ob=r['ob']; u=sorted([(round(100-float(a)*100,1),float(b)) for a,b in ob.get('no_dollars') or []]); d=sorted([(round(100-float(a)*100,1),float(b)) for a,b in ob.get('yes_dollars') or []])
    if not u or not d or u[0][0]==d[0][0]: continue
    f=u if u[0][0]>d[0][0] else d; a=f[0][0]; S[r['s'][2:-3]].append((r['tag'],a,int(f[0][1]),int(sum(q for p,q in f if p<=a+.5)),int(sum(q for p,q in f if p<=min(a+1,99.9)))))
    if a>=90: H.append((r['s'][2:-3],r['tag'],a,int(f[0][1]),int(sum(q for p,q in f if p<=a+.5)),int(sum(q for p,q in f if p<=min(a+1,99.9)))))
for k,v in S.items(): w=[x for x in v if x[0] in('8:00','8:30')]; print(k,'books',len(v),'median at the ask',st.median(x[2] for x in v),'within 1c',st.median(x[4] for x in v))
m=[x for k,v in S.items() if k!='BTC' for x in v]; print('all eight',len(m),'median at ask',st.median(x[2] for x in m),'within half',st.median(x[3] for x in m),'within 1',st.median(x[4] for x in m)); print('90 and up:',H)
