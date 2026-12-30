# The live record recounted from the board's raw rows, by code written from the rules and not from worker.js. Paper only, read only.
#   python3 -I recount.py get DIR      reads the board's exports and Kalshi's own results into DIR (needs both addresses allowed)
#   python3 -I recount.py check DIR    recounts and compares. Every line should end in "0 different". Exit code 1 if any does not.
import sys, os, json, math, csv, time, datetime, urllib.request, urllib.error
BOARD, KALSHI = "https://fair-value-board.johnlegaz.workers.dev", "https://api.elections.kalshi.com/trade-api/v2"
M15 = 900000; RUN_FROM = 1798659000000; RUN_TO = 1801717200000  # Dec 30, 2026, 2:30 PM ET, and the end of Feb 3, 2027 ET
def read(u, tries=8):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"user-agent": "recount"}), timeout=60) as r: return r.read().decode()
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
            time.sleep(2 * (i + 1))
    raise SystemExit("too many requests: " + u)
def get(d):
    os.makedirs(d, exist_ok=True)
    try:
        for name, path in (("stats.json", "/stats"), ("shadows.json", "/shadows"), ("tournament.json", "/tournament?last=700"), ("rows.csv", "/rows.csv?since=0"), ("minutes.csv", "/minutes.csv?since=0")): open(f"{d}/{name}", "w").write(read(BOARD + path))
    except urllib.error.URLError as e: raise SystemExit(f"The board can't be reached from here ({e}). Nothing was recounted.")
    closes = [int(r["close"]) for r in csv.DictReader(open(f"{d}/rows.csv"))]; cur, out = "", []
    while True:
        j = json.loads(read(f"{KALSHI}/markets?series_ticker=KXBTC15M&min_close_ts={min(closes) // 1000}&max_close_ts={max(closes) // 1000}&limit=1000" + (f"&cursor={cur}" if cur else ""))); out += j["markets"]; cur = j.get("cursor")
        if not cur or not j["markets"]: break
        time.sleep(1)
    json.dump({m["close_time"]: [m.get("result"), m.get("floor_strike"), m.get("expiration_value")] for m in out}, open(f"{d}/kalshi.json", "w")); print("saved", len(closes), "windows,", len(out), "of Kalshi's")
# ---- the rules, from the notes
fee1 = lambda p: math.ceil(7 * p / 100 * (1 - p / 100) - 1e-9)                      # one contract, cents
feen = lambda n, p: math.ceil(7 * n * p / 100 * (1 - p / 100) - 1e-9)               # a whole order, cents
def contracts(p):
    n = int(10000 // p)
    while n and n * p + feen(n, p) > 10000: n -= 1
    return n
def pay(p, won): n = contracts(p); return round(((100 * n if won else 0) - n * p - feen(n, p)) / 100, 6)
def offer(p, won): n = int(10000 // p); return round(((100 * n if won else 0) - n * p) / 100, 6)
def edges(p, u, d): return {"up": 100 * p - u - fee1(u), "down": 100 * (1 - p) - d - fee1(d)}
def by_edge(p, u, d, least):
    if None in (p, u, d) or not (0 < u < 100 and 0 < d < 100): return None
    e = edges(p, u, d); s = "up" if e["up"] >= e["down"] else "down"; return s if round(e[s], 2) >= least else None
def favorite(u, d): return None if u is None or d is None or u == d or not (0 < u < 100 and 0 < d < 100) else "up" if u > d else "down"
def check(d):
    num = lambda x: None if x in ("", None) else float(x)
    rows = [{k: (v if k == "result" else num(v)) for k, v in r.items()} for r in csv.DictReader(open(f"{d}/rows.csv"))]
    rows = sorted((r for r in rows if r["ver"] == 2), key=lambda r: r["close"]); done = [r for r in rows if r["result"]]; bad = 0
    mins = {}
    for r in csv.reader(open(f"{d}/minutes.csv")):
        if r and r[0] != "close": v = [num(x) for x in r[1:]]; mins[int(r[0])] = [v[6 * i:6 * i + 6] if None not in v[6 * i:6 * i + 6] else None for i in range(15)]
    load = lambda n: json.load(open(f"{d}/{n}")); stats, shad, tour = load("stats.json"), load("shadows.json"), load("tournament.json")
    def line(name, compared, diff):
        nonlocal bad; bad += len(diff) > 0; print(f"{name}: {compared} compared, {len(diff)} different" + ("  <- " + "; ".join(map(str, diff[:4])) if diff else ""))
    iso = lambda c: datetime.datetime.fromtimestamp(c / 1000, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    # 1. the rows against themselves and against Kalshi
    at = {r["close"]: r for r in rows}; line("result against target and closing average", len(done), [iso(r["close"]) for r in done if r["final"] and (r["final"] >= r["target"]) != (r["result"] == "up")])
    pairs = [(r, at[r["close"] + M15]) for r in done if r["final"] and r["close"] + M15 in at]; line("closing average is the next target", len(pairs), [iso(a["close"]) for a, b in pairs if abs(a["final"] - b["target"]) > 0.011])
    k = {}
    if os.path.exists(f"{d}/kalshi.json"): k = {int(datetime.datetime.fromisoformat(c.replace("Z", "+00:00")).timestamp() * 1000): v for c, v in load("kalshi.json").items()}
    both = [(r, k[int(r["close"])]) for r in done if int(r["close"]) in k]; line("result and target against Kalshi's own record", len(both), [iso(r["close"]) for r, v in both if {"yes": "up", "no": "down"}.get(v[0]) != r["result"] or abs(float(v[1]) - r["target"]) > 0.011])
    # 2. one contract a bet, cents: the scoreboard
    def cents(r, s, a): return (100 if s == r["result"] else 0) - a - fee1(a)
    for name, pick in (("edge3", lambda r: by_edge(r["pUp"], r["upAsk"], r["downAsk"], 3)), ("anyEdge", lambda r: by_edge(r["pUp"], r["upAsk"], r["downAsk"], 0)), ("favorite", lambda r: favorite(r["upAsk"], r["downAsk"]))):
        v = [cents(r, s, r[s + "Ask"]) for r in done for s in [pick(r)] if s]; b = stats["allTime"][name]; mine = (len(v), sum(x > 0 for x in v), round(sum(v), 1)); line("scoreboard, " + name + f" {mine}", 3, [] if mine[:2] == (b["bets"], b["won"]) and abs(mine[2] - b["cents"]) < 0.11 else [(b["bets"], b["won"], b["cents"])])
    # 3. $100 a bet, dollars: run A
    def bot(r): s = favorite(r["upAsk"], r["downAsk"]); return s if s and max(r["upAsk"], r["downAsk"]) <= 55 else None
    def rest(r, past):
        s = bot(r)
        if not s: return 0.0
        m = mins.get(int(r["close"])); q = m and m[2:5]
        if not q or None in q: return None
        p = r[s + "Ask"] - 1; lows = [x for x in ((v[0] if s == "up" else round(100 - v[4], 1)) for v in q) if x > 0]
        if min(lows) <= p - past: return offer(p, s == r["result"])
        a = q[2][2] if s == "up" else round(100 - q[2][5], 1); return pay(a, s == r["result"]) if 0 < a <= 99 else 0.0
    rules = {"bot": lambda r: pay(r[bot(r) + "Ask"], bot(r) == r["result"]) if bot(r) else 0.0, "rest": lambda r: rest(r, 0), "restStrict": lambda r: rest(r, 1)}
    for block, keep in (("counted", lambda r: RUN_FROM <= r["close"] - M15 < RUN_TO), ("seen", lambda r: r["close"] - M15 < RUN_FROM)):
        v = [[f(r) for f in rules.values()] for r in done if keep(r) and r["upAsk"] and r["downAsk"]]; v = [x for x in v if None not in x][:3000]; b = shad[block]; line(f"/shadows {block}, windows ({len(v)})", 1, [] if len(v) == b["windows"] else [b["windows"]])
        for i, name in enumerate(rules):
            t = next(x for x in b["table"] if x["id"] == name); x = [z[i] for z in v]; mine = (sum(z != 0 for z in x), sum(z > 0 for z in x), round(sum(x), 2)); line(f"/shadows {block}, {name} {mine}", 3, [] if mine[:2] == (t["bets"], t["won"]) and abs(mine[2] - t["dollars"]) < 0.02 else [(t["bets"], t["won"], t["dollars"])])
    # 4. the tournament: each saved pick against its rule, and the table against the picks
    look = lambda r, s: (r["spot" + s], r["pUp" + s], r["upAsk" + s], r["downAsk" + s]); picks = {int(w["close"]): w for w in tour["lastWindows"]}
    def rule(i, r, q):  # the push is saved to one decimal, so a window right on a line of 34, 50 or 66 can't be redone
        push = q.get("$push"); push = None if push is not None and min(abs(push - x) for x in (34, 50, 66)) < 0.051 else push; flow = q.get("$flow"); two = (r["spot"], r["pUp"], r["upAsk"], r["downAsk"])
        if i in ("edge3", "size3", "edge6"): return by_edge(two[1], two[2], two[3], 6 if i == "edge6" else 3), two
        if i in ("five3", "five6"): v = look(r, "300"); return by_edge(v[1], v[2], v[3], 6 if i == "five6" else 3), v
        if i == "keepgoing": z = (r["spot"] - r["target"]) / (r["move"] * math.sqrt(2)); return ("up" if z > 1.5 else "down" if z < -1.5 else None), two
        if i == "fade3":
            t = [at.get(r["close"] - j * M15, {}).get("target") for j in range(4)]; w = ["up" if t[j] >= t[j + 1] else "down" for j in range(3)] if None not in t else [1, 2]; return ({"up": "down", "down": "up"}[w[0]] if len(set(w)) == 1 else None), two
        if i == "fadehour" and push is not None: return ("down" if push >= 66 else "up" if push <= 34 else None), two
        if i == "flow" and flow: n = sum(flow); return (None if n < 50 else "up" if flow[0] / n >= 0.65 else "down" if flow[1] / n >= 0.65 else None), two
        if i in ("early5", "early5back") and r.get("move300"):
            v = look(r, "300"); z = (v[0] - r["target"]) / (r["move300"] * math.sqrt(5)); s = "up" if z >= 1 else "down" if z <= -1 else None
            if i == "early5": return s, v
            if push is not None: return (s if s and (s == "up") == (push < 50) else None), v
        return "?", None
    for t in tour["table"]:
        i = t["id"]; since = datetime.datetime.fromisoformat(t["since"].replace("Z", "+00:00")).timestamp() * 1000; w = [(r, picks[int(r["close"])]["q"]) for r in done if int(r["close"]) in picks and r["close"] - M15 >= since]; w = [(r, q) for r, q in w if i in q and "edge3" in q]
        v = [q[i][3] * ((100 if q[i][1] == r["result"] else 0) - q[i][2]) for r, q in w if len(q[i]) > 1]; mine = (len(w), len(v), sum(x > 0 for x in v), round(sum(v), 1)); line(f"tournament table, {i} {mine}", 4, [] if mine[:3] == (t["windows"], t["bets"], t["won"]) and abs(mine[3] - t["cents"]) < 0.11 else [(t["windows"], t["bets"], t["won"], t["cents"])])
        diff, n = [], 0
        for r, q in w:
            s, x = rule(i, r, q)
            if s == "?" or x is None or None in x: continue
            n += 1; a = x[2] if s == "up" else x[3]; want = (s, round(a + fee1(a), 2)) if s and a + fee1(a) < 100 else (None, None); have = (q[i][1], round(q[i][2], 2)) if len(q[i]) > 1 else (None, None)
            if want != have: diff.append((iso(r["close"]), "rule", want, "saved", have))
        print(f"   picks of {i}: can't be redone from this export") if not n else line(f"   picks of {i} against its rule", n, diff)
    # 5. units: what "per window" is, for the same bets
    print("\nunits, all settled windows:")
    e5 = [(r, q["early5"]) for r in done for q in [picks.get(int(r["close"]), {}).get("q", {})] if "early5" in q]
    for name, n, bets in (("the bot's rule", len(done), [(r[bot(r) + "Ask"], bot(r) == r["result"]) for r in done if bot(r)]), ("big early move (tournament picks)", len(e5), [(r[p[1] + "Ask300"], p[1] == r["result"]) for r, p in e5 if len(p) > 1])):
        if bets: usd = sum(pay(a, w) for a, w in bets); c = sum(contracts(a) for a, _ in bets); one = sum((100 if w else 0) - a - fee1(a) for a, w in bets); print(f"  {name}: {n} windows, {len(bets)} bets | at $100 a bet ${usd:+.2f} in all, ${usd / n:+.2f} a window, ${usd / len(bets):+.2f} a bet, {100 * usd / c:+.2f} cents a contract ({c / len(bets):.0f} contracts a bet) | one contract a bet {one / len(bets):+.2f} cents a bet, {one / n:+.2f} a window")
    print("\n" + ("ALL THE SAME" if not bad else f"{bad} LINES DIFFER: a window that settled between two reads is the first thing to rule out, so read everything again once")); sys.exit(1 if bad else 0)
if __name__ == "__main__": {"get": get, "check": check}[sys.argv[1]](sys.argv[2])
