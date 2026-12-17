/**
 * 心情 / 表情 registry.
 *
 * Two layers, both driving real Cubism parameters:
 *  - native:    the 8 expressions shipped inside every .moc3 model as exp3 files
 *               (applied through Cubism's ExpressionManager, with fade in/out).
 *  - extended:  10 extra moods built at runtime from parameter combinations
 *               (eyes / eye-smile / iris size / mouth shape / cheek / gaze /
 *               head & body offsets). They are blended on top of the current
 *               motion & expression inside `beforeModelUpdate`, so they work
 *               with any outfit model (all outfits share the same 30 params)
 *               and survive wardrobe switches without reloading.
 *
 * Values respect the Cubism parameter ranges queried from the real model:
 *   EyeOpen 0..1.18, EyeSmile 0..1, IrisSize -1..1, MouthOpenY 0..1,
 *   MouthForm -1..1, MouthPucker 0..1, MouthWidth -1..1, MouthX -1..1,
 *   Cheek 0..1, EyeBallX/Y -1..1, AngleX/Y/Z -30..30, BodyAngleX/Z -10..10.
 */
export type MoodGroup = 'reset' | 'native' | 'extended';

export interface MoodDef {
  key: string;
  label: string;
  glyph: string;
  en: string;
  color: string;
  group: MoodGroup;
  /** Short Chinese note describing what the mood does (shown under the grid). */
  desc: string;
  /** Optional motion3 name triggered together with the mood. */
  motion?: string;
  /** Runtime parameter targets (blended: base -> value over the mood weight). */
  params?: Record<string, number>;
  /** Runtime additive offsets (keeps mouse-follow / idle sway intact). */
  add?: Record<string, number>;
}

export const RESET_MOOD: MoodDef = {
  key: 'Reset',
  label: '自然',
  glyph: '然',
  en: 'Neutral',
  color: '#7f8aa8',
  group: 'reset',
  desc: '清除表情，回到 Idle 呼吸与眨眼；扩展心情的运行时叠加同时淡出。',
};

export const NATIVE_MOODS: MoodDef[] = [
  {
    key: 'Smile',
    label: '开心',
    glyph: '喜',
    en: 'Smile',
    color: '#ffb02e',
    group: 'native',
    desc: 'exp3 Smile：眼笑 1.0、腮红 0.54、嘴角 0.86，并点头。',
    motion: 'Nod',
  },
  {
    key: 'Curious',
    label: '好奇',
    glyph: '奇',
    en: 'Curious',
    color: '#6d8dff',
    group: 'native',
    desc: 'exp3 Curious：睁大双眼 1.15、嘴角微扬 0.17。',
  },
  {
    key: 'Surprise',
    label: '惊讶',
    glyph: '惊',
    en: 'Surprise',
    color: '#ff8a3d',
    group: 'native',
    desc: 'exp3 Surprise：双眼 1.16、瞳孔缩小 -0.55、嘟嘴 0.72。',
  },
  {
    key: 'Blush',
    label: '害羞',
    glyph: '羞',
    en: 'Blush',
    color: '#ff6f91',
    group: 'native',
    desc: 'exp3 Blush：腮红 0.96、嘴角 0.4、微眨眼 0.86。',
  },
  {
    key: 'Pout',
    label: '嘟嘴',
    glyph: '嘟',
    en: 'Pout',
    color: '#c77dff',
    group: 'native',
    desc: 'exp3 Pout：嘴角 -0.89、收圆 0.63。',
  },
  {
    key: 'Winking',
    label: '眨眼',
    glyph: '眨',
    en: 'Winking',
    color: '#ff6fae',
    group: 'native',
    desc: 'exp3 Winking：单眼闭合 + 笑眼、腮红 0.33，并做 Wink 动作。',
    motion: 'Wink',
  },
  {
    key: 'Focus',
    label: '专注',
    glyph: '专',
    en: 'Focus',
    color: '#2ec4b6',
    group: 'native',
    desc: 'exp3 Focus：眯眼 0.81/0.84、瞳孔微调、嘴角 0.23。',
  },
  {
    key: 'Smirk',
    label: '俏皮',
    glyph: '俏',
    en: 'Smirk',
    color: '#f4a261',
    group: 'native',
    desc: 'exp3 Smirk：半眯眼、嘴角 0.59、歪嘴 -0.41。',
  },
];

export const EXTENDED_MOODS: MoodDef[] = [
  {
    key: 'Angry',
    label: '生气',
    glyph: '怒',
    en: 'Angry',
    color: '#e5484d',
    group: 'extended',
    desc: '运行时：眯眼瞪视 0.42 + 嘴角 -1 张开 0.16 + 低头前倾 + 气得腮红 0.55。',
    params: {
      ParamEyeLOpen: 0.42,
      ParamEyeROpen: 0.42,
      ParamEyeLSmile: 0,
      ParamEyeRSmile: 0,
      ParamIrisSize: -0.2,
      ParamMouthForm: -1,
      ParamMouthWidth: -0.35,
      ParamMouthPucker: 0.3,
      ParamMouthOpenY: 0.16,
      ParamMouthX: -0.15,
      ParamCheek: 0.55,
    },
    add: {
      ParamAngleY: -8,
      ParamAngleZ: 6,
      ParamBodyAngleX: -4,
      ParamBodyAngleZ: 2,
      ParamEyeBallY: -0.05,
    },
  },
  {
    key: 'Sad',
    label: '难过',
    glyph: '悲',
    en: 'Sad',
    color: '#5b8def',
    group: 'extended',
    desc: '运行时：垂眼 0.58 + 缩瞳 -0.35 + 抿嘴微张 0.18 + 低头歪向一侧 + 腮红 0.45。',
    params: {
      ParamEyeLOpen: 0.58,
      ParamEyeROpen: 0.58,
      ParamEyeLSmile: 0,
      ParamEyeRSmile: 0,
      ParamIrisSize: -0.35,
      ParamMouthForm: -1,
      ParamMouthPucker: 0.45,
      ParamMouthOpenY: 0.18,
      ParamMouthWidth: -0.5,
      ParamMouthX: 0,
      ParamCheek: 0.45,
    },
    add: {
      ParamAngleY: -9,
      ParamAngleZ: 8,
      ParamEyeBallY: -0.35,
      ParamBodyAngleZ: -3,
      ParamWeightShift: -0.25,
    },
  },
  {
    key: 'Sleepy',
    label: '困倦',
    glyph: '困',
    en: 'Sleepy',
    color: '#8b7bbf',
    group: 'extended',
    desc: '运行时：半闭眼 0.3 + 张嘴打哈欠 0.42 + 歪头 9° + 视线下垂。',
    params: {
      ParamEyeLOpen: 0.28,
      ParamEyeROpen: 0.3,
      ParamEyeLSmile: 0.15,
      ParamEyeRSmile: 0.15,
      ParamIrisSize: -0.1,
      ParamMouthForm: 0.05,
      ParamMouthPucker: 0.15,
      ParamMouthOpenY: 0.42,
      ParamCheek: 0.2,
    },
    add: {
      ParamAngleY: -5,
      ParamAngleZ: 9,
      ParamEyeBallY: -0.35,
      ParamBodyAngleX: 2,
    },
  },
  {
    key: 'Love',
    label: '心动',
    glyph: '心',
    en: 'Love',
    color: '#ff5c9a',
    group: 'extended',
    desc: '运行时：笑眼 0.8 + 放大瞳孔 + 满腮红 + 张嘴笑 + 歪头，并点头。',
    params: {
      ParamEyeLOpen: 1.0,
      ParamEyeROpen: 1.0,
      ParamEyeLSmile: 0.8,
      ParamEyeRSmile: 0.8,
      ParamIrisSize: 0.35,
      ParamCheek: 1,
      ParamMouthForm: 0.9,
      ParamMouthOpenY: 0.4,
      ParamMouthPucker: 0.1,
      ParamMouthWidth: 0.2,
    },
    add: {
      ParamAngleY: 4,
      ParamAngleZ: -7,
      ParamEyeBallY: 0.15,
      ParamEyeBallX: 0.15,
    },
    motion: 'Nod',
  },
  {
    key: 'Cry',
    label: '哭泣',
    glyph: '哭',
    en: 'Cry',
    color: '#4fa3e0',
    group: 'extended',
    desc: '运行时：垂眼 + 张嘴哭 0.5 + 嘴角 -0.85 + 腮红 0.5 + 身体重心偏移。',
    params: {
      ParamEyeLOpen: 0.55,
      ParamEyeROpen: 0.55,
      ParamEyeLSmile: 0.05,
      ParamEyeRSmile: 0.05,
      ParamIrisSize: -0.2,
      ParamCheek: 0.5,
      ParamMouthForm: -0.85,
      ParamMouthOpenY: 0.5,
      ParamMouthPucker: 0.2,
      ParamMouthWidth: -0.4,
    },
    add: {
      ParamAngleY: -4,
      ParamAngleZ: -4,
      ParamEyeBallY: 0.15,
      ParamBodyAngleY: -2,
      ParamWeightShift: 0.4,
    },
  },
  {
    key: 'Proud',
    label: '得意',
    glyph: '傲',
    en: 'Proud',
    color: '#e0a53a',
    group: 'extended',
    desc: '运行时：半眯眼俯视 + 抬下巴 9° + 嘴角 0.65 歪嘴 + 歪头。',
    params: {
      ParamEyeLOpen: 0.45,
      ParamEyeROpen: 0.45,
      ParamEyeLSmile: 0.4,
      ParamEyeRSmile: 0.4,
      ParamIrisSize: -0.05,
      ParamMouthForm: 0.65,
      ParamMouthWidth: 0.3,
      ParamMouthX: 0.35,
      ParamMouthOpenY: 0,
      ParamCheek: 0.15,
    },
    add: {
      ParamAngleY: 9,
      ParamAngleZ: -6,
      ParamEyeBallY: -0.32,
      ParamBodyAngleZ: 3,
    },
  },
  {
    key: 'Puzzled',
    label: '疑惑',
    glyph: '惑',
    en: 'Puzzled',
    color: '#9a7bff',
    group: 'extended',
    desc: '运行时：一睁一眯不对称眼 + 歪头 10° + 小圆嘴 + 向上斜看。',
    params: {
      ParamEyeLOpen: 0.95,
      ParamEyeROpen: 0.38,
      ParamEyeLSmile: 0,
      ParamEyeRSmile: 0,
      ParamIrisSize: 0.1,
      ParamMouthForm: -0.2,
      ParamMouthPucker: 0.45,
      ParamMouthWidth: -0.45,
      ParamMouthX: 0.25,
      ParamMouthOpenY: 0,
      ParamCheek: 0,
    },
    add: {
      ParamAngleZ: 10,
      ParamAngleY: 5,
      ParamEyeBallX: 0.35,
      ParamEyeBallY: 0.35,
    },
    motion: 'Turn',
  },
  {
    key: 'Fear',
    label: '恐惧',
    glyph: '惧',
    en: 'Fear',
    color: '#6b7a99',
    group: 'extended',
    desc: '运行时：瞪大眼 1.15 + 缩瞳 -0.6 + 张嘴 0.6 + 收肩 + 后退。',
    params: {
      ParamEyeLOpen: 1.15,
      ParamEyeROpen: 1.15,
      ParamEyeLSmile: 0,
      ParamEyeRSmile: 0,
      ParamIrisSize: -0.6,
      ParamMouthForm: -0.55,
      ParamMouthOpenY: 0.6,
      ParamMouthPucker: 0.5,
      ParamMouthWidth: -0.3,
      ParamCheek: 0.1,
    },
    add: {
      ParamAngleY: -3,
      ParamAngleZ: -3,
      ParamEyeBallX: -0.15,
      ParamEyeBallY: 0.1,
      ParamBodyAngleX: -2,
      ParamShoulder: 0.6,
    },
  },
  {
    key: 'Excited',
    label: '兴奋',
    glyph: '奋',
    en: 'Excited',
    color: '#ff8a3d',
    group: 'extended',
    desc: '运行时：大眼笑 + 大张嘴 0.75 + 嘴角 0.95 + 腮红 0.85 + 抬头。',
    params: {
      ParamEyeLOpen: 1.05,
      ParamEyeROpen: 1.05,
      ParamEyeLSmile: 0.7,
      ParamEyeRSmile: 0.7,
      ParamIrisSize: 0.15,
      ParamCheek: 0.85,
      ParamMouthForm: 0.95,
      ParamMouthOpenY: 0.75,
      ParamMouthWidth: 0.45,
      ParamMouthX: 0,
    },
    add: {
      ParamAngleY: 5,
      ParamAngleZ: 3,
      ParamEyeBallY: 0.1,
    },
    motion: 'Nod',
  },
  {
    key: 'Deadpan',
    label: '无语',
    glyph: '冷',
    en: 'Deadpan',
    color: '#7f8aa8',
    group: 'extended',
    desc: '运行时：死鱼半睁眼 0.38 + 扁平嘴 -0.45 + 侧目 -0.55 + 歪头。',
    params: {
      ParamEyeLOpen: 0.38,
      ParamEyeROpen: 0.38,
      ParamEyeLSmile: 0,
      ParamEyeRSmile: 0,
      ParamIrisSize: -0.1,
      ParamCheek: 0,
      ParamMouthForm: -0.45,
      ParamMouthWidth: -0.6,
      ParamMouthOpenY: 0,
      ParamMouthPucker: 0.15,
      ParamMouthX: 0,
    },
    add: {
      ParamAngleZ: -7,
      ParamAngleY: -2,
      ParamEyeBallX: -0.55,
      ParamEyeBallY: -0.18,
    },
  },
];

export const MOODS: MoodDef[] = [RESET_MOOD, ...NATIVE_MOODS, ...EXTENDED_MOODS];

export const MOOD_BY_KEY: Record<string, MoodDef> = Object.fromEntries(
  MOODS.map((m) => [m.key, m]),
);

export const TOTAL_MOOD_COUNT = MOODS.length;
export const NATIVE_MOOD_COUNT = NATIVE_MOODS.length;
export const EXTENDED_MOOD_COUNT = EXTENDED_MOODS.length;
