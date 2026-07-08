const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const extensionDir = path.join(root, 'extension');
const distDir = path.join(root, 'dist');
const buildDir = path.join(root, 'build');
const keyPath = path.join(buildDir, 'extension.pem');
const generatedCrx = path.join(root, 'extension.crx');
const generatedPem = path.join(root, 'extension.pem');
const outputCrx = path.join(distDir, 'mac-authenticator-extension.crx');

const chromeCandidates = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium'
];

const chrome = chromeCandidates.find((candidate) => fs.existsSync(candidate));
if (!chrome) {
  console.error('Could not find Chrome, Edge, or Chromium to pack the extension.');
  process.exit(1);
}

fs.mkdirSync(distDir, { recursive: true });
fs.mkdirSync(buildDir, { recursive: true });

const args = [`--pack-extension=${extensionDir}`];
if (fs.existsSync(keyPath)) {
  args.push(`--pack-extension-key=${keyPath}`);
}

const result = spawnSync(chrome, args, {
  cwd: root,
  stdio: 'inherit'
});

if (result.status !== 0) {
  process.exit(result.status || 1);
}

if (!fs.existsSync(generatedCrx)) {
  console.error(`Chrome did not create ${generatedCrx}.`);
  process.exit(1);
}

fs.renameSync(generatedCrx, outputCrx);
if (fs.existsSync(generatedPem) && !fs.existsSync(keyPath)) {
  fs.renameSync(generatedPem, keyPath);
}

console.log(`Packed extension: ${outputCrx}`);
console.log(`Private key: ${keyPath}`);
