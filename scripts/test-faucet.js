// Uji endpoint faucet resmi HSK (faucet-api.hashkeychain.net).
// Meniru request client web: HMAC-SHA256 signing + POST /api/faucet/drip {token, address}.
// Token reCAPTCHA v2 TIDAK tersedia dari script (hanya widget browser) -> uji dengan token kosong/dummy
// untuk mendokumentasikan respons server secara pasti.
const crypto = require('crypto');
const ADDRESS = '0xb17EA6c92F8D1b9Af4Dbe45d0c583f3770Ed0cf9';

async function getEnvs() {
  const r = await fetch('https://faucet.hskchain.net/envs.js');
  const t = await r.text();
  const api = t.match(/VITE_FAUCET_API_URL:\s*"([^"]+)"/)[1];
  const user = t.match(/VITE_HMAC_USERNAME:\s*"([^"]+)"/)[1];
  const secret = t.match(/VITE_HMAC_SECRET:\s*"([^"]+)"/)[1];
  return { api, user, secret };
}

function signHeaders(method, url, user, secret) {
  const date = new Date().toUTCString();
  const canonical = `x-date: ${date}\n${method.toUpperCase()} ${url} HTTP/1.1`;
  const sig = crypto.createHmac('sha256', secret).update(canonical).digest('base64');
  return {
    'Content-Type': 'application/json',
    'X-Signature': `hmac username="${user}", algorithm="hmac-sha256", headers="x-date request-line", signature="${sig}"`,
    'X-Timestamp': date,
  };
}

(async () => {
  const { api, user, secret } = await getEnvs();
  console.log('Faucet API:', api);
  for (const token of ['', 'dummy-token']) {
    const url = `${api}/api/faucet/drip`;
    const body = JSON.stringify({ token, address: ADDRESS });
    const res = await fetch(url, { method: 'POST', headers: signHeaders('POST', url, user, secret), body });
    const text = await res.text();
    console.log(`\n--- token=${token === '' ? '(kosong)' : token} -> HTTP ${res.status} ---`);
    console.log(text.slice(0, 500));
  }
  // Cek saldo saat ini
  const bal = await fetch('https://testnet.hsk.xyz', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [ADDRESS, 'latest'] }) }).then(r => r.json());
  console.log('\nSaldo HSK wallet uji:', (parseInt(bal.result, 16) / 1e18), 'HSK');
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
