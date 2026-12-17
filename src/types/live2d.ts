import type * as PIXI from 'pixi.js';

export interface Live2DCoreModelLike {
  setParameterValueById(id: string, value: number): void;
  getParameterValueById?(id: string): number;
}

export interface Live2DMotionManagerLike {
  currentAudio?: HTMLAudioElement;
  currentAnalyzer?: AnalyserNode;
  currentContext?: AudioContext;
  expressionManager?: {
    resetExpression(): void;
  };
  lipSyncIds?: string[];
}

export interface Live2DModelInstance extends PIXI.Container {
  deltaTime: number;
  automator?: { autoUpdate: boolean };
  motion(group: string, index: number, priority: number): Promise<boolean>;
  expression(name?: string): Promise<boolean>;
  stopMotions(): void;
  stopSpeaking(): void;
  anchor: { set(x: number, y?: number): void };
  internalModel?: {
    on(event: string, listener: (...args: unknown[]) => void): void;
    off(event: string, listener: (...args: unknown[]) => void): void;
    width?: number;
    height?: number;
    coreModel?: Live2DCoreModelLike;
    renderer?: {
      _clippingManager?: {
        getClippingMaskCount(): number;
        release(): void;
      };
      getRenderTextureCount(): number;
      initialize(model: Live2DCoreModelLike, maskBufferCount: number): void;
    };
    lipSync?: boolean;
    motionManager?: Live2DMotionManagerLike;
    eyeTracking?: { enabled: boolean };
    focus?: { enabled: boolean };
  };
  destroy(options?: unknown): void;
}

export interface Live2DModelCtor {
  registerTicker(ticker: unknown): void;
  from(source: string, options?: Record<string, unknown>): Promise<Live2DModelInstance>;
}
