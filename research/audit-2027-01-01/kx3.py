import json,time,urllib.request,urllib.parse,urllib.error,threading
BASE="https://api.elections.kalshi.com/trade-api/v2"; L=threading.Lock(); hold=[0.0]; last=[0.0]; GAP=[0.1]; N=[0,0]
def get(path,tries=400,**p):          # waits as long as the server's own rate-limit header asks
    u=BASE+path+("?"+urllib.parse.urlencode({k:v for k,v in p.items() if v is not None}) if p else ""); err=None
    for i in range(tries):
        with L:
            t=max(time.time(),hold[0],last[0]+GAP[0]); last[0]=t
        time.sleep(max(0,t-time.time()))
        try:
            with urllib.request.urlopen(urllib.request.Request(u,headers={"Accept":"application/json","User-Agent":"kx-study/1.0"}),timeout=40) as r: N[0]+=1; return json.loads(r.read())
        except urllib.error.HTTPError as e:
            err=(e.code,e.read()[:200])
            if e.code==429:
                N[1]+=1; h=e.headers; c,l,m,r=(float(h.get('x-ratelimit-'+k) or d) for k,d in(('cost',100),('limit',600),('remaining',0),('reset',3)))
                rate=max(1.,(l-m)/max(r,.1)); hold[0]=max(hold[0],time.time()+max(.15,(c-m)/rate+.1)); continue
            if e.code>=500: time.sleep(1.5); continue
            return {"_error":e.code,"_body":str(err[1])}
        except Exception as e: err=repr(e); time.sleep(1.5)
    return {"_error":"fail","_body":str(err)[:200]}
