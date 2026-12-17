#!/usr/bin/env node
/**
 * Verify the static-hosted create form runs in clearly-labelled demo mode:
 *  - /api/health reports { mode: 'demo' } (no 404 noise)
 *  - prompt (+ optional uploaded image preview) -> staged progress -> matched
 *    preset result, with NO network upload / POST to /api/create
 *  - result opens in the workbench and renders the matched model
 * Usage: node e2e/verify-demo-create.mjs [baseUrl]
 */
import { chromium } from '/tmp/pwtest/node_modules/playwright-core/index.mjs';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const BASE = (process.argv[2] || 'https://yan-live2d-ai.vercel.app').replace(/\/$/, '');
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
const posts = [];
const badResponses = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 240)); });
page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 240)));
page.on('request', (r) => { if (r.method() === 'POST') posts.push(`${r.method()} ${r.url()}`); });
page.on('response', (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`); });

const out = { baseUrl: BASE, checks: {}, consoleErrors, pageErrors, badResponses, posts };
const failures = [];
const check = (name, cond, detail) => {
  out.checks[name] = cond ? true : { pass: false, detail };
  if (!cond) failures.push(`${name}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
};

try {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('[data-testid="create-box"]');
  const pill = page.locator('[data-testid="backend-mode"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="backend-mode"]')?.textContent?.includes('静态演示模式'), null, { timeout: 15000 });
  out.checks.modePill = (await pill.innerText()).trim();
  check('mode-pill-demo', /静态演示模式/.test(out.checks.modePill), out.checks.modePill);

  const health = await page.evaluate(async () => {
    const r = await fetch('/api/health');
    return { status: r.status, ct: r.headers.get('content-type'), body: await r.json().catch(() => null) };
  });
  out.checks.health = health;
  check('health-demo', health.status === 200 && health.body && health.body.mode === 'demo', health);

  // Upload an image to verify the preview + honesty note (nothing is uploaded).
  await page.setInputFiles('[data-testid="create-file"]', resolve(ROOT, 'public/showcase/yan-maid.png'));
  await page.waitForSelector('.upload-preview img', { timeout: 5000 });
  check('upload-preview', await page.locator('.upload-preview img').count() === 1, 'no preview');

  await page.fill('[data-testid="create-name"]', '我的女仆');
  await page.fill('[data-testid="create-prompt"]', '把妍做成经典黑白女仆装，加一点俏皮的感觉');
  await page.locator('[data-testid="create-submit"]').click();
  await page.waitForSelector('[data-testid="create-progress"]', { timeout: 4000 });
  await page.waitForSelector('[data-testid="create-result"]', { timeout: 12000 });
  const resultText = (await page.locator('[data-testid="create-result"]').innerText()).trim();
  out.checks.resultText = resultText.slice(0, 300);
  check('demo-result-tag', /演示模式/.test(resultText), resultText.slice(0, 120));
  check('demo-result-match', /女仆装/.test(resultText), resultText.slice(0, 160));
  check('demo-no-upload-note', /不会被上传/.test(resultText), resultText.slice(0, 240));
  check('demo-command-shown', await page.locator('[data-testid="demo-command"]').count() === 1, 'missing command block');
  const cmdText = await page.locator('[data-testid="demo-command"]').innerText();
  check('demo-command-has-prompt', /create_character\.mjs/.test(cmdText), cmdText.slice(0, 160));
  check('no-posts-sent', posts.length === 0, posts);
  await page.locator('[data-testid="create-result"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await page.screenshot({ path: resolve(ROOT, 'docs/preview-demo-create.png') });

  await page.locator('[data-testid="result-open"]').click();
  await page.waitForFunction(() => window.__dwDebug && window.__dwDebug.ready === true && window.__dwDebug.characterId === 'yan-maid', null, { timeout: 45000 });
  await page.waitForTimeout(700);
  const studio = await page.evaluate(() => ({
    ready: window.__dwDebug.ready,
    characterId: window.__dwDebug.characterId,
    modelUrl: window.__dwDebug.modelUrl,
    ratio: window.__dwDebug.opaqueRatio(),
    hash: location.hash,
  }));
  out.checks.studio = studio;
  check('demo-result-opens-studio', studio.ready && studio.characterId === 'yan-maid' && studio.ratio > 0.04, studio);
  check('demo-hash', studio.hash.includes('c=yan-maid'), studio.hash);
  await page.waitForTimeout(500);
  await page.screenshot({ path: resolve(ROOT, 'docs/preview-demo-studio.png') });
} catch (err) {
  failures.push('exception: ' + String(err?.stack || err));
  out.exception = String(err?.stack || err);
}

out.consoleErrors = [...new Set(consoleErrors)];
out.pageErrors = [...new Set(pageErrors)];
out.badResponses = [...new Set(badResponses)];
check('no-console-errors', out.consoleErrors.length === 0, out.consoleErrors.slice(0, 5));
check('no-page-errors', out.pageErrors.length === 0, out.pageErrors.slice(0, 5));
check('no-bad-responses', out.badResponses.length === 0, out.badResponses.slice(0, 5));

out.failures = failures;
out.passed = failures.length === 0;
writeFileSync(resolve(ROOT, 'e2e/report-demo-create.json'), JSON.stringify(out, null, 2));
console.log(`=== Demo create E2E — ${out.passed ? 'PASS' : 'FAIL'} ===`);
console.log(JSON.stringify(out.checks, null, 1));
if (!out.passed) {
  console.log('Failures:', failures);
  process.exit(1);
}
await browser.close();
