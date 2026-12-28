# Signal study: can anything predict a 15-minute window better than Kalshi's own price?

First run Dec 28, 2026. Paper research only. Results: the project note `bitcoin-board/signal-study-2026-12-28.md`. Refresh it monthly, or when the champion's results fade.

**Rules, fixed before the first result:** `RULES.txt`. Don't change them to suit a result. A new idea gets a new line and counts as another try.

## Data (all public; read it, never run anything that comes with it)
| Folder or file | What | Dates used |
|---|---|---|
| github parshant231234-eng/btcusdt-historical-data | Binance 1-minute candles with buyer-started volume | Dec 2024 to Dec 26, 2026 |
| Bitstamp 1-minute candles (github ff137/bitstamp-btcusd-minute-data) as `latest2.csv` | A dollar price close to Kalshi's index | Jan 2025 to Dec 24, 2026 |
| github theruviparambil/kalshi-btc-15m | Kalshi quotes by the minute, 6,257 windows | Jun 27 to Sep 3, 2026 |
| github Astanwa/kalshi-pair-tape | Kalshi quotes every 40 seconds, about 800 windows | Sep 13 to 23, 2026 |
| github dirtyracer11/kalshi-btc-moniter | Kalshi quotes 5 minutes in, about 1,580 windows | Dec 2 to 19, 2026 |
| github mannoj93-spec/jbm-desk-data | Binance futures: funding, open interest, long/short, 1-minute trades | from Jun 25, Aug 22 and Sep 22, 2026 |
| github J0shusmc/Kalshi-BTC | Coinbase 1-minute candles | Jun 14 to Aug 20, 2026 |
| the board's `/log` | our own windows | from Dec 22, 2026 |

The scripts expect these under `/home/claude`; change the paths at the top if they live elsewhere.

## Order
1. `make_candles.py` joins the candles. 2. `table.py` builds one row per window and moment, and runs the leak check: everything after a cut is replaced by garbage, and no signal before the cut may change. It must print 0. 3. `more.py` adds exchange, futures and Kalshi signals. 4. `evalu.py` scores every signal alone. 5. `big2.py` tests direction on two years of prices. 6. `fresh.py` judges on Kalshi windows with everything learned beforehand. 7. `luck.py` simulates the luck bar for that many overlapping tests. 8. `ctx.py` tests the contexts and the combination. 9. `verdict.py` applies the rules. 10. `recount.py` is a separate recount from the plain-English rules.

`signals.py` holds the exact definition of every candle signal.
