// Run with `npm run test:e2e-lock`. Every test works on a folder of its own, never on the build of the repository.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { markProductionBuild, rendererBuildIsDue } from './e2e-common.mjs';

const ENTRY = 'dist/power-explorer/index.html';
const SOURCE = 'src/app/app.component.ts';
const MARK = 'dist/power-explorer/build-configuration.txt';

describe('whether e2e has to build the window again', () => {
  let root;

  function put(file, content = '') {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }

  /** Sets the time of a file and of the folders above it, as a folder counts for its newest content */
  function age(file, seconds) {
    const time = new Date(Date.now() - seconds * 1000);
    for (let path = file; path !== '.'; path = dirname(path)) utimesSync(join(root, path), time, time);
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'power-explorer-build-'));
    put(SOURCE);
    age(SOURCE, 100);
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('builds when there is no dist/', () => {
    assert.equal(rendererBuildIsDue(root), true);
  });

  it('builds when the output has no mark', () => {
    put(ENTRY);
    assert.equal(rendererBuildIsDue(root), true);
  });

  it('builds when the mark names another configuration', () => {
    put(ENTRY);
    put(MARK, 'development\n');
    assert.equal(rendererBuildIsDue(root), true);
  });

  it('builds when a source is newer than the output', () => {
    put(ENTRY);
    markProductionBuild(root);
    age(ENTRY, 200);
    assert.equal(rendererBuildIsDue(root), true);
  });

  it('keeps a marked production build that is newer than the sources', () => {
    put(ENTRY);
    markProductionBuild(root);
    assert.equal(rendererBuildIsDue(root), false);
  });
});
