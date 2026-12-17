#!/usr/bin/env node
/**
 * DreamWeave Live2D AI — local all-in-one server (port 3180).
 *
 *   - serves the built Vite app (dist/) + runtime assets (public/)
 *   - GET  /api/health            -> { ok: true, mode: 'local' }
 *   - POST /api/create            -> starts pipeline/create_character.mjs, returns { id }
 *   - GET  /api/jobs/:id          -> reads pipeline/jobs/<id>.json (progress + result)
 *
 * The creation API really runs gen-image + LumiMotion on this machine.
 * Nothing is sent anywhere except the existing gen-image bridge when no image
 * is uploaded. No secrets are read or printed here.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PUBLIC = path.join(ROOT, 'public');
const PIPELINE = path.join(ROOT, 'pipeline');
const JOBS = path.join(PIPELINE, 'jobs');
const UPLOADS = path.join(PIPELINE, 'uploads');
const LOGS = path.join(PIPELINE, 'logs');

const PORT = Number(process.env.PORT || 3180);
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 12 * 1024 * 1024;
const MAX_RUNNING = 2;

for (const d of [JOBS, UPLOADS, LOGS]) fs.mkdirSync(d, { recursive: true });

const running = new Set();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.zip': 'application/zip',
  '.moc3': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > MAX_BODY) {
        reject(Object.assign(new Error('payload_too_large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function safeResolve(base, urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const target = path.normalize(path.join(base, decoded));
  if (!target.startsWith(base + path.sep) && target !== base) return null;
  return target;
}

function serveFile(res, filePath, method) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'content-type': MIME[ext] || 'application/octet-stream',
      'content-length': st.size,
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    };
    res.writeHead(200, headers);
    if (method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

/** Runtime-generated models live in public/models; built assets live in dist. */
function serveStatic(req, res, pathname) {
  if (pathname === '/' || pathname === '/index.html') {
    const index = path.join(DIST, 'index.html');
    if (!fs.existsSync(index)) {
      res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<h1>请先运行 npm run build</h1>');
      return;
    }
    return serveFile(res, index, req.method);
  }

  // Prefer fresh public/ files for models/downloads/showcase/scripts, then dist/.
  const pub = safeResolve(PUBLIC, pathname);
  if (pub && fs.existsSync(pub) && fs.statSync(pub).isFile()) {
    return serveFile(res, pub, req.method);
  }
  const dist = safeResolve(DIST, pathname);
  if (dist && fs.existsSync(dist) && fs.statSync(dist).isFile()) {
    return serveFile(res, dist, req.method);
  }

  // SPA fallback for non-asset routes.
  const ext = path.extname(pathname);
  if (!ext) return serveFile(res, path.join(DIST, 'index.html'), req.method);

  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

function sanitizeName(raw, fallback) {
  const s = String(raw || '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, 24);
  return s || fallback;
}

function parseDataUrl(dataUrl) {
  const m = /^data:image\/(png|jpeg|jpg|webp);base64,([a-zA-Z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const ext = m[1] === 'jpeg' || m[1] === 'jpg' ? 'jpg' : m[1];
  return { ext, buf: Buffer.from(m[2], 'base64') };
}

async function handleCreate(req, res) {
  if (running.size >= MAX_RUNNING) {
    sendJson(res, 429, { error: '并发制作任务已满（最多 2 个），请稍等再试' });
    return;
  }
  let body;
  try {
    const raw = await readBody(req);
    body = JSON.parse(raw.toString('utf8') || '{}');
  } catch (err) {
    sendJson(res, err && err.status === 413 ? 413 : 400, {
      error: err && err.status === 413 ? '请求太大（图片请控制在 8 MB 内）' : 'invalid_json',
    });
    return;
  }
  const prompt = String(body.prompt || '').trim().slice(0, 800);
  const nameInput = String(body.name || '').trim();
  const image = body.image ? parseDataUrl(body.image) : null;
  if (!prompt && !image) {
    sendJson(res, 400, { error: '需要一句提示词，或上传一张角色图' });
    return;
  }
  if (body.image && !image) {
    sendJson(res, 400, { error: '仅支持 PNG / JPG / WebP 图片' });
    return;
  }

  const id = `oc-${Date.now().toString(36)}${Math.floor(Math.random() * 1296)
    .toString(36)
    .padStart(2, '0')}`;
  const name = sanitizeName(nameInput, prompt ? prompt.slice(0, 10) : '上传角色');

  const pipelineArgs = [
    path.join(PIPELINE, 'create_character.mjs'),
    '--id',
    id,
    '--name',
    name,
    '--job',
    path.join('pipeline', 'jobs', `${id}.json`),
  ];

  if (image) {
    const uploadPath = path.join(UPLOADS, `${id}.${image.ext}`);
    fs.writeFileSync(uploadPath, image.buf);
    pipelineArgs.push('--image', uploadPath);
    if (prompt) pipelineArgs.push('--prompt', prompt);
  } else {
    pipelineArgs.push('--prompt', prompt);
  }

  // Initial job state so polling right away never 404s.
  fs.writeFileSync(
    path.join(JOBS, `${id}.json`),
    JSON.stringify(
      {
        id,
        name,
        prompt,
        status: 'queued',
        step: 'queued',
        progress: 1,
        message: '任务已创建，等待启动…',
        logs: [],
        result: null,
        error: null,
        startedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );

  const logPath = path.join(LOGS, `server-${id}.log`);
  const out = fs.openSync(logPath, 'a');
  const env = {
    ...process.env,
    PATH: `/root/.pots/node/bin:/usr/local/bin:${process.env.PATH || ''}`,
  };
  let child;
  try {
    child = spawn(process.execPath, pipelineArgs, {
      cwd: ROOT,
      env,
      stdio: ['ignore', out, out],
      detached: false,
    });
  } catch (err) {
    fs.writeFileSync(
      path.join(JOBS, `${id}.json`),
      JSON.stringify({ id, name, prompt, status: 'error', error: String(err), result: null }),
    );
    sendJson(res, 500, { error: '无法启动管线进程' });
    return;
  }
  running.add(id);
  const finish = () => {
    running.delete(id);
    try {
      fs.closeSync(out);
    } catch {
      // ignore
    }
  };
  child.on('error', (err) => {
    try {
      fs.writeFileSync(
        path.join(JOBS, `${id}.json`),
        JSON.stringify({
          id,
          name,
          prompt,
          status: 'error',
          step: 'error',
          progress: 0,
          message: '管线进程启动失败',
          error: String(err.message || err),
          result: null,
          logs: [],
        }),
      );
    } catch {
      // ignore
    }
    finish();
  });
  child.on('close', finish);

  sendJson(res, 202, { id, name, mode: 'local' });
}

function handleJobs(res, id) {
  if (!/^[a-zA-Z0-9_-]{3,48}$/.test(id)) {
    sendJson(res, 400, { error: 'invalid_job_id' });
    return;
  }
  const jobFile = path.join(JOBS, `${id}.json`);
  if (!fs.existsSync(jobFile)) {
    sendJson(res, 404, { error: 'job_not_found', notFound: true });
    return;
  }
  try {
    const data = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
    sendJson(res, 200, data);
  } catch {
    sendJson(res, 500, { error: 'job_read_failed' });
  }
}

const server = http.createServer((req, res) => {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
    res.writeHead(405, { allow: 'GET, HEAD, POST' });
    res.end();
    return;
  }
  let pathname = '/';
  try {
    pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
  } catch {
    sendJson(res, 400, { error: 'bad_request' });
    return;
  }

  if (pathname === '/api/health' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      mode: 'local',
      service: 'dreamweave-live2d-ai',
      running: running.size,
    });
    return;
  }
  if (pathname === '/api/create' && method === 'POST') {
    handleCreate(req, res).catch((err) => {
      console.error('[server] create failed:', err?.message || err);
      if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
    });
    return;
  }
  const jobMatch = /^\/api\/jobs\/([^/]+)$/.exec(pathname);
  if (jobMatch && method === 'GET') {
    handleJobs(res, jobMatch[1]);
    return;
  }
  if (pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: 'not_found' });
    return;
  }
  if (method === 'GET' || method === 'HEAD') {
    serveStatic(req, res, pathname);
    return;
  }
  res.writeHead(405);
  res.end();
});

server.listen(PORT, HOST, () => {
  console.log(`DreamWeave Live2D AI (local): http://${HOST}:${PORT}`);
  console.log('  /api/health  /api/create  /api/jobs/:id  · pipeline/create_character.mjs');
});
