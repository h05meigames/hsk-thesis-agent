// Market-maker bot Thesis — HSK Chain Horizon Hackathon, Track 1 AI Agent Trading.
//
// Tiap interval (default 60 dtk):
//   1. Ambil harga HSK/USD dari CoinGecko free API (tanpa key), id: hashkey-ecopoints.
//      (Bila HSK tidak tersedia, fallback ke BTC sebagai proxy dan CATAT itu di log.)
//   2. Update PriceFeed on-chain (hanya bila harga bergerak >0,05% dari nilai on-chain).
//   3. Baca harga spot pool AMM; bila menyimpang >1% dari oracle, swap kecil untuk
//      menarik harga pool ke tengah jarak (menutup ~50% gap log) menuju harga oracle.
//
// Usage:
//   node bot/market-maker.js            # loop tiap 60 dtk
//   node bot/market-maker.js --once     # satu siklus saja (untuk demo/uji)
//   INTERVAL_MS=30000 node bot/market-maker.js
//
// Konfigurasi via env: RPC_URL, COINGECKO_ID, DEVIATION_THRESHOLD (default 0.01),
// MAX_TRADE_FRACTION (default 0.02 dari reserve), INTERVAL_MS (default 60000).
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');

const ROOT = path.join(__dirname, '..');
const RPC_URL = process.env.RPC_URL || 'https://testnet.hsk.xyz';
const CHAIN_ID = parseInt(process.env.CHAIN_ID || '133', 10);
const COINGECKO_ID = process.env.COINGECKO_ID || 'hashkey-ecopoints';
const COINGECKO_FALLBACK_ID = 'bitcoin'; // proxy DARURAT bila HSK terbukti tidak terdaftar di CoinGecko
// Proxy BTC HANYA aktif bila env ALLOW_BTC_PROXY=1. Default: mati — harga yang salah
// (mis. harga BTC ditulis sebagai harga HSK) lebih berbahaya daripada oracle yang basi.
// HSK TERKONFIRMASI tersedia di CoinGecko (id hashkey-ecopoints), jadi fallback ini
// tidak pernah terpakai dalam kondisi normal; kegagalan fetch sementara (rate limit,
// jaringan) ditangani dengan retry + lewati siklus, bukan ganti sumber harga.
const DEVIATION_THRESHOLD = parseFloat(process.env.DEVIATION_THRESHOLD || '0.01'); // 1%
const MAX_TRADE_FRACTION = parseFloat(process.env.MAX_TRADE_FRACTION || '0.02'); // maks 2% reserve
const INTERVAL_MS = parseInt(process.env.INTERVAL_MS || '60000', 10);
const ONCE = process.argv.includes('--once');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const ts = () => new Date().toISOString();
const log = (...a) => console.log(`[${ts()}]`, ...a);

async function fetchOraclePrice() {
  // Harga HSK asli, retry 3x (tahan terhadap rate-limit / gangguan jaringan sesaat).
  // Bila tetap gagal -> lempar error -> siklus dilewati (oracle basi lebih aman daripada salah).
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${COINGECKO_ID}&vs_currencies=usd`, { signal: AbortSignal.timeout(15000) });
      if (res.status === 429) { log(`CoinGecko ${COINGECKO_ID}: HTTP 429 rate-limited (percobaan ${attempt}/3)`); lastError = new Error('rate limited 429'); }
      else if (!res.ok) { log(`CoinGecko ${COINGECKO_ID}: HTTP ${res.status} (percobaan ${attempt}/3)`); lastError = new Error(`HTTP ${res.status}`); }
      else {
        const data = await res.json();
        if (data[COINGECKO_ID] && typeof data[COINGECKO_ID].usd === 'number') {
          log(`Oracle: HSK = $${data[COINGECKO_ID].usd} (CoinGecko id: ${COINGECKO_ID})`);
          return { priceUsd: data[COINGECKO_ID].usd, source: COINGECKO_ID, proxy: false };
        }
        log(`CoinGecko ${COINGECKO_ID}: harga kosong dalam respons (percobaan ${attempt}/3)`);
        lastError = new Error('harga HSK kosong');
      }
    } catch (e) {
      log(`CoinGecko ${COINGECKO_ID} gagal: ${e.message} (percobaan ${attempt}/3)`);
      lastError = e;
    }
    if (attempt < 3) await sleep(2000);
  }
  // Fallback BTC hanya bila operator secara eksplisit mengizinkan (ALLOW_BTC_PROXY=1),
  // dan HARUS dicatat keras di log — harga BTC bukan harga HSK.
  if (process.env.ALLOW_BTC_PROXY === '1') {
    try {
      const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${COINGECKO_FALLBACK_ID}&vs_currencies=usd`, { signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (data[COINGECKO_FALLBACK_ID] && typeof data[COINGECKO_FALLBACK_ID].usd === 'number') {
        log(`PERHATIAN BESAR: memakai harga BTC $${data[COINGECKO_FALLBACK_ID].usd} sebagai PROXY HSK (ALLOW_BTC_PROXY=1) — harga oracle TIDAK akurat!`);
        return { priceUsd: data[COINGECKO_FALLBACK_ID].usd, source: COINGECKO_FALLBACK_ID, proxy: true };
      }
    } catch (e) { log(`CoinGecko fallback BTC gagal: ${e.message}`); }
  }
  throw new Error(`CoinGecko tidak mengembalikan harga HSK setelah 3 percobaan (terakhir: ${lastError ? lastError.message : '?'}) — siklus dilewati, oracle dibiarkan pada nilai terakhir yang benar`);
}

async function runCycle(ctx) {
  const { wallet, amm, feed, wHSKAddr, mUSDTAddr, myAddress } = ctx;
  log('--- siklus market-maker ---');
  const { priceUsd, source, proxy } = await fetchOraclePrice();
  if (proxy) log('PERHATIAN: memakai harga BTC sebagai proxy karena HSK tidak tersedia di CoinGecko');

  const oraclePrice = ethers.parseUnits(priceUsd.toString(), 18); // mUSDT per wHSK, skala 1e18
  const [feedPrice, feedUpdatedAt] = await feed.getPrice();
  const feedPriceNum = parseFloat(ethers.formatUnits(feedPrice, 18));
  const priceMove = feedPrice === 0n ? 1 : Math.abs(priceUsd - feedPriceNum) / feedPriceNum;
  if (priceMove > 0.0005) {
    const tx = await feed.updatePrice(oraclePrice);
    log(`PriceFeed.updatePrice(${priceUsd}) tx ${tx.hash} (sebelumnya ${feedPriceNum}, berubah ${(priceMove * 100).toFixed(3)}%)`);
    const rc = await tx.wait();
    log(`  -> PriceFeed terkonfirmasi block ${rc.blockNumber}`);
  } else {
    log(`PriceFeed tidak di-update (harga on-chain ${feedPriceNum} sudah akurat, gerak ${(priceMove * 100).toFixed(4)}%)`);
  }

  const [r0, r1] = await amm.getReserves();
  const poolPrice = await amm.getSpotPrice();
  const poolPriceNum = parseFloat(ethers.formatUnits(poolPrice, 18));
  log(`Pool: ${ethers.formatUnits(r0, 18)} wHSK / ${ethers.formatUnits(r1, 18)} mUSDT | harga pool ${poolPriceNum} mUSDT/wHSK | oracle ${priceUsd}`);
  const deviation = (poolPriceNum - priceUsd) / priceUsd;
  log(`Deviasi pool vs oracle: ${(deviation * 100).toFixed(3)}% (ambang ${(DEVIATION_THRESHOLD * 100).toFixed(1)}%)`);
  if (Math.abs(deviation) <= DEVIATION_THRESHOLD) {
    log('Deviasi dalam ambang — tidak ada swap penyeimbang.');
    return { swapped: false };
  }

  // Target: tutup 50% gap (dalam log-price) menuju oracle
  const targetPrice = Math.exp((Math.log(poolPriceNum) + Math.log(priceUsd)) / 2);
  const k = parseFloat(ethers.formatUnits(r0, 18)) * parseFloat(ethers.formatUnits(r1, 18));
  let tokenIn, amountIn, direction;
  if (poolPriceNum > targetPrice) {
    // wHSK kemahalan di pool -> jual wHSK (token0 masuk), harga turun
    const r0Target = Math.sqrt(k / targetPrice);
    const dx = r0Target - parseFloat(ethers.formatUnits(r0, 18));
    amountIn = Math.min(dx / 0.997, parseFloat(ethers.formatUnits(r0, 18)) * MAX_TRADE_FRACTION);
    tokenIn = wHSKAddr; direction = 'JUAL wHSK -> mUSDT';
  } else {
    // wHSK kemurahan di pool -> beli wHSK dengan mUSDT (token1 masuk), harga naik
    const r1Target = Math.sqrt(k * targetPrice);
    const dy = r1Target - parseFloat(ethers.formatUnits(r1, 18));
    amountIn = Math.min(dy / 0.997, parseFloat(ethers.formatUnits(r1, 18)) * MAX_TRADE_FRACTION);
    tokenIn = mUSDTAddr; direction = 'BELI wHSK <- mUSDT';
  }
  if (amountIn <= 0) { log('Jumlah swap hasil hitung <= 0, batal.'); return { swapped: false }; }
  const amountInWei = ethers.parseUnits(amountIn.toFixed(18), 18);
  // Pastikan AMM punya allowance cukup untuk tokenIn (approve max bila kurang)
  const inToken = new ethers.Contract(tokenIn, ['function allowance(address owner, address spender) view returns (uint256)', 'function approve(address spender, uint256 amount) returns (bool)'], wallet);
  const allowed = await inToken.allowance(myAddress, await amm.getAddress());
  if (allowed < amountInWei) {
    const approveTx = await inToken.approve(await amm.getAddress(), ethers.MaxUint256);
    await approveTx.wait();
    log(`Approve ${tokenIn === wHSKAddr ? 'wHSK' : 'mUSDT'} max ke AMM (tx ${approveTx.hash})`);
  }
  const [reserveIn, reserveOut] = tokenIn === wHSKAddr ? [r0, r1] : [r1, r0];
  const expectedOut = await amm.getAmountOut(amountInWei, reserveIn, reserveOut);
  const minOut = (expectedOut * 995n) / 1000n; // slippage 0,5%
  log(`Rebalance: ${direction} | amountIn ${amountIn.toFixed(6)} | expectedOut ${ethers.formatUnits(expectedOut, 18)} | minOut ${ethers.formatUnits(minOut, 18)} | target harga ${targetPrice.toFixed(6)}`);
  const tx = await amm.swap(tokenIn, amountInWei, minOut);
  log(`  swap tx ${tx.hash}`);
  const rc = await tx.wait();
  const [r0b, r1b] = await amm.getReserves();
  const poolPriceAfter = parseFloat(ethers.formatUnits(await amm.getSpotPrice(), 18));
  log(`  -> Swap terkonfirmasi block ${rc.blockNumber}. Harga pool sesudah: ${poolPriceAfter} (deviasi baru ${(((poolPriceAfter - priceUsd) / priceUsd) * 100).toFixed(3)}%)`);
  return { swapped: true, txHash: tx.hash };
}

async function main() {
  const walletData = JSON.parse(fs.readFileSync(path.join(ROOT, 'wallet.json'), 'utf8'));
  const dep = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'deployments.json'), 'utf8'));
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== CHAIN_ID) throw new Error(`chainId salah: ${net.chainId}, harap ${CHAIN_ID}`);
  const wallet = new ethers.NonceManager(new ethers.Wallet(walletData.privateKey, provider));
  const myAddress = await wallet.getAddress();
  log(`Market-maker Thesis mulai | wallet ${myAddress} | RPC ${RPC_URL} | interval ${INTERVAL_MS}ms | ambang deviasi ${(DEVIATION_THRESHOLD * 100).toFixed(1)}%`);
  log(`Kontrak: AMM ${dep.contracts.ThesisAMM.address} | PriceFeed ${dep.contracts.PriceFeed.address} | wHSK ${dep.contracts.wHSK.address} | mUSDT ${dep.contracts.mUSDT.address}`);
  const bal = await provider.getBalance(myAddress);
  log(`Saldo HSK wallet: ${ethers.formatEther(bal)}`);
  if (bal === 0n) throw new Error('Saldo 0 — klaim faucet dulu');

  const ctx = {
    wallet,
    amm: new ethers.Contract(dep.contracts.ThesisAMM.address, dep.contracts.ThesisAMM.abi, wallet),
    feed: new ethers.Contract(dep.contracts.PriceFeed.address, dep.contracts.PriceFeed.abi, wallet),
    wHSKAddr: dep.contracts.wHSK.address,
    mUSDTAddr: dep.contracts.mUSDT.address,
    myAddress,
  };

  if (ONCE) {
    await runCycle(ctx);
    log('Mode --once selesai.');
    return;
  }
  for (;;) {
    try { await runCycle(ctx); } catch (e) { log('ERROR siklus:', e.message); }
    log(`Tidur ${INTERVAL_MS / 1000} dtk...`);
    await sleep(INTERVAL_MS);
  }
}

main().catch(e => { console.error('BOT GAGAL:', e.message); process.exit(1); });
