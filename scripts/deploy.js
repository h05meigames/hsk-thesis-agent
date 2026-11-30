// Deploy kontrak Thesis ke HSK testnet (chain 133) — atau RPC lain via env RPC_URL.
// Usage: node scripts/deploy.js
// Output: contracts/deployments.json { alamat, tx hash, ABI }
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');

const ROOT = path.join(__dirname, '..');
const RPC_URL = process.env.RPC_URL || 'https://testnet.hsk.xyz';
const CHAIN_ID = parseInt(process.env.CHAIN_ID || '133', 10);
const INITIAL_PRICE = process.env.INITIAL_PRICE || '0.08'; // mUSDT per wHSK

function loadArtifact(name) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'compiled', `${name}.json`), 'utf8'));
}

async function main() {
  const walletData = JSON.parse(fs.readFileSync(path.join(ROOT, 'wallet.json'), 'utf8'));
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const net = await provider.getNetwork();
  console.log(`RPC: ${RPC_URL} chainId=${net.chainId}`);
  if (Number(net.chainId) !== CHAIN_ID) throw new Error(`chainId salah: ${net.chainId}, harap ${CHAIN_ID}`);
  const wallet = new ethers.NonceManager(new ethers.Wallet(walletData.privateKey, provider));
  const myAddress = await wallet.getAddress();
  console.log('Deployer:', myAddress);
  const bal = await provider.getBalance(myAddress);
  console.log('Saldo HSK:', ethers.formatEther(bal));
  if (bal === 0n) throw new Error('Saldo 0 — klaim faucet dulu (lihat STAGE2-REPORT.md)');

  const deployments = { network: 'HSK testnet', chainId: CHAIN_ID, rpc: RPC_URL, deployer: myAddress, deployedAt: new Date().toISOString(), contracts: {} };

  async function deploy(key, artifactName, args) {
    const art = loadArtifact(artifactName);
    const factory = new ethers.ContractFactory(art.abi, art.bytecode, wallet);
    console.log(`\nDeploy ${key} (${artifactName})...`);
    const contract = await factory.deploy(...args);
    const txHash = contract.deploymentTransaction().hash;
    console.log('  tx kirim:', txHash);
    await contract.waitForDeployment();
    const addr = await contract.getAddress();
    const receipt = await contract.deploymentTransaction().wait();
    console.log(`  OK ${key} di ${addr} (block ${receipt.blockNumber}, gas ${receipt.gasUsed})`);
    deployments.contracts[key] = { address: addr, txHash, blockNumber: receipt.blockNumber, abi: art.abi };
    return contract;
  }

  const wHSK = await deploy('wHSK', 'MockERC20', ['Wrapped HSK (mock)', 'wHSK']);
  const mUSDT = await deploy('mUSDT', 'MockERC20', ['Mock USDT', 'mUSDT']);

  // Mint awal 1.000.000 token mock masing-masing ke deployer
  const mintAmount = ethers.parseUnits('1000000', 18);
  const mintTxHashes = {};
  for (const [label, c] of [['wHSK', wHSK], ['mUSDT', mUSDT]]) {
    const tx = await c.mint(myAddress, mintAmount);
    await tx.wait();
    mintTxHashes[label] = tx.hash;
    console.log(`Mint 1.000.000 ${label} ke deployer, tx ${tx.hash}`);
  }
  deployments.minted = { wHSK: '1000000', mUSDT: '1000000', to: myAddress, txHashes: mintTxHashes };

  await deploy('ThesisAMM', 'ThesisAMM', [await wHSK.getAddress(), await mUSDT.getAddress()]);
  const initialPrice = ethers.parseUnits(INITIAL_PRICE, 18);
  await deploy('PriceFeed', 'PriceFeed', [myAddress, initialPrice]);

  const outPath = path.join(ROOT, 'contracts', 'deployments.json');
  fs.writeFileSync(outPath, JSON.stringify(deployments, null, 2));
  console.log(`\nDeployments tersimpan di ${outPath}`);
  for (const [k, v] of Object.entries(deployments.contracts)) {
    console.log(`  ${k}: ${v.address} (tx ${v.txHash})`);
  }
}

main().catch(e => { console.error('DEPLOY GAGAL:', e.message); process.exit(1); });
