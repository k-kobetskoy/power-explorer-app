// PER-230 spike, throwaway.
import { sleep } from './lib.mjs';

export const XML = '<fetch><entity name="account"><attribute name="name"/><attribute name="accountnumber"/><attribute name="telephone1"/><attribute name="emailaddress1"/><attribute name="address1_city"/><attribute name="address1_country"/><attribute name="websiteurl"/><attribute name="description"/></entity></fetch>';

/** Puts the query into the editor of a frame or page, parses it. Focus ends in that frame. */
export async function loadQuery(page, frame, xml = XML) {
  await frame.locator('.cm-content').click();
  await page.keyboard.press('Control+A'); await page.keyboard.press('Delete');
  await frame.evaluate(t => { const d = new DataTransfer(); d.setData('text/plain', t); document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, xml);
  await frame.getByRole('button', { name: 'Parse' }).click();
  await sleep(600);
}

/** Clicks Execute without moving the focus */
export const executeNoFocus = frame => frame.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Execute');
  b.click();
});

/** Installs the probes: key latency, event loop gaps and long tasks, readable with readProbe */
export const installProbe = frame => frame.evaluate(() => {
  const p = window.__probe = { keys: [], gaps: [], longtasks: [] };
  document.addEventListener('keydown', e => p.keys.push(performance.now() - e.timeStamp), true);
  let last = performance.now();
  p.timer = setInterval(() => { const n = performance.now(); p.gaps.push(n - last); last = n; }, 5);
  try { new PerformanceObserver(l => l.getEntries().forEach(e => p.longtasks.push(Math.round(e.duration)))).observe({ entryTypes: ['longtask'] }); } catch { }
});
export const resetProbe = frame => frame.evaluate(() => { const p = window.__probe; p.keys = []; p.gaps = []; p.longtasks = []; });
export const readProbe = frame => frame.evaluate(() => {
  const p = window.__probe;
  const stat = a => { const s = [...a].sort((x, y) => x - y); const q = f => s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(f * s.length))]) : null; return { n: s.length, p50: q(0.5), p95: q(0.95), max: s.length ? Math.round(s[s.length - 1]) : null }; };
  return { keyLatencyMs: stat(p.keys), loopGapMs: stat(p.gaps), longTasksMs: p.longtasks.slice(0, 20), longTaskCount: p.longtasks.length };
});

export function collectErrors(page) {
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message.slice(0, 200)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300)); });
  return errors;
}
