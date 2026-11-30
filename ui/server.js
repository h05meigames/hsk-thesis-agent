// Dashboard Thesis — server HTTP tanpa dependensi eksternal.
// Menyajikan UI posisi/P&L real-time + chat dengan agen + ubah parameter.
//   node ui/server.js  (PORT default 8080)
// Data dibaca dari agent/state.json & agent/config.json + baca on-chain (read-only).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { ethers } = require('ethers');

const ROOT = path.join(__dirname, '..');
const PORT = parseInt(process.env.PORT || '8080', 10);
const RPC_URL = process.env.RPC_URL || 'https://testnet.hsk.xyz';
const { loadState, loadConfig, answerChat } = require('../agent/thesis-agent.js');

const dep = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'deployments.json'), 'utf8'));
const provider = new ethers.JsonRpcProvider(RPC_URL);
const amm = new ethers.Contract(dep.contracts.ThesisAMM.address, dep.contracts.ThesisAMM.abi, provider);
const feed = new ethers.Contract(dep.contracts.PriceFeed.address, dep.contracts.PriceFeed.abi, provider);
const wHSK = new ethers.Contract(dep.contracts.wHSK.address, ['function balanceOf(address) view returns (uint256)'], provider);
const mUSDT = new ethers.Contract(dep.contracts.mUSDT.address, ['function balanceOf(address) view returns (uint256)'], provider);
const WALLET = dep.deployer;

function agentAlive() {
  try { execSync('pgrep -f "thesis-agent.js run" > /dev/null 2>&1'); return true; }
  catch (_) { return false; }
}
function today() { return new Date().toISOString().slice(0, 10); }

async function getState() {
  const state = loadState();
  const cfg = loadConfig();
  const [r0, r1] = await amm.getReserves();
  const poolPrice = parseFloat(ethers.formatUnits(await amm.getSpotPrice(), 18));
  const [fp] = await feed.getPrice();
  const oracle = parseFloat(ethers.formatUnits(fp, 18));
  const [bHSK, bWHSK, bMUSDT] = await Promise.all([
    provider.getBalance(WALLET), wHSK.balanceOf(WALLET), mUSDT.balanceOf(WALLET),
  ]);
  const open = state.positions.filter(p => p.status === 'open');
  const daily = state.dailyPnl[today()] || { realizedUSDT: 0, trades: 0 };
  const totalRealized = Object.values(state.dailyPnl).reduce((s, d) => s + d.realizedUSDT, 0);
  const unreal = open.reduce((s, p) => s + (poolPrice - p.entryPrice) * p.amountWHSK, 0);
  return {
    at: new Date().toISOString(), agentAlive: agentAlive(),
    network: { chainId: 133, name: 'HSK testnet', rpc: RPC_URL, explorer: 'https://testnet-explorer.hskchain.net' },
    wallet: WALLET,
    balances: { hsk: parseFloat(ethers.formatEther(bHSK)), whsk: parseFloat(ethers.formatUnits(bWHSK, 18)), musdt: parseFloat(ethers.formatUnits(bMUSDT, 18)) },
    prices: { oracle, pool: poolPrice, deviationPct: ((poolPrice - oracle) / oracle) * 100 },
    reserves: { whsk: parseFloat(ethers.formatUnits(r0, 18)), musdt: parseFloat(ethers.formatUnits(r1, 18)) },
    positions: open.map(p => ({ ...p, currentPrice: poolPrice, pnlUSDT: (poolPrice - p.entryPrice) * p.amountWHSK })),
    closedPositions: state.positions.filter(p => p.status === 'closed').slice(-10).reverse(),
    trades: state.trades.slice(-20).reverse(),
    pnl: { dailyRealizedUSDT: daily.realizedUSDT, dailyTrades: daily.trades, totalRealizedUSDT: totalRealized, unrealizedUSDT: unreal },
    circuitBreaker: daily.realizedUSDT <= -cfg.dailyLossLimitUSDT,
    lastCycle: state.lastCycle, config: cfg,
    contracts: { wHSK: dep.contracts.wHSK.address, mUSDT: dep.contracts.mUSDT.address, ThesisAMM: dep.contracts.ThesisAMM.address, PriceFeed: dep.contracts.PriceFeed.address },
  };
}

const CONFIG_FIELDS = {
  sentimentThreshold: { min: 1, max: 20, step: 0.5, label: 'Ambang sentimen (agregat)' },
  momentumThresholdPct: { min: 0.05, max: 2, step: 0.05, label: 'Ambang momentum (% / jendela)' },
  momentumWindowMin: { min: 5, max: 240, step: 5, label: 'Jendela momentum (menit)' },
  baseSizeWHSK: { min: 10, max: 2000, step: 10, label: 'Ukuran dasar posisi (wHSK)' },
  maxPositionWHSK: { min: 100, max: 10000, step: 100, label: 'Cap per posisi (wHSK)' },
  maxOpenPositions: { min: 1, max: 10, step: 1, label: 'Maks posisi terbuka' },
  stopLossPct: { min: 0.01, max: 0.2, step: 0.01, label: 'Stop-loss (fraksi, 0.04 = 4%)' },
  dailyLossLimitUSDT: { min: 10, max: 2000, step: 10, label: 'Batas rugi harian / circuit breaker (mUSDT)' },
};

const HTML = `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Thesis — AI Agent Trading (HSK testnet)</title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0d1117;color:#e6edf3;margin:0;padding:20px}
h1{font-size:22px;margin:0 0 4px}.sub{color:#8b949e;font-size:13px;margin-bottom:16px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:16px}
.card{background:#161b22;border:1px solid #30363d;border-radius:10px;padding:14px}
.card h3{margin:0 0 8px;font-size:13px;color:#8b949e;text-transform:uppercase;letter-spacing:.04em}
.big{font-size:26px;font-weight:700}.pos{color:#3fb950}.neg{color:#f85149}.mut{color:#8b949e;font-size:12px}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:6px 8px;border-bottom:1px solid #30363d;text-align:left;vertical-align:top}
th{color:#8b949e}section{margin-bottom:18px}
input,button{font:inherit}input[type=number]{width:110px;background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:6px;padding:5px 8px}
button{background:#238636;color:#fff;border:0;border-radius:6px;padding:7px 14px;cursor:pointer}button:hover{background:#2ea043}
#chatlog{white-space:pre-wrap;background:#0d1117;border:1px solid #30363d;border-radius:8px;padding:12px;min-height:80px;font-size:14px}
#q{width:70%;background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:6px;padding:8px}
.tag{display:inline-block;background:#1f6feb33;color:#79c0ff;border-radius:20px;padding:1px 9px;font-size:12px;margin-right:4px}
details summary{cursor:pointer;color:#79c0ff}
</style></head><body>
<h1>Thesis — agen trading narasi + momentum</h1>
<div class="sub">HSK Chain testnet (chain 133) · ThesisAMM milik sendiri · harga oracle CoinGecko · <span id="alive">…</span> · <span id="clock">…</span></div>
<div class="grid">
<div class="card"><h3>Harga oracle HSK</h3><div class="big" id="oracle">…</div><div class="mut">CoinGecko / PriceFeed on-chain</div></div>
<div class="card"><h3>Harga pool ThesisAMM</h3><div class="big" id="pool">…</div><div class="mut" id="dev">…</div></div>
<div class="card"><h3>Posisi terbuka</h3><div class="big" id="openct">…</div><div class="mut" id="exposure">…</div></div>
<div class="card"><h3>P&amp;L belum terealisasi</h3><div class="big" id="unreal">…</div><div class="mut" id="daily">…</div></div>
<div class="card"><h3>P&amp;L terealisasi (total)</h3><div class="big" id="realized">…</div><div class="mut" id="cb">…</div></div>
<div class="card"><h3>Saldo wallet</h3><div id="bal" style="font-size:14px;line-height:1.7">…</div></div>
</div>
<section class="card"><h3>Posisi terbuka — tiap posisi membawa thesis-nya</h3><div id="positions">…</div></section>
<section class="card"><h3>Siklus terakhir agen</h3><div id="cycle">…</div></section>
<section class="card"><h3>Riwayat trade</h3><div id="trades">…</div></section>
<section class="card"><h3>Chat dengan agen — tanya "kenapa kamu beli?"</h3>
<div id="chatlog">Tanya apa pun tentang posisi, thesis, P&amp;L, atau sentimen.</div><br>
<input id="q" placeholder="kenapa kamu beli?"><button onclick="ask()">Tanya</button>
<div class="mut" style="margin-top:6px">Contoh: kenapa kamu beli? · posisi · pnl · sentimen · harga</div></section>
<section class="card"><h3>Parameter — berlaku mulai siklus berikutnya (agen baca config tiap siklus)</h3>
<div id="cfgform">…</div><button onclick="saveCfg()">Simpan parameter</button> <span id="cfgsaved" class="mut"></span></section>
<script>
const FIELDS=${JSON.stringify(CONFIG_FIELDS)};
let CFG={};
const fmt=(n,d=2)=>(n>=0?'+':'')+Number(n).toFixed(d);
async function refresh(){
  const s=await (await fetch('/api/state')).json();
  document.getElementById('alive').textContent=s.agentAlive?'agen AKTIF (loop jalan)':'agen TIDAK jalan';
  document.getElementById('clock').textContent='update '+new Date(s.at).toLocaleTimeString('id-ID');
  document.getElementById('oracle').textContent='$'+s.prices.oracle;
  document.getElementById('pool').textContent=s.prices.pool+' mUSDT/wHSK';
  document.getElementById('dev').textContent='deviasi pool vs oracle '+s.prices.deviationPct.toFixed(2)+'% · reserve '+s.reserves.whsk.toLocaleString()+' wHSK / '+s.reserves.musdt.toLocaleString()+' mUSDT';
  document.getElementById('openct').textContent=s.positions.length+' posisi';
  document.getElementById('exposure').textContent='eksposur '+s.positions.reduce((a,p)=>a+p.amountWHSK,0).toFixed(0)+' wHSK';
  const u=document.getElementById('unreal');u.textContent=fmt(s.pnl.unrealizedUSDT)+' mUSDT';u.className='big '+(s.pnl.unrealizedUSDT>=0?'pos':'neg');
  const r=document.getElementById('realized');r.textContent=fmt(s.pnl.totalRealizedUSDT)+' mUSDT';r.className='big '+(s.pnl.totalRealizedUSDT>=0?'pos':'neg');
  document.getElementById('daily').textContent='hari ini '+fmt(s.pnl.dailyRealizedUSDT)+' mUSDT ('+s.pnl.dailyTrades+' trade)';
  document.getElementById('cb').textContent=s.circuitBreaker?'CIRCUIT BREAKER AKTIF — tidak ada entry baru hari ini':'circuit breaker tidak aktif';
  document.getElementById('bal').innerHTML='HSK '+s.balances.hsk.toFixed(4)+'<br>wHSK '+s.balances.whsk.toLocaleString()+'<br>mUSDT '+s.balances.musdt.toLocaleString();
  document.getElementById('positions').innerHTML=s.positions.length?s.positions.map(p=>
    '<div style="margin-bottom:10px"><b>'+p.id+'</b> · '+p.amountWHSK.toFixed(2)+' wHSK @ '+p.entryPrice+' → sekarang '+p.currentPrice+' · P&amp;L <b class="'+(p.pnlUSDT>=0?'pos':'neg')+'">'+fmt(p.pnlUSDT)+' mUSDT</b> · SL '+p.stopLoss.toFixed(4)+'<br><details><summary>thesis</summary>'+(p.thesis?p.thesis.summary:'')+'<br>'+(p.thesis&&p.thesis.headlines?p.thesis.headlines.map(h=>'“'+h.title+'” ('+h.source+', skor '+(h.score>0?'+':'')+h.score+')').join('<br>'):'')+'</details></div>').join('')
    :'Tidak ada posisi terbuka — dana dalam mUSDT, menunggu sinyal bullish.';
  document.getElementById('cycle').innerHTML=s.lastCycle?('Sentimen agregat <b>'+s.lastCycle.sentiment.toFixed(1)+' ('+s.lastCycle.sentimentSignal+')</b> · momentum <b>'+s.lastCycle.momentum.signal+' ('+s.lastCycle.momentum.changePct.toFixed(2)+'%)</b><br>Keputusan: '+s.lastCycle.decision+'<br><span class="mut">'+s.lastCycle.at+' · oracle $'+s.lastCycle.oracle+' ('+s.lastCycle.oracleSource+')</span>'):'Belum ada siklus.';
  document.getElementById('trades').innerHTML=s.trades.length?'<table><tr><th>Waktu</th><th>Jenis</th><th>Detail</th><th>P&amp;L</th></tr>'+s.trades.map(t=>'<tr><td>'+(t.at||t.openedAt||'').slice(0,19).replace('T',' ')+'</td><td>'+t.type+'</td><td>'+(t.type==='open'?('BUKA '+(t.amountWHSK||'').toFixed?t.amountWHSK.toFixed(2):t.amountWHSK)+' wHSK @ '+t.entryPrice+' · tx '+(t.entryTx||'').slice(0,18)+'…':'TUTUP '+t.id+' ('+t.reason+') @ '+t.closePrice)+'</td><td>'+(t.pnlUSDT!==undefined?fmt(t.pnlUSDT)+' mUSDT':'—')+'</td></tr>').join('')+'</table>':'Belum ada trade.';
  CFG=s.config;
  document.getElementById('cfgform').innerHTML=Object.entries(FIELDS).map(([k,f])=>'<div style="margin:6px 0"><label style="display:inline-block;width:340px">'+f.label+'</label><input type="number" id="cfg-'+k+'" value="'+CFG[k]+'" min="'+f.min+'" max="'+f.max+'" step="'+f.step+'"></div>').join('');
}
async function ask(){
  const q=document.getElementById('q').value.trim();if(!q)return;
  document.getElementById('chatlog').textContent='Thesis sedang berpikir…';
  const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q})});
  const j=await r.json();document.getElementById('chatlog').textContent=j.answer;
}
async function saveCfg(){
  const body={};for(const k of Object.keys(FIELDS)){const v=parseFloat(document.getElementById('cfg-'+k).value);if(!isNaN(v))body[k]=v;}
  const r=await fetch('/api/config',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const j=await r.json();document.getElementById('cfgsaved').textContent=j.ok?'Tersimpan — berlaku mulai siklus berikutnya.':'Gagal: '+(j.error||'?');
}
document.getElementById('q').addEventListener('keydown',e=>{if(e.key==='Enter')ask();});
refresh();setInterval(refresh,15000);
</script></body></html>`;

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.on('data', c => { b += c; if (b.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.url === '/' || req.url === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(HTML);
    }
    if (req.url === '/api/state' && req.method === 'GET') return sendJson(res, 200, await getState());
    if (req.url === '/api/config' && req.method === 'GET') return sendJson(res, 200, loadConfig());
    if (req.url === '/api/config' && req.method === 'POST') {
      const body = await readBody(req);
      const cfg = loadConfig();
      for (const [k, f] of Object.entries(CONFIG_FIELDS)) {
        if (typeof body[k] === 'number' && body[k] >= f.min && body[k] <= f.max) cfg[k] = body[k];
      }
      fs.writeFileSync(path.join(ROOT, 'agent', 'config.json'), JSON.stringify(cfg, null, 2));
      return sendJson(res, 200, { ok: true, config: cfg });
    }
    if (req.url === '/api/chat' && req.method === 'POST') {
      const body = await readBody(req);
      const q = (body.question || '').toString().slice(0, 500);
      if (!q) return sendJson(res, 400, { error: 'question kosong' });
      const ctx = { feed, amm };
      const answer = await answerChat(ctx, q);
      return sendJson(res, 200, { answer });
    }
    res.writeHead(404); res.end('not found');
  } catch (e) { sendJson(res, 500, { error: e.message }); }
});
server.listen(PORT, () => console.log(`Dashboard Thesis: http://localhost:${PORT}`));
