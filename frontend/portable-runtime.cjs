const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {getCurrentFuseWire} = require('@electron/fuses');

const root = path.resolve(__dirname, '..');
const portableExe = path.join(root, 'LeatherCad-portable', 'LeatherCAD.exe');
const manifest = path.join(root, 'portable-runtime.json');
const distribution = path.join(__dirname, 'node_modules', 'electron', 'dist');

function hashFile(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let count;
    while ((count = fs.readSync(fd, buffer)) > 0) hash.update(buffer.subarray(0, count));
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

function fingerprint() {
  const hash = crypto.createHash('sha256');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
  const builder = JSON.parse(fs.readFileSync(require.resolve('electron-builder/package.json'), 'utf8'));
  hash.update(JSON.stringify([1, pkg.name, pkg.version, pkg.main, pkg.build, pkg.dependencies, builder.version]));
  hash.update(hashFile(path.join(root, 'LeatherCAD-app.ico')));
  function visit(directory) {
    for (const name of fs.readdirSync(directory).sort()) {
      const file = path.join(directory, name);
      if (fs.statSync(file).isDirectory()) visit(file);
      else {
        hash.update(path.relative(distribution, file).replaceAll('\\', '/'));
        hash.update(hashFile(file));
      }
    }
  }
  visit(distribution);
  return hash.digest('hex');
}

async function main() {
  if (!fs.existsSync(portableExe)) return 2;
  const fuses = await getCurrentFuseWire(portableExe);
  // An executable with embedded ASAR validation requires a matching full package.
  const canReuse = fuses.version === '1' && fuses[4] === 48;
  const current = {version: 1, fingerprint: fingerprint(), exeSha256: hashFile(portableExe)};
  if (process.argv[2] === 'record') {
    fs.writeFileSync(manifest, JSON.stringify(current, null, 2) + '\n');
    return 0;
  }
  if (!canReuse || !fs.existsSync(manifest)) return 2;
  const saved = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  return saved.version === current.version && saved.fingerprint === current.fingerprint &&
    saved.exeSha256 === current.exeSha256 ? 0 : 2;
}

main().then(code => { process.exitCode = code; }).catch(error => {
  console.error('Не удалось проверить portable runtime', error);
  process.exitCode = 1;
});
