# Corvo Flash

A Solana trade desk that will not let you sign a long-tail buy until CoinGecko's token and holder data
clear a published gate, and then grades the fill against the 1-second candle it landed in.

**Live:** https://corvoflash.xyz (desk at https://corvoflash.xyz/trade)

Built for the CoinGecko Long Tail hackathon, Trading and Financial Markets track. Not financial advice.

## Who it is for

Someone about to buy a young Solana pool needs two answers that a normal swap screen does not give:

1. **Before the signature:** can the creator still mint or freeze, is the supply concentrated, is the pool
   deep enough for my size, and is the route quoting me far above the market?
2. **After the signature:** did I pay the market, or did I pay a quote?

Corvo Flash answers the first with a gate that controls the buy button and the second with a fill grade
in basis points.

## What was built from 1 Dec 2026

The routing rails underneath (`omni-dex-trader`: Jupiter and Definitive Flash quotes, SPL approvals,
transaction building) pre-date the hackathon and are infrastructure, not the submission. Everything below
was built during the hackathon window, and it is the part that is being entered.

**1. A CoinGecko signal layer that gates the signature.** Seven published rules run against CoinGecko
onchain data before a buy can be signed: creator mint authority, creator freeze authority, top-10 holder
concentration, dev wallet share, pool age, pool depth for the chosen size, and route price against the
market. The result is one of `Buy unlocked`, `Size down`, or `Buy locked`, and it controls the button
rather than advising next to it. Sources: `/onchain/networks/solana/tokens/{mint}/info`,
`.../tokens/{mint}/top_holders`, `.../tokens/{mint}/top_traders`, and `.../pools/{pool}/ohlcv/{timeframe}`.

**2. An execution-quality layer that grades what was actually paid.** Every fill is graded against the
1-second candle it landed in, using the average price other wallets traded at inside that second, and the
result is stored in basis points alongside the transaction. Micro-fills are graded with the same maths, so
the number is comparable across sizes. Implementation: `lib/grade.mjs`, side-aware cost maths,
`GET /api/grade`.

**3. A wallet cost audit.** Any Solana wallet can be audited across its recent swaps, with two-leg swaps
valued at the market price for the minute they landed and token-account rent adjustments so a closed
account is not counted as a loss. Implementation: `lib/audit.mjs`, `GET /api/audit?wallet=...`.

**4. Pool autopsies.** A 30-second window replay of a pool showing exit sellers and drawdown timestamps,
built from CoinGecko trade and candle data. Implementation: `/study?view=autopsy`.

**5. Receipt verification that survives history pruning.** A reported swap signature is confirmed on
chain, and once confirmed the signer set is persisted, so the verification stays true even after the
public nodes prune the block. Implementation: `src/lib/receipt-store.ts` plus a ranked Helius, Alchemy,
and verified PublicNode RPC failover pool.

**6. Token-2022 backdoor & round-trip exit sellability checks.** Alongside CoinGecko's seven rules, the
gate inspects the mint account on Solana RPC for `Token-2022` extensions (permanent delegate, transfer
hook, non-transferable, transfer fees) and runs a live round-trip sell quote back to SOL to verify the
token can actually be exited and measure round-trip spread in basis points. Implementation:
`src/lib/solana-rpc.ts`, `src/lib/gate-service.ts`.

**7. Spec-compliant Solana Actions & Dialect Blinks.** `GET /actions.json` and `GET/POST /api/actions/gate`
expose the CoinGecko pre-trade gate and gated swap builder as a live Solana Action v2 Blink. Locked
tokens are refused server-side before an unsigned transaction is ever returned.

Nothing in this list is a mock-up: the gate, the grader, the audit, the autopsies, the Blink, and the proof fills
are all served by the live API routes listed above.

## Four-surface workspace

- **`/` Overview:** live CoinGecko megafilter pool tape, clickable 7-rule gate preview, headline cohort persistence findings, and recent graded proof fills.
- **`/trade` Trade Desk:** candlestick chart (`1m` to `1h`), Definitive Flash and Jupiter route quotes, market and limit order execution, inline **Gate Proof & Holders** drawer (`?panel=gate`), SPL approval scanner/revoker, paper mode, portfolio, and PnL share cards.
- **`/audit` Audit & Grade Hub:** three unified tabs (`?tab=wallet|fill|rank`) covering multi-fill Solana wallet cost auditing, the standalone **1-second Fill Grader**, and **Cohort Rank** lookup across tracked launches.
- **`/study` Rolling Launch Lab:** empirical Solana cohort persistence matrix over a rolling poll of
  pools (240 polled, 196 with trader data, 1,468 clean wallets at the 7 Dec 2026 snapshot, and the
  live counters are printed at the top of the page and served by `GET /api/study`), interactive
  profit-concentration selector, and **30-Second Pool Autopsies** (`?view=autopsy`) showing exit
  sellers and drawdown timestamps.
- **`/methodology` Methodology & Stated Limits:** exact thresholds, honest 1-second reference pricing rules, infrastructure bot filters, and CoinGecko Onchain endpoint budget policy.

Legacy paths (`/gate`, `/wallet-rank`, `/autopsy`) redirect cleanly to their unified workspace tabs.

## Try it in 60 seconds, no wallet

1. Open https://corvoflash.xyz. The live tape lists the Solana pools CoinGecko's megafilter returns right
   now. Click any pool: the seven gate checks run against live CoinGecko data and end in **Buy unlocked**,
   **Size down**, or **Buy locked**.
2. Press **Open Trade Desk**. On `/trade`, toggle **Paper Mode** and simulate a buy. The whole flow runs
   with zero mainnet spend.
3. Click any **Grade** pill in the Recent Mainnet Proof Fills strip to inspect its 1-second fill grade on
   `/audit?tab=fill`.

## Proof: real mainnet fills, graded

Mainnet swaps signed from the desk are routed and then graded against the exact pool touched in the transaction.

| Token | Side | Pool | Result | Grade |
| --- | --- | --- | --- | --- |
| BLZE | sell | BLZE / bSOL (Meteora) | 60 bps worse than market | B |
| PENGU | sell | PENGU / SOL (PancakeSwap v3) | 16 bps better than market | A |

- BLZE: [graded](https://corvoflash.xyz/audit?tab=fill&pool=G9gb8MqiSaCJVASckYeK6hw8v4qfwX8ma2Mpywn2qas1&sig=2eYs6mEQ7iU899ERe2r956sCnHkYRyZ5REccsuR1naQzqtxT65oRoS7qjqN9qZiBWZn52nsXyT9njCCNJSH2LQmD),
  [transaction](https://orbmarkets.io/tx/2eYs6mEQ7iU899ERe2r956sCnHkYRyZ5REccsuR1naQzqtxT65oRoS7qjqN9qZiBWZn52nsXyT9njCCNJSH2LQmD)
- PENGU: [graded](https://corvoflash.xyz/audit?tab=fill&pool=4DRwovSL7X4gWN94CrZQrDvgY2ytdMveWDHQU6LEGWg3&sig=f9k3rSjNrezrJzGds32Zhz6unGYWPyGZFSKPs7DY91zJF6TDqbJEmxSF1g7QJDXD5LejnwhVYucrFWZJdPaz6h9),
  [transaction](https://orbmarkets.io/tx/f9k3rSjNrezrJzGds32Zhz6unGYWPyGZFSKPs7DY91zJF6TDqbJEmxSF1g7QJDXD5LejnwhVYucrFWZJdPaz6h9)

**How the grade is computed** (`lib/grade.mjs`): the reference is the average price of other wallets'
trades in the same second, or, when there are none, the close of the 1-second candle *before* the fill,
so a fill never benchmarks against itself. The cost is signed by side: a buy above the reference and a
sell below it are both positive (you did worse). A is 25 bps or better, B up to 75, C up to 150, D beyond.
If CoinGecko has no `second` candles for the pool, the grader falls back to `minute` and says so.

## After the trade, for any wallet

The desk grades its own fills. `/audit` grades anyone's, applying the same rule wider: paste a Solana
wallet and every two-leg swap is valued at the market price for the minute it landed in, from CoinGecko
candles. The difference between what was paid and what was received, both at market, is what the trade
cost. Network and priority fees are counted separately, because they are not a market cost.

- **Live:** https://corvoflash.xyz/audit?wallet=6FE294omNqwoL6Bb9KGSdMisaBYGYoKESSY9JjK5L7w6
- **Route:** `GET /api/audit?wallet=<address>&limit=6|12|18|25`
- **Extra endpoints:** `/onchain/networks/solana/tokens/{mint}/ohlcv/minute` and `/hour` for the market
  reference and the 5 minute, 1 hour, and 24 hour move after each fill, plus `/coins/solana/market_chart/range`
  for the SOL leg.
- **Rent is handled.** Selling an entire position closes its token account and refunds about 0.002 SOL.
  That refund is subtracted before the counter leg is valued, so a dust sale does not read as a profit.
  Fills under $0.05 are reported and marked dust, never graded.

```
what you paid, at market    minus    what you received, at market    =  cost
cost / what you paid        x 10000                                  =  bps
```

The same letter thresholds apply: A to 25 bps, B to 75, C to 150, D beyond.

## The gate

Gate is our rule. Fields are CoinGecko. Every threshold comes from server environment variables, never hardcoded constants.

| Check | Source field | Default limit |
| --- | --- | --- |
| Creator cannot mint more supply | token info, mint authority | must be none |
| Creator cannot freeze wallets | token info, freeze authority | must be none |
| Top 10 holders, pool excluded | top holders | 60% or less |
| Developer holding | token info | 10% or less |
| Pool age | pool created at | 30 minutes or more |
| Pool liquidity | pool reserve in USD | $15,000 or more |
| Order size against depth | your size vs pool reserve | 2% or less |

A failed check locks the buy and names the rule. When all seven pass, the route quote is compared with
CoinGecko's token price; a gap above `QUOTE_GAP_SIZE_DOWN_BPS` (100) turns the verdict into **Size down**.

## How the CoinGecko API is used

Analyst plan, server side only. The key never reaches the browser: every call goes through one
server-side helper (`fetchCgJson` in `src/lib/gate-service.ts`) behind request coalescing and explicit
TTL caching.

| Endpoint | What it decides |
| --- | --- |
| `/onchain/pools/megafilter?networks=solana&checks=good_gt_score` | The live tape of candidate pools on `/` and `/trade` |
| `/onchain/networks/solana/tokens/{mint}/info` | Mint and freeze authority, developer holding, GT score, holder count |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Top 10 concentration with the pool itself removed |
| `/onchain/networks/solana/tokens/{mint}/pools` | The pool to trade and its depth |
| `/onchain/simple/networks/solana/token_price/{mint}` | Reference price for the route quote gap in bps |
| `/onchain/networks/solana/pools/{pool}/trades` | Finds the signature and same-second peer trades for grading |
| `/onchain/networks/solana/pools/{pool}/ohlcv/second` (and `minute`) | The 1-second candle reference, and the desk chart (`1m` to `1h`) |
| `/onchain/search/pools` | Token search on the desk, merged with Definitive Flash search |
| `/onchain/networks/solana/tokens/{mint}/top_traders` | The cohort study, wallet rank, and exit seller timelines on `/study` |
| `/onchain/networks/solana/pools?page=` | Builds the study cohort in launch order |

"Data by CoinGecko API" is shown on every screen and on every share card.

## How Solana is used

- **Transactions:** market and limit swaps are built server side (Definitive Flash, with Jupiter as the
  second route) and signed in the user's own wallet through Wallet Standard: Phantom, Solflare, Backpack,
  or OKX.
- **Token accounts:** exact-amount SPL approvals for Flash, plus a scanner that finds old delegations and
  revokes them.
- **Reads:** SOL, SPL, and Token-2022 balances over Solana RPC for the portfolio, and transaction lookups
  for grading and wallet auditing.
- **Safety in front of the button:** per-trade cap, daily cap, max slippage, and a kill switch configured via
  environment variables.

## Run it

Node 20 or newer.

```bash
npm install
cp .env.example .env          # add CG_API_KEY (Analyst). Leave FLASH_SUBMIT_ENABLED=false for paper mode
node scripts/collect.mjs 80 4 # optional: builds data/study.json for the study lab
npm run build && npm start    # http://127.0.0.1:3200
npm test                      # audit, botfilter, gate, proof-fills, and rpc-rank tests
```

The gate, tape, grader, wallet audit, and paper desk need only `CG_API_KEY`. Live order submission
additionally needs `FLASH_API_KEY` and `FLASH_SUBMIT_ENABLED=true`.

## Demo video

A narrated walkthrough of the live app, 1 minute 7 seconds, 1080p, broadcast-mastered audio (`-16 LUFS`), and fast-start web streaming. Extruded subtitles follow the voice. The camera sits on a slight angle, then straightens and zooms into the control that is clicked: the Trade button, the unlocked buy, the one-second grade, and the autopsy card. It opens on the 3D monolith, then the real desk.

Live video: https://corvoflash.xyz/demo/corvoflash-demo.mp4

### Placing a gated mainnet fill

`scripts/clean-fill.cjs` is the runner used to produce the proof fills. It quotes through Jupiter, signs
with a local keypair, sends, then reports the signature to the desk so the receipt is verified on chain
and the fill is graded against its own second.

```bash
SOLANA_KEYPAIR=<base58 or JSON array> node scripts/clean-fill.cjs \
  --mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 --usd 12 --side buy --symbol BONK
```

Add `--dry` to quote, build and sign without sending.

### Guard suite

The repository ships the HTTP guard suite used during the build:

```bash
BASE=http://localhost:3000 node tests/guard-tests.mjs
```

It covers cross-site write refusal, forged and foreign receipt handling, real-signer confirmation,
rate-limit spoof resistance, JSON 404s, legacy redirects, cache headers, and the Telegram fail-closed
paths. All checks pass against a production build.

## Screenshots

Captured from https://corvoflash.xyz on 7 Dec 2026.

| Live tape and gate | Trade desk |
| --- | --- |
| ![Live tape and gate](docs/screenshots/1-home-live-gate.png) | ![Trade desk](docs/screenshots/2-trade-desk.png) |

| Real fill, graded | Desk on a phone | Pool autopsy |
| --- | --- | --- |
| ![Graded fill](docs/screenshots/3-graded-real-fill.png) | ![Mobile desk](docs/screenshots/4-trade-mobile.png) | ![Pool autopsy](docs/screenshots/5-pool-autopsy.png) |

## License

MIT. Market data provided by [CoinGecko](https://www.coingecko.com/en/api).
