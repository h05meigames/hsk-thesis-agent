// Thesis — agen trading narasi/headline + momentum (HSK Chain Horizon Hackathon, Track 1).
//
// Cara kerja tiap siklus:
//   1. Ambil headline crypto terbaru dari RSS gratis (CoinTelegraph, Decrypt, The Block).
//   2. Skor sentimen tiap headline dengan lexicon (bobot kata + boost HSK/BTC/ETH).
//   3. Baca momentum harga HSK dari oracle CoinGecko (fallback: PriceFeed on-chain).
//   4. Trade HANYA bila sentimen DAN momentum setuju:
//        bullish + bullish -> BELI wHSK (buka posisi long di ThesisAMM)
//        bearish + bearish -> JUAL wHSK (tutup semua posisi long)
//        tidak setuju       -> tidak trade, catat alasannya.
//   5. Setiap siklus juga cek stop-loss tiap posisi terbuka.
//   6. Setiap posisi membawa thesis-nya (headline pemicu + skor + momentum saat entry).
//
// Risk controls (config di agent/config.json, bisa diubah dari dashboard):
//   - volatility-scaled sizing, per-position stop-loss, max position cap,
//     max posisi terbuka, daily-loss circuit breaker.
//
// Usage:
//   node agent/thesis-agent.js run [--once]   # loop tiap cycleIntervalMs / satu siklus
//   node agent/thesis-agent.js chat "<pertanyaan>"  # jawab dari thesis & state (tanpa trade)
//   node agent/thesis-agent.js status         # ringkasan posisi & P&L
//
// Env: RPC_URL, CHAIN_ID, MOMENTUM_WINDOW_MIN, CYCLE_MS (override config).
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');

const ROOT = path.join(__dirname, '..');
const AGENT_DIR = __dirname;
const RPC_URL = process.env.RPC_URL || 'https://testnet.hsk.xyz';
const CHAIN_ID = parseInt(process.env.CHAIN_ID || '133', 10);
const COINGECKO_ID = 'hashkey-ecopoints';

const FEEDS = [
  { name: 'CoinTelegraph', url: 'https://cointelegraph.com/rss' },
  { name: 'Decrypt', url: 'https://decrypt.co/feed' },
  { name: 'The Block', url: 'https://www.theblock.co/rss.xml' },
];

// ---- Lexicon sentimen (headline berbahasa Inggris) ----
const POSITIVE = [
  ['surge', 2], ['surges', 2], ['surged', 2], ['soar', 2], ['soars', 2], ['soared', 2],
  ['rally', 2], ['rallies', 2], ['rallied', 2], ['breakout', 2], ['bullish', 2],
  ['record high', 2], ['all-time high', 2], ['approval', 2], ['etf inflow', 2],
  ['adoption', 1], ['inflows', 1], ['accumulation', 1], ['rebound', 1], ['rebounds', 1],
  ['recovery', 1], ['gains', 1], ['gain', 1], ['jumps', 1], ['jump', 1],
  ['climbs', 1], ['climb', 1], ['rises', 1], ['rise', 1], ['rose', 1],
  ['partnership', 1], ['launch', 1], ['launches', 1], ['growth', 1], ['institutional', 1],
  ['upgrade', 1], ['beats expectations', 1], ['whales pile', 1], ['whale accumulation', 1],
  ['green light', 1], ['expands', 1], ['hits high', 1],
];
const NEGATIVE = [
  ['crash', -2], ['crashes', -2], ['crashed', -2], ['plunge', -2], ['plunges', -2],
  ['plunged', -2], ['plummet', -2], ['plummets', -2], ['bearish', -2],
  ['sell-off', -2], ['selloff', -2], ['hack', -2], ['hacked', -2], ['exploit', -2],
  ['exploits', -2], ['drains', -2], ['drained', -2], ['lawsuit', -2], ['ban', -2],
  ['banned', -2], ['crackdown', -2], ['fraud', -2], ['scam', -2],
  ['outflow', -1], ['outflows', -1], ['shut down', -1], ['drops', -1], ['drop', -1],
  ['dropped', -1], ['falls', -1], ['fall', -1], ['fell', -1], ['tumbles', -1],
  ['tumble', -1], ['declines', -1], ['decline', -1], ['capitulation', -1],
  ['profit-taking', -1], ['delays', -1], ['delayed', -1], ['pushes back', -1],
  ['court judgment', -1], ['falls below', -1], ['breach', -1], ['record low', -1],
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const ts = () => new Date().toISOString();
const LOG_FILE = path.join(ROOT, 'logs', 'thesis-agent.log');
function log(...a) {
  const line = `[${ts()}] ${a.join(' ')}`;
  console.log(line);
  try { fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true }); fs.appendFileSync(LOG_FILE, line + '\n'); } catch (_) {}
}

// ---- Config & state ----
function loadConfig() {
  const defaults = {
    sentimentThreshold: 3,      // |agregat| minimal untuk sinyal
    momentumThresholdPct: 0.15, // % perubahan harga minimal untuk sinyal momentum
    momentumWindowMin: 15,      // jendela momentum (menit)
    baseSizeWHSK: 500,          // ukuran dasar per posisi (wHSK)
    maxPositionWHSK: 2000,      // cap per posisi
    maxOpenPositions: 3,        // cap posisi terbuka
    maxTotalExposureWHSK: 5000, // cap total wHSK di posisi terbuka
    stopLossPct: 0.04,          // -4% dari harga entry
    targetVolPct: 2.0,          // vol target untuk volatility scaling (% per jam)
    dailyLossLimitUSDT: 200,    // circuit breaker: rugi terealisasi harian (mUSDT)
    cycleIntervalMs: 300000,    // 5 menit
    maxHeadlines: 20,
    freshHours: 6,
  };
  try {
    const user = JSON.parse(fs.readFileSync(path.join(AGENT_DIR, 'config.json'), 'utf8'));
    return { ...defaults, ...user };
  } catch (_) { return defaults; }
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(path.join(AGENT_DIR, 'state.json'), 'utf8')); }
  catch (_) {
    return { positions: [], trades: [], priceHistory: [], seenHeadlines: [], dailyPnl: {}, lastCycle: null, createdAt: ts() };
  }
}
function saveState(s) {
  const tmp = path.join(AGENT_DIR, 'state.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, path.join(AGENT_DIR, 'state.json'));
}

// ---- RSS ----
function decodeEntities(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#8217;/g, "'")
    .replace(/&#8220;/g, '"').replace(/&#8221;/g, '"').replace(/&nbsp;/g, ' ').trim();
}
function extractTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeEntities(m[1]) : '';
}
async function fetchFeed(feed) {
  try {
    const res = await fetch(feed.url, { headers: { 'User-Agent': 'ThesisAgent/1.0 (HSK hackathon demo)' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) { log(`RSS ${feed.name}: HTTP ${res.status}`); return []; }
    const xml = await res.text();
    const items = [];
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
      const block = m[1];
      const title = extractTag(block, 'title');
      if (!title) continue;
      items.push({
        source: feed.name,
        title,
        link: extractTag(block, 'link'),
        guid: extractTag(block, 'guid') || extractTag(block, 'link'),
        pubDate: extractTag(block, 'pubDate'),
      });
    }
    log(`RSS ${feed.name}: ${items.length} headline`);
    return items;
  } catch (e) { log(`RSS ${feed.name} gagal: ${e.message}`); return []; }
}

// ---- Sentimen ----
function scoreHeadline(title) {
  const t = title.toLowerCase();
  let score = 0; const hits = [];
  // Cocokkan kata/frasa utuh (word boundary) — cegah "ban" cocok di "banking",
  // atau "drain" dobel-hitung di dalam "drains".
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const [w, v] of POSITIVE) if (new RegExp(`\\b${esc(w)}\\b`).test(t)) { score += v; hits.push(`+${v} "${w}"`); }
  for (const [w, v] of NEGATIVE) if (new RegExp(`\\b${esc(w)}\\b`).test(t)) { score += v; hits.push(`${v} "${w}"`); }
  let boost = 1;
  if (t.includes('hsk') || t.includes('hashkey')) boost = 2;
  else if (t.includes('bitcoin') || t.includes('btc')) boost = 1.25;
  else if (t.includes('ethereum') || t.includes('eth')) boost = 1.25;
  return { score: score * boost, raw: score, boost, hits };
}
function analyzeSentiment(allItems, cfg, state) {
  const now = Date.now();
  // Urutkan berdasarkan tanggal terbit (terbaru dulu); ambil N teratas apa pun umurnya
  // — arus berita bisa sepi berjam-jam, dan pool yang terlalu kecil membuat sinyal
  // tidak pernah terbentuk. Jumlah yang segar tetap dilaporkan.
  const dated = allItems.map(it => ({ ...it, _t: Date.parse(it.pubDate) }))
    .filter(it => !isNaN(it._t))
    .sort((a, b) => b._t - a._t);
  const pool = dated.slice(0, cfg.maxHeadlines);
  const freshCount = pool.filter(it => (now - it._t) < cfg.freshHours * 3600 * 1000).length;
  const scored = pool.map(it => ({ ...it, ...scoreHeadline(it.title) }));
  const aggregate = scored.reduce((s, x) => s + x.score, 0);
  const signal = aggregate >= cfg.sentimentThreshold ? 'bullish'
    : aggregate <= -cfg.sentimentThreshold ? 'bearish' : 'neutral';
  const top = [...scored].sort((a, b) => Math.abs(b.score) - Math.abs(a.score)).slice(0, 5);
  return { aggregate, signal, count: scored.length, freshCount, top, scored };
}

// ---- Oracle ----
async function fetchOraclePrice(feed) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${COINGECKO_ID}&vs_currencies=usd`, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) { log(`CoinGecko HTTP ${res.status} (percobaan ${attempt}/3)`); }
      else {
        const data = await res.json();
        if (data[COINGECKO_ID] && typeof data[COINGECKO_ID].usd === 'number') {
          log(`Oracle: HSK = $${data[COINGECKO_ID].usd} (CoinGecko)`);
          return { price: data[COINGECKO_ID].usd, source: 'coingecko' };
        }
      }
    } catch (e) { log(`CoinGecko gagal: ${e.message} (percobaan ${attempt}/3)`); }
    if (attempt < 3) await sleep(2000);
  }
  // Fallback: harga on-chain PriceFeed (bisa basi, tapi benar — lebih aman dari gagal total).
  const [p] = await feed.getPrice();
  const price = parseFloat(ethers.formatUnits(p, 18));
  log(`Oracle fallback: PriceFeed on-chain = $${price} (CoinGecko gagal 3x)`);
  return { price, source: 'pricefeed' };
}
function momentumSignal(state, priceNow, cfg) {
  const windowMs = (parseInt(process.env.MOMENTUM_WINDOW_MIN || '', 10) || cfg.momentumWindowMin) * 60 * 1000;
  const now = Date.now();
  const hist = state.priceHistory.filter(h => now - h.t < 24 * 3600 * 1000);
  const inWindow = hist.filter(h => now - h.t <= windowMs);
  let ref = inWindow.length ? inWindow[0] : null;
  if (!ref && hist.length) {
    // Belum ada histori sepanjang jendela: pakai titik tertua bila sudah >= 5 menit.
    const oldest = hist[0];
    if (now - oldest.t >= 5 * 60 * 1000) ref = oldest;
  }
  if (!ref) return { signal: 'neutral', changePct: 0, note: 'belum ada histori harga (siklus pertama)' };
  const changePct = ((priceNow - ref.price) / ref.price) * 100;
  const signal = changePct >= cfg.momentumThresholdPct ? 'bullish'
    : changePct <= -cfg.momentumThresholdPct ? 'bearish' : 'neutral';
  return { signal, changePct, refAgeMin: Math.round((now - ref.t) / 60000), note: `vs $${ref.price} (${Math.round((now - ref.t) / 60000)} mnt lalu)` };
}
function realizedVol(state) {
  // Std dev log-return per jam dari histori harga (butuh >= 5 titik).
  const h = state.priceHistory;
  if (h.length < 5) return null;
  const rets = [];
  for (let i = 1; i < h.length; i++) {
    const dtH = (h[i].t - h[i - 1].t) / 3600000;
    if (dtH > 0 && dtH < 3) rets.push(Math.log(h[i].price / h[i - 1].price) / Math.sqrt(dtH));
  }
  if (rets.length < 4) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
  return sd * 100; // % per jam
}
function volScaledSize(cfg, state) {
  const vol = realizedVol(state);
  if (vol === null || vol <= 0) return { size: cfg.baseSizeWHSK, scale: 1, vol: null };
  const scale = Math.min(2, Math.max(0.25, cfg.targetVolPct / vol));
  return { size: Math.min(cfg.maxPositionWHSK, cfg.baseSizeWHSK * scale), scale, vol };
}

// ---- Eksekusi di AMM ----
async function ensureAllowance(ctx, tokenAddr, amountWei) {
  const { wallet, amm, myAddress } = ctx;
  const token = new ethers.Contract(tokenAddr, [
    'function allowance(address owner, address spender) view returns (uint256)',
    'function approve(address spender, uint256 amount) returns (bool)',
    'function balanceOf(address) view returns (uint256)',
  ], wallet);
  const allowed = await token.allowance(myAddress, await amm.getAddress());
  if (allowed < amountWei) {
    const tx = await token.approve(await amm.getAddress(), ethers.MaxUint256);
    await tx.wait();
    log(`Approve max (tx ${tx.hash})`);
  }
  return token;
}
async function swapExactIn(ctx, tokenIn, amountInWei, label) {
  const { amm } = ctx;
  const [r0, r1] = await amm.getReserves();
  const isWHSKIn = tokenIn.toLowerCase() === ctx.wHSKAddr.toLowerCase();
  const [reserveIn, reserveOut] = isWHSKIn ? [r0, r1] : [r1, r0];
  const expectedOut = await amm.getAmountOut(amountInWei, reserveIn, reserveOut);
  const minOut = (expectedOut * 995n) / 1000n; // slippage 0,5%
  log(`${label}: in ${ethers.formatUnits(amountInWei, 18)} | expectedOut ${ethers.formatUnits(expectedOut, 18)} | minOut ${ethers.formatUnits(minOut, 18)}`);
  const tx = await amm.swap(tokenIn, amountInWei, minOut);
  log(`  swap tx ${tx.hash}`);
  const rc = await tx.wait();
  log(`  -> terkonfirmasi block ${rc.blockNumber}`);
  return { txHash: tx.hash, block: rc.blockNumber, expectedOut };
}

async function openLong(ctx, state, cfg, sizeWHSK, poolPrice, thesis) {
  const { amm, mUSDTAddr } = ctx;
  // amountIn mUSDT ~ size * harga pool (AMM mengembalikan wHSK aktual).
  const amountIn = ethers.parseUnits((sizeWHSK * poolPrice * 1.01).toFixed(6), 18);
  const mUSDT = await ensureAllowance(ctx, mUSDTAddr, amountIn);
  const bal = await mUSDT.balanceOf(ctx.myAddress);
  if (bal < amountIn) { log(`BATAL beli: saldo mUSDT ${ethers.formatUnits(bal, 18)} < ${ethers.formatUnits(amountIn, 18)}`); return null; }
  const r = await swapExactIn(ctx, mUSDTAddr, amountIn, 'BELI wHSK (buka long)');
  const gotWHSK = parseFloat(ethers.formatUnits(r.expectedOut, 18));
  const pos = {
    id: `pos-${Date.now()}`,
    direction: 'long', status: 'open',
    amountWHSK: gotWHSK, costUSDT: parseFloat(ethers.formatUnits(amountIn, 18)),
    entryPrice: poolPrice, entryTx: r.txHash, entryBlock: r.block,
    openedAt: ts(), thesis,
    stopLoss: poolPrice * (1 - cfg.stopLossPct),
  };
  state.positions.push(pos);
  state.trades.push({ ...pos, type: 'open' });
  log(`POSISI DIBUKA ${pos.id}: ${gotWHSK.toFixed(2)} wHSK @ ${poolPrice} | stop-loss ${pos.stopLoss.toFixed(6)} | thesis: ${thesis.summary}`);
  return pos;
}
async function closeLong(ctx, state, cfg, pos, poolPrice, reason) {
  const { amm, wHSKAddr } = ctx;
  const amountIn = ethers.parseUnits(pos.amountWHSK.toFixed(6), 18);
  await ensureAllowance(ctx, wHSKAddr, amountIn);
  const r = await swapExactIn(ctx, wHSKAddr, amountIn, `JUAL wHSK (tutup ${pos.id} — ${reason})`);
  const proceeds = parseFloat(ethers.formatUnits(r.expectedOut, 18));
  const pnl = proceeds - pos.costUSDT;
  pos.status = 'closed'; pos.closePrice = poolPrice; pos.closeTx = r.txHash;
  pos.closedAt = ts(); pos.closeReason = reason; pos.proceedsUSDT = proceeds; pos.pnlUSDT = pnl;
  state.trades.push({ id: pos.id, type: 'close', reason, closePrice: poolPrice, proceedsUSDT: proceeds, pnlUSDT: pnl, at: ts() });
  const day = new Date().toISOString().slice(0, 10);
  state.dailyPnl[day] = state.dailyPnl[day] || { realizedUSDT: 0, trades: 0 };
  state.dailyPnl[day].realizedUSDT += pnl;
  state.dailyPnl[day].trades += 1;
  log(`POSISI DITUTUP ${pos.id}: P&L ${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)} mUSDT (${reason})`);
  return pnl;
}
function circuitBreakerOn(state, cfg) {
  const day = new Date().toISOString().slice(0, 10);
  const d = state.dailyPnl[day];
  return d && d.realizedUSDT <= -cfg.dailyLossLimitUSDT;
}

// ---- Satu siklus ----
async function runCycle(ctx) {
  const cfg = loadConfig();
  const state = loadState();
  log('--- siklus Thesis ---');
  const [oracle, allItems] = await Promise.all([
    fetchOraclePrice(ctx.feed),
    (async () => { let out = []; for (const f of FEEDS) out = out.concat(await fetchFeed(f)); return out; })(),
  ]);
  const priceNow = oracle.price;
  // Momentum dihitung DARI histori sebelum harga saat ini dimasukkan.
  const mom = momentumSignal(state, priceNow, cfg);
  state.priceHistory.push({ t: Date.now(), price: priceNow });
  state.priceHistory = state.priceHistory.filter(h => Date.now() - h.t < 24 * 3600 * 1000);

  const sent = analyzeSentiment(allItems, cfg, state);
  log(`Sentimen agregat ${sent.aggregate.toFixed(1)} (${sent.signal}, ${sent.count} headline, ${sent.freshCount} segar) | Momentum ${mom.signal} (${mom.changePct.toFixed(2)}% ${mom.note})`);
  for (const t of sent.top) log(`  headline [${t.score > 0 ? '+' : ''}${t.score.toFixed(1)}] ${t.title} (${t.source})`);

  // 1) Cek stop-loss posisi terbuka (selalu jalan, walau circuit breaker aktif).
  const [r0, r1] = await ctx.amm.getReserves();
  const poolPrice = parseFloat(ethers.formatUnits(await ctx.amm.getSpotPrice(), 18));
  log(`Pool: ${ethers.formatUnits(r0, 18)} wHSK / ${ethers.formatUnits(r1, 18)} mUSDT | harga pool ${poolPrice} | oracle ${priceNow}`);
  for (const pos of state.positions.filter(p => p.status === 'open')) {
    if (priceNow <= pos.stopLoss) {
      log(`STOP-LOSS kena: ${pos.id} (oracle ${priceNow} <= SL ${pos.stopLoss.toFixed(6)})`);
      await closeLong(ctx, state, cfg, pos, poolPrice, 'stop-loss');
    }
  }

  // 2) Keputusan trade baru.
  const open = state.positions.filter(p => p.status === 'open');
  let decision = 'HOLD — tidak ada sinyal searah';
  if (circuitBreakerOn(state, cfg)) {
    decision = `CIRCUIT BREAKER AKTIF — rugi harian ${(state.dailyPnl[new Date().toISOString().slice(0, 10)] || {}).realizedUSDT || 0} mUSDT <= -${cfg.dailyLossLimitUSDT}; tidak ada entry baru hari ini`;
    log(decision);
  } else if (sent.signal === 'bullish' && mom.signal === 'bullish') {
    const exposure = open.reduce((s, p) => s + p.amountWHSK, 0);
    if (open.length >= cfg.maxOpenPositions) decision = `HOLD — sudah ${open.length}/${cfg.maxOpenPositions} posisi terbuka`;
    else if (exposure >= cfg.maxTotalExposureWHSK) decision = `HOLD — eksposur ${exposure.toFixed(0)} wHSK >= cap ${cfg.maxTotalExposureWHSK}`;
    else {
      const { size, scale, vol } = volScaledSize(cfg, state);
      const thesis = {
        summary: `Sentimen +${sent.aggregate.toFixed(1)} (${sent.top[0] ? sent.top[0].title : 'n/a'}) + momentum +${mom.changePct.toFixed(2)}% — beli wHSK`,
        headlines: sent.top.map(t => ({ title: t.title, source: t.source, score: t.score, link: t.link })),
        sentimentAggregate: sent.aggregate, momentumPct: mom.changePct,
        oracleAtEntry: priceNow, poolAtEntry: poolPrice,
        volPctPerHour: vol, volScale: scale,
      };
      const pos = await openLong(ctx, state, cfg, size, poolPrice, thesis);
      decision = pos ? `BELI — posisi ${pos.id} dibuka (${pos.amountWHSK.toFixed(2)} wHSK)` : 'BELI GAGAL (lihat log)';
    }
  } else if (sent.signal === 'bearish' && mom.signal === 'bearish') {
    if (!open.length) decision = 'HOLD — sinyal bearish tapi tidak ada posisi long untuk ditutup (tetap di mUSDT)';
    else {
      for (const pos of [...open]) await closeLong(ctx, state, cfg, pos, poolPrice, 'sinyal bearish (sentimen + momentum)');
      decision = `JUAL — ${open.length} posisi ditutup (sinyal bearish)`;
    }
  } else {
    decision = `HOLD — sentimen ${sent.signal} vs momentum ${mom.signal} tidak searah`;
  }
  log(`Keputusan: ${decision}`);

  // 3) Catat headline yang sudah diproses (hindari hitung ulang yang sama).
  for (const it of sent.scored) if (!state.seenHeadlines.includes(it.guid)) state.seenHeadlines.push(it.guid);
  state.seenHeadlines = state.seenHeadlines.slice(-500);
  state.lastCycle = { at: ts(), oracle: priceNow, oracleSource: oracle.source, sentiment: sent.aggregate, sentimentSignal: sent.signal, momentum: mom, poolPrice, decision };
  saveState(state);
  return state.lastCycle;
}

// ---- Chat (jawab dari state + thesis, tanpa trade) ----
function idr(n) { return (n >= 0 ? '+' : '') + n.toFixed(2); }
async function answerChat(ctx, question) {
  const q = question.toLowerCase();
  const state = loadState();
  const cfg = loadConfig();
  const open = state.positions.filter(p => p.status === 'open');
  const [oracle] = await Promise.all([fetchOraclePrice(ctx.feed).catch(() => ({ price: NaN, source: '?' }))]);
  const poolPrice = parseFloat(ethers.formatUnits(await ctx.amm.getSpotPrice(), 18));
  const day = new Date().toISOString().slice(0, 10);
  const daily = state.dailyPnl[day] || { realizedUSDT: 0, trades: 0 };
  const totalRealized = Object.values(state.dailyPnl).reduce((s, d) => s + d.realizedUSDT, 0);
  const unreal = open.reduce((s, p) => s + (poolPrice - p.entryPrice) * p.amountWHSK, 0);

  if (q.includes('kenapa') && (q.includes('beli') || q.includes('buy') || q.includes('long'))) {
    const pos = open[open.length - 1] || state.positions.filter(p => p.status === 'closed').pop();
    if (!pos) return 'Aku belum pernah buka posisi beli, jadi tidak ada thesis yang bisa dijelaskan. Tunggu sinyal bullish (sentimen + momentum searah).';
    const th = pos.thesis || {};
    const lines = [
      `Aku ${pos.status === 'open' ? 'beli' : 'dulu beli'} ${pos.amountWHSK.toFixed(2)} wHSK di harga ${pos.entryPrice} mUSDT/wHSK (${pos.openedAt.slice(0, 19).replace('T', ' ')}).`,
      `Alasannya: ${th.summary || 'sinyal bullish'}.`,
      `Sentimen headline saat itu: ${th.sentimentAggregate !== undefined ? th.sentimentAggregate.toFixed(1) : '?'}; momentum harga: ${th.momentumPct !== undefined ? th.momentumPct.toFixed(2) + '%' : '?'}.`,
    ];
    (th.headlines || []).slice(0, 3).forEach(h => lines.push(`- "${h.title}" (${h.source}, skor ${h.score > 0 ? '+' : ''}${h.score})`));
    lines.push(`Stop-loss di ${pos.stopLoss.toFixed(6)} mUSDT/wHSK; ukuran ${pos.amountWHSK.toFixed(0)} wHSK (skala volatilitas ${th.volScale !== undefined ? th.volScale.toFixed(2) + 'x' : 'n/a'}).`);
    if (pos.status === 'closed') lines.push(`Posisi sudah ditutup (${pos.closeReason}), P&L ${idr(pos.pnlUSDT)} mUSDT.`);
    else lines.push(`P&L belum terealisasi sekarang: ${idr((poolPrice - pos.entryPrice) * pos.amountWHSK)} mUSDT (harga pool ${poolPrice}).`);
    return lines.join('\n');
  }
  if (q.includes('posisi')) {
    if (!open.length) return 'Tidak ada posisi terbuka saat ini. Semua dana dalam mUSDT, menunggu sinyal bullish (sentimen + momentum searah).';
    return open.map(p => `- ${p.id}: ${p.amountWHSK.toFixed(2)} wHSK @ ${p.entryPrice} (sekarang ${poolPrice}, P&L ${idr((poolPrice - p.entryPrice) * p.amountWHSK)} mUSDT, SL ${p.stopLoss.toFixed(4)})`).join('\n');
  }
  if (q.includes('pnl') || q.includes('untung') || q.includes('rugi') || q.includes('profit')) {
    return `P&L hari ini (${day}): ${idr(daily.realizedUSDT)} mUSDT dari ${daily.trades} trade. Total terealisasi: ${idr(totalRealized)} mUSDT. Belum terealisasi (posisi terbuka): ${idr(unreal)} mUSDT. Circuit breaker ${circuitBreakerOn(state, cfg) ? 'AKTIF (tidak ada entry baru hari ini)' : 'tidak aktif (batas rugi harian -' + cfg.dailyLossLimitUSDT + ' mUSDT)'}.`;
  }
  if (q.includes('sentimen')) {
    const lc = state.lastCycle;
    if (!lc) return 'Belum ada siklus yang jalan. Jalankan agen dulu.';
    return `Sentimen terakhir (siklus ${lc.at.slice(0, 19).replace('T', ' ')}): agregat ${lc.sentiment.toFixed(1)} (${lc.sentimentSignal}), momentum ${lc.momentum.signal} (${lc.momentum.changePct.toFixed(2)}%). Keputusan: ${lc.decision}.`;
  }
  if (q.includes('harga')) {
    return `Harga oracle HSK: $${isNaN(oracle.price) ? '?' : oracle.price} (${oracle.source}). Harga pool ThesisAMM: ${poolPrice} mUSDT/wHSK.`;
  }
  // Default: ringkasan status.
  const lc = state.lastCycle;
  return [
    `Thesis — status ${ts().slice(0, 19).replace('T', ' ')}:`,
    `- Posisi terbuka: ${open.length}/${cfg.maxOpenPositions} (${open.reduce((s, p) => s + p.amountWHSK, 0).toFixed(0)} wHSK), P&L belum terealisasi ${idr(unreal)} mUSDT.`,
    `- P&L terealisasi hari ini: ${idr(daily.realizedUSDT)} mUSDT; total: ${idr(totalRealized)} mUSDT.`,
    `- Harga: oracle $${isNaN(oracle.price) ? '?' : oracle.price} | pool ${poolPrice} mUSDT/wHSK.`,
    lc ? `- Siklus terakhir: sentimen ${lc.sentimentSignal} (${lc.sentiment.toFixed(1)}), momentum ${lc.momentum.signal} (${lc.momentum.changePct.toFixed(2)}%). Keputusan: ${lc.decision}.` : '- Belum ada siklus.',
    `Tanya aku: "kenapa kamu beli?", "posisi", "pnl", "sentimen", atau "harga".`,
  ].join('\n');
}

async function statusSummary(ctx) {
  const state = loadState();
  const open = state.positions.filter(p => p.status === 'open');
  const poolPrice = parseFloat(ethers.formatUnits(await ctx.amm.getSpotPrice(), 18));
  console.log(JSON.stringify({
    at: ts(), poolPrice,
    openPositions: open.map(p => ({ id: p.id, amountWHSK: p.amountWHSK, entryPrice: p.entryPrice, stopLoss: p.stopLoss, pnlUSDT: (poolPrice - p.entryPrice) * p.amountWHSK })),
    closedCount: state.positions.filter(p => p.status === 'closed').length,
    dailyPnl: state.dailyPnl,
    lastCycle: state.lastCycle,
  }, null, 2));
}

async function main() {
  const cmd = process.argv[2] || 'run';
  const walletData = JSON.parse(fs.readFileSync(path.join(ROOT, 'wallet.json'), 'utf8'));
  const dep = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'deployments.json'), 'utf8'));
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== CHAIN_ID) throw new Error(`chainId salah: ${net.chainId}, harap ${CHAIN_ID}`);
  const wallet = new ethers.NonceManager(new ethers.Wallet(walletData.privateKey, provider));
  const myAddress = await wallet.getAddress();
  const ctx = {
    wallet, myAddress,
    amm: new ethers.Contract(dep.contracts.ThesisAMM.address, dep.contracts.ThesisAMM.abi, wallet),
    feed: new ethers.Contract(dep.contracts.PriceFeed.address, dep.contracts.PriceFeed.abi, wallet),
    wHSKAddr: dep.contracts.wHSK.address,
    mUSDTAddr: dep.contracts.mUSDT.address,
  };
  if (cmd === 'chat') {
    const q = process.argv.slice(3).join(' ') || 'status';
    console.log(await answerChat(ctx, q));
    return;
  }
  if (cmd === 'status') { await statusSummary(ctx); return; }
  if (cmd !== 'run') throw new Error(`perintah tidak dikenal: ${cmd} (pakai run | chat | status)`);
  const cfg = loadConfig();
  log(`Thesis agent mulai | wallet ${myAddress} | AMM ${dep.contracts.ThesisAMM.address}`);
  log(`Config: ambang sentimen ±${cfg.sentimentThreshold}, momentum ±${cfg.momentumThresholdPct}%/${cfg.momentumWindowMin} mnt, base ${cfg.baseSizeWHSK} wHSK, SL ${cfg.stopLossPct * 100}%, maxPos ${cfg.maxOpenPositions}, CB harian -${cfg.dailyLossLimitUSDT} mUSDT`);
  const ONCE = process.argv.includes('--once');
  if (ONCE) { await runCycle(ctx); log('Mode --once selesai.'); return; }
  const interval = parseInt(process.env.CYCLE_MS || '', 10) || cfg.cycleIntervalMs;
  for (;;) {
    try { await runCycle(ctx); } catch (e) { log('ERROR siklus:', e.message); }
    log(`Tidur ${interval / 1000} dtk...`);
    await sleep(interval);
  }
}
if (require.main === module) main().catch(e => { console.error('THESIS GAGAL:', e.message); process.exit(1); });
module.exports = { analyzeSentiment, scoreHeadline, momentumSignal, volScaledSize, loadConfig, loadState, answerChat };
