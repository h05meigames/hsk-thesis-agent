const { ethers } = require('ethers');
const fs = require('fs');
const wallet = ethers.Wallet.createRandom();
const data = { address: wallet.address, privateKey: wallet.privateKey, mnemonic: wallet.mnemonic.phrase, createdAt: new Date().toISOString(), chainId: 133, network: 'HSK testnet' };
fs.writeFileSync('wallet.json', JSON.stringify(data, null, 2));
fs.chmodSync('wallet.json', 0o600);
console.log('ADDRESS:', wallet.address);
