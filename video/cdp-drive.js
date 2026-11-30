// Driver CDP untuk video demo Thesis — menjalankan aksi browser selagi ffmpeg merekam.
// Node 24 punya WebSocket global; tidak butuh dependensi.
// Usage: TX_HASH=0x... node video/cdp-drive.js
// Prasyarat: Chromium Playwright sudah jalan di DISPLAY=:99 dengan
//   --remote-debugging-port=9223 dan membuka http://localhost:8080
const CDP_HTTP = 'http://localhost:9223/json';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getPageWs() {
  const targets = await (await fetch(CDP_HTTP)).json();
  const page = targets.find(t => t.type === 'page');
  if (!page) throw new Error('tidak ada target page di CDP');
  return page.webSocketDebuggerUrl;
}

let idSeq = 0;
const pending = new Map();
function send(ws, method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++idSeq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evalJs(ws, expr) {
  const r = await send(ws, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('evaluate gagal: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result && r.result.value;
}
async function shot(ws, label, ms) {
  console.log(`[${new Date().toISOString()}] ${label}`);
  await sleep(ms);
}

async function main() {
  const txHash = process.env.TX_HASH || '';
  const ws = new WebSocket(await getPageWs());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id).resolve(msg.result || {});
      pending.delete(msg.id);
    }
  };
  await send(ws, 'Page.enable');
  await send(ws, 'Runtime.enable');

  // 1. Dashboard atas (kartu harga + saldo + status agen).
  await evalJs(ws, `window.scrollTo(0,0)`);
  await shot(ws, 'SHOT 1 — dashboard atas', 14000);

  // 2. Scroll ke siklus terakhir agen.
  await evalJs(ws, `document.querySelector('#cycle').scrollIntoView({behavior:'smooth',block:'center'})`);
  await shot(ws, 'SHOT 2 — siklus terakhir (sentimen + keputusan)', 12000);

  // 3. Scroll ke posisi + riwayat trade.
  await evalJs(ws, `document.querySelector('#positions').scrollIntoView({behavior:'smooth',block:'center'})`);
  await shot(ws, 'SHOT 3a — posisi terbuka + thesis', 9000);
  await evalJs(ws, `document.querySelector('#trades').scrollIntoView({behavior:'smooth',block:'center'})`);
  await shot(ws, 'SHOT 3b — riwayat trade', 9000);

  // 4. Explorer: buka tx trade pertama (bila TX_HASH diisi).
  if (txHash) {
    await send(ws, 'Page.navigate', { url: `https://testnet-explorer.hskchain.net/tx/${txHash}` });
    await shot(ws, 'SHOT 3c — tx di explorer (menunggu load)', 12000);
    await send(ws, 'Page.navigate', { url: 'http://localhost:8080' });
    await sleep(5000);
  }

  // 5. Chat: tanya kenapa beli.
  await evalJs(ws, `document.querySelector('#chatlog').scrollIntoView({behavior:'smooth',block:'center'})`);
  await sleep(2000);
  await evalJs(ws, `const q=document.querySelector('#q'); q.value='kenapa kamu beli?'; q.focus(); ask();`);
  await shot(ws, 'SHOT 4 — chat "kenapa kamu beli?" (menunggu jawaban)', 10000);

  // 6. Kembali ke atas, diam sejenak untuk end card.
  await evalJs(ws, `window.scrollTo({top:0,behavior:'smooth'})`);
  await shot(ws, 'SHOT 5 — penutup', 6000);

  ws.close();
  console.log('CDP drive selesai.');
}
main().catch(e => { console.error('CDP DRIVE GAGAL:', e.message); process.exit(1); });
