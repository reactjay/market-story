<p align="center">
  <img src="public/favicon.svg" width="64" alt="" />
</p>

<h1 align="center">MARKET <em>Story</em></h1>

<p align="center"><b>Turn crypto market data into interactive stories.</b><br/>
Pick a question about Solana’s markets. Market Story pulls the numbers from CoinGecko live, runs the analysis and writes the report.</p>

<p align="center">
  <a href="https://market-story.vercel.app"><b>Live app → market-story.vercel.app</b></a>
</p>

![Market Story front page](docs/screenshots/01-home.png)

Built for **Long Tail: Analytics, Data & Media with CoinGecko Data** (CoinGecko × Superteam, December 2026). Built during the hackathon.

---

## What it does

Market Story is a **Story Generator**: you pick a topic, and it writes a data-journalism piece from live data, in the style of a financial newspaper. Each story has:

- **A written research report**: headline, standfirst, lead and section text.
- **Interactive charts** (SVG, hover tooltips): bars, lines, histograms, scatters and waffles.
- **Historical comparisons** against SOL, the tokenized S&P 500, or a token's own peak.
- **Key observations**, each linked to the figure that supports it.
- **Shareable graphics**: a 1200×675 PNG card (paper or ink theme), an X post, a link, and an iframe embed that stays live.
- **Motion video export.** Any story can be exported as a 16.5-second animated MP4 in 16:9, 1:1 or 9:16 format, in paper or ink theme. It plays the headline and key figure, an animated chart, the observations and the source. It renders in the browser in a few seconds (WebCodecs H.264 into an MP4 container; browsers without WebCodecs record in real time instead), and every frame is drawn from the story's computed data.
- **The data and the method.** Every story ends with its methodology, its limits, the list of CoinGecko endpoints it called (and how many times), and the full data table, sortable and downloadable as CSV.

### Nothing is invented

Stories are written **by rules, not by a language model**. Every sentence comes from a template filled with a computed number, and every computed number is underlined in the text. If the data can't support a sentence, the generator leaves it out. The wording follows the data; for example, it says "effectively none" rather than printing "0.0%", and "fewer than one in a hundred" rather than "1 in 157". Data glitches are handled in the open: a one-day spike in CoinGecko's market-cap history is replaced by the median of the surrounding week, and the methodology says so.

## The six stories

| # | Story | Question | Built from |
|---|-------|----------|------------|
| 01 | **Launchpad Survival Study** | How did Solana tokens perform after launch? | Every pool from sample launch hours on 8 launchpads (pump.fun, Raydium LaunchLab, LetsBonk, Meteora DBC, Bags, Moonshot, Boop, Heaven), followed to today. A census corrected for CoinGecko's index, plus a survival curve at 1, 3, 7, 14 and 30 days. |
| 02 | **The Meme Cycle** | The rise and fall of Solana meme coins | Top 50/100/250 Solana meme coins: distance from all-time high, when the peaks happened, and a top-10 index against SOL. |
| 03 | **Narrative Rotation** | Which Solana narratives attracted the most money? | 13 sector baskets (AI, DePIN, RWA, DeFi, memes, tokenized stocks…) built from Solana-ecosystem tokens only: market cap flow, volume share and acceleration. |
| 04 | **Tokenized Equities** | How are tokenized stocks on Solana performing against traditional markets? | xStocks against the tokenized S&P 500 and Nasdaq-100, the share of price movement that happens while Wall Street is closed, and onchain liquidity on Solana DEXs. |
| 05 | **Stress Test** | Which Solana tokens survived the last major correction? | Finds SOL's deepest drawdown of the past year, then measures how hard each large Solana token fell and whether it has recovered. |
| 06 | **Portfolio Story** | What story does your Solana wallet tell? | Connect a wallet or paste an address. It reads holdings onchain and writes the wallet's month: performance against SOL, concentration, and how much it could sell given pool liquidity. |

Each story has controls (time window, universe size, launch age) and regenerates on demand. URLs are shareable, for example `/#/story/launches?age=7` or `/#/story/memes?top=250`.

![A generated story](docs/screenshots/02-story.png)

| Figure with key | Survival curve (log scale) |
|---|---|
| ![Waffle chart](docs/screenshots/03-figure.png) | ![Survival curve](docs/screenshots/04-curve.png) |

![Share card](docs/screenshots/06-share.png)

## How the CoinGecko API is used

All market and onchain data comes from the **CoinGecko API**, through a server-side proxy (`api/cg.ts`). The API key never reaches the browser. The proxy only allows the endpoints below (`api/_lib/coingecko.ts`). Each response is cached in memory and at Vercel's CDN for that endpoint's TTL, so a popular story costs CoinGecko one set of calls, not one per reader.

| Endpoint | Used for |
|---|---|
| `/onchain/pools/megafilter` | Launchpad census: every Solana pool created in a given hour, by launchpad DEX (`pump-fun`, `raydium-launchlab`, `letsbonk-fun`, `meteora-dbc`, `bags-fm`, `moonshot`, `boop-fun`, `heaven`). |
| `/onchain/networks/solana/tokens/multi/{addresses}` | Liquidity, 24h volume, FDV and launchpad graduation status for up to 30 tokens per call. |
| `/onchain/networks/solana/pools/{address}/ohlcv/day` | Price history for wallet tokens that aren't listed on CoinGecko. |
| `/coins/markets` (with `category=`) | Meme coins, Solana ecosystem, xStocks, and sector baskets: market cap, ATH, ATH date, returns. |
| `/coins/{id}/market_chart` | Daily and hourly history: SOL, the meme index, sector baskets, xStocks, and the correction window. |
| `/coins/{id}` | Solana mint addresses for tokenized stocks (`platforms.solana`). |

Every story lists the endpoints it actually called in its **Sources** section, with call counts. That list is the browser's own request log, not hand-written text.

**Attribution:** "Data provided by CoinGecko" appears on every story, figure caption, share card and embed, and in the footer.

## How Solana is used

- **Onchain data is the subject.** The launchpad study, tokenized-stock liquidity and wallet stories all use CoinGecko's Solana onchain (GeckoTerminal) data: pools, DEXs, liquidity, graduation.
- **Wallet connection.** The Portfolio Story connects Phantom, Solflare or Backpack (or takes a pasted address) and reads holdings directly from **Solana mainnet RPC**: `getBalance` and `getTokenAccountsByOwner` for both SPL Token and Token-2022 programs (`api/holdings.ts`). The wallet's tokens are then priced and their liquidity checked through CoinGecko's Solana token endpoints.
- **Solana-only universes.** Sector baskets, the stress test and the meme study only include tokens in CoinGecko's Solana categories, so each story is about Solana, not crypto in general.

## Run it locally

```bash
git clone https://github.com/reactjay/market-story.git
cd market-story
npm install
cp .env.example .env   # then add your CoinGecko API key
npm run dev            # http://localhost:5173
```

`.env.example`:

```bash
COINGECKO_API_KEY=        # server-side only
COINGECKO_PLAN=pro        # "pro" for Analyst/Pro keys, "demo" for free Demo keys
SOLANA_RPC_URL=           # optional, defaults to public mainnet RPC
```

The Vite dev server runs the same `api/*` handlers as Vercel, so local and production behave the same.

Other commands:

```bash
npm test                          # unit tests for the statistics and wording rules
npm run build                     # type-check and production build
npx tsx scripts/try.ts launches   # generate a story in the terminal and print its text
```

### Deploy

Import the repo into Vercel and set `COINGECKO_API_KEY` and `COINGECKO_PLAN` as environment variables. No other setup is needed.

## Architecture

```
src/stories/*.ts      one generator per topic: fetch → compute → write (pure functions of the data)
src/lib/stats.ts      quantiles, drawdowns, series alignment, glitch filter
src/lib/nlg.ts        number-to-words rules (percentages, "one in N", lists, dates)
src/lib/cg.ts         browser client: de-duplication, bounded concurrency, retries, source ledger
src/components/       StoryView, SVG charts, data table + CSV, share card (html-to-image), logo
src/video/reel.ts     motion version of a story: frame-deterministic canvas renderer (4 scenes, every chart type)
src/video/export.ts   MP4 export: WebCodecs H.264 + mp4-muxer, MediaRecorder fallback
api/cg.ts             CoinGecko proxy: endpoint allowlist, key injection, CDN caching
api/holdings.ts       Solana RPC wallet reader
```

**Stack:** Vite, React 19, TypeScript, d3-scale/d3-shape for chart maths, Motion for animation, html-to-image for share cards, WebCodecs and mp4-muxer for video export, and Vercel serverless functions.

**Design:** an editorial paper-and-ink system (Instrument Serif, Bricolage Grotesque, Fragment Mono, with signal orange `#e2471a`), a newspaper masthead, drop caps, numbered figures and a dark "ink" theme.

## Method notes and limits

Each story prints its own method and caveats. The important ones:

- **Launch census:** CoinGecko's pool index drops pools that stop trading. For older launch hours, the number of launches is estimated from today's launch rate per launchpad (measured from fresh hours, where every pool is still listed). Launches missing from the index are counted as "gone".
- **Sector baskets** are top-N Solana tokens per CoinGecko category. Members need price history covering at least 80% of the window.
- **Tokenized stocks** trade around the clock while their underlying markets don't. The off-hours share compares absolute hourly moves in and out of NYSE hours (DST-aware).
- **Wallet "sellable"** value caps each position at 2% of its token's total pool liquidity, as a rough estimate of what could exit without moving the price.

Not financial advice.

## License

MIT
