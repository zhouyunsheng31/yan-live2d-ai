# Sumus「Silk & Shade」源码级逆向报告 & 「织梦 DreamWeave」落地建议

- 日期：2026-12-17（UTC）
- 对象：Sumus 公开分享页 `/share/silk-and-shade` 内嵌的 4.8 MB 单文件互动 artifact（`SILK & SHADE — Legwear Closet`）
- 证据目录：`/root/.pots/bots/xiaoguo/workspace/sumus-research/`
  - **完整可运行副本**：`artifact-full.html`（4,805,672 bytes，SHA-256 `c83f3a84dbfaede2341f4d108199dec55e47eea5c4411b1c3b19aacc14be488a`，与 `raw/silk-and-shade.artifact.html` 完全一致；来源 `https://sumus.ai/api/public/shares/silk-and-shade/assets/asset_5?mode=interactive`，c18 抓取）
  - 可读化脚本：`raw/silk-script-0.js`（GLSL 着色器，335 行 / 16.7 KB）、`raw/silk-script-1.js`（去掉 base64 的逻辑，567 行 / 158 KB，其中第 7 行 `METAS` 占 102.8 KB，其余逻辑仅 ~54.8 KB）
  - 图片：`raw/artifact_images/`（A/B 正面解出的 11 张分层图）、`teardown.md`（c18 的上层产品/托管拆解）
  - 本次验证：`verify-artifact.mjs`（无头 Chromium 打开 `artifact-full.html`、读取 `window.__silk`、点选袜型/转头并截图）、`shots/22-artifact-full-verified.png`、`shots/23-artifact-full-after.png`
- 方法：纯只读分析；静态阅读全部 HTML/CSS/JS/GLSL，对 METAS/图片做像素级抽样，解析 `leg.png`/`dil.png`/脸部 mask 通道，无头运行 artifact 验证（`file://` 离线打开，0 console error，0 外链，0 fetch/XHR），并在本机 3180 的「织梦」工作台只读查询了现网模型参数范围。

---

## 0. 结论速览（先看这个）

1. **它不是 Live2D，也不是“固定模板”**：是一份**为这一对角色手写/由 coding agent 迭代出来的定制单文件**：`WebGL2（角色 + 背景）+ Canvas2D（粒子）+ 静态 DOM/CSS`，无任何框架、无 Cubism/pixi/three、无 manifest 驱动；所有角色/袜型/几何数据（`CH/ST/METAS/SRC/FACE`）硬编码在 JS 里。`window.__silk` 调试接口、`silk3_cst`（第 3 版存档键）、加载文案 `TANG IS GETTING READY`（旧角色名残留）都说明它是经过多轮迭代的产物。
2. **“换装”= 片元着色器程序化生成，而不是换贴图**：17 种袜型全部是同一 shader 的 uniform 参数（底色/花纹色/厚度/顶部类型/花纹类型/光泽），**切换时不重建管线、不换图**；`leg.png` 是 440×880 的 **R=覆盖度、G=沿腿横向 0→255、B=腿宽** 编码图，`dil.png` 是 **腿外约 10px 的距离场**（用于卷边鼓包）；“穿/脱”是 1.15–1.2 s 的 `uRoll` 卷边动画（边缘 y、鼓包高度、透明、闪光 + 粒子），切换袜型还要先脱 1.2 s + gap 0.14 s + 穿 1.15 s。除丝袜外**没有**其他服装/发型切换（`acc` 光环/翅膀/蛇尾是固定层）。
3. **表情 = 贴图 mask 合成，不是骨骼参数**：18 张脸部图是“整块 240×160（front）/300×200（q3）RGB 贴图 + RGB 通道 mask”（`mask` R=虹膜/G=眼部/B=闭眼；`misc` R=嘴/G=腮红/B=眨眼高光）。片元着色器用 `smoothstep((0.8-eyeOpen)/0.65, happy)` 混闭眼贴图、用虹膜 mask 偏移采样取“眼白→虹膜”、嘴用 `misc.r`×嘴开度、腮红用 `misc.g`×腮红强度 + 斜线高光。**只有 front / p_* 有完整五官替换，q3 只有眨眼+腮红，side/bq3/back/stride 完全没有脸部 overlay**（五官已画进 body）。表情状态机：6 个预设 + 指数平滑 `k=1-exp(-dt*9)`（时间常数 ~111 ms）+ 自动回正 1.8 s；眨眼间隔 2.2–5.4 s 随机、18% 连眨（间隔 0.12 s）、单次 0.17 s。
4. **“跟着鼠标转头”其实不转头**：鼠标只映射到**头部轻微旋转 ±0.035 rad（≈±2°）、头平移 ±4px、视线采样偏移 ±4.5px/±2.6px**，且只在 front/p_* 视图生效（指数平滑 8/s）。真正的“转头”是 **8 个 45° 预渲染角度离散切换 + 水平镜像**，过渡 0.24 s：旧图 x 轴压扁到 0.83 + 新图从 0.83 展开，同时上身 skew ±20px（按高度加权）、双向 alpha 交叉淡入淡出 + 发链冲量 + 小跳；拖拽每 58px（手机 46px）走一档，按钮/S​pin/Twirl 走队列。另有 3 个姿势图（手背后/挥手/叉腰）和行走帧 `stride`，挥手是顶点着色器旋转手部区域 ±0.16 rad。
5. **物理是 JS 弹簧链 + 顶点着色器变形**：左右发链各 6 节点，**120 Hz 子步**半隐式欧拉；`k=(62-6i)*stiff`（A=1 / B=0.72）、阻尼 `4.2*sqrt(stiff)`、待机正弦波、横向加速度拖曳 `-acc*0.9*(i/5)`；偏移钳制 ±90px，顶点着色器按 y 分 5 段 smoothstep 插值加到 tails 层。配饰（光环上下浮、翅膀绕 pivot 扇 ±0.07 rad、尾巴摆动）同样在 VS 里按 bbox 加权；光环在 FS 里做 12 方向×两级半径模糊发光（仅角色 A）。
6. **性能真相：它其实很“重”**：4.8 MB 里 96% 是 base64（4.63 MB，118 张图 + 1 个字体，全部内联、无懒加载）；**每个角色切换时一次性解码并上传全部 9 个角度的全部层**（A 51 张 / B 45 张，估算单角色纹理含 mipmap 约 230 MB 显存，切换峰值 >450 MB），17 个袜型缩略图是启动时用同一 shader 渲到 176×176 FBO 再转 JPEG dataURL。帧循环 `rAF`，`dt` 上限 0.05 s；暂停只冻结模拟，相机/视差/渲染仍在跑；无空闲降帧/ 不可见暂停。
7. **给「织梦」最高性价比的借鉴**：我们做的是真 Cubism + pixi-live2d-display，**不能照搬它的预渲染/顶点变形路线**；但能直接复用它的**交互与节奏设计**——① 单 PIXI 应用 + 预取 + 白闪/快照/双模型 crossfade 的无缝换装（280 ms 进 / 420 ms 出 + 26–30 颗粒子）；② 表情状态机（目标值 + `k=9/s` 平滑 + 自动回正 + 眨眼保留 + 视线优先级）与 20 个心情参数表；③ 2D 粒子叠加层（爱心/星点，`lighter` 合成）；④ 头部锚点归一化的鼠标跟随；⑤ 分区域点击反应 + 气泡 + 好感度；⑥ 场景光效与 3:2 截图缩略图。详见 §8–§9。

---

## 1. 证据与体量清单

### 1.1 文件结构与体量

| 组成 | 位置 | 大小 | 说明 |
|---|---|---|---|
| HTML + CSS + 静态 DOM | `artifact-full.html` 字符 0–43,544 | ~43.5 KB | 单 `<style>`（15 KB）+ 静态面板/按钮 DOM（6 KB） |
| 着色器脚本 | `raw/silk-script-0.js` | 16.7 KB / 335 行 | `VS`、`FS`、`BGVS`、`BGFS` 4 段 GLSL ES 3.00 |
| 逻辑脚本（含数据） | `raw/silk-script-1.js` 原文件 | 4,745,221 字符 | 其中 base64 约 4.5 MB |
| — `METAS` 几何 JSON | `raw/silk-script-1.js:7` | 102,833 字符 | 每角色 10 个视图（9 角度 + face）的轮廓/腿 spans/发链/bbox/眼睛坐标 |
| — 逻辑代码 | `raw/silk-script-1.js` 其余行 | ~54.8 KB / 566 行 | 无混淆、带英文分节注释，可直接读 |
| base64 资源 | 全文件 | 4,629,348 字符（~96.3%） | 118 张图 + 1 个 woff2 字体（`QS`，~16.7 KB 原始） |

**图片资源明细（从 artifact 解析 + 解包核对）：**

| 组 | 数量 | 格式 | 原始字节 | 说明 |
|---|---|---|---|---|
| `SRC` 分层图 | 96（A 51 + B 45） | 60 WebP + 36 PNG | 2,959,794 | 每角色 9 视图（front/q3/side/bq3/back/stride/p_behind/p_wave/p_hip）：body 1024×1536、acc 1024×1536、tails 1024×640、leg 440×880、dil 440×880（PNG）、部分视图有 accf 440×880 |
| `FACE` 脸部/头像 | 18 | 10 WebP + 8 PNG | 194,095 | 每角色 closed/mouth/white（240×160 WebP RGB）、mask/misc（240×160 PNG RGB）= 5 张；q3closed 300×200、q3mask/q3misc 300×200 = 3 张；头像 A/B 96×96 WebP |
| 房间背景 | 2 | WebP 1920×1080 RGB | 273,422 | Afternoon（day）与 Night 两张房间图；Studio 是纯程序化 |
| 场景按钮缩略图 | 2 | JPEG 180×101 | 11,137 | `showPanel('light')` 里内联 |
| **合计** | 118 图 + 1 字体 | — | 图 3,438,448 + 字体 16,725 | 无重复（118 张图哈希各不相同）；**零外链 URL、零 fetch/XHR/WebSocket** |

### 1.2 无头运行验证（`verify-artifact.mjs`）

- `file://.../artifact-full.html` 直接打开可运行，无 console error / pageerror，`window.__silk` 暴露全部内部对象（`W/ST/UI/CAM/F/HD/V/MV/IDL/ACT/ACC/SW/CH/switchChar/pick/...`，明显是开发期给自动化测试用的钩子）。
- 无头 Chromium + SwiftShader（软件 GL）下从导航到 `__silk` 就绪约 **8.9 s**，`requestAnimationFrame` ~1 fps（软件渲染结果，**不代表真机 GPU**；真机主要开销是解码 50 张 dataURI 图 + 上传 mipmap）。初始截图见 `shots/22-artifact-full-verified.png`。
- 首次加载即显示 17 个程序化袜型缩略图（`#grid .sw` 17 个，img 为 `data:image/jpeg`），面板 tabs `All 17 / Tights 5 / Thigh-highs 6 / Socks 2 / Patterns 4 / ♥ Favorites 0`，开场 0.7 s 后气泡显示 `Hehe~ caught you looking! I'm Mimi — dress my legs up cute!`。

---

## 2. 整体渲染管线（源码级）

### 2.1 三层结构与初始化

- **WebGL2 主画布 `#cv`**（`webgl2, {premultipliedAlpha:true, alpha:false, antialias:true, preserveDrawingBuffer:false}`），CSS `position:fixed; inset:0`，`DPR=min(devicePixelRatio,2)`，`cv.width=VW*DPR`。负责：全屏背景（`PB` 程序）+ 角色所有层（`P` 程序）。
- **2D 画布 `#fx`**（同尺寸，`pointer-events:none`）：粒子/爱心/星点，`globalCompositeOperation='lighter'`（星）/`source-over`（爱心）。
- **DOM UI**：静态 HTML（面板、按钮、气泡、toast、加载遮罩），JS 只负责换内容/切 class；CSS 用 `backdrop-filter: blur(14px) saturate(1.3)` 玻璃拟态与过渡。
- 启动顺序（`raw/silk-script-1.js:528+` boot 段）：`layout() → camHome(true) → loadChar('A')`（Promise.all 解码 A 的 51 张贴图 + 8 张脸图）→ `applyChar('A')` → 顺序加载 day/night 房间图（各 1920×1080）→ `renderSwatches()`（17 张缩略图）→ `buildTabs/buildGrid/applyStyleUI` → 挂 `body.day` → `requestAnimationFrame` 起循环 → 0.7 s 后播开场白并 `setFace('happy',1.6)`。

### 2.2 GL 程序、网格、纹理

| 项 | 值 |
|---|---|
| 程序 | `P = prog(VS, FS)`、`PB = prog(BGVS, BGFS)`，启动时编译一次 |
| 网格 | `mBody = grid(0,0,1024,1536, 32,64)`（4,096 三角形 / 12,288 索引）；`mTail = grid(100,0,924,640, 32,30)`（1,920 三角形）；`mAcc = grid(-40,-60,1064,1536, 46,64)`（5,888 三角形）；背景一个全屏 `TRIANGLE_STRIP` 四边形 |
| 属性 | 只有 `in vec2 aP`（顶点位置 = 原始美术坐标 0..1024 / 0..1536） |
| 混合 | `gl.enable(BLEND); gl.blendFunc(ONE, ONE_MINUS_SRC_ALPHA)`（预乘 alpha）；着色器输出 `o = vec4(col*alpha, alpha)` |
| 纹理上传 `tex(src, premul)` | `new Image()` → `texImage2D(RGBA)` → `UNPACK_PREMULTIPLY_ALPHA_WEBGL`（除 leg/dil 外都预乘）→ `generateMipmap` → `MIN_FILTER=LINEAR_MIPMAP_LINEAR`、`MAG=LINEAR`、`WRAP=CLAMP_TO_EDGE` |
| 纹理单元 | 0 `uTex`（当前层/body）、1 `uGar`（accf 或 leg）、2 `uClosed`、3 `uMouth`、4 `uWhite`、5 `uMask`、6 `uMisc`、7 `uLeg`、8 `uDil`、9 `uRoom`(BG)、10 临时上传、11 FBO 缩略图 |
| 顶点/片元坐标 | `sc = uCtr + (q - uCam.xy) * uCam.z; gl_Position = (sc.x/uView.x*2-1, 1 - sc.y/uView.y*2)`；`uView` 是 CSS 像素视口；`vP` 是原始美术坐标、`vQ` 是形变后美术坐标（场景打光用 `vQ.x` 算屏幕方向光） |

**绘制顺序（`drawChar`，`raw/silk-script-1.js:304–350`）**：

```
if accOn && !ac.back: accPass(ac.halo ? 2 : 0)   // 配饰在身后（非 back 视图）
layer 0: body（1 次 draw，含脸部 overlay、丝袜、场景 relight 全在 FS）
layer 1: tails（1 次 draw，uTL/uTR 发链偏移在 VS）
if accOn && ac.back: accPass(ac.halo ? 2 : 0)   // back 视图（bq3/back）配饰在身前
if accOn && ac.halo: accPass(1)                  // 光环发光（仅 halo 裁剪区，FS 专走 glow 分支）
```

`accPass(sel)`：`sel=0` 全部配饰，`sel=1` 仅 halo（`ih` 区域内裁剪/外裁掉），`sel=2` 非 halo。`accOn = tails && t.acc && !window.__noacc`（`window.__noacc` 是调试开关）。`accFront=!!ac.back`（META 里 `back:true` 的 bq3/back 视图）。

- 单帧绘制调用：背景 1 + 角色最多 5 = 6 次（转向时新旧两个视图各画一次 → 最多 11 次）；三角形数极少（角色 <1.8 万），**瓶颈在片元与纹理采样**（背景全屏 fbm/星空、角色 FS 每像素采样最多 9 张纹理 + 程序化丝袜 + 12 向 halo 模糊 + 邻域 alpha 边缘光）。
- 贴图显存估算（按 RGBA8 + mipmap ×4/3）：单角色 body 9×6.29MB→75.5MB、acc 同→75.5MB、tails 9×2.62MB→31.5MB、leg+dil 18×1.55MB→37.2MB、accf 6×1.55MB→12.4MB，合计 **~232 MB/角色**；`switchChar` 在释放旧角色前先加载新角色 → **峰值 ~460 MB**。这是它“4.8MB 文件、开场近 9 秒（软件 GL）”的根源，**不建议学**。

### 2.3 背景程序（`BGFS`，`raw/silk-script-0.js:277–335`）

- 背景由单独全屏着色器 `PB` 绘制，`uSw>0` 时是给缩略图用的纯渐变；正常模式按 `UI.scene` 分三套：
  - **0 Afternoon**：把 day 房间图按 `uRect` 贴到全屏（*设备像素*坐标：`px=(vU.x,1-vU.y)*uRes; ru=(px-uRect.xy)/uRect.zw`）；叠加从左上窗外的 **fbm 阳光光束**（`n(vec2(an*26,T*.08))*n(vec2(an*9+3,T*.05))`，随 `uTime` 缓慢漂移）+ 暖色高光 + 椭圆地面阴影 + 暗角。
  - **1 Night**：night 房间图 + **18 颗仙女灯**（硬编码 `FLP` 18×3：x,y,seed，逐灯 twinkle `sin(uTime*(1.3+seed*2)+seed*30)`，`exp(-d²*9000)` 光晕 + 大范围 `exp(-d²*700)`）+ 台灯呼吸 `sin(uTime*.7)` + 地面阴影。
  - **2 Studio**：纯程序化紫色星云：两层 fbm 混合 `uC0/uC1/uC2`（`{.09,.03,.20}`, `{.55,.20,.78}`, `{.95,.55,1.}`）+ 地平线雾 + **3 层不同密度星点**（`h(id)>.86`，随机闪烁）+ 脚底椭圆光晕/阴影 + 暗角。
- `roomRect()` 计算房间图在屏幕上的矩形：覆盖视口、脚底对齐、随相机缩放 `pz=1+max(0,z/fitZ-1)*.04`（拉近时背景只轻微放大）和相机/鼠标视差偏移；`uPar` 同时喂给 Studio 星云形成视差。
- 背景先画（`gl.bindFramebuffer(null)` + `viewport` 后调用 `drawBg`），角色画在其上。

### 2.4 角色片元着色器的场景 relight（`FS:255–273`）

按 `uScene` 在角色 FS 内做轻量打光（不是 bloom 后处理）：

- 用当前层 alpha 做 **屏幕空间边缘光**：`ld = uFlip ? +1 : -1`（镜像时翻转光向）；`ea = texture(uTex, uv + vec2(ld*5/1024, -3/1536)).a; rim = clamp(bodyA - ea, 0, 1)`（采样左/右上 5px、上 3px 的 alpha，差值为轮廓）。
- `sx = clamp((vQ.x-200)/700, 0, 1)`（形变后坐标，光源在左/右）。
- **Afternoon**：`col *= vec3(1.05,.985,.93)*(1.04-.09*sx)`；`col += vec3(1,.80,.55)*rim*.32`；下半身略偏紫 `mix(..., .25*smoothstep(900,1400,vP.y))`。
- **Night**：`col *= vec3(.80,.77,.93)*(.96+.06*sx)`；反向 rim 橙 `texture(uv + (-ld*7/1024,-3/1536))` 差 × `vec3(1,.72,.45)*.40` + 正向蓝 rim `(.55,.6,1)*.18`。
- **Studio**：`mix(col, col*(.96,.93,1.04), .5)` + 紫 rim `(.75,.55,1)*.25`。
- 末尾 `col = mix(col, (1,.93,1), uFx.y*.85)`（白闪，换角色用）；`o = vec4(col*bodyA, bodyA)*uAlpha`。`uSd.z`=曝光（Lighting 面板 0.6–1.3）在 relight 前 `col*=uSd.z`（halo 分支单独处理）。

### 2.5 帧循环、暂停与资源策略

- `frame(now)`（`raw/silk-script-1.js:509–527`）：`dt=min(.05,(now-last)/1000)`。
  - `if(!paused)`：`T+=dt`；更新 `HD`（kick 弹簧、呼吸 `br=sin(T*1.7)`、bob）、`HD.rot/dx/dy` 正弦+视线+害羞、`MV.sway`、`stepView/stepWalk/stepIdle/stepAct/stepPhys/stepRoll/stepFace/stepAcc`。
  - **暂停后**视差 `PAR`、相机 `CAM`、`render()`、`stepFx(dt)`、气泡定位仍执行（所以暂停时还能拖视角/看粒子，但角色静止）。
  - 相机阻尼 `k=1-exp(-dt*7)`；视差 `k=1-exp(-dt*3)`（鼠标 NDC → `PAR.x→-mouseN.x*10`、`PAR.y→-mouseN.y*6`）。
- 没有 `visibilitychange` 暂停、没有离屏/不可见降帧、没有分块懒加载；`document.hidden` 只在 `stepIdle` 里阻止新 idle 动作。
- **加载/懒策略**：
  - 角色 A：启动时全量加载 51 张 SRC + 8 张脸图（`loadChar` 里对 `VK` 9 个视图 × 各层 `Promise.all`），再加载 2 张房间背景；**不是按视角懒加载**。
  - 角色 B：第一次 `switchChar('B')` 时才解码/上传 45 张（同时旧 A 纹理仍在显存里），随后 `freeTex()` 删除 A 全部纹理（`gl.deleteTexture`），峰值双份。
  - 袜型缩略图：`renderSwatches()`（`raw/silk-script-1.js:364–377`）用 176×176 FBO 把同一 `P` 程序（`fr.sw=1`，平涂渐变背景 `uSw=1`，按袜型 zoom 到 905/930/1235 美术 y）渲 17 次 → `readPixels` → 翻行写 ImageData → `canvas.toDataURL('image/jpeg',.86)`；之后再 `deleteFramebuffer/deleteTexture`。
  - 截图：`bShot` 在 click 处理器中先同步 `render()` 再 `cv.toDataURL('image/png')`（因为 `preserveDrawingBuffer:false`，必须同一 task 内取）；只含 WebGL 画布（不含 `#fx` 粒子和 DOM UI）。
  - 所有 UI 状态持久化只用两个 localStorage 键：`silk_tt_fav`（收藏袜型索引数组）、`silk3_cst`（每角色 `{cur,worn}`）。

---

## 3. 换装（丝袜）逆向

### 3.1 数据表 `ST`（17 种）与常量

`raw/silk-script-1.js:39–61`：

```js
// pt: 0 plain 1 fishnet 2 diamond 3 stripes 4 star 5 heart 6 gradient 7 rib | bt: 0 none 1 knit 2 lace 3 snow 4 frill 5 rib
const PH=700,TH=842,OK=880,CREW=1188,ANK=1322;
const ST=[
 {n:'Classic Black Sheer', c:'Tights',      a:[.07,.06,.09], d:.42, top:PH,  bt:0, pt:0, g:40},
 {n:'Nude Sheer',          c:'Tights',      a:[.93,.72,.60], d:.30, top:PH,  bt:0, pt:0, g:46},
 {n:'White Sheer',         c:'Tights',      a:[.98,.97,1.0], d:.48, top:PH,  bt:0, pt:0, g:34},
 {n:'Glossy Black',        c:'Tights',      a:[.10,.08,.12], d:.62, top:PH,  bt:0, pt:0, g:92},
 {n:'Lavender Gradient',   c:'Tights',      a:[.86,.78,1.0], b:[.38,.16,.62], d:.38, top:PH, bt:0, pt:6, g:44},
 {n:'Black Thigh-highs',   c:'Thigh-highs', a:[.10,.09,.12], d:.97, top:TH,  bt:1, pt:0, g:14},
 {n:'White Thigh-highs',   c:'Thigh-highs', a:[.97,.96,.99], d:.96, top:TH,  bt:1, pt:0, g:12},
 {n:'Striped',             c:'Thigh-highs', a:[1.0,.62,.78], b:[.99,.97,.99], d:.97, top:OK, bt:1, pt:3, g:10},
 {n:'Lace-top',            c:'Thigh-highs', a:[.12,.10,.15], d:.72, top:TH,  bt:2, pt:0, g:34},
 {n:'Twin-line',           c:'Thigh-highs', a:[.97,.96,.99], b:[.42,.36,.62], d:.95, top:TH-10, bt:3, pt:0, g:10},
 {n:'Pink Frill',          c:'Thigh-highs', a:[1.0,.80,.88], d:.94, top:OK,  bt:4, pt:0, g:16},
 {n:'Fishnet',             c:'Patterns',    a:[.06,.05,.08], d:.40, top:PH,  bt:0, pt:1, g:30},
 {n:'Diamond Net',         c:'Patterns',    a:[.08,.06,.10], d:.45, top:PH,  bt:0, pt:2, g:30},
 {n:'Star Print',          c:'Patterns',    a:[.13,.12,.30], b:[1.0,.86,.45], d:.55, top:PH, bt:0, pt:4, g:40},
 {n:'Heart Print',         c:'Patterns',    a:[.99,.96,.98], b:[1.0,.42,.62], d:.95, top:TH, bt:1, pt:5, g:12},
 {n:'Ankle Socks',         c:'Socks',       a:[.98,.98,1.0], d:1,   top:ANK, bt:5, pt:7, g:6},
 {n:'Crew Socks',          c:'Socks',       a:[.14,.13,.18], d:1,   top:CREW,bt:5, pt:7, g:8},
];
```

- `a`=主色 RGB，`b`=第二色（无则=a），`d`=厚度/不透明度（0..1），`top`=袜口在“正典腿坐标”的 y（700 腰 / 842 大腿 / 880 过膝 / 1188 中筒 / 1322 脚踝），`bt`=袜口类型，`pt`=花纹类型，`g`=默认光泽。
- 分类计数：Tights 5 / Thigh-highs 6 / Patterns 4 / Socks 2 = 17；前端 CATS 再加 All、Favorites。
- 正典腿坐标：`canon(y,m) = 734 + (y - m.LT) * 643/(m.LB - m.LT)`，`uncanon` 逆变换；`LEG_TOP=742, LEG_BOT=1374`，`effTop = max(s.top, LEG_TOP-2)`（即 `top` 最低 740）。所有视角的 `leg.png` 都映射到这条统一的 734..1377 腿坐标，所以同一袜型在 9 个角度自动对齐。

### 3.2 `leg.png` / `dil.png` 的编码（实测像素 + 源码公式）

对 `raw/artifact_images/A_front_leg.png`（440×880 RGB PNG，裁切自美术坐标 (300,640)–(740,1520) 区域）逐行统计（以正典 y=840 为例：左腿跨度 394–495 / 右腿 542–642）：

| 通道 | 实测规律 | 源码用法（`FS:159–182`） |
|---|---|---|
| **R = 覆盖度 cov** | 腿内约 255，边缘抗锯齿 130–248，腿外 0 | `float cov = lm.r;` 作为丝袜最终 alpha 的乘数 |
| **G = 横向参数 t** | 同一行内从左边缘 ~0 线性增到右边缘 ~255（左腿 1→253，右腿 2→252；两腿各自独立 0→255） | `float s = clamp(t*2.-1., -.995, .995);`（-1 左边缘 → +1 右边缘） |
| **B = 腿宽编码** | `B = 腿宽px / 200 * 255`（实测：行宽 102 → B=130→`wid=102`；宽 70 → 90→70.6；宽 43 → 55→43.1） | `wid = max(lm.b*200., 8.);`（正典行宽 px） |
| 圆柱映射 | — | `ct = sqrt(1-s*s)`（=cos θ）；`xs = asin(s)*wid*.5`（沿圆柱展开的弧长坐标，px）；`aa = max(fwidth(y), fwidth(vP.x))` |
| `dil.png`（L 灰度 440×880） | 腿内 255；腿外线性衰减，约 **9–10 px** 处降到 0（每 px ≈28/255）；实测 a-12px:0 → a-9px:12 → a-6px:89 → a-3px:170 | 卷边鼓包时允许超出腿轮廓绘制：`thr = 1 - .75*bulge*smoothstep(4,14,bh); ba = smoothstep(thr,thr+.12,dl)*step(.02,dl)*inB*uRoll.z*(1-bodyA);` |

辅助几何（`METAS`，均由离线脚本从图算出，artifact 内无生成器）：

| 字段 | 规模（A.front） | 用途 |
|---|---|---|
| `LT`/`LB` | 771 / 1346 | 该视图腿顶/腿底美术 y（9 视图各不相同，用来换算 `canon/uncanon`） |
| `spans` | 284 行 `[y,x0,x1]`（每 4px 一行，一行可有多段） | `legAt(x,y)` 命中检测（±2px、±6px 容差）、`edgeSparkles` 按行撒粒子 |
| `sil` | 128 行 `[x0,x1]`（每 12px 一行，`y/12|0`） | `onBody()` 全身命中、`hitZone` 里 hand 判定（y 640–800 靠外 70px） |
| `head` | `[x0,x1]` | 头/脸颊点击区、`placeBub` 兜底 |
| `tails` | `[x0,y0,x1,y1]`（A.front `[353,676,67,342]`） | 双马尾点击区、命中排除 |
| `eyes` / `mouth`（`face`） | A：`eyes=[[473.6,217.5],[551.0,216.2]]`, `mouth=[519.6,258.0]` | 脸颊点击区、`shy` 倾斜方向等 |
| `acc` | `wings` 2 个 `[pivotX,pivotY,sgn,x0,y0,x1,y1]`（A）；`halo` bbox；`tail` bbox（B）；`back` 布尔 | 顶点变形 pivot/bbox、命中区、绘制顺序 |
| `chain` | L/R 各 6 点 `[x,y]`（A.front y=80..325；B 只给 `R`，L 由 `x→1024-x` 镜像得到）；`chainCfg()` 处理缺失边 | 发链物理目标点 |
| `gar` | 布尔（A 有 6 个视角，B 全无） | 是否叠加 `accf` 吊袜带/腿环贴图 |
| `dx` | -53..1 | **代码中未使用**（生成期残留） |

### 3.3 `fabric()`：8 类程序化花纹（`FS:81–114`）

所有花纹都在 `xs`（腿周向弧长 px）、`y`（正典腿 y）、`s/ct`（圆柱截面）、`aa`（屏幕导数）上计算，返回 `vec4(color, alpha)`；默认 alpha `a = 1 - pow(max(1-d,0), 1/ct)`（**越到腿边缘越不透明**，模拟圆柱厚度/denier）：

| pt | 名称 | 关键参数 / 算法 | alpha/颜色 |
|---|---|---|---|
| 0 | plain | — | 默认 `a`，主色 |
| 1 | fishnet 渔网 | `cell=10.5, lw=1.05`；`A=(x+y)/cell, B=(x-y)/cell`，两族斜线最小距离 `dd`；`net=1-smoothstep(lw-w/2,lw+w/2,dd)`；`mean=2lw/(cell*.7071)`；`far=smoothstep(2.2,5.5,cell/max(aa,1e-3))` 远距离用平均密度抗摩尔纹；`net=mix(mean*1.15,net,far)`；`base=.04` | `a=clamp(max(net*(.75+.25*d/.4), base/ct),0,1)` |
| 2 | diamond 菱形网 | `cell=24, lw=1.9`，`x*=0.62`；交点 `knot=1-smoothstep(2.2,3.4,length(dA,dB))` 加到 net；`base=.10` | 同上 |
| 3 | stripes 条纹 | `yy=y-5*ct`（随腿圆柱微斜），周期 26；`st=smoothstep(.47,.53,abs(fract(yy/26)-.5)*2)` | `c=mix(c,c2,st)`，alpha 默认 |
| 4 | star 星星印花 | `cell=38`；棋盘格 `g=vec2(xs,y)/cell`，奇偶行错位 0.5；每格 id 随机 `r=h2(id)`，中心抖动 ±.125 格；`f.x/=max(ct,.25)`（边缘压缩）；随机旋转 `r*2π`；5 角星 SDF `sd = l/mix(.27,.115,m)-1`；`pa=1-smoothstep(-.04*aa*.2-.03,.03,sd)` | `mix(c,c2,pa)`，`a=max(a,pa*.96)` |
| 5 | heart 爱心印花 | `cell=42`；`heart(f*mix(4.2,5.,r))*.4`（`heart()` 心形 SDF，负值在内部） | 同上 |
| 6 | gradient 渐变 | `g=smoothstep(760,1360,y)` 从主色到第二色；alpha 中 `d` 随 g 增大到 `min(d*2.2,.92)` | 仅 Lavender Gradient 用 |
| 7 | rib 罗纹（袜） | `r=.88+.12*sin(xs*1.15)` | `c*r`，alpha 默认 |

### 3.4 袜口 `bt` 6 类（`FS:183–214`）

袜口是正典 y ∈ `[top, top+bandH]` 的带子（`inTop = 1-smoothstep(top+bandH-.8, top+bandH+.8, y)`；`step(.5,bt)` 控制是否画）：

| bt | 类型 | bandH | 细节 |
|---|---|---|---|
| 0 | 无（连裤袜） | 0 | — |
| 1 | knit | 24 | `rib=.86+.14*sin(xs*1.6)`；底色 `uSa.rgb*(luma>2.2? .96:.85)` |
| 2 | lace 蕾丝 | 40 | 9×9 网格镂空 `hole=1-smoothstep(.18,.28,length(fract(g)-.5))`；下缘正弦扇贝 `sc=top+bandH-4*abs(sin(xs*.35))`；`ba=(1-hole*.85)*(1-smoothstep(sc-1,sc+1,y))`；颜色压暗 `uSa*.7+.02` |
| 3 | snow 双线 | 22 | 在 `top+bandH+12` 与 `+26` 处各画一条 2.2px 高亮线，颜色用第二色 `uSb.rgb`（Twin-line 的白底紫线） |
| 4 | frill 荷叶边 | 20 | **袜口上缘波浪**：`top -= 5*(.5+.5*sin(xs*.9))`；`rib=.92+.08*sin((y-top)*.9)` |
| 5 | rib 罗纹袜口 | 26 | `rib=.8+.2*sin(xs*1.25)` |

### 3.5 着色、高光、光泽、染色、厚度

- **保留原画明暗**：`sh = clamp(luminance(bodyColor)/.885, 0, 1.12)`（用身体/腿的肤色亮度乘到丝袜上，保留膝盖/小腿的体积感与线稿）；`cyl = .80 + .20*ct`（圆柱侧面压暗）；`sc = fc*sh*cyl`。
- **高光**（`uSc.w = UI.gloss*1.3`，`lx = UI.lx ∈ [-1,1]` 高光左右）：
  - 纵向丝光：`spec = exp(-((s-(lx*.55-.25))/.16)^2)*.55`，并在 y 上 `*(.65+.35*sin(y*.02))`（细微断续）；
  - **膝盖高光**：`knee = exp(-((y-993)/24)^2)*exp(-((s-(lx*.4-.12))/.35)^2)*.75`（正典膝位 y≈993）；
  - 闪点：`spark = pow(h2(floor(vP*.5)+floor(T*3)),40)*.6`（随时间跳动的 2px 噪点）；
  - `sp = gloss*(spec*(...)+knee+spark*smoothstep(.5,1,gloss))*smoothstep(.15,.6,ct)`（腿边缘无高光）；
  - `specC = mix(vec3(.85,.82,1), vec3(1), lum) * mix(.85,.45,lum)`（深色丝袜高光偏冷偏暗，浅色偏亮）；`res += specC*sp*A*(fa>.5?1:.7+.6*fa)`。
- **染色 Tint**：`uSd.x`（<0 原色；0..1 色相）→ `hue(h)=clamp(abs(mod(h*6+vec3(0,4,2),6)-3)-1,0,1)`；`l=dot(fc,luma); fc=mix(fc, hc*max(l,.18)*1.75, .6)`（按亮度重着色，60% 混合；卷边处 72%）。UI `sTint` 0–100：<6→Original，否则 `hue=(v-6)/94`，显示 `round(hue*360)°`。
- **厚度 Sheer**：`uSa.a = UI.den==null ? s.d : UI.den`（0..1 直接当 denier opacity 用，不是物理 D 值）；UI `sDen` 显示标签：`d>=.93 ? 'Opaque' : Math.round(5+d*d*110)+'D'`。
- **光泽 Gloss**：`uSc.w = UI.gloss*1.3`（UI 0..1，面板与丝袜共享）。

### 3.6 “无缝”换装：穿脱卷边动画状态机（`raw/silk-script-1.js:135–177, 443–505`）

`W = { cur, worn, R, bh, ba, glow, anim, q, drag }`：`R`=卷边边缘美术 y、`bh`=鼓包高度、`ba`=鼓包 alpha、`glow`=边缘闪光。

- **脱下 `startOff(then)`**：`dur=1.2s`，`from = effTop(s)-2`；`ease(u)=u<.5 ? 2u² : 1-(-2u+2)²/2`；`R = from + (LEG_BOT-6 - from)*ease(u)`；`bh = 20*min(1,u/.12)*(u>.86 ? max(.25,(1-u)/.14) : 1)`（开头快速鼓起，结尾收回）；`ba = min(1,u/.08)*(u>.9 ? max(0,(1-u)/.1) : 1)`；结束后 `worn=false`、`setFace('shy',1.6)`、`say(bare)`、执行回调/队列。
- **穿上 `startOn(i)`**：`dur=1.15s`，`R` 从 `LEG_BOT-4` 移到 `top-BH`；`BH=18`；`bh = 18*(u<.88?1:max(0,(1-u)/.12))*min(1,u/.06+.3)`；`glow = sin(min(1,u)*π)*.9`；每帧 85% 概率 `edgeSparkles(W.R+2, 2)`（按当前 canon y 的 spans 在腿边缘撒星点）；结束后 `setFace('happy',2.2)`、`say(on)`、`burstHearts(5)`、`aff(3)`。
- **切换已穿的袜型（无缝关键）**：`pick(i)` 若当前穿着且 `i!==cur` → `say('Ooh, switching?')` → `startOff(() => W.anim={k:'gap',t:0,dur:.14,next:i})` → `gap` 结束立即 `startOn(next)`；总时长 ≈1.2+0.14+1.15=2.49s。动画期间再点会进 `W.q` 队列（结束后 60 ms 自动 `pick(q)`）。没有直接的“瞬切”；**“无缝”感来自：全程同一 shader/同一腿贴图、旧的卷下去新的从脚踝卷上来、卷边带鼓包+闪光+粒子、不出现资源重载/闪屏**。
- **交互拖拽脱袜**：在腿上按下且 `worn` 且无行走/忙碌 → `ptr.leg=true`；拖动距离 >6px 且 `dy>|dx|*.8` → `strip` 模式：`W.R = clamp(from..LEG_BOT-30, base + (canon(y)-ay)*1.15)`，`bh=min(20,(R-from)*.5+6)`，`ba=min(1,(R-from)/12)`；松手时进度 `prog=(R-from)/(LEG_BOT-from)`：`>0.3` 则从当前进度续播 `off` 动画（`anim.t=min(.7,prog*.85)`），否则 `back` 动画（0.5s 卷回去 + `say('On second thought, I'll keep them~')` + `smile`）。
- **鼓包超出腿轮廓**：`FS:236–247` 用 `dil.png` 在腿外 `1-bodyA` 区域按 `bulge=sin(u*π)` 扩张阈值画布褶；所以卷边看起来是“一圈布料堆在腿上”而不是被腿剪影裁掉。
- **`accf` 吊袜带/腿环**：`if(uFx.w>.5){vec4 gg=texture(uGar,lu); col=mix(res, gg.a>.001?gg.rgb/gg.a:res, gg.a);}`（`uGar` 在 `uLayer=0` 时绑定 `t.accf` 或 `t.leg`；`uFx.w = t.accf?1:0`）；只有 A 的 front/q3/back/p_behind/p_wave/p_hip 有 `accf`（`gar:true`）。
- **加载/重绘**：切换袜型只改 uniform（`styleUniforms` 在每帧 `gl.useProgram(P)` 后调用一次，画角色前），**不触发纹理上传、不重编译**；17 个缩略图是启动时一次性预渲染。

### 3.7 结论：还有没有其它服装/配饰切换？

- **没有**。源码中可切换的只有：17 种 legwear、Gloss（光泽）、Sheer（厚度）、Tint（色相染色）、Lighting 的 Exposure/Highlight、Scene（3 套）。`cst` 只保存 `{cur, worn}`。
- `acc`（光环/翅膀/蛇尾）和 `accf`（吊袜带）是**每个角色/视角固定的美术层**，没有开关；只有调试全局 `window.__noacc=true` 能隐藏整个 acc 层（非 UI 功能）。
- 没有上衣/裙装/发型/鞋子切换；Sumus 落地页/视频里的“3 套衣服”在其他 artifact 里，Silk & Shade 这份没有。

---

## 4. 表情 / 眨眼 / 嘴型 / 腮红 / 视线

### 4.1 18 张脸部贴图的结构（实测）

| 贴图 | 尺寸/格式 | 内容与通道 |
|---|---|---|
| `closed.webp` | 240×160 RGB（front/p_* 用）；`q3closed` 300×200 | 整块脸部区域重绘（闭眼线/睫毛），与 body 同一裁切区域对齐；仅在 mask 通道指定区域混合 |
| `white.webp` | 240×160 RGB | 眼白/眼睑区域重绘 |
| `mouth.webp` | 240×160 RGB | 嘴型（张嘴/微笑口型）绘画 |
| `mask.png` | 240×160 RGB | **R=虹膜 mask**（A.front bbox 63..162 × 92..111）、**G=眼白/眼区 mask**（62..168 × 80..113）、**B=闭眼/眼睑区域 mask**（41..185 × 67..123） |
| `misc.png` | 240×160 RGB | **R=嘴部 mask**（55..177 × 108..160）、**G=腮红 mask**（59..168 × 104..148）、**B=wink/眼角高光 mask**（A：41..107 × 73..123，仅用于 `p_hip` 单眼眨眼） |
| `q3mask.png` | 300×200 RGB | **只有 B 通道**有内容（`q3mask` 的 R/G 全 0）→ q3 只支持“闭眼”替换；**`q3misc` 只有 G 通道**（腮红）→ q3 只支持闭眼+腮红 |
| `av/A/B.webp` | 96×96 RGB | 顶部角色切换头像 |

贴图坐标与混合（`FS:136–158`）：

- front / p_*（`uFaceMode=1`）：裁切框 `f = (vP - vec2(400,120)) / vec2(240,160)`；即美术坐标 x 400–640、y 120–280。
- q3（`uFaceMode=2`）：`g = (vP - vec2(360,90)) / vec2(300,200)`；只取 `mask.b`（闭眼权重）、`misc.g`（腮红）。
- 其它视图（side / bq3 / back / stride，`uFaceMode=0`）：**完全不跑脸部 overlay**（脸部已烘焙在 body 图里）。

### 4.2 FS 人脸合成公式（front 模式，`FS:141–158`）

```glsl
vec2 f=(vP-vec2(400.,120.))/vec2(240.,160.);
if(uFaceMode>.5 && uFaceMode<1.5 && inside(f) && c.a>.01){
  vec4 m=texture(uMask,f);
  if(m.g>.002){                                  // 眼睛区域
    vec2 f2=f-uGaze*vec2(4.5,2.6)/vec2(240.,160.);
    float ia=texture(uMask,f2).r;                // 偏移后的虹膜 mask
    vec4 ir=texture(uTex,(f2*vec2(240.,160.)+vec2(400.,120.))/vec2(1024.,1536.));
    vec3 wh=texture(uWhite,f).rgb;               // 眼白贴图
    col=mix(col, mix(wh, ir.rgb/max(ir.a,.01), ia), m.g);  // 眼白→虹膜（虹膜色直接采样自 body 贴图！）
  }
  float cw=clamp(max((.8-uFace.x)/.65, uFace.y), 0., 1.);
  cw=cw*cw*(3.-2.*cw);                           // 闭眼权重 smoothstep
  vec4 mi=texture(uMisc,f);
  col=mix(col, texture(uClosed,f).rgb, max(cw*m.b, uFx.x*mi.b));  // 闭眼 / 单眼 wink
  col=mix(col, texture(uMouth,f).rgb, smoothstep(0.,1.,uFace.z)*mi.r); // 嘴
  float b=mi.g*uFace.w;                          // 腮红
  col=mix(col, col*vec3(1.,.70,.76)+vec3(.06,0.,.03), b*.6);
  float hl=step(.8,fract((vP.x*.7+vP.y*1.3)/7.)); // 斜线网点高光
  col=mix(col, vec3(.95,.42,.55), hl*b*.35*smoothstep(.4,.85,mi.g));
}
```

- `uFace = vec4(eyeOpen, happy, mouth, blush)`；`uGaze = gz`（±1 的视线）。
- **眼睛**：`closedWeight` 在 `eyeOpen` 1→0.15 时由 0→1（0.8 以下开始闭，0.15 以下全闭）；`happy` 直接取上限，即 happy=1 时强制闭眼笑（而不管 eyeOpen）。`closed.webp` 的 RGB 乘 `mask.b`。
- **视线**：不是移动虹膜 mesh，而是**偏移采样**——`f2 = f - gaze*(4.5px, 2.6px)/240×160`，用偏移后的 `mask.r` 决定虹膜、body 贴图在偏移位置的像素作为虹膜颜色，再与 `white` 贴图按 `mask.g` 混合。所以单张 body 贴图就能“眼球转动”，代价是偏移超过眼睛范围会采样到周围皮肤（角度很小 ±4.5px，安全）。
- **嘴**：`smoothstep(0,1,mouth)` 线性打开；`mouth` 状态由预设给出（0/0.6/0.9/1），120ms 平滑。
- **腮红**：底色 `col*vec3(1,.70,.76)+vec3(.06,0,.03)` 混合 `b*.6`（b=blush×mask.g）；再叠一层斜向点阵高光 `hl`（`fract((x*.7+y*1.3)/7)>0.8`）→ 粉色 `(.95,.42,.55)` × `b*.35`，有“动漫腮红斜线”质感。
- **wink**：`uFx.x=1` 仅当 `角色 A + 视图 p_hip + front 模式`（`drawChar` 里写死），用 `misc.b` mask 叠闭眼贴图；其他角色/姿势没有单眼 wink 贴图。
- **白闪**：`uFx.y = SW.flash`（0..1），`col=mix(col, (1,.93,1), uFx.y*.85)`。

### 4.3 表情状态机（`setFace` / `stepFace`，`raw/silk-script-1.js:178–192`）

```js
const F={eye:1,happy:0,mouth:0,blush:0,tg:{...},blinkT:2,blinkP:-1,gaze:[0,0],gz:[0,0],exprT:0,look:null};
function setFace(k,dur){ F.exprT=dur||1.8;
  if(k==='shy')   {F.tg={happy:0,mouth:0,blush:1};  F.look=[.75*randSign(), .7];}
  else if(k==='happy'){F.tg={happy:1,mouth:1,blush:.45}; F.look=null;}
  else if(k==='giggle'){F.tg={happy:1,mouth:1,blush:.7};  F.look=null;}
  else if(k==='smile'){F.tg={happy:0,mouth:.9,blush:.25}; F.look=null;}
  else if(k==='blush'){F.tg={happy:0,mouth:.6,blush:1};   F.look=[.5*randSign(), .45];}
  else {F.tg={happy:0,mouth:0,blush:0}; F.look=null;}
}
function stepFace(dt,mouse){
  F.exprT-=dt; if(F.exprT<0&&F.exprT>-1){F.exprT=-2; setFace('normal'); F.exprT=-2;}
  const k=1-Math.exp(-dt*9);
  for(const n of['happy','mouth','blush']) F[n]+=(F.tg[n]-F[n])*k;
  // 眨眼
  F.blinkT-=dt; if(F.blinkT<0&&F.blinkP<0){F.blinkP=0; F.blinkT=2.2+Math.random()*3.2; if(Math.random()<.18)F.dbl=1;}
  if(F.blinkP>=0){F.blinkP+=dt/.17; F.eye=F.blinkP<.5?1-F.blinkP*2:Math.min(1,(F.blinkP-.5)*2);
    if(F.blinkP>=1){F.blinkP=-1;F.eye=1;if(F.dbl){F.dbl=0;F.blinkT=.12;}}}
  // 视线优先级：表情指定 look > idle look > 鼠标
  let g=F.look||IDL.look||mouse;
  F.gz[0]+=(g[0]-F.gz[0])*Math.min(1,dt*8);
  F.gz[1]+=(g[1]-F.gz[1])*Math.min(1,dt*8);
}
```

- **表情 preset 表**：`shy {happy0,mouth0,blush1,look±.75,.7}`、`happy {1,1,.45}`、`giggle {1,1,.7}`、`smile {0,.9,.25}`、`blush {0,.6,1,look±.5,.45}`、`normal {0,0,0}`。`happy=1` → 闭眼笑（`cw` 上限）；`giggle/happy` 同时张嘴；`shy` 强制侧向视线 + 头部歪（`HD.rot += shy*.05*sign(look.x)`，≈2.9°）+ 头低 `dy+=shy*3`。
- **平滑时间**：`k=1-exp(-dt*9)` → 时间常数 111 ms，95% 到位 ~333 ms；`exprT` 到 0 自动 `setFace('normal')`（默认 1.8 s，`shy` 1.6s，`happy` 1.2–2.4s，strip 时 `shy 9s`）。
- **眨眼**：初始 `blinkT=2`；每次眨完 `blinkT = 2.2 + rand*3.2 s`；**18% 概率双眨**（0.12 s 后再眨一次）；单次时长 0.17 s（前 50% 合眼、后 50% 睁开，三角形波形）；`F.eye` 直接传 `uFace.x`。
- **视线**：`F.gz` 指数平滑 `dt*8`（125 ms）；优先级 `F.look（shy/blush/doLook/idle look） > IDL.look > mouse`；`doLook()` 把 look 设 [0,0]→[0,-.05] 并加 blush .6、kick 1.5。
- **头部随视线**（每帧主循环 `raw/silk-script-1.js:512–515`）：
  ```js
  HD.rot = .022*sin(T*.62)+.01*sin(T*1.3)+(fm===1?F.gz[0]*.035:0)+shy*.05*(F.look?Math.sign(F.look[0]):0);
  HD.dx  = (fm===1?F.gz[0]*4:0)+Math.sin(T*.5)*1.5;
  HD.dy  = (fm===1?F.gz[1]*2.5:0)+shy*3-HD.kick*1.2;
  ```
  即鼠标最大只让头转 ±0.035 rad（≈±2°）、平移 ±4/±2.5 px；**`fm!==1` 时视线驱动的头动为 0**；idle 正弦 ±1.26°+±0.57°、dx ±1.5px。

### 4.4 鼠标坐标 → 视线/头部（注意：不是转头）

`pointermove`（`raw/silk-script-1.js:478`）：

```js
const hs = toScreen(512+MV.x, 170);            // 头部锚点（屏幕坐标）
mouse = [clamp((e.clientX-hs[0])/(VW*.35), -1,1),
         clamp((e.clientY-hs[1])/(VH*.40), -1,1)];
if (V.disp.flip) mouse[0] = -mouse[0];
mouseN = [e.clientX/VW*2-1, e.clientY/VH*2-1];  // 仅用于背景视差
```

- x 以头锚点为中心、±35% 视口宽饱和；y ±40% 视口高饱和；无拖拽时生效。
- 结果只驱动：头部小旋转（`uHead.x += gz.x*0.035`）、头平移（`dx += gz.x*4`, `dy += gz.y*2.5`）、虹膜采样偏移（`uGaze=gz` → ±4.5/2.6px）。**真正转向由拖拽/按钮控制**（§5）。

### 4.5 表情按钮映射（UI 场景）

- 没有独立的“表情按钮”；表情由交互驱动：
  - 开场 `happy 1.6`；
  - 点头/摸头 `happy 1.8` + 爱心 + 歪头 idle；戳脸颊 `blush 2` + kick；摸尾巴 `giggle`/`normal`；身体点击 `smile 1.3`；光环 `happy 1.6` + 爱心；配饰 `giggle 1.4`；腿/裤子 `smile 1.6`；
  - **穿袜完成** `happy 2.2` + 爱心 5 + aff+3；**脱袜完成** `shy 1.6`；切换袜型开始 `shy`；拖拽脱袜 `shy 9s`；犹豫不放回 `smile 1.2`；
  - Wave `happy 2.4`；Twirl `happy 2`；Pose：`p_behind`→`blush`、其它→`smile`；Look `smile 2.4` + blush .6；行走结束 `smile 1.2`；换角色 `happy 1.8`。

---

## 5. 转头 / 姿势 / 行走 / 交互

### 5.1 9 个预渲染视图与方向映射（`raw/silk-script-1.js:93–112`）

```js
const VIEWK=['front','q3','side','bq3','back','bq3','side','q3']; // dir k = k*45°（朝观众左/右）
function frameFor(d){ d=((d%8)+8)%8; return { key: d===0 ? V.pose : VIEWK[d], flip: d>4 }; }
function faceMode(key){ return key==='q3' ? 2 : (key==='front'||key[0]==='p') ? 1 : 0; }
```

- 9 个预渲染 key：`front, q3, side, bq3, back, stride, p_behind, p_wave, p_hip`；8 个方向里 dir 5/6/7 复用 dir 3/2/1 的图并水平镜像（`flip:true`，VS 里 `q.x=1024-q.x`）。
- 状态：`V = { dir, pose, disp:{key,flip}, prev, u:1, dur:.24, amp:0, sk:0, steps:[], after:null, busy:false }`。
- 只有 `dir===0` 时显示 `V.pose`（front/p_behind/p_wave/p_hip）；其它方向强制 VIEWK。
- 退出姿势：`userTurn` 里如果 `V.dir===0 && V.pose!=='front'` 先 `V.pose='front'`；`doTwirl` 也重置 pose；`walkTo` 重置。

### 5.2 转向过渡：squash + skew + 双向 alpha（`stepDir` / `render`）

`stepDir(s,dur)`（`raw/silk-script-1.js:100`）：

```js
V.dir=((V.dir+s)%8+8)%8;
setDisp(frameFor(V.dir), dur||.24, .17, -s*20);      // amp=.17, skew=∓20px
for (const sd of ['L','R']) for (let i=1;i<6;i++){
  TC[sd].v[i][0] += s*150*i/5 * (dur&&dur<.16?.7:1);   // 给发链横向冲量
  TC[sd].v[i][1] -= 25*i/5;
}
kick(1.2);                                            // 小跳（弹簧）
```

`render()`（`raw/silk-script-1.js:351–362`）在 `V.u<1` 时同时画旧视图与新视图：

```js
const u=V.u, e=u*u*(3-2*u), bell=Math.sin(u*Math.PI);
drawChar(..., V.prev, alpha = 1 - smooth(.35,1,u),
         xf = [1 - V.amp*Math.sin(Math.min(1,u*1.6)*Math.PI*.5), V.sk*bell, MV.x, ...]);
drawChar(..., V.disp, alpha = smooth(0,.6,u),
         xf = [1 - V.amp*(1-e), V.sk*bell, MV.x, ...]);
```

- VS 里 `xf[0]` 是 x 轴缩放（围绕 x=512 压扁），`xf[1]` 是 skew：`q.x = 512 + (q.x-512)*sx + sk*clamp((1480-q.y)/1460, 0, 1)`（**按高度加权：脚不动、上身偏 ±20px**），`xf[2]` 是全局水平偏移（行走）。
- 旧图：`sx` 0→.83（前 62.5% 内完成），alpha 在 u=0.35→1 淡出；新图：`sx` .83→1，alpha 在 u=0→0.6 淡入。两个视图叠画同一角色贴图，加上 `smoothed` 权重 `uHead` 相同，所以视觉上像“转身时的压扁+微倾”，**没有真正的 3D 插值**，全靠 0.24 s 的短暂形变掩盖。
- **时长/阈值汇总**：
  - 默认 `dur=.24`；按钮 `userTurn` 入队 `[s,.22]`；拖拽每 58px（手机 46px）入队 `[±1,.2]`；行走中转向 `.16`；行走停步 `side .1`；回正 `.2`；Spin `setInterval 520ms → turnBy(1,1,.26)`；Twirl `turnBy(s,8,.1)`（0.8 s 一整圈）；`setPose` `.3`（amp=0, sk=0）。
  - `turnTo(target, then, dur)`：最短路径（差 4 时 50% 随机走左/右），拆成 `V.steps` 队列逐个 `stepDir`；`stepView(dt)` 线性推进 `V.u += dt/dur`（无缓动曲线，缓动靠 `e` 和 `bell` 的三角函数）。
  - `busy()` = 行走 / steps 队列 / after 回调 / action / 丝袜动画 / 拖拽；Spin 与拖拽/换装互斥。

### 5.3 拖拽转向 vs 鼠标跟随

- 在角色身上按下移动 >6px：`|dx|>|dy|` → `turn` 模式；此时累加 `e.clientX - ptr.lx`，超过 58/46 px 就消耗一格并发 `V.steps.push([d>0?-1:1,.2])`（最多排队 2 个）；在空白处拖 → `pan` 平移相机；在腿上竖拖 → `strip`；点击（<6px）→ `react(hitZone)`。
- 鼠标移动（无按下）只负责 §4.4 的头部小动/视线；**不转向**。

### 5.4 姿势与动作

- `POSES = ['front','p_behind','p_wave','p_hip']`；`doPose()`：先 `turnTo(0)`，然后循环下一个 pose、`bounce()`、播对应台词（`CHR.L.pose[pose]`）、`setFace(i===1?'blush':'smile',1.6)`、aff+1。
- `doWave()`：`turnTo(0)` → `setPose('p_wave')` → `ACT={k:'wave',t:0,dur:2.4}`；`ACT.wave = sin(t*11)*.16*min(1,t*4)*min(1,(1-u)*5)`（±0.16 rad ≈±9.2°，11 rad/s ≈1.75Hz，进出 0.25s 包络）；结束时恢复 `ACT.restorePose || 'front'`。VS 中只在 body 层对手部区域加权：`smoothstep(waveY+14,waveY-12,p.y)*smoothstep(waveX.x,waveX.x+28,p.x)*(1-smoothstep(waveX.y-28,waveX.y,p.x))`，绕 pivot `(CHR.wave[0],CHR.wave[1])` 旋转（A：`[362,318], x∈[300,426]`；B：`[365,316],[304,428]`）。挥手是**预渲染 p_wave 图的手腕顶点旋转**。
- `doTwirl()`：`turnBy(±1, 8, .1)` 0.8 s 转一圈，`lift=6`，`happy`、爱心 4、bounce、aff+3；`doLook()`：`turnTo(0)`，`F.look=[0,0]→[0,-.05]`，`smile 2.4`，blush .6，kick 1.5，aff+1。
- 点击手部区域（y 640–800 靠外 70px）也会触发 `doWave()`。

### 5.5 行走（`walkTo` / `stepWalk`，`raw/silk-script-1.js:228–248`）

- `walkTo(wx)`：点击地板（`hitZone` 返回 `{z:'floor',wx}`）或面板按钮（±220 / 居中）；`tx` 相对 512 限幅 `±(mob ? 150 : max(160, min(560, (VW/2)/CAM.z - 260)))`；`|tx-MV.x|<24` 忽略；先 `turnTo(side)`（左→dir2，右→dir6），到位后 `MV.walking=true`。
- 行走：速度 `250` 美术单位/s；`MV.ph += dt*250/105`（每 105 单位一步）；`MV.x += s*min(|d|, spd*dt)`；`MV.lift = |sin(ph*π)|*7`；每步在 `stride` 与 `side` 视图之间切换（`dur=.045`，即几乎瞬切）；`MV.sway = sin(ph*π)*3*(flip?-1:1)`。到点后切 `side`（.1s）→ 120ms 后 `turnTo(0)` → `smile 1.2` + `kick(1.5)`。

### 5.6 待机微动作（`stepIdle`，`raw/silk-script-1.js:249–266`）

- 每 `6 + rand*6 s` 抽一次动作，仅在 `!busy() && V.dir===0 && !document.hidden` 时执行；动作池：`['tilt','heels','look','hair','peek','look','tilt']`（look/tilt 权重更高），随机方向 `s=±1`：
  - `tilt` 2.2s：`HD.tilt = bell*.09*s`（±5.2° 歪头）；
  - `heels` 2.4s：`MV.lift/lean` 三连踮脚 `|sin(u*π*3)|*5` / `sin*6`；
  - `look` 3.6s：视线先侧 `s*.95` → 反侧 `-s*.8` → 回正，头微歪；
  - `hair` 1.8s：歪头 + `tug()` 拉发 + 强制眨眼 `blinkT=0`；50% 台词 `*fixes hair* / Hmm~♪`；
  - `peek` 3.2s：`turnTo(q3 ±1)` 再 `turnTo(0)`（探身偷看）；50% 台词 `Nice room, right?`。
- `cancelIdle()` 在任何点击/拖拽/动作前调用，清 `IDL.act/look/tilt`。

### 5.7 命中区、反应与好感度（`hitZone` / `react`，`raw/silk-script-1.js:445–476`）

`hitZone(sx,sy)` 把屏幕坐标转回美术坐标（含相机、镜像、行走偏移），判定顺序：

| 区域 | 条件（A.front 近似） | 反应 |
|---|---|---|
| `floor` | `!onBody` 且 `y>1300` | `walkTo(worldX)` |
| `legs` | `legAt(x,y)`（spans ±2px/±6px） | `smile 1.6` + 相关台词 + 打开 Legwear 面板 |
| `halo` | `acc.halo` bbox ±6 | `happy 1.6` + 爱心 4 + kick 1 + 台词 + aff+1 |
| `cheek` | fm=1 时 `y∈[ey+4, ey+52]` 且 `|x-eyeX|<30`；q3 用 `m.eyes` 区间 | `blush 2` + kick(-1.2) + 台词 + aff+2 |
| `head` | `y < ey-55` 且 `x∈[head.x0+20, head.x1-20]`（背面用 `patb` 台词） | `happy 1.8` + bounce + 爱心 5 + `IDL tilt` + 台词 + aff+3 |
| `tail` | `y∈[tails.y0, tails.y1]` 且在头外侧（front/p 115px、q3 95px） | `tug(L/R)` + `giggle` + 台词 + aff+1 |
| `acc` | 翅膀 bbox `|x-pivot|>14`；B 的尾巴 bbox 且 `y>tail.y0+30` | `giggle 1.4` + `ACC.kick=1` + 台词 + aff+1 |
| `hand` | `y∈[640,800]` 且靠 `sil` 轮廓外侧 70px | `doWave()` |
| `body` | 其余在身上的点 | `smile 1.3` + bounce + 台词（背面 `bodyb`）+ aff+1 |

- 好感度 `affV` 初始 18，`aff(n)` 累加封顶 100；阈值 `[0 Friendly, 25 Warm, 50 Close, 75 Besties, 95 ♥ Smitten]`；升级弹 `toast('Affection: Warm ♥')`；条宽 `.bar i` CSS `transition: width .5s`。注意 `affV` 不持久化（只收藏/穿搭存档）。
- 台词系统：`CH` 里每角色每类 `L` 有 2–3 句数组，`say()` 随机取一句；气泡 `#bub` 定位到 `toScreen(640+MV.x,130)`（头顶右侧），CSS `cubic-bezier(.3,1.6,.5,1)` 弹入，持续 0.9–3.6s；上方越界时退回到 `toArt(40,90)` 附近。
- 粒子：`edgeSparkles`（穿袜边缘星点，按 spans 行撒）、`burstHearts`（胸口 x=512+MV.x, y=330+rand*120 飘 5 颗，`vy -50..-100`）、`heartAt`（屏幕坐标，收藏/摸头）、`burstSparkle`（换角色 26→30 颗，覆盖全屏全身）。粒子对象带 `ax/ay`（美术坐标，每帧 `toScreen` 跟随相机/缩放）或 `sx/sy`（屏幕坐标）；`life` 1→0，`dec` 0.55–1.6；星点用 `lighter`；缩放 `z=max(.6, min(2.2, CAM.z*1.6))`。

### 5.8 相机/视口（`raw/silk-script-1.js:113–128`）

- `viewArea()`：桌面 `{x:VW*.56, y:VH*.5, h:VH*.86}`；手机 `{x:VW/2, y:VH*.262, h:VH*.5}`（面板缩小 `sheetMin` 时 `.45/.64`）。
- `fitZ()=viewArea().h/1560`；`camHome` `(512+MV.x, 780, fitZ)`；`camLegs` `(516+MV.x, 1040, a.h/(mob?640:720))`；`clampCam` 缩放 `fitZ*.55 .. fitZ*6`，x/y 限幅。
- 滚轮：以光标为锚点 `CAM.tz *= exp(-deltaY*.0012)`；双指 pinch 用初始距离比例；拖空白平移；相机平滑 `dt*7`；视差 `PAR` ±10/±6 px（也作用于背景房间与星空）。
- `toScreen/toArt` 是唯一坐标换算入口；`toWorldX`/`toTexX` 处理行走偏移与镜像。

---

## 6. 头发 / 配饰物理

### 6.1 双马尾弹簧链（`stepPhys`，`raw/silk-script-1.js:193–220`）

- 参数：`META.front.chain`（6 点/侧；A front L/R 都有；B 只有 R，L 镜像 `x→1024-x`）；`chainUni()` 取 `y0` 与 `step=(P[5].y-y0)/5` 传给 VS（`uNeck = (neckOffset, chainY0, chainStep)`）。
- 每帧 `n=ceil(dt/(1/120))` 子步（**120 Hz 固定子步**），`h=dt/n`；半隐式欧拉：
  ```js
  for each side, each substep:
    R[i] = rigid(X[i], TY[i])          // 用与 VS 相同的头部旋转/平移公式（wh=1-.55*smoothstep(140,330,y-neck)，pivot=(512,292+neck)）
    p[0] = R[0]                        // 根节点固定在头上
    for i=1..5:
      tx = p[i-1].x + (R[i].x - R[i-1].x); ty = p[i-1].y + (R[i].y - R[i-1].y); // 跟随头部刚体位移
      k = (62 - i*6) * stiff;          // A stiff=1（k=56..32），B stiff=.72（k≈40..23）
      d = 4.2 * sqrt(stiff);           // 阻尼
      idle = (14*sin(T*1.05 + i*.55 + (side=='L'?0:.9)) + 6*sin(T*2.1 + i*.8)) * (i/5);
      drag = -acc * .9 * (i/5) / n;    // acc = (bx-prevBX)/dt, bx = MV.x + MV.sway*.6（水平加速度拖尾）
      v[i].x += (k*(tx-p[i].x) - d*v[i].x + idle) * h + drag;
      v[i].y += (k*(ty-p[i].y) - d*v[i].y) * h;
      p[i] += v[i] * h;
    off[i] = [clamp(p[i].x - R[i].x, -90, 90), (p[i].y - R[i].y) * .5]
  ```
- 输出 `TC.L.off/TC.R.off` 每节点 2 个 float，传 `uTL[6]/uTR[6]`；VS 的 `chain()` 按 `t=clamp((p.y - chainY0)/chainStep, 0, 5)`、`i=floor(t)`、`f=smoothstep(t-i)` 在相邻节点插值，只加到 `uLayer∈(0.5,1.5)`（tails 层）：`q += chain(...)`。
- 其他冲量来源：转向 `stepDir` 给每节点 `v.x += s*150*i/5`、`v.y -= 25*i/5`；`tug(side)` 拉发 `v.x += (±1)*flip*260*i/5`、`v.y += 60*i/5`、`kick(-1.5)`；`bounce()` 给 `v.y -= 90*i/5`；`kick(v)` 加到 `HD.kickV`（弹簧：`kickV += (-60*kick - 7*kickV)*dt; kick += kickV*dt`，ω≈7.75 rad/s、ζ≈0.45，欠阻尼回弹）。

### 6.2 配饰：光环 / 翅膀 / 尾巴（VS + FS）

`stepAcc`（每帧）：

```js
ACC.ph += dt*(1.6 + ACC.kick*3);  ACC.kick *= exp(-dt*1.5);
ACC.halo = sin(T*2.1)*3.2 - HD.kick*1.5;
const exc = (F.happy>.5?1:0) + ACC.kick + (MV.walking?.6:0);
ACC.flap = .07*sin(T*(3.2 + exc*5))*(1 + exc*1.4) + .02;
```

- **光环（A）**：bbox `uHalo`（如 `[386,-10,644,107]`）；VS 把 bbox（上扩 40px）内顶点整体 `q.y += ACC.halo`（±3.2px 浮动 + 跳跃联动）。FS 在单独的 halo pass（`uSel=1`）里对 halo 像素做 **12 方向 × 2 半径（7px / 15px × 权重 .6）的 alpha 模糊**，`gl /= 19.2`，`pulse=.65+.35*sin(T*2.4)`，颜色 `(1,.38,.72)`（粉），输出 `col*uSd.z` 与 `clamp(bodyA + gl*.7*pulse*uFx.z*(1-bodyA),0,1)`，形成叠加发光；`uFx.z` 仅角色 A=1。
- **翅膀（A）**：`acc.wings` 每只 `[pivotX,pivotY,sgn,x0,y0,x1,y1]`；VS 用 bbox 内外 30px 的 smoothstep 权重 `w`（中心 1、边缘 0）绕 pivot 旋转 `-flap*sgn*w`（flap 约 ±0.07 rad ≈ ±4°，快乐/跳跃/行走时频率与幅度变大）；`q.y -= flap*30*d*d*w*0` 是死代码（乘 0）。
- **尾巴（B 全视图 / A 仅 front）**：`uTl` bbox；`tw = smoothstep(x0-20,x0+4,x)*(1-smoothstep(x1-4,x1+20,x))*smoothstep(y0-10,y0+4,y)`；`u=(y-y0)/(y1-y0)`；`q.x += tw*tailAmp*pow(u,1.3)*sin(ph - u*2.6)`；`q.y += tw*tailAmp*.12*pow(u,2)*cos(ph*1.3 - u*2)`；`tailAmp` A=7、B=20（B 的蛇尾摆得明显更大）。
- **头部旋转权重（VS 3–16）**：`ny = p.y - uNeck.x`（`neck` A=24、B=0）；`wh = (1-smoothstep(268,300,ny))*(1-smoothstep(170,260,|p.x-512|))`（头/脖子上方、横向 ±260px 内为 1，边界柔化）；tails 层 `wh = 1 - .55*smoothstep(140,330,ny)`（发根只转 100%，往下渐降到 45%）；acc 层 `wh=0`（独立 bbox 变形）。旋转/平移：`q = pv + rot(q-pv, uHead.x*wh) + uHead.yz*wh`，`pv=(512, 292+neck)`。
- **呼吸/重心/躯干形变（VS 50–58）**：
  ```glsl
  float up = smoothstep(745., 420.+uNeck.x*.5, p.y);
  q.y -= uHead.w*2.6*up + uBob*up;          // 呼吸 ±2.6px（上胸到头），uBob=-kick*2
  q.x += (p.x-512)*.006*uHead.w*exp(-((p.y-430)/130)^2);  // 吸气时胸口横向扩张 0.6%
  // MV（uMv=sway,lift,lean,0）
  float hp = p.y>700. ? clamp((1480.-p.y)/780.,0.,1.) : 1.-.55*clamp((700.-p.y)/430.,0.,1.);
  q.x += uMv.x*hp*hp*(3.-2.*hp) + uMv.z*clamp((1480.-p.y)/1460.,0.,1.);
  q.y -= uMv.y;                              // 整个人抬升（走路/踮脚）
  ```
  待机重心 `MV.sway` 目标 `sin(T*.42)*5.5 + sin(T*.17+1)*2.5`（≈±8px 髋部摆动，上半身按 `hp` 减弱、脚不动）；行走时 `sin(ph*π)*3*(flip?-1:1)`；`MV.lean` 冲击后 `exp(-dt*5)` 衰减（`heels` idle 时由动画驱动）。`uXf` 的 squash/skew/flip 在其后应用（§5.2）。

---

## 7. UI / DOM / CSS / 状态管理

### 7.1 DOM 与组件

| 元素 | id/class | 说明 |
|---|---|---|
| 画布 | `#cv`（webgl2）、`#fx`（2d） | 固定全屏 |
| 标题 | `#logo` | 渐变 SVG + `SILK & SHADE · TWIN-TAIL` |
| 角色切换 | `#avs` 内 `.av[data-c=A/B]` + 2 个 `.lock` | 头像用 `FACE.av` dataURI 作背景；`.on` 高亮；锁定显示 `?` / `✦`，点击 toast “More characters coming soon~” |
| 右上工具 | `#tr` | Fullscreen（`requestFullscreen`）、Help（气泡提示）、Favorites（切到收藏分类） |
| 左侧角色信息 | `#side` | 名字 `#cname`、称号 `#ctitle`（`--chac` 角色强调色）、副标 `#csub`、好感条 `#aff`（`.bar i` 宽 `${affV}%` + `#affT` 文本）、菜单 `.mi[data-p=silk/light/env]` |
| 面板切换 rail | `#rail` | 打开面板后显示（`body.pop` 时 `#side` 隐藏、`#rail` 显示） |
| 面板 | `#panel` | `#ph` 标题/当前项/最小化/关闭；`#pbody`（袜型：tabs/grid/acts/3 滑块）；`#pbody2`（lighting/env 动态 innerHTML） |
| 提示 | `#hint` | `Drag sideways to turn her / Click floor to walk / Drag down on legs to take off / Wheel zoom` |
| 底部工具条 | `#tb` | 暂停、重置、聚焦腿（`bLegs`）、截图、隐藏 UI |
| 动作条 | `#act` | TURN ◀ ⟳Spin ▶ ⋮ Wave Twirl Pose Look at me |
| 气泡/toast/加载/错误 | `#bub`、`#toast`、`#load`、`#err` | 气泡 `cubic-bezier(.3,1.6,.5,1)`；加载遮罩 `LOADING · TANG IS GETTING READY` |

### 7.2 面板与 CSS 交互

- `showPanel(k)`：切 `body.pop`、高亮 rail；`silk` 显示 `#pbody`；`light` 用 innerHTML 生成 3 个场景按钮（背景图 `DATA` 内联缩略图）+ Exposure（60–130）/ Highlight（0–100 映射 lx -1..1）/ Gloss 滑块；`env` 生成 Wave/Twirl/Pose/Look + 转向/居中/走左走右按钮 + 提示文字。滑块统一 `.sl` 样式、`--p` 变量画轨道进度、`.hue` 彩虹轨道。
- **移动端（≤760px）**：`#panel` 变底部抽屉 `height:44vh`，`body.sheetMin #panel { transform: translateY(calc(100% - 50px)) }`，动作条移到面板上方，工具条竖排右侧，字体/间距缩小；`#panel` 点击抽屉头部可展开。`#side` 只留 h1/sub/aff，`.mi` 隐藏，用右上 `#avs` + 底部抽屉操作。
- `body.hideui .ui { opacity:0; pointer-events:none; transition:.35s }`；`body.day` 切换浅色玻璃变量（`--g`）；`.glass` 通用玻璃卡片（渐变 + 1px 亮边 + `backdrop-filter` + 阴影）。
- 无 CSS 动画循环（除气泡/toast/loading 过渡），角色动作全部在 GL 内；DOM 更新只在事件/面板切换时。
- 键盘：`r` 随机袜、`x` 脱下、`←/→` 转向、`Space` 暂停（阻止默认）。

### 7.3 状态管理

- 全局单例对象：`CC/CHR/META`（角色）、`W`（袜型/动画/拖拽）、`UI`（gloss/den/tint/expo/lx/scene）、`F`（表情）、`CAM/PAR`、`V`（视图/转向）、`MV/IDL/ACT/ACC`、`SW`（换角色白闪）、`TC`（发链）、`TV/TX`（GL 纹理）。
- 存档：`localStorage.silk3_cst` = `{A:{cur,worn},B:{cur,worn}}`，启动与 `switchChar` 时恢复，`saveCst` 在动画结束 `runQueue` 里延迟 0ms 保存；`silk_tt_fav` 收藏数组。无后端、无账号、无分享按钮（这是 artifact 本身，分享由 Sumus 外层页面负责）。
- 没有任何预加载/worker/OffscreenCanvas；所有图像解码与缩略图渲染在主线程。

### 7.4 这是模型生成的 HTML 还是手写模板？（证据 vs 推断）

**事实**：
- 单个手写风格明显的单文件：无框架 runtime、无模板引擎/占位符；每个角色/袜型/台词/几何数据都是具名常量；代码有英文分节注释、`window.__silk` 测试钩子、`window.__noacc` 调试开关；`silk3_cst`/`silk_tt_fav` 带版本与项目缩写（tt=twin-tail）；加载文案残留旧名 `TANG`；`CH` 里两个角色对话/性格完全不同；面部贴图与 `METAS` 是离线算好的产物（artifact 内没有生成脚本）。
- 无任何生成元数据、水印或工具链标识。

**推断**：
- 与 `teardown.md §3.3` 一致：它大概率是 Sumus 的 coding agent 在沙箱里**按需求从零编写并多轮迭代**的 artifact（先有角色/分层素材与 UI，再按用户追加的“pink frills / star prints”等需求加入 17 种袜型/染色/光泽；v3 存档键与 TANG 残留说明至少改过 3 版），配合离线脚本（Python/Node）生成 `METAS`、`leg.png`、`dil.png`、脸部 mask，然后把所有素材 base64 内联成单文件。**它不是某个固定“Live2D 模板”套出来的**——每个角色/玩法都可能完全不同；这也是 Sumus 产品能做到“任意玩法”的原因，但每个 artifact 成本高、质量/稳定性靠模型能力。

---

## 8. 可复用技术清单

### 8.1 可以直接用于「织梦 DreamWeave」（Cubism + pixi-live2d-display）的

| Sumus 做法 | 在织梦里的实现方式（对应我们现有代码） | 价值 / 成本 |
|---|---|---|
| **换装白闪 + 粒子 + 淡入（280ms→换→420ms）**（`switchChar` / `fade` / `burstSparkle`） | `Live2DStage.tsx` + 一个全屏 `div` 闪白（或 canvas 粒子层）；预取模型后在最亮处切换，CSS/React 过渡 | ★★★★★ 最便宜、立刻消除“加载遮罩闪现”；≈半天 |
| **预加载/缓存**：A 启动全量、B 首次切换加载（换角色时旧图仍显示直到新模型就绪） | 预取下一模型文件（`fetch(...,{cache:'force-cache'})` 或 `Live2DModel.from` 预热缓存），悬停衣柜卡片时就预取；见 §9.2 | ★★★★★ 切换从秒级降到几百 ms |
| **单画布多模型交叉淡入 + 状态同步** | 单 `PIXI.Application` 常驻，切换时双模型/快照叠化，复制姿态/表情/参数（§9.2 伪代码） | ★★★★★ c20 的核心目标 |
| **表情状态机**：`setFace` 6 预设 + `k=1-exp(-dt*9)` 平滑 + 自动回正 1.8s + 眨眼保留（2.2–5.4s、18% 双眨、0.17s）+ 视线优先级 | 适配到 `beforeModelUpdate`（现已有钩子）或生成 exp3；参数默认值与范围用 §9.4 表；保留模型自带 EyeBlink（用乘法/夹值） | ★★★★★ 情绪“活”起来的关键 |
| **头部锚点归一化鼠标**：`(clientX-headX)/(VW*.35)`，软阻尼 `1-exp(-dt*8)`，头 ±2°、视线 ±1；当前我们用画布全幅归一化 + k=7 | 改 `Live2DStage.tsx` 的 pointer 归一化与平滑常数；可保留 `ParamAngleX ±30`（比 Sumus 大，Cubism 能做真转头，不必限制到 ±2°） | ★★★★☆ 眼神更自然、不死板 |
| **Idle 微动作调度**：6–12s 随机、busy/cut 逻辑、动作池权重、`cancelIdle` | 在 React 层做事件调度（每 6–12s 触发一次表情 flicker / Nod / 气泡 / 歪头覆盖 `ParamAngleZ` 短暂 ±5° 再回正）；注意别和 Idle motion 抢参数 | ★★★★☆ 角色“不呆” |
| **点击分区反应**：head/cheek/body/legs/floor 不同台词、表情、粒子、好感度 | 我们的模型 `HitAreas: []`（cdi3 无 hit area），用舞台归一化区域（头 0–28% 高、脸颊 15–32% 中心带、身体 30–78%、脚 78–100%）或解析 `model.getBounds()` 算边界；加气泡 + 爱心/星点粒子 + 好感条 | ★★★★☆ 现有“点击说句话”升级成可玩互动 |
| **2D 粒子层**（`#fx`：星点 `lighter`、爱心 `source-over`、世界坐标→屏幕、`burstSparkle/burstHearts/heartAt/edgeSparkles`） | 在 `.stage-shell` 里加 `<canvas className="fx-layer">`，rAF 仅在粒子存活时跑；换装/表情/点击时触发 | ★★★★☆ 低成本高观感 |
| **场景光效 3 套 + 缩略图**（Afternoon/Night/Studio；Afternoon 暖阳光束、Night 18 颗仙女灯+台灯呼吸、Studio 星云星空） | 我们已有 4 个 CSS 舞台主题；可加一层固定 `<canvas>` 画光束/星空/仙女灯（低分辨率 0.5× 即可），或 CSS 渐变+径向光斑+噪点；主题按钮用真实舞台截图 180×101 缩略图 | ★★★☆☆ 视觉亮点，注意性能 |
| **截图/隐藏 UI/全屏/键盘快捷键/移动端底抽屉** | 我们的页面已有移动端布局与暗色；可补：截图按钮（PIXI `renderer.extract.canvas` 或 `app.render()` 后 `canvas.toDataURL`，按角色+服装命名下载）、隐藏 UI（`hideui` class）、全屏、快捷键（R 随机、X 脱/换、方向键转、空格暂停） | ★★★☆☆ 1 天内可补全 |
| **好感度/分场景台词/随机台词数组** | `characters.ts` 里已有 `lines[]`，可扩成按区域/心情的 `lines` 字典与 `L.pat/cheek/body/...`、好感度条（localStorage） | ★★★☆☆ 数据驱动，很便宜 |
| **纯函数式状态机 + 单入口参数覆盖**（`stepFace/stepRoll` 风格：状态对象 + 目标 + 阻尼 + 队列 + 中断） | 把 c20 的 preload/crossfade/表情逻辑做成明确状态（`idle/loading/swapping`），切换时取消旧动画、保留 `settingsRef` | ★★★★☆ 减少竞态/闪回 |
| **`renderSwatches` 用同一渲染器出缩略图** | 我们的衣柜缩略图现已由真实渲染器截取（`e2e/capture-showcase.mjs`）；可为新生成角色自动截缩略图并用 WebP 压缩（现在 showcase PNG 很大） | ★★★☆☆ 性能/加载 |
| **`faceMode` 思路：不同视角用不同简化层** | 我们的真 Live2D 不需要；但如果未来做“Lite 2.5D 模式”，可复用此降级策略 | ★★☆☆☆ 备选 |

### 8.2 不能直接搬到织梦（预渲染 WebGL 专有）

- 9 角度预渲染图 + 水平镜像 + squash/skew 假转身（我们真 Cubism 用 `ParamAngleX/Y/Z` + `Turn` motion）。
- 顶点着色器按区域加权旋转头部/手/配饰 bbox/尾巴；JS 弹簧链 + VS `chain()` 插值（我们模型有 `physics3.json` 和真实发束/物理，**更高级**；无需重写）。
- `leg.png`/`dil.png` 距离场 + 程序化丝袜 shader（17 种袜型/8 花纹/6 袜口）——除非做“丝袜/配饰叠加层”或 Lite 运行时；对真 Cubism 模型不能直接套在腿上（模型有呼吸/重心形变，2D 叠加会错位）。
- 脸部贴图 mask 混合（闭眼/眼白/虹膜偏移/嘴/腮红斜线）——我们用真实 exp3/参数更标准；**腮红斜线**这种风格化效果模型贴图里没有，想要只能改贴图或叠加 shader。
- 把 4.8 MB base64 塞单文件、无懒加载、全量上传 9 视角：**反面教材**；我们模型 ZIP 才 1.9–2.3 MB，外链按需加载更优。

### 8.3 若做 Sumus 式「Lite」运行时（不推荐现在做）

若以后要“零建模成本、任意图→可玩页面”，可复用它的最小内核：预渲染 3–5 角度 + 分层 body/tails/acc + 脸部 mask 贴图 + 顶点网格（32×64）+ 弹簧链 + 2D 粒子 + 程序化染色；把 `leg/dil` 换成“可选的通用部位 UV 遮罩”（袜子只是其中一个模板）。但那是另一个产品形态，不建议与真 Live2D 主线混做。

---

## 9. 给「织梦 DreamWeave」的落地建议

> 只读参考了 `workspace/sumus-live2d-clone/` 当前代码（`src/components/Live2DStage.tsx`、`Studio.tsx`、`src/lib/live2d.ts`、`src/characters.ts`）。c20 正在并行改造无缝换装和扩展表情——下面的是**可独立采用的方案/参数表**，不要与 c20 同时改同一文件。

### 9.1 现状与可用“硬数据”

- 技术栈：React 19 + Vite + PIXI 7 + `pixi-live2d-display-lipsyncpatch/cubism4` + Cubism Core 5-r.4；5 个真 `.moc3`（yan / yan-maid / yan-pajama / yan-school / nova），每个 **30 参数 / 12 部件 / 6 motion3 / 8 exp3**，模型尺寸/参数完全一致（控制面板 100% 通用）。
- 现有 `Live2DStage.tsx`：每次 `character.id` 变化 → effect 清理旧 `model.destroy()` + `app.destroy(true)` + 新 canvas/PIXI.Application + `Live2DModel.from()`，期间显示 loading 遮罩；因此换装是“整套重载”，不无缝。
- 鼠标跟随：当前把指针相对**画布中心**归一化（±1），阻尼 `k=7/s`，写绝对参数：
  `AngleX=30*c.x, AngleY=23*c.y, AngleZ=-5*c.x*c.y, BodyAngleX=8*c.x, BodyAngleZ=-2.5*c.x, EyeBallX/Y=0.8*(0.72c+0.28t)`。
  ——因为写在 `beforeModelUpdate` 且用 `setParameterValueById` 绝对值，**会覆盖 Idle motion 和 `updateNaturalMovements` 的自然头摆**（鼠标居中时头被锁死）；可改为叠加在现有值上（`cur + 30*c.x` 后 clamp 到 min/max）或乘性混合。
- `Live2DStage.tsx` 里已有 `beforeModelUpdate` 覆写（cheek/mouth/followMouse）和 `frameSnapshot`（可用 `window.__dwDebug.getParams([...])` 验证每个表情的参数实际值）。
- 本机只读实测的参数范围（yan/nova 相同，来自 `coreModel.getParameterMinimumValue/MaximumValue/DefaultValue`）：
  - `ParamAngleX/Y/Z` ∈ [-30,30]（默认 0）；`ParamBodyAngleX/Y/Z` ∈ [-10,10]；`ParamBreath` [0,1] 默认 .5；`ParamWeightShift` [-1,1]；`ParamShoulder` [-1,1]；
  - `ParamEyeLOpen/ROpen` ∈ [0,1.18] 默认 1；`ParamEyeLSmile/RSmile` [0,1]；`ParamEyeBallX/Y` [-1,1]；`ParamIrisSize` [-1,1]；
  - `ParamMouthWidth` [-1,1]；`ParamMouthX` [-1,1]；`ParamMouthOpenY` [0,1]；`ParamMouthForm` [-1,1]；`ParamMouthPucker` [0,1]；`ParamVoiceA..E` [0,1]；
  - `ParamCheek` [0,1]；`ParamHairSide/HairSideTip/Wind` [-1,1]。
- 现有 8 个 exp3 的内容（`FadeInTime:.17, FadeOutTime:.24`，全部 `Overwrite`）：
  - `Smile`: EyeL/ROpen 0, EyeL/RSmile 1, Cheek .54, MouthForm .86（**闭眼笑**，会令眨眼不可见）
  - `Blush`: Cheek .96, MouthForm .4, EyeL/ROpen .86
  - `Curious`: EyeL/ROpen 1.145, MouthForm .17
  - `Focus`: EyeL .81, EyeR .84, IrisSize .156, MouthForm .226
  - `Surprise`: EyeL/ROpen 1.16, IrisSize -.554, MouthPucker .72, MouthForm -.079
  - `Winking`: EyeR 0, EyeRSmile 1, EyeL .967, Cheek .33, MouthForm .59, MouthX .238
  - `Smirk`: EyeL .817, EyeR .924, MouthForm .594, MouthX -.41
  - `Pout`: MouthForm -.89, MouthPucker .63
- 现模型**没有眉毛参数/部件**（cdi3 只有 12 部件：PartCanvas、PartFlush、双眼 4 件套、PartLip、PartMouth），所以表情区分度主要靠眼（睁/闭/笑/虹膜）、嘴（form/width/pucker/open/MouthX）、腮红、头角度与动作/粒子辅助。
- pixi-live2d-display 每帧更新顺序（`index.es.js:3296–3328`）：`motionManager.update → saveParam → expressionManager.update → eyeBlink.update（若 motion 未更新）→ updateFocus(已禁用) → updateNaturalMovements → lipSync → physics → pose → emit('beforeModelUpdate') → model.update() → loadParam()`。**我们在 `beforeModelUpdate` 写的值会覆盖 exp3/眨眼/物理**；因此表情扩展要选一种主控（见 §9.4），需要保留眨眼时不能直接覆盖 `ParamEyeLOpen`。

### 9.2 无缝换装的落地路线（三档，推荐先 L1+L2）

#### L1（半天）：白闪 + 粒子 + 预取，最小改动

不改现有模型生命周期也能立刻改善观感：
1. 在 `Studio.tsx`/`Live2DStage.tsx` 外层加一个闪光层（`position:absolute; inset:0; background:radial-gradient(...#fff...)`），点击衣柜时：0→1 用 280ms（`cubic-bezier`），切换完成/新模型 `onReady` 后 1→0 用 420ms；峰值时再 `burstSparkle(26/30)`。
2. 预取：应用空闲时或打开衣柜/悬停卡片时 `prefetchCharacter(def)`（见下）；这样 `Live2DModel.from` 只做解析/上传，不再等网络。
3. 关键：把 `Studio.tsx` 里 `useEffect([currentId])` 中重置 `activeMood` / `cheek` / `mouthOpen` 的逻辑去掉（换装应保留同一角色的表情/腮红/张嘴/舞台主题），只重置 bubble/motion 计时。

#### L2（推荐主线，1–2 天）：单 PIXI 应用 + 预取 + 交叉淡入/快照 + 状态同步

**架构改动**：
- `PIXI.Application` 与 `<canvas>` **只创建一次**（挂载时），`resize` 时改 renderer 尺寸；`Live2DStage` 不再随 `character.id` 销毁 app。
- 模型加载缓存：
  ```ts
  const modelCache = new Map<string, Promise<Live2DModel>>();
  function acquireModel(def: CharacterDef) {
    let p = modelCache.get(def.id);
    if (!p) {
      p = Live2DModel.from(def.modelUrl, { ticker: PIXI.Ticker.shared, autoUpdate: true, autoFocus: false, idleMotionGroup: 'Idle' });
      modelCache.set(def.id, p);
    }
    return p;
  }
  ```
  说明：`Live2DModel.from` 内部会解析 `.model3.json`、`.moc3`、贴图、motion3、exp3；HTTP 层预取（`prefetchCharacter`）把文件先进浏览器缓存，重复 `from` 就很快；若要更快可预建实例（`autoUpdate:false`）做 LRU(1–2)，但注意显存与 `configureMaskBuffers` 会增加显存，**建议先只预取 HTTP + 保留实例缓存 1 个最近模型**。
- `prefetchCharacter(def)`：先 `fetch(def.modelUrl, {cache:'force-cache'})` 拿 `model3.json`，按 `FileReferences` 递归取 `Moc / Textures[] / Physics / DisplayInfo / Expressions[].File / Motions[*][].File`，用并发 4 的池 `fetch(url, {cache:'force-cache'})`（忽略失败）；结果缓存 Promise，不要阻塞首屏；移动端/`navigator.connection?.saveData` 时只预取当前与悬停的。模型资源都在同域 `/models/<id>/...`，也可在 Vercel 上设 `Cache-Control: public, max-age=31536000, immutable`（文件带 hash 名）——这一步能让二次打开几乎瞬切。
- **切换流程（选项 A：快照叠化，最稳；选项 B：双模型 alpha crossfade）**：

**选项 A：快照（推荐先做）**
```ts
async function switchCharacter(nextDef: CharacterDef) {
  const prev = modelRef.current; if (!prev) return loadFresh(nextDef);
  // 1) 预取 + 加载新模型（旧模型保持渲染，不显示 loading 遮罩，只在角落显示小 loading）
  const next = await acquireModel(nextDef);
  // 2) 快照旧画面（当前 app 的 preserveDrawingBuffer:true，可直接取 canvas；或在 app.render() 后同步取）
  const snap = document.createElement('canvas');
  snap.width = app.canvas.width; snap.height = app.canvas.height;
  snap.getContext('2d')!.drawImage(app.canvas, 0, 0);
  const snapImg = new Image(); snapImg.src = snap.toDataURL(); // 或者直接用 snap 作 CSS background
  // 3) 立即挂到舞台同位置，盖住 canvas，opacity:1
  // 4) 在下面同步完成：configureMaskBuffers(next); disableAutoFocus(next); layout(next)
  //    app.stage.addChild(next); applyMood(next, activeMood); 移除并 destroy prev；app.stage.removeChild(prevWrap)
  // 5) snapImg 做 opacity 1→0（320ms, ease-out）+ 可选白闪（0→.85→0）+ 粒子
}
```
  优点：**只有 1 个活模型**，无 alpha/遮罩/Idle 相位不同步问题；旧画面是静态快照（换装瞬间角色表情“定格”0.3s，但叠白闪+粒子几乎看不出）。缺点：快照有 1 帧定格；`preserveDrawingBuffer:true` 现有配置已满足。
- **选项 B：双模型 alpha crossfade**（更“活”但坑多）：
  ```ts
  // next 与 prev 同时在 stage 上，各套一个 PIXI.Container 以便整体 alpha
  const nextWrap = new PIXI.Container(); nextWrap.addChild(next); nextWrap.alpha = 0;
  app.stage.addChild(nextWrap); // 放在 prev 之上（或之下）
  // 在新模型 beforeModelUpdate 里同步旧模型姿态（过渡 320ms 内），回放当前表情
  const sync = () => {
    for (const id of SYNC_PARAMS) {
      const v = prev.coreModel.getParameterValueById(id);
      if (typeof v === 'number') next.coreModel.setParameterValueById(id, v);
    }
  };
  next.internalModel.on('beforeModelUpdate', sync);
  applyMood(next, activeMood); applySliders(next, settingsRef.current);
  // rAF：u 0→1 (320ms)，e=smoothstep(u)
  //   nextWrap.alpha = e; prevWrap.alpha = 1 - e;  // 两者同时淡，避免重影双轮廓
  // u=1 后：移除 prevWrap、destroy prev、移除 sync 监听、modelRef=next
  ```
  `SYNC_PARAMS` 建议：`ParamAngleX/Y/Z, ParamBodyAngleX/Y/Z, ParamEyeLOpen/ROpen, ParamEyeLSmile/RSmile, ParamEyeBallX/Y, ParamIrisSize, ParamMouthForm/OpenY/Width/Pucker/X, ParamCheek, ParamBreath, ParamWeightShift, ParamShoulder, ParamHairSide/Tip, ParamWind`。注意：
  - Live2DModel 的 mask 用 RenderTexture；`model.alpha` 理论上正常（PIXI 在世界变换里乘 alpha），但务必用无头截图/`opaqueRatio()` 验证无 mask 变黑/发白；
  - 两个模型的 Idle motion 相位不同（新模型从 0s 开始），同步参数只覆盖所列参数；`ParamBreath` 等未列参数会略有差异，白闪/粒子可掩盖；
  - `configureMaskBuffers(next)` 必须在 `addChild`/首次 update 前调用（现 `live2d.ts` 已处理）；
  - 销毁旧模型用现有 `destroyLive2DModel(prev)`，且只在 fade 完成后；`app.destroy` 只在组件卸载时调用；
  - 若两个模型 `internalModel.width/height` 有差异，`layout()` 要按同一规范高度缩放；建议用 `model.getBounds()` 或读取 `internalModel.width/height` 对齐（现模型全是 LumiMotion 草稿 30 参数/12 部件/2048 贴图，尺寸一致）。
  - `models` 在 React StrictMode 下 effect 会跑两次——app/cache 要能幂等，测试时注意。
- **状态保留**：`Studio.tsx` 的 `activeMood`、`settings.cheek`（null=自动）、`settings.mouthOpen`、`stageTheme`、`followMouse` 在切换后**保留**；新模型 add 后立刻 `next.expression(activeMood)`（`Reset` 时 `resetExpression()`）并重设滑块；`cheek` 为 null 时让 exp3 自己决定。`motionCue` 清空/回到 Idle。
- **布局/切换动画小技巧**：可在切换瞬间给舞台容器一个 180ms CSS `transform: scaleX(.94)→1` 或 6px 上浮回弹（类似 Sumus 的 squash/bounce），但 Live2D 模型本身别用 CSS skew 太久（会模糊）。
- **预取触发**：首模型 `onReady` 后 `setTimeout(...,800)` 顺序预取其余 4 个（一次并发 1 个模型文件池）；衣柜卡片 `onMouseEnter/onFocus` 也触发；记录 `prefetchMap` 避免重复。

#### L3：单画布分层换装（Sumus 那种）最小成本评估

先看我们模型现状（已核实 `public/models/yan/*.cdi3.json` 与 `nova`）：
- LumiMotion **本地草稿**导出的部件固定 12 个：`PartCanvas`（整身联动底稿）、`PartFlush`（腮红）、双眼各 4 件（Eye/Iris/Lash/Lid）、`PartLip`、`PartMouth` ——**没有任何衣装/头发独立部件**；因此**不能**靠 `setPartOpacityById` 做换装。
- LumiMotion 的云端「精拆 / 直播精修」会额外生成「前发、双眼、闭眼、口型、**衣装分区**、发饰、被配饰遮住的衣料」等图层（README 的 RunningHub/ZZAI/Gemini 通道，**付费第三方**；本地草稿免费；导出含分层 PSD/parts ZIP）。但：
  1. 它是**单一服装**的分区，不是“多套衣服同模切换”；想把 3 套衣服放进同一个 `.moc3` 并切 PartOpacity，需要 Cubism Editor 或自行改 `.moc3`（高成本，且自动管线不产出）；
  2. 即便有了衣装部件，换装是 `coreModel.setPartOpacityById('PartDress', 0/1)`（或按 drawable 控制），需要多套衣装的网格/贴图都在同一模型内——目前没有现成工具能一键做到；
  3. 因此**近期最实际的是“多模型切换 + 无缝过渡”（L1/L2）**；如果只是想要“配饰类”附加物（帽子/眼镜/光环/披风），可以用独立 PIXI Sprite 叠在 Live2D 模型前面/后面（按舞台比例对齐、轻微 sway），不必改 `.moc3`。
- 评估结论：
  | 路线 | 成本 | 换装效果 | 建议 |
  |---|---|---|---|
  | 多 `.moc3` 切换 + L2 无缝（现状 3 套 + Nova） | 低（1–2 天） | 整套换装、每个都真 Live2D、可下载 VTS | **现在做** |
  | 独立 Sprite 配饰层（发饰/眼镜/光环） | 低 | 不重建模即可加小配饰，需对齐/随动 | 可选加分项 |
  | LumiMotion 云端精拆/精修 + 分层 PSD | 中高（付费、等待、需手动整理） | 单套衣装部件分层，为将来单模换装铺路；但多套同模仍需 Cubism Editor | 有付费预算/长期做再评估 |
  | Sumus 式 WebGL 分层 Lite 运行时 | 高（2 周，另起炉灶，非 Cubism） | 可做丝袜/染色 shader，但资产/玩法都另做 | 不推荐作为主线 |
- 诚实提示：不要对外宣传“单 `.moc3` 内多层换装”，除非真用 Cubism Editor 做出了多套衣装部件；当前多模型换装是真实、可下载、可进 VTS 的差异点。

### 9.3 扩展表情：20 个心情参数表（适配我们的 30 参数模型）

#### 实现方式建议（二选一，推荐 A+B 组合）
- **A. 新增 exp3 文件（静态心情）**：把新心情写进 `public/models/<id>/*_<Mood>.exp3.json` 并在 `.model3.json` 的 `Expressions` 里注册（每个模型都要加，参数列表已统一）；模板：
  ```json
  {"Type":"Live2D Expression","FadeInTime":0.18,"FadeOutTime":0.28,
   "Parameters":[{"Id":"ParamMouthForm","Value":0.55,"Blend":"Overwrite"}, ...]}
  ```
  好处：原生淡入淡出、可随 ZIP 下载进 VTS、无需写运行时逐参数逻辑；注意不要列 `ParamVoiceA-E`（口型）与 `ParamBreath/Wind/Hair*`（物理/动作驱动）。
- **B. 运行时“表情层”（动态细节）**：在 `beforeModelUpdate` 里做（优先级从低到高）：模型 motion/blink/physics → 当前 exp3 → 本层情绪覆盖（平滑 `k=9/s`）→ 用户滑块（cheek/mouth）→ 鼠标 gaze/头。动态层只负责：**眨眼保护**（若覆盖了 EyeOpen，用 `Math.min(当前值(含眨眼), moodEyeOpen)` 或 `当前值 * moodEyeOpen`，不要写绝对 0.42 把眨眼杀掉）、**自动回正**（点击一次 2.5–4s 回活跃心情，参考 Sumus `exprT`）、**微动**（思考时眼球扫视、害怕时轻微抖动 `AngleZ ±1°`、心动时 EyeBall 轻微漂移 + 粒子）。
- **保留眨眼的关键**：`ParamEyeLOpen` 在 `beforeModelUpdate` 时已包含 `exp3` 和 `eyeBlink` 结果；对需要半闭眼的心情（困倦/哭泣/温柔），用 `setParamFloat(id, current * moodEyeOpen)`（range 0..1.18，`current` 最多 1.18）而不是直接设绝对值；对闭眼笑（`Smile`）用 `EyeSmile=1 + EyeOpen≈0.15` 或保持现有 `EyeOpen=0`（接受不眨眼）；对惊讶/好奇放大（1.14–1.16）直接覆盖没问题（仍可乘眨眼：`current * 1.15` 时眨眼到 0 仍为 0）。

#### 20 个心情表（Reset + 现有 8 + 新增 11；未列参数=默认 0/1；值均在本机实测范围内）

| # | 键 / 中文 | 参数（exp3 可直接用 `Overwrite`） | 动作/细节建议（可选） |
|---|---|---|---|
| 0 | `Reset` 自然 | 全默认（EyeOpen 1, MouthForm 0, Cheek 0, EyeBall 0） | 清空表情、回 Idle；`resetExpression()` |
| 1 | `Smile` 开心（笑眼） | EyeL/ROpen 0, EyeL/RSmile 1, EyeR/Smile 1, Cheek .54, MouthForm .86, MouthOpenY .26, MouthWidth .45 | `Nod`；粉色星点粒子；台词气泡 |
| 2 | `SoftSmile` 微笑（新增） | EyeL/ROpen .95, EyeL/RSmile .45, EyeR/Smile .45, Cheek .22, MouthForm .55, MouthWidth .35, MouthOpenY .06 | 适合默认待机微笑；可与鼠标跟随共存 |
| 3 | `Curious` 好奇 | EyeL/ROpen 1.145, MouthForm .17, MouthPucker .12, MouthOpenY .05, EyeBallX .55, EyeBallY .15, AngleZ 8 | 轻歪头；可触发挥手/看镜头 |
| 4 | `Surprise` 惊讶 | EyeL/ROpen 1.16, IrisSize -.554, MouthPucker .72, MouthForm -.08, MouthOpenY .42, EyeBallY .05 | 短促 `Nod` 或静止；`!` 粒子/闪白小闪 |
| 5 | `Blush` 害羞 | Cheek .96, MouthForm .4, EyeL/ROpen .86, MouthWidth -.1, EyeBallX .25, EyeBallY -.35, AngleZ 6 | 眼神偏开；可叠运行时 gaze 振荡 ±0.3 |
| 6 | `Pout` 嘟嘴 | MouthForm -.89, MouthPucker .63, MouthWidth -.45, Cheek .35, EyeL/ROpen .9, EyeBallX -.15 | 轻 `AngleZ -4`；小生气 |
| 7 | `Winking` 眨眼 | EyeROpen 0, EyeRSmile 1, EyeLOpen .967, Cheek .33, MouthForm .59, MouthX .238, MouthPucker .08 | `Wink` motion；右眼单闭 |
| 8 | `Smirk` 俏皮 | EyeL .817, EyeR .924, MouthForm .594, MouthX -.41, MouthWidth .3, Cheek .25 | `Turn`? 或不动；坏笑 |
| 9 | `Focus` 专注 | EyeL .81, EyeR .84, IrisSize .156, MouthForm .226, MouthWidth -.15, MouthOpenY 0, EyeBallY .3 | 视线锁前方；可屏蔽 gaze 漂移 |
| 10 | `Love` 心动（新） | EyeL/ROpen 1.02, EyeL/RSmile .55, IrisSize .38, Cheek .92, MouthForm .72, MouthOpenY .22, MouthWidth .35, EyeBallX .2, EyeBallY .12, AngleZ 8 | `Nod` + 爱心粒子；好感度 +1 |
| 11 | `Excited` 兴奋（新） | EyeL/ROpen 1.08, EyeL/RSmile .5, IrisSize .45, Cheek .58, MouthForm .88, MouthOpenY .62, MouthWidth .50, MouthPucker .08, EyeBallY .15, AngleY 5 | `Nod`/小幅跳；星光粒子 |
| 12 | `Gentle` 温柔（新） | EyeL/ROpen .22, EyeL/RSmile .92, IrisSize .08, Cheek .48, MouthForm .62, MouthOpenY .04, MouthWidth .30, AngleZ 6, EyeBallY -.05 | 闭眼微笑，不眨眼（语义就是闭眼） |
| 13 | `Angry` 生气（新） | EyeL/ROpen .78, EyeL/RSmile 0, IrisSize -.15, Cheek .32, MouthForm -.70, MouthWidth -.40, MouthPucker .32, MouthOpenY .14, EyeBallY .12, AngleY -4 | 运行时 `AngleZ` 微抖 ±1.5°；动作 `Turn` 短 |
| 14 | `Sad` 难过（新） | EyeL .70, EyeR .68, EyeL/RSmile 0, IrisSize .12, Cheek .12, MouthForm -.52, MouthWidth -.25, MouthPucker .22, MouthOpenY .05, EyeBallX -.15, EyeBallY -.55, AngleY -6, AngleZ -10 | 头低、眼神垂；可配缓慢 `AngleX` 漂移 |
| 15 | `Sleepy` 困倦（新） | EyeL .42, EyeR .38, EyeL/RSmile .25, IrisSize -.05, Cheek .18, MouthForm -.10, MouthOpenY .30, MouthPucker .28, MouthWidth -.15, EyeBallY -.25, AngleZ 10, AngleX 3, BodyAngleZ 3 | 运行时叠加打哈欠（MouthOpenY 0.3→0.6→0.2 正弦 2s）；眨眼保留用乘法 |
| 16 | `Crying` 哭泣（新） | EyeL .55, EyeR .52, EyeL/RSmile 0, IrisSize .22, Cheek .55, MouthForm -.62, MouthWidth -.35, MouthPucker .48, MouthOpenY .32, EyeBallY -.40, EyeBallX .10, AngleZ -8, BodyAngleZ -2 | 运行时眼角“泪光”可用贴图/粒子；嘴微颤 |
| 17 | `Proud` 得意（新） | EyeL .72, EyeR .76, EyeL/RSmile .55, EyeRSmile .60, IrisSize .12, Cheek .28, MouthForm .78, MouthWidth .45, MouthOpenY .12, EyeBallY .28, AngleY 8, AngleZ -4 | 抬头挺胸；`Nod` 轻 |
| 18 | `Thinking` 思考（新） | EyeL .90, EyeR .80, EyeL/RSmile 0, EyeRSmile 0, IrisSize -.05, Cheek .08, MouthForm -.15, MouthPucker .45, MouthWidth -.25, MouthX .28, MouthOpenY .02, EyeBallX .55, EyeBallY .45, AngleX 8, AngleZ 6, BodyAngleX 2 | 运行时眼球左右扫视；小嘴微动 |
| 19 | `Scared` 害怕（新） | EyeL 1.14, EyeR 1.15, IrisSize -.38, Cheek .05, MouthForm -.45, MouthPucker .35, MouthWidth -.45, MouthOpenY .28, EyeBallX -.30, EyeBallY .15, AngleZ -6, BodyAngleZ -3 | 运行时快速微颤；瞳孔缩小（IrisSize 负） |

**可选再加 3 个**（想做到 22–23 个时）：
- `Cold` 冷漠：EyeL/ROpen .68, IrisSize -.10, MouthForm -.25, MouthWidth -.05, Cheek 0, EyeBallX -.4, AngleX -10, AngleZ 0；
- `Sigh` 无奈：EyeL/ROpen .75, EyeL/RSmile .15, MouthForm -.35, MouthOpenY .35, MouthPucker .40, MouthWidth -.20, AngleY -5, AngleZ 8, EyeBallX .30；
- `Mischief` 坏笑：EyeL .70, EyeR .85, EyeLRSmile .30/.55, IrisSize -.08, MouthForm .68, MouthX -.45, MouthWidth .35, Cheek .15, EyeBallX -.25, AngleY 3, AngleZ -6。

**实现与验收要点**：
- 现有 `Smile` 的 EyeOpen=0 会盖过眨眼；如果希望“开心仍眨眼”，把 `Smile` 改为 `EyeL/ROpen .15 + EyeL/RSmile 1 + MouthOpenY`，或保留闭眼笑、另用 `SoftSmile` 做睁眼笑。`EyeOpen` 上限是 1.18，别写 1.2+。
- 新增 exp3 要同步进 5 个模型的 `.model3.json`（或改为运行时组合，不改模型文件也行——如果 c20 用运行时表情层，可直接在 `moods.ts` 里放上表数值，由 `beforeModelUpdate` 平滑写入，切换瞬间不用重新加载模型；**扩展速度更快、不依赖 ZIP 里 exp3 数量**）。
- 运行时覆盖时，注意 `cheek` 滑块优先级：滑块非 null 时最后写 `ParamCheek`；`mouthOpen` 滑块只抬不降（现逻辑 `Math.max(current, mouthOpen)`）；`gaze` 在表情定义 `look` 时优先（参考 Sumus 优先级）。
- 每加一个心情，用 `window.__dwDebug.getParams(['ParamEyeLOpen','ParamEyeROpen','ParamMouthForm','ParamCheek','ParamIrisSize'])` 验证实际生效值，并截一张舞台 PNG 看区分度；没有眉毛参数，靠眼睛/嘴/腮红/头姿/粒子区分，**20 个心情里 8 个现有 + 新增 11 个已尽量把眼/嘴/头/腮红组合错开**。
- 节奏借鉴 Sumus：`FadeInTime≈.17`、`FadeOutTime≈.24`（现有 exp3 已是）；状态平滑 `k≈9/s`；瞬态反应（被摸头/戳脸颊）1.6–2.4s 自动回正；眨眼 2.2–5.4s + 18% 双眨 + 0.17s；Idle 微动作 6–12s。

### 9.4 交互 / 视觉可借鉴点（按优先级）

1. **头部锚点归一化鼠标 + 阻尼**（Sumus：`(x-headX)/(VW*.35)`，8/s；我们目前画布中心归一化 + 7/s）：把归一化中心改到角色头部投影位置（可用舞台高度固定比例或 `model.getBounds()` 算），y 范围略收窄；保留我们的 ±30° 真转头（比 Sumus ±2° 更强），但 **用叠加/混合代替绝对值覆盖**，让 Idle 自然摆动保留：
   ```ts
   const cur = core.getParameterValueById(id);
   core.setParameterValueById(id, clamp(cur + delta, min, max));
   ```
   或 `cur*(1-w)+target*w`；鼠标离开时目标回 0（现有 `reset`）。
2. **点击分区 + 台词 + 粒子**：把现在“整块舞台点击 → 下一句台词 + Nod”升级为分区：头（摸头 → `Smile`/`SoftSmile` + Nod + 爱心 5）、脸颊（`Blush` + 偏头 + blush 粒子）、身体（`SoftSmile`/`Smirk` + 晃动）、脚/腿（`Pout`/随机台词）；气泡锚定在角色头部屏幕位置（`model.toGlobal` 或舞台右上），CSS 弹簧出现 2.5–4s；粒子用 2D 覆盖层（星点 `lighter`、爱心 `source-over`，世界→屏幕跟随相机/尺寸；可见 §5.7 公式）。
3. **换装/表情切换粒子与闪白**：`burstSparkle(26/30)`、`burstHearts(5)`、`edgeSparkles` 阈值思路；情绪对应粒子（Love 爱心、Excited 星星、Angry 红色小火花/汗滴可用 CSS/emoji 或 canvas 圆点）。
4. **舞台光效**：我们已有 4 套 CSS 主题；可加：`canvas { filter: drop-shadow(0 0 22px var(--accent-b)) }`（轮廓光，注意手机性能）、径向暗角、缓慢移动的渐变/光斑（低分辨率 canvas 或 CSS `@keyframes`）、舞台缩略图用真实截图（180×101 JPEG/WebP）；主题切换 toast 提示（Sumus `setScene` 的 toast + Night 台词）。
5. **UI 细节**：隐藏 UI（`hideui`）、全屏、截图下载（PIXI `renderer.extract` 或 canvas `toDataURL`，文件名 `<name>_<outfit>.png`）、键盘快捷键（R/X/←/→/空格）、移动端底部抽屉（我们已有响应式，可加 `sheetMin` 最小化状态）、加载遮罩文案/进度（预取后可缩短）、换装后 `toast` 显示“已换上 <服装名>”。
6. **好感度/台词数据**：`characters.ts` 的 `lines` 可扩成 `lines: {greet, pat, cheek, body, outfitOn, outfitOff, ...}`；好感度条（localStorage 持久化，阈值参照 0/25/50/75/95）；随机台词数组 + 气泡。
7. **Idle 调度**：每 6–12s 在非忙碌且页面可见时随机触发一次小动作：轻微歪头（运行时 `AngleZ` 正弦 1.5s ±5°）、随机台词气泡（低概率）、`Nod` 短动作或眨眼/表情微闪；用户交互时取消（类比 `cancelIdle`）。
8. **性能**：
   - 保持 `DPR=min(devicePixelRatio,2)`；切标签页暂停 ticker/预取；避免每帧 setState；
   - 衣柜缩略图 `/showcase/*.png`（600–800px，500KB+）转 WebP 256px（约 10–20KB）可显著加快落地页/面板；
   - 预取文件加 `Cache-Control: immutable`；模型缓存 + LRU 实例（最多 1–2 个）避免显存爆炸（我们每个模型 2048 贴图 ~16MB 级别，比 Sumus 200MB+ 轻得多，但 5 个全常驻仍不必要）；
   - 粒子层 rAF 仅在有粒子时运行，DPR 限制 2。

### 9.5 验收清单（给实现/测试）

- [ ] 换装：点击任意衣柜项，无整屏 loading 遮罩；从点击到新模型完全显示 < 700ms（本地缓存后 < 400ms）；过渡期间无闪烁/黑帧/双重轮廓；console 0 error。
- [ ] 换装保留状态：切换前选的 `activeMood`（如 `Love`）、`cheek` 滑块、`mouthOpen`、舞台主题、鼠标跟随时角度在切换后保持；`__dwDebug.getParams` 验证。
- [ ] 表情：20 个按钮逐个点击，`frameSnapshot` 关键参数与表一致；切换平滑（无跳变）；闭眼类仍能正常眨眼（或明确标注闭眼不眨）；自动回正/瞬态反应不影响常驻心情。
- [ ] 交互：鼠标跟随无抖动/无过冲；离开舞台回正；点击分区触发对应表情/气泡/粒子；移动端触摸不触发页面滚动（canvas `touch-action:none` 已有）。
- [ ] 性能：手机视口 390×844 canvas 渲染正常、`opaqueRatio() > 0`、无横向溢出；切页/切标签后暂停或降耗；落地页首屏不等待模型预取。
- [ ] 无回归：下载 ZIP 仍是 21 文件真 Cubism 包；exp3 增补后 ZIP 与 VTS 兼容检查（参数 Id 全部有效）。

---

## 10. 附录

### 10.1 关键代码位置索引

| 主题 | 文件:行 |
|---|---|
| GLSL `VS`（头转/发链/配饰/挥手/呼吸/重心/squash/skew） | `raw/silk-script-0.js:3–59` |
| GLSL `FS`（face/legwear/halo glow/scene relight） | `raw/silk-script-0.js:60–274` |
| GLSL `BGVS` / `BGFS` | `raw/silk-script-0.js:275–335` |
| 角色配置 `CH` / 台词 | `raw/silk-script-1.js:8–37` |
| 袜型表 `ST` | `raw/silk-script-1.js:39–61` |
| GL 初始化、网格、纹理上传 | `raw/silk-script-1.js:63–82` |
| 状态 `W/UI/F/CAM/PAR` | `raw/silk-script-1.js:83–92` |
| 视图/转向 `VIEWK/frameFor/faceMode/stepDir/turnTo` | `raw/silk-script-1.js:93–112` |
| 相机/坐标换算 | `raw/silk-script-1.js:113–134` |
| 腿几何/罐坐标 `canon/legAt/onBody` | `raw/silk-script-1.js:129–134` |
| 穿脱动画 `startOff/startOn/pick/stepRoll` | `raw/silk-script-1.js:135–177` |
| 表情 `setFace/stepFace` | `raw/silk-script-1.js:178–192` |
| 发链物理 `stepPhys/kick/bounce/tug` | `raw/silk-script-1.js:193–220` |
| 行走/待机 `walkTo/stepWalk/stepIdle` | `raw/silk-script-1.js:221–266` |
| 动作 `doWave/doTwirl/doPose/doLook/stepAct` | `raw/silk-script-1.js:267–275` |
| 好感度 | `raw/silk-script-1.js:276–278` |
| 2D 粒子 `edgeSparkles/burstHearts/stepFx` | `raw/silk-script-1.js:279–291` |
| 气泡/`say/toast` | `raw/silk-script-1.js:292–298` |
| `drawChar` 与 `render` | `raw/silk-script-1.js:299–362` |
| 缩略图 `renderSwatches` | `raw/silk-script-1.js:363–377` |
| 面板/按钮/滑杆/键盘/拖拽/滚轮 | `raw/silk-script-1.js:378–506` |
| 帧循环 | `raw/silk-script-1.js:507–527` |
| 启动/资源/角色切换 `loadChar/applyChar/switchChar` | `raw/silk-script-1.js:528–566` |
| METAS 几何数据 | `raw/silk-script-1.js:7`（102.8 KB JSON）；可用 `python3` 解析核对字段 |

### 10.2 复现命令

```bash
cd /root/.pots/bots/xiaoguo/workspace/sumus-research
# 1) 确认完整 artifact 与 c18 原始抓取一致（4,805,672 bytes）
sha256sum raw/silk-and-shade.artifact.html artifact-full.html
# 2) 无头离线运行 + 截图（需要 /tmp/pwtest 的 playwright-core 与 /root/.cache/ms-playwright/chromium-1259）
node verify-artifact.mjs
# 3) 查看可读化脚本（已去掉 base64；第 7 行是 METAS）
sed -n '1,120p' raw/silk-script-1.js
cat raw/silk-script-0.js
# 4) 核对 leg/dil 编码（Pillow）
python3 - <<'PY'
from PIL import Image
for p in ['raw/artifact_images/A_front_leg.png','raw/artifact_images/A_front_dil.png']:
    im=Image.open(p); print(p, im.size, im.mode, im.getextrema())
PY
# 5) 重新抓取（若需要）：见 teardown.md §6 的 curl 命令（asset_5?mode=interactive）
```

### 10.3 边界与未解

- **未验证真机 GPU 上的实际 FPS/首屏时间**：无头环境只有 SwiftShader（~1 fps），8.9 s 仅作流程耗时证据；真机推测首屏 1–2 s、帧率 60（几何极轻，主要看纹理带宽与高分屏填充）。
- **METAS/leg/dil 的原始生成脚本不在 artifact 内**：本文的编码规则是从像素规律 + shader 反推（例如 B 通道 = 宽度px/200×255 在 8px 细腿处有 ±5 误差，可能是脚本用了最小宽度/四舍五入）；如果需要自己生成同款遮罩，按 §3.2 公式实现即可。
- **`METAS.dx`、`q.y -= uAcc.y*30*d*d*w*0`、`texture(uGar...)` 在层 1 的绑定等属于死代码/未用字段**；B 的 `p_hip` 视图 `tails:null` 却仍会在 `drawChar` 里走 tails 分支绑定空纹理（实际画不出东西，无报错）——不影响运行，但说明 artifact 是迭代产物。
- Sumus 登录后生成流程、`.moc3/.cmo3` 导出真伪、其他 artifact 的服装/表情实现仍需注册/其他样例才能验证（见 `teardown.md §7`）；本报告只针对公开可玩的 `Silk & Shade`。
- 织梦侧的 20 心情数值基于参数存在性与范围推导，**未逐项跑过视觉验证**（c20 可直接接入后用截图/区分度检查微调；尤其是 `MouthWidth/MouthPucker/MouthX` 在 12 部件草稿模型上的实际形变幅度可能较弱，必要时以 Eye/Cheek/角度为主区分）。
