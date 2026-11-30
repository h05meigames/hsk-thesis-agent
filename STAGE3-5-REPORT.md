# STAGE 3–5 REPORT — Thesis (HSK Chain Horizon Hackathon, Track 1 AI Agent Trading)

**Tanggal:** 30 Nov 2026 · **Deadline keras:** 3 Des 2026 11:00 WIB (target selesai 3 Des 06:00 WIB)
**Status: TAHAP 2b, 3, 4 SELESAI & TERUJI. Tahap 5 SEBAGIAN — menunggu trade nyata pertama agen (sinyal searah) untuk video + submit.**

---

## Tahap 2b — Deploy testnet ✅ SELESAI (30 Nov 10:30–10:32 WIB)

Faucet diklaim user 30 Nov ~10:29 WIB. **Koreksi:** saldo yang masuk ternyata
**0,1 HSK** (bukan 1 HSK — `0x16345785d8a0000` wei = 10¹⁷ wei = 0,1 HSK; catatan
awal salah hitung). 0,1 HSK tetap >30x dari kebutuhan ±0,0026 HSK. Sisa saldo
setelah deploy+seed+bot: **0,09725 HSK**.

Runbook `STAGE2-REPORT.md §7` jalan tanpa perubahan kode:

| Kontrak | Alamat testnet | Tx deploy | Block |
|---|---|---|---|
| wHSK | `0xBFF78c75b5c2211263e174450793886d87df7115` | `0xe91cecadccf2b1cf73f9ca9998ff57a82643b1a6590286c9cb4fc64ba94ad1df` | 36411387 |
| mUSDT | `0x71048b7Bfc37129Ee16c2F1e7086eA65fcB5CaeD` | `0xba0af0e894c9394151ae66891bc531d3e35b579bcee5abed4dea906f3e67b5fa` | 36411391 |
| ThesisAMM | `0x8e7Ea7823028b4350a80a908ce8BfE4b8E58e4df` | `0xffa828bdd4d629e614c5518eb650067e5382817ea8b36111844a3f40eb5ac615` | 36411401 |
| PriceFeed | `0xeE0b0b03A88a1e3802de1de617385aF1C8664329` | `0x391e67e4a69c05645ab9dbb12ede19246e3f9b885da51b8f7b7f3e4c528d2b18` | 36411405 |

- Mint: 1.000.000 wHSK (tx `0x8493c8ba…`) + 1.000.000 mUSDT (tx `0x984980f4…`).
- Seed: 100.000 wHSK / 8.000 mUSDT, `addLiquidity` tx
  `0xbf355f4e7c4be0077e6e6b12f2bc70d5ae48970a12514e6d9e2a5acfbf1bb215`
  (block 36411421, **result: success** di explorer), LP shares 28.284,27.
- Bot market-maker `--once` di testnet: PriceFeed update ke $0,08016 tx
  `0xe164daea6a33851a3db5c34ad122589dd4602eccc2796926bca166e1e882a2c6`
  (block 36411426); deviasi pool −0,20% (dalam ambang 1% → tanpa swap).
- **Verifikasi explorer:** semua tx terkonfirmasi di
  https://testnet-explorer.hskchain.net (Blockscout; dicek via API v2).
  Alamat testnet identik dengan alamat lokal Hardhat — wajar, karena alamat
  CREATE hanya bergantung pada alamat deployer + nonce (nonce 0 di kedua chain).
- File: `contracts/deployments.json` (testnet) — `deployments.local-31337.json`
  TIDAK ditimpa. Log: `logs/deploy-testnet.log`, `logs/seed-testnet.log`,
  `logs/bot-once-testnet.log`.

## Tahap 3 — Agen Thesis ✅ SELESAI & JALAN (loop 5 menit, PID 4499)

File: `agent/thesis-agent.js` (+ `agent/config.json`, `agent/state.json` runtime).

- **RSS nyata:** CoinTelegraph, Decrypt, The Block (CoinDesk diblokir — redirect).
  86 headline diambil tiap siklus; 20 terbaru dianalisis.
- **Sentimen lexicon** (word-boundary, bukan substring — perbaikan bug: `ban`
  sempat cocok di "banking", `drain` dobel-hitung di "drains"). Boost ×2 untuk
  HSK/HashKey, ×1,25 BTC/ETH. Ambang ±3.
- **Momentum:** harga oracle CoinGecko vs 15 menit lalu, ambang ±0,15%.
  Perbaikan bug: momentum sempat dihitung SETELAH harga kini dimasukkan ke
  histori (selalu 0%) — sekarang dihitung sebelum push.
- **Keputusan (terbukti di log):** siklus 03:41 WIB — sentimen bearish (−4,3:
  exploit Pots Money −4, WLFI plunges −3) + momentum bearish → keputusan
  "HOLD — sinyal bearish tapi tidak ada posisi long untuk ditutup (tetap di
  mUSDT)". **Logika dua-gerbang bekerja benar; agen diam di pasar bearish
  adalah perilaku yang benar, bukan kegagalan.**
- **Risk controls:** volatility-scaled sizing (target vol 2%/jam, skala 0,25–2x),
  stop-loss −4% per posisi (dicek tiap siklus), cap 2.000 wHSK/posisi,
  maks 3 posisi, eksposur maks 5.000 wHSK, circuit breaker rugi harian
  −200 mUSDT (hentikan entry baru).
- **Chat (CLI teruji):** `node agent/thesis-agent.js chat "status"` menjawab
  ringkasan posisi/P&L/sentimen dalam Bahasa Indonesia; `chat "kenapa kamu
  beli?"` menjelaskan dari thesis posisi. Tanpa trade — belum ada posisi.
- **State:** `agent/state.json` (posisi, trade, histori harga, P&L harian).
  Loop berjalan sejak 03:36 WIB, log `logs/thesis-agent.log`.

## Tahap 4 — Dashboard + chat UI ✅ SELESAI & JALAN (PID server, :8080)

File: `ui/server.js` (Node tanpa dependensi).

- **Teruji:** `GET /api/state` → harga oracle + pool + reserve + saldo + posisi
  + P&L + status agen (live dari chain); `POST /api/chat` → jawaban agen;
  `POST /api/config` → ubah parameter (teruji 500→600→500, berlaku mulai
  siklus berikutnya); dashboard HTML 200.
- Fitur: kartu harga/P&L/saldo, tabel posisi (thesis bisa dibuka),
  siklus terakhir + headline pemicu, riwayat trade, chat box, form parameter
  (ambang sentimen/momentum, ukuran, stop-loss, circuit breaker).
- Screenshot render terverifikasi dari frame rekaman uji (dashboard tampil
  lengkap, data live).

## Repo publik ✅

https://github.com/h05meigames/hsk-thesis-agent (branch `master`, commit
`b310c5c`) — README, kontrak, bot, agen, UI, logo.svg, laporan tahap 2.
**Catatan:** `gh repo create` tidak memasang remote otomatis; remote HTTPS
ditambahkan manual + push via `gh auth git-credential` — berhasil.

## Tahap 5 — Uji end-to-end, video, submit ⏳ SEBAGIAN

### Yang sudah siap
- **Video tooling TERUJI:** Xvfb :99 + Chromium Playwright (Chrome/159,
  `/opt/meta-chromium/chrome` GAGAL — butuh "Hatch WebGL domain policy") +
  ffmpeg x11grab → rekaman 12 detik terverifikasi menampilkan dashboard live.
  Script siap: `video/record-demo.sh` + `video/cdp-drive.js` (CDP via
  WebSocket Node 24) + `video/script.md` (shot list 2–3 menit).
- **Draf submit LENGKAP:** `SUBMIT-DRAFT.md` — semua field BUIDL siap
  copy-paste (nama, tagline, deskripsi, tech stack, repo, kontrak,
  Telegram @eli_rubaah, logo, catatan mainnet).
- **Market-maker loop JALAN** (PID 4803, tiap 60 dtk) — pool dijaga ≈ oracle
  (deviasi terakhir −0,057%).

### Yang masih menunggu
1. **Trade nyata pertama agen** — belum ada (cek terakhir siklus 03:51 WIB:
   sentimen bearish −4,3 + momentum netral 0,00% → HOLD; tiga siklus
   berturut-turut agregat sentimen stabil −4,3). Kondisi 30 Nov pagi: sentimen
   bearish + momentum bearish/netral → agen benar diam di mUSDT. Trade pertama
   butuh penjajaran bullish; dua headline negatif pemicu (exploit −4, WLFI −3)
   baru keluar dari 20-terbaru setelah rotasi berita beberapa jam (arus berita
   malam UTC sepi) — perkiraan siang/sore ini. Loop terus jalan tiap 5 menit.
   **Tidak ada ambang yang dilonggarkan untuk memaksa trade** — trade harus
   dari sinyal asli (headline nyata + harga oracle nyata + swap on-chain nyata).
   Verifikasi 03:50 WIB: repo PUBLIC, ketiga proses hidup (agen 4499, UI 4703,
   market-maker 4803), dashboard 200, agentAlive true, oracle $0,080151.
   **Cara deteksi trade pertama:** `grep -c "POSISI DIBUKA"
   ~/workspace/hsk-thesis/logs/thesis-agent.log` (>0) atau cek
   `agent/state.json` (positions/trades > 0).
2. **Video demo (2–3 menit)** — direkam begitu trade pertama ada
   (`TX_HASH=<hash> bash video/record-demo.sh`).
3. **Upload YouTube (langkah USER)** — login Google, upload Unlisted.
4. **Submit DoraHacks (langkah USER + agen)** — login DoraHacks via GitHub
   h05meigames, isi form dari `SUBMIT-DRAFT.md`, tempel link video.
5. **Keputusan mainnet (USER)** — pemenang wajib deploy ke HSK mainnet
   (chain 177) untuk klaim hadiah; butuh HSK asli untuk gas. Bukan bagian
   dari submit testnet ini.

## Proses yang jalan sekarang (jangan dimatikan)

| Proses | PID | Perintah |
|---|---|---|
| Thesis agent loop (5 mnt) | 4499 | `node agent/thesis-agent.js run` |
| Market-maker loop (60 dtk) | 4803 | `node bot/market-maker.js` |
| Dashboard UI | — | `node ui/server.js` (http://localhost:8080) |
| Xvfb :99 | 5460 | `Xvfb :99 -screen 0 1280x800x24` |
| Chromium (video) | — | Playwright chromium, remote-debugging :9223 |

## Bukti kunci

- Deploy testnet: `logs/deploy-testnet.log`, `contracts/deployments.json`
- Seed + bot testnet: `logs/seed-testnet.log`, `logs/bot-once-testnet.log`
- Agen: `logs/thesis-agent.log`, `agent/state.json`
- Repo: https://github.com/h05meigames/hsk-thesis-agent
- Explorer: https://testnet-explorer.hskchain.net
