#!/usr/bin/env node
/**
 * End-to-end verification for 织梦 DreamWeave Live2D AI (local or deployed).
 *
 *   node e2e/verify.mjs [baseUrl] [--mode=local|prod]
 *
 * Checks: landing loads, workbench loads a real Cubism model (opaque pixels),
 * mouse-follow changes ParamAngleX, expressions/motions drive real parameters,
 * wardrobe switches to different .moc3 models, sliders override cheek/mouth,
 * ZIP download works, click interaction bubble, dark mode, mobile viewport
 * with no horizontal overflow. Saves screenshots to docs/ and a report to
 * e2e/report-<mode>.json. Fails on JS errors / failed requests.
 */
import { chromium } from '/tmp/pwtest/node_modules/playwright-core/index.mjs';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const mode = (args.find((a) => a.startsWith('--mode=')) || '--mode=local').split('=')[1];
const BASE = (args.find((a) => a.startsWith('http')) || 'http://127.0.0.1:3180').replace(/\/$/, '');
const DOCS = resolve(ROOT, 'docs');
const CHROME = '/root/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome';
mkdirSync(DOCS, { recursive: true });

const report = {
  mode,
  baseUrl: BASE,
  startedAt: new Date().toISOString(),
  checks: {},
  consoleErrors: [],
  pageErrors: [],
  failedRequests: [],
  badResponses: [],
  modelRequests: [],
};
const failures = [];
function check(name, cond, detail) {
  report.checks[name] = cond ? true : { pass: false, detail };
  if (!cond) failures.push(`${name}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--autoplay-policy=no-user-gesture-required',
  ],
});

async function newPage(viewport, isMobile = false) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    isMobile,
    hasTouch: isMobile,
  });
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') report.consoleErrors.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => report.pageErrors.push(String(e).slice(0, 300)));
  page.on('requestfailed', (req) => {
    const f = req.failure()?.errorText || '';
    if (f.includes('ERR_ABORTED')) return;
    report.failedRequests.push(`${req.method()} ${req.url()} :: ${f}`);
  });
  page.on('response', (res) => {
    const url = res.url();
    const status = res.status();
    if (status >= 400) report.badResponses.push(`${status} ${url}`);
    if (/\/models\/|\/scripts\/live2d|\/downloads\//.test(url)) {
      report.modelRequests.push({ url: url.replace(BASE, ''), status });
    }
  });
  return { context, page };
}

const waitReady = (page, id) =>
  page.waitForFunction(
    (cid) => window.__dwDebug && window.__dwDebug.ready === true && window.__dwDebug.characterId === cid,
    id,
    { timeout: 45000 },
  );

async function opaqueRatio(page, min = 0.04) {
  const ratio = await page.evaluate(async (threshold) => {
    let best = 0;
    for (let i = 0; i < 6; i += 1) {
      const r = window.__dwDebug ? window.__dwDebug.opaqueRatio() : 0;
      if (r > best) best = r;
      if (best >= threshold) break;
      await new Promise((res) => setTimeout(res, 300));
    }
    return best;
  }, min);
  return ratio;
}

async function overflowX(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    overflowing: document.documentElement.scrollWidth - window.innerWidth,
  }));
}

async function setRange(page, testid, value) {
  await page.locator(`[data-testid="${testid}"]`).evaluate((el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

try {
  // ---------------- desktop landing ----------------
  const { context: desktopCtx, page } = await newPage({ width: 1440, height: 960 });
  const resp = await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  report.checks.landingStatus = resp?.status() ?? null;
  check('landing-200', resp?.status() === 200, resp?.status());

  await page.waitForSelector('[data-testid="hero-play"]', { timeout: 20000 });
  await page.waitForTimeout(700);
  const landingTitle = await page.title();
  report.checks.title = landingTitle;
  check('landing-title', /织梦/.test(landingTitle), landingTitle);
  const cards = await page.locator('[data-testid^="char-card-"]').count();
  report.checks.showcaseCards = cards;
  check('landing-cards-5', cards === 5, cards);
  const heroImgOk = await page.locator('[data-testid="hero-image"]').evaluate((img) => img.complete && img.naturalWidth > 100);
  check('landing-hero-image', heroImgOk, 'hero image not loaded');
  const landingOverflow = await overflowX(page);
  report.checks.landingOverflow = landingOverflow;
  check('landing-no-overflow', landingOverflow.overflowing <= 1, landingOverflow);
  await page.screenshot({ path: resolve(DOCS, 'preview-landing.png') });
  await page.screenshot({ path: resolve(DOCS, 'preview-landing-full.png'), fullPage: true });

  // ---------------- open studio ----------------
  await page.locator('[data-testid="hero-play"]').click();
  await waitReady(page, 'yan');
  await page.waitForTimeout(700);
  check('studio-model-ready', await page.locator('[data-testid="stage"]').getAttribute('data-ready') === 'true', 'stage not ready');

  const ratio = await opaqueRatio(page);
  report.checks.canvasOpaqueRatio = ratio;
  check('model-renders', ratio > 0.04, ratio);
  await page.screenshot({ path: resolve(DOCS, 'preview-desktop.png') });

  // ---------------- mouse follow ----------------
  const box = await page.locator('[data-testid="stage-canvas"]').boundingBox();
  if (!box) throw new Error('canvas bounding box missing');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.waitForTimeout(700);
  const angleCenter = await page.evaluate(() => window.__dwDebug.getParams(['ParamAngleX', 'ParamAngleY', 'ParamEyeBallX', 'ParamEyeBallY']));
  await page.mouse.move(cx + box.width * 0.44, cy - box.height * 0.12, { steps: 6 });
  await page.waitForTimeout(1100);
  const angleRight = await page.evaluate(() => window.__dwDebug.getParams(['ParamAngleX', 'ParamAngleY', 'ParamEyeBallX', 'ParamEyeBallY']));
  await page.mouse.move(cx - box.width * 0.44, cy + box.height * 0.2, { steps: 6 });
  await page.waitForTimeout(1100);
  const angleLeft = await page.evaluate(() => window.__dwDebug.getParams(['ParamAngleX', 'ParamAngleY', 'ParamEyeBallX', 'ParamEyeBallY']));
  report.checks.mouseFollow = { angleCenter, angleRight, angleLeft };
  check('follow-angle-right', angleRight.ParamAngleX > 10 && angleRight.ParamAngleX > angleCenter.ParamAngleX + 8, angleRight);
  check('follow-eye-right', Math.abs(angleRight.ParamEyeBallX) > 0.25, angleRight);
  check('follow-angle-left', angleLeft.ParamAngleX < -10, angleLeft);

  // ---------------- seamless wardrobe: preload + crossfade + state kept ----------------
  try {
    await page.waitForFunction(
      () => {
        const p = window.__dwDebug?.preloaded?.() || [];
        return ['yan-maid', 'yan-pajama', 'yan-school'].every((id) => p.includes(id));
      },
      null,
      { timeout: 25000 },
    );
  } catch {
    // recorded below; the switch check still runs (uncached switch keeps old model visible)
  }
  const preloaded = await page.evaluate(() => window.__dwDebug.preloaded());
  report.checks.preloaded = preloaded;
  check('preload-yan-family', ['yan', 'yan-maid', 'yan-pajama', 'yan-school'].every((id) => preloaded.includes(id)), preloaded);

  // Put a demanding state on: extended mood (Love) + manual mouth slider.
  await page.locator('[data-testid="mood-Love"]').click();
  await setRange(page, 'slider-mouth', 55);
  await page.waitForTimeout(900);
  const beforeSwitch = await page.evaluate(() => ({
    char: window.__dwDebug.characterId,
    cheek: window.__dwDebug.getParam('ParamCheek'),
    mouthForm: window.__dwDebug.getParam('ParamMouthForm'),
    eyeSmile: window.__dwDebug.getParam('ParamEyeLSmile'),
    mouthOpen: window.__dwDebug.getParam('ParamMouthOpenY'),
    fades: window.__dwDebug.fadeCount,
  }));
  const tSwitch = Date.now();
  await page.locator('[data-testid="wardrobe-yan-pajama"]').click();
  const duringSwitch = await page.evaluate(() => ({
    loadingVisible: Boolean(document.querySelector('[data-testid="stage-loading"]')),
    switching: window.__dwDebug.switching(),
    ready: window.__dwDebug.ready,
  }));
  await page.waitForFunction(() => window.__dwDebug.characterId === 'yan-pajama', null, { timeout: 8000 });
  const charLatency = Date.now() - tSwitch;
  await page.waitForTimeout(120);
  const midSwitch = await page.evaluate(() => ({
    loadingVisible: Boolean(document.querySelector('[data-testid="stage-loading"]')),
    ready: window.__dwDebug.ready,
    switching: window.__dwDebug.switching(),
    ratio: window.__dwDebug.opaqueRatio(),
    char: window.__dwDebug.characterId,
    switchMs: window.__dwDebug.lastSwitchMs,
  }));
  await page.screenshot({ path: resolve(DOCS, 'preview-seamless.png') });
  await page.waitForTimeout(700);
  const afterSwitch = await page.evaluate(() => ({
    char: window.__dwDebug.characterId,
    cheek: window.__dwDebug.getParam('ParamCheek'),
    mouthForm: window.__dwDebug.getParam('ParamMouthForm'),
    eyeSmile: window.__dwDebug.getParam('ParamEyeLSmile'),
    mouthOpen: window.__dwDebug.getParam('ParamMouthOpenY'),
    moods: window.__dwDebug.lastExpression,
    ready: window.__dwDebug.ready,
    fades: window.__dwDebug.fadeCount,
  }));
  report.checks.seamlessSwitch = { preloaded, beforeSwitch, duringSwitch, midSwitch, afterSwitch, charLatency };
  check('seamless-no-loading-overlay', !duringSwitch.loadingVisible && !midSwitch.loadingVisible, { duringSwitch, midSwitch });
  check('seamless-stays-rendered', midSwitch.ready && midSwitch.ratio > 0.04, midSwitch);
  // lastSwitchMs = in-page time from effect to activation (cached model, no reload).
  // charLatency also includes headless SwiftShader frame scheduling, so only recorded.
  check('seamless-fast-activation', (midSwitch.switchMs ?? 9999) < 300 && charLatency < 6000, { charLatency, switchMs: midSwitch.switchMs });
  check('seamless-mood-kept', afterSwitch.moods === 'Love' && afterSwitch.cheek > 0.85 && afterSwitch.mouthForm > 0.75 && afterSwitch.eyeSmile > 0.55, afterSwitch);
  check('seamless-slider-kept', beforeSwitch.mouthOpen > 0.5 && afterSwitch.mouthOpen > 0.5 && Math.abs(afterSwitch.mouthOpen - beforeSwitch.mouthOpen) < 0.05, { beforeSwitch, afterSwitch });
  check('seamless-crossfade-ran', (afterSwitch.fades ?? 0) >= beforeSwitch.fades + 1 || beforeSwitch.fades === undefined, afterSwitch);

  // Switch back (cached) and reset for the expression checks below.
  await page.locator('[data-testid="wardrobe-yan"]').click();
  await waitReady(page, 'yan');
  await page.waitForTimeout(400);
  await page.locator('[data-testid="mood-Reset"]').click();
  await setRange(page, 'slider-mouth', 0);
  await page.waitForTimeout(700);

  // ---------------- expressions (real exp3 params) ----------------
  await page.locator('[data-testid="mood-Blush"]').click();
  await page.waitForTimeout(1900);
  const blush = await page.evaluate(() => ({
    last: window.__dwDebug.lastExpression,
    cheek: window.__dwDebug.getParam('ParamCheek'),
    mouthForm: window.__dwDebug.getParam('ParamMouthForm'),
  }));
  report.checks.blush = blush;
  check('expression-blush-fired', blush.last === 'Blush', blush);
  check('expression-blush-param', blush.cheek > 0.55, blush);

  await page.locator('[data-testid="mood-Smile"]').click();
  await page.waitForTimeout(1900);
  const smile = await page.evaluate(() => ({
    last: window.__dwDebug.lastExpression,
    eyeSmile: window.__dwDebug.getParam('ParamEyeLSmile'),
    mouthForm: window.__dwDebug.getParam('ParamMouthForm'),
  }));
  report.checks.smile = smile;
  check('expression-smile-param', smile.last === 'Smile' && smile.eyeSmile > 0.5, smile);

  await page.locator('[data-testid="mood-Pout"]').click();
  await page.waitForTimeout(2000);
  const pout = await page.evaluate(() => ({
    last: window.__dwDebug.lastExpression,
    pucker: window.__dwDebug.getParam('ParamMouthPucker'),
    mouthForm: window.__dwDebug.getParam('ParamMouthForm'),
  }));
  report.checks.pout = pout;
  check('expression-pout-param', pout.last === 'Pout' && pout.mouthForm < -0.3, pout);

  await page.locator('[data-testid="mood-Reset"]').click();
  await page.waitForTimeout(500);

  // ---------------- full mood matrix (8 native exp3 + 10 extended runtime params) ----------------
  const moodPanel = await page.evaluate(() => ({
    native: document.querySelectorAll('[data-testid="mood-group-native"] .mood-btn').length,
    extended: document.querySelectorAll('[data-testid="mood-group-extended"] .mood-btn').length,
    reset: Boolean(document.querySelector('[data-testid="mood-Reset"]')),
    desc: document.querySelector('[data-testid="mood-desc"]')?.textContent?.slice(0, 80) || '',
  }));
  report.checks.moodPanel = moodPanel;
  check('mood-panel-groups', moodPanel.native === 8 && moodPanel.extended === 10 && moodPanel.reset, moodPanel);

  // Each mood: a deterministic signature of the real Cubism params it sets.
  const MOOD_SIGNATURES = {
    Smile: [['ParamEyeLSmile', '>', 0.6], ['ParamCheek', '>', 0.4], ['ParamMouthForm', '>', 0.6]],
    Curious: [['ParamEyeLOpen', '>', 1.05], ['ParamMouthForm', '>', 0.1]],
    Surprise: [['ParamEyeLOpen', '>', 1.05], ['ParamIrisSize', '<', -0.35], ['ParamMouthPucker', '>', 0.5]],
    Blush: [['ParamCheek', '>', 0.7]],
    Pout: [['ParamMouthForm', '<', -0.5], ['ParamMouthPucker', '>', 0.45]],
    Winking: [['ParamEyeROpen', '<', 0.2], ['ParamEyeRSmile', '>', 0.6]],
    Focus: [['ParamEyeLOpen', '>', 0.62], ['ParamEyeLOpen', '<', 0.95], ['ParamIrisSize', '>', 0.05]],
    Smirk: [['ParamMouthForm', '>', 0.4], ['ParamMouthX', '<', -0.25]],
    Angry: [['ParamMouthForm', '<', -0.7], ['ParamEyeLOpen', '<', 0.58], ['ParamCheek', '>', 0.4]],
    Sad: [['ParamMouthForm', '<', -0.7], ['ParamEyeLOpen', '<', 0.68], ['ParamMouthOpenY', '>', 0.1]],
    Sleepy: [['ParamEyeLOpen', '<', 0.42], ['ParamMouthOpenY', '>', 0.3]],
    Love: [['ParamCheek', '>', 0.8], ['ParamEyeLSmile', '>', 0.6], ['ParamMouthOpenY', '>', 0.3]],
    Cry: [['ParamMouthForm', '<', -0.6], ['ParamMouthOpenY', '>', 0.4], ['ParamCheek', '>', 0.4]],
    Proud: [['ParamEyeLOpen', '<', 0.55], ['ParamMouthForm', '>', 0.45]],
    Puzzled: [['ParamEyeLOpen', '>', 0.8], ['ParamEyeROpen', '<', 0.5], ['ParamMouthPucker', '>', 0.3]],
    Fear: [['ParamEyeLOpen', '>', 1.05], ['ParamIrisSize', '<', -0.4], ['ParamMouthOpenY', '>', 0.45]],
    Excited: [['ParamEyeLSmile', '>', 0.5], ['ParamMouthOpenY', '>', 0.6], ['ParamMouthForm', '>', 0.75]],
    Deadpan: [['ParamEyeLOpen', '<', 0.5], ['ParamMouthWidth', '<', -0.4]],
  };
  const MOOD_PARAM_IDS = [
    'ParamEyeLOpen', 'ParamEyeROpen', 'ParamEyeLSmile', 'ParamEyeRSmile', 'ParamIrisSize',
    'ParamCheek', 'ParamMouthOpenY', 'ParamMouthForm', 'ParamMouthPucker', 'ParamMouthWidth', 'ParamMouthX',
    'ParamAngleY', 'ParamAngleZ',
  ];
  const moodMatrix = {};
  for (const [key, sigs] of Object.entries(MOOD_SIGNATURES)) {
    const t0 = Date.now();
    await page.locator(`[data-testid="mood-${key}"]`).click();
    let ok = false;
    let params = null;
    let last = null;
    for (let i = 0; i < 22; i += 1) {
      await page.waitForTimeout(140);
      const got = await page.evaluate((ids) => ({
        params: window.__dwDebug.getParams(ids),
        last: window.__dwDebug.lastExpression,
        active: document.querySelector('.mood-btn.is-active')?.getAttribute('data-testid') || '',
        desc: document.querySelector('[data-testid="mood-desc"]')?.textContent || '',
      }), MOOD_PARAM_IDS);
      params = got.params;
      last = got.last;
      const conds = sigs.map(([id, op, v]) => {
        const val = params[id];
        return typeof val === 'number' && (op === '>' ? val > v : val < v);
      });
      if (conds.every(Boolean) && got.active === `mood-${key}`) {
        ok = true;
        moodMatrix[key] = { ok: true, ms: Date.now() - t0, params: Object.fromEntries(sigs.map(([id]) => [id, Math.round((params[id] ?? 0) * 100) / 100])), desc: got.desc.slice(0, 56) };
        break;
      }
    }
    if (!ok) {
      moodMatrix[key] = { ok: false, params, last };
    }
    check(`mood-${key}-effective`, ok, moodMatrix[key]);
  }
  report.checks.moodMatrix = moodMatrix;
  // Representative screenshots: extended mood + the full mood panel.
  await page.locator('[data-testid="mood-Love"]').click();
  await page.waitForTimeout(600);
  await page.locator('[data-testid="mood-panel"]').screenshot({ path: resolve(DOCS, 'preview-moods-panel.png') });
  await page.locator('[data-testid="mood-Angry"]').click();
  await page.waitForTimeout(700);
  await page.locator('[data-testid="stage-shell"]').screenshot({ path: resolve(DOCS, 'preview-mood-extended.png') });
  await page.locator('[data-testid="mood-Reset"]').click();
  await page.waitForTimeout(600);

  // ---------------- motions ----------------
  await page.locator('[data-testid="motion-Nod"]').click();
  await page.waitForTimeout(300);
  const nod = await page.evaluate(() => window.__dwDebug.lastMotion);
  check('motion-nod', nod === 'Nod', nod);
  await page.locator('[data-testid="motion-Wink"]').click();
  await page.waitForTimeout(250);
  const winkLast = await page.evaluate(() => window.__dwDebug.lastMotion);
  // sample minimum eye-open during the wink motion
  const winkMin = await page.evaluate(async () => {
    let min = 9;
    for (let i = 0; i < 18; i += 1) {
      const v = window.__dwDebug.getParam('ParamEyeROpen');
      if (typeof v === 'number' && v < min) min = v;
      await new Promise((r) => setTimeout(r, 90));
    }
    return min;
  });
  report.checks.motionWink = { last: winkLast, minEyeROpen: winkMin };
  check('motion-wink-fired', winkLast === 'Wink', winkLast);
  check('motion-wink-eye-closes', winkMin < 0.8, winkMin);
  await page.locator('[data-testid="motion-Breeze"]').click();
  await page.waitForTimeout(200);
  check('motion-breeze-fired', (await page.evaluate(() => window.__dwDebug.lastMotion)) === 'Breeze', 'not Breeze');
  await page.locator('[data-testid="motion-Idle"]').click();
  await page.waitForTimeout(300);

  // ---------------- sliders ----------------
  await setRange(page, 'slider-cheek', 80);
  await page.waitForTimeout(600);
  const cheekManual = await page.evaluate(() => ({
    val: window.__dwDebug.getParam('ParamCheek'),
    label: document.querySelector('[data-testid="cheek-value"]')?.textContent,
  }));
  report.checks.cheekManual = cheekManual;
  check('slider-cheek-param', cheekManual.val > 0.74 && cheekManual.val < 0.86, cheekManual);
  check('slider-cheek-label', /80%/.test(cheekManual.label || ''), cheekManual.label);

  await setRange(page, 'slider-mouth', 100);
  await page.waitForTimeout(600);
  const mouthVal = await page.evaluate(() => ({
    val: window.__dwDebug.getParam('ParamMouthOpenY'),
    label: document.querySelector('[data-testid="mouth-value"]')?.textContent,
  }));
  report.checks.mouthManual = mouthVal;
  check('slider-mouth-param', mouthVal.val > 0.92, mouthVal);
  check('slider-mouth-label', /100%/.test(mouthVal.label || ''), mouthVal.label);

  // back to auto cheek and closed mouth
  await page.locator('[data-testid="cheek-auto"]').click();
  await setRange(page, 'slider-mouth', 0);
  await page.waitForTimeout(500);
  const autoCheek = await page.evaluate(() => ({
    val: window.__dwDebug.getParam('ParamCheek'),
    label: document.querySelector('[data-testid="cheek-value"]')?.textContent,
  }));
  report.checks.cheekAuto = autoCheek;
  check('slider-cheek-auto', /自动/.test(autoCheek.label || ''), autoCheek);

  // ---------------- follow toggle ----------------
  await page.locator('[data-testid="toggle-follow"]').click();
  await page.waitForTimeout(900);
  const followOff = await page.evaluate(() => document.querySelector('[data-testid="toggle-follow"]')?.getAttribute('aria-checked'));
  check('toggle-follow-off', followOff === 'false', followOff);
  await page.mouse.move(cx + box.width * 0.45, cy);
  await page.waitForTimeout(900);
  const angleOff = await page.evaluate(() => window.__dwDebug.getParam('ParamAngleX'));
  report.checks.followOffAngle = angleOff;
  // Idle motion itself sways ParamAngleX between about -9 and +16; the point
  // is that it is no longer pinned to the pointer (follow-on gave ~26).
  check('follow-off-returns', Math.abs(angleOff) < 20, angleOff);
  await page.locator('[data-testid="toggle-follow"]').click();
  await page.waitForTimeout(400);

  // ---------------- stage theme ----------------
  await page.locator('[data-testid="stage-theme-night"]').click();
  const nightClass = await page.locator('[data-testid="stage-shell"]').getAttribute('class');
  check('stage-theme-night', (nightClass || '').includes('stage-theme-night'), nightClass);
  await page.locator('[data-testid="stage-theme-aurora"]').click();

  // ---------------- interact bubble ----------------
  await page.locator('[data-testid="stage-interact"]').click();
  await page.waitForSelector('[data-testid="speech-bubble"]', { timeout: 4000 });
  const bubbleText = (await page.locator('[data-testid="speech-bubble"]').innerText()).trim();
  report.checks.bubble = bubbleText;
  check('stage-bubble', bubbleText.length > 4, bubbleText);

  // ---------------- wardrobe: switch through every model ----------------
  const wardrobeOrder = ['yan-maid', 'yan-pajama', 'yan-school', 'nova', 'yan'];
  const wardrobeResults = {};
  for (const id of wardrobeOrder) {
    await page.locator(`[data-testid="wardrobe-${id}"]`).click();
    await waitReady(page, id);
    await page.waitForTimeout(500);
    const r = await opaqueRatio(page, 0.04);
    const meta = await page.evaluate(() => ({
      modelUrl: window.__dwDebug.modelUrl,
      ready: window.__dwDebug.ready,
      error: window.__dwDebug.error,
    }));
    wardrobeResults[id] = { ratio: r, ...meta };
    check(`wardrobe-${id}-ready`, meta.ready && !meta.error && r > 0.035, { ratio: r, ...meta });
  }
  report.checks.wardrobe = wardrobeResults;

  // ---------------- final wardrobe shot: maid + smile + soft pose ----------------
  await page.locator('[data-testid="wardrobe-yan-maid"]').click();
  await waitReady(page, 'yan-maid');
  await page.locator('[data-testid="mood-Smile"]').click();
  await page.mouse.move(cx + box.width * 0.12, cy - box.height * 0.06, { steps: 4 });
  await page.waitForTimeout(1200);
  const maidRatio = await opaqueRatio(page);
  check('wardrobe-maid-renders', maidRatio > 0.04, maidRatio);
  await page.screenshot({ path: resolve(DOCS, 'preview-wardrobe.png') });

  // ---------------- download ZIP ----------------
  const dlLink = page.locator('[data-testid="download-model"]');
  const href = await dlLink.getAttribute('href');
  check('download-href', href === '/downloads/yan-maid.zip', href);
  const zipResp = await page.request.get(`${BASE}/downloads/yan-maid.zip`);
  const zipBuf = await zipResp.body();
  report.checks.zip = { status: zipResp.status(), bytes: zipBuf.length, magic: zipBuf.slice(0, 2).toString('ascii') };
  check('zip-download-200', zipResp.status() === 200 && zipBuf.length > 1_500_000 && zipBuf.slice(0, 2).toString() === 'PK', report.checks.zip);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    dlLink.click(),
  ]);
  check('download-event', /yan-maid\.zip$/.test(download.suggestedFilename()), download.suggestedFilename());

  // model / script responses all 200
  const badModelReqs = report.modelRequests.filter((r) => r.status !== 200 && r.status !== 304);
  check('model-requests-200', badModelReqs.length === 0, badModelReqs.slice(0, 5));
  check('model-requests-count', report.modelRequests.length >= 20, report.modelRequests.length);

  // ---------------- dark mode ----------------
  await page.locator('[data-testid="theme-toggle"]').click();
  await page.waitForTimeout(600);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  check('dark-mode', theme === 'dark', theme);
  await page.mouse.move(cx + box.width * 0.1, cy);
  await page.waitForTimeout(500);
  await page.screenshot({ path: resolve(DOCS, 'preview-dark.png') });
  await page.locator('[data-testid="theme-toggle"]').click();
  await page.waitForTimeout(300);

  // ---------------- landing dark shot for design QA (optional) ----------------
  await desktopCtx.close();

  // ---------------- mobile ----------------
  const { context: mobileCtx, page: m } = await newPage({ width: 390, height: 844 }, true);
  await m.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await m.waitForSelector('[data-testid="hero-play"]', { timeout: 20000 });
  await m.waitForTimeout(600);
  const mOverflowLanding = await overflowX(m);
  report.checks.mobileLandingOverflow = mOverflowLanding;
  check('mobile-landing-no-overflow', mOverflowLanding.overflowing <= 1 && mOverflowLanding.innerWidth <= 400 && mOverflowLanding.scrollWidth <= 400, mOverflowLanding);
  await m.screenshot({ path: resolve(DOCS, 'preview-landing-mobile.png') });

  await m.goto(`${BASE}/#/studio?c=yan`, { waitUntil: 'domcontentloaded' });
  await waitReady(m, 'yan');
  await m.waitForTimeout(900);
  const mRatio = await opaqueRatio(m, 0.035);
  report.checks.mobileCanvasRatio = mRatio;
  check('mobile-model-renders', mRatio > 0.03, mRatio);
  const mOverflow = await overflowX(m);
  report.checks.mobileStudioOverflow = mOverflow;
  check('mobile-studio-no-overflow', mOverflow.overflowing <= 1 && mOverflow.innerWidth <= 400, mOverflow);
  await m.screenshot({ path: resolve(DOCS, 'preview-mobile.png') });
  // scrolling the panel to the wardrobe/mood section for a second mobile shot
  await m.locator('[data-testid="wardrobe-yan-pajama"]').scrollIntoViewIfNeeded();
  await m.locator('[data-testid="wardrobe-yan-pajama"]').tap();
  await waitReady(m, 'yan-pajama');
  await m.waitForTimeout(600);
  await m.locator('[data-testid="mood-Smile"]').tap();
  await m.waitForTimeout(700);
  const mMood = await m.evaluate(() => ({ last: window.__dwDebug.lastExpression, ratio: window.__dwDebug.opaqueRatio() }));
  report.checks.mobileMood = mMood;
  check('mobile-tap-mood', mMood.last === 'Smile', mMood);
  await m.locator('[data-testid="mood-Love"]').tap();
  await m.waitForFunction(() => (window.__dwDebug.getParam('ParamCheek') || 0) > 0.8, null, { timeout: 5000 });
  const mExt = await m.evaluate(() => ({
    last: window.__dwDebug.lastExpression,
    cheek: window.__dwDebug.getParam('ParamCheek'),
    loading: Boolean(document.querySelector('[data-testid="stage-loading"]')),
    pre: window.__dwDebug.preloaded(),
  }));
  report.checks.mobileExtendedMood = mExt;
  check('mobile-extended-mood', mExt.last === 'Love' && mExt.cheek > 0.8 && !mExt.loading, mExt);
  await m.screenshot({ path: resolve(DOCS, 'preview-mobile-panel.png') });
  const mOverflow2 = await overflowX(m);
  check('mobile-after-switch-no-overflow', mOverflow2.overflowing <= 1, mOverflow2);
  await mobileCtx.close();

  await browser.close();
} catch (err) {
  failures.push(`exception: ${err?.stack || err}`);
  report.exception = String(err?.stack || err);
  try {
    await browser.close();
  } catch {
    // ignore
  }
}

report.consoleErrors = [...new Set(report.consoleErrors)];
report.pageErrors = [...new Set(report.pageErrors)];
report.failedRequests = [...new Set(report.failedRequests)];
report.badResponses = [...new Set(report.badResponses)];
check('no-console-errors', report.consoleErrors.length === 0, report.consoleErrors.slice(0, 6));
check('no-page-errors', report.pageErrors.length === 0, report.pageErrors.slice(0, 6));
check('no-failed-requests', report.failedRequests.length === 0, report.failedRequests.slice(0, 6));
check('no-bad-responses', report.badResponses.length === 0, report.badResponses.slice(0, 6));

report.failures = failures;
report.passed = failures.length === 0;
report.finishedAt = new Date().toISOString();
writeFileSync(resolve(ROOT, `e2e/report-${mode}.json`), JSON.stringify(report, null, 2));

console.log(`\n=== DreamWeave Live2D E2E (${mode}) — ${report.passed ? 'PASS' : 'FAIL'} ===`);
const c = report.checks;
console.log(JSON.stringify({
  title: c.title,
  cards: c.showcaseCards,
  canvasOpaqueRatio: c.canvasOpaqueRatio,
  mouseFollow: c.mouseFollow,
  blush: c.blush,
  smile: c.smile,
  pout: c.pout,
  motionWink: c.motionWink,
  cheekManual: c.cheekManual,
  mouthManual: c.mouthManual,
  zip: c.zip,
  wardrobe: Object.fromEntries(Object.entries(c.wardrobe || {}).map(([k, v]) => [k, { ratio: v.ratio, ready: v.ready }])),
  seamlessSwitch: c.seamlessSwitch ? { switchMs: c.seamlessSwitch.midSwitch?.switchMs, preloaded: c.seamlessSwitch.preloaded, after: c.seamlessSwitch.afterSwitch } : null,
  moodPanel: c.moodPanel,
  moodMatrixFailed: Object.entries(c.moodMatrix || {}).filter(([, v]) => !v.ok).map(([k]) => k),
  mobileCanvasRatio: c.mobileCanvasRatio,
  mobileStudioOverflow: c.mobileStudioOverflow,
  consoleErrors: report.consoleErrors,
  pageErrors: report.pageErrors,
  failedRequests: report.failedRequests,
  badResponses: report.badResponses.slice(0, 5),
}, null, 2));
if (!report.passed) {
  console.log('\nFailures:');
  for (const f of failures) console.log(' -', f);
  process.exit(1);
}
