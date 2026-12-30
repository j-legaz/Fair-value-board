# Checks against Kalshi's own records (Dec 30, 2026)

Read only, public data, no login. Results: project notes `bitcoin-board/backtest-validation-2026-12-30.md` and `figures-status.md`.

Kalshi's public market data: https://api.elections.kalshi.com/trade-api/v2 . It answers 429 when rushed; `kx2.py` waits and tries again. Markets settled before a cut-off date (see `/historical/cutoff`) are under `/historical/...`, later ones under `/markets/...`.

Order to run (the scripts expect `/home/claude/kal` and `/home/claude/tick`; change the paths, never the rules):
1. `pull_m.py`: every settled KXBTC15M window: target, closing average, result. Times must be turned into seconds with care: `eng.py` expects columns `o` (open) and `c` (close) in seconds.
2. `pull_c.py`: bid and ask by the minute for each window (about 13 windows a second; the whole year takes 45 minutes).
3. `get.py`, `sec.py`: Coinbase and Kraken trades by the millisecond from Hugging Face (Goooddy/crypto-lob-stream, CC BY-NC-SA 4.0, research use), turned into one price a second.
4. `valid.py`: last summer's archive against Kalshi. `lvb.py`: the board's logged prices against Kalshi. `recount.py`: every total quoted since Dec 24, from the raw rows and Kalshi's results.
5. `eng.py` is the board's math rebuilt (checked against the live log in `t1.py`). `t2.py` to `t5.py` run the rules by period; `year.py` the rules that need only Kalshi's prices; `bid.py` offers under the asking price.
6. `var.py`: the spread of the final-minute average. `lag.py`: what late price history does to the forecast.
