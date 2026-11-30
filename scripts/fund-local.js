const { ethers } = require('ethers');
(async () => {
  const provider = new ethers.JsonRpcProvider('http://127.0.0.1:8545');
  const funder = new ethers.Wallet('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80', provider);
  const tx = await funder.sendTransaction({ to: '0xb17EA6c92F8D1b9Af4Dbe45d0c583f3770Ed0cf9', value: ethers.parseEther('10') });
  await tx.wait();
  console.log('Funded, tx', tx.hash, 'saldo:', ethers.formatEther(await provider.getBalance('0xb17EA6c92F8D1b9Af4Dbe45d0c583f3770Ed0cf9')));
})();
