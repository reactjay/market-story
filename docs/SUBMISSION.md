# Superteam Earn submission: Long Tail: Analytics, Data & Media

**Live app:** https://market-story.vercel.app
**Repo:** https://github.com/reactjay/market-story
**Demo video (≤ 3 min):** `promo/out/market-story-demo.mp4` (1:46, voice-over). Post it on X, then paste the post link here and in the form.
**Tweet:** _add link after posting (tag @coingecko_api and @superteam)_
**Team X handle:** @jayonnchain

## Project pitch
Market Story turns crypto market data into interactive, newspaper-quality stories. Pick a question, such as "How did Solana tokens perform after launch?", and the Story Generator pulls CoinGecko data live and writes the report: headline, research text, interactive charts, comparisons, key observations and a shareable graphic. Nothing is invented. Stories are written by rules from computed numbers, never by a language model. Every number is underlined, and every story ends with its methodology, limits, the exact CoinGecko endpoints it called, and the full data table as CSV. The first story found that 99.9% of Solana tokens launched a week ago have already stopped trading.

## How CoinGecko is used
CoinGecko is the only data source. The onchain megafilter runs an hour-by-hour census of every pool on 8 Solana launchpads. tokens/multi gives liquidity, volume and graduation. Pool OHLCV prices wallet tokens. coins/markets by category covers meme coins, the Solana ecosystem and xStocks. market_chart provides history for indexes, baskets, stocks against the S&P 500 token, and the correction window. Every call goes through a server-side proxy with an endpoint allowlist and CDN caching, and each story prints the endpoints it used.

## How Solana is used
Every story is about Solana markets and uses Solana onchain data: launchpads, DEX pools, liquidity, and tokenized stocks' onchain liquidity. The Portfolio Story connects a Solana wallet (Phantom, Solflare or Backpack) or takes an address, reads holdings directly from Solana mainnet RPC (SPL Token and Token-2022), and writes that wallet's story.

## Demo script (about 2:30)
1. 0:00 Front page: "Every market has a story. We write it from the data." Show the six questions.
2. 0:15 Generate the Launchpad Survival Study. The live press room shows the CoinGecko call counter and the steps.
3. 0:40 The story: headline, underlined numbers, waffle of 3,900 launches, launchpad bars, log survival curve.
4. 1:15 Scroll to Methodology, Sources (endpoints and call counts) and the data table. Download the CSV.
5. 1:35 Share graphic: switch chart and paper/ink theme, download the PNG, copy the embed code.
6. 1:55 Tokenized Equities: 5 of 12 xStocks beat the S&P 500; most movement happens while Wall Street is closed.
7. 2:15 Portfolio Story: connect a wallet. Its month against SOL and how much is actually sellable.
8. 2:30 End on the logo and market-story.vercel.app, "Data by CoinGecko".
