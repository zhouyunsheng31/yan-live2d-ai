import generated from './characters.generated.json';

export interface CharacterStats {
  parameters: number;
  motions: string[];
  expressions: string[];
  meshes: number;
  modelVersion: string;
}

interface GeneratedEntry {
  entry: string;
  folder: string;
  modelDir: string;
  zipUrl: string;
  zipBytes: number;
  stats: CharacterStats;
  source: string;
}

const GEN = generated as Record<string, GeneratedEntry>;

export interface CharacterDef {
  id: string;
  name: string;
  short: string;
  outfit: string;
  badge: string;
  desc: string;
  accent: [string, string];
  entry: string;
  folder: string;
  modelDir: string;
  modelUrl: string;
  zipUrl: string;
  zipBytes: number;
  stats: CharacterStats;
  image: string;
  fallbackImage: string;
  lines: string[];
  modelReady: boolean;
}

interface Meta {
  name: string;
  short: string;
  outfit: string;
  badge: string;
  desc: string;
  accent: [string, string];
  lines: string[];
}

const META: Record<string, Meta> = {
  yan: {
    name: '妍 Yan',
    short: '原版妍',
    outfit: '原版 · 橙色连帽衫',
    badge: '原创主角',
    desc: '深青双丸子头 + 橙色连帽衫，琥珀色大眼。10 秒前她还在立绘里，现在会眨眼、呼吸，还会看你。',
    accent: ['#7c5cff', '#ff8a5c'],
    lines: [
      '我在！鼠标再往右一点点，我就能看到啦。',
      '今天想先做什么？换套衣服再出发也可以哦。',
      '记得喝水，肩颈放松一下。',
    ],
  },
  'yan-maid': {
    name: '妍 · 女仆装',
    short: '女仆装',
    outfit: '换装 · 经典女仆',
    badge: '换装',
    desc: '黑色连衣裙、白色蕾丝围裙与过膝袜。保持同一张脸和站姿，只换了一身行头。',
    accent: ['#ff7ab8', '#8b7bff'],
    lines: [
      '主人，今天的下午茶想喝点什么？',
      '女仆装已就位，随时可以开播～',
      '围裙口袋里藏着一颗糖，要吗？',
    ],
  },
  'yan-pajama': {
    name: '妍 · 睡衣',
    short: '睡衣',
    outfit: '换装 · 星星睡衣',
    badge: '换装',
    desc: '奶白和浅蓝的星星睡衣套装，脚上是毛绒小兔拖鞋。适合深夜还不想睡的人。',
    accent: ['#5aa9ff', '#ffd166'],
    lines: [
      '哈欠…这么晚还不睡吗？',
      '星星睡衣软乎乎的，好想窝在沙发里。',
      '再讲一个睡前故事就睡，好不好？',
    ],
  },
  'yan-school': {
    name: '妍 · 学院装',
    short: '学院装',
    outfit: '换装 · 水手服',
    badge: '换装',
    desc: '藏青水手服、白色领巾和格纹百褶裙，标准日系学院风。',
    accent: ['#3d6bff', '#62d9c9'],
    lines: [
      '学长，今天的作业写完了吗？',
      '水手服配格纹裙，是开学的感觉！',
      '放学后一起去图书馆吗？',
    ],
  },
  nova: {
    name: '星野 Nova',
    short: '星野 Nova',
    outfit: '提示词生成 · 水手服',
    badge: '提示词生成',
    desc: '没有参考图，只凭一段文字描述走完整条管线：银白长发、海蓝眼睛的水手服少女。',
    accent: ['#8aa7ff', '#e0c8ff'],
    lines: [
      '初次见面，我是星野 Nova。',
      '从一条提示词里诞生，感觉好神奇！',
      '你写的每一个词，都会变成我的样子吗？',
    ],
  },
};

const ORDER = ['yan', 'yan-maid', 'yan-pajama', 'yan-school', 'nova'];

function toDef(id: string): CharacterDef | null {
  const gen = GEN[id];
  const meta = META[id];
  if (!gen || !meta) return null;
  return {
    id,
    ...meta,
    entry: gen.entry,
    folder: gen.folder,
    modelDir: gen.modelDir,
    modelUrl: `${gen.modelDir}/${gen.entry}`,
    zipUrl: gen.zipUrl,
    zipBytes: gen.zipBytes,
    stats: gen.stats,
    image: `/showcase/${id}.png`,
    fallbackImage: `${gen.modelDir}/${gen.folder}_icon.png`,
    modelReady: true,
  };
}

export const CHARACTERS: CharacterDef[] = ORDER.map(toDef).filter(
  (c): c is CharacterDef => Boolean(c),
);

/** Turn a finished local pipeline job into a playable character. */
export function characterFromJob(
  job: {
    id: string;
    name?: string;
    prompt?: string;
    result?: {
      id: string;
      name: string;
      entry: string;
      modelFolder: string;
      modelUrl: string;
      zipUrl: string;
      zipBytes: number;
      stats: CharacterStats;
    } | null;
  },
  options: { fromImage?: boolean } = {},
): CharacterDef | null {
  const r = job.result;
  if (!r) return null;
  const name = (r.name || job.name || '我的角色').slice(0, 24);
  const fromImage = options.fromImage ?? !job.prompt;
  return {
    id: r.id,
    name,
    short: name.slice(0, 5),
    outfit: fromImage ? '上传图片 · 新角色' : '提示词生成 · 新角色',
    badge: '本地新生成',
    desc: (fromImage ? job.prompt || '由上传的角色图直接建模生成。' : job.prompt || '').slice(0, 80),
    accent: ['#6d4dff', '#ff7aa2'],
    entry: r.entry,
    folder: r.modelFolder,
    modelDir: `/models/${r.id}`,
    modelUrl: r.modelUrl,
    zipUrl: r.zipUrl,
    zipBytes: r.zipBytes,
    stats: r.stats,
    image: `/models/${r.id}/${r.modelFolder}_icon.png`,
    fallbackImage: `/models/${r.id}/${r.modelFolder}_icon.png`,
    lines: ['你好，我是刚被做出来的新角色。', '试试拖动鼠标，我会看着你。'],
    modelReady: true,
  };
}

/** Outfits of the same character share a family, so the stage can cache and
 * preload them together (e.g. yan / yan-maid / yan-pajama / yan-school). */
export function familyOf(id: string): string {
  if (id === 'yan' || id.startsWith('yan-')) return 'yan';
  return id;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '';
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}
