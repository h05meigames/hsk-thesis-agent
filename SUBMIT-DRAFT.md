# DRAFT BUIDL — Thesis (DoraHacks Submit, Track 1 AI Agent Trading)

> Siap copy-paste ke form "Create new BUIDL" di
> https://dorahacks.io/hackathon/hskchainseoul/detail → "Submit BUIDL".
> ⚠️ SEBELUM klik submit final: buka form, salin SEMUA pertanyaan khusus organizer
> (jika ada) dan cek verbatim — jawaban pertanyaan khusus bisa terkunci permanen
> (one-shot lock) di beberapa event DoraHacks. Isi draf ini dulu, baru submit.
> Target submit: **2 Des 2026** (BUIDL bisa diedit sampai deadline 3 Des 11:00 WIB).

## Akun & langkah user (tidak bisa diwakilkan)
1. Login DoraHacks via **GitHub h05meigames** (akun sudah ada dari kompetisi Delphi
   DoraHacks sebelumnya — pakai akun itu, jangan buat akun kedua).
2. Upload video demo ke **YouTube (login Google)** sebagai Unlisted → tempel link di bawah.
3. Logo: coba unggah `logo.svg` (di repo); kalau gagal, pakai logo bawaan DoraHacks.

## Field form

- **Project name:** Thesis
- **Tagline:** Narrative + momentum trading agent that only trades when headlines and price agree — every position carries its thesis.
- **Telegram (kontak tim):** @eli_rubaah
- **Track:** Track 1 — AI Agent Trading
- **GitHub repo (publik):** https://github.com/h05meigames/hsk-thesis-agent
- **Demo video (YouTube):** *(isi setelah upload — file video di `video/thesis-demo.mp4`)*
- **Live demo link:** Dashboard berjalan lokal (http://localhost:8080) — demo live
  ditunjukkan di video; repo berisi instruksi menjalankan sendiri.
- **Logo:** `logo.svg` di repo (fallback: logo bawaan DoraHacks)

## Deskripsi lengkap (what it does)

**Thesis** is a chat-first AI trading agent on HSK Chain testnet. It reads real
crypto headlines from live RSS feeds (CoinTelegraph, Decrypt, The Block), scores
their sentiment with a transparent lexicon, and checks HSK price momentum from a
live CoinGecko oracle. It trades **only when sentiment and momentum agree** —
bullish + bullish opens a long, bearish + bearish closes all longs, anything else
means hold, with the reasoning logged every cycle.

Every position carries its thesis: the triggering headlines, the sentiment score,
and the momentum at entry. Ask the agent "kenapa kamu beli?" in the chat UI and
it answers from that position's own thesis — no black box.

P&L is real, not circular: the agent trades on its own constant-product AMM
(ThesisAMM, wHSK/mUSDT, 0.3% fee) seeded with real liquidity and kept near the
oracle price by a market-maker bot, so the pool price tracks the market instead
of being set by the agent.

## How it works (how it's built)

- **Contracts (Solidity, from scratch):** `ThesisAMM` (x·y=k, 0.3% fee),
  `PriceFeed` (oracle price on-chain, owner-only updates), `MockERC20` wHSK/mUSDT
  (testnet play tokens with public mint).
- **Market-maker bot (Node.js + ethers v6):** pulls live HSK price from CoinGecko,
  updates PriceFeed, rebalances the pool toward oracle when deviation > 1%.
- **Thesis agent (Node.js):** RSS → lexicon sentiment → momentum gate → autonomous
  on-chain execution, with volatility-scaled sizing, per-position stop-loss
  (−4%), max position/exposure caps, and a daily-loss circuit breaker
  (−200 mUSDT halts new entries).
- **Dashboard + chat (zero-dependency Node server):** positions and P&L real-time,
  trade history with tx hashes, chat that explains each position's thesis, and
  tunable parameters (sentiment/momentum thresholds, size, stop-loss) applied
  from the next cycle.
- **Testnet:** HSK Chain testnet, chain 133, RPC https://testnet.hsk.xyz,
  explorer https://testnet-explorer.hskchain.net.

## Tech stack

Solidity 0.8 · ethers.js v6 · Node.js 24 · Hardhat (local testing only) ·
CoinGecko free API · RSS (CoinTelegraph, Decrypt, The Block) · vanilla HTML/CSS/JS dashboard

## Kontrak live (HSK testnet, chain 133)

| Contract | Address |
|---|---|
| wHSK | `0xBFF78c75b5c2211263e174450793886d87df7115` |
| mUSDT | `0x71048b7Bfc37129Ee16c2F1e7086eA65fcB5CaeD` |
| ThesisAMM | `0x8e7Ea7823028b4350a80a908ce8BfE4b8E58e4df` |
| PriceFeed | `0xeE0b0b03A88a1e3802de1de617385aF1C8664329` |

Seed: 100,000 wHSK / 8,000 mUSDT, tx
`0xbf355f4e7c4be0077e6e6b12f2bc70d5ae48970a12514e6d9e2a5acfbf1bb215`.

## Social links

- GitHub: https://github.com/h05meigames
- Telegram: @eli_rubaah

## Catatan mainnet (syarat klaim hadiah)

Event mensyaratkan pemenang deploy ke **HSK mainnet** (chain 177) untuk klaim
hadiah. Mainnet deploy butuh HSK asli untuk gas + keputusan user — disiapkan
terpisah setelah submit testnet, bukan bagian dari BUIDL ini.
