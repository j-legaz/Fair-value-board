# Changelog

Dated entries only. Nothing here or in the log is edited after the fact; a mistake gets a new entry.

## 2027-01-01: "Bitcoin over time" card
John asked for a separate Bitcoin graph. It sits above the $1,000 graph, with the same time frames but buttons of its own.

- The price, its change since the start of the time frame, and the high and low with when they happened. Tap, drag or use the arrow keys to look back.
- Drawn from what each window already saved: Kalshi's index price as it opens, and the exchanges' middle price 2, 5, 7 and 10 minutes in. The last point is the live price, moved every 5 seconds. No new request, nothing new stored.
- Both graphs now share one piece of code for their axes. On the real windows the $1,000 graph is drawn exactly as before.

Page only. Checks: `test/btc.test.mjs` (26).

## 2027-01-01: "55¢ + against 3" on the scorecard
John asked for the combo on the scorecard. It is a choice in the scorecard's menu and, as they share one list, a row of the thresholds card, before "Near-certain favorite".

- One $1 contract a bet, like every other rule there. A window can hold two bets: the list shows both, with their sum, and tapping a window says which rule made which.
- On opposite sides both are counted: one wins, one loses, about 5 cents down for the pair. (The demo bot sits those out.)
- The range counts each window once, because two bets in a window share one result. Counting them as separate draws would make it look surer than it is.

Page only. Saved rows, the CSV, every other rule's numbers and the running tests are unchanged. Checks: `test/both.test.mjs` (29), with a second count over four markets and time ranges.

## 2027-01-01: the two rules side by side now split the bet
John asked for $10 on each at $20 a bet. "55¢ + against 3" on the $1,000 graph now puts half the bet size on each of its two rules, for dollars and for shares of the balance. A rule that bets alone still bets half. So the line never has more at stake than the others, and it comes out at about the average of the two instead of their sum. This replaces the full bet each in the entry below. Page only; every other strategy's numbers are as before. Checks: `test/both.test.mjs` (13).

## 2027-01-01: two rules side by side on the $1,000 graph
John asked for "Favorite up to 55¢" and "Against 3 in a row" together as a line. For looking only.

- **"55¢ + against 3"** is the seventh line on the $1,000 graph and the last row of its table. It places both rules' bets, a full bet each, out of one $1,000. In a window where both bet, each stake is worked out from the balance before the window, and two bets on the same side share the contracts on offer. When they pick opposite sides it pays for both.
- A note under the graph says that up to twice as much is at stake, that opposite sides lose about 5 cents a pair, and that it is not a strategy of its own.
- Over the year before the board the two together lost 1.7 cents a bet (range 0.7 either way, 15,516 bets).

Page only. No bet, saved window, tournament pick or running test changed, and it is not on the scorecard or the thresholds card. On 912 real windows every other strategy's numbers are the same as before.

Checks: `test/both.test.mjs` (12), with its own replay of 400 made-up windows in every bet size and market.

## 2027-01-01: windows that were read late
John asked how to fix the late logging, and said yes to these three changes. Paper only.

The cause was fixed on Dec 24 (commit b31e178): 77 of the 132 windows before it were logged late, 5 of 780 since, none after Dec 28. What was left is that the old late windows still counted at the price the board saw when it got there. 19 of them were bets of the favorite at 55 cents or less, and won 14.

- **Late prices no longer count.** A price read more than 10 seconds after its moment is late. On the scorecard, the thresholds, the $1,000 card and the price-and-minute grid, rules that go by the price alone now use Kalshi's own price from the right minute (from the saved minutes, sent as `marks` in `/log`). Rules that use the forecast leave the window out, and so does forecast error, because the forecast was late too. If Kalshi's price isn't saved yet, no rule counts the window. On the 912 windows to Jan 1, 12:30 PM ET, the favorite at 55 cents or less goes from 189 bets at +9.0 cents to 185 at +5.6, the same as a separate count from Kalshi's public record.
- **Late windows are labeled** in the scorecard's list, with the saved price and Kalshi's price side by side when tapped. "Windows logged" is now "Windows counted".
- **A failed reading is tried again in 2 seconds**, five times, then every 15 as before. It was 15 from the start. The looks at 5, 7 and 10 minutes do the same.
- `/stats` has a new block, `late`, with the all-time figures as the page counts them. `allTime` still has every window at its saved price.

Not changed: saved rows, every export, the tournament and every running test. Calm vs. jumpy and the two 2 vs. 7 minute tests have a few late windows and keep them, because their rules were fixed before they began. Near coin flips and forward record A have no late bet.

Checks: `test/tardy.test.mjs` (25), with its own count written from the rule.

## 2026-12-31: real order books for the oil, gas and metals test, an honest count of missed windows, and a closed bench

From John's outside review of Dec 31. No bet, saved window, start, pick or judge rule changed.

- **Order books at the moment of the bet.** One to two seconds after the end of minute 8 the board saves the books of WTI, Brent, natural gas, gold, silver, copper, platinum and palladium, 10 prices deep on each side, in a table of its own (`deep`). `/metals` fills each $100 paper order only with what was for sale: at the asking price, up to half a cent more, up to a cent more, with the typical size on offer. `/metals.csv` has every saved book. 8 requests a window to Kalshi, and one per bet afterwards for the result. It runs beside the logger and can't hold it up.
  The totals are also in `/stats` (`metals`), so the daily audit sees them.
- **Missed windows.** Kalshi closes on Thursdays from 3 to 5 AM New York time and lists no windows then. All 16 windows ever counted as missed are of that kind. The saved count stays as it is; `/stats`, `/log` and the page now show the two apart (`missedEver`, `kalshiClosed`). If a window was logged in those hours, that Thursday counts as open.
- **The page's price history.** When Coinbase's list ends 2 or more minutes ago, the page gets the missing minutes from the ones the board notes itself. The logger's own forecast is untouched, because its fresh-price test is still running.
- **Every saved record can be downloaded from the page**: windows, minute prices, order books, metals books. `/rows.csv`, `/minutes.csv` and `/book.csv` were there already, but nothing on the page said so.
- **The bench is closed** (`BENCH_SHUT`). After 826 windows the forecast is no better than Kalshi's price, and nearly everything on the bench was another version of it. Whoever leaves the tournament is no longer replaced.
- `research/forward-e/score.py` also counts only the contracts that really changed hands in the 30 seconds after the mark.

## 2026-12-31: "With the rush" leaves the tournament, and a test in oil, gas and metals starts

John's yes to both, Dec 31, 2 PM ET.

- "With the rush" ends with the window that is open when this goes live. Its record is saved for good under `left` in `/tournament`, like the five of Dec 30. Nobody replaces it. Why: 14,289 bets over a year of Kalshi's own trades lost 3.4¢ each, and it lost in Kalshi's other 15-minute markets too.
- Forward record E: near-certain favorites (95¢ or more at the end of minute 8) in eight oil, gas and metals markets, windows from Jan 1, 2027. The board doesn't run it: `research/forward-e/score.py` scores it from Kalshi's public record.
- 13 strategies still run, 4 of them outside the tournament (`OUTSIDE = 4`), so after the Jan 4 checks the weakest here still leaves, as John decided on Dec 30. Nobody else's start, picks or numbers change.

## 2026-12-30: the near-certain favorite comes off the graph

John asked for it, minutes after it went on. The $1,000 card is as it was before: six lines, eleven strategies. It stays in the scorecard's menu, on the thresholds card and on its own card, and its test runs on unchanged. The count of windows without minute prices moved to the scorecard's note.

## 2026-12-30: the near-certain favorite on the graph and the scorecard, and 13 strategies until Jan 4

John asked for both.

- "Near-certain favorite" is now a line on the $1,000 graph, a row in its table, the last choice in the scorecard's menu and the last row of "Profit at other thresholds". For looking only: its own card stays the test, which counts windows from Dec 30, 10 PM ET. These places also show the windows before that.
- Its bets come from the host (`sure.all` in `/tournament`: window, side, price), because they are bought at Kalshi's minute-8 price, which the page doesn't have. If they don't come, the page is as it was. Windows whose minute prices aren't saved yet are skipped, and the graph's note counts them.
- 13 strategies run until the checks of Jan 4, 2027 (`makeRoom`). If a check retires one, nobody replaces it. If none does, the one with the lowest average a bet leaves after the last check that day, with its record saved, and it is marked as no verdict. Once, and never a former champion. The judge, its rules and its days are unchanged.

## 2026-12-30: a new test, near-certain favorites

John asked for it by name, ahead of his freeze ("Add the new test anyways"). Forward record D: at the end of minute 8, one contract of the side that costs more, only if its asking price is 95 cents or more, held to the end. Windows that open from Dec 30, 10 PM ET. Judged once, at 2,800 bets or on Aug 31, 2027; it passes only if the average is above zero by more than its range. The rule was written down before the first window it counts had opened (`forward-records.md` in the project).

- Read from Kalshi's own minute prices, which the board already saves after each window. No new request, nothing new is stored, and the logger, the board's bet, the tournament and every running test are unchanged.
- The fee is Kalshi's as on a $100 order, to the hundredth of a cent. The one-contract fee rounded up to a whole cent is shown beside it.
- With few losses the range seen so far is far too small, so until there have been 10 the range its prices imply is used if larger.
- Under `sure` in `/shadows` and `/tournament`, watched by `/anomaly`, and on a card of its own under the tournament. `test/sure.test.mjs` checks it against hand counts and a second count.
- It makes 13 live shadows against John's cap of 12, until he says which one leaves.

## 2026-12-30: a card for the strategy tournament

John said yes to it. Under the $1,000 card: every strategy that is running, how far its profit is ahead of or behind the champion's on the same windows, and how far ahead it has to be today to reach the judge's bar. Numbers turn green only at the bar. It names the next check day, lists verdicts once there are any, and says what else a strategy needs. The page asks `/tournament` every 5 minutes and works nothing out itself.

`/tournament` has two new fields for each shadow, `need` (its bar) and `needs` (the same bar in cents over the windows so far). They are for showing only: the judge, its rules, its check days, the saved picks and `/stats` are unchanged. `test/race.test.mjs` checks that being ahead by `needs` is exactly the judge's own test.

The scorecard's note for "Against 3 in a row" now points to this card.

## 2026-12-30: "Against 3 in a row" on the scorecard

John asked for it. The last choice in the scorecard's menu, now labeled "Least edge, or another rule", and the last row of "Profit at other thresholds": once three windows in a row have settled the same way, bet the other side of the next one, whatever it costs. One $1 contract at the price saved with the window, after Kalshi's fee. The three windows before it count even when they are outside the market or time range being shown; a missing window breaks the run. A what-if like the others: the board still bets by the 3 cent rule. The fair test is the tournament's own record of it, on windows since Dec 28, which is unchanged. Page only: no bet, saved window or running test changes. `test/bars.test.mjs`, `test/rate.test.mjs` and `test/range.test.mjs` recount it.

## 2026-12-30: arrows on the favorite grid

John asked for trending arrows on "The favorite by price limit and minute". In the profit view each cell now has an arrow beside its cents: up if its last 20 bets made more a bet than all of its bets so far, down if less, "=" if the same to a tenth of a cent. Shown from the 21st bet, like the trend on the other cards. The share-won view is unchanged. Page only: no bet, saved window or running test changes. `test/grid.test.mjs` recounts every arrow.

## 2026-12-30: the checks against Kalshi's own records

`research/validation`: the scripts behind the same day's review. Kalshi's public records were compared with last summer's archive (759,552 prices, no differences), with the board's logged windows (732 of 732 targets and results the same) and with every total quoted since Dec 24. Scripts only; the board is unchanged.

## 2026-12-30: 12 shadows, one early-move record, and an anomaly flag

John's decisions of the same day. Paper only: the board's own bet, its saved windows, the demo bot and the rules of every test that goes on are unchanged. In simulated hours the board's rows are identical with and without this.

- **A cap of 12 live shadows for the whole project.** 18 were running. The big early move in `/shadows` was the tournament's "Big early move, 5 min" under another name, so it is merged into that one and gone from `/shadows`. Five more were cut, the ones that made the least a bet in the tournament at 2:56 PM ET: "3¢, jumpy markets only", "Half Kalshi", "Fresh prices", "Favorite, 6 AM to noon ET" and "Always the favorite". That is no verdict on them. Each keeps its record, saved for good and listed under `left` in `/tournament`. 10 now run in the tournament, beside "Rest first, then pay up" and the bidding record. The bench fills a place only when one of the 10 leaves. The bar for a lead still counts all 15 ever tried.
- **`/anomaly`**: a flag for the improvement agent. It goes up when, in the last 6.5 hours (`?hours=` changes that), a strategy's last 100 bets went from one side of zero to the other or the feed failed (nothing logged for 20 minutes, a window missed, a result or a look missing, old minute prices), or when any saved window fails a scoring check. It is worked out from what is saved and stores nothing.
- **`/shadows` says its units**: dollars a window, now with dollars a bet beside it. The run stops counting at 3,000 windows or after Feb 3, 2027.
- **`/rows.csv`** has the typical move at each look in three new last columns, so the early-move picks can be recounted. The older columns are where they were.
- **`research/recount`**: the live record recounted from raw rows by separate code.

## 2026-12-30: an audit page and a bidding record

From John's review of the project the same day. Report only: no bet, saved window or running test changes, and the page is untouched.

- **`/audit`** checks every saved window again from its own numbers: the result against Kalshi's target and closing average, each closing average against the next window's target, the bet against the 3 cent rule, its edge, cost and profit, and windows saved twice or missing. It names any window that is logged but not settled, with the reason, and lists the board's settled bets one by one.
- **The bidding record** (`bid` in `/shadows`): the bets of forward record A, offered 1 cent under the asking price and pulled a minute before the close. An offer counts as taken only if the asking price came down to it, by Kalshi's own minute prices. Kalshi's record for this market has the fee type where only the taker pays, so a taken offer pays none. Written down before the first window it counts, 3:15 PM ET. Judged once, at 300 taken offers. It also shows, order by order, what offering made over paying the asking price. On 571 past windows (Dec 4 to 30) the code gives the same counts and cents as a separate calculation.

## 2026-12-30: two forward records

John asked for the best line of the strategy table, "Favorite up to 55¢", to be frozen and judged only on new windows, and the same for the 5 cent edge as a second, separate hypothesis. Both rules are exactly those of the table: one contract, 2 minutes in, after the fee. They were written down at 1:46 PM ET and count windows that open from 2:30 PM ET. Each is judged once, at its own first 300 bets, and passes only if its average is above zero by more than its 95% range. They are never added together. In `/stats` as `forwardFavoriteAt55orLess` and `forward5CentEdge`, with calm and jumpy markets apart. The older 500-bet test of the same favorite keeps its own count. Report only: no bet, saved window or running test changes.

## 2026-12-30: the bot's losses by class, and the screening script

For the daily improvement cycle John said yes to. `/shadows` now also shows the last 24 hours, how many windows still wait for their minute prices, and the demo bot rule's losing bets by class (late entry, wrong side, spike, near miss, gave it back, drifted across), what fees and the spread took, and the 5 bets where Bitcoin went furthest against it. On the 54 losses of Dec 22 to 30 it gives the same classes and dollars as a separate count. Report only: no bet, saved window, tournament pick or running test changes.

`research/improve/screen.py` scores an idea against the bot's rule on last summer's prices before it gets a shadow run. `research/improve/README.md` says how each cycle works.

## 2026-12-30: Kalshi's prices minute by minute, and a shadow run against the demo bot's rule

John asked for challengers to be scored in shadow against the bot's rule. Paper only: nothing here can reach the demo bot, and no bet, saved window, tournament pick or running test changes.

- **Recorder**: once a window has settled, the logger also saves Kalshi's own minute-by-minute asking and buying prices (low, high, last) in a table of its own (`minutes`), going back 10 days, a few at a time. It asks only between 690 and 815 seconds into a window, when nothing else is due. `/minutes.csv?since=` lists them.
- **`/shadows`**: the bot's rule and its challengers on the same windows, in dollars a settled window at $100 a bet, after the asking price and Kalshi's fee on the whole order. Calm and jumpy markets are kept apart, and it shows the result without the 5 best windows and the worst drop. Only windows that open from Dec 30, 2:30 PM ET count.
- **First challengers**: "Rest first, then pay up" (offer 1 cent under until 5 minutes in, then buy) with a strict version as its lower bound, and "Big early move, 5 minutes".
- **Proposing**: 300 windows and 7 days, ahead by 5%, still ahead without its 5 best windows, fine in both markets, worst drop no worse, and both its own profit and its lead larger than luck. The last two were added because a bot that never bets met the other rules in 62% of past weeks. It only proposes; John decides.

`test/shadow.test.mjs`: with and without the recorder the saved windows, picks, books and alarm clock are identical over three hours. The scoring gives the same dollars as a separate calculation on 6,330 past windows. The paper offers' test now allows for the recorder's 4 extra tries.

## 2026-12-29: Kalshi's order book saved at every look

John said yes to saving more of Kalshi's order book, so its depth can be tested in about two weeks. At 2, 5, 7 and 10 minutes the logger now also saves the 5 best prices on each side and the contracts for sale at each. It is the same book the logger already reads for its price, so no extra request is made.

It goes in a table of its own (`books`), so the saved windows stay exactly as they were, and nothing reads it to decide a bet. A saved book is never changed. If saving it fails, the logger carries on as before. `/book.csv?since=` lists the books as short lines. `test/book.test.mjs` runs three hours with and without it: the saved windows, the tournament's picks and the number of requests are identical.

## 2026-12-29: the favorite by price limit and minute

John asked for the grid from our chat to be live on the board. A new card under the two 2 vs. 7 minute cards: ten price limits (52, 53, 54, 55, 56, 58, 60, 65 and 70 cents, and no limit) at 2, 5, 7 and 10 minutes. Each cell buys one contract of the side that costs more at that minute, only at or under the limit, after the fee. It shows cents a bet with its ± and the number of bets, or, from its menu, the share won and the trend. Under 20 bets it says too few.

It is for looking only: no cell is a test, nothing is promoted from it, and with 40 cells that share bets some can look good by luck. Page only: no bet, saved row, running test or rule changes. `test/grid.test.mjs` recounts every cell.

## 2026-12-29: $75 and $250 a bet on the $1,000 graph

John asked for both sizes. They are in the bet size menu. The note under the graph now says that when less than a full bet is left, it bets what's left (as it always did). Page only: no bet, saved row, running test or rule changes, and the demo bot stays at $100.

## 2026-12-29: time ranges on the scorecard

John asked for ranges on the scorecard as well. The same buttons as on the $1,000 graph (6H, 12H, 1D, 3D, 5D, 1W, 1M, All), working together with the strategy and market menus. Windows, bets, win shares, profit, forecast error and the list follow the range; the CSV keeps every window, and the graph has its own buttons. The average per bet now shows its ±, the range luck alone could explain, from 20 bets. It opens on All. Page only: no bet, saved row, running test or rule changes. `test/range.test.mjs` recounts every range.

## 2026-12-29: 3 and 5 days on the $1,000 graph

John asked for a multiday option. Two new time frames, 3D and 5D, between one day and one week, in two rows of four buttons. Like the others, each starts over at $1,000 and counts back from the newest settled window. Page only: no bet, saved row, running test or rule changes.

## 2026-12-28: the share won so far and the trend, on every card

John asked for a current percentage and a trending percentage for each strategy. "Won" is the share of all its settled bets a strategy has won. "Trend" is the share of its last 20, with an arrow up or down against the share so far; it shows from the 21st bet. They are on the $1,000 graph's list (following the point being looked at) and its table, the scorecard, the thresholds, calm vs. jumpy, near coin flips, both 2 vs. 7 minute cards and the lower offers (sure fills only).

Twenty bets swing widely on luck, so the page says so, and says that a high share isn't profit by itself. Page only: worked out from the saved windows. No bet, saved row, running test or rule changes. `test/rate.test.mjs` recounts every number from the rules.

## 2026-12-28: correction to the past figures for the 55¢ test

The past figures in the entry below left out favorites priced at exactly 55 cents on the Up side: a rounding slip in the script that counted them. Recounted on the same 6,257 windows: 7 minutes +1.0¢ ± 4.0 a bet (590 bets; halves +0.1 and +2.0), 2 minutes -3.9 ± 2.6 (1,450 bets), 5 minutes -0.6, 10 minutes -4.4. September, 7 minutes: -8.2 ± 14.1 (49 bets). 7 is still the best of the four minutes tried and still unproven. The board and the demo bot round prices before comparing them, so no live bet, saved row, test or rule was affected, and none changes.

## 2026-12-28: a new test, "Favorite up to 55¢: 2 vs. 7 minutes in"

John asked for the 2 against 7 minutes card with the favorite at 55 cents or less. A new card under that one: at each minute, one contract of the side that costs more, only if it costs 55 cents or less then. Fixed before any window it counts had opened: windows opening from Dec 28, 4:15 PM ET, judged once at 500 settled bets at 7 minutes (about 9 a day, so about two months). 7 minutes passes only if its average is above zero by more than its 95% range. A second group shows every live window with a 7-minute price, only for comparison. Changing the price, start or goal starts a new test.

What we knew when it was set. On 6,257 windows from last summer: 7 minutes +1.2¢ ± 4.2 a bet (542 bets, the same in both halves), 2 minutes -4.1 ± 2.7, 5 minutes -0.9, 10 minutes -5.5; 7 was the best of the four minutes tried. In September 7 minutes made -7.3 ± 14.8 (44 bets).

The report at `/stats` has it too, with its rule. Nothing new is saved, and no bet, saved row or running test changes.

## 2026-12-28: "Favorite up to 55¢" on the thresholds card

John asked for it. It is the last row of "Profit at other thresholds", under "Always the favorite", and follows that card's Market menu like the others. The note says the early windows gave us the idea and points to "Near coin flips" as its fair test. The scorecard's menu and the card share one list again. No saved row, forecast, bet or test changes.

## 2026-12-28: Market menu on the scorecard

John asked for it. The same menu as on the $1,000 and thresholds cards: both markets, jumpy only or calm only, working together with the scorecard's strategy menu. Windows, bets, wins, profit, forecast error and the list of windows all follow it, and a note says so. It opens on both markets every time; the CSV keeps every window. No saved row, forecast, bet or test changes, and "Calm vs. jumpy markets" stays the fair test.

## 2026-12-28: a 56-day trial for the indicator study's three shadows

John said yes to it at 4:09 PM his time (3:09 PM ET), 24 minutes after they started and a week before their first check. "Big early move", "Early move against the hour" and "Fade the last hour" get eight weekly checks instead of four before "no proof" retires them. They can still be promoted, or retired as losers, at any check. In a replay of last summer, 28 days would have confirmed the first two in 22 and 26% of tries; 56 days, 47 and 51%.

To keep the total chance of a lucky winner the same, their 5% share is split over eight checks, so their bar is 3.34 where the others' is 3.14. The other 12 shadows and the bench keep 28 days, and no other rule changes. The table shows the longer trial and its bar for these three.

## 2026-12-28: "Favorite up to 55¢" on the scorecard

John asked for it. It is the last choice in the scorecard's menu: the favorite, 2 minutes in, only when it costs 55 cents or less, on every saved window. A what-if like the others; the note under the menu says the early windows gave us the idea and points to "Near coin flips", which stays the only fair test. The board still bets by the 3¢ rule, and no saved row, forecast, bet or test changes.

Two fixes to the who-moves-first measurement, after its first live reading: Kalshi's trades are read up to 6 pages deep (one page of 1,000 covered too little), and when a source can't be read the reason is saved. Binance gave no answer in the first reading.

## 2026-12-28: who moves first, by the second

John's indicator study asks which exchange leads and by how many seconds. No public archive keeps Kalshi and the exchanges by the second, so the board now measures it: twice a window (7:20 and 10:40 in) it reads the last 2.5 minutes of trades on Coinbase, Binance, Kraken, Bitstamp and Kalshi, lines them up second by second, and saves how well each pair matches at every delay from 10 seconds before to 10 after. Results at `/lead`. It stops after 1,000 readings, about 5 days. It is only a measurement: saved in its own table, nothing bets on it, visitors can't fetch the trade lists, and a test checks that every saved row and pick is the same with and without it.

Also new: `/rows.csv` lists every saved window as one short line (`?since=` a closing time in ms), so a study can read a month of windows without the full log. Read only.

## 2026-12-28: three shadows from the indicator study

64 signals were tested on up to 8,729 past Kalshi windows and two years of prices (`research/signal-study`). Three new shadows, written down before their first window, next to the 12 already running, which keep their start times and records:
- **Big early move, 5 min**: at 5 minutes, follow a price at least one usual 5-minute move from the target. Backtest +1.9¢ ± 1.5 a bet (2,004 bets, 6,257 windows).
- **Early move against the hour**: the same, only against the last hour's push. +3.5¢ ± 1.9 (1,000 bets).
- **Fade the last hour**: at 2 minutes, against a one-hour push (RSI 7 on 5-minute closes, 66 and 34). +0.1¢ ± 2.0 (2,202 bets). It predicts direction but hasn't shown a profit.

The stable grows from 12 to 15. The judging rules are unchanged; the bar rises by itself with every strategy tried, from 3.08 to 3.14. The board's own bet, its rows and its running tests are untouched. The hour's push is saved with each window as `$push`.

## 2026-12-28: "Favorite up to 55¢" on the $1,000 graph

John asked for the near coin flips bet on the graph. It is the sixth line, and the eleventh row of the table under it: the favorite, 2 minutes in, only when it costs 55 cents or less, on every saved window like the other lines. The windows before Dec 27, 3:00 PM ET gave us the idea, so the line flatters it, and the note says so; the "Near coin flips" card is still the only fair test, with its rules, start and goal unchanged. Page only: nothing logged or bet changes. The sixth color was checked against the other five in light and dark.

## 2026-12-28: Kalshi's new address for data requests

Kalshi split its service on Dec 24, 2026. Orders stay at `external-api.kalshi.com`; every data request belongs at `external-api-read.kalshi.com`. The older address stops answering data requests on Jan 14, 2027, at 3:00 AM ET (https://docs.kalshi.com/changelog). The demo site made the same switch today, which stopped John's demo bot with "code 410".

- The board asks the new address first. Until Jan 14 it tries the older one if the new one fails, but not when Kalshi says "too many requests". After that it doesn't.
- `/stats` shows `kalshiOldAddress`: how often the older address was needed since the last restart, and why. It should stay at 0. If it doesn't, the new address needs fixing before Jan 14.
- Same questions and same answers: no forecast, bet, rule, saved row or running test changes.

Checks: 12 new ones.

## 2026-12-28: a strategy tournament beside the board's own bets

John's rules, the same day: run shadow strategies on the same live data, log each idea before it starts, promote only on strict proof, retire the rest, and correct for how many are tried.

- 12 shadows run beside the champion (the 3 cent rule); 12 more wait on the bench. When one retires, the next starts by itself at the next window. Each has its reason in `ENTRANTS` in worker.js. Never edit one that has started: add a new one.
- Shadows act at the same moments as the board (2, 5, 7 or 10 minutes in), on what the board just saw. Their picks go into their own table (`picks`), are never changed afterwards, and never touch the board's rows, bets, offers or running tests. If one breaks, or Kalshi's trade list fails, the board and the others carry on.
- One new public feed: Kalshi's trades in the last minute, once a window, for the order-flow strategy.
- **Judging**: after 7, 14, 21 and 28 days and at no other time, only on windows that opened after the strategy was written down. To be promoted it needs all of these: 300 windows and 30 bets; a lead over the champion on the same windows larger than luck, at a bar shared between every strategy ever tried and the four checks (3.08 times luck's usual size for 12); its own profit above zero by more than its 95% range; ahead in both calm and jumpy markets; still ahead without its best day and without its best 6 hours of the day; stated chances at least as accurate as the champion's. A specialist is judged only in its own hours and would run beside the champion.
- **Retiring**: worse than the champion on profit (by more than luck's usual size) and on stated chances; or losing by more than luck explains; or no proof after 28 days.
- A former champion stays as a shadow and can come back.
- `/stats` has the table; `/tournament` has every idea, reason and check; `/tournament?last=96` adds what everyone did in the last 96 windows.

Evidence for the rules, from replaying 6,257 windows (Jun 27 to Sep 3, 2026) with this same code:
- John's rules alone promoted "3 cents, noon to 6 PM only" on day 57. It still lost 2.3 cents a bet; it only lost less than the champion by betting less. So a winner must also be in profit itself.
- 5,000 to 10,000 made-up months in which nobody has an edge: a winner is crowned in 9% of them without that rule, 2.3 to 2.5% with it.
- A strategy with a real edge of 5 cents a bet on about 40% of windows is found within 28 days 35% of the time; 8 cents, 73%; the favorite with 3 cents, 74%.
- Letting stated chances be 1 point worse would raise 35% to 47%, and lucky winners from 2.3 to 3.2%. Not adopted: the rule says as good or better.

Cents a bet on those windows (nobody clears luck; the champion -3.0): 3 cents at 5 minutes +0.7, 6 cents at 5 minutes +1.7, fresh prices -2.1, half Kalshi -0.2, 6 cent rule -1.3, favorite -2.1, against 3 in a row -2.6, with a big first move -2.4, jumpy only +0.6, sized by the gap -1.5, favorite 6 AM to noon -2.5. The order-flow idea could not be tried on old data. Tried and left out: the hour's trend (-4.7), following Kalshi's 2 to 5 minute move (-5.0), calm 3 cents with jumpy favorite (-3.5), favorite's side only (-3.9), 3 cents at 7 (-1.6) and 10 minutes (-2.2), 6 cents at 10 (-2.5), half Kalshi at 7 (-1.3), calm only (-3.4), midnight to 6 AM (-2.6), against a first move in the morning (-3.2).

Added half an hour after it went live: each window keeps how many contracts were bought on each side in the last minute, so an empty trade list can't be mistaken for a quiet market. No strategy changed.

Checks: 49 new ones. In four simulated hours the board's rows are the same to the last digit with and without the tournament.

## 2026-12-28: our own minute prices, a second forecast beside the current one, and a short report

- Why: in 347 of the 387 windows since Dec 24, 7 AM ET, the 1-minute prices behind the typical move were 3 to 5 minutes old, because Coinbase refuses the exact-time request.
- The logger now notes the middle price of Coinbase, Kraken and Bitstamp as each minute ends, and keeps the last 130. After an hour without a hole, each window and each later look also saves `pNew`, the same forecast made with those minutes, and each window saves `moveNew`, its typical move. Nothing bets on them. The current forecast, bets, looks, offers and saved rows are unchanged; a test replays three hours with and without the recorder and gets the same rows. If the recorder fails, logging carries on.
- Backtest, 68,550 windows of 1-minute Bitstamp prices, forecast error with prices 4 minutes old against fresh ones: 0.22764 to 0.22715 in 2025, 0.22287 to 0.22254 in Jan to mid-Jun 2026, 0.22406 to 0.22344 from mid-Jun to Dec 24, 2026 (t = 5.5, 2.2 and 4.7). On 7,553 windows with Kalshi's prices: 0.2262 to 0.2252 (Kalshi 0.2232), and the 3 cent rule from -2.10 cents a bet (+/- 1.88) to -1.30 (+/- 2.06). Better, still losing.
- The live test, decided before the first window: the first 500 settled windows with both forecasts. The new one replaces the current one only if its error is lower, and the current one stays runnable. The expected gain is small, so 500 windows mostly checks that nothing is wrong; the backtest is the main evidence.
- New address, `/stats`: health, results, error by minute and the running tests in one short answer, worked out from the saved rows. Read only. On the 517 windows settled by Dec 28, 7:45 AM ET it matches the board: 3 cent rule 51 of 85, -207.3 cents; any edge 130 of 245, -879.9; favorite 351 of 517, +939.1.
- About 120 more requests an hour, shared by the three exchanges.

Later the same day: in the short report, the 7-minute test now stops at its first 3,000 windows, as the page's card always has. Report only; one new check, which fails without the fix.

## 2026-12-27: a 12 hour time frame in the $1,000 card

- New 12H button between 6H and 1D, working like the others: counted back from the newest settled window, starting over at $1,000. No saved row, forecast or bet is changed.
- Checked on the 48 windows from Dec 27, 1:00 AM to 1:00 PM ET, $20 a bet: 3 cent rule $931, any edge $827, 5 cents $967, always the favorite $1,089, against 3 in a row $985. All five match a separate calculation. That is half a day of windows, so it says little about any strategy.

## 2026-12-27: the 55 cent test starts sooner

- "Near coin flips: the favorite at 55¢ or less" now counts windows opening from Dec 27, 2026, 3:00 PM ET, instead of Dec 28, 12:00 AM ET. John asked for it. The change was made before 3:00 PM ET, so no window it counts had opened, and nothing had been counted under the old start. This replaces the start given in the entry below.
- The 55 cent limit, the 500 bets and the passing rule are the same. The start does not move again; a later change would be a new test.

## 2026-12-27: a test of the favorite at 55 cents or less

- New card, "Near coin flips: the favorite at 55¢ or less". The bet: 2 minutes in, if the side that costs more is 55 cents or less, one contract of it at the saved price, after Kalshi's fee. It is a what-if on windows the board already saves. Nothing new is logged, no saved row is changed, and the board still bets by the 3 cent rule.
- The test, fixed before any window it counts had opened: windows opening from Dec 28, 2026, 12:00 AM ET. The first 500 settled bets are judged once, and later ones never count. It passes only if the average is above zero by more than its 95% range. Changing the price, the start or the goal starts a new test. At about 21 bets a day it needs around 24 days.
- Why this one: through Dec 27, 1:00 PM ET, these bets won 66 of 96, +13.6 cents a bet (+/- 9.3), and made $13.04 of the favorite's $13.78. The pattern was spotted on Dec 26 and held on the next 26 bets (19 won). It was picked from many cuts of the same data, which flatters it. In 1,734 older bets of this kind (Jun 15 to Sep 3, 2026) the favorite won 52.1% and lost 2.9 cents a bet, so it is not an edge.
- Checked by pointing the card at the 442 windows already saved: 66 of 96 and +1304.0 cents, the same as a separate calculation.

## 2026-12-26: a look at 7 minutes, and the favorite at 2 vs. 7 minutes

- The logger now also saves prices, Bitcoin and the forecast 7 minutes in, beside the 5 and 10 minute looks. It adds to new windows only, places no paper bet or offer, and changes no older row, forecast or price. The board still bets by the 3 cent rule, 2 minutes in.
- New card, "The favorite: 2 vs. 7 minutes in": one contract on whichever side costs more, bought at each minute, on the same windows, after Kalshi's fee. Windows without a favorite at either minute, or with no room to win after the fee, are left out of both.
- The test, fixed before the first 7-minute price was saved: judged once, at 3,000 windows. Buying at 7 minutes passes only if its average is above zero by more than its 95% range. Changing the minute, the rule or the goal starts a new test.
- Why 7: in 6,245 older windows (Jun 27 to Sep 3, 2026) it was the best of 14 minutes tried: -0.2 cents a bet (+/- 1.0), against -2.2 (+/- 1.2) at 2 minutes. It lost 1.2 in the first half and made 0.8 in the second, so it is not an edge, and picking the best of 14 flatters it.
- The CSV has seven new columns at the end; the old ones have not moved.

## 2026-12-26: always the favorite on the scorecard and the thresholds card

- "Always the favorite" is now a choice in the scorecard's menu and the last row of "Profit at other thresholds". It buys whichever side costs more and ignores the edge, with the same one-contract bets, saved prices and fees as the other rows. The $1,000 card already had it, and all three cards now use the same rule in the code. The scorecard's menu label now reads "Least edge, or the favorite". It is a what-if: no saved row, forecast or bet is changed, and the board still bets by the 3 cent rule.
- On the smallest phones, the "Won" column can now wrap, so counts over 100 stay inside the card.
- First reading, 327 settled windows through Dec 26, 8:15 AM ET. Always the favorite: 226 won, +2.8 cents a bet (+/- 5.0). Any edge: 80 of 145, +0.1 (+/- 7.3). The 3 cent rule: 26 of 43, -0.5 (+/- 12.6). Every range includes zero, and in 6,293 older windows the favorite lost 1.9 cents a bet (+/- 1.2). All 27 rows, three markets by nine rules, were matched to a separate calculation.

## 2026-12-24: time frames in the $1,000 card

- Buttons under the line graph: the last 6 hours, 1 day, 1 week, 30 days, or all of it, counted back from the newest settled window. It opens on all. Each time frame starts over at $1,000, so the graph, returns and worst drops cover only that stretch. A button stays off until the board has more history than it covers.
- "Against 3 in a row" still looks at the windows just before the time frame to spot a run. No saved row, forecast or bet is changed.
- First reading, 166 settled windows, $20 a bet, 3 cent rule: 6 hours +1.1% (1 bet), 1 day +16.0% (12 bets), all +28.6% (19 bets). One winning long shot made $182 of the day's $160, so without it the day would be a small loss. Checked against a separate calculation.

## 2026-12-24: rate of return in the $1,000 card

- Each strategy under the line graph now shows its return beside its balance, and so does the table of all ten. It is how much the $1,000 has grown or shrunk since the start of the graph, after fees; it is not a yearly rate. It follows the point being looked at and both menus. No saved row, forecast or bet is changed.
- First reading, 164 settled windows, $20 a bet: any edge +42.1%, the 3 cent rule +28.6%, always the favorite +3.4%. Under two days of windows, and two winning long shots made $318 of the any edge rule's $421. Checked against a separate calculation.

## 2026-12-24: a market menu on the thresholds card

- New menu at the top of "Profit at other thresholds": both markets, jumpy only, or calm only. It opens on both markets and changes only that card. The $1,000 card's "Every market" now also reads "Both markets". Same dividing line; no saved row, forecast or bet is changed, and the board still bets by the 3 cent rule.
- First reading, 164 settled windows. Any edge: jumpy +10.4 cents a bet (40 bets), calm +2.3 (37). 1 cent or more: jumpy +16.8 (25), calm -3.4 (24). Every range that can be shown includes zero, and splitting eight thresholds by market makes a lucky row more likely. All 24 rows were matched to a separate calculation.

## 2026-12-24: a market menu in the $1,000 card

- New menu beside the bet size: every market, jumpy only, or calm only. It redraws the graph and the table as if each strategy had sat out the other kind of window. It opens on every market. The dividing line is the one set for the calm vs. jumpy card.
- No saved row, forecast or bet is changed, and the board still bets by the 3 cent rule in every market. The older windows gave us the idea, so this view is not the test; the calm vs. jumpy card has that.
- First reading, 164 settled windows, $20 a bet, any edge: every market $1,421 (77 bets), jumpy only $1,401 (40), calm only $1,020 (37). Two winning long shots made $318 of it, both in jumpy windows. Checked against a separate calculation.

## 2026-12-24: calm vs. jumpy markets

- New card under the thresholds: the average paper bet in calm and in jumpy markets, for any edge and for the 3 cent rule. A window is jumpy if Bitcoin's typical 1-minute move, saved with the window, is at least 0.06% of its price. Worked out in the page; no saved row, forecast or bet is changed, and the board bets by the same 3 cent rule in both.
- The question: does the any edge rule do better in jumpy markets? The 0.06% line came from looking at past data and at the live windows so far, so those can't test it. The test is the windows closing from Dec 24, 4:00 PM ET on. The line and the start time stay as they are; moving either one starts a new test.
- First reading of the older windows, 164 settled, any edge: calm +2.3 cents a bet (± 14.6, 37 bets), jumpy +10.4 (± 14.4, 40 bets). Both ranges include zero. Checked against a separate calculation.

## 2026-12-24: a line graph in the $1,000 card

- The card now opens with a line graph of the balance after every settled window for five strategies: at least 3 cents (in use), any edge, at least 5 cents, always the favorite, and against 3 in a row. The bet size menu redraws it, and tapping, dragging or the arrow keys show the balances at an earlier time.
- The table of all ten strategies and their worst drops is folded away underneath. Live windows only. Same sums as before; no saved row, forecast or bet is changed.

## 2026-12-24: a $1,000 card

- New card above the scorecard: what $1,000 would be now under each threshold, always buying the favorite, and betting against three windows in a row, with a menu for the bet size ($10 to $100, or 1 to 10% of the balance) and the worst drop from a high. Worked out in the page from what each window saved; no saved row, forecast or bet is changed.
- Each settled window is replayed in order. It buys whole contracts at the saved price, never more than were on offer, with Kalshi's fee on the whole order. All 80 results were matched to a separate calculation.
- First reading, 135 settled windows, $20 a bet: the 3 cent rule is at $1,281 after 16 bets. Without its two winning long shots (10.3 and 13 cents a contract) it would be at $963. Too few bets to favor any strategy or size.

## 2026-12-24: a threshold menu on the scorecard

- New menu at the top of the scorecard with the same thresholds as the card below it. Picking one shows the bets, wins and profit the same windows would have had, and each window's bet in the list. A note says it is a what-if.
- It opens at 3 cents every time. No saved row, forecast or bet is changed, the CSV keeps the real bets, and the board still bets by the 3 cent rule.

## 2026-12-24: a card for other thresholds

- New card under the scorecard: paper profit if the board had asked for any edge, or at least 1, 2, 3, 4, 5, 7 or 10 cents. It is worked out in the page from what each window already saved. No saved row, forecast or bet is changed, and the board still bets by the 3 cent rule.
- The 3 cent row uses the bets really logged, so it always matches the scorecard. Recomputing it from the saved chances and prices gives the same 15 bets.
- First reading, 134 settled windows (Dec 22 8:45 PM to Dec 24 8:00 AM ET): every threshold with bets is ahead, from +6.1 to +27.5 cents a bet, on 2 to 63 bets. Every range that can be shown includes zero, so nothing here favors one threshold.
- The rows overlap, so the best-looking one is not a result. Changing the 3 cent rule would need its own test on later windows.

## 2026-12-24: improvement loop, 3 rounds

Question: can you make money betting on Kalshi's 15-minute Bitcoin markets? Paper only. Settled windows only: 130 of version 2, from Dec 22 8:45 PM to Dec 24 7:00 AM ET. Forecast ideas were fitted on 2025 and judged on 2026 (Bitstamp minute prices, 34,286 windows in 2026).

### Round 1. ADOPTED: use slightly older price history instead of refusing to log
- Weakness: since the Dec 23 morning update, 9 of 83 logged windows were on time (45 of 47 before), 8 were missed, and only 37 five-minute and 47 ten-minute looks were saved out of 83.
- Cause: that update asks Coinbase for exact times. Those requests are often refused (HTTP 429), and the logger would not log without them.
- Change: if the exact request is refused, ask the plain way, and join the answer to minutes already saved. Up to 15 minutes old is accepted. How old it was is saved with each window (`behind`), as before.
- Evidence: over 67,981 past windows, history 5 minutes old adds 0.0006 to a forecast error of 0.225, and 15 minutes adds 0.0012. In a two-day replay with a similar share of refusals, on-time windows went from 18 of 184 to 192 of 192, and missed windows from 8 to 0.
- The forecast math, the 3 cent rule and the scorecard are unchanged.

### Round 2. UNPROVEN: a pull-back after a move
- Idea: after a 45-minute move, the next window leans the other way, and the board ignores it.
- Fitted on 2025, it cut the 2026 forecast error by 0.00024 (t = -3.0). All of that came from the first half of 2026 (-0.00047); the second half showed nothing (-0.00000, 16,910 windows).
- On 113 settled Kalshi windows it helped slightly (-0.0015, t = -1.1), well within luck. Not installed.

### Round 3. UNPROVEN: stretching the chances
- Idea: the board is a little too sure. The 2025 correction (0.96) made 2026 worse at 2 and 5 minutes in. Not installed.

Stopped: two rounds in a row with nothing to adopt.

Also checked, not adopted: busy and quiet hours in the volatility (no gain on 2025 at 2 or 5 minutes in); mixing in Kalshi's price (130 windows, no clear gain).
