import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { familyOf, formatBytes, type CharacterDef } from '../characters';
import {
  EXTENDED_MOODS,
  MOOD_BY_KEY,
  NATIVE_MOODS,
  RESET_MOOD,
  type MoodDef,
} from '../lib/moods';
import { Live2DStage, type Cue, type StageSettings } from './Live2DStage';

type StageTheme = 'aurora' | 'sakura' | 'night' | 'paper';

const MOTIONS: { key: string; label: string; en: string; hint: string; glyph: string }[] = [
  { key: 'Nod', label: '点头', en: 'Nod', hint: '1.8s', glyph: '点' },
  { key: 'Turn', label: '转头', en: 'Turn', hint: '4.8s', glyph: '转' },
  { key: 'Wink', label: '眨眼', en: 'Wink', hint: '1.8s', glyph: '眨' },
  { key: 'Breeze', label: '微风', en: 'Breeze', hint: '循环', glyph: '风' },
  { key: 'Speak', label: '说话', en: 'Speak', hint: '3.6s', glyph: '说' },
  { key: 'Idle', label: '待机', en: 'Idle', hint: '循环', glyph: '待' },
];

const STAGE_THEMES: { key: StageTheme; label: string; swatch: string }[] = [
  { key: 'aurora', label: '极光', swatch: 'linear-gradient(135deg,#c9b8ff,#ffd6ec 55%,#b9f1ff)' },
  { key: 'sakura', label: '樱粉', swatch: 'linear-gradient(135deg,#ffd9e6,#ffeef5 55%,#ffc9d6)' },
  { key: 'night', label: '星夜', swatch: 'linear-gradient(135deg,#1d2559,#39296d 55%,#12224d)' },
  { key: 'paper', label: '纸白', swatch: 'linear-gradient(135deg,#f6f1e7,#fffdf8 55%,#e9e2d3)' },
];

interface StudioProps {
  characters: CharacterDef[];
  activeId: string;
  onSelectCharacter: (id: string) => void;
}

export function Studio({ characters, activeId, onSelectCharacter }: StudioProps) {
  const character =
    characters.find((c) => c.id === activeId) || characters[0] || null;

  const [settings, setSettings] = useState<StageSettings>({
    followMouse: true,
    cheek: null,
    mouthOpen: 0,
  });
  const [stageTheme, setStageTheme] = useState<StageTheme>('aurora');
  const [expressionCue, setExpressionCue] = useState<Cue | null>(null);
  const [motionCue, setMotionCue] = useState<Cue | null>(null);
  const [activeMood, setActiveMood] = useState<string>('Reset');
  const [activeMotion, setActiveMotion] = useState<string | null>(null);
  const [readyId, setReadyId] = useState<string | null>(null);
  const [bubble, setBubble] = useState<{ text: string; show: boolean }>({ text: '', show: false });
  const [loadError, setLoadError] = useState<string | null>(null);

  const seqRef = useRef(1);
  const lineRef = useRef(0);
  const bubbleTimer = useRef<number | null>(null);
  const motionTimer = useRef<number | null>(null);

  const currentId = character?.id || '';

  useEffect(() => {
    // Wardrobe switches are seamless: mood, motion, sliders, mouse-follow and
    // pose are kept in the same stage and re-applied to the incoming model.
    // Only the transient speech bubble / error is cleared.
    setLoadError(null);
    setBubble({ text: '', show: false });
  }, [currentId]);

  useEffect(
    () => () => {
      if (bubbleTimer.current) window.clearTimeout(bubbleTimer.current);
      if (motionTimer.current) window.clearTimeout(motionTimer.current);
    },
    [],
  );

  const nextCue = (name: string): Cue => ({ name, id: ++seqRef.current });

  const cueMood = (mood: MoodDef) => {
    if (!character) return;
    setActiveMood(mood.key);
    setExpressionCue(nextCue(mood.key));
    // Hand cheek control back to the expression / mood (or neutral when Reset).
    setSettings((s) => ({ ...s, cheek: null }));
    if (mood.motion) {
      setMotionCue(nextCue(mood.motion));
      setActiveMotion(mood.motion);
      if (motionTimer.current) window.clearTimeout(motionTimer.current);
      motionTimer.current = window.setTimeout(() => {
        setActiveMotion((m) => (m === mood.motion ? null : m));
      }, 1600);
    }
  };

  const cueMotion = (key: string) => {
    setMotionCue(nextCue(key));
    setActiveMotion(key);
    if (motionTimer.current) window.clearTimeout(motionTimer.current);
    if (key !== 'Idle' && key !== 'Breeze') {
      motionTimer.current = window.setTimeout(() => {
        setActiveMotion((m) => (m === key ? null : m));
      }, 1500);
    }
  };

  const interact = useCallback(() => {
    if (!character || readyId !== character.id) return;
    const lines = character.lines.length ? character.lines : ['你好呀。'];
    const text = lines[lineRef.current % lines.length];
    lineRef.current += 1;
    setBubble({ text, show: true });
    if (bubbleTimer.current) window.clearTimeout(bubbleTimer.current);
    bubbleTimer.current = window.setTimeout(() => {
      setBubble((b) => ({ ...b, show: false }));
    }, 4200);
    setMotionCue(nextCue('Nod'));
  }, [character, readyId]);

  const resetSettings = () => {
    setSettings({ followMouse: true, cheek: null, mouthOpen: 0 });
    setStageTheme('aurora');
  };

  const isReady = Boolean(character && readyId === character.id && !loadError);
  const currentMood = MOOD_BY_KEY[activeMood] || RESET_MOOD;
  const preloadCharacters = character
    ? characters.filter((c) => familyOf(c.id) === familyOf(character.id))
    : [];
  const cheekPct = settings.cheek === null ? 0 : Math.round(settings.cheek * 100);
  const mouthPct = Math.round(settings.mouthOpen * 100);

  if (!character) {
    return (
      <div className="studio-page">
        <div className="container">
          <p>没有可用的角色模型。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="studio-page">
      <div className="container">
        <div className="studio-heading">
          <div>
            <span className="eyebrow">LIVE2D AI STUDIO</span>
            <h1>
              {character.name}
              <span className="heading-tag">{character.outfit}</span>
            </h1>
          </div>
          <p className="studio-sub">
            鼠标移动跟着转头 · 8 原生 exp3 + 10 运行时心情 · 换装无缝淡入淡出（真 <code>.moc3</code> 整套模型）
          </p>
        </div>

        <div className="studio-grid">
          <div className="stage-column">
            <div
              className={`stage-shell stage-theme-${stageTheme}`}
              data-testid="stage-shell"
              data-character-id={character.id}
              style={
                {
                  '--accent-a': character.accent[0],
                  '--accent-b': character.accent[1],
                } as CSSProperties
              }
            >
              <div className="stage-deco" aria-hidden="true">
                <span className="deco-glow" />
                <span className="deco-ring deco-ring-1" />
                <span className="deco-ring deco-ring-2" />
                <span className="deco-star deco-star-1" />
                <span className="deco-star deco-star-2" />
                <span className="deco-star deco-star-3" />
              </div>

              <div className="stage-topbar">
                <span className={`live-badge${isReady ? ' is-live' : ''}`} data-testid="live-badge">
                  <i aria-hidden="true" />
                  {isReady ? 'Live2D 实时渲染' : '模型加载中'}
                </span>
                <span className="stage-char-badge">{character.badge}</span>
              </div>

              {bubble.show && (
                <div className="speech-bubble" data-testid="speech-bubble" role="status">
                  <p>{bubble.text}</p>
                  <small>点击互动 · 预设台词</small>
                </div>
              )}

              <div
                className="stage-canvas-area"
                data-testid="stage-area"
                onClick={interact}
                role="presentation"
              >
                <Live2DStage
                  character={character}
                  mood={activeMood}
                  motion={activeMotion}
                  preload={preloadCharacters}
                  settings={settings}
                  expressionCue={expressionCue}
                  motionCue={motionCue}
                  onReady={(id) => {
                    setReadyId(id);
                    setLoadError(null);
                  }}
                  onError={(id, message) => {
                    setReadyId(null);
                    setLoadError(message);
                    void id;
                  }}
                />
              </div>

              <div className="stage-hint">
                <button
                  type="button"
                  className="hint-chip clickable"
                  onClick={(e) => {
                    e.stopPropagation();
                    interact();
                  }}
                  data-testid="stage-interact"
                >
                  点一下 · 说句话
                </button>
                <span className="hint-chip ghost">移动鼠标 · 她会看向你</span>
              </div>
            </div>

            <div className="stage-meta" data-testid="stage-meta">
              <div className="stage-meta-main">
                <strong>{character.name}</strong>
                <span>{character.outfit}</span>
              </div>
              <div className="stage-stats">
                <span>
                  <b>{character.stats.parameters}</b> 参数
                </span>
                <span>
                  <b>{character.stats.motions.length}</b> 动作
                </span>
                <span>
                  <b>{character.stats.expressions.length}</b> 表情
                </span>
                <span>
                  <b>.moc3</b> 模型
                </span>
              </div>
            </div>
          </div>

          <div className="panel-column">
            <section className="panel-card">
              <div className="panel-head">
                <h2>
                  <span className="step-tag">01</span> 角色衣柜
                </h2>
                <span className="panel-note">预加载 · 无缝淡入淡出</span>
              </div>
              <div className="wardrobe-grid" role="list">
                {characters.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="listitem"
                    className={`wardrobe-tile${c.id === character.id ? ' is-active' : ''}`}
                    onClick={() => onSelectCharacter(c.id)}
                    data-testid={`wardrobe-${c.id}`}
                    aria-pressed={c.id === character.id}
                    title={`${c.name} · ${c.outfit}`}
                  >
                    <span
                      className="wardrobe-thumb"
                      style={{
                        background: `linear-gradient(165deg, ${c.accent[0]}26, ${c.accent[1]}30 60%, transparent)`,
                      }}
                    >
                      <img
                        src={c.image}
                        alt={c.name}
                        loading="lazy"
                        onError={(e) => {
                          const img = e.currentTarget;
                          if (img.src.indexOf(c.fallbackImage) < 0) img.src = c.fallbackImage;
                        }}
                      />
                      {c.id === character.id && (
                        <span className="tile-check" aria-hidden="true">
                          ✓
                        </span>
                      )}
                    </span>
                    <span className="wardrobe-name">{c.short}</span>
                  </button>
                ))}
              </div>
              <p className="wardrobe-desc">
                <b>{character.name}</b>：{character.desc}
                <br />
                <small className="wardrobe-tech">
                  同一角色的 4 套服装会后台预加载并缓存；切换只做 220ms 淡入淡出，当前表情 / 动作 /
                  滑块 / 鼠标跟随姿态全部保留。服装由 LumiMotion 草稿烘进各自独立的 <code>.moc3</code>{' '}
                  与贴图，是真换整套模型，不是同一模型拆衣层。
                </small>
              </p>
            </section>

            <section className="panel-card" data-testid="mood-panel">
              <div className="panel-head">
                <h2>
                  <span className="step-tag">02</span> 心情与表情
                </h2>
                <span className="panel-note">8 原生 + 10 扩展 · 共 18 种</span>
              </div>

              <button
                type="button"
                className={`mood-btn mood-reset-btn${activeMood === 'Reset' ? ' is-active' : ''}`}
                onClick={() => cueMood(RESET_MOOD)}
                data-testid="mood-Reset"
                disabled={!isReady}
              >
                <span className="mood-glyph" style={{ background: RESET_MOOD.color }}>
                  {RESET_MOOD.glyph}
                </span>
                <span className="mood-text">
                  <b>{RESET_MOOD.label}</b>
                  <small>{RESET_MOOD.en} · 重置</small>
                </span>
                <span className="mood-reset-note">清除表情与运行时叠加</span>
              </button>

              <div className="mood-group" data-testid="mood-group-native">
                <div className="mood-group-head">
                  <b>原生表情</b>
                  <span>8 个 · 模型自带 exp3 · ExpressionManager 淡入淡出</span>
                </div>
                <div className="mood-grid">
                  {NATIVE_MOODS.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      className={`mood-btn${activeMood === m.key ? ' is-active' : ''}`}
                      onClick={() => cueMood(m)}
                      data-testid={`mood-${m.key}`}
                      disabled={!isReady}
                      title={m.desc}
                    >
                      <span className="mood-glyph" style={{ background: m.color }}>
                        {m.glyph}
                      </span>
                      <span className="mood-text">
                        <b>{m.label}</b>
                        <small>{m.en}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="mood-group" data-testid="mood-group-extended">
                <div className="mood-group-head">
                  <b>扩展心情</b>
                  <span>10 个 · 运行时参数组合 · 跨换装保持</span>
                </div>
                <div className="mood-grid">
                  {EXTENDED_MOODS.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      className={`mood-btn${activeMood === m.key ? ' is-active' : ''}`}
                      onClick={() => cueMood(m)}
                      data-testid={`mood-${m.key}`}
                      disabled={!isReady}
                      title={m.desc}
                    >
                      <span className="mood-glyph" style={{ background: m.color }}>
                        {m.glyph}
                      </span>
                      <span className="mood-text">
                        <b>{m.label}</b>
                        <small>{m.en}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <p className="mood-desc" data-testid="mood-desc">
                <b>
                  {currentMood.label} · {currentMood.en}
                </b>
                ：{currentMood.desc}
              </p>
            </section>

            <section className="panel-card">
              <div className="panel-head">
                <h2>
                  <span className="step-tag">03</span> 动作
                </h2>
                <span className="panel-note">6 个 motion3</span>
              </div>
              <div className="action-grid">
                {MOTIONS.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    className={`action-btn${activeMotion === m.key ? ' is-active' : ''}`}
                    onClick={() => cueMotion(m.key)}
                    data-testid={`motion-${m.key}`}
                    disabled={!isReady}
                  >
                    <span className="action-glyph">{m.glyph}</span>
                    <span className="action-text">
                      <b>{m.label}</b>
                      <small>
                        {m.en} · {m.hint}
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="panel-card">
              <div className="panel-head">
                <h2>
                  <span className="step-tag">04</span> 细节微调
                </h2>
                <button type="button" className="text-btn" onClick={resetSettings} data-testid="reset-settings">
                  重置
                </button>
              </div>

              <div className="setting-row toggle-row">
                <div className="setting-label">
                  <b>眼神跟随鼠标</b>
                  <small>平滑阻尼驱动头 / 身体 / 眼球（ParamAngleX/Y、EyeBallX/Y）</small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.followMouse}
                  aria-label="眼神跟随鼠标"
                  className={`switch${settings.followMouse ? ' is-on' : ''}`}
                  onClick={() => setSettings((s) => ({ ...s, followMouse: !s.followMouse }))}
                  data-testid="toggle-follow"
                >
                  <span />
                </button>
              </div>

              <div className="setting-row">
                <div className="setting-label inline">
                  <b>腮红强度</b>
                  <small>ParamCheek</small>
                  <span className="setting-value" data-testid="cheek-value">
                    {settings.cheek === null ? '自动（跟随表情）' : `${cheekPct}%`}
                  </span>
                  {settings.cheek !== null && (
                    <button
                      type="button"
                      className="text-btn tiny"
                      onClick={() => setSettings((s) => ({ ...s, cheek: null }))}
                      data-testid="cheek-auto"
                    >
                      回到自动
                    </button>
                  )}
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={cheekPct}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, cheek: Number(e.target.value) / 100 }))
                  }
                  className="range"
                  aria-label="腮红强度"
                  data-testid="slider-cheek"
                />
              </div>

              <div className="setting-row">
                <div className="setting-label inline">
                  <b>张嘴口型</b>
                  <small>ParamMouthOpenY 手动叠加</small>
                  <span className="setting-value" data-testid="mouth-value">
                    {mouthPct}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={mouthPct}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, mouthOpen: Number(e.target.value) / 100 }))
                  }
                  className="range"
                  aria-label="张嘴口型"
                  data-testid="slider-mouth"
                />
              </div>

              <div className="setting-row theme-row">
                <div className="setting-label">
                  <b>舞台光效</b>
                  <small>只是背景，不影响模型</small>
                </div>
                <div className="theme-options" role="group" aria-label="舞台光效">
                  {STAGE_THEMES.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      className={`theme-chip${stageTheme === t.key ? ' is-active' : ''}`}
                      onClick={() => setStageTheme(t.key)}
                      data-testid={`stage-theme-${t.key}`}
                      aria-pressed={stageTheme === t.key}
                    >
                      <span className="theme-swatch" style={{ background: t.swatch }} />
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <section className="panel-card download-card">
              <div className="panel-head">
                <h2>
                  <span className="step-tag">05</span> 下载模型包
                </h2>
                <span className="panel-note">{formatBytes(character.zipBytes)}</span>
              </div>
              <p className="download-desc">
                当前角色 <b>{character.name}</b> 的完整 Cubism 4 模型：<code>.moc3</code>、{' '}
                <code>.model3.json</code>、贴图、物理、动作与表情。解压到 VTube Studio 的 Models
                目录即可尝试导入。
              </p>
              <a
                className="btn btn-primary btn-block"
                href={character.zipUrl}
                download
                data-testid="download-model"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                下载 {character.name} 模型包（ZIP）
              </a>
              <details className="tip-details">
                <summary>模型包内容与已知边界</summary>
                <ul>
                  <li>
                    21 个文件：1 个 .moc3（约 1.7 MB）、.model3.json、2048×2048 透明贴图、
                    physics3.json、cdi3、6 个 motion3、8 个 exp3 与图标。
                  </li>
                  <li>
                    工作台另有 10 个运行时扩展心情（生气 / 难过 / 困倦 / 心动 / 哭泣 / 得意 / 疑惑 /
                    恐惧 / 兴奋 / 无语），由 30 个参数实时组合，不新增模型文件。
                  </li>
                  <li>
                    LumiMotion 本地草稿：12 网格 / 16 形变器，保留连贯底稿 + 局部五官分层，没有独立发束和五指网格，大幅转头时边缘可能轻微拉伸。
                  </li>
                  <li>不含可编辑的 .cmo3 工程；原型未在真实 VTube Studio 中逐一导入验证。</li>
                  <li>当前动作集：Idle、Breeze、Nod、Turn、Wink、Speak。</li>
                </ul>
              </details>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
