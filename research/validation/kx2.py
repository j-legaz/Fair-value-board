import json,time,urllib.request,urllib.parse,urllib.error,threading
BASE="https://api.elections.kalshi.com/trade-api/v2"; L=threading.Lock(); last=[0.0]; GAP=[0.08]
def get(path,tries=8,**p):
    u=BASE+path+("?"+urllib.parse.urlencode({k:v for k,v in p.items() if v is not None}) if p else ""); err=None
    for i in range(tries):
        with L:
            w=last[0]+GAP[0]-time.time(); last[0]=max(time.time(),last[0]+GAP[0])
        if w>0: time.sleep(w)
        try:
            with urllib.request.urlopen(urllib.request.Request(u,headers={"Accept":"application/json","User-Agent":"kx-study/1.0"}),timeout=40) as r: return json.loads(r.read())
        except urllib.error.HTTPError as e:
            err=(e.code,e.read()[:200])
            if e.code in(429,500,502,503,504): time.sleep(min(30,1.6**i+.5)); continue
            return {"_error":e.code,"_body":str(err[1])}
        except Exception as e: err=repr(e); time.sleep(min(20,1.6**i))
    return {"_error":"fail","_body":str(err)[:200]}
