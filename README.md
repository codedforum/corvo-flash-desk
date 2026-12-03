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

## Try it in 60 seconds, no wallet

1. Open https://corvoflash.xyz. The live tape lists the Solana pools CoinGecko's megafilter returns right
   now. Click any pool: the seven gate checks run against live CoinGecko data and end in **Buy unlocked**,
   **Size down** or **Buy locked**.
2. Press **Trade on the desk**. On `/trade`, tick **Demo Paper Mode** and buy. The whole flow runs with
   zero mainnet spend.
3. Open a real graded fill (below) to see the grader on a mainnet signature.

## Proof: real mainnet fills, graded

Both are small sells signed from the desk and routed by Jupiter. Each is graded against the pool the swap
actually touched, found from the transaction's own accounts.

| Token | Side | Pool | Result | Grade |
| --- | --- | --- | --- | --- |
| BLZE | sell | BLZE / bSOL (Meteora) | 60 bps worse than market | B |
| PENGU | sell | PENGU / SOL (PancakeSwap v3) | 16 bps better than market | A |

- BLZE: [graded](https://corvoflash.xyz/gate?pool=G9gb8MqiSaCJVASckYeK6hw8v4qfwX8ma2Mpywn2qas1&sig=2eYs6mEQ7iU899ERe2r956sCnHkYRyZ5REccsuR1naQzqtxT65oRoS7qjqN9qZiBWZn52nsXyT9njCCNJSH2LQmD),
  [transaction](https://orbmarkets.io/tx/2eYs6mEQ7iU899ERe2r956sCnHkYRyZ5REccsuR1naQzqtxT65oRoS7qjqN9qZiBWZn52nsXyT9njCCNJSH2LQmD)
- PENGU: [graded](https://corvoflash.xyz/gate?pool=4DRwovSL7X4gWN94CrZQrDvgY2ytdMveWDHQU6LEGWg3&sig=f9k3rSjNrezrJzGds32Zhz6unGYWPyGZFSKPs7DY91zJF6TDqbJEmxSF1g7QJDXD5LejnwhVYucrFWZJdPaz6h9),
  [transaction](https://orbmarkets.io/tx/f9k3rSjNrezrJzGds32Zhz6unGYWPyGZFSKPs7DY91zJF6TDqbJEmxSF1g7QJDXD5LejnwhVYucrFWZJdPaz6h9)

**How the grade is computed** (`lib/grade.mjs`): the reference is the average price of other wallets'
trades in the same second, or, when there are none, the close of the 1-second candle *before* the fill,
so a fill never benchmarks against itself. The cost is signed by side: a buy above the reference and a
sell below it are both positive (you did worse). A is 25 bps or better, B up to 75, C up to 150, D beyond.
If CoinGecko has no `second` candles for the pool, the grader falls back to `minute` and says so.

## The gate

Gate is our rule. Fields are CoinGecko. Every threshold comes from the environment, never from code.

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
server-side helper (`fetchCgJson` in `src/lib/gate-service.ts`) behind a shared in-memory cache, so the
tape costs the same two calls a minute however many people have it open.

| Endpoint | What it decides |
| --- | --- |
| `/onchain/pools/megafilter?networks=solana&checks=good_gt_score` | The live tape of candidate pools on the home page and the desk |
| `/onchain/networks/solana/tokens/{mint}/info` | Mint and freeze authority, developer holding, GT score, holder count |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Top 10 concentration with the pool itself removed |
| `/onchain/networks/solana/tokens/{mint}/pools` | The pool to trade and its depth |
| `/onchain/simple/networks/solana/token_price/{mint}` | Reference price for the route quote gap in bps |
| `/onchain/networks/solana/pools/{pool}/trades` | Finds the signature and same-second peer trades for grading |
| `/onchain/networks/solana/pools/{pool}/ohlcv/second` (and `minute`) | The 1-second candle reference, and the desk chart (1m to 1h) |
| `/onchain/search/pools` | Token search on the desk, merged with Definitive Flash search |
| `/onchain/networks/solana/tokens/{mint}/top_traders` | The cohort study on `/study`, `/wallet-rank` and `/autopsy` |
| `/onchain/networks/solana/pools?page=` | Builds the study cohort in launch order |

"Data by CoinGecko API" is shown on every screen and on every share card.

## How Solana is used

- **Transactions:** market and limit swaps are built server side (Definitive Flash, with Jupiter as the
  second route) and signed in the user's own wallet through Wallet Standard: Phantom, Solflare, Backpack
  or OKX.
- **Token accounts:** exact-amount SPL approvals for Flash, plus a scanner that finds old delegations and
  revokes them.
- **Reads:** SOL, SPL and Token-2022 balances over Solana RPC for the portfolio, and transaction lookups
  for grading.
- **Safety in front of the button:** per-trade cap, daily cap, max slippage and a kill switch, all from the
  environment.

## Built from 1 December 2026

This repository was started for the hackathon. New in it: the pre-trade gate and its tests, the
side-aware 1-second fill grader, the live megafilter tape and click-to-gate section on the home page, the
`/trade` desk (chart, routes, market and limit orders, approvals, portfolio, deposit, paper mode, share
cards), and the cohort study pages. Order routing uses the public Definitive Flash and Jupiter APIs.

## Run it

Node 20 or newer.

```bash
npm install
cp .env.example .env          # add CG_API_KEY (Analyst). Leave FLASH_SUBMIT_ENABLED=false to stay paper only
node scripts/collect.mjs 80 4 # optional: builds data/study.json for the study pages
npm run build && npm start    # http://127.0.0.1:3200
npm test                      # gate, grader and bot filter tests
```

The gate, tape, grader and paper desk need only `CG_API_KEY`. Live order submission additionally needs
`FLASH_API_KEY` and `FLASH_SUBMIT_ENABLED=true`. Without `data/study.json` the home page still shows the live
tape and gate, and the study pages explain how to build the file.

## Screenshots

| Live tape and gate | Trade desk |
| --- | --- |
| ![Live tape and gate](docs/screenshots/1-home-live-gate.png) | ![Trade desk](docs/screenshots/2-trade-desk.png) |

| Real fill, graded | Desk on a phone |
| --- | --- |
| ![Graded fill](docs/screenshots/3-graded-real-fill.png) | ![Mobile desk](docs/screenshots/4-trade-mobile.png) |

## License

MIT. Market data provided by [CoinGecko](https://www.coingecko.com/en/api).
