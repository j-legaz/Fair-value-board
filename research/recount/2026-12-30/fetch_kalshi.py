# Reads Kalshi's own public records for KXBTC15M (results, targets, minute prices). Read only, slow on purpose.
import json, time, sys, urllib.request, urllib.error, os
B = "https://api.elections.kalshi.com/trade-api/v2"
def get(u):
    for i in range(12):
        try:
            with urllib.request.urlopen(B + u, timeout=40) as r: return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 400: print(e.read()[:300], u[:80])
            if e.code != 429: raise
            time.sleep(min(20, 1.5 * (i + 1)))
        except Exception: time.sleep(3)
    raise SystemExit("gave up: " + u[:120])
lo, hi = int(sys.argv[1]), int(sys.argv[2]); out = "kalshi.json"
have = json.load(open(out)) if os.path.exists(out) else {}
cur, ms = "", []
while True:
    j = get(f"/markets?series_ticker=KXBTC15M&min_close_ts={lo}&max_close_ts={hi}&limit=1000" + ("&cursor=" + cur if cur else "")); ms += j["markets"]; cur = j.get("cursor") or ""; time.sleep(0.6)
    if not cur or not j["markets"]: break
import datetime
ts = lambda s: int(datetime.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp())
ms = sorted((dict(t=m["ticker"], close=ts(m["close_time"]), result=m.get("result"), target=m.get("floor_strike"), final=m.get("expiration_value")) for m in ms), key=lambda m: m["close"])
print(len(ms), "windows listed")
todo = [m for m in ms if m["t"] not in have]
while todo:
    n = 1
    while n < len(todo) and n < 40 and (n + 1) * (todo[n]["close"] - todo[0]["close"] + 960) / 60 <= 9900: n += 1
    part, todo = todo[:n], todo[n:]
    j = get("/markets/candlesticks?market_tickers=" + ",".join(m["t"] for m in part) + f"&start_ts={part[0]['close'] - 900}&end_ts={part[-1]['close']}&period_interval=1")
    got = {x["market_ticker"]: x["candlesticks"] for x in j["markets"]}
    for m in part:
        c = {k["end_period_ts"]: k for k in got.get(m["t"], [])}; mins = []
        for n in range(15):
            k = c.get(m["close"] - 840 + 60 * n)
            try: mins.append([round(float(k[q][x + "_dollars"]) * 1000) / 10 for q in ("yes_ask", "yes_bid") for x in ("low", "high", "close")])
            except Exception: mins.append(None)
        have[m["t"]] = {**m, "mins": mins}
    json.dump(have, open(out, "w")); time.sleep(0.8)
print(len(have), "saved;", sum(1 for v in have.values() if v["mins"][1]), "with a 2-minute price")
