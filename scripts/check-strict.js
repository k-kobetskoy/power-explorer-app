// Runs tsc with strictNullChecks (tsconfig.strict.json) and fails only on errors
// in the folders listed in STRICT_FOLDERS. To widen the check, add a folder to
// STRICT_FOLDERS and to "include" in tsconfig.strict.json.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const STRICT_FOLDERS = [
  'src/app/platform',
  'src/app/services',
  'src/app/models',
];

const root = path.resolve(__dirname, '..');
const tscBin = require.resolve('typescript/bin/tsc');

const result = spawnSync(
  process.execPath,
  [tscBin, '-p', 'tsconfig.strict.json', '--pretty', 'false'],
  { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
);

function fail(message) {
  console.error(`check:strict failed: ${message}`);
  process.exit(1);
}

if (result.error) {
  fail(`could not run tsc: ${result.error.message}`);
}

const output = `${result.stdout}${result.stderr}`;
const lines = output.split(/\r?\n/).filter(line => line.trim() !== '');

// "path(line,col): error TSxxxx: message". Continuation lines are indented.
const fileDiagnostic = /^(.+?)\(\d+,\d+\): error TS\d+: /;
const strictPrefixes = STRICT_FOLDERS.map(folder => folder + '/');

const strictErrors = [];
let ignoredErrors = 0;
let otherDiagnostics = 0;

for (const line of lines) {
  const match = fileDiagnostic.exec(line);
  if (!match) {
    if (/^\s/.test(line)) {
      continue;
    }
    otherDiagnostics++;
    console.error(line);
    continue;
  }
  const file = path.relative(root, path.resolve(root, match[1])).split(path.sep).join('/');
  if (strictPrefixes.some(prefix => file.startsWith(prefix))) {
    strictErrors.push(line);
  } else if (/\.ts$/.test(file)) {
    ignoredErrors++;
  } else {
    // An error in a config file (tsconfig*.json) means the check itself is broken
    otherDiagnostics++;
    console.error(line);
  }
}

if (otherDiagnostics > 0) {
  fail('tsc reported errors that are not tied to a source file (config error or crash), so nothing was checked.');
}

if (result.status !== 0 && strictErrors.length === 0 && ignoredErrors === 0) {
  fail(`tsc exited with code ${result.status} without any diagnostics.`);
}

if (strictErrors.length > 0) {
  strictErrors.forEach(line => console.error(line));
  fail(`${strictErrors.length} error(s) in: ${STRICT_FOLDERS.join(', ')}`);
}

console.log(
  `check:strict passed for ${STRICT_FOLDERS.join(', ')} (${ignoredErrors} error(s) in other files ignored).`
);
