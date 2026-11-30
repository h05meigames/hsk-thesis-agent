// Compile semua kontrak di contracts/ dengan solc (npm) -> contracts/compiled/*.json {abi, bytecode}
const fs = require('fs');
const path = require('path');
const solc = require('solc');

const contractsDir = path.join(__dirname, '..', 'contracts');
const outDir = path.join(contractsDir, 'compiled');
fs.mkdirSync(outDir, { recursive: true });

const sources = {};
for (const f of fs.readdirSync(contractsDir).filter(f => f.endsWith('.sol'))) {
  sources[f] = { content: fs.readFileSync(path.join(contractsDir, f), 'utf8') };
}
const input = { language: 'Solidity', sources, settings: { optimizer: { enabled: true, runs: 200 }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } } };
const output = JSON.parse(solc.compile(JSON.stringify(input)));
if (output.errors) {
  for (const e of output.errors) console.log(e.severity.toUpperCase() + ':', e.formattedMessage);
  if (output.errors.some(e => e.severity === 'error')) process.exit(1);
}
for (const [file, contracts] of Object.entries(output.contracts)) {
  for (const [name, c] of Object.entries(contracts)) {
    const out = { contractName: name, sourceFile: file, abi: c.abi, bytecode: '0x' + c.evm.bytecode.object };
    fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(out, null, 2));
    console.log(`OK ${name} (${file}) bytecode=${c.evm.bytecode.object.length / 2} bytes`);
  }
}
console.log('Compiled artifacts di contracts/compiled/');
