# Audit of "Favorite up to 55 cents", Jan 1, 2027

Why the live board shows about +9 cents a bet while a year of past prices shows about -2.6. Paper only. Findings: `bitcoin-board/contradiction-audit-2027-01-01.md` in the project.

The scripts are kept as they were run in the session (paths point at the session's folders). Nothing here is used by the board.

| File | What it does |
|---|---|
| `pull.py` | Kalshi's public record of the live period: official results, every minute's bid and ask, real trades around the 2-minute mark |
| `board_new.csv` | The board's own rows from Dec 30, 1:30 PM ET to Jan 1, 12:15 PM ET, copied from `/rows.csv` |
| `a1.py` | Every board row against Kalshi's record: results, timing, missing windows, the two sets of bets |
| `a1b.py` | Were the logged prices real? Trades in the seconds after each bet |
| `build.py`, `core.py` | One table of every window since Dec 10, 2025, and the rule scored at any minute |
| `a3.py`, `a6.py` | Then against now, month by month, break point, and whether the change is market-wide |
| `a4.py` | Runs test, streak lengths, win-after-win |
| `a5.py` | Breakdowns and the mechanism tests |
| `a7.py`, `a8.py` | Pick-the-best effect, forward record A's thresholds |
| `kx3.py` | The download helper; it waits as Kalshi's rate-limit headers ask |
