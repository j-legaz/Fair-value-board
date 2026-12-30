# How often at least one strategy's rolling 100-bet total crosses zero inside a 6-hour check, if nobody has an edge. Bets a day from the live tables, Dec 30, 2:56 PM ET.
import numpy as np
rng = np.random.default_rng(3)
G = {"3c rule and sized": (15, 60), "3c at 5": (21, 58), "6c at 5": (6.4, 60), "6c rule": (5, 60), "against 3": (23, 55), "big first move": (24, 77), "rush": (57, 40), "early": (31, 85), "early back": (15.5, 85), "fade hour": (27.5, 54), "bot, H1, bidding": (20, 53), "5c edge": (7, 66)}
def run(days, band):
    slots = days * 4; hit = {}
    for g, (rate, p) in G.items():
        n = rng.poisson(rate / 4, slots + 400); N = n.sum(); x = np.where(rng.random(N) < p / 100, 100 - p, -p); slot = np.repeat(np.arange(len(n)), n)
        c = np.r_[0, np.cumsum(x)]; s = c[100:] - c[:-100]; at = slot[99:]; sd = 10 * np.sqrt(p * (100 - p)); st = 0; h = np.zeros(len(n), bool)
        for v, k in zip(s, at):
            new = 1 if v > band * sd else -1 if v < -band * sd else st
            if st and new != st: h[k] = True
            st = new or st
        hit[g] = h[400:]
    return hit
for band in (0, 0.25, 0.5, 1.0):
    h = run(4000, band); anyh = np.any(list(h.values()), axis=0); now = np.any([h[k] for k in ("3c rule and sized", "rush", "bot, H1, bidding")], axis=0)
    print(f"margin {band}: any of the 12 groups {100*anyh.mean():.0f}% of checks = {4*anyh.mean():.1f} a day | the three with 100 bets today {100*now.mean():.0f}% = {4*now.mean():.1f} a day")
