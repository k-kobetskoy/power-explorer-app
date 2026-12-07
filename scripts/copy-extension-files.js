// Completes the output of the `extension` build: manifest, service worker and icons
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const sourceDir = path.join(root, 'extension');
const targetDir = path.join(root, 'dist-extension');

if (!fs.existsSync(path.join(targetDir, 'index.html'))) {
  console.error(`No build found in ${targetDir}`);
  process.exit(1);
}

fs.cpSync(sourceDir, targetDir, { recursive: true });

// The small icons already exist among the web icons of the app
for (const size of [16, 32]) {
  fs.copyFileSync(path.join(root, `src/favicon-${size}x${size}.png`), path.join(targetDir, `icons/icon-${size}.png`));
}

// The version of the extension is the version of the app
const manifestPath = path.join(targetDir, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.version = require(path.join(root, 'package.json')).version;
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Extension ${manifest.version} is ready in ${targetDir}`);
