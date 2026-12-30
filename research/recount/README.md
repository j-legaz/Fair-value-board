# The live record, recounted

`recount.py` works out the board's published numbers again from its raw rows, with code written from the rules in the project notes and not from `worker.js`. It checks:

- each result against its target, closing average and the next window's target, and against Kalshi's own public record;
- the scoreboard (3 cent rule, any edge, favorite), in cents for one contract;
- `/shadows` (the bot's rule, rest first, strict fills), in dollars at $100 a bet, counted and seen apart;
- the tournament table against the saved picks, and every saved pick against its strategy's rule;
- the units: the same bets as dollars a window, dollars a bet, cents a contract, and one contract a bet.

```
python3 -I recount.py get DIR && python3 -I recount.py check DIR
```

It needs the board's address and Kalshi's public data address to be open to the machine it runs on. Tested on a made-up three days played through the board's own code (279 windows, everything the same) and on the same days with two planted mistakes (both found).

`2026-12-30/` keeps that day's scripts: units and the smallest effect run A can find (`calc.py`), the bot's rule and H1 on Kalshi's records from Nov 26 to Dec 30 (`fetch_kalshi.py`, `h1_recent.py`), how often the anomaly flag would go up (`flagrate.py`), and the made-up days (`sim.mjs`).
