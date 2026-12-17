import { Ticker } from 'pixi.js';
import type { Live2DModelCtor, Live2DModelInstance } from '../types/live2d';

const CUBISM_CORE_SCRIPT = `${import.meta.env.BASE_URL}scripts/live2dcubismcore.min.js`;

let cubismCorePromise: Promise<void> | null = null;
let cubism4ModulePromise: Promise<{ Live2DModel: Live2DModelCtor }> | null = null;
let tickerRegistered = false;

/** Load Live2D's official Cubism Core runtime (public/scripts, 5-r.4). */
export async function ensureCubismCoreLoaded(): Promise<void> {
  const win = window as typeof window & { Live2DCubismCore?: unknown };
  if (win.Live2DCubismCore) return;

  if (!cubismCorePromise) {
    cubismCorePromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[data-live2d-cubism-core="true"]',
      );
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener(
          'error',
          () => reject(new Error('无法加载 Cubism Core 运行时')),
          { once: true },
        );
        return;
      }
      const script = document.createElement('script');
      script.src = CUBISM_CORE_SCRIPT;
      script.async = true;
      script.dataset.live2dCubismCore = 'true';
      script.onload = () => resolve();
      script.onerror = () =>
        reject(new Error('无法加载 /scripts/live2dcubismcore.min.js'));
      document.head.appendChild(script);
    }).finally(() => {
      if (!win.Live2DCubismCore) cubismCorePromise = null;
    });
  }
  await cubismCorePromise;
  if (!win.Live2DCubismCore) {
    throw new Error('Cubism Core 运行时不可用');
  }
}

/** Dynamic import of the Cubism 4 renderer (needs Cubism Core loaded first). */
export async function getLive2DModule(): Promise<{ Live2DModel: Live2DModelCtor }> {
  if (!cubism4ModulePromise) {
    cubism4ModulePromise = import('pixi-live2d-display-lipsyncpatch/cubism4').then(
      (mod) => {
        if (!tickerRegistered) {
          mod.Live2DModel.registerTicker(Ticker);
          tickerRegistered = true;
        }
        return mod as unknown as { Live2DModel: Live2DModelCtor };
      },
    );
  }
  return cubism4ModulePromise;
}

/** Live2D Cubism packs up to 36 masks into one buffer, or 32 per buffer with multiple. */
function getMaskBufferCount(maskCount: number): number {
  return maskCount <= 36 ? 1 : Math.ceil(maskCount / 32);
}

export function configureMaskBuffers(model: Live2DModelInstance): void {
  const coreModel = model.internalModel?.coreModel;
  const renderer = model.internalModel?.renderer;
  const clippingManager = renderer?._clippingManager;
  if (!coreModel || !renderer || !clippingManager) return;
  try {
    const count = getMaskBufferCount(clippingManager.getClippingMaskCount());
    if (count === 1 || renderer.getRenderTextureCount() >= count) return;
    clippingManager.release();
    renderer.initialize(coreModel, count);
  } catch (error) {
    console.warn('[Live2D] mask buffer setup skipped:', error);
  }
}

export function disableAutoFocus(model: Live2DModelInstance): void {
  const internal = model.internalModel;
  if (internal?.eyeTracking) internal.eyeTracking.enabled = false;
  if (internal?.focus) internal.focus.enabled = false;
  try {
    model.off('pointermove');
    model.off('mousemove');
    model.off('touchmove');
  } catch {
    // ignore
  }
}

export function destroyLive2DModel(model: Live2DModelInstance): void {
  try {
    model.destroy({ children: true, texture: true, baseTexture: true });
  } catch {
    try {
      model.destroy();
    } catch {
      // ignore
    }
  }
}
