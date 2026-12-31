# Checks for John's outside review of Dec 31, 2026

Paper only, public data. Results and conclusions: `bitcoin-board/review-2026-12-31.md` in the project. The scripts are kept as they were run; they read files saved by the studies in the `trade-history` branch.

- `book_now.py`, `books.py`: live order books of the eight markets, Dec 31, 3:20 to 5 PM ET.
- `pull.py`, `fill.py`, `cap.py`: the past test again, counting only contracts others really bought within 30 seconds; order sizes from $25 to $2,500.
- `scan.py`, `final.py`, `tail.py`, `btail.py`: scanning luck, the pass mark's odds, losing streaks, drops and daily stops.
- `maker.py`, `band.py`, `fills.py`: offering 1 cent under against paying, by price and minute; every taken paper offer against real trades.
