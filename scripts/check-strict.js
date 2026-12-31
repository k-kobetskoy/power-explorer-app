// Runs tsc with strictNullChecks over the code (tsconfig.strict.json) and over the specs
// (tsconfig.strict.spec.json), and type checks e2e/. Fails on any error. Every *.ts file in src/app is checked.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const CONFIGS = [
  'tsconfig.strict.json',
  'tsconfig.strict.spec.json',
  // Not strict: this is the only type check of the e2e tests, as Playwright runs them without one
  'e2e/tsconfig.json',
];

const root = path.resolve(__dirname, '..');
const tscBin = require.resolve('typescript/bin/tsc');

function fail(message) {
  console.error(`check:strict failed: ${message}`);
  process.exit(1);
}

// "path(line,col): error TSxxxx: message". Continuation lines are indented.
const fileDiagnostic = /^(.+?)\(\d+,\d+\): error TS\d+: /;

// A Set: a file reached from the code and from the specs reports the same error twice
const strictErrors = new Set();
let otherDiagnostics = 0;

for (const config of CONFIGS) {
  const result = spawnSync(
    process.execPath,
    [tscBin, '-p', config, '--pretty', 'false'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );

  if (result.error) {
    fail(`could not run tsc for ${config}: ${result.error.message}`);
  }

  const output = `${result.stdout}${result.stderr}`;
  const lines = output.split(/\r?\n/).filter(line => line.trim() !== '');
  let configErrors = 0;
  let configOtherDiagnostics = 0;

  for (const line of lines) {
    const match = fileDiagnostic.exec(line);
    if (!match) {
      if (/^\s/.test(line)) {
        continue;
      }
      configOtherDiagnostics++;
      console.error(line);
      continue;
    }
    configErrors++;
    const file = path.relative(root, path.resolve(root, match[1])).split(path.sep).join('/');
    if (/\.ts$/.test(file)) {
      strictErrors.add(line);
    } else {
      // An error in a config file (tsconfig*.json) means the check itself is broken
      configOtherDiagnostics++;
      console.error(line);
    }
  }

  if (result.status !== 0 && configErrors === 0 && configOtherDiagnostics === 0) {
    fail(`tsc exited with code ${result.status} for ${config} without any diagnostics.`);
  }
  otherDiagnostics += configOtherDiagnostics;
}

if (otherDiagnostics > 0) {
  fail('tsc reported errors that are not tied to a source file (config error or crash), so nothing was checked.');
}

if (strictErrors.size > 0) {
  strictErrors.forEach(line => console.error(line));
  fail(`${strictErrors.size} error(s)`);
}

console.log('check:strict passed for all files in src/app, specs included, and for e2e/.');
