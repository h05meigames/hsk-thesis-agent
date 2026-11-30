// Seed likuiditas awal AMM: approve + addLiquidity.
// Rasio default: 100.000 wHSK : 8.000 mUSDT -> harga awal 0,08 mUSDT/wHSK (mendekati harga pasar HSK).
// Override: SEED_WHSK=100000 SEED_MUSDT=8000 node scripts/seed.js
// Usage: node scripts/seed.js
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');

const ROOT = path.join(__dirname, '..');
const RPC_URL = process.env.RPC_URL || 'https://testnet.hsk.xyz';

async function main() {
  const walletData = JSON.parse(fs.readFileSync(path.join(ROOT, 'wallet.json'), 'utf8'));
  const dep = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'deployments.json'), 'utf8'));
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.NonceManager(new ethers.Wallet(walletData.privateKey, provider));
  const myAddress = await wallet.getAddress();
  const ammAddr = dep.contracts.ThesisAMM.address;

  const amount0 = ethers.parseUnits(process.env.SEED_WHSK || '100000', 18);
  const amount1 = ethers.parseUnits(process.env.SEED_MUSDT || '8000', 18);
  console.log(`Seed ${ethers.formatUnits(amount0, 18)} wHSK + ${ethers.formatUnits(amount1, 18)} mUSDT ke AMM ${ammAddr}`);
  console.log(`Harga awal pool: ${Number(ethers.formatUnits(amount1, 18)) / Number(ethers.formatUnits(amount0, 18))} mUSDT/wHSK`);

  const erc20Abi = dep.contracts.wHSK.abi;
  const wHSK = new ethers.Contract(dep.contracts.wHSK.address, erc20Abi, wallet);
  const mUSDT = new ethers.Contract(dep.contracts.mUSDT.address, erc20Abi, wallet);
  const ammAbi = dep.contracts.ThesisAMM.abi;
  const amm = new ethers.Contract(ammAddr, ammAbi, wallet);

  for (const [label, c, amt] of [['wHSK', wHSK, amount0], ['mUSDT', mUSDT, amount1]]) {
    const bal = await c.balanceOf(myAddress);
    if (bal < amt) throw new Error(`Saldo ${label} kurang: ${ethers.formatUnits(bal, 18)} < ${ethers.formatUnits(amt, 18)}`);
    const tx = await c.approve(ammAddr, amt);
    await tx.wait();
    console.log(`Approve ${label} OK (tx ${tx.hash})`);
  }
  const tx = await amm.addLiquidity(amount0, amount1);
  console.log('addLiquidity tx kirim:', tx.hash);
  const receipt = await tx.wait();
  console.log(`addLiquidity OK (block ${receipt.blockNumber}, gas ${receipt.gasUsed})`);
  const [r0, r1] = await amm.getReserves();
  const price = await amm.getSpotPrice();
  console.log(`Reserves: ${ethers.formatUnits(r0, 18)} wHSK / ${ethers.formatUnits(r1, 18)} mUSDT`);
  console.log(`Harga spot pool: ${ethers.formatUnits(price, 18)} mUSDT/wHSK`);
  console.log('LP shares wallet:', ethers.formatUnits(await amm.sharesOf(myAddress), 18));
  fs.writeFileSync(path.join(ROOT, 'contracts', 'seed.json'), JSON.stringify({
    amm: ammAddr, amountWHSK: ethers.formatUnits(amount0, 18), amountMUSDT: ethers.formatUnits(amount1, 18),
    txHash: tx.hash, blockNumber: receipt.blockNumber, seededAt: new Date().toISOString(),
  }, null, 2));
  console.log('Seed info tersimpan di contracts/seed.json');
}

main().catch(e => { console.error('SEED GAGAL:', e.message); process.exit(1); });
