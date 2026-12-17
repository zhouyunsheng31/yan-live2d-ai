#!/usr/bin/env node
/**
 * DreamWeave Live2D character pipeline (local).
 *
 *   prompt (+ optional reference/upload image)
 *     -> gen-image (GPT Image bridge)      -> raw transparent full-body PNG
 *     -> clean_alpha.py                     -> crisp alpha PNG
 *     -> LumiMotion-Atelier studio.py build -> Cubism 4 .moc3 model dir
 *     -> copy to public/models/<id>/ + zip  -> public/downloads/<id>.zip
 *
 * Usage:
 *   node pipeline/create_character.mjs --id nyx --name "夜莺 Nyx" \
 *     --prompt "..." [--ref path.png] [--job pipeline/jobs/nyx.json]
 *     [--skip-image] [--image path.png]
 *
 * Progress is written to the job JSON (used by server/local-server.mjs) and
 * printed to stdout. No secrets are printed.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const LUMI_REPO =
  process.env.LUMI_REPO ||
  '/root/.pots/bots/xiaoguo/workspace/live2d-research/repos/LumiMotion-Atelier';
const LUMI_PYTHON =
  process.env.LUMI_PYTHON ||
  '/root/.pots/bots/xiaoguo/workspace/live2d-yan/.venv/bin/python';
const LUMI_HOME = process.env.LUMI_HOME || path.join(ROOT, 'pipeline', '.lumi-home');
const CLEAN_PY = path.join(__dirname, 'clean_alpha.py');

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) args[k] = true;
      else {
        args[k] = next;
        i++;
      }
    }
  }
  return args;
}

const args = parseArgs(process.argv);
if (!args.id) {
  console.error('missing --id');
  process.exit(2);
}
const id = String(args.id).replace(/[^a-zA-Z0-9_-]/g, '');
const name = String(args.name || id);
const prompt = String(args.prompt || '');
if (!prompt && !args.image) {
  console.error('missing --prompt (or --image)');
  process.exit(2);
}
const jobPath = args.job ? path.resolve(ROOT, String(args.job)) : null;
const refPath = args.ref ? path.resolve(ROOT, String(args.ref)) : null;
const skipImage = Boolean(args['skip-image']);
const imagePath = args.image ? path.resolve(ROOT, String(args.image)) : null;
const styleRefPath = args['style-ref']
  ? path.resolve(ROOT, String(args['style-ref']))
  : null;
const size = String(args.size || '1024x1536');

const dirs = {
  raw: path.join(__dirname, 'raw'),
  clean: path.join(__dirname, 'clean'),
  build: path.join(__dirname, 'build'),
  jobs: path.join(__dirname, 'jobs'),
  logs: path.join(__dirname, 'logs'),
  models: path.join(ROOT, 'public', 'models'),
  downloads: path.join(ROOT, 'public', 'downloads'),
};
for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });

const job = {
  id,
  name,
  prompt,
  status: 'queued',
  step: 'queued',
  progress: 0,
  message: '任务已排队',
  startedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  logs: [],
  result: null,
  error: null,
};
let jobWriteCount = 0;
function writeJob(patch = {}) {
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
  if (!jobPath) return;
  const tmp = `${jobPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(job, null, 2));
  fs.renameSync(tmp, jobPath);
  jobWriteCount++;
}
function log(line) {
  const text = `[${new Date().toISOString().slice(11, 19)}] ${line}`;
  console.log(text);
  job.logs.push(text);
  if (job.logs.length > 80) job.logs.splice(0, job.logs.length - 80);
  writeJob();
}
function run(cmd, cmdArgs, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, {
      cwd: opts.cwd || ROOT,
      env: { ...process.env, ...(opts.env || {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString();
      if (opts.echo) process.stdout.write(d);
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
      if (opts.echo) process.stderr.write(d);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else
        reject(
          new Error(
            `${path.basename(cmd)} exited ${code}: ${(stderr || stdout).slice(-1200)}`,
          ),
        );
    });
  });
}

/** Minimal zip writer (STORE + deflate per file) so we don't need system zip. */
function zipDirectory(dir, zipFile, rootName) {
  const files = [];
  (function walk(d, rel) {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(d, entry.name);
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(full, r);
      else files.push({ full, name: r });
    }
  })(dir, '');
  const chunks = [];
  const central = [];
  let offset = 0;
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  for (const f of files) {
    const data = fs.readFileSync(f.full);
    const nameBuf = Buffer.from(`${rootName}/${f.name}`, 'utf8');
    const crc = crc32(data);
    const deflated = zlib.deflateRawSync(data, { level: 6 });
    const useDeflate = deflated.length < data.length;
    const payload = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, payload);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0x21, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(payload.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + payload.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(zipFile, Buffer.concat([...chunks, centralBuf, end]));
  return files.length;
}

async function withBuildLock(fn) {
  const lock = path.join(__dirname, '.build.lock');
  const started = Date.now();
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch {
      if (Date.now() - started > 20 * 60 * 1000) throw new Error('build lock timeout');
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  try {
    return await fn();
  } finally {
    try {
      fs.rmdirSync(lock);
    } catch {}
  }
}

async function main() {
  const rawPng = path.join(dirs.raw, `${id}.png`);
  const cleanPng = path.join(dirs.clean, `${id}.png`);
  const buildOut = path.join(dirs.build, id);
  fs.rmSync(buildOut, { recursive: true, force: true });

  if (skipImage || imagePath) {
    writeJob({ status: 'running', step: 'image', progress: 18, message: '使用已提供的角色图' });
    const src = imagePath || rawPng;
    if (!fs.existsSync(src)) throw new Error(`输入图片不存在: ${src}`);
    log(`使用已有图片 ${path.relative(ROOT, src)}`);
  } else {
    writeJob({ status: 'running', step: 'image', progress: 6, message: '正在绘制正面全身立绘…' });
    const genArgs = ['--size', size, '--background', 'transparent', '--quality', 'high', '--wait'];
    if (refPath) {
      if (!fs.existsSync(refPath)) throw new Error(`参考图不存在: ${refPath}`);
      genArgs.push('-r', refPath);
      log(`参考图 ${path.relative(ROOT, refPath)}`);
    }
    genArgs.push(prompt, rawPng);
    log('gen-image 开始生成（GPT Image 桥，--wait）');
    const genStart = Date.now();
    await run('gen-image', genArgs, { echo: false });
    if (!fs.existsSync(rawPng)) {
      // gen-image sometimes writes to cwd-relative path; fall back to search.
      throw new Error('gen-image 未产出图片文件');
    }
    writeJob({ step: 'image', progress: 48, message: `立绘已生成（${Math.round((Date.now() - genStart) / 1000)}s）` });
    log(`立绘完成 ${path.relative(ROOT, rawPng)} (${fs.statSync(rawPng).size} bytes)`);
  }

  writeJob({ step: 'clean', progress: 52, message: '清理透明通道、检查构图…' });
  {
    const cleanSrc = imagePath || rawPng;
    const clean = await run(LUMI_PYTHON, [CLEAN_PY, cleanSrc, cleanPng]);
    const lastLine = clean.stdout.trim().split('\n').pop() || '{}';
    let stats = {};
    try {
      stats = JSON.parse(lastLine);
    } catch {}
    log(`透明通道处理: ${lastLine}`);
    if (stats.opaqueCorners >= 3) {
      if (!imagePath) throw new Error('生成的图片不是透明背景（四角不透明），已中止建模');
      log('提示：上传的图片四角不透明（非透明底）；本地草稿会直接使用它，背景可能被一并建模');
    }
    if (stats.bbox) {
      const [x0, y0, x1, y1] = stats.bbox;
      const w = x1 - x0 + 1;
      const h = y1 - y0 + 1;
      log(`角色包围盒 ${w}x${h} @ (${x0},${y0})，占画布 ${(h / 1536 * 100).toFixed(0)}% 高`);
    }
  }

  writeJob({ step: 'rig', progress: 60, message: 'LumiMotion 本地草稿：拆分图层、绑定眨眼/口型/头转动…' });
  const buildJsonPath = path.join(buildOut, 'result.json');
  fs.mkdirSync(buildOut, { recursive: true });
  const buildStart = Date.now();
  const lumiResult = await withBuildLock(async () => {
    log('LumiMotion studio.py build --engine local 开始（本地排队）');
    writeJob({ step: 'rig', progress: 64, message: 'LumiMotion 本地草稿建模中…' });
    return run(
      LUMI_PYTHON,
      [
        '-B',
        'studio.py',
        '--home',
        LUMI_HOME,
        'build',
        cleanPng,
        '--engine',
        'local',
        '--name',
        name,
        '--out',
        buildOut,
      ],
      { cwd: LUMI_REPO },
    );
  });
  fs.writeFileSync(buildJsonPath, lumiResult.stdout, 'utf8');
  log(`LumiMotion 完成（${Math.round((Date.now() - buildStart) / 1000)}s）`);

  // Locate the exported model directory (e.g. LM_Yan_76cf74f8/).
  let modelDir = null;
  let entryFile = null;
  for (const entry of fs.readdirSync(buildOut, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = fs.readdirSync(path.join(buildOut, entry.name)).find((f) =>
      f.endsWith('.model3.json'),
    );
    if (candidate) {
      modelDir = path.join(buildOut, entry.name);
      entryFile = candidate;
      break;
    }
  }
  if (!modelDir || !entryFile) throw new Error('LumiMotion 输出中未找到 .model3.json');

  // Parse report from stdout (JSON after the "Project ..." line).
  let report = {};
  try {
    const jsonStart = lumiResult.stdout.indexOf('{');
    if (jsonStart >= 0) report = JSON.parse(lumiResult.stdout.slice(jsonStart));
  } catch {}
  const r = report.report || {};
  const info = {
    folder: path.basename(modelDir),
    entry: entryFile,
    motions: r.motionNames || [],
    expressions: r.expressionNames || [],
    parameters: r.parameters || 0,
    meshes: r.meshes || 0,
    version: r.version || '',
  };
  log(
    `模型导出 ${info.folder}: ${info.parameters} 参数 / ${info.motions.length} 动作 / ${info.expressions.length} 表情`,
  );

  // Publish into public/models/<id>/ and zip into public/downloads/<id>.zip
  writeJob({ step: 'publish', progress: 90, message: '打包模型并发布到站点资源…' });
  const publicModelDir = path.join(dirs.models, id);
  fs.rmSync(publicModelDir, { recursive: true, force: true });
  fs.cpSync(modelDir, publicModelDir, { recursive: true });
  const zipPath = path.join(dirs.downloads, `${id}.zip`);
  const fileCount = zipDirectory(publicModelDir, zipPath, info.folder);

  // Save pipeline artifact report.
  const artifact = {
    id,
    name,
    prompt,
    createdAt: new Date().toISOString(),
    sourceImage: path.relative(ROOT, cleanPng),
    modelFolder: info.folder,
    entry: info.entry,
    modelUrl: `/models/${id}/${info.entry}`,
    zipUrl: `/downloads/${id}.zip`,
    zipBytes: fs.statSync(zipPath).size,
    zipFiles: fileCount,
    stats: {
      parameters: info.parameters,
      motions: info.motions,
      expressions: info.expressions,
      meshes: info.meshes,
      modelVersion: info.version,
    },
    warnings: (r.analysis && r.analysis.warnings) || r.warnings || [],
  };
  fs.writeFileSync(path.join(dirs.jobs, `${id}.result.json`), JSON.stringify(artifact, null, 2));

  writeJob({
    status: 'done',
    step: 'done',
    progress: 100,
    message: '角色已就绪',
    result: artifact,
    finishedAt: new Date().toISOString(),
  });
  log(`完成：${artifact.modelUrl}（ZIP ${(artifact.zipBytes / 1024 / 1024).toFixed(2)} MB）`);
}

writeJob();
main().catch((err) => {
  const message = err && err.message ? err.message : String(err);
  console.error(message);
  log(`失败: ${message}`);
  writeJob({ status: 'error', step: 'error', message, error: message });
  process.exit(1);
});
