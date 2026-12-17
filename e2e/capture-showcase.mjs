#!/usr/bin/env node
/**
 * Capture transparent character cut-outs for landing / wardrobe thumbnails
 * from the real live renderer. Output: public/showcase/<id>.png (trimmed 3:4).
 *
 * Usage: node e2e/capture-showcase.mjs [baseUrl]
 */
import { chromium } from '/tmp/pwtest/node_modules/playwright-core/index.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const BASE = process.argv[2] || 'http://127.0.0.1:3180';
const CHROME = '/root/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome';
const PY = '/root/.pots/bots/xiaoguo/workspace/live2d-yan/.venv/bin/python';
const IDS = ['yan', 'yan-maid', 'yan-pajama', 'yan-school', 'nova'];

const outDir = resolve(ROOT, 'public/showcase');
const tmpDir = resolve(ROOT, 'docs/raw-shots');
mkdirSync(outDir, { recursive: true });
mkdirSync(tmpDir, { recursive: true });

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
  ],
});

const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

for (const id of IDS) {
  await page.goto(`${BASE}/#/studio?c=${id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    (cid) => window.__dwDebug && window.__dwDebug.ready === true && window.__dwDebug.characterId === cid,
    id,
    { timeout: 45000 },
  );
  await page.waitForTimeout(1200);
  // Freeze ticker and make the stage a clean transparent canvas area.
  await page.evaluate(() => {
    window.__dwDebug?.freeze();
    const style = document.createElement('style');
    style.id = 'capture-style';
    style.textContent = `
      .stage-shell, .stage-theme-aurora, .stage-theme-sakura, .stage-theme-night, .stage-theme-paper { background: transparent !important; box-shadow: none !important; border: none !important; border-radius: 0 !important; }
      .stage-deco, .stage-topbar, .stage-hint, .speech-bubble, .stage-meta { display: none !important; }
      .stage-overlay { display: none !important; }
      .site-header, .site-footer, .studio-heading, .panel-column { display: none !important; }
      .stage-canvas-area { height: 900px !important; cursor: default; }
      .stage-column { position: static !important; }
      body { background: transparent !important; background-image: none !important; }
      .studio-page { padding: 0 !important; }
      .studio-grid { display: block !important; }
      .stage-shell { border-radius: 0 !important; }
    `;
    document.head.appendChild(style);
    window.dispatchEvent(new Event('resize'));
  });
  await page.waitForTimeout(350);
  await page.evaluate(() => window.__dwApp?.render());
  const rawPath = resolve(tmpDir, `showcase-${id}-raw.png`);
  const area = page.locator('.stage-canvas-area');
  await area.screenshot({ path: rawPath, omitBackground: true });
  await page.evaluate(() => {
    document.getElementById('capture-style')?.remove();
    window.__dwDebug?.unfreeze();
  });

  const outPath = resolve(outDir, `${id}.png`);
  const py = `
from PIL import Image
import numpy as np, sys
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGBA')
a = np.array(im)[:, :, 3]
ys, xs = np.where(a > 12)
if len(xs) == 0:
    raise SystemExit('empty render: ' + src)
pad = 18
x0, x1 = max(0, xs.min()-pad), min(im.width, xs.max()+1+pad)
y0, y1 = max(0, ys.min()-pad), min(im.height, ys.max()+1+pad)
crop = im.crop((x0, y0, x1, y1))
h = min(crop.height, 960)
# target 3:4 canvas, character fills height
target_w = int(round(h * 3 / 4))
ratio = h / crop.height
nw = max(1, int(round(crop.width * ratio)))
crop = crop.resize((nw, h), Image.LANCZOS)
canvas = Image.new('RGBA', (target_w, h), (0, 0, 0, 0))
if nw > target_w:
    # extremely wide: fit width instead
    r = target_w / crop.width
    nh = int(round(crop.height * r))
    crop = crop.resize((target_w, nh), Image.LANCZOS)
    canvas = Image.new('RGBA', (target_w, h), (0, 0, 0, 0))
    canvas.alpha_composite(crop, (0, h - nh))
else:
    canvas.alpha_composite(crop, ((target_w - nw) // 2, 0))
canvas.save(dst, 'PNG', optimize=True)
print(f'{dst} {canvas.size} bbox=({x0},{y0})-({x1},{y1})')
`;
  const info = execFileSync(PY, ['-c', py, rawPath, outPath], { encoding: 'utf8' }).trim();
  console.log(id, info);
}

await browser.close();
if (errors.length) {
  console.error('JS errors:', errors.slice(0, 10));
  process.exit(1);
}
console.log('showcase capture done, errors=0');
