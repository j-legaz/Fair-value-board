# Every 15-minute market on Kalshi and hourly Bitcoin, Dec 31, 2026

Public data, read only. Rules and results: `bitcoin-board/other-markets-2026-12-31.md` in the project. Uses `../trades/kx3.py` to ask Kalshi at the pace its headers ask for.

- `lists.py`: every past window. `pull.py look 600`: random windows from the first 70% of each market's life. `pull_shut.py shut 150`: from the last 30%. `hourly.py look 300`: hourly Bitcoin.
- `score.py look`: tests 1 to 4 (`fake` runs it on made-up results). `test5.py`: a small seller. `btccmp.py`: 15-minute Bitcoin on the same measure.
- `wti.py`, `sure_all.py`, `sure_score.py`, `probe.py`, `fill.py`, `final.py`: near-certain favorites in oil, gas and metals. `out_*.txt`: what they printed.
