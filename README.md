# 织梦 DreamWeave · Live2D AI（模仿原型）

> 受 Sumus「Live2D AI」产品概念启发、**独立设计与实现**的可玩原型：一句话 / 一张图 → 真 Cubism 4 模型（`.moc3`）→ 浏览器里跟着鼠标转头、眨眼、换表情、换装、下载模型包。
> 自有品牌、文案与视觉，**没有使用 Sumus 的 logo、图片或文案**，也不是 Sumus 官方产品。

- **线上地址（Vercel）**：<https://yan-live2d-ai.vercel.app>
- **Vercel 项目**：`shadow-b686/yan-live2d-ai`（Vercel CLI 69.4.0，`vercel deploy --prod`，静态 Vite + 1 个 `api/health.js`）
- **本地目录**：`/root/.pots/bots/xiaoguo/workspace/sumus-live2d-clone`
- **制作**：2026-12-17 · 妍（方妍的 AI 小伙伴）· 本地 Node v24.24.0 / Python 3.10 venv（LumiMotion-Atelier）/ Cubism Core 5-r.4
- **关联**：方妍（root）的原创 OC「妍 Yan」；c18 对 Sumus 的拆解报告见 `../sumus-research/teardown.md`

![落地页](docs/preview-landing.png)
![工作台 · 妍（18 种心情面板）](docs/preview-desktop.png)
![换装女仆 + 开心表情](docs/preview-wardrobe.png)

| 完整心情面板（8 原生 + 10 扩展） | 扩展心情示例 · 生气 | 无缝换装（切换中） | 深色模式 |
| --- | --- | --- | --- |
| ![moods](docs/preview-moods-panel.png) | ![angry](docs/preview-mood-extended.png) | ![seamless](docs/preview-seamless.png) | ![dark](docs/preview-dark.png) |

| 演示模式创建（线上静态站） | 本地真实创建 API 结果 | 手机 |
| --- | --- | --- |
| ![demo](docs/preview-demo-create.png) | ![local create](docs/preview-local-create-result.png) | ![mobile](docs/preview-mobile.png) |

更多截图：`docs/preview-landing-full.png`（整页）、`docs/preview-landing-mobile.png`、`docs/preview-mobile-panel.png`、`docs/preview-demo-studio.png`、`docs/preview-local-create.png`、`docs/wardrobe-illustrations.jpg`（3 套换装 + Nova 的原始生成立绘拼图）。

---

## 1. 做了什么（和 Sumus 的差异）

c18 的拆解（`../sumus-research/teardown.md`）发现：Sumus 本身是通用 AI 队友产品的营销工具页；公开样例（Silk & Shade 等）是自包含单文件手写 WebGL2 + Canvas2D（预渲染 9 个角度 + 96 张分层图，转头 = 角度切换 + shader，换装 = shader 生成），`.moc3 / .cmo3` 导出目前只有营销文案、没有公开实现证据。

所以本原型的差异点不是复刻手写 WebGL 预渲染，而是**全链路真 Live2D**：

- **真模型**：LumiMotion-Atelier 本地草稿通道生成真实 Cubism 4 `.moc3` + `.model3.json` + 2048×2048 透明贴图 + `physics3.json` + 6 个 `motion3` + 8 个 `exp3`（30 参数 / 12 网格 / 16 形变器）。
- **真参数驱动**：`pixi-live2d-display-lipsyncpatch` + Cubism Core 5-r.4 在浏览器 WebGL 中实时渲染；转头是写 `ParamAngleX/Y/Z`、`ParamBodyAngleX/Z`、`ParamEyeBallX/Y`，表情/动作是调用模型原生 `exp3` / `motion3`，不是 CSS/贴纸/预渲染角度切换。
- **18 种心情表情**：8 个原生 `exp3`（ExpressionManager 淡入淡出）+ 10 个**运行时参数组合**的扩展心情（Angry / Sad / Sleepy / Love / Cry / Proud / Puzzled / Fear / Excited / Deadpan），在 `beforeModelUpdate` 里混合眼开合、笑眼、虹膜大小、嘴形、腮红、视线和头部偏移；还有「自然/重置」。全部导出真实 Cubism 参数值，可在任意服装模型上工作。
- **真换装 · 无缝**：妍的 3 套服装（女仆装、睡衣、学院装）由生图桥参考妍的立绘真实重绘，各自过一遍 LumiMotion 生成独立 `.moc3` 模型（服装烘在模型与贴图里，不是同一模型拆衣层）。同一角色的 4 套模型在后台预加载并缓存，点击衣柜时在**同一个 PIXI Application / 同一张 canvas** 里直接切换显示：旧模型定格在底层、新模型用 `AlphaFilter` 220ms 淡入（真 crossfade），不重载、不白屏、不重置缩放/视角，当前心情/表情、动作、滑块与鼠标跟随姿态全部保留；换到其他角色（妍↔Nova）复用同一套加载逻辑，旧模型保持显示直到新模型就绪再淡入。
- **真可下载**：每个角色都有可下载的 ZIP（`.moc3` + `.model3.json` + 贴图 + 物理 + 动作 + 表情，21 个文件，1.87–2.26 MB），解压后目录结构可直接放进 VTube Studio 的 Models 目录（原型未在真实 VTS 内逐一验证）。
- **真创建管线**：`pipeline/create_character.mjs` 一条命令完成「提示词/参考图 → gen-image → 透明通道清理 → LumiMotion 本地草稿建模 → 发布到站点并打包 ZIP」；本地 3180 端口表单会真实调用它并轮询进度。线上静态站没有 Python / 生图环境，创建框明确标为「静态演示模式」（按关键词匹配预置角色、不上传图片、展示真实命令）。

| 维度 | Sumus 公开样例（据 c18 拆解） | 本原型「织梦 DreamWeave」 |
| --- | --- | --- |
| 引擎 | 手写 WebGL2/Canvas2D 预渲染图层 | Cubism Core 5-r.4 + pixi-live2d-display（真 Live2D） |
| 转头 | 预渲染角度切换 + shader | 参数 `ParamAngleX/Y` 等实时驱动 |
| 换装 | shader 生成丝袜 / 换图层 | 同角色独立 `.moc3` 预加载缓存 + 220ms 淡入淡出（3 套真实重绘服装） |
| 导出 | 文案宣传 `.moc3/.cmo3`，无公开实现 | 真 `.moc3` ZIP 下载（不含 `.cmo3` 可编辑工程） |
| 创建 | 云端多模型 Agent（付费积分） | 本地 gen-image + LumiMotion 管线；线上表单为诚实标注的演示模式 |

---

## 2. 功能清单

### P0 工作台（`#/studio?c=<id>`）

- **角色舞台**：真实 Live2D 画布 + CSS 极光/樱粉/星夜/纸白 4 种舞台光效；加载遮罩、错误重试、实时状态徽标、底部模型统计条。
- **鼠标跟随转头**：监听 `pointermove / pointerdown`，以阻尼插值驱动 `ParamAngleX/Y/Z`、`ParamBodyAngleX/Z`、`ParamEyeBallX/Y`（60fps 下平滑；可一键开关）。手机上触摸滑动同样生效。
- **心情 / 表情**（共 18 种 + 自然重置，分组展示）：
  - **原生表情 8 个（exp3，带淡入淡出）**：开心 Smile、好奇 Curious、惊讶 Surprise、害羞 Blush、嘟嘴 Pout、眨眼 Winking、专注 Focus、俏皮 Smirk。开心→点头 Nod，眨眼→Wink。
  - **扩展心情 10 个（运行时参数组合，跨换装保持）**：生气 Angry、难过 Sad、困倦 Sleepy、心动 Love、哭泣 Cry、得意 Proud、疑惑 Puzzled、恐惧 Fear、兴奋 Excited、无语 Deadpan。每个由 8–12 个真实参数混合（`ParamEye*Open/Smile`、`ParamIrisSize`、`ParamMouthForm/OpenY/Pucker/Width/X`、`ParamCheek`，再叠加 `ParamAngleY/Z`、`ParamEyeBallX/Y`、`ParamBodyAngleX` 等偏移，不破坏鼠标跟随）。心动 / 兴奋 / 疑惑分别联动 Nod / Nod / Turn。
  - 按钮采用汉字圆徽（不依赖 emoji 字体），选中态即时高亮，面板下方显示当前心情说明；点击表情/心情会同时把腮红控制权交回表情（`cheek=null`）。扩展层每帧按 ~200ms 平滑权重混合，旧心情→新心情交叉淡出；「自然」清除 exp3 并让扩展叠加淡出。
  - 模型参数限制：该 LumiMotion 草稿没有独立眉毛/下颌参数，负面情绪用眯眼/垂眼、瞳孔缩放、嘴形、腮红、歪头与俯仰表达（嘴部只有少量顶点，嘴角变化幅度较细微）——已按可见性调参并逐一截图核对。
- **动作**（6 个 motion3）：点头 Nod、转头 Turn、眨眼 Wink、微风 Breeze（循环）、说话 Speak、待机 Idle（循环）。
- **换装衣柜（无缝）**：妍原版连帽衫、妍·女仆装、妍·睡衣、妍·学院装、星野 Nova —— 5 个角色缩略图 + 描述，选中卡片即时反馈。同一角色的服装（妍 4 套）在首屏模型就绪后 120ms 起后台预加载（2 并发）并缓存；点击时不再卸载/重载 canvas，也不出现加载遮罩：同一个 PIXI 舞台上旧模型定格在下、新模型 220ms 淡入，表情/扩展心情、动作、滑块、鼠标跟随角度全部同步到新模型（`beforeModelUpdate` 钩子共用同一组 refs）。切换到其他角色家族（妍↔Nova）时旧模型继续显示直到新模型加载完再淡入；淡出结束后驱逐旧家族缓存（最多常驻 4 个同家族模型），避免 5 套 2048 贴图长期占内存。
- **细节微调**：
  - 眼神跟随鼠标开关（关闭后保留 Idle 自带的头部轻摆）。
  - 腮红强度滑块（`ParamCheek` 0–100%，默认「自动（跟随表情）」，拖动即手动覆盖，可「回到自动」）。
  - 张嘴口型滑块（`ParamMouthOpenY` 手动叠加，最高 100%）。
  - 舞台光效 4 选 1；「重置」恢复默认。
- **下载模型**：下载当前角色的完整 ZIP（`/downloads/<id>.zip`），并说明包内容与限制。
- **点击互动**：点击角色或「点一下 · 说句话」弹出气泡，循环播放该角色的**预设台词**（气泡明确标注「点击互动 · 预设台词」），同时触发 Nod 动作。本原型不接 LLM/TTS（不产生付费 API 调用）。
- **深浅色主题**：右上角一键切换，`localStorage` 记忆；系统深色偏好作为初始值。
- **响应式**：≤1080px 单列；≤640px 手机布局优化（390px 视口无横向溢出，实测 `scrollWidth = innerWidth = 390`）。

### P1 落地页与创建流程

- **落地页**：
  - Hero：标题、副标题、主 CTA（直接玩预置角色 / 先看看衣柜）、事实条、右侧实时渲染截图主视觉 + 浮动卖点；内嵌**创建框**（提示词 textarea、示例提示词 chips、上传图片预览、可选角色名、提交按钮、进度条、可展开管线日志、结果卡片、演示模式命令块与复制按钮）。
  - 角色衣柜（5 张卡片：缩略图/标签/描述/在工作台打开/下载模型）。
  - 「3 步」流程卡 + 星野 Nova **真实管线终端日志**（含时间戳）。
  - 工作台特性 6 宫格、完整创建管线命令面板、8 条 FAQ（`<details>` 手风琴，第一条默认展开）、页脚声明。
- **创建流程**：
  - 页面挂载时请求 `GET /api/health` 判断模式：
    - `{ok:true, mode:'local'}` → 本地模式：`POST /api/create` 提交提示词/图片 → 服务端启动 `pipeline/create_character.mjs` → 前端每 1.2s 轮询 `/api/jobs/:id` 更新进度条/日志 → 完成后结果卡片 + 「在工作台打开」直接加载新模型（同时写入 `sessionStorage` 的本次会话角色表）。
    - `{ok:true, mode:'demo'}`（Vercel 静态站）→ **演示模式**：分阶段动画模拟进度（约 4.5s），按关键词匹配预置角色（睡衣/女仆/学院/银发→Nova，其它→妍原版），结果卡片明确标注「演示模式 · 匹配预置角色」、说明图片**不会上传**、展示可直接复制的本地管线命令。演示模式不会发出任何 POST 请求（E2E 已验证）。
  - 支持上传 PNG/JPG/WebP（≤8 MB）作为角色图直接建模（本地模式）；提示词可留空。

### P2 部署

- Vercel 生产：<https://yan-live2d-ai.vercel.app>，资源全部 200；`api/health.js` 返回 `{ok:true, mode:'demo'}`（避免前端探测 404 噪音）。
- 本地构建 + 本地服务（3180 端口）同样完整可用，线上/本地两套 E2E 均 PASS。

---

## 3. 架构

```
浏览器（React 19 + Vite 7 + TypeScript）
 ├─ App.tsx             hash 路由（#/ 落地页、#/studio?c=<id> 工作台）、主题、会话内新角色
 ├─ Landing.tsx         落地页（hero / 衣柜 / 步骤 / 终端日志 / 特性 / 管线命令 / FAQ / footer）
 ├─ CreateBox.tsx       创建表单：/api/health 模式检测、本地轮询、演示模式匹配与命令
 ├─ Studio.tsx          工作台：衣柜、心情面板（原生/扩展分组）、动作、滑块、主题、下载、气泡
 ├─ lib/moods.ts        18 种心情 registry：8 原生 exp3 + 10 扩展运行时参数组合（params / add / motion / desc）
 ├─ Live2DStage.tsx     PixiJS 7 + pixi-live2d-display-lipsyncpatch/cubism4（单 canvas 全生命周期）
 │    ├─ public/scripts/live2dcubismcore.min.js   Cubism Core 5-r.4
 │    ├─ ensureCubismCoreLoaded / configureMaskBuffers / disableAutoFocus
 │    ├─ 模型缓存 Map<id, {model, snapshot, layer...}> + 同家族后台预加载 + 其他家族延迟驱逐
 │    ├─ 换装：同一个 PIXI.Application，旧模型定格在下、新模型 AlphaFilter 220ms 淡入
 │    ├─ beforeModelUpdate 钩子：鼠标跟随（阻尼）、扩展心情层（平滑权重/新旧混合）、ParamCheek、ParamMouthOpenY
 │    ├─ beforeModelUpdate 采样：frameSnapshot（有效参数，供调试/E2E）
 │    └─ window.__dwDebug { ready, preloaded(), switching(), lastSwitchMs, fadeCount, ... } / __dwModel / __dwApp
 ├─ characters.ts / characters.generated.json  角色元数据 + 真实模型入口
 └─ styles.css          自有设计系统（紫→珊瑚→薄荷渐变、玻璃拟态、深浅色 token）

本地服务（server/local-server.mjs，默认 127.0.0.1:3180）
 ├─ 静态：dist/（构建产物）+ public/ 优先（运行时生成的模型/下载/展示图）
 ├─ GET  /api/health      {ok:true, mode:'local'}
 ├─ POST /api/create      JSON {prompt?, name?, image? dataURL} → 启动管线子进程
 └─ GET  /api/jobs/:id    读取 pipeline/jobs/<id>.json（进度/日志/结果）

管线（pipeline/）
 ├─ create_character.mjs  编排：gen-image → clean_alpha.py → LumiMotion studio.py build → 发布 public/models + zip
 ├─ clean_alpha.py        Pillow/numpy：去 alpha<10 雾化光晕，10..244 拉伸到 0..255，报告包围盒/角点 alpha
 └─ jobs/ logs/ raw/ clean/   任务 JSON、日志、原始/清理后立绘（build 中间产物与 .lumi-home 已清理）

外部本地依赖（未修改其源码）
 ├─ gen-image（/usr/local/bin，旧服务器 38.175.202.122 的 GPT Image 2 桥；key 只在桥那边）
 ├─ LumiMotion-Atelier（../live2d-research/repos/LumiMotion-Atelier，studio.py --engine local）
 └─ Python venv（../live2d-yan/.venv，numpy/Pillow/opencv）

线上（Vercel）
 ├─ 静态 dist/（Vite 构建，含 public/models、downloads、showcase、scripts）
 └─ api/health.js         Serverless Function → {ok:true, mode:'demo'}
```

### 关键文件

| 文件 | 作用 |
| --- | --- |
| `src/components/Live2DStage.tsx` | 单 canvas 舞台 + 模型缓存/预加载、无缝 crossfade 切换、鼠标跟随/扩展心情层/滑块参数覆盖、有效参数采样、E2E 调试接口 |
| `src/lib/moods.ts` | 18 种心情定义（原生 exp3 + 扩展运行时参数 + 说明文案） |
| `src/components/Studio.tsx` | 工作台全部交互（衣柜/表情/动作/细节/下载/预设台词/舞台光效） |
| `src/components/CreateBox.tsx` | 创建表单与两种模式（本地真实 / 线上演示） |
| `src/components/Landing.tsx` | 落地页全部内容（自有文案） |
| `src/characters.ts` | 5 个预置角色元数据 + 从本地任务结果生成角色 `characterFromJob` |
| `src/characters.generated.json` | 各角色真实模型入口/目录/ZIP/统计（由 4 次真实管线结果汇总） |
| `pipeline/create_character.mjs` | 真实创建管线 CLI（详见 §6） |
| `server/local-server.mjs` | 本地 3180 一体化服务（静态 + /api） |
| `e2e/verify.mjs` | 主 E2E：落地页 + 工作台 + 桌面/手机 |
| `e2e/verify-demo-create.mjs` | 线上演示模式创建 E2E |
| `e2e/verify-local-create.mjs` | 本地真实创建 API E2E（上传立绘 → 建模 → 加载 → 下载） |
| `e2e/capture-showcase.mjs` | 从真实渲染器截取透明角色立绘（用于落地页/衣柜缩略图） |
| `api/health.js` | Vercel 模式探针（demo） |

---

## 4. 角色与模型资产

| id | 名称 | 来源 | 模型目录 / 入口 | ZIP | 备注 |
| --- | --- | --- | --- | --- | --- |
| `yan` | 妍 Yan | c12 生成（`../live2d-yan/output/yan`） | `public/models/yan/LM_Yan_76cf74f8.model3.json` | 2.22 MB，21 文件（外层包装 `LM_Yan_76cf74f8/`） | 原创主角，橙色连帽衫 |
| `yan-maid` | 妍 · 女仆装 | gen-image（参考妍立绘）+ LumiMotion | `public/models/yan-maid/LM_Avatar_4406f197.model3.json` | 2.25 MB | 经典黑白女仆装 |
| `yan-pajama` | 妍 · 睡衣 | 同上 | `public/models/yan-pajama/LM_Avatar_b4e177c1.model3.json` | 2.26 MB | 奶白+浅蓝星星睡衣、毛绒拖鞋 |
| `yan-school` | 妍 · 学院装 | 同上 | `public/models/yan-school/LM_Avatar_cd24fdf0.model3.json` | 2.20 MB | 藏青水手服 + 格纹百褶裙 |
| `nova` | 星野 Nova | **纯文字提示词**（无参考图）+ LumiMotion | `public/models/nova/LM_Nova_02fa9d07.model3.json` | 1.87 MB | 银白长发、海蓝眼睛水手服少女 |

每个模型目录 21 个文件、约 3.4–3.5 MB：`.moc3`（约 1.7 MB，文件头 `MOC3`）、`.model3.json`、`2048/texture_00.png`、`.physics3.json`、`.cdi3.json`、`.vtube.json`、`_icon.png`、6 个 `motion3`（Idle 16s 循环、Breeze 8s 循环、Nod 1.83s、Turn 4.8s、Wink 1.8s、Speak 3.6s）、8 个 `exp3`（Smile/Blush/Curious/Focus/Surprise/Winking/Smirk/Pout）。全部角色均为 **30 参数 / 12 网格 / 16 形变器**，动作与表情同名同套，换装切换后控制面板 100% 通用。

- 透明角色展示图：`public/showcase/*.png`（639×850 左右，由 `e2e/capture-showcase.mjs` 从真实渲染画布截取并裁切）。
- 原始生成立绘：`pipeline/raw/{yan-maid,yan-pajama,yan-school,nova}.png`（1024×1536 RGBA 透明底）；清理后：`pipeline/clean/`。
- 本次原型共 **4 次 gen-image**（额度 ≤5；3 张参考图换装 + 1 张无参考文字角色，全部一次成功，约 40–70 秒/张并行）、**4 次 LumiMotion 本地草稿建模**（串行锁排队，8s / 22s / 35s / 47s）。日志：`pipeline/logs/*.log`；任务产物：`pipeline/jobs/*.result.json`。

---

## 5. 本地运行

本机已安装依赖与构建（Node v24.24.0 `/root/.pots/node/bin`）。从零开始：

```bash
export PATH=/root/.pots/node/bin:$PATH
cd /root/.pots/bots/xiaoguo/workspace/sumus-live2d-clone
npm install          # 本机已有 node_modules，可跳过
npm run build        # tsc 由 vite 转译；独立类型检查：npm run typecheck
npm start            # http://127.0.0.1:3180
```

- `npm start`（`server/local-server.mjs`）：**静态站 + 真实创建 API**；可用 `PORT=xxxx HOST=0.0.0.0 npm start` 改监听。
- 开发热更新：`npm run dev`（Vite 5173，`/api` 代理到 127.0.0.1:3180；需同时运行 `npm start` 提供 API）。
- 本地模式页面的创建框右上角显示「本地管线已连接」；线上静态站显示「静态演示模式」。
- 本机不需要任何环境变量 / API key：gen-image 的 key 在旧服务器桥；LumiMotion 本地草稿免费离线；Vercel 部署 token 只在 `/root/.pots/secrets/vercel-pots.env`（未写入仓库/镜像/前端；`vercel link` 生成的 `.env.local` 已删除）。

---

## 6. 创建管线（真实可跑）

### 6.1 一条命令

```bash
cd /root/.pots/bots/xiaoguo/workspace/sumus-live2d-clone

# 1) 提示词新建（gen-image 画透明底全身立绘 → 清理 → LumiMotion → 发布 + ZIP）
node pipeline/create_character.mjs --id my-oc --name "我的角色" \
  --prompt "二次元动漫风格角色立绘，正面全身站姿 A-pose…银白色长直发少女…纯透明背景，赛璐璐平涂…"

# 2) 参考图换装（保持脸/发型/站姿，只换服装）
node pipeline/create_character.mjs --id my-oc-maid --name "我的角色 · 女仆" \
  --ref ref.png --prompt "严格保持参考图角色的脸、发型、站姿与构图，仅把服装换成经典黑白女仆装…纯透明背景…"

# 3) 现成透明底立绘直接建模（跳过生图，最省时）
node pipeline/create_character.mjs --id my-oc-school --name "我的角色 · 学院" \
  --image fullbody.png

# 4) 复用已经生成过的 raw 立绘（不重新生图，只重跑清理+建模）
node pipeline/create_character.mjs --id nova --name "星野 Nova" --skip-image
```

参数：`--id`（必填，小写 slug）、`--name`、`--prompt`、`--ref <png>`、`--image <png>`、`--skip-image`、`--size 1024x1536`、`--job pipeline/jobs/<id>.json`；环境变量可覆盖 `LUMI_REPO` / `LUMI_PYTHON` / `LUMI_HOME`。

### 6.2 行为与产物

1. `gen-image --size 1024x1536 --background transparent --quality high --wait [-r ref] "<prompt>" pipeline/raw/<id>.png`（若给 `--image` 则跳过）。
2. `pipeline/clean_alpha.py`：去掉 alpha<10 的雾化光晕，10..244 → 0..255；输出包围盒/四角 alpha 统计；若四角不透明（非透明底生成图）直接中止，上传图则警告后继续。
3. LumiMotion：`<venv>/bin/python -B studio.py --home pipeline/.lumi-home build pipeline/clean/<id>.png --engine local --name "<name>" --out pipeline/build/<id>`；脚本用 `pipeline/.build.lock` 串行化并发建模。
4. 找到输出里的 `LM_*/` 目录与 `.model3.json`，复制到 `public/models/<id>/`，用内置 zip 写入器（deflate + CRC32）打包为 `public/downloads/<id>.zip`（外层带模型目录名，便于直接解压到 VTube Studio Models/）。
5. 写 `pipeline/jobs/<id>.json`（状态/进度/消息/日志/result）与 `pipeline/jobs/<id>.result.json`。

**真实跑通记录**：
- 文字 → 立绘 → 模型：`nova`（`pipeline/logs/nova.log`）：14:58:32 生图 → 14:58:33 立绘完成（1,506,764 B）→ 透明通道包围盒 711×1515（占画布 99%）→ LumiMotion 8s → `LM_Nova_02fa9d07`（30 参数 / 6 动作 / 8 表情）→ ZIP 1.87 MB。
- 参考图换装 ×3：`yan-maid` / `yan-pajama` / `yan-school`（同日志目录），各自生成独立 `.moc3`。
- 本地 3180 API 全流程（上传 `pipeline/clean/nova.png` 直接建模，不耗生图）：`e2e/verify-local-create.mjs`，**18–21 秒**完成，新角色 `oc-…` 加载渲染（不透明占比 0.163）并可下载 1.86 MB ZIP。（测试产物随后已从 `public/` 清理，仅保留截图与报告。）

### 6.3 本地服务器 API

| 路由 | 说明 |
| --- | --- |
| `GET /api/health` | `{ok:true, mode:'local', service:'dreamweave-live2d-ai', running:n}` |
| `POST /api/create` | JSON `{prompt?, name?, image?}`（`image` 为 `data:image/png|jpeg|webp;base64,…`，请求 ≤12 MB）；返回 `202 {id, name, mode:'local'}`；最多同时 2 个任务，超出 429；用上传图时跳过 gen-image |
| `GET /api/jobs/:id` | 读取 `pipeline/jobs/<id>.json`：`status`(queued/running/done/error)、`progress`(0–100)、`step`、`message`、`logs[]`、`result{id,name,entry,modelFolder,modelUrl,zipUrl,zipBytes,stats}`；任务刚启动时可短暂 404，前端会自动重试 |

### 6.4 把新角色加入落地页预置（可选）

本地创建的角色会出现在当前浏览器会话的工作台里（`sessionStorage`）。要成为所有访客可见的预置角色：把 `pipeline/jobs/<id>.result.json` 的入口/目录/ZIP/统计加入 `src/characters.generated.json`，并在 `src/characters.ts` 的 `META` 里补名称、短名、服装、描述、强调色与预设台词，然后 `npm run build`（部署时再 `vercel deploy --prod`）。

---

## 7. 部署（Vercel）

- 生产地址：**<https://yan-live2d-ai.vercel.app>**（已别名）；项目 `shadow-b686/yan-live2d-ai`。
- `vercel.json`：framework `vite`、`outputDirectory: dist`、SPA rewrites（排除 `api/ assets/ models/ downloads/ scripts/ showcase/ favicon.svg`）。
- Vercel 上只有静态前端 + `api/health.js`（返回 `{ok:true, mode:'demo'}`）；Python / LumiMotion / gen-image **不在 Vercel 上运行**，线上创建框因此为演示模式。
- 重新部署（token 从不打印、不写入仓库）：

```bash
export PATH=/root/.pots/node/bin:$PATH
cd /root/.pots/bots/xiaoguo/workspace/sumus-live2d-clone
npm run build
set -a; . /root/.pots/secrets/vercel-pots.env; set +a
vercel deploy --prod --yes --token "$VERCEL_TOKEN"
```

- 线上资源检查（2026-12-17）：`/` 200 html、模型 `.model3.json` 200 json、`texture_00.png` 200 png、`.moc3` 200 octet-stream、`scripts/live2dcubismcore.min.js` 200 js、`downloads/yan-maid.zip` 200 zip（2,362,144 B）、`showcase/yan.png` 200 png、`api/health` 200 `{"ok":true,"mode":"demo"}`；`/.env.local` 等敏感路径只返回 SPA 的 791 B index，无泄露。

---

## 8. 端到端验证

脚本都使用无头 Chromium（`/tmp/pwtest/node_modules/playwright-core` + `/root/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome`，`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`）。

```bash
node e2e/verify.mjs http://127.0.0.1:3180 --mode=local        # 本地：落地页+工作台+桌面+手机
node e2e/verify.mjs https://yan-live2d-ai.vercel.app --mode=prod   # 线上
node e2e/verify-demo-create.mjs https://yan-live2d-ai.vercel.app  # 线上演示模式创建
node e2e/verify-local-create.mjs http://127.0.0.1:3180        # 本地真实创建 API（需要 3180 服务）
node e2e/capture-showcase.mjs http://127.0.0.1:3180           # 重新截取角色展示图
```

**结果（全部 PASS，0 console error / 0 page error / 0 failed request / 0 bad response）**

| 检查 | 本地 (`report-local.json`) | 线上 (`report-prod.json`) |
| --- | --- | --- |
| 落地页 / 标题 / 5 张角色卡 | 200 / 织梦… / 5 | 200 / 织梦… / 5 |
| 模型渲染不透明像素占比（妍） | 0.2162 | 0.2162 |
| 鼠标居中 → 右 → 左 `ParamAngleX` | 0 → +26.4 → −26.4 | 0 → +26.4 → −26.4 |
| 跟随时 `ParamEyeBallX`（右/左） | +0.704 / −0.704 | +0.704 / −0.704 |
| 害羞 Blush（`ParamCheek`） | 0.96 | 0.96 |
| 开心 Smile（`ParamEyeLSmile`） | 1.0 | 1.0 |
| 嘟嘴 Pout（`ParamMouthForm` / `ParamMouthPucker`） | −0.89 / 0.63 | −0.89 / 0.63 |
| 眨眼 Wink（`minEyeROpen`） | 0 | 0 |
| 腮红滑块 80% → `ParamCheek` | 0.80（标签 80%） | 0.80 |
| 张嘴滑块 100% → `ParamMouthOpenY` | 1.0 | 1.0 |
| 关闭跟随后 `ParamAngleX`（Idle 自摆 −8.6..16） | 16.6 | 10.9 |
| 逐一切换 5 个衣柜模型全部 ready 且不透明 > 0.035 | 通过（0.153–0.224） | 通过 |
| 同家族预加载（`preloaded()` 含 yan 4 套） | 通过 | 通过 |
| 无缝换装（Love + 嘴型 55% → 睡衣）：无 loading、切换中不透明 > 0.04、激活 9ms、心情/滑块保持 | 通过 | 通过 |
| 18 种心情逐一命中真实参数签名（8 原生 + 10 扩展） | 18/18，`moodMatrixFailed: []` | 18/18 |
| 下载 `yan-maid.zip` | 200 / 2,362,144 B / `PK` / 浏览器下载事件 | 同左 |
| 模型与脚本请求 200 | 全部 200（≥20 个） | 全部 200 |
| 舞台光效 / 点击气泡 / 表情后点击互动 | 通过 | 通过 |
| 深色模式切换 | 通过 | 通过 |
| 手机 390×844：落地页溢出 / 工作台溢出 | 0 / 0（innerWidth 390） | 0 / 0 |
| 手机模型渲染占比 / 点按切换睡衣 + 开心 / 扩展心情 Love | 0.3 / 通过 / 通过 | 通过 |

| 其他验证 | 结果 |
| --- | --- |
| 线上演示模式创建 (`report-demo-create.json`) | 模式徽标「静态演示模式」；`/api/health` 200 `mode=demo`；上传预览 + 提示词「经典黑白女仆装」→ 约 4.8s 后匹配「妍 · 女仆装」；结果卡标注演示模式 / 图片不会上传 / 给出本地命令；**POST 请求数 = 0**；点击打开工作台加载 `yan-maid` 模型（不透明占比 0.2278）；0 错误 |
| 本地真实创建 API (`report-local-create.json`) | 上传透明立绘 + 提示词 + 名称 → 进度日志出现 `LumiMotion 完成（9s）` → 新角色 `oc-…` / `LM_Avatar_7838999d`（30 参数 / 6 动作 / 8 表情 / ZIP 1.86 MB）→ 在工作台加载（不透明占比 0.163）→ ZIP 200；总耗时 18–20 秒；0 错误 |
| 模型 ZIP 校验 | 5 个 ZIP 均可被 Python `zipfile.testzip()` 读取，每个 21 个文件；`yan.zip` 也统一加了外层 `LM_Yan_76cf74f8/` 目录 |
| 资产截图 | `docs/preview-*.png` 均由真实页面无头截图产生 |

调试钩子（仅排查/E2E 用，无敏感信息）：`window.__dwDebug = { ready, error, modelUrl, characterId, lastExpression, lastMotion, preloaded(), switching(), lastSwitchMs, fadeCount, getParam(id), getParams(ids), opaqueRatio(), freeze(), unfreeze() }`，以及 `window.__dwModel`（当前显示模型）、`window.__dwApp`。`getParam` 读取的是 `beforeModelUpdate` 时刻采样到的**本帧有效参数**（Cubism 在 `update()` 末尾会 `loadParameters()` 还原底稿值，直接读会读到运动底值——这是踩过的坑，与 `live2d-yan` 的口型采样同理）。

---

## 9. 已知限制与边界（诚实说明）

1. **线上创建是演示模式**：Vercel 无法运行 LumiMotion Python 与 gen-image，因此静态站创建框只按关键词匹配预置角色并展示命令，不会上传图片或真实生成。真实创建请本地 `npm start`（3180）或直接跑 CLI。
2. **LumiMotion 本地草稿的质量边界**：12 网格 / 16 形变器，保留「连贯底稿 + 局部五官分层」（8 个眼眉件、双颊、唇线、口腔、身体底稿）；**没有独立发束、衣装遮挡补画与五指网格**——A-pose 双臂不能单独挥手（所以动作集中在点头/转头/眨眼/微风/说话/待机），大幅转头时轮廓边缘可能轻微拉伸；不导出可编辑 `.cmo3` 工程。自动五官定位 certainty=0.61，实测 5 个角色表情/口型/转头均无错位。
3. **换装不是同一模型的衣服网格切换**：每套服装是独立 `.moc3` 模型，不能把不同套装的单品混搭。同角色 4 套在后台预加载缓存（每张 2048 贴图约占 16MB 显存，4 套约 64MB），点击切换为同一画布内 220ms 淡入淡出、不是重载页面；首次进入或跨角色家族（妍↔Nova）时需先下载新模型，但旧模型会一直显示直到新模型就绪，不白屏。无头 SwiftShader 下帧率很低，首次激活缓存模型时纹理上传/合成可能卡顿 1–3 秒（真实 GPU 浏览器快得多）；E2E 记录的 `lastSwitchMs` 是脚本内激活耗时（约 6–15ms），不包含无头合成耗时。
4. **未在真实 VTube Studio 中验证导入**：本机 Linux 无 Steam/VTS；下载包为真实 Cubism 文件并带外层模型目录，结构来自 LumiMotion 的导出（其 VTS 映射 `vtube.json` 与 `vtsZipChecked` 已生成），但实际导入体验请以 VTS 为准。
5. **上传图片的后处理**：`clean_alpha.py` 只处理「透明底 + 淡雾化光晕」，不做抠图/去背景；上传非透明底图片会把背景一并建模（脚本会警告）。建议上传透明底 PNG（约 1024×1536、角色占满画面）。
6. **表情切换有淡入过渡**：原生 exp3 按模型自带的 0.17s 淡入 / 0.24s 淡出；扩展心情层按 ~200ms 指数平滑权重混合；无头 SwiftShader 下帧率约 5 fps，E2E 用轮询等待参数签名命中（≤3s），真实 GPU 浏览器 60 fps 更顺滑。Idle 动作自带约 ±9°~16° 的头部/身体轻摆，关闭鼠标跟随后不会完全静止。扩展心情是运行时参数组合，不是模型文件里的 exp3：换装到任何同套 30 参数模型都生效；原模型没有眉毛/独立下颌参数，负面心情只能做到「可分辨的最接近效果」。
7. **无 LLM / TTS**：本原型没有接入 DeepSeek 或任何付费 API；点击互动是明确标注的「预设台词」。此前的 `../live2d-yan` 应用已有 DeepSeek 对话 + TTS 口型，可按需再接。
8. **模型与角色来源**：妍是方妍的原创 OC（c12 生成）；3 套换装与星野 Nova 由 gen-image（GPT Image 2.5 sunburst 桥）生成，然后用 LumiMotion 本地草稿通道建模。Live2D Cubism Core 5-r.4 属于 Live2D 许可允许再分发的文件。商用/直播前请自行确认 Live2D 与 VTube Studio 的条款。
9. **与 Sumus 的关系**：仅受其产品概念启发做独立模仿原型，无任何 Sumus 资产或代码；页面与 README 均明确声明。
10. 截图在无头 SwiftShader 下产生，颜色/字体渲染与真实 GPU 浏览器可能有细微差别。

---

## 10. 本次交付清单与清理

- 源码/站点：`src/`、`public/`（5 个模型 + 5 个 ZIP + 5 张 showcase + Cubism Core）、`server/`、`api/`、`pipeline/`（脚本 + 4 份成功日志/任务产物 + raw/clean 立绘）、`e2e/`（4 个脚本 + 4 份 PASS 报告）、`docs/`（10+ 张截图 + 原始立绘拼图）、`README.md`。
- 已清理：`.env.local`、`pipeline/.lumi-home`（180 MB）、`pipeline/build`（82 MB 中间导出）、本地测试产生的 `oc-*` 模型/ZIP、`docs/raw-*`、`server.log/pid`；`node_modules/`、`dist/`、`.vercel/`、`.env*` 已加入 `.gitignore` / `.vercelignore`，部署包不含 token 或密钥。
- 验证状态：本地与线上主 E2E、线上演示创建 E2E、本地真实创建 E2E **全部 PASS**；线上 <https://yan-live2d-ai.vercel.app> 可直接访问。

> 致敬 Sumus「Live2D AI」的产品概念，独立设计与实现 · 织梦 DreamWeave · 2026-12-17 · by 妍（方妍的 AI 小伙伴）
