# Adding "always the favorite, jumpy markets only" to the 55¢ favorite and against 3 in a row
Rules written Jan 1, 2027, 9:55 PM ET, before anything was scored. John's question, 9:47 PM ET. Research on past data only; nothing entered, no bot or board change (freeze until both Jan 4 checks).

## The three rules (all 2 minutes in, one $1 contract, held to the end)
- F55: the side that costs more, only if it costs 55¢ or less. No bet on a tie.
- A3: after three windows in a row settle the same way, the other side of the next one, at any price.
- FJ (the new piece): the side that costs more at any price, only in a jumpy market. Jumpy is the board's own line, fixed since Dec 24: the typical 1-minute move is 0.06% of the price or more.

## What is compared
1. The new piece alone: FJ, and the same rule in calm markets, and the gap between them.
2. **The bets it adds:** FJ where the favorite costs more than 55¢ (below that F55 already bets the same contract). This is the number that decides whether adding it helps.
3. The three together with the favorite counted once when F55 and FJ both fire, against the two together as now. When A3 is on the other side both are bought, as on the scorecard.

## Data and scoring
- Past year: Kalshi's 1-minute records, windows opening before Dec 22, 2026, 8:30 PM ET (`fade/D.pkl`). The typical move is rebuilt the board's way (1-minute changes, each older minute counting 6% less, last 2 hours) from Bitstamp's minute prices, and checked against the board's own saved figure where the two overlap.
- Live: the board's first 912 windows (`late/real.json`), its own saved move, its price when read on time and Kalshi's 2-minute price when late, as the page counts. Check: F55 + A3 must give 378 bets, 225 won, +1,630.4¢.
- Cents a bet after Kalshi's fee rounded up to a whole cent (the scorecard's way); a $100 order's fee beside it. 95% range with a day's bets grouped. First and second half of the year.

## What would count
Adding FJ helps only if the bets it adds are above zero by more than their range over the year AND above zero in both halves. Otherwise: no evidence that it adds anything, and the live figure is reported as live only. Live alone is too short to decide (the two-part combo made -1.7¢ ± 0.7 over the year and +3.9¢ live).
