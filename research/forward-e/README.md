# Forward record E: near-certain favorites in oil, gas and metals

Paper only. The rule was frozen on Dec 31, 2026, before its first window (Jan 1, 2027, 12:00 AM ET): `bitcoin-board/forward-records.md` in the project. Results by day: `bitcoin-board/forward-e.md`.

`score.py` reads Kalshi's public record (no login) and places nothing. `day` scores New York days, `sum` adds the lines up, `all` recounts everything at the end. Days with unsettled windows say so and have to be run again. `kalshi.py` asks at the pace Kalshi's headers ask for.

Checked on Dec 31, 2026 against the study's separate code: Nov 10, Dec 29 and Dec 30, 2026 give the same bets, losses and cents.

**Two halves since Dec 31, 2026, 3:40 PM ET (still before the first window).** This script scores the rule on paper, at Kalshi's own minute price. The board saves the eight order books 1 to 2 seconds after the mark and fills each $100 order only with what was for sale: `/metals` (report) and `/metals.csv` (every book; `?bets=1` for the orders only). A pass needs both. As a check that anyone can repeat from public data, this script also counts only contracts that other people really bought at that price or lower in the 30 seconds after the mark (`got`, `got_cents`).
