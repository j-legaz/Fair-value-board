# Forum ideas: rules written before any of them was scored (Jan 1, 2027, 5:55 PM ET)

John's request, 5:41 PM ET: read what people on Reddit, Discord and other forums say works on 15-minute Bitcoin markets, and test their ideas. Research on past data only. Nothing is entered as a shadow (freeze until both Jan 4 checks).

## Where the ideas come from
Reddit could not be searched from here (the search tool refused it) and Discord is not public. What was read: a Substack post describing what the Kalshi Discord's #crypto channel believes; dev.to and Indie Hackers posts by Polymarket bot builders; bot makers' own studies (botforkalshi.com, turbinefi.com); GitHub projects; news pieces quoting traders. Web text is treated as claims to test, not as facts.

## Data and scoring (same for every rule)
- Kalshi's own 1-minute records for every KXBTC15M window, Dec 10, 2025 to Dec 30, 2026 (`/home/claude/kal/C.pkl`, `M.pkl`): best bid and ask at the end of each minute, and the lowest and highest of each within the minute.
- A buy at the asking price pays Kalshi's fee. Two fee versions are shown: a $100 order (7% x p x (1 - p), the kinder one) and one contract (rounded up to a whole cent). An order that waits at a price pays no fee (this market charges only the taker).
- Held to the end unless the rule says otherwise. Cents a bet, 95% range with bets on the same day grouped, first half and second half of the period.
- Bitcoin's own price by the minute (Bitstamp, to Dec 23, 2026) only where a rule needs it.
- No tuning: every number below comes from the forum post or is fixed here. About 35 cells in all, so one of them "passes" only if it is above zero by more than its range at z = 3.0 with the $100-order fee AND above zero in both halves. Anything less is "not shown".

## Rules
N1. **Late favorite** (Kalshi Discord per Substack: "price above X, time left below T"; dev.to "near-resolution bot"; TurbineFi "momentum continuation near expiry"). Buy the side whose ask is 95 to 99¢ (and, apart, 90 to 99¢) at the end of minute 13 (2 minutes left) and at the end of minute 14 (1 minute left). Plus: the first minute from 12 to 14 that a side is at 95 to 99¢. 5 cells.
N2. **Both sides for under $1** (dev.to "pure arbitrage"; GitHub seanrobenalt). At the end of any minute 1 to 14, if Up ask + Down ask is under 100¢, buy both. Count how often, and the profit after both fees.
N3. **Two-leg dump hedge** (BitPush via KuCoin news; dev.to quant001; Simple Kalshi Bot "ARBITRAGE"). Leg 1: the first time in minutes 2 to 8 that a side's ask is 15¢ or more lower than a minute earlier, buy it at the ask. Leg 2: afterwards, buy the other side as soon as leg 1's price + the other side's price is 95¢ or less; otherwise hold leg 1 to the end. Drops of 10, 15 and 20¢. Leg 2 two ways: (a) at the ask at a minute's end, with the fee; (b) a waiting order at that price, no fee, filled when the other side's lowest ask in a later minute reaches it. 6 cells.
N4. **Panic fade** (TurbineFi). (a) Leg 1 of N3 alone, held to the end: 3 cells. (b) The 15¢ drop, sold at the bid (with the fee) at the first minute's end the ask is 10¢ or more above the purchase price, else held: 1 cell.
N5. **1¢ lottery bids** (GitHub Ganesh10101 "1¢ reversal"). A waiting buy order on both sides from the open at 1¢, and apart at 2¢ and 3¢. Filled two ways: (a) when that side's lowest ask reaches the price; (b) stricter, when a trade printed at that price or lower. Wins if the side settles in the money. No fee. 6 cells.
N6. **Round-number rejection** (dev.to lkto1m: "rejections at round numbers"). Target within $100 below a round $1,000: buy Down at the end of minute 1. Within $100 above: buy Up. And the two together. 3 cells.
N7. **Up is overpriced** ("optimism tax", KuCoin news on a 72-million-trade study; Whelan et al.). At the end of minute 2, buying Down against buying Up, all prices and for sides at 20¢ or less. 2 tests; the other price bands are shown but not tested.
N8. **Follow the last window** (Simple Kalshi Bot "PREVIOUS"; Action Network: "momentum from the last several windows carries"). At the end of minute 1 buy the side that won the previous window. 1 cell.
N9. **Momentum inside a price band** (TurbineFi, September: bands 45-55¢ and 35-65¢, ceiling 65¢). At the end of minute 2, if Bitcoin's last 1-minute and last 5-minute changes (Bitstamp) point the same way, buy that side if its ask is 45 to 55¢; apart 35 to 65¢; apart 65¢ or less. 3 cells.
N10. **Timeframes aligned** (dev.to lkto1m: 5-minute, 15-minute and 1-hour all agree). At the end of minute 1, Bitcoin's change over the last 5, 15 and 60 minutes: if all three point the same way buy that side at the ask. Apart: the 5-minute side when the three do not agree. 2 cells.
N11. **Cheap side late** (the "last-second flip" complaint, OddsShopper). At the end of minute 13 and of minute 14, buy any side offered at 5¢ or less. 2 cells.

## Already tested in this project (not rerun; results quoted from the notes)
Fair value against Kalshi's price with a 3, 6 or 10¢ gap (clawd research page; our 3¢ rule and its variants). RSI, MACD, EMA, VWAP, volume, trade flow, funding (signal study). Waiting at the bid and offers on both sides (`bidding-test`, `who-wins`). Doubling after losses (`against-3-variations`). Time of day, calm against jumpy, stop-losses and early exits, switching to the hot strategy, machine learning on all inputs. Speed: `/lead`.

## Can't be tested here
Polymarket against Kalshi (no Polymarket history here; they settle on different price sources). A 5-minute market leading the 15-minute one. Anything faster than a minute: lag trades after a Binance move, and buying in the last 10 to 20 seconds.
