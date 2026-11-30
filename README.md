# Thesis — Narrative + Momentum Trading Agent on HSK Chain

> **HSK Chain Horizon Hackathon · Seoul — Track 1: AI Agent Trading**
> A chat-first trading agent that reads real crypto headlines, scores their sentiment,
> checks oracle momentum, and only trades when **both agree**. Every position carries
> its thesis — ask the agent *"kenapa kamu beli?"* and it answers from the position's
> own thesis.

![Thesis logo](logo.svg)

- **Demo video:** *(link YouTube menyusul setelah upload — lihat `video/`)*
- **Live contracts (HSK testnet, chain 133):** [explorer](https://testnet-explorer.hskchain.net)
- **Dashboard:** runs locally — `node ui/server.js` → http://localhost:8080

## Why this is different

Most hackathon trading bots trade on price alone, or on a self-made market where
P&L is circular. Thesis is built so its P&L is **real**:

1. **Own venue, honest prices.** A constant-product AMM (`ThesisAMM`) seeded with
   real liquidity, rebalanced toward a real oracle price by a market-maker bot that
   pulls the live HSK price from CoinGecko. The pool price tracks the market —
   it is not set by the agent itself.
2. **Real news, real sentiment.** Headlines come from live RSS feeds
   (CoinTelegraph, Decrypt, The Block) and are scored with a transparent lexicon.
   No mock headlines, no hardcoded signals.
3. **Two-gate decisions.** A trade happens only when headline sentiment **and**
   oracle momentum point the same way. Mixed signals = no trade, logged with reasons.
4. **Explainable.** Every position stores its thesis (triggering headlines, sentiment
   score, momentum at entry). The chat interface answers from that thesis.
5. **Risk controls, not vibes.** Volatility-scaled sizing, per-position stop-loss,
   max position / exposure caps, and a daily-loss circuit breaker.

## Architecture

```
RSS feeds (CoinTelegraph / Decrypt / The Block)
        │  lexicon sentiment (aggregate score)
        ▼
Thesis agent ──► momentum (CoinGecko HSK oracle vs PriceFeed on-chain)
        │  trade only if sentiment AND momentum agree
        ▼
ThesisAMM (wHSK / mUSDT, fee 0.3%)  ◄── market-maker bot keeps pool ≈ oracle
        │
        ▼
Dashboard + chat UI (positions, P&L real-time, tunable parameters)
```

## Contracts (HSK testnet, chain 133)

| Contract | Address | Deploy tx |
|---|---|---|
| wHSK (MockERC20) | `0xBFF78c75b5c2211263e174450793886d87df7115` | `0xe91cecadccf2b1cf73f9ca9998ff57a82643b1a6590286c9cb4fc64ba94ad1df` |
| mUSDT (MockERC20) | `0x71048b7Bfc37129Ee16c2F1e7086eA65fcB5CaeD` | `0xba0af0e894c9394151ae66891bc531d3e35b579bcee5abed4dea906f3e67b5fa` |
| ThesisAMM | `0x8e7Ea7823028b4350a80a908ce8BfE4b8E58e4df` | `0xffa828bdd4d629e614c5518eb650067e5382817ea8b36111844a3f40eb5ac615` |
| PriceFeed | `0xeE0b0b03A88a1e3802de1de617385aF1C8664329` | `0x391e67e4a69c05645ab9dbb12ede19246e3f9b885da51b8f7b7f3e4c528d2b18` |

Seed: 100,000 wHSK / 8,000 mUSDT — `addLiquidity`
tx `0xbf355f4e7c4be0077e6e6b12f2bc70d5ae48970a12514e6d9e2a5acfbf1bb215`
(block 36411421). Deployer wallet: `0xb17EA6c92F8D1b9Af4Dbe45d0c583f3770Ed0cf9`.

Verify any tx at `https://testnet-explorer.hskchain.net/tx/<hash>`.

## How the agent decides

Each cycle (default 5 min):

1. **Sentiment** — fetch the 20 most recent headlines, score each with the lexicon
   (e.g. `surge` +2, `exploit` −2, `record low` −1; ×2 boost for HSK/HashKey
   mentions). Aggregate ≥ +3 = bullish, ≤ −3 = bearish.
2. **Momentum** — HSK oracle price now vs 15 min ago. ≥ +0.15% = bullish,
   ≤ −0.15% = bearish.
3. **Trade** — bullish + bullish → buy wHSK (open long, size scaled by realized
   volatility). Bearish + bearish → close all longs. Anything else → hold.
4. **Always** — check stop-loss on every open position (−4% from entry);
   enforce the daily-loss circuit breaker (−200 mUSDT realized/day halts new entries).

## Run it (testnet only — no real money)

```bash
# 0. Fund the wallet: claim 0.1 HSK at https://faucet.hsk.xyz (reCAPTCHA, 1x/24h)
#    Put the key in wallet.json (see scripts/create-wallet.js). NEVER commit it.
npm install
node scripts/compile.js
node scripts/deploy.js   # -> contracts/deployments.json
node scripts/seed.js     # 100,000 wHSK : 8,000 mUSDT
node bot/market-maker.js          # loop, keeps pool price near oracle
node agent/thesis-agent.js run    # trading loop (or: run --once for one cycle)

# Dashboard + chat UI
node ui/server.js                 # http://localhost:8080
# Chat from CLI:
node agent/thesis-agent.js chat "kenapa kamu beli?"
```

Parameters (`agent/config.json`, editable from the dashboard) include sentiment /
momentum thresholds, base size, stop-loss, position caps, and the circuit-breaker
limit. The agent re-reads config every cycle.

## Project layout

```
contracts/        MockERC20.sol, ThesisAMM.sol, PriceFeed.sol (+ compiled ABIs)
scripts/          compile / deploy / seed / create-wallet
bot/              market-maker.js — oracle-fed pool rebalancer
agent/            thesis-agent.js — sentiment + momentum trader, chat, risk controls
                  config.json — tunable parameters
                  state.json — positions, trades, price history (runtime)
ui/               server.js — dashboard + chat + parameter editor (no dependencies)
video/            demo video (mp4) + recording notes
```

## Status

- [x] Contracts written from scratch, compile clean, local Hardhat e2e passed
- [x] Deployed + seeded on HSK testnet, market-maker live
- [x] Thesis agent live (RSS → sentiment → momentum → on-chain execution)
- [x] Dashboard + chat UI live (local)
- [ ] End-to-end trade on testnet via agent signal (waiting for aligned signal)
- [ ] Demo video (2–3 min, real testnet trades)
- [ ] DoraHacks BUIDL submit (Track 1)

## Notes

- Testnet only. `wHSK`/`mUSDT` are mock ERC20s with public `mint()` — they are
  not real assets and have no value.
- The faucet gives 0.1 HSK per claim (24h cooldown) and requires a human-solved
  reCAPTCHA; deploy + seed + bot cost ~0.003 HSK total.
- Winners must deploy to HSK **mainnet** to claim a prize (per event rules) —
  mainnet deployment is a separate, post-submit step requiring real HSK for gas.
