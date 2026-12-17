#!/usr/bin/env node
/**
 * Verify the REAL local creation API end-to-end in a browser:
 * upload an existing transparent illustration -> POST /api/create -> server
 * runs pipeline/create_character.mjs (clean_alpha + LumiMotion local draft)
 * -> polls /api/jobs/:id -> opens the new model in the workbench -> ZIP 200.
 * (Uses an uploaded image so no gen-image call is spent.)
 */
import { chromium } from '/tmp/pwtest/node_modules/playwright-core/index.mjs';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const BASE = (process.argv[2] || 'http://127.0.0.1:3180').replace(/\/$/, '');
const CHROME = '/root/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-gpu-blocklist', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
const badResponses = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 240)); });
page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 240)));
page.on('response', (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`); });

const out = { baseUrl: BASE, checks: {}, consoleErrors, pageErrors, badResponses };
const failures = [];
const check = (name, cond, detail) => {
  out.checks[name] = cond ? true : { pass: false, detail };
  if (!cond) failures.push(`${name}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
};

try {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="backend-mode"]')?.textContent?.includes('本地管线已连接'), null, { timeout: 15000 });
  check('mode-pill-local', true, '');

  await page.setInputFiles('[data-testid="create-file"]', resolve(ROOT, 'pipeline/clean/nova.png'));
  await page.waitForSelector('.upload-preview img', { timeout: 5000 });
  await page.fill('[data-testid="create-name"]', '本地测试角色');
  await page.fill('[data-testid="create-prompt"]', '用上传的银发少女立绘直接建模，验证本地创建 API 与管线');
  await page.locator('[data-testid="create-submit"]').click();
  await page.waitForSelector('[data-testid="create-progress"]', { timeout: 5000 });
  const progressSnapshots = [];
  const started = Date.now();
  let resultSeen = false;
  while (Date.now() - started < 200000) {
    const done = await page.locator('[data-testid="create-result"]').count();
    if (done > 0) { resultSeen = true; break; }
    const err = await page.locator('[data-testid="create-error"]').count();
    if (err > 0) throw new Error('create-error: ' + (await page.locator('[data-testid="create-error"]').innerText()));
    const txt = await page.locator('[data-testid="create-progress"]').innerText().catch(() => '');
    if (txt && progressSnapshots[progressSnapshots.length - 1] !== txt.split('\n')[0]) progressSnapshots.push(txt.split('\n')[0]);
    await page.waitForTimeout(1500);
  }
  out.checks.progressSnapshots = progressSnapshots;
  out.checks.elapsedSec = Math.round((Date.now() - started) / 1000);
  check('local-result-appears', resultSeen, progressSnapshots);

  const resultText = (await page.locator('[data-testid="create-result"]').innerText()).trim();
  out.checks.resultText = resultText.slice(0, 320);
  check('local-result-tag', /本地管线 · 已生成/.test(resultText), resultText.slice(0, 120));
  check('local-result-stats', /30 参数/.test(resultText) && /6 动作/.test(resultText) && /8 表情/.test(resultText), resultText.slice(0, 200));
  // job logs should mention the local LumiMotion step
  await page.locator('.progress-logs summary').click().catch(() => {});
  const logs = await page.locator('.progress-logs pre').innerText().catch(() => '');
  out.checks.logSnippet = logs.split('\n').slice(-4);
  check('local-logs-lumimotion', /LumiMotion 完成/.test(logs), logs.slice(-200));
  await page.locator('[data-testid="create-result"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await page.screenshot({ path: resolve(ROOT, 'docs/preview-local-create-result.png') });

  await page.locator('[data-testid="result-open"]').click();
  await page.waitForFunction(() => window.__dwDebug && window.__dwDebug.ready === true && (window.__dwDebug.characterId || '').startsWith('oc-'), null, { timeout: 45000 });
  await page.waitForTimeout(700);
  const studio = await page.evaluate(() => ({
    ready: window.__dwDebug.ready,
    characterId: window.__dwDebug.characterId,
    modelUrl: window.__dwDebug.modelUrl,
    ratio: window.__dwDebug.opaqueRatio(),
    hash: location.hash,
    title: document.querySelector('.studio-heading h1')?.textContent?.trim(),
    downloadHref: document.querySelector('[data-testid="download-model"]')?.getAttribute('href'),
  }));
  // take another sample of opaque ratio if slow
  if (studio.ratio < 0.04) {
    await page.waitForTimeout(800);
    studio.ratio = await page.evaluate(() => window.__dwDebug.opaqueRatio());
  }
  out.checks.studio = studio;
  check('local-model-renders', studio.ready && studio.ratio > 0.04, studio);
  check('local-model-url', /\/models\/oc-[^/]+\/.*\.model3\.json$/.test(studio.modelUrl), studio.modelUrl);
  const zipResp = await page.request.get(`${BASE}${studio.downloadHref}`);
  const zipBuf = await zipResp.body();
  out.checks.zip = { status: zipResp.status(), bytes: zipBuf.length, magic: zipBuf.slice(0, 2).toString() };
  check('local-zip-200', zipResp.status() === 200 && zipBuf.length > 1000000 && zipBuf.slice(0, 2).toString() === 'PK', out.checks.zip);
  await page.screenshot({ path: resolve(ROOT, 'docs/preview-local-create.png') });
} catch (err) {
  failures.push('exception: ' + String(err?.stack || err));
  out.exception = String(err?.stack || err);
}

out.consoleErrors = [...new Set(consoleErrors)];
out.pageErrors = [...new Set(pageErrors)];
out.badResponses = [...new Set(badResponses)];
out.failures = failures;
out.passed = failures.length === 0;
writeFileSync(resolve(ROOT, 'e2e/report-local-create.json'), JSON.stringify(out, null, 2));
console.log(`=== Local real-create E2E — ${out.passed ? 'PASS' : 'FAIL'} ===`);
console.log(JSON.stringify(out.checks, null, 1));
if (out.consoleErrors.length || out.pageErrors.length) console.log('errors:', out.consoleErrors, out.pageErrors);
if (!out.passed) {
  console.log('Failures:', failures);
  process.exit(1);
}
await browser.close();
