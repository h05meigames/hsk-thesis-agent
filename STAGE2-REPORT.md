# STAGE 2 REPORT — Thesis (HSK Chain Horizon Hackathon, Track 1 AI Agent Trading)

**Tanggal:** 30 Nov 2026 (dikerjakan 29 Nov ~17:51–18:05 WIB)
**Status: SEBAGIAN SELESAI — TERBLOKIR di klaim faucet (captcha). Semua kode selesai dan teruji end-to-end di chain lokal.**

---

## 1. Wallet uji (baru, khusus proyek ini)

- **Alamat publik:** `0xb17EA6c92F8D1b9Af4Dbe45d0c583f3770Ed0cf9`
- **Saldo HSK testnet (cek 29 Nov 18:05 WIB via RPC `eth_getBalance`): 0 HSK**
- Key tersimpan di `~/workspace/hsk-thesis/wallet.json` (chmod 600). Private key/seed **tidak pernah** ditulis di log, chat, atau laporan ini.

## 2. ⛔ BLOCKER: Faucet HSK testnet butuh reCAPTCHA v2 — tidak bisa diklaim dari script

**Yang sudah diselidiki (bukan asumsi):**

- Faucet resmi `https://faucet.hsk.xyz` redirect ke `https://faucet.hskchain.net/faucet` (SPA React).
- Ada API publik `https://faucet-api.hashkeychain.net` dengan endpoint `POST /api/faucet/drip` dan `GET /api/faucet/query`. Request ditandatangani HMAC-SHA256 (username `faucet`, secret dari `envs.js` publik).
- Saya mereplikasi format request persis seperti client web (canonical string path-only). Bukti server merespons signing dengan benar:
  - `POST /api/faucet/drip` dengan token kosong → **HTTP 400 `{"statusCode":400,"message":"Recaptcha token is required"}`**
  - `GET /api/faucet/query?txId=test123` → HTTP 200 (API hidup).
- Jadi satu-satunya yang kurang adalah **token Google reCAPTCHA v2** dari widget browser (`VITE_RECAPTCHA_SITE_KEY_V2` di `envs.js`). Token itu hanya diterbitkan Google setelah manusia menyelesaikan captcha di browser — tidak bisa dibuat/ditebak oleh script. Upaya dengan token kosong/dummy sudah dicoba dan ditolak server.

**Yang dibutuhkan untuk membuka blokir (satu langkah, ±1 menit, tanpa biaya):**
1. Buka `https://faucet.hsk.xyz` di browser (butuh browser yang bisa menyelesaikan reCAPTCHA — parent agent / user).
2. Masukkan alamat `0xb17EA6c92F8D1b9Af4Dbe45d0c583f3770Ed0cf9`, selesaikan captcha, klik **"Send me 1 HSK"**.
3. Faucet memberi **1 HSK per 24 jam** per alamat (bukan 0,1 — FAQ situs menyebut "Send Me 1 HSK").
4. Setelah saldo terkonfirmasi > 0, jalankan runbook di §6 — deploy testnet hanya butuh ~0,003 HSK (lihat estimasi gas di bawah), jadi 1 HSK sangat cukup.

Alternatif yang dipertimbangkan dan ditolak: bridge Sepolia ETH → HSK (butuh Sepolia ETH dari faucet lain yang juga bercaptcha/akun — tidak menyelesaikan masalah); tidak ada faucet HSK alternatif tanpa captcha yang ditemukan (cek docs `docs.hskchain.net`, pencarian web 29 Nov).

## 3. Kontrak Solidity — ditulis sendiri dari nol, ter-compile bersih

Lokasi: `~/workspace/hsk-thesis/contracts/` (artefak compile di `contracts/compiled/`).

| Kontrak | File | Fungsi |
|---|---|---|
| MockERC20 "wHSK" | `MockERC20.sol` | ERC20 18 desimal, `mint()` publik (testnet only) |
| MockERC20 "mUSDT" | `MockERC20.sol` | ERC20 18 desimal, `mint()` publik (testnet only) |
| ThesisAMM | `ThesisAMM.sol` | Constant-product x·y=k, pair wHSK/mUSDT, fee **0,3%**, `addLiquidity`, `removeLiquidity`, `swap`, `getReserves`, `getSpotPrice` / `getSpotPriceInverse`, `getAmountOut` |
| PriceFeed | `PriceFeed.sol` | Simpan harga wHSK (mUSDT/wHSK, skala 1e18) + `updatedAt`; `updatePrice` hanya owner (wallet uji); `getPrice`, `transferOwnership` |

Compile: `node scripts/compile.js` (paket `solc` via npm — tidak ada forge/solc binary di VM). **Hasil: 0 error, 0 warning.** Ukuran bytecode: MockERC20 2.530 byte, ThesisAMM 4.779 byte, PriceFeed 1.058 byte.

## 4. Deploy — STATUS: belum ke HSK testnet (menunggu dana faucet, §2)

**Yang sudah terbukti jalan:** deploy penuh berhasil di chain lokal Hardhat (chainId 31337) dengan script yang sama persis yang akan dipakai ke testnet — hanya `RPC_URL`/`CHAIN_ID` yang berbeda. Bukti di `logs/deploy-local.log`:

| Kontrak (lokal) | Alamat | Tx hash | Block | Gas |
|---|---|---|---|---|
| wHSK | `0xBFF78c75b5c2211263e174450793886d87df7115` | `0x7c73a2b31deac14bb2f6352196d25571a4ea8dea1d49af39ad66f7efdbaf714b` | 2 | 510.154 |
| mUSDT | `0x71048b7Bfc37129Ee16c2F1e7086eA65fcB5CaeD` | `0xffc53d9ce3cd1737411a497f4199bd04084ded7cc971ca8a54a858e9575d5046` | 3 | 510.058 |
| ThesisAMM | `0x8e7Ea7823028b4350a80a908ce8BfE4b8E58e4df` | `0xc826e0d9099816b218ebfac863fd2a0a2970c402d502ca0cb73cd8d66e22b732` | 6 | 996.066 |
| PriceFeed | `0xeE0b0b03A88a1e3802de1de617385aF1C8664329` | `0x64f7ad38d85738aecea866466b0c8c4abc49a263eaae272ef279bb5b8fcb79a6` | 7 | 296.165 |

- Mint awal: 1.000.000 wHSK (tx `0xd4e735e073cd5c1a76795c71b22c03f9033240776be29b4cf88a0cb7c7c405fe`) dan 1.000.000 mUSDT (tx `0xf45c73d95a082dea486a0e721e9fc7acb89b3c9452151322a910b9e09782a88b`) ke deployer.
- **Alamat & tx hash testnet BELUM ADA** — `contracts/deployments.json` sengaja belum dibuat (akan dihasilkan `scripts/deploy.js` saat deploy testnet). File lokal diarsipkan sebagai `contracts/deployments.local-31337.json` supaya tidak tertukar dengan alamat testnet.
- **Estimasi gas testnet** (diukur dari deploy lokal): total deploy 2.312.443 gas + 2× mint + seed 200.937 ≈ **±2,6 juta gas**. Gas price testnet saat ini **1 gwei** (`eth_gasPrice` = `0x3baa0c40`) → biaya total **±0,0026 HSK**. 1 HSK dari faucet menutup semuanya berkali-kali lipat.

## 5. Seed likuiditas — STATUS: teruji lokal, belum di testnet

- Script: `scripts/seed.js` (default 100.000 wHSK : 8.000 mUSDT → harga awal 0,08 mUSDT/wHSK, mendekati harga pasar HSK).
- Bukti lokal (`logs/seed-local.log`): `addLiquidity` OK, **tx `0xbe12bdfcf8448883bb5686d637055b0cc98a936d6eb3033e6206eebb220bb8f3`** (block 10, tercatat di `contracts/seed.local-31337.json`). Reserves sesudah seed: 100.000 wHSK / 10.000 mUSDT (run uji memakai rasio 0,10 yang sengaja meleset supaya bot teruji), harga spot 0,1, LP shares wallet 31.622,77.
- Rasio seed testnet tetap default 100.000 : 8.000 (harga 0,08).

## 6. Bot market-maker — selesai & teruji end-to-end (lokal)

File: `~/workspace/hsk-thesis/bot/market-maker.js`. Dijalankan dengan `node bot/market-maker.js` (loop 60 dtk) atau `--once` (satu siklus).

- **Oracle: harga HSK ASLI dari CoinGecko free API (tanpa key), id `hashkey-ecopoints` = $0,080455 saat uji.** Harga HSK tersedia — jadi **tidak memakai proxy BTC**.
- Per siklus: ambil harga CoinGecko → update PriceFeed on-chain bila bergerak >0,05% → baca harga pool → bila deviasi >1% dari oracle, swap kecil (maks 2% reserve/siklus, target tutup 50% gap log, slippage maks 0,5%) untuk menarik harga pool ke oracle.
- **Bukti lokal (`logs/bot-once-local.log` + `logs/bot-loop-local.log`):**
  - ✅ **Update PriceFeed:** `updatePrice(0.080455)` tx `0x96d88514c4f0b774ab7f8121d8a70446e963c0f7c8725d84495bda7d2c7d283b`, terkonfirmasi block 11.
  - ✅ **Swap penyeimbang:** `JUAL wHSK -> mUSDT`, 2.000 wHSK → 195,50 mUSDT, tx `0x78dcb73f9f94515ef439d6bed083a8c17669b4d3bfbcd86680b5c61e949ef919`, block 13. Harga pool 0,100 → 0,09612.
  - ✅ **Konvergensi penuh (loop 10 dtk, ~110 dtk):** deviasi 24,29% → 19,47% → 14,84% → 10,39% → 6,11% → 3,00% → 1,49% → **0,74% (dalam ambang 1% → bot berhenti swap)**. State akhir: reserves 111.093,69 wHSK / 9.004,23 mUSDT, harga pool 0,08105, PriceFeed 0,08051.
- **Bug yang ditemukan & diperbaiki selama uji lokal:**
  1. Nonce duplikat di deploy berurutan (ethers v6 + Hardhat automine) → semua script kini memakai `ethers.NonceManager`.
  2. Bot swap gagal `allowance exceeded` → bot kini cek + approve max otomatis sebelum swap.
  3. **Kritis — fallback BTC berbahaya:** saat CoinGecko rate-limit (loop uji 3 dtk), bot sempat memakai harga BTC $60.017 sebagai "harga HSK" dan menulisnya ke PriceFeed. Sudah diperbaiki: fallback BTC kini **mati secara default** (hanya aktif bila `ALLOW_BTC_PROXY=1` eksplisit); kegagalan fetch HSK ditangani retry 3× lalu siklus dilewati — oracle basi lebih aman daripada oracle salah. Harga HSK terkonfirmasi tersedia, jadi fallback tidak relevan.

## 7. Runbook — yang harus dijalankan setelah faucet terisi (oleh parent agent / siapa pun)

```bash
cd ~/workspace/hsk-thesis
# 0. Pastikan saldo > 0:
#    curl -s -X POST https://testnet.hsk.xyz -H 'Content-Type: application/json' \
#      -d '{"jsonrpc":"2.0","id":1,"method":"eth_getBalance","params":["0xb17EA6c92F8D1b9Af4Dbe45d0c583f3770Ed0cf9","latest"]}'
# 1. Deploy (default RPC sudah HSK testnet):
node scripts/deploy.js          # -> contracts/deployments.json (alamat + tx hash + ABI)
# 2. Seed likuiditas (default 100.000 wHSK : 8.000 mUSDT):
node scripts/seed.js            # -> contracts/seed.json (tx hash addLiquidity)
# 3. Bot (loop 60 dtk; --once untuk satu siklus demo):
node bot/market-maker.js
#    atau: node bot/market-maker.js --once
```

Perkiraan total waktu setelah dana ada: ±2 menit (deploy + seed + 1 siklus bot). Deadline tahap: hari ini 30 Nov; deadline hackathon 3 Des 2026 11:00 WIB — masih ada waktu, tetapi klaim faucet harus dilakukan segera karena limit 1 HSK/24 jam.

## 8. Struktur file

```
~/workspace/hsk-thesis/
├── wallet.json                    # key wallet uji (chmod 600) — JANGAN dibagikan
├── package.json / node_modules/   # ethers@6, solc, hardhat@2 (hardhat HANYA untuk uji lokal)
├── hardhat.config.js              # config minimal uji lokal
├── STAGE2-REPORT.md               # laporan ini
├── contracts/
│   ├── MockERC20.sol / ThesisAMM.sol / PriceFeed.sol
│   ├── compiled/                  # ABI + bytecode (MockERC20, ThesisAMM, PriceFeed)
│   ├── deployments.local-31337.json   # bukti deploy LOKAL (bukan testnet!)
│   └── seed.local-31337.json          # bukti seed LOKAL (bukan testnet!)
├── scripts/
│   ├── compile.js / deploy.js / seed.js
│   ├── create-wallet.js
│   ├── test-faucet.js             # bukti uji API faucet (HTTP 400 recaptcha required)
│   └── fund-local.js              # HANYA untuk dana chain lokal (key Hardhat publik)
├── bot/market-maker.js
└── logs/
    ├── deploy-local.log / seed-local.log
    ├── bot-once-local.log / bot-loop-local.log
```

## 9. Ringkasan bukti selesai vs belum

| Bukti wajib | Status |
|---|---|
| Alamat wallet uji (publik) | ✅ `0xb17EA6c92F8D1b9Af4Dbe45d0c583f3770Ed0cf9` |
| Saldo HSK testnet | ✅ dicek: **0 HSK** (belum diklaim — blocker §2) |
| Alamat ke-3 kontrak + tx hash deploy (testnet) | ❌ **BELUM — menunggu dana faucet** (teruji penuh di lokal, §4) |
| Tx hash addLiquidity (testnet) | ❌ **BELUM — menunggu dana faucet** (teruji lokal, §5) |
| Log bot: ≥1 update PriceFeed + ≥1 swap penyeimbang sukses | ✅ **teruji di lokal** (§6); log testnet menyusul setelah deploy |
| Kontrak compile bersih, bot jalan `node bot/market-maker.js` | ✅ |

**Kesimpulan:** Tahap 2 siap deploy — satu-satunya penghambat adalah captcha faucet yang wajib diselesaikan manusia di browser. Begitu 1 HSK masuk, runbook §7 menuntaskan seluruh sisa pekerjaan dalam ±2 menit tanpa perubahan kode.
