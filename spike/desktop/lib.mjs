// PER-230 spike, throwaway. Shared helpers of the desktop checks.
import { _electron as electron } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function launch(mode, { tabs = 2, rows } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pe-spike-'));
  const env = { ...process.env, SPIKE_USERDATA: userData, SPIKE_MODE: mode, SPIKE_TABS: String(tabs) };
  if (rows) env.SPIKE_ROWS = String(rows);
  delete env.ELECTRON_START_URL; delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: [path.join(ROOT, 'spike', 'desktop', 'main.js')], cwd: ROOT, env });
  const close = async () => { await app.close().catch(() => {}); fs.rmSync(userData, { recursive: true, force: true }); };
  return { app, userData, close };
}

export const spikeLog = app => app.evaluate(() => globalThis.__spike.log);
export const metrics = app => app.evaluate(({ app }) => app.getAppMetrics().map(m => ({ pid: m.pid, type: m.type, name: m.name, ws: m.memory.workingSetSize, priv: m.memory.privateBytes, cpu: m.cpu.percentCPUUsage })));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function waitForApp(frame) {
  await frame.locator('.cm-content').waitFor({ timeout: 30000 });
}

import { execFileSync } from 'child_process';
export function screenshotScreen(file) {
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'spike', 'desktop', 'screenshot.ps1'), '-Path', file]);
}
