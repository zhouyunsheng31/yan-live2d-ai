import type { CSSProperties } from 'react';
import { type CharacterDef } from '../characters';
import { CreateBox } from './CreateBox';

interface LandingProps {
  characters: CharacterDef[];
  onOpenStudio: (id: string) => void;
  onCreated: (def: CharacterDef, isNew: boolean) => void;
}

const FEATURES = [
  {
    glyph: '动',
    title: '实时 Live2D 渲染',
    text: 'Cubism Core 5-r.4 + WebGL：待机呼吸、自动眨眼、发丝与裙摆物理，全部来自模型自带的 physics3。',
  },
  {
    glyph: '随',
    title: '跟着鼠标转头',
    text: '平滑阻尼驱动 ParamAngleX/Y、BodyAngleX 和眼球朝向，鼠标移到哪，她就看向哪；可一键开关。',
  },
  {
    glyph: '装',
    title: '换装衣柜',
    text: '原版连帽衫、女仆装、星星睡衣、学院装，还有提示词生成的星野 Nova。点击即无缝切换整套独立 .moc3 模型：同角色 4 套后台预加载、220ms 淡入淡出，表情/动作/滑块/姿态全保留。',
  },
  {
    glyph: '情',
    title: '18 心情 × 6 动作',
    text: '8 个原生 exp3（开心/好奇/惊讶/害羞/嘟嘴/眨眼/专注/俏皮）+ 10 个运行时参数心情（生气/难过/困倦/心动/哭泣/得意/疑惑/恐惧/兴奋/无语）；点头、转头、眨眼、微风、说话、待机。',
  },
  {
    glyph: '调',
    title: '细节滑块',
    text: '腮红强度 ParamCheek、张嘴口型 ParamMouthOpenY 手动叠加、4 种舞台光效，还能重置一切。',
  },
  {
    glyph: '载',
    title: '下载真模型',
    text: '每个角色都能打包下载：.moc3、.model3.json、2048 贴图、物理、动作、表情，约 2 MB 的 ZIP。',
  },
];

const FAQS = [
  {
    q: '这是真的 Live2D 模型吗？',
    a: '是。每个角色目录里都有真实的 Cubism 4 模型文件：.moc3 二进制、.model3.json、2048×2048 透明贴图、physics3.json、6 个 motion3 和 8 个 exp3，由 Cubism Core 5-r.4 在浏览器中实时渲染。不是用预渲染角度图切换来模拟转头。下载 ZIP 后可以尝试解压到 VTube Studio 的 Models 目录导入（原型尚未在真实 VTube Studio 中逐一验证）。',
  },
  {
    q: '换装是怎么实现的？',
    a: '每套服装是一张重新生成的立绘，分别走一遍 LumiMotion 本地草稿建模，得到各自独立的 .moc3（服装烘在模型和贴图里）。所以在工作台点「女仆装 / 睡衣 / 学院装」是切换整套模型，而不是同一模型里换衣服网格——不能把不同套装的单品混搭在同一角色上。为了让切换无缝：同一角色的 4 套服装会后台预加载并缓存，点击时在同一个画布里 220ms 淡入淡出，不重载页面、不白屏，当前表情/心情、动作、滑块与鼠标跟随姿态都保留。',
  },
  {
    q: '创建流程是真实的吗？',
    a: '本地运行时（npm start，端口 3180）或直接执行 pipeline/create_character.mjs 会真实调用 gen-image 与 LumiMotion 完成「提示词/图片 → 立绘 → .moc3 → 站点」的完整管线。线上静态站没有生图与 Python 建模环境，表单为「演示模式」：按关键词匹配预置角色来展示交互，不会上传你的图片。',
  },
  {
    q: '本地草稿模型有哪些限制？',
    a: 'LumiMotion 本地草稿通道保留连贯底稿 + 局部五官分层：12 个网格、16 个形变器、30 个参数，没有独立发束与五指网格，大幅转头时边缘可能轻微拉伸；不包含可编辑的 .cmo3 工程；手臂随底稿整体形变，不能单独挥手。',
  },
  {
    q: '表情和动作有哪些？',
    a: '8 个原生表情（模型自带 exp3，带淡入淡出）：Smile（开心）、Blush（害羞）、Curious（好奇）、Focus（专注）、Surprise（惊讶）、Winking（眨眼）、Smirk（俏皮）、Pout（嘟嘴）。再加 10 个运行时参数心情：Angry（生气）、Sad（难过）、Sleepy（困倦）、Love（心动）、Cry（哭泣）、Proud（得意）、Puzzled（疑惑）、Fear（恐惧）、Excited（兴奋）、Deadpan（无语）——在 beforeModelUpdate 里组合眼开合/笑眼/虹膜大小/嘴形/腮红/视线与头部偏移，随时可被「自然」重置。6 个动作：Idle（待机）、Breeze（微风）、Nod（点头）、Turn（转头）、Wink（眨眼）、Speak（说话）。全部驱动真实 Cubism 参数，不是 CSS 动画。',
  },
  {
    q: '手机上能玩吗？',
    a: '可以。页面针对窄屏做了单列布局，没有横向溢出；手机上没有鼠标，但触摸滑动屏幕同样会带动她的视线和转头（监听 pointer 事件），表情、动作、换装、滑块与下载都能用。',
  },
  {
    q: '可以商用或再分发吗？',
    a: '示例角色「妍」是方妍的原创 OC，「星野 Nova」及换装立绘由本原型的生图管线生成。Live2D Cubism Core 运行时按 Live2D Proprietary Software License 属于可再分发文件。实际商用或直播前，请自行确认 Live2D 与 VTube Studio 各自的许可条款。',
  },
  {
    q: '这是 Sumus 官方产品吗？',
    a: '不是。这是受 Sumus「Live2D AI」产品概念启发、独立设计与实现的模仿原型「织梦 DreamWeave」，没有使用 Sumus 的 logo、图片或文案，也不提供 Sumus 的账号、云端拆件或 .cmo3 导出。功能和边界以本页说明为准。',
  },
];

const LogoSvg = ({ size = 30 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <defs>
      <linearGradient id="dw-logo-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#7c5cff" />
        <stop offset="1" stopColor="#ff6f91" />
      </linearGradient>
    </defs>
    <rect width="32" height="32" rx="9" fill="url(#dw-logo-grad)" />
    <path
      d="M16 5.5l2.7 6.9 6.8 2.6-6.8 2.6L16 24.5l-2.7-6.9-6.8-2.6 6.8-2.6z"
      fill="#fff"
    />
    <circle cx="24.2" cy="8" r="1.7" fill="#ffe08a" />
  </svg>
);

export function Landing({ characters, onOpenStudio, onCreated }: LandingProps) {
  return (
    <div className="landing">
      {/* HERO */}
      <section className="hero container" id="top">
        <div className="hero-copy">
          <span className="eyebrow">
            <i className="eyebrow-dot" aria-hidden="true" />
            LIVE2D AI 工作台 · 可玩原型
          </span>
          <h1>
            一句话、一张图，
            <br />
            做出<span className="grad-text">会眨眼、能换装</span>
            <br />
            的 Live2D 角色
          </h1>
          <p className="hero-lead">
            丢进一张角色图，或者只写一句描述。织梦把平面立绘做成真正的 Cubism 模型：跟着鼠标转头、眨眼呼吸、换表情换衣服，还能把{' '}
            <code>.moc3</code> 模型包带回家，导进 VTube Studio。
          </p>
          <div className="hero-cta">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => onOpenStudio('yan')}
              data-testid="hero-play"
            >
              直接玩预置角色
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M5 12h14m0 0-5-5m5 5-5 5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <a className="btn btn-ghost btn-lg" href="#wardrobe">
              先看看衣柜
            </a>
          </div>
          <div className="hero-facts">
            <span><b>{characters.length}</b> 位可玩角色</span>
            <span><b>30</b> 参数 · 6 动作 · 18 心情</span>
            <span><b>.moc3</b> 真模型可下载</span>
            <span><b>免登录</b> 无需 Cubism</span>
          </div>

          <CreateBox onOpenCharacter={onCreated} />
        </div>

        <div className="hero-visual">
          <div className="hero-card">
            <div className="hero-card-top">
              <span className="live-badge is-live"><i aria-hidden="true" /> Live2D 实时渲染</span>
              <span className="hero-card-chip">跟着鼠标转头</span>
            </div>
            <div className="hero-art">
              <span className="hero-art-ring r1" aria-hidden="true" />
              <span className="hero-art-ring r2" aria-hidden="true" />
              <span className="hero-spark s1" aria-hidden="true" />
              <span className="hero-spark s2" aria-hidden="true" />
              <span className="hero-spark s3" aria-hidden="true" />
              <img
                src="/showcase/yan.png"
                alt="妍 Yan 的 Live2D 角色"
                data-testid="hero-image"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (!img.dataset.fallback) {
                    img.dataset.fallback = '1';
                    img.src = '/models/yan/LM_Yan_76cf74f8_icon.png';
                  }
                }}
              />
            </div>
            <div className="hero-float f1">
              <span className="float-glyph">装</span>
              <div>
                <b>4 套换装</b>
                <small>女仆 / 睡衣 / 学院</small>
              </div>
            </div>
            <div className="hero-float f2">
              <span className="float-glyph alt">情</span>
              <div>
                <b>18 心情 · 6 动作</b>
                <small>8 原生 exp3 + 10 运行时</small>
              </div>
            </div>
            <div className="hero-card-foot">
              <div>
                <b>妍 Yan</b>
                <small>原创主角 · 橙色连帽衫</small>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onOpenStudio('yan')}
                data-testid="hero-card-play"
              >
                打开工作台 →
              </button>
            </div>
          </div>
          <div className="hero-glow" aria-hidden="true" />
        </div>
      </section>

      {/* WARDROBE */}
      <section className="section container" id="wardrobe">
        <div className="section-head">
          <span className="eyebrow">ROLE WARDROBE</span>
          <h2>衣柜里已经有 {characters.length} 位可玩角色</h2>
          <p>
            其中 4 位是本地管线从立绘真实生成的：妍的 3 套换装，以及没有参考图、只凭一条文字提示词诞生的星野 Nova。
          </p>
        </div>
        <div className="showcase-grid" data-testid="showcase-grid">
          {characters.map((c) => (
            <article
              key={c.id}
              className="char-card"
              style={{ '--card-a': c.accent[0], '--card-b': c.accent[1] } as CSSProperties}
              data-testid={`char-card-${c.id}`}
            >
              <div className="char-card-art">
                <span className="char-badge">{c.badge}</span>
                <img
                  src={c.image}
                  alt={c.name}
                  loading="lazy"
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (img.src.indexOf(c.fallbackImage) < 0) img.src = c.fallbackImage;
                  }}
                />
                <span className="char-art-glow" aria-hidden="true" />
              </div>
              <div className="char-card-body">
                <h3>{c.name}</h3>
                <span className="char-outfit">{c.outfit}</span>
                <p>{c.desc}</p>
                <div className="char-card-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onOpenStudio(c.id)}
                    data-testid={`open-${c.id}`}
                  >
                    在工作台打开
                  </button>
                  <a className="btn btn-soft btn-sm" href={c.zipUrl} download>
                    下载模型
                  </a>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* STEPS */}
      <section className="section container" id="pipeline">
        <div className="section-head">
          <span className="eyebrow">HOW IT WORKS</span>
          <h2>从灵感到会动的角色，3 步</h2>
          <p>不需要 Cubism，不需要绑骨骼。背后是一条真实的本地管线：生图桥 → 透明通道清理 → LumiMotion 本地草稿建模 → 打包发布。</p>
        </div>
        <div className="steps-grid">
          <article className="step-card">
            <span className="step-num">01</span>
            <h3>丢一张图，或写一句描述</h3>
            <p>上传透明底立绘，或者写下角色设定；也可以让生图桥先画一张 1024×1536 的正面全身立绘。</p>
            <span className="step-meta">gen-image · GPT Image 2 桥</span>
          </article>
          <article className="step-card">
            <span className="step-num">02</span>
            <h3>拆层绑定，交给 LumiMotion</h3>
            <p>清理透明通道里的雾化光晕，再用本地草稿通道生成真实 Cubism 4 模型：30 参数、眨眼、口型、转头和发丝物理。</p>
            <span className="step-meta">studio.py build --engine local</span>
          </article>
          <article className="step-card">
            <span className="step-num">03</span>
            <h3>网页里玩，打包下载</h3>
            <p>换装、换心情、调腮红、换舞台；满意后下载 .moc3 + 贴图 + 动作 + 表情的完整模型包。</p>
            <span className="step-meta">.moc3 · model3.json · physics3</span>
          </article>
        </div>

        <div className="terminal">
          <div className="terminal-bar">
            <span className="dot red" /><span className="dot yellow" /><span className="dot green" />
            <span className="terminal-title">sumus-live2d-clone — 真实跑通一次的管线日志（星野 Nova）</span>
          </div>
          <pre>
{`$ node pipeline/create_character.mjs --id nova --name "星野 Nova" \\
    --prompt "二次元动漫风格角色立绘，正面全身站姿，A-pose…银白色及腰长直发的少女，海蓝色大眼睛…"
[14:58:32] gen-image 开始生成（GPT Image 桥，--wait）
[14:58:33] 立绘完成 pipeline/raw/nova.png (1506764 bytes)
[14:58:33] 透明通道处理: alpha 四角 [0,0,0,0] · 包围盒 843×1422 · 占画布 93% 高
[14:59:49] LumiMotion 完成（8s）
[14:59:57] 模型导出 LM_Nova_02fa9d07: 30 参数 / 6 动作 / 8 表情
[14:59:57] 完成：/models/nova/LM_Nova_02fa9d07.model3.json（ZIP 1.87 MB）`}
          </pre>
        </div>
      </section>

      {/* FEATURES */}
      <section className="section container" id="features">
        <div className="section-head">
          <span className="eyebrow">IN THE STUDIO</span>
          <h2>工作台里能玩什么</h2>
          <p>每一项都对应模型里的真实参数或文件：不是用预渲染角度图切换来「假装转头」，而是真 Cubism 模型、真参数驱动、真 .moc3 可下载。</p>
        </div>
        <div className="feature-grid">
          {FEATURES.map((f, i) => (
            <article key={f.title} className={`feature-card fc-${i % 3}`}>
              <span className="feature-glyph">{f.glyph}</span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* CREATE PIPELINE */}
      <section className="section container" id="create">
        <div className="pipe-card">
          <div className="pipe-copy">
            <span className="eyebrow">CREATE YOUR OWN</span>
            <h2>完整创建管线，一条命令就能跑</h2>
            <p>
              线上静态站里的创建框是「演示模式」（匹配预置角色）。在本地或你自己的服务器上，同样的表单会真实调用生图与建模；也可以直接用命令行：
            </p>
            <ul className="pipe-list">
              <li><b>提示词新建：</b>gen-image 画透明底全身立绘 → LumiMotion 建模 → 输出到 <code>public/models/&lt;id&gt;/</code> 并自动打包 ZIP。</li>
              <li><b>参考图换装：</b>加 <code>--ref ref.png</code> 并写明「只换服装」，保持脸、发型、站姿一致。</li>
              <li><b>现成立绘建模：</b>加 <code>--image fullbody.png</code>，跳过生图，直接把透明底立绘交给 LumiMotion。</li>
              <li><b>本地服务：</b><code>npm start</code> 启动 3180 端口，页面创建表单真实执行并轮询进度。</li>
            </ul>
            <div className="pipe-note">
              本次原型共真实生图 4 张（3 套换装 + 1 位文字角色）、建模 4 次，全部成功；日志保存在 <code>pipeline/logs/</code>。
            </div>
          </div>
          <div className="pipe-code">
            <div className="terminal">
              <div className="terminal-bar slim">
                <span className="dot red" /><span className="dot yellow" /><span className="dot green" />
                <span className="terminal-title">bash</span>
              </div>
              <pre>
{`# 1) 安装与构建
npm install && npm run build

# 2) 本地服务（静态站 + /api/create 真实管线，端口 3180）
npm start

# 3) 命令行直接生成一个新角色
node pipeline/create_character.mjs \\
  --id my-oc --name "我的角色" \\
  --prompt "银发蓝眼的水手服少女，正面全身 A-pose…"

# 4) 用参考图做换装
node pipeline/create_character.mjs \\
  --id my-oc-maid --name "我的角色 · 女仆" \\
  --ref ref.png --prompt "保持五官与站姿，只把服装换成女仆装…"

# 5) 已有透明底立绘直接建模
node pipeline/create_character.mjs \\
  --id my-oc --name "我的角色" --image fullbody.png`}
              </pre>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="section container" id="faq">
        <div className="section-head">
          <span className="eyebrow">FAQ</span>
          <h2>常见问题</h2>
          <p>把能力边界说清楚，比夸大更有用。</p>
        </div>
        <div className="faq-list">
          {FAQS.map((f, i) => (
            <details key={f.q} className="faq-item" open={i === 0} data-testid={`faq-${i}`}>
              <summary>
                <span>{f.q}</span>
                <i aria-hidden="true" />
              </summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

export { LogoSvg };
