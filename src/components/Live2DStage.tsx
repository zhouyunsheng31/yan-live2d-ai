import { useCallback, useEffect, useRef, useState } from 'react';
import * as PIXI from 'pixi.js';
import {
  configureMaskBuffers,
  destroyLive2DModel,
  disableAutoFocus,
  ensureCubismCoreLoaded,
  getLive2DModule,
} from '../lib/live2d';
import { MOOD_BY_KEY, RESET_MOOD, type MoodDef } from '../lib/moods';
import { familyOf, type CharacterDef } from '../characters';
import type { Live2DCoreModelLike, Live2DModelInstance } from '../types/live2d';

export interface StageSettings {
  followMouse: boolean;
  /** null = let the active mood / expression decide ParamCheek. */
  cheek: number | null;
  mouthOpen: number;
}

export interface Cue {
  name: string;
  id: number;
}

export interface DWDebug {
  ready: boolean;
  error: string | null;
  modelUrl: string;
  characterId: string;
  lastExpression: string;
  lastMotion: string;
  /** Model ids currently parsed, cached and ready to show instantly. */
  preloaded: () => string[];
  /** True while a crossfade between two cached models is running. */
  switching: () => boolean;
  /** Wall-clock ms of the most recent activation (cached click ≈ a few ms). */
  lastSwitchMs: number;
  /** Number of crossfades completed since mount. */
  fadeCount: number;
  getParam: (id: string) => number | null;
  getParams: (ids: string[]) => Record<string, number | null>;
  opaqueRatio: () => number;
  freeze: () => void;
  unfreeze: () => void;
}

declare global {
  interface Window {
    __dwDebug?: DWDebug;
    __dwModel?: Live2DModelInstance;
    __dwApp?: PIXI.Application;
  }
}

interface ModelEntry {
  def: CharacterDef;
  model: Live2DModelInstance;
  snapshot: Record<string, number>;
  /** Runtime mood layer state (see lib/moods.ts, extended moods). */
  layerKey: string | null;
  layerWeight: number;
  layerParams: Record<string, number> | null;
  layerAdd: Record<string, number> | null;
  prevLayer: { params: Record<string, number>; add: Record<string, number>; weight: number } | null;
  detach?: () => void;
}

interface FadeState {
  prev: ModelEntry;
  next: ModelEntry;
  filter: PIXI.AlphaFilter;
  t0: number;
  requestedAt: number;
  tick: () => void;
}

interface Live2DStageProps {
  character: CharacterDef;
  /** Current mood key (persisted across wardrobe switches). */
  mood: string;
  /** Current motion name (persisted across wardrobe switches), or null. */
  motion: string | null;
  /** Characters of the same family to preload after the active model is up. */
  preload: CharacterDef[];
  settings: StageSettings;
  expressionCue: Cue | null;
  motionCue: Cue | null;
  onReady?: (characterId: string) => void;
  onError?: (characterId: string, message: string) => void;
}

const CROSSFADE_MS = 220;

const TRACKED_PARAMS = [
  'ParamAngleX',
  'ParamAngleY',
  'ParamAngleZ',
  'ParamBodyAngleX',
  'ParamBodyAngleZ',
  'ParamEyeBallX',
  'ParamEyeBallY',
  'ParamIrisSize',
  'ParamEyeLOpen',
  'ParamEyeROpen',
  'ParamEyeLSmile',
  'ParamEyeRSmile',
  'ParamCheek',
  'ParamMouthOpenY',
  'ParamMouthForm',
  'ParamMouthPucker',
  'ParamMouthWidth',
  'ParamMouthX',
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function setFilterArea(model: Live2DModelInstance, rect: PIXI.Rectangle | null): void {
  (model as unknown as { filterArea: PIXI.Rectangle | null }).filterArea = rect;
}

/** Toggle the model's own ticker automation (starts/stops its deltaTime clock). */
function setModelAutoUpdate(model: Live2DModelInstance, on: boolean): void {
  try {
    const automator = (model as unknown as { automator?: { autoUpdate: boolean } }).automator;
    if (automator && automator.autoUpdate !== on) automator.autoUpdate = on;
  } catch {
    // ignore
  }
}

function getParamValue(core: Live2DCoreModelLike | undefined, id: string): number | null {
  try {
    const value = core?.getParameterValueById?.(id);
    return typeof value === 'number' ? value : null;
  } catch {
    return null;
  }
}

export function Live2DStage({
  character,
  mood,
  motion,
  preload,
  settings,
  expressionCue,
  motionCue,
  onReady,
  onError,
}: Live2DStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const appRef = useRef<PIXI.Application | null>(null);
  const modelsRef = useRef<Map<string, ModelEntry>>(new Map());
  const inflightRef = useRef<Map<string, Promise<ModelEntry | null>>>(new Map());
  const activeRef = useRef<ModelEntry | null>(null);
  const fadeRef = useRef<FadeState | null>(null);
  const debugRef = useRef<DWDebug | null>(null);
  const disposedRef = useRef(false);
  const currentFamilyRef = useRef(familyOf(character.id));
  const characterRef = useRef(character);

  const settingsRef = useRef(settings);
  const moodRef = useRef<MoodDef>(MOOD_BY_KEY[mood] || RESET_MOOD);
  const motionRef = useRef<string | null>(motion);
  const preloadRef = useRef(preload);
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);
  settingsRef.current = settings;
  preloadRef.current = preload;
  onReadyRef.current = onReady;
  onErrorRef.current = onError;
  characterRef.current = character;

  const targetRef = useRef({ x: 0, y: 0 });
  const smoothRef = useRef({ x: 0, y: 0 });
  const frameClockRef = useRef(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [cachedIds, setCachedIds] = useState<string[]>([]);
  const [fading, setFading] = useState(false);

  const reportCache = useCallback(() => {
    if (disposedRef.current) return;
    setCachedIds([...modelsRef.current.keys()]);
  }, []);

  const layoutModel = useCallback((model: Live2DModelInstance) => {
    const app = appRef.current;
    const container = containerRef.current;
    if (!app || !container) return;
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    if (app.screen.width !== width || app.screen.height !== height) {
      app.renderer.resize(width, height);
    }
    const sourceWidth = Math.max(model.internalModel?.width || model.width || 1, 1);
    const sourceHeight = Math.max(model.internalModel?.height || model.height || 1, 1);
    const scale = Math.min((width * 0.92) / sourceWidth, (height * 0.97) / sourceHeight);
    model.scale.set(scale);
    model.anchor.set(0.5, 0.5);
    model.position.set(width / 2, height * 0.505);
    if (model.filters && model.filters.length) {
      model.filterArea = new PIXI.Rectangle(0, 0, width, height);
    }
  }, []);

  const layoutAll = useCallback(() => {
    const app = appRef.current;
    const container = containerRef.current;
    if (!app || !container) return;
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    if (app.screen.width !== width || app.screen.height !== height) {
      app.renderer.resize(width, height);
    }
    for (const entry of modelsRef.current.values()) layoutModel(entry.model);
  }, [layoutModel]);

  // ---------------------------------------------------------------------
  // Runtime overrides: mouse follow + extended mood layer + sliders.
  // Defined as a function of refs so every cached model can share it.
  // ---------------------------------------------------------------------
  const applyOverrides = (entry: ModelEntry) => {
    const core = entry.model.internalModel?.coreModel;
    if (!core) return;
    try {
      const now = performance.now();
      const dt = clamp((now - frameClockRef.current) / 1000, 0.001, 0.25);
      frameClockRef.current = now;
      const s = settingsRef.current;

      if (s.followMouse) {
        const t = targetRef.current;
        const c = smoothRef.current;
        const k = 1 - Math.exp(-dt * 7);
        c.x += (t.x - c.x) * k;
        c.y += (t.y - c.y) * k;
        core.setParameterValueById('ParamAngleX', 30 * c.x);
        core.setParameterValueById('ParamAngleY', 23 * c.y);
        core.setParameterValueById('ParamAngleZ', -5 * c.x * c.y);
        core.setParameterValueById('ParamBodyAngleX', 8 * c.x);
        core.setParameterValueById('ParamBodyAngleZ', -2.5 * c.x);
        core.setParameterValueById('ParamEyeBallX', 0.8 * (0.72 * c.x + 0.28 * t.x));
        core.setParameterValueById('ParamEyeBallY', 0.8 * (0.72 * c.y + 0.28 * t.y));
      }

      // Extended mood layer: smooth 0..1 weight, crossfades old -> new.
      const current = moodRef.current;
      const ext = current && current.group === 'extended' ? current : null;
      const k = 1 - Math.exp(-dt * 14);
      if (ext) {
        if (entry.layerKey !== ext.key) {
          if (entry.layerKey && entry.layerWeight > 0.02 && entry.layerParams) {
            entry.prevLayer = {
              params: entry.layerParams,
              add: entry.layerAdd || {},
              weight: entry.layerWeight,
            };
          }
          entry.layerKey = ext.key;
          entry.layerParams = ext.params || {};
          entry.layerAdd = ext.add || {};
          entry.layerWeight = 0;
        }
        entry.layerWeight += (1 - entry.layerWeight) * k;
      } else if (entry.layerKey) {
        entry.layerWeight += (0 - entry.layerWeight) * k;
        if (entry.layerWeight < 0.008) {
          entry.layerKey = null;
          entry.layerWeight = 0;
          entry.layerParams = null;
          entry.layerAdd = null;
          entry.prevLayer = null;
        }
      }

      const applyLayer = (
        params: Record<string, number>,
        add: Record<string, number>,
        weight: number,
      ) => {
        for (const [id, value] of Object.entries(params)) {
          const cur = getParamValue(core, id);
          core.setParameterValueById(id, cur === null ? value : cur + (value - cur) * weight);
        }
        for (const [id, delta] of Object.entries(add)) {
          const cur = getParamValue(core, id) ?? 0;
          core.setParameterValueById(id, cur + delta * weight);
        }
      };

      if (entry.prevLayer) {
        entry.prevLayer.weight += (0 - entry.prevLayer.weight) * k;
        if (entry.prevLayer.weight < 0.008) {
          entry.prevLayer = null;
        } else {
          applyLayer(entry.prevLayer.params, entry.prevLayer.add, entry.prevLayer.weight);
        }
      }
      if (entry.layerKey && entry.layerWeight > 0.004 && entry.layerParams) {
        applyLayer(entry.layerParams, entry.layerAdd || {}, entry.layerWeight);
      }

      // Manual sliders win over expressions / mood layer.
      if (s.cheek !== null) {
        core.setParameterValueById('ParamCheek', clamp(s.cheek, 0, 1));
      }
      if (s.mouthOpen > 0.01) {
        const mouth = clamp(s.mouthOpen, 0, 1);
        const cur = getParamValue(core, 'ParamMouthOpenY') ?? 0;
        if (cur < mouth) core.setParameterValueById('ParamMouthOpenY', mouth);
      }
    } catch {
      // never break the render loop
    }
  };

  const sampleFrame = (entry: ModelEntry) => {
    try {
      const core = entry.model.internalModel?.coreModel;
      if (!core) return;
      const snap: Record<string, number> = {};
      for (const id of TRACKED_PARAMS) {
        const value = getParamValue(core, id);
        if (value !== null) snap[id] = value;
      }
      entry.snapshot = snap;
    } catch {
      // ignore
    }
  };

  const applyRef = useRef({ overrides: applyOverrides, sample: sampleFrame });
  applyRef.current = { overrides: applyOverrides, sample: sampleFrame };

  const applyMoodNow = useCallback((entry: ModelEntry, def: MoodDef) => {
    const debug = debugRef.current;
    if (debug) debug.lastExpression = def.key;
    try {
      const em = entry.model.internalModel?.motionManager?.expressionManager;
      if (def.group === 'native') {
        const result = entry.model.expression(def.key);
        if (result && typeof (result as Promise<unknown>).catch === 'function') {
          (result as Promise<unknown>).catch(() => {});
        }
      } else {
        // Reset: clear any native exp3. Extended: native exp3 off, runtime layer takes over.
        em?.resetExpression?.();
      }
    } catch {
      // ignore unknown expressions
    }
  }, []);

  const triggerMotion = useCallback((entry: ModelEntry, name: string) => {
    const debug = debugRef.current;
    if (debug) debug.lastMotion = name;
    try {
      const result = entry.model.motion(name, 0, 3);
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        (result as Promise<unknown>).catch(() => {});
      }
    } catch {
      // ignore unknown motions
    }
  }, []);

  const destroyEntry = useCallback(
    (entry: ModelEntry) => {
      try {
        entry.detach?.();
      } catch {
        // ignore
      }
      const app = appRef.current;
      if (app) {
        try {
          app.stage.removeChild(entry.model);
        } catch {
          // ignore
        }
      }
      try {
        destroyLive2DModel(entry.model);
      } catch {
        // ignore
      }
      modelsRef.current.delete(entry.def.id);
      reportCache();
    },
    [reportCache],
  );

  const maybeEvict = useCallback(() => {
    const family = currentFamilyRef.current;
    const active = activeRef.current;
    const fade = fadeRef.current;
    for (const entry of [...modelsRef.current.values()]) {
      if (familyOf(entry.def.id) === family) continue;
      if (active && active.def.id === entry.def.id) continue;
      if (fade && fade.prev.def.id === entry.def.id) continue;
      destroyEntry(entry);
    }
  }, [destroyEntry]);

  const finishFade = useCallback(
    (natural: boolean) => {
      const f = fadeRef.current;
      if (!f) return;
      fadeRef.current = null;
      try {
        PIXI.Ticker.shared.remove(f.tick);
      } catch {
        // ignore
      }
      try {
        f.next.model.filters = null;
        setFilterArea(f.next.model, null);
      } catch {
        // ignore
      }
      if (f.prev !== activeRef.current) {
        try {
          f.prev.model.visible = false;
          f.prev.model.filters = null;
          setFilterArea(f.prev.model, null);
          setModelAutoUpdate(f.prev.model, false);
          f.prev.model.deltaTime = 0;
        } catch {
          // ignore
        }
      }
      if (disposedRef.current) return;
      setFading(false);
      const debug = debugRef.current;
      if (debug && natural) debug.fadeCount += 1;
      maybeEvict();
    },
    [maybeEvict],
  );

  const loadEntry = useCallback(
    async (def: CharacterDef): Promise<ModelEntry | null> => {
      const cached = modelsRef.current.get(def.id);
      if (cached) return cached;
      const inflight = inflightRef.current.get(def.id);
      if (inflight) return inflight;

      const promise = (async (): Promise<ModelEntry | null> => {
        await ensureCubismCoreLoaded();
        const { Live2DModel } = await getLive2DModule();
        if (disposedRef.current || !appRef.current) return null;

        const model = await Live2DModel.from(def.modelUrl, {
          ticker: PIXI.Ticker.shared,
          autoUpdate: false,
          autoFocus: false,
          idleMotionGroup: 'Idle',
        });
        if (disposedRef.current || !appRef.current) {
          destroyLive2DModel(model);
          return null;
        }

        configureMaskBuffers(model);
        disableAutoFocus(model);
        model.eventMode = 'none';
        model.visible = false;

        const entry: ModelEntry = {
          def,
          model,
          snapshot: {},
          layerKey: null,
          layerWeight: 0,
          layerParams: null,
          layerAdd: null,
          prevLayer: null,
        };

        const onUpdate = () => applyRef.current.overrides(entry);
        const onSample = () => applyRef.current.sample(entry);
        model.internalModel?.on('beforeModelUpdate', onUpdate);
        model.internalModel?.on('beforeModelUpdate', onSample);
        entry.detach = () => {
          try {
            model.internalModel?.off('beforeModelUpdate', onUpdate);
            model.internalModel?.off('beforeModelUpdate', onSample);
          } catch {
            // ignore
          }
        };

        layoutModel(model);
        appRef.current.stage.addChild(model);
        modelsRef.current.set(def.id, entry);
        reportCache();
        return entry;
      })();

      inflightRef.current.set(def.id, promise);
      try {
        return await promise;
      } finally {
        inflightRef.current.delete(def.id);
      }
    },
    [layoutModel, reportCache],
  );

  const activate = useCallback(
    (entry: ModelEntry, requestedAt: number) => {
      const app = appRef.current;
      if (!app || disposedRef.current) return;
      // Close any fade still running from a rapid previous switch.
      if (fadeRef.current) finishFade(false);

      const prev = activeRef.current;
      activeRef.current = entry;
      entry.snapshot = {};

      try {
        app.stage.setChildIndex(entry.model, app.stage.children.length - 1);
      } catch {
        // ignore
      }
      entry.model.visible = true;
      entry.model.filters = null;
      setFilterArea(entry.model, null);
      setModelAutoUpdate(entry.model, true);
      entry.model.deltaTime = 0;
      layoutModel(entry.model);

      const moodDef = moodRef.current || RESET_MOOD;
      applyMoodNow(entry, moodDef);
      if (motionRef.current) triggerMotion(entry, motionRef.current);

      const debug = debugRef.current;
      if (debug) {
        debug.characterId = entry.def.id;
        debug.modelUrl = entry.def.modelUrl;
        debug.ready = true;
        debug.error = null;
        debug.lastSwitchMs = Math.round(performance.now() - requestedAt);
      }
      window.__dwModel = entry.model;
      window.__dwApp = app;
      frameClockRef.current = performance.now();
      if (!settingsRef.current.followMouse) {
        smoothRef.current = { ...targetRef.current };
      }
      setReady(true);
      setLoading(false);
      setError(null);

      if (prev && prev !== entry) {
        // Freeze the old model at its last pose underneath, and fade the new
        // model in on top (AlphaFilter on the top layer = true crossfade with
        // no transparency dip). No reloading, no loading overlay.
        setModelAutoUpdate(prev.model, false);
        prev.model.deltaTime = 0;
        const filter = new PIXI.AlphaFilter(0);
        entry.model.filters = [filter];
        entry.model.filterArea = new PIXI.Rectangle(0, 0, app.screen.width, app.screen.height);
        const fade: FadeState = {
          prev,
          next: entry,
          filter,
          t0: performance.now(),
          requestedAt,
          tick: () => {},
        };
        const tickFn = () => {
          if (fadeRef.current !== fade) return;
          const p = clamp((performance.now() - fade.t0) / CROSSFADE_MS, 0, 1);
          filter.alpha = p;
          if (p >= 1) finishFade(true);
        };
        fade.tick = tickFn;
        fadeRef.current = fade;
        PIXI.Ticker.shared.add(tickFn);
        setFading(true);
      } else {
        setFading(false);
        maybeEvict();
      }
      onReadyRef.current?.(entry.def.id);
    },
    [applyMoodNow, finishFade, layoutModel, maybeEvict, triggerMotion],
  );

  // Pointer tracking: normalize the pointer position relative to the canvas.
  useEffect(() => {
    const handlePointer = (e: PointerEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = clamp((e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2), -1, 1);
      const ny = clamp((e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2), -1, 1);
      targetRef.current = { x: nx, y: -ny };
    };
    const reset = () => {
      targetRef.current = { x: 0, y: 0 };
    };
    window.addEventListener('pointermove', handlePointer, { passive: true });
    window.addEventListener('pointerdown', handlePointer, { passive: true });
    document.addEventListener('pointerleave', reset);
    return () => {
      window.removeEventListener('pointermove', handlePointer);
      window.removeEventListener('pointerdown', handlePointer);
      document.removeEventListener('pointerleave', reset);
    };
  }, []);

  // One PIXI Application for the whole lifetime of the stage: the canvas is
  // never recreated on wardrobe switches.
  useEffect(() => {
    disposedRef.current = false;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    const app = new PIXI.Application({
      view: canvas,
      width,
      height,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preserveDrawingBuffer: true,
    });
    appRef.current = app;
    window.__dwApp = app;

    const resizeObserver = new ResizeObserver(() => {
      window.requestAnimationFrame(() => layoutAll());
    });
    resizeObserver.observe(container);

    const initialDef = characterRef.current;
    const debug: DWDebug = {
      ready: false,
      error: null,
      modelUrl: initialDef?.modelUrl || '',
      characterId: initialDef?.id || '',
      lastExpression: moodRef.current?.key || 'Reset',
      lastMotion: '',
      preloaded: () => [...modelsRef.current.keys()],
      switching: () => Boolean(fadeRef.current),
      lastSwitchMs: 0,
      fadeCount: 0,
      getParam: (id: string) => {
        const active = activeRef.current;
        if (active && Object.prototype.hasOwnProperty.call(active.snapshot, id)) {
          return active.snapshot[id];
        }
        try {
          const core = active?.model.internalModel?.coreModel;
          const value = core?.getParameterValueById?.(id);
          return typeof value === 'number' ? value : null;
        } catch {
          return null;
        }
      },
      getParams: (ids: string[]) => {
        const out: Record<string, number | null> = {};
        for (const id of ids) out[id] = debug.getParam(id);
        return out;
      },
      opaqueRatio: () => {
        const currentApp = appRef.current;
        const active = activeRef.current;
        if (!currentApp || !active) return 0;
        try {
          currentApp.render();
          const px = currentApp.renderer.extract.pixels();
          let nonTransparent = 0;
          for (let i = 3; i < px.length; i += 4) {
            if (px[i] > 12) nonTransparent += 1;
          }
          return Math.round((nonTransparent / (px.length / 4)) * 10000) / 10000;
        } catch {
          return -1;
        }
      },
      freeze: () => PIXI.Ticker.shared.stop(),
      unfreeze: () => PIXI.Ticker.shared.start(),
    };
    debugRef.current = debug;
    window.__dwDebug = debug;

    return () => {
      disposedRef.current = true;
      resizeObserver.disconnect();
      const fade = fadeRef.current;
      if (fade) {
        fadeRef.current = null;
        try {
          PIXI.Ticker.shared.remove(fade.tick);
        } catch {
          // ignore
        }
      }
      for (const entry of modelsRef.current.values()) {
        try {
          entry.detach?.();
        } catch {
          // ignore
        }
        try {
          destroyLive2DModel(entry.model);
        } catch {
          // ignore
        }
      }
      modelsRef.current.clear();
      inflightRef.current.clear();
      activeRef.current = null;
      try {
        app.destroy(true);
      } catch {
        // ignore
      }
      appRef.current = null;
      window.__dwModel = undefined;
      window.__dwApp = undefined;
      if (window.__dwDebug === debug) {
        debug.ready = false;
        window.__dwDebug = undefined;
      }
      if (debugRef.current === debug) debugRef.current = null;
    };
  }, [layoutAll]);

  // Load + activate the selected character. Cached outfits activate instantly
  // (a 220ms crossfade); uncached ones load while the old model stays visible.
  useEffect(() => {
    let cancelled = false;
    const requestedAt = performance.now();
    const def = character;
    currentFamilyRef.current = familyOf(def.id);
    (async () => {
      try {
        const entry = await loadEntry(def);
        if (cancelled || !entry || disposedRef.current) return;
        activate(entry, requestedAt);
      } catch (err) {
        if (cancelled || disposedRef.current) return;
        const message = err instanceof Error ? err.message : 'Live2D 模型加载失败';
        console.error('[Live2D] load failed:', err);
        setError(message);
        setReady(false);
        setLoading(false);
        const debug = debugRef.current;
        if (debug) {
          debug.ready = false;
          debug.error = message;
        }
        onErrorRef.current?.(def.id, message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [character.id, character.modelUrl, reloadTick, loadEntry, activate]);

  // Background preload of the same character's other outfits (2 at a time).
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const family = familyOf(character.id);
      const queue = preloadRef.current.filter(
        (c) => familyOf(c.id) === family && c.id !== character.id,
      );
      if (!queue.length) return;
      const worker = async () => {
        while (!cancelled && queue.length) {
          const def = queue.shift();
          if (!def) break;
          if (modelsRef.current.has(def.id) || inflightRef.current.has(def.id)) continue;
          try {
            await loadEntry(def);
          } catch {
            // Preload is best-effort: a failure here never affects the stage.
          }
        }
      };
      void Promise.all([worker(), worker()]);
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [character.id, character.modelUrl, reloadTick, loadEntry]);

  // Mood prop changes + expression cues (same-mood re-clicks).
  const lastMoodCueRef = useRef<number | null>(null);
  useEffect(() => {
    const def = MOOD_BY_KEY[mood] || RESET_MOOD;
    moodRef.current = def;
    const debug = debugRef.current;
    if (debug) debug.lastExpression = def.key;
    if (!expressionCue) return;
    if (lastMoodCueRef.current === expressionCue.id) return;
    lastMoodCueRef.current = expressionCue.id;
    const active = activeRef.current;
    if (active) applyMoodNow(active, def);
  }, [mood, expressionCue, applyMoodNow]);

  // Motion state (declarative) and motion cues.
  useEffect(() => {
    motionRef.current = motion;
  }, [motion]);

  const lastMotionCueRef = useRef<number | null>(null);
  useEffect(() => {
    if (!motionCue) return;
    if (lastMotionCueRef.current === motionCue.id) return;
    lastMotionCueRef.current = motionCue.id;
    const debug = debugRef.current;
    if (debug) debug.lastMotion = motionCue.name;
    const active = activeRef.current;
    if (active) triggerMotion(active, motionCue.name);
  }, [motionCue, triggerMotion]);

  const retry = useCallback(() => {
    const id = characterRef.current?.id || '';
    const entry = modelsRef.current.get(id);
    if (entry) {
      if (activeRef.current === entry) activeRef.current = null;
      destroyEntry(entry);
    }
    setError(null);
    setReloadTick((t) => t + 1);
  }, [destroyEntry]);

  return (
    <div
      className={`stage${ready ? ' is-ready' : ''}`}
      ref={containerRef}
      data-testid="stage"
      data-character={character.id}
      data-ready={ready ? 'true' : 'false'}
      data-switching={fading ? 'true' : 'false'}
      data-preloaded={cachedIds.join(',')}
    >
      <canvas ref={canvasRef} className="live2d-canvas" data-testid="stage-canvas" />
      {loading && !error && (
        <div className="stage-overlay" data-testid="stage-loading">
          <span className="spinner" aria-hidden="true" />
          <p>正在唤醒「{character.short}」…</p>
          <small>Cubism Core · 加载 .moc3 与贴图</small>
        </div>
      )}
      {error && (
        <div className="stage-overlay stage-error" data-testid="stage-error" role="alert">
          <p>模型加载失败：{error}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={retry}>
            重新加载
          </button>
        </div>
      )}
    </div>
  );
}
