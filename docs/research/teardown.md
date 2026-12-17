# Sumus Live2D AI（sumus.ai/zh/tools/live2d-ai）拆解报告

- 拆解时间：2026-12-17（UTC）
- 方法：只读抓取（curl / dig / openssl）+ 无头 Chromium（playwright-core，未登录、未注册、未付费、未绕过登录）+ 对公开分享页与其内嵌 artifact 的源码级分析。
- 所有证据保存在本目录：`raw/`（HTML、JS chunks、artifact、日志）、`shots/`（截图）。

---

## 0. 结论速览（先看这个）

1. **① 托管：不是 Vercel，也不是 Cloudflare 托管。** 主站自托管在 **AWS 新加坡**：`sumus.ai` / `www.sumus.ai` → ALB `moclaw-fleet-prod-436415930.ap-southeast-1.elb.amazonaws.com`（`3.0.113.108`、`52.74.177.109`，AS16509，端口 80 返回 `Server: awselb/2.0`，TLS 证书为 Amazon ACM 签发）；后端是自建 **Next.js 16.3.3（App Router/Turbopack）** 服务。静态媒体 `assets.sumus.im` 走 **CloudFront + S3**；用户上传/分享文件走 **S3 `maxgent-fleet-uploads`（ap-southeast-1，5 分钟预签名 URL）**。Cloudflare 只负责 DNS、邮件 MX（Cloudflare Email Routing）和 PostHog 反代域名 `e.sumus.im`（CNAME 到 ProxyHog），**没有走 Cloudflare 代理/CDN**（无 `cf-ray`，`/cdn-cgi/trace` 404）。
2. **② 实现路线：它不是一套真正的 Live2D 生成引擎，而是 Sumus 通用「AI 队友」产品上的一个营销工具页 + 提示词入口。** 页面的「免费做我的 / 试试这个提示词」把一段 prompt 存进 localStorage/sessionStorage，跳到登录页；登录后进入 `/app/launch` 与所选 AI（文案主推 **GPT-6.3 Astra**，图像用 **Nano Banana 3** 等）对话。AI 在云端沙箱里生成的是一个 **自包含单文件 HTML 互动页（generative UI artifact）**，在分享页里通过 `<iframe sandbox="allow-scripts" srcdoc=...>` + 严格 CSP 懒加载渲染。
3. **③ 公开样例 `Silk & Shade` 已经完整扒到并跑起来了（4.8 MB 单 HTML）：** 里面**没有 Cubism / Live2D SDK / pixi / three.js**，而是**手写 WebGL2 + Canvas2D + DOM UI**：
   - 2 个角色 × 9 个预渲染角度（front/q3/side/bq3/back/stride/p_behind/p_wave/p_hip），每角度 body（1024×1536 整身图）、tails（1024×640 头发）、acc（配饰）等分层，共 96 张分层图 + 18 张脸部/头像贴图（闭眼、嘴型、眼白、mask、misc、q3 版）+ 2 张场景背景，全部 base64 内联；
   - 顶点着色器按区域做头部转动/呼吸/双马尾链式物理/光环浮动/翅膀扇动/尾巴摆动/挥手/重心摆动；片元着色器做眨眼、开心眼、嘴型、腮红、视线偏移、以及**程序化丝袜**（17 种袜型 + Gloss/Sheer/Tint 滑块 + 穿脱动画 + 光泽/膝盖高光）+ 三套场景打光；
   - 「转头」是 8 方向**预渲染角度离散切换** + 短暂 squash/skew 过渡，不是连续网格/Live2D 参数驱动；「换装」是**着色器生成图案/颜色**（腿部和膨胀遮罩图 `leg.png`/`dil.png` 是脚本算出来的 UV/距离场图，不是画师图层），不是换贴图骨骼。
4. **导出 `.moc3` / `.model3.json` / `.cmo3` 到 VTube Studio：目前只有营销文案与 FAQ/JSON-LD 声明，公开页面、客户端 bundle、公开 demo、GitHub 仓库都没有任何实现或导出文件证据——判为「未证实/高度存疑」。** 实际公开产物是 HTML 而不是 Live2D 文件；不排除登录后在云端沙箱里另有脚本/工具做导出（我们无法注册验证），但 `.cmo3`（Cubism 可编辑工程）尤其不像能自动稳定生成。
5. **④ 可模仿方案（详见第 5 节）：** 建议两条腿：
   - **纯前端静态 demo（1–2 天）**：复用我们现有 `yan-live2d`（aituber-onair + pixi-live2d-display + Cubism Core 5-r.4）和 `yan_live2d_model.zip`，做一个真 Live2D 互动页（鼠标跟随/表情/换装/分享），Vercel 部署；或复刻 Sumus 式单文件 WebGL2 模板（外链/压缩后 <2MB）。
   - **带 AI 生成管线 MVP（1–2 周）**：不要每次让模型从零写 15 万行 JS；把 Silk & Shade 的套路抽象成**固定运行时模板 + manifest**，管线 = 角色生图（gen-image/gpt-image-2.5）→ 拆层/补画/多角度 → Python/Node 算遮罩与锚点 → 模板注入 → 存储 + 分享页（iframe sandbox + CSP）→ 可选 LumiMotion-Atelier 出真 `.moc3` 作为「网页可玩 + VTube Studio 可导入」的差异点。前端/分享页放 **Vercel**（已有），大资产放 **Cloudflare R2/S3**，生成 worker 放 **root 服务器**（能调 gen-image 桥）；不建议一开始学 Sumus 自建 AWS ALB。

---

## 1. 托管、域名与技术栈（事实）

### 1.1 DNS / 网络 / 证书（可复现）

| 检查项 | 结果 | 证据 |
|---|---|---|
| NS | `anastasia.ns.cloudflare.com` / `jake.ns.cloudflare.com`（Cloudflare DNS，仅解析） | `dig +short sumus.ai NS` |
| `sumus.ai` A | `3.0.113.108`、`52.74.177.109`（新加坡，AS16509 Amazon） | `dig +short sumus.ai A`；`ipinfo.io` 显示 `ec2-*.ap-southeast-1.compute.amazonaws.com` |
| `www.sumus.ai` | **CNAME `moclaw-fleet-prod-436415930.ap-southeast-1.elb.amazonaws.com`**，解析到**同一对 IP** | `dig +short www.sumus.ai` |
| HTTP :80 | `HTTP/1.1 301`，`Server: awselb/2.0`，`Location: https://sumus.ai:443/` | `curl -I http://sumus.ai/`；`raw/headers_full.txt` |
| HTTPS 证书 | CN `sumus.ai`，SAN `sumus.ai, *.sumus.ai`；issuer `Amazon RSA 2048 S24`（ACM） | `openssl s_client ... \| openssl x509` |
| 响应头（无代理特征） | 无 `cf-ray`、无 `x-vercel-*`、无 `server: Vercel`；有 HSTS/CSP/X-Frame-Options | `raw/headers_full.txt` |
| `/_vercel/insights/script.js`、`/cdn-cgi/trace` | 均返回 Next.js 404（说明既非 Vercel 也未经 Cloudflare 代理） | 见 `raw/` 抓取记录与复现命令 |
| `assets.sumus.im` | CNAME `d12a2bhgofd1ph.cloudfront.net` → **CloudFront**；源站响应 `server: AmazonS3`、`x-amz-server-side-encryption: AES256`、`x-cache: Hit/Miss from cloudfront`、`x-amz-cf-pop: HKG54-P2`；证书 Amazon RSA 2048 M04 | `dig +short assets.sumus.im`；`curl -I https://assets.sumus.im/media/...webp` |
| 上传/分享资产 | `/api/public/shares/<slug>/assets/asset_1` **302** 到 `https://s3.ap-southeast-1.amazonaws.com/maxgent-fleet-uploads/shares/<uuid>/assets/asset_1.jpg?X-Amz-Expires=300&X-Amz-Credential=AKIAWOHN7QDP2GA5445I%2F...`（预签名 GET，5 分钟） | `curl -D - -o /dev/null .../asset_1` |
| 互动 artifact 文件 | `/api/public/shares/silk-and-shade/assets/asset_5?mode=interactive` 直接由应用返回 `content-type: text/plain`，`x-request-id`，`cache-control: private, no-cache, must-revalidate`，带 ETag（不跳 S3） | `raw/asset5_headers.txt` 同法抓取 |
| `e.sumus.im` | CNAME `84429e4adee53cf12b63.cf-prod-us-proxy.proxyhog.com`（ProxyHog，PostHog 托管反代）；浏览器加载 `/array/phc_CMEvt.../config.js`、`/static/1.434.0/posthog-recorder.js`、`surveys.js` | `dig`；`raw/browser-log.json` |
| 邮件 | MX `route1/2/3.mx.cloudflare.net`（Cloudflare Email Routing）；TXT 有 Zoho 验证与 SPF `zohomail.com`/`cloudflare` | `dig TXT/MX` |

**判断与边界：**
- **确认**：入口是 AWS ALB（`awselb/2.0` + `www` CNAME 到 ELB 主机名 + 同 IP + ACM 证书），后端是自建 Next.js 服务；资产与上传在 AWS S3/CloudFront；Cloudflare 只是 DNS/邮件/PostHog 反代。
- **推断（不可从外部确认）**：ALB 后面是 EC2、ECS/Fargate 还是 EKS 容器无法确定；`moclaw-fleet-prod` 像是内部项目/环境名（fleet = 多 agent 实例？），但只是名字。PTR 显示 `ec2-*` 是 AWS 地址段命名习惯，不能据此断定一定跑在 EC2 实例上。

### 1.2 前端 / 后端 / 第三方（从 bundle 与网络请求确认）

| 层 | 发现 | 证据 |
|---|---|---|
| 前端框架 | **Next.js 16.3.3 App Router**（Turbopack 产物 `/_next/static/chunks/*`；RSC flight `self.__next_f`；`vary: rsc,next-router-state-tree...`；middleware 改写 locale：`/zh/tools/live2d-ai` → `x-middleware-rewrite: /zh-CN/tools/live2d-ai`，`/en` 同理） | `raw/headers_full.txt`；signin/share chunks 中 `_sentryNextJsVersion="16.3.3"` |
| UI/样式 | Tailwind 风格 class、lucide 图标、Base UI/Radix 一类组件、`next/font` 自托管 woff2（`/_next/static/media/*.woff2`） | `raw/page_clean.html`、chunks |
| 认证 | **Better Auth**：`/api/auth/ok` → `{"ok":true}`；`/api/auth/get-session` → `null`；客户端 bundle 出现 `better-auth`、`authClient.emailOtp.sendVerificationOtp`；登录页支持 **Google / Apple / 邮箱 6 位验证码 OTP / 邀请码（选填）** | `raw/signin_follow.html`、`raw/signin_chunks/*` |
| 支付 | **Stripe**：`/api/billing/webhooks/stripe`（GET 405）、`/api/app/billing/checkouts/<id>`、套餐 `pro_20` / `pro_40` / `pro_200`、年付/优惠券/客户门户接口 | `raw/signin_chunks/*`、`raw/page_clean.html` 购买链接 |
| 成员/空间/后台 | `/app/w/:workspaceId/...`、`/app/chat`、`/app/launch`、`/app/agent-marketplace`、`/app/pricing`、`/app/admin/*`（users、credits、subscriptions、model-rates、tokens 等）、API `/api/app/me`、`/api/app/workspaces`、`/api/app/files/...`、`/api/app/sessions/...`、`/api/app/billing/...`、`/api/open/v1/files/...`、`/api/storage/file/...`、`/api/public/shares/:slug/assets/:id` | `raw/signin_chunks/*` 路由与 API_KEYS 字符串 |
| 可观测/分析 | **PostHog**（project key `phc_CMEvtVbVqrWs7XVzadadahUghxtWqBYjV2EemwvMmKd4`，JS 1.434.0，含 session replay/surveys，域名经 `e.sumus.im` 反代）、**GA4** `G-Z7L3P4GF32`、**Google Ads** `AW-18459526918`、**Microsoft Clarity** `ykqlnbgxdn`、**Sentry**（`o4510782128062464.ingest.us.sentry.io`，project `4512123525070848`，`sentry.javascript.nextjs/10.75.0`，release `aebc50c9bb88aa8ca6c647c4ed7d137b621425c8`） | `raw/browser-log.json`、`raw/chunks/*` |
| 未使用的常见 BaaS | 在下载的所有 bundle/HTML 中 **0 次**出现 Supabase / Clerk / Auth0 / Convex / Neon / Drizzle；无 `@ai-sdk` 字样；`firebase`/`prisma` 仅零散库字符串（无对应 endpoint/SDK） | grep 统计见 `raw/` |

- 页面营销文案称 Sumus 2026 年成立于新加坡（`/zh/about`），GitHub 组织 `sumus-im` 存在但 **公开仓库 0 个**（`api.github.com/orgs/sumus-im/repos` 返回 `[]`）。
- 页面响应头里的 `cache-control: public, max-age=0, s-maxage=60, stale-while-revalidate=300` 是 Next.js ISR/revalidate 60s 的结果，**不是 Vercel 独有证据**（自建 Next 同样可产生）；关键反证是 ALB/ACM/AWS IP/无 Vercel 头。

---

## 2. Live2D AI 页面到底是什么（事实 + 实测）

### 2.1 落地页结构
- URL：`https://sumus.ai/zh/tools/live2d-ai`（带 utm 同样 200）；canonical 指向自身；hreflang 有 en/zh/zh-HK/ja/ko/es/pt/th。
- 页面高约 **9,357 px**（1440 宽），**0 个 `<canvas>`**——首屏的 Live2D/视频只是图片和 `<video>`（mp4，poster 在 `assets.sumus.im/media/`），没有网页可交互模型。
- 首屏是一个 **prompt 输入框**（预填「把这个角色做成可交互、能换装的 Live2D 风格页面。拆成图层，加上眨眼、头发物理和跟着鼠标转头。」）+ 附件按钮 + 「免费做我的」按钮 + 5 个快捷标签。
- 快捷标签对应的完整 prompt（从 RSC 数据原样提取）：
  - **换装衣柜**：「我就是那种在换装界面待两个小时、然后忘了玩游戏的人 😭\n\n能不能只做这一部分？给我最喜欢的两个 ZZZ 角色 Aria 和 Cissia 做一个小小的 Live2D 风格衣柜。我想换丝袜，看看她们动起来是什么样。」
  - **让我的 OC 活起来**：「把这个角色做成可交互、能换装的 Live2D 风格页面。拆成图层，加上眨眼、头发物理和跟着鼠标转头。」
  - **虚拟女友**：「给我做一个 Live2D 女友界面。」
  - **虚拟男友**：「做一个穿深色西装的 Live2D 风格虚拟男友：有心情、着装切换、动作、跟着鼠标转头，还有好感度条。」
  - **AI 模型变女仆**：「把 DeepSeek 做成一个可爱的 Live2D 风格鲸鱼女仆：服装按钮（女仆装、睡衣、毛衣）、心情、眨眼，旁边还漂着一只小鲸鱼。」
- 带附件的空输入模板：「把附件里的角色做成可交互的 Live2D 风格网页：拆成图层，加上眨眼、头发物理、跟着鼠标转头，再给 3 套能切换的衣服。」
- 4 张「试试这个提示词」卡片与首屏一致；「玩 Silk & Shade」链接到 `/share/silk-and-shade`。
- 页面多处是营销对比（「不用 Cubism、不用绑骨骼」「导出真正的 .moc3/.model3.json/.cmo3 到 VTube Studio」「GPT-6.3 Astra / Claude Opus 5.5 / Nano Banana 3」「免费 1,000 积分」等）。

### 2.2 点击与实际跳转（无头浏览器实测）
- 点击 **「免费做我的」**（或任意「试试这个提示词」）：
  1. 生成一个 UUID `handoff`，把 `{id, prompt, createdAt, widgetKey, pagePath, fileCount, submitMode}` 同时写入 **sessionStorage 和 localStorage**，key 为 `sumus:landing-handoff:<uuid>`；prompt 末尾追加 `\n\n来自：https://sumus.ai/zh/tools/live2d-ai (详见页面用法与指南)`。
  2. 跳转 `/app/sign-in?handoff=<uuid>&callbackUrl=%2Fapp%2Flaunch%3Fhandoff%3D<uuid>`。
  3. 未登录时 `/app/launch` 也 307 到 `/app/sign-in?callbackUrl=%2Fapp%2Flaunch`。
  4. 登录页只有 Google / Apple / 邮箱 OTP / 邀请码；**不登录无法进入生成流程**（我们按要求停在这里，没有注册/发验证码）。
- 公开可玩的部分只有分享页 `/share/silk-and-shade`：**不需要登录**，可以直接玩（见 2.3）。
- 相关截图：`shots/01-landing-hero.png`（首屏）、`shots/01b-landing-full.png`（整页）、`shots/02-after-cta-click.png`（跳登录页）、`shots/04-share-page.png`（分享页对话）、`shots/14-share-scrolled-bottom.png`（预览加载中）、`shots/16-share-B-outfit.png`（切换角色+袜型）、`shots/19-share-headfollow.png`（Spin 后侧身）、`shots/21-share-wave.png`（背面+染色）。

### 2.3 分享页 `/share/silk-and-shade` 的机制（源码 + 网络）
- 服务端渲染一段「Recreated conversation with a fictional creator」的 6 条对话（含 `assets` 元数据：`asset_1` 封面 jpg、`asset_4` 头像 webp、`asset_5` **`Silk-and-Shade.html`，`contentType: text/html`，`size: 4,805,672`，`kind: file`，`interactive: true`**）。
- 对话里的消息带 generative UI spec：`{"type":"html","artifact":"asset_5","height":700,"title":"SILK & SHADE"}`。
- 前端渲染器（`raw/share_chunks/chunks__3ugmp29w3v2yz.js`）逻辑：
  - 用 `IntersectionObserver(rootMargin: "300px")` 懒加载 artifact 文本：`fetch(url, {redirect:"error"})`，校验 `content-type` 以 `text/plain` 开头后 `res.text()`；
  - 构造 `srcdoc`：前置 `<meta charset>` + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'">` + 一段 postMessage 高度同步脚本，再把 artifact HTML 拼进去；
  - 渲染为 `<iframe sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc=...>`，外层是 `<dialog open>` 预览框（可放大全屏、按宽度缩放），支持 `sumusUiHeight` / `sumusUiDraft` postMessage。
- 分享资产 API：`asset_1`、`asset_4` 302 到 S3 预签名 URL；`asset_5` 直接返回 `text/plain`（4,805,672 bytes，ETag，`cache-control: private, no-cache, must-revalidate`）。
- `/share/silk-and-shade/embed` 也存在（同内容、`X-Frame-Options: SAMEORIGIN`、`CSP frame-ancestors 'self'`），用于站内嵌入。
- 页面 `robots: noindex, nofollow, noarchive`，`x-robots-tag` 同样限制分享页收录。

---

## 3. 公开 artifact `Silk & Shade` 源码级拆解

文件：`raw/silk-and-shade.artifact.html`（4,805,672 bytes），方便阅读的版本：`raw/silk-script-0.js`（16.7 KB，着色器）、`raw/silk-script-1.js`（158 KB，去掉 base64 后的逻辑）。

### 3.1 体量与素材构成
- 4.6 MB（占文件 96%）是 base64 内联的 data URI：
  - 118 个图片 data URI：**72 个 WebP（2.53 MB）+ 44 个 PNG（0.74 MB）+ 2 个 JPEG（0.01 MB，场景缩略图）**；另有 1 个内联 `QS` 字体 woff2（~20 KB）。
  - 其中 `SRC` 分层图 **96 张**：角色 A/B 各 9 个角度视图，每视图 5–6 层：
    - `body` 1024×1536（**整身立绘，含脸和光腿**）
    - `tails` 1024×640（双马尾/头发后层，做物理）
    - `acc` 1024×1536（光环/翅膀/尾巴等配饰）
    - `accf` 440×880（配饰前景/遮罩，部分角度有）
    - `leg` 440×880（**脚本生成的腿部 UV 编码图**：R=覆盖度、G=沿腿参数、B=宽度）
    - `dil` 440×880（**膨胀/距离场遮罩**，做袜口卷边堆叠）
  - `FACE` 贴图 18 张：每个角色 `closed`（闭眼）、`mouth`（嘴型）、`white`（眼白）、`mask`（五官遮罩）、`misc`（腮红/细节 mask）、`q3closed/q3mask/q3misc`（3/4 侧脸版）+ 2 张头像。
  - 2 张场景 JPEG（场景切换按钮缩略图）+ 2 张房间背景 WebP（Afternoon/Night 场景底图）。
- `METAS`（JSON）是**离线算好的几何数据**：每个角度视图含 `LT/LB`（腿顶/腿底）、`spans`（约 284 行腿部轮廓区间，用于命中检测/遮罩生成）、`sil`（128 行全身轮廓）、`tails`/`head` 包围盒、`acc`（翅膀 pivot/bbox、尾巴 bbox）、`chain`（左右各 6 个头发链节点）、`gar`、`dx`。
- 角色设定数据 `CH`：A = Mimi（Devil Idol，21 岁），B = Neps（Snake Agent，23 岁），含开场白、各部位点击台词、姿势台词、动作台词。

### 3.2 渲染与交互实现（事实）
**没有 Live2D 引擎。** 去掉 base64 后的脚本里 `cubism / moc3 / model3 / cmo3 / pixi / three.js / live2d` 关键字 **0 次命中**（原始 HTML 里偶发命中是 base64 随机字符）。完整实现是：

- **WebGL2 主渲染器**（`#cv`）：
  - 顶点着色器（`silk-script-0.js` 的 `VS`）：
    - 网格 `grid()` 生成 1024×1536 的 body/acc 网格、1024×640 的 tails 网格；
    - 以颈部 `(512, 292+neck)` 为中心做头部旋转 + 平移，用椭圆/高度 smoothstep 作为权重（不是骨骼权重）；
    - 呼吸/上下浮动、发丝用左右各 6 点的 `chain()` 数组做形变（物理由 JS `stepPhys` 以 120Hz 积分驱动，`stepPhys(dt)` 见脚本）；
    - 配饰：光环 bbox 上下浮动、两只翅膀按 pivot 扇动、尾巴按 bbox 摆动；
    - 挥手：对 `uLayer<0.5` 的身体层按手部区域做旋转；
    - 行走/重心：`uMv` 控制胯部摆动、抬升、前倾；`uXf` 控制转向时的 squash、skew、镜像翻转、水平偏移。
  - 片元着色器（`FS`）：
    - 脸部：从 `mask` 取权重混合 `closed`（闭眼）、`white`（眼白）、`mouth`、`misc`（腮红）；`uGaze` 偏移虹膜采样位置实现视线跟随；`uFace = (eyeOpen, happy, mouth, blush)`；
    - 丝袜：`fabric()` 程序化生成 plain / fishnet / diamond / stripes / star / heart / gradient / rib 八类纹理；顶部袜口支持 knit / lace / snow / frill / rib；`leg` 贴图解码 `cov,t,wid` 做圆柱映射；有 denier 透度、cylindrical shading、gloss 高光、膝盖高光、穿脱卷边（`uRoll`）和闪光；
    - 配饰光晕：对 `acc` 做 12 方向模糊采样生成光环 glow；
    - 场景打光：Afternoon（暖色窗光）、Night（夜色+补光）、Studio（紫色轮廓光）；背景是另一个全屏 WebGL 程序（`BGVS/BGFS`）：房间贴图 + 程序化阳光光束、夜灯呼吸、星空 fbm 等；
    - 还有 garter 贴图叠加（`uGar`）。
- **2D Canvas**（`#fx`）：绘制爱心、星点、粒子（`drawHeart`、`burstHearts`、`edgeSparkles` 等）。
- **DOM UI**：角色切换、Legwear 面板（17 种：5 Tights + 6 Thigh-highs + 4 Patterns + 2 Socks，含搜索分类/收藏）、Gloss/Sheer/Tint 三个滑块、Take off / Random、场景切换、暂停/重置/聚焦腿/截图/隐藏 UI、Turn L/R/Spin、Wave/Twirl/Pose/Look at me、对话气泡、好感度条（Friendly→Warm→Close→Besties→Smitt…）。
- **转向与姿势（关键）**：
  - `VIEWK=['front','q3','side','bq3','back','bq3','side','q3']`，8 个 45° 方向；`dir>4` 时镜像翻转（`flip`）；
  - 切换角度的过渡是 `stepDir` 里约 0.24s 的 squash/skew 动画（`uXf`），不是连续变形；
  - 另外 3 个预渲染姿势：`p_behind`（手背后）、`p_wave`（挥手姿势）、`p_hip`（叉腰）；`stride` 是行走帧。
- **状态/玩法**：点击地板行走（walkTo）、拖拽转头、滚轮缩放、拖动袜子穿脱、鼠标视差、点击头部/脸颊/尾巴/身体触发不同台词和好感度；`localStorage` 键 `silk3_cst`（服装/穿着状态，暗示第 3 版）、`silk_tt_fav`（收藏）。
- **加载提示**写着 `LOADING · TANG IS GETTING READY`（标题 `SILK & SHADE — Legwear Closet`），说明这个 artifact 是迭代改出来的成品（`silk3_cst`）。

### 3.3 它可能是怎么生成的（证据 vs 推断）

**证据：**
- 提示词与文案：页面写「选 GPT-6.3 Astra，点发送。Live2D AI 会拆图层、给脸绑定动作」；FAQ 写「Nano Banana 3 能把一张插画拆成干净的图层…把这些交给 Live2D AI」；`/zh/models/nano-banana-3` 页面示例明确写「一张立绘，拆出 Live2D 图层 / 把动漫少女拆成头发、脸、服装和耳机图层」「被挡住的地方会补全」。
- 分享页对话是「Recreated conversation with a fictional creator」：用户要 ZZZ 角色衣柜 → Sumus 给出可玩衣柜；用户追加「pink frills / star prints」→ Sumus 回答已加入 Pink Frill、Star Print 和另外 15 种样式，并把图案和角色图分离，可以拖 Tint/Gloss。artifact 里的 17 种丝袜、程序化图案、Tint/Gloss 滑块与这段对话一一对应。
- Sumus 应用是通用 AI 队友群聊产品：客户端有 `computers/...` API、`runtime_cloud: "Cloud sandbox"`、「每位 AI 队友有自己的电脑」等文案；生成物是通用 generative UI 的 `html artifact` 类型（可来自 `uploads/.../ui-<64hex>.html` 或 share 的 `asset_N`）。
- artifact 是**高度定制的手写代码**（158 KB JS，分节注释、专用 shader、专用数据结构 `METAS/SRC/FACE/CH/ST`），不是某个 Live2D 工具的统一输出；不同角色/玩法可以完全不同。

**推断：**
- 实际生成链大概率是 **agentic 工作流**：用户 prompt → 负责编码的 agent（默认 GPT-6.3 Astra，可换 Claude 等）在云端沙箱里工作：
  1. 调用图像生成/编辑模型（Nano Banana 3 或 GPT-Image 等）生成角色立绘、多角度图、配饰/头发/脸部 overlay，必要时对遮挡部位补画（inpaint）；
  2. 跑 Python/Node 脚本做后处理：抠 alpha、对齐画布、按 alpha 生成 `METAS`（轮廓/腿 spans/包围盒/发链点）、生成 `leg.png` 的 UV 编码和 `dil.png` 距离场、缩放压缩成 WebP/PNG、base64 内联；
  3. 由 coding agent 写/改单文件 HTML（WebGL2 + Canvas2D + DOM UI），把素材和参数内联；
  4. 用户继续对话追加需求（新衣服/心情/动作），agent 直接改代码和素材（如 `silk3_cst` 体现的第 3 版迭代）；
  5. 完成后保存为 workspace 里的 `ui-<hash>.html` 文件，渲染在沙箱 iframe；分享时导出成 share asset，用 `/share/<slug>` 展示。
- 这套路线不产出真正的 Live2D 模型；它把「Live2D 风格」理解为**分层立绘 + 程序化形变/表情 + 网页交互**。所以演示效果取决于模型写代码/生成素材的能力，而不是 Cubism 绑定。
- **无法确认**：实际调用的图像模型（可能是 Nano Banana 3，也可能是 GPT-Image/其他；artifact 无任何生成元数据/水印头）；用户上传图片时的具体拆层流程；生成一次消耗的积分/成本。

---

## 4. 营销宣称 vs 公开证据对照

| 宣称（页面/FAQ） | 公开证据 | 判断 |
|---|---|---|
| 一张图或一句话 → 会眨眼/转头/换装的角色 | 落地页 prompt + 登录后 `/app/launch` + 公开 share 样例；生成需登录 | **基本证实**（流程存在；未登录无法实测生成） |
| 不用 Cubism、不用绑骨骼，浏览器直接玩 | 公开 artifact 无 Cubism/Live2D SDK，纯手写 WebGL2；9 角度预渲染 + shader 形变 | **证实** |
| 拆成头发/眼睛/眉毛/嘴/衣服/配饰，遮挡补画 | artifact 有 body/tails/acc 分层和脸部 overlay（闭眼/嘴/眼白/mask/misc）；但 body 是整身一张（含脸、衣服、腿），并非完整 6 层角色绑定；demo 未展示 PSD 上传 | **部分证实**（拆层能力对，但粒度/方式与文案有差距） |
| 眨眼/转头/呼吸/头发物理 | artifact shader + `stepPhys` 完整实现；实测正常 | **证实**（程序化，非 Live2D 参数/物理文件） |
| 加表情/心情（开心/调皮/嘟嘴/害羞）、动作（点头/挥手/飞吻） | demo 有 happy/shy/blush/嘴型/闭眼、Wave/Twirl/Pose/Look at me；**未见点头/飞吻**；其他角色只在视频里 | **部分证实**（公开 demo 仅覆盖一部分） |
| 眼睛/嘴唇/腮红滑块 | demo 滑块是 Gloss / Sheer / Tint（丝袜光泽/厚度/染色），不是眼唇滑块；腮红只有表情状态 | **未在公开 demo 证实** |
| 换衣服/换发型，说一句就行 | demo 只有丝袜 17 款（程序化合成）+ 染色/光泽/厚度；没有换上衣/发型；视频里其他 demo 展示服装按钮，无法交互验证 | **部分证实**（换装存在但范围窄） |
| 导出 `.moc3` + `.model3.json` + 可编辑 `.cmo3` 到 VTube Studio | 仅出现在营销文案、FAQ、JSON-LD；landing/app/share 所有 JS 无 `moc3/cmo3/model3.json` 相关实现或下载入口；公开 demo 输出是 HTML；GitHub 无仓库 | **未证实 / 高度存疑**（VRM 同理，只见到文案与视频） |
| 免费 1,000 积分；Pro $20/$40/$200/月，年付省 2 个月；Business $2,000/$5,000/月 | `/zh/pricing` 页面、购买跳转 `/app/sign-in?callbackUrl=/app/pricing?...`、Stripe 接口 | **文案证实**（未注册验证实际扣费/积分） |
| 模型：GPT-6.3 Astra、Claude Opus 5.5、Nano Banana 3 等 | 页面文案、`/zh/models/*` 页面、模型选择组件 | **作为产品文案证实**；实际 Live2D 生成用了哪个未验证 |
| 示例角色（Midnight Muse、DeepSeek 鲸鱼女仆、Mr. Midnight 等） | 全部是 `assets.sumus.im/media/videos/*.mp4` + poster 图片；仅 Silk & Shade 有公开 `/share` 可玩 | **证实为营销视频**，非可交互 demo |

---

## 5. 给我们「模仿着做」的可执行建议

### 5.1 先分清两种产品形态（不要混着许愿）

| | 形态 A：Sumus 式 AI 单文件互动页 | 形态 B：真 Live2D 模型 |
|---|---|---|
| 产物 | 单个 HTML（内联/外链贴图 + WebGL2/Canvas 运行时） | `.moc3` + `.model3.json` + 贴图（+ motions/physics3.json） |
| 能力 | 眨眼、转头、头发物理、表情、程序化换装、场景/对话/小游戏，玩法自由 | 真 Cubism 模型，可进 VTube Studio / 面捕，动作物理规范 |
| 优点 | 不依赖 Cubism、效果可很炫、网页直接玩、可分享 | 符合 Live2D 生态、可直播、可复用我们现有 yan-live2d |
| 缺点 | 每个角色生成成本高、体积大、非标准资产 | 生成/绑定质量受 LumiMotion-Atelier 限制；换装/新动作要重新出模型或做贴图变体 |
| 证据 | 已完全拆解（Silk & Shade） | Sumus 未证实；我们自己已有 LumiMotion-Atelier 路线 |

**建议：静态 demo 先做形态 B（最快、真材实料）；AI 生成 MVP 做形态 A（话题性强、易传播）；对外可把两者串起来：「AI 生成互动页 + 一键导出真 .moc3」。**

### 5.2 档位 1：纯前端静态 demo（1–2 天，零后端，推荐先上线）

**方案 1A：复用 yan-live2d（真 Live2D，最省力）**
- 在现有 `https://yan-live2d.vercel.app` 加一个新页面（或直接改造）：
  - 继续用 `aituber-onair` + `pixi-live2d-display` + Cubism Core 5-r.4，加载 `workspace/live2d-yan/output/yan_live2d_model.zip` 里的 `.moc3/.model3.json` 贴图；
  - 交互：鼠标跟随（`model.focus(x, y)`）、眨眼/呼吸/物理（模型自带）、表情/动作按钮（motions/expressions）、点击台词、截图/录屏；
  - 换装：先用 2–3 套「贴图变体」或两个 `model3.json` 切换（如果 LumiMotion-Atelier 输出支持换贴图/部件）；发型同理先做不同模型切换；
  - 把 Sumus 的 UI 语言抄过来：场景卡片、右侧/底部动作条、Share 按钮、OG 图；
  - 生成 2–3 个示例角色（用 `gen-image` 出立绘 → LumiMotion-Atelier 出模型）做成画廊。
- 部署：直接 Vercel（已有项目/账号）；静态资源走 Vercel CDN；如需大文件/视频，放 Cloudflare R2（绑自定义域）。
- 优点：真 Live2D 文件、可进 VTube Studio、几乎零成本；缺点：玩法不如 Sumus 单文件自由。

**方案 1B：复刻 Sumus 式单文件 WebGL2 demo（Sumus 的「网页味」）**
- 做一个可复用的轻量运行时 `live2d-lite`（建议 TypeScript 写成单文件构建，~30–50 KB）：
  - 支持 1 个角色、3–5 个预渲染角度（front / q3 / side / back，可选 1 个 pose）；
  - 分层：body（整身）、hair/tails、acc、face overlay（closed/mouth/blush/mask）；
  - 顶点/片元着色器照 Silk & Shade 思路简化：头部区域旋转+平移、呼吸、发链物理、视线偏移、闭眼/嘴型/腮红、1–2 套程序化换装（如袜色/花纹、发色、衣服染色）；
  - 用脚本从 body 的 alpha 生成 `sil`/spans/head bbox/chain 点（可参考其 `METAS` 字段）；
  - 素材压到 512–768 宽 WebP，整体 <1.5–2 MB；外链图片优先，减少 base64 膨胀。
- 先做一个预烘焙 demo（用我们自己的角色立绘 + 脚本生成 layer/角度），静态托管到 Vercel 或 Cloudflare Pages；单 HTML 也可直接当文件发出去。
- 这一步的价值：把「运行时」打磨好，档位 2 的 AI 管线只负责产素材 + manifest，不依赖模型每次现写 WebGL。

### 5.3 档位 2：带 AI 生成管线 MVP（1–2 周）

**目标流程（最小闭环）：**
```
输入（Telegram/Pots/网页：一句话或上传图）
  → Cordis worker 管线
  → 1) 生成立绘（gen-image / gpt-image-2.5，可带参考图）
  → 2) 拆分/补画：头发/尾巴/配饰/脸部 overlay + 可选 2–3 个角度
  → 3) Python/Node 后处理：抠图对齐、算 mask/UV/锚点/发链、压 WebP
  → 4) 生成 manifest.json（LLM 只填参数/台词/配色/换装样式）
  → 5) 注入固定 runtime 模板 → 单 HTML artifact
  → 6) 存 R2/S3 + SQLite/D1 记录 → 生成分享页 /share/<slug>（对话 + iframe sandbox + OG 图）
  → 7) 可选：同一立绘跑 LumiMotion-Atelier 出 .moc3，打包下载
```

**每一步怎么做（结合现有资产）：**
1. **入口与编排**：做成 Cordis 插件流水线（也方便挂成 Pots/Telegram 命令 `/live2d`）：
   - `live2d-intake`：收文字/图片，存任务记录、限流；
   - `live2d-gen`：调 `gen-image` 桥（旧服 `38.175.202.122`，`gpt-image-2.5-sunburst`，异步 QUEUED + `--wait`；透明背景/1024×1024 示例已有）；
   - `live2d-post`：Python（PIL/numpy/opencv）或 Node（sharp）做抠图、对齐、轮廓/发链/腿遮罩计算、WebP 压缩；
   - `live2d-build`：固定 WebGL2/Canvas 运行时模板 + manifest → 产出单 HTML；
   - `live2d-export`：调 LumiMotion-Atelier 生成 `.moc3/.model3.json/.zip`，做基础校验（pixi 无头加载、模型可解析）；
   - `live2d-publish`：上传 R2/S3、建 share slug、Playwright 截 OG 图。
2. **素材生成策略（省钱/稳定优先）**：
   - 不要一上来做 2 角色 × 9 角度 × 6 层 = 96 张图。第一版：**1 角色 + 1–3 角度（front/q3/back）+ body/tails/acc + face overlay（closed/mouth/blush mask）= 约 6–10 张图**；
   - 角色一致性：以第一张立绘为 reference 用 `gen-image -r ref.png` 生成角度图/拆层补画；如一致性差，退回「单正面 + shader 转头/视线偏移」方案（也能做出跟随鼠标的 Live2D 感）；
   - 被遮挡补画：直接向图像模型下「拆成透明 PNG 部件，被挡住的区域补全，保持同一角色/同一姿势/纯色背景便于抠图」的提示词（可参考 Sumus 的 Nano Banana 3 页面示例）；
   - 脸部 overlay 用原图裁剪 + 图像编辑（闭眼、张嘴、去掉腮红/眼白分离）而不是整张重画。
3. **运行时与 manifest（不建议让 LLM 每次写 15 万行）**：
   - 模板自带渲染/物理/表情/换装/UI；manifest 包含：角色名/配色/台词、各角度贴图路径、锚点（头/腿/发链/配饰 bbox）、换装项（类型/颜色/花纹/贴图）、动作列表、场景；
   - LLM 可选地输出 manifest 的个性化部分（例如「给这个角色加 17 种袜子」「加喜欢/害羞表情」「加 3 套衣服」），由模板做确定性渲染；
   - 如果确实要「任意玩法」，允许 agent 生成额外 JS 片段并放进 sandbox，但默认走模板。
4. **与 LumiMotion-Atelier / pixi-live2d-display 结合**：
   - 同一角色立绘同时进两条线：
     - Web 互动页走自研模板（快、稳、可换装）；
     - 真 Live2D 走 LumiMotion-Atelier → `.moc3/.model3.json` → 用现有 `aituber-onair` + `pixi-live2d-display`（Cubism Core 5-r.4）加载，并打包 zip 下载；
   - 分享页可提供「网页预览」与「下载 .moc3」两个按钮；不要承诺 `.cmo3`（除非验证 LumiMotion-Atelier 真能产出可编辑工程）。
   - 对话/语音直接用现有 DeepSeek chat + TTS（aituber-onair）即可，不必接 Sumus 这种多模型 agent 平台。
5. **分享页与安全（直接抄 Sumus 的好设计）**：
   - artifact 存对象存储；页面 fetch `text/plain` → 放进 `<iframe sandbox="allow-scripts" srcdoc=...>`，前置 CSP：
     `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'`；
   - `referrerPolicy="no-referrer"`，`robots noindex` 分享页可选；artifact 体积限制（如 ≤8MB），超时/超限直接拒绝；
   - 懒加载（IntersectionObserver）避免分享页首屏加载 5MB；OG 图单独生成（不依赖加载 artifact）。
6. **积分/付费（可选后置）**：
   - 先免费 + 每用户/每天限额；记录每次图像调用；需要收费时最简单是 Stripe Checkout + credits 表（不必先做完整订阅）；
   - 参考 Sumus 文案：Free 1,000 积分一次性、Pro $20/3,000 分（这些只是营销定价，我们按实际成本定）。

### 5.4 部署选型：Vercel vs Cloudflare vs AWS/自托管

| 方案 | 适合 | 成本/限制 | 建议 |
|---|---|---|---|
| **Vercel** | Next.js 前端、营销页、分享页、现有 `yan-live2d` 已在 Vercel | Hobby 免费；带宽 100GB/月量级；Functions 不适合长时生成；Vercel 上大文件/图片优化有费用；中国大陆访问不稳定 | **MVP 前端首选**（零运维、部署已有流程） |
| **Cloudflare Pages + R2 (+ D1/Queues)** | 静态前端镜像、大资产存储、分享 artifact、队列/Worker | R2 存储便宜且**无出口流量费**；Pages 单文件 25MB 限制（artifact 目前 4.8MB 没问题）；Worker CPU/内存限制；Next.js 全栈需适配 | **推荐做资产层**：R2 存贴图/artifact/视频，绑 `assets` 自定义域；以后前端可迁 Pages |
| **AWS 新加坡自托管（Sumus 路线）** | 正式商业站、需要完全控制、面向东南亚低延迟 | ALB + ECS/EC2 + S3 + CloudFront，最低也要几十~上百美元/月 + 运维/证书/监控 | 目前**过度设计**，除非要商业化独立站；要学就学它的 S3+CloudFront 拆分 |
| **本机 Nginx + 隧道** | 生成 worker、内部 demo、大文件 | 零额外成本；公网稳定性/带宽取决于服务器；HTTPS/域名用 Cloudflare Tunnel 或现有反代 | **生成 worker 放这里**（能调 gen-image 桥、Python/Playwright）；页面不直接暴露本机 |

**推荐组合（落地最小）：**
- 前端 + `/share/[slug]`：**Vercel**（Next.js，复用现有 `yan-live2d` 项目/域名）；
- 大资产（artifact HTML、贴图、视频、zip）：**Cloudflare R2**（或 Vercel Blob 起步，量大再迁 R2）；
- 生成 worker：**root 服务器**（Python/Node/Playwright + gen-image 桥），通过内部 API/队列领取任务、把结果写 R2；
- 若未来面向中国大陆：加国内可达的 CDN/对象存储，或把前端放香港/新加坡自建节点（不要只依赖 Vercel）。

### 5.5 成本 / 体积 / 体验经验（来自拆解）
- Sumus 一个 artifact 4.8MB，96% 是 base64 贴图；它靠懒加载 iframe 规避首屏卡顿。我们若外链 WebP/AVIF + 只做 3 角度，可压到 **0.5–1.5MB**，加载快很多。
- 它每个角色约 100+ 张分层图（2 角色 × 9 角度 × 5–6 层）+ 18 张脸部贴图；生成成本/时间都不低。MVP 控制在 **1 角色 / 3 角度 / ≤10 张图**，先把体验跑通。
- 「转头跟鼠标」不一定需要 9 个角度：单正面 + shader 头部旋转 + 视线偏移 + 头发链物理就能有明显 Live2D 感；角度图只在用户拖拽/Spin 时切换，可后置。
- 复用固定运行时是稳压关键：Silk & Shade 之所以 158KB 专属 JS，是 agent 现写；我们若固定模板，单页运行时 30–50KB，manifest 几 KB，剩下都是图。
- 安全模型值得直接抄：沙箱 iframe + 严格 CSP + no-referrer + 体积/超时限制，防止 AI 生成 HTML 里外链/窃取 cookie/跳转。

---

## 6. 证据索引（本目录）

### 抓取文件
- `raw/page_clean.html`：Live2D 工具页原始 HTML（352 KB）
- `raw/headers_full.txt`：工具页响应头
- `raw/chunks/`：工具页引用的 46 个 `_next` JS/CSS/font 文件（2.7 MB）
- `raw/share.html`、`raw/share_headers.txt`：`/share/silk-and-shade` 服务端 HTML 与响应头
- `raw/share_chunks/`：分享页引用的 56 个 JS/CSS 文件（5.1 MB）
- `raw/silk-and-shade.artifact.html`：**核心证据**，公开可玩的 4.8MB 单文件 HTML artifact
- `raw/silk-script-0.js`（16.7 KB，shader）、`raw/silk-script-1.js`（158 KB，剥离 base64 的逻辑）、`raw/silk-orig-script-0/1.js`（原样脚本）
- `raw/artifact_images/`：从 artifact 中解出的 A/B 正面各层图片（body/tails/leg/dil/acc/accf）
- `raw/signin_follow.html`、`raw/signin_chunks/`：`/app/sign-in` 页面与其 30 个 JS chunks（1.9 MB，含 app 路由与 API 名）
- `raw/zh_docs.out`、`raw/zh_pricing.out`、`raw/zh_tools_vtuber-maker.out`、`raw/zh_models_nano-banana-3.out`、`raw/zh_about.out`、`raw/sitemap.xml.out`、`raw/robots.txt.out`、`raw/embed.html`
- `raw/browser-log.json`：无头浏览器 landing / prompt / share / signin / launch 的请求、响应、console 记录
- `raw/share-browser-log.json`、`raw/share-browser-log2.json`：分享页滚动/交互记录
- 抓取/测试脚本：`browse.mjs`、`shot_share.mjs`、`shot_share2.mjs`、`storage_probe.mjs`

### 截图
- `shots/01-landing-hero.png`：工具页首屏（prompt 框 + 4 张卡片 + 模型图标）
- `shots/01b-landing-full.png`：工具页整页
- `shots/02-after-cta-click.png`：点「免费做我的」后跳转的登录页（Google/Apple/邮箱 OTP）
- `shots/04-share-page.png`：`/share/silk-and-shade` 对话页
- `shots/14-share-scrolled-bottom.png`：滚动到 artifact 位置、预览加载中
- `shots/15-share-charB.png`：初始角色 Mimi + Legwear 面板
- `shots/16-share-B-outfit.png`：切到 Neps + 选择 Black Thigh-highs（换装生效）
- `shots/17-share-spin-mid.png`、`shots/18-share-spin-done.png`：Spin 转向（预渲染角度切换）
- `shots/19-share-headfollow.png`：鼠标移动后侧身/跟随
- `shots/20-share-tint.png`：Tint 滑块染色（程序化着色器换色）
- `shots/21-share-wave.png`：动作/染色后的画面

### 复现命令（关键几条）
```bash
# 托管判定
dig +short sumus.ai A; dig +short www.sumus.ai; dig +short assets.sumus.im
curl -sS -D - -o /dev/null http://sumus.ai/ | head -15
echo | openssl s_client -connect sumus.ai:443 -servername sumus.ai 2>/dev/null | openssl x509 -noout -subject -issuer -ext subjectAltName
curl -sSI https://assets.sumus.im/media/live2d-ai-hero-1-zzz-closet.webp
# 分享页 artifact
curl -sS 'https://sumus.ai/api/public/shares/silk-and-shade/assets/asset_5?mode=interactive' -o silk.html
# 登录页与前端的 Better Auth / Stripe / 路由证据
curl -sS 'https://sumus.ai/api/auth/ok'; curl -sS 'https://sumus.ai/api/auth/get-session'
curl -sS 'https://sumus.ai/app/sign-in' -L -o signin.html
# 无头浏览器复测
node browse.mjs && node shot_share2.mjs
```

---

## 7. 未解 / 待验证（如需继续深挖）
1. 登录后的真实生成流程：`/app/launch` 如何把 handoff prompt 变成 chat、默认 agent/模型、积分扣除、生成耗时与文件下载入口（需注册账号，本次按要求未做）。
2. `.moc3/.model3.json/.cmo3/VRM` 导出是否真实存在：需要登录体验或找到公开下载样例；`cmo3` 尤其可疑。
3. 图像生成实际用的模型与提示词（artifact 无元数据；文案说 Nano Banana 3）。
4. ALB 后面的具体计算平台（ECS/EKS/EC2）与数据库/队列（外部不可见）。
5. 是否还有未公开索引的 `/share/<slug>`（只发现 `silk-and-shade`；sitemap 不含 share，分享页全部 `noindex`）。
6. 其他宣称功能（换发型、眼唇滑块、点头/飞吻、VRM 导出）是否在别的 artifact 中存在（目前只看到视频）。
