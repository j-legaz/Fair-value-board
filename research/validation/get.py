import urllib.request,os,concurrent.futures as cf
s=open('/home/claude/kal/lobfiles.txt').read().split('\n'); w=[x for x in s if x.startswith(('v2/trades/coinbase/BTC-USD/2026-12','v2/trades/kraken/BTC/USD/2026-12','v2/trades/coinbase/BTC-USD/2026-09','v2/trades/kraken/BTC/USD/2026-09','v2/trades/coinbase/BTC-USD/2026-10','v2/trades/kraken/BTC/USD/2026-10'))]
def g(x):
    fn=x.replace('v2/trades/','').replace('/','_')
    if os.path.exists(fn): return 0
    for i in range(4):
        try:
            b=urllib.request.urlopen("https://huggingface.co/datasets/Goooddy/crypto-lob-stream/resolve/main/"+x,timeout=120).read(); open(fn+'.t','wb').write(b); os.replace(fn+'.t',fn); return len(b)
        except Exception as e: err=repr(e)
    print('fail',x,err[:120],flush=True); return 0
with cf.ThreadPoolExecutor(6) as ex: t=list(ex.map(g,w))
print(len(w),'files',round(sum(t)/1e6),'MB')
