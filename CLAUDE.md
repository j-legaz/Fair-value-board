# Fair value board

A Cloudflare Worker in one file, `worker.js`, with its settings in `wrangler.jsonc`. It estimates the fair price of Kalshi's 15-minute Bitcoin up/down markets (series KXBTC15M).

## Working with me
- I use this board on my phone. Keep explanations in plain English, and check pages at 390 and 320 pixels wide.
- Goal: paper testing. I'm finding out whether ideas work before risking money. The board only reads public data and never places orders.
- Don't call something an edge unless it holds up on past results, after fees, and in both halves of the period. Say how many results it rests on.

## Pushing
- Ask me before every push to `main`. Pushing to a working branch is fine.
- `main` deploys to Cloudflare automatically, so a push there goes live.
- Run `node test/run.mjs` before every push. If a check fails, say so.

## How the code works
- The whole page is one JSON string, the `const PAGE = "…"` line in `worker.js`. To edit it: decode that string, make replacements that each match exactly once, and encode it again the way Python's `json.dumps` does, then turn every `</` into `<\/`. Don't edit the encoded line by hand.
- The model between `//<model>` and `//</model>` in the page also appears in the server code. Keep the two identical; a test compares them.
- `BoardLog` (a Durable Object) logs every 15-minute window on its own timer, then scores it, including paper offers 1¢ and 2¢ under the asking price.
- Its saved records can't be rebuilt. Only add to them; never drop or rename anything, and don't change the class name or migrations.
- Ask Coinbase for candles with exact start and end times. Without them its answer can be several minutes old.

## What has been tested so far (December 2026)
- A year of Coinbase history: none of the usual indicators improved the model.
- 5,745 past Kalshi windows: no edge threshold was proven better, so it stays at 3¢.

## Tests
- `node test/run.mjs` takes about a minute and needs no internet. Page tests use Playwright, which Claude's cloud workspace already has.
- `node test/run.mjs --live` also checks the real sources (`api.exchange.coinbase.com`, `external-api.kalshi.com`). Kalshi often answers "429" (too many requests) in cloud sessions: that is not a bug in the board, so wait and try again.
- When you change behavior, add or update a check for it.
