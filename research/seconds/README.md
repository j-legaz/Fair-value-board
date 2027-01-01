# Kalshi's 15-minute Bitcoin prices, second by second, rebuilt from its public trade record (Dec 31, 2026)

Paper research. A buyer of Up at p shows the Up ask was p at that second; a buyer of Down shows the Down ask was 100 - p. With no buyer on a side for 20 seconds, its ask is taken from the other side (the two asks add to about 101).

- `sample_seconds.npz`: every second (1 to 900) of 2,165 complete windows, Dec 2025 to Nov 24, 2026. 1,200 of them are a random draw (`sample.pkl`, list B, in the study's workspace); the rest were drawn among windows with a favorite at 55 cents or less at 2 minutes, so use only the random ones for averages.
- `year_seconds_90_120.npz`: seconds 90 to 120 of all 36,059 windows to Dec 30, 2026, from the newest 1,000 trades of that minute. `covered_from` is the first second a window's trades reach back to.
- Arrays: `tickers`, `open` (Unix seconds), `up_ask`, `down_ask` (cents), `age` (seconds since the last trade used).
- Against Kalshi's own minute record at 30,191 minute marks: within 1 cent 98% of the time since July 2026, 79% before (too few trades then); the same favorite 99% of the time.
- The whole year, every second, would be about 700 million trades: 20 hours or more at the public rate limit. Not done.

`build.py` makes the files from the downloaded trades; `check.py` compares them with the minute record and scores the favorite at 55 cents or less by the second.
