# Kalshi's trade-by-trade history, Dec 30, 2026

Public data, read only. Rules and results: `bitcoin-board/trade-history-2026-12-30.md` in the project.

- `kx3.py` asks Kalshi and waits as its rate-limit headers say.
- `pull1.py`: the newest 1,000 trades of the minute before the 2-minute mark, every window. `pull2.py`: every trade of 2,165 random windows.
- `score1.py` (With the rush), `score2.py` (does flow add to the price), `score34.py` (sellers, waiting offers), `extra.py` (fill check, buyers by size). Add `fake` to run a score on made-up results first.
- `out*.txt`: what they printed. They need `M.pkl` and `C.pkl` (results and minute prices), which are not stored here.
