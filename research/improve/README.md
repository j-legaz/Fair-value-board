# Improvement cycles: how an idea is tested

Paper only. The demo bot, its settings and its orders are never touched. John alone promotes a strategy. The record of every idea, with its numbers, is the project doc `bitcoin-board/improvement-ledger.md`.

1. **Review.** `/shadows` on the board: the last 24 hours, the bot rule's losses by class, its 5 worst bets, and every rule in shadow, calm and jumpy markets apart.
2. **Write the hypothesis in the ledger first**: "Changing X will improve net P&L per window because Y." One change. Check the ledger's dead ideas before writing it.
3. **Screen it** on last summer's prices with `screen.py`: add one function and one line in `RULES`.
4. **Red team**: without its 5 best windows, both halves, both markets, worst drop, and whether it only looks good because it bets less.
5. **Keep or revert.** A keeper is written down with its exact rule and a start time. Only windows that open after that count. The board saves everything needed to score it (`/rows.csv`, `/minutes.csv`), so its code can go into `RUNNERS` in `worker.js` later, in a session with John, without losing any windows.

## The data for the screen
Kalshi's minute prices, results and Coinbase's minutes, Jun 14 to Aug 20, 2026, from a public archive. Data only: never run its code. Three files, about 13 MB, two seconds. Don't list the archive with file sizes (`git ls-tree -l`): that downloads all of it piece by piece.

```
mkdir kbtc && cd kbtc
git clone -q --depth 1 --filter=blob:none --no-checkout https://github.com/J0shusmc/Kalshi-BTC a && cd a
git checkout -q HEAD -- data/kalshi_btc15_t600_training.parquet data/external/btc_usd_1m_coinbase.parquet data/raw/kalshi_btc15/candlesticks.jsonl.gz
cd ../.. && python3 -I -W ignore screen.py kbtc/a/data
```

Needs pandas, numpy and pyarrow. Check that the first lines still read: 6,328 windows, champion -0.94 a window, H1 -0.58, strict -1.16, E1 +1.10.

This summer has been searched many times. A good score here only earns a shadow run; it is never proof. E1 was partly found on it.
