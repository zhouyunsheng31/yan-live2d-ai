import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CHARACTERS,
  characterFromJob,
  formatBytes,
  type CharacterDef,
} from '../characters';

type Backend = 'checking' | 'local' | 'demo';

interface JobState {
  id?: string;
  status?: string;
  progress?: number;
  step?: string;
  message?: string;
  logs?: string[];
  error?: string | null;
  result?: {
    id: string;
    name: string;
    entry: string;
    modelFolder: string;
    modelUrl: string;
    zipUrl: string;
    zipBytes: number;
    stats: {
      parameters: number;
      motions: string[];
      expressions: string[];
      meshes: number;
      modelVersion: string;
    };
  } | null;
}

interface CreateBoxProps {
  onOpenCharacter: (def: CharacterDef, isNew: boolean) => void;
  compact?: boolean;
}

const PROMPT_IDEAS = [
  '把妍做成经典黑白女仆装',
  '银白长发、海蓝眼睛的水手服少女',
  '给妍换上奶白色星星睡衣',
  '日系学院风：藏青水手服 + 格纹百褶裙',
];

const DEMO_STAGES: { at: number; progress: number; message: string; log: string }[] = [
  { at: 0, progress: 8, message: '解析你的描述…', log: 'parse prompt' },
  { at: 650, progress: 26, message: '绘制正面全身立绘（演示）', log: 'gen-image：演示模式不实际调用，本地运行时会生成 1024×1536 透明 PNG' },
  { at: 1650, progress: 48, message: '清理透明通道，拆分五官与口型…', log: 'clean_alpha.py：去雾化光晕 → 透明描边' },
  { at: 2700, progress: 70, message: 'LumiMotion 绑定参数、眨眼与发丝物理（演示）', log: 'studio.py build --engine local → .moc3 + model3.json' },
  { at: 3750, progress: 90, message: '打包模型、动作与表情…', log: 'zip → 21 个文件，约 2 MB' },
  { at: 4550, progress: 100, message: '完成', log: '演示：匹配到预置角色' },
];

function matchPreset(prompt: string): CharacterDef {
  const p = prompt || '';
  const find = (id: string) => CHARACTERS.find((c) => c.id === id);
  if (/睡衣|星星|pajama/i.test(p)) return find('yan-pajama') || CHARACTERS[0];
  if (/女仆|maid/i.test(p)) return find('yan-maid') || CHARACTERS[0];
  if (/学院|水手|制服|school/i.test(p)) return find('yan-school') || CHARACTERS[0];
  if (/银|nove|星野|nova/i.test(p)) return find('nova') || CHARACTERS[0];
  return CHARACTERS[0];
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

export function CreateBox({ onOpenCharacter, compact = false }: CreateBoxProps) {
  const [prompt, setPrompt] = useState('');
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [backend, setBackend] = useState<Backend>('checking');
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<JobState | null>(null);
  const [demoLogs, setDemoLogs] = useState<string[]>([]);
  const [resultChar, setResultChar] = useState<CharacterDef | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const timersRef = useRef<number[]>([]);
  const pollRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/health', { headers: { accept: 'application/json' } })
      .then(async (r) => {
        const ct = r.headers.get('content-type') || '';
        if (!r.ok || !ct.includes('application/json')) return { ok: false };
        return r.json();
      })
      .then((j) => {
        if (alive) setBackend(j && j.ok === true && j.mode === 'local' ? 'local' : 'demo');
      })
      .catch(() => {
        if (alive) setBackend('demo');
      });
    return () => {
      alive = false;
    };
  }, []);

  const clearTimers = useCallback(() => {
    for (const t of timersRef.current) window.clearTimeout(t);
    timersRef.current = [];
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const onPickFile = (f: File | null) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) {
      setError('请上传 PNG / JPG / WebP 图片');
      return;
    }
    if (f.size > 8 * 1024 * 1024) {
      setError('图片请控制在 8 MB 以内');
      return;
    }
    setError(null);
    setFile(f);
    setPreviewUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(f);
    });
  };

  const removeFile = () => {
    setFile(null);
    setPreviewUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const uploadPayload = async (): Promise<string | undefined> => {
    if (!file) return undefined;
    return readFileAsDataUrl(file);
  };

  const runDemo = async () => {
    const matched = matchPreset(prompt);
    const started = Date.now();
    setDemoLogs([]);
    for (const stage of DEMO_STAGES) {
      const wait = Math.max(0, stage.at - (Date.now() - started));
      const t = window.setTimeout(() => {
        setJob({
          status: stage.progress >= 100 ? 'done' : 'running',
          progress: stage.progress,
          message: stage.message,
        });
        setDemoLogs((logs) => [...logs, stage.log]);
      }, wait);
      timersRef.current.push(t);
    }
    const done = window.setTimeout(() => {
      setResultChar(matched);
      setBusy(false);
    }, DEMO_STAGES[DEMO_STAGES.length - 1].at + 250);
    timersRef.current.push(done);
  };

  const runLocal = async (payload: { prompt: string; name: string; image?: string }) => {
    const r = await fetch('/api/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `创建请求失败（${r.status}）`);
    const id: string = data.id;
    if (!id) throw new Error('服务端未返回任务 ID');
    setJob({ id, status: 'running', progress: 2, message: '任务已提交' });

    await new Promise<void>((resolve, reject) => {
      let ticks = 0;
      pollRef.current = window.setInterval(async () => {
        ticks += 1;
        try {
          const res = await fetch(`/api/jobs/${encodeURIComponent(id)}`);
          const j = (await res.json().catch(() => ({}))) as JobState & { notFound?: boolean };
          if (!res.ok) {
            if (res.status === 404 && ticks < 8) return; // job file may appear a moment later
            throw new Error(j.error || `查询任务失败（${res.status}）`);
          }
          setJob(j);
          if (j.status === 'done' && j.result) {
            const def = characterFromJob(
              {
                id,
                name: payload.name,
                prompt: payload.prompt,
                result: j.result,
              },
              { fromImage: Boolean(payload.image) },
            );
            if (pollRef.current) {
              window.clearInterval(pollRef.current);
              pollRef.current = null;
            }
            if (def) {
              setResultChar(def);
              setBusy(false);
              resolve();
            } else {
              reject(new Error('任务结果不完整'));
            }
          } else if (j.status === 'error') {
            if (pollRef.current) {
              window.clearInterval(pollRef.current);
              pollRef.current = null;
            }
            reject(new Error(j.error || j.message || '创建失败'));
          }
        } catch (err) {
          if (pollRef.current) {
            window.clearInterval(pollRef.current);
            pollRef.current = null;
          }
          reject(err instanceof Error ? err : new Error('查询任务失败'));
        }
      }, 1200);
    });
  };

  const submit = async () => {
    if (busy) return;
    const p = prompt.trim();
    if (!p && !file) {
      setError('先写一句提示词，或者上传一张角色图。');
      return;
    }
    if (backend === 'checking') {
      setError('正在检查本地管线…');
      return;
    }
    setError(null);
    setResultChar(null);
    setJob(null);
    setDemoLogs([]);
    setBusy(true);
    clearTimers();
    try {
      if (backend === 'local') {
        const image = await uploadPayload();
        await runLocal({ prompt: p, name: name.trim(), image });
      } else {
        await runDemo();
      }
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : '创建失败');
    }
  };

  const command = `node pipeline/create_character.mjs --id my-oc --name "${name.trim() || '我的角色'}"${
    prompt.trim() ? ` --prompt "${prompt.trim().replace(/"/g, '\\"')}"` : ''
  }${file ? ' --image my_fullbody.png' : ''}`;

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const progress = job?.progress ?? 0;
  const logs = backend === 'local' ? job?.logs || [] : demoLogs;

  return (
    <div className={`create-box${compact ? ' is-compact' : ''}`} data-testid="create-box">
      <div className="create-head">
        <label htmlFor="create-prompt" className="create-label">
          或者，现在就写一句，让角色活过来
        </label>
        <span
          className={`mode-pill mode-${backend}`}
          data-testid="backend-mode"
          title={
            backend === 'local'
              ? '已连接本地 Node 服务（3180）：会真实调用 gen-image + LumiMotion 管线'
              : '线上静态演示：不会调用生图或建模，按关键词匹配预置角色；完整管线在本地运行'
          }
        >
          <i aria-hidden="true" />
          {backend === 'local'
            ? '本地管线已连接'
            : backend === 'demo'
              ? '静态演示模式'
              : '检查管线…'}
        </span>
      </div>

      <div className="prompt-wrap">
        <textarea
          id="create-prompt"
          data-testid="create-prompt"
          className="prompt-input"
          placeholder="例如：把妍做成经典黑白女仆装；或：银白长发、海蓝眼睛的水手服少女…"
          value={prompt}
          rows={3}
          maxLength={600}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void submit();
          }}
        />
        <div className="prompt-foot">
          <div className="upload-cluster">
            <input
              ref={fileInputRef}
              id="create-file"
              data-testid="create-file"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="visually-hidden"
              onChange={(e) => onPickFile(e.target.files?.[0] || null)}
            />
            {previewUrl ? (
              <div className="upload-preview">
                <img src={previewUrl} alt="已选角色图预览" />
                <button
                  type="button"
                  className="upload-remove"
                  onClick={removeFile}
                  aria-label="移除已选图片"
                >
                  ×
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-soft btn-sm upload-btn"
                onClick={() => fileInputRef.current?.click()}
                data-testid="upload-button"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M12 16V4m0 0L7 9m5-5 5 5M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                上传角色图
              </button>
            )}
            <input
              type="text"
              className="name-input"
              placeholder="角色名（可选）"
              value={name}
              maxLength={20}
              onChange={(e) => setName(e.target.value)}
              aria-label="角色名（可选）"
              data-testid="create-name"
            />
          </div>
          <button
            type="button"
            className="btn btn-primary submit-btn"
            onClick={() => void submit()}
            disabled={busy || backend === 'checking'}
            data-testid="create-submit"
          >
            {busy ? (
              <>
                <span className="spinner spinner-sm" aria-hidden="true" /> 制作中…
              </>
            ) : (
              <>
                生成我的 Live2D 角色
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M5 12h14m0 0-5-5m5 5-5 5"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="idea-row" aria-label="示例提示词">
        <span className="idea-label">试试：</span>
        {PROMPT_IDEAS.map((idea) => (
          <button
            key={idea}
            type="button"
            className="chip"
            onClick={() => setPrompt(idea)}
            data-testid="idea-chip"
          >
            {idea}
          </button>
        ))}
      </div>

      {error && (
        <div className="create-error" role="alert" data-testid="create-error">
          {error}
        </div>
      )}

      {(busy || job) && (backend === 'local' || !resultChar) && (
        <div className="create-progress" data-testid="create-progress">
          <div className="progress-head">
            <span>{job?.message || '准备中…'}</span>
            <strong>{Math.round(progress)}%</strong>
          </div>
          <div className="progress-track">
            <div className="progress-bar" style={{ width: `${Math.max(4, progress)}%` }} />
          </div>
          {logs.length > 0 && (
            <details className="progress-logs">
              <summary>查看管线日志（{logs.length}）</summary>
              <pre>{logs.join('\n')}</pre>
            </details>
          )}
        </div>
      )}

      {resultChar && !busy && (
        <div className="create-result" data-testid="create-result">
          <div
            className="result-thumb"
            style={{
              background: `linear-gradient(160deg, ${resultChar.accent[0]}22, ${resultChar.accent[1]}33)`,
            }}
          >
            <img
              src={resultChar.image}
              alt={resultChar.name}
              onError={(e) => {
                const img = e.currentTarget;
                if (img.src.indexOf(resultChar.fallbackImage) < 0) {
                  img.src = resultChar.fallbackImage;
                }
              }}
            />
          </div>
          <div className="result-body">
            <span className="result-tag">
              {backend === 'local' ? '本地管线 · 已生成' : '演示模式 · 匹配预置角色'}
            </span>
            <h4>{resultChar.name}</h4>
            {backend === 'local' ? (
              <p>
                已生成真实模型：{resultChar.stats.parameters} 参数 · {resultChar.stats.motions.length}{' '}
                动作 · {resultChar.stats.expressions.length} 表情 · ZIP {formatBytes(resultChar.zipBytes)}
              </p>
            ) : (
              <p>
                静态站不会真的生图或建模，这里按关键词匹配了预置角色来演示交互。
                {file ? '已选的图片不会被上传。' : ''}运行下方命令或本地{' '}
                <code>npm start</code> 即可走真实管线。
              </p>
            )}
            <div className="result-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onOpenCharacter(resultChar, backend === 'local')}
                data-testid="result-open"
              >
                在工作台打开 →
              </button>
              <a className="btn btn-soft btn-sm" href={resultChar.zipUrl} download>
                下载模型包
              </a>
            </div>
          </div>
        </div>
      )}

      {backend === 'demo' && (busy || resultChar) && (
        <div className="cmd-block" data-testid="demo-command">
          <div className="cmd-head">
            <span>在本地跑真实管线</span>
            <button type="button" className="copy-btn" onClick={() => void copyCommand()}>
              {copied ? '已复制 ✓' : '复制命令'}
            </button>
          </div>
          <code>{command}</code>
        </div>
      )}
    </div>
  );
}
