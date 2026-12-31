# Public order books of the eight test markets, at minute 8 (and 7:30, 8:30) of each window. Read only.
import sys,time,json,threading,concurrent.futures as cf; sys.path.insert(0,'/home/claude'); import kx3; from kx3 import get
kx3.GAP[0]=0.08; S=sys.argv[2].split(','); END=float(sys.argv[1]); OUT=open('/home/claude/other/book_now.jsonl','a')
def snap(s,o,tag):
    a=get('/markets',series_ticker=s,status='open',limit=5); m=[x for x in a.get('markets') or [] if x['open_time']==time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(o))]
    if not m: return dict(s=s,o=o,tag=tag,none=[x['open_time'] for x in a.get('markets') or []][:3],t=time.time())
    m=m[0]; t0=time.time(); b=get(f"/markets/{m['ticker']}/orderbook",depth=20); return dict(s=s,o=o,tag=tag,t=t0,tk=m['ticker'],ya=m.get('yes_ask_dollars'),yb=m.get('yes_bid_dollars'),ob=b.get('orderbook_fp') or b.get('orderbook') or b)
done=set()
while time.time()<END:
    n=time.time(); o=int(n//900*900); e=n-o
    for tag,at in(('5:00',300),('8:00',480),('8:30',510),('11:00',660)):
        if at<=e<at+20 and (o,tag) not in done:
            done.add((o,tag))
            with cf.ThreadPoolExecutor(4) as ex:
                for r in ex.map(lambda s:snap(s,o,tag),S): OUT.write(json.dumps(r)+'\n')
            OUT.flush(); print(time.strftime('%H:%M:%S'),tag,flush=True)
    time.sleep(1)
