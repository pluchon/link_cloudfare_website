# 项目说明（给后续 AI / 开发者）

> 本文件是本仓库**唯一**的架构与约束说明；以下描述的是**当前已上线现状**，动手前先看第 3 节硬约束。

---

## 1. 项目概览

个人博客 + 学习资料站（纯静态、无登录态、无数据库、无评论区）。

| 项 | 值 |
|----|-----|
| 站点名 | 儒雅的诺诺的学习基地 |
| 副标题 | AI Coding 与日常学习的分享 |
| 正式 URL | `https://www.nuonuoya.cn`（主站用 `www`） |
| GitHub | `git@github.com:pluchon/link_cloudfare_website.git`（分支 `main`） |
| 托管 | Cloudflare Pages 项目 `link-cloudfare-website`（推 `main` 约 1 分钟自动上线） |

---

## 2. 基建与环境

- Astro 5 静态站（`output: 'static'`），`npm run build` 先跑 `scripts/check-dates.mjs` 再生成 `dist/`（Cloudflare Pages 为浅克隆，补全 git 历史失败则中止构建）。
- **核心技术栈**：Astro 5 静态站（`output: 'static'`）+ Preact Islands（`@astrojs/preact`）+ Tailwind CSS v4（`@tailwindcss/vite`）+ `three`（仅允许在 `/door/`、3D 书房及 3D 小游戏页使用，其他页面禁止 import）+ `opencc-js` + `vite-plugin-glsl` + `@astrojs/sitemap`。`npm run build` 先跑 `scripts/check-dates.mjs` 再生成 `dist/`（Cloudflare Pages 为浅克隆，补全 git 历史失败则中止构建）。
- **工程防护网与路径别名**：使用 `npm run check`（`astro check` + `tsc -p functions/tsconfig.json --noEmit` + Biome）、`npm run lint`（Biome）与 Vitest（Windows 下必须固定 `npx vitest run --maxWorkers=1`）；路径别名统一为 `@/*`、`@config/*`、`@shared/*`、`@features/*`。
- `astro.config.mjs` 的 `vite.optimizeDeps.include` 预构建了 `three` 及全站用到的一批 `three/addons/*` 子模块；若本地 `astro dev` 运行期间执行过 `build` 或重优化导致 `504 Outdated Optimize Dep`，停掉 dev、删 `node_modules/.vite` 再重启即可。
- `public/_routes.json` 将 `/_astro/*` 等静态资源目录排除在 Pages Functions 之外以节省免费调用额度；新增纯静态资源目录时记得同步加入。
- **DNS 与 Turnstile 闸门**：阿里云 DNS **NS 不迁入 Cloudflare**（`www` CNAME → Pages，裸域 `@` 301 → `www`，保留 `_dnsauth` TXT）。闸门逻辑全在 `functions/` 内（`functions/_middleware.ts` + `functions/api/turnstile-verify.ts` + `functions/_lib/gate.ts`，签名工具必须留在 `functions/` 内），`src/pages/gate.astro` 只保留居中 Turnstile，无装饰卡片。两项 Secret 未配齐时故意放行；本地 `astro dev` 不跑 Functions。探针：`public/__deploy_probe.txt` → `deploy-ok`。

**Pages 环境变量**：`PUBLIC_TURNSTILE_SITE_KEY`、`TURNSTILE_SECRET_KEY`（Secret）、`GATE_COOKIE_SECRET`（Secret）、`NODE_VERSION=22`。

---

## 3. 硬约束（必须遵守）

1. **纯静态 Astro + Markdown**，无后端、无自建数据库（游戏成绩仅存 `localStorage`）。
2. **阿里云 NS 保持不动**；`wrangler.toml` 仅保留 `pages_build_output_dir = "dist"`；不改成 Workers SPA deploy 形态（会导致 Functions 失效与全路径回退首页）。
3. **图片 / 音频一律 OSS 图床外链**，不建 `public/uploads/`、不用 R2；Markdown 里写完整 `https://...` URL（例外：3D 书房 4 张轻量无缝材质贴图放 `public/room/tex/`）。
4. **不加载任何 Web 字体**（含 `/door/` 装饰字母也走系统栈），零 FOUT、零外部字体请求。
5. **全站发丝线视觉**：仅用 1px 发丝线分隔，禁用卡片阴影、大圆角、大色块、渐变填充；朱红 `#C6462F` 仅用于交互反馈。
6. **动效仅响应交互或滚动，禁用自循环 `@keyframes`**（仅三处例外：首页连线流光点、首页 `TargetCursor` 空闲慢转、`/door/` 吸积盘旋转）。时长走 `--dur-1/2/3` + `--stagger` token；`prefers-reduced-motion` 下压缩时长而非一刀切 `animation: none`。
7. 不提交密钥、不提交 `ssl/`、不提交 `console.log`；Windows PowerShell 下提交 commit 使用普通 `-m` 或 PowerShell here-string，不用 bash HEREDOC。
8. **样式与组件规范**：新增与改造页面/浮层优先使用 **Tailwind CSS v4 原子类**（绑定 `src/shared/styles/tailwind.css` 的 `@theme inline` 语义令牌）+ Preact Islands，尽量少手写大段原生 CSS。

### 工程重构与架构铁律（防屎山底线）

1. **先搭防护网，再动刀**：先配置/验证类型检查（`astro check` / `tsc`）、代码规范（Biome）与核心纯函数单元测试（Vitest），明确不可破坏的外部契约（路由、OSS 资源路径、`localStorage` / `Cache Storage` 键名），每步改完必跑全量检查与构建。
2. **纯重构边界：绝不夹带新功能**：架构优化只改内部组织、消除重复和耦合，保持页面功能、视觉样式与用户交互 100% 不变，不擅自加功能、不改文案和设计。
3. **三层目录解耦（Pages → Features → Shared）**：`src/pages/` 保持轻量，只负责路由与页面组装；`src/features/` 按功能域高内聚拆分（如搜索、主题切换、门户场景等）；`src/shared/` 抽离跨模块复用层（工具函数、生命周期清理、OSS 资产映射、公共 3D/Shader 模块），并将大段内联着色器独立为 `.glsl` 文件。
4. **消除重复与清理僵尸资产**：统一分散的存储读写、随机数、DOM 转义、WebGL 能力检测等公共逻辑；彻底清理未被引用的旧脚本、图标和大体积死图。
5. **干净收口与环境一致性**：所有改动在 `check + test + build` 全绿后整理为清晰提交；若涉及跨平台静态部署（如 Cloudflare Pages），锁文件（`package-lock.json`）需保证包含 Linux 原生可选依赖（本地恢复依赖优先用 `npm ci` 不篡改锁文件），防止云端 `npm ci` 报错。

---

## 4. 零 frontmatter 内容管线与路由

`src/loaders/plain-markdown.ts` 直接从 Markdown 推断元信息，**文章不写 frontmatter**（格式模板见 `src/content/{content,profile,notice,game}_format.md`）：

| 元信息 | 来源 |
|--------|------|
| 标题 / 简介 | 第一个 `#` 一级标题 / 紧跟标题的首个 `>` 引用块（正文后续引用不受影响） |
| 分类 / 草稿 | 所在子文件夹名 / 文件名以 `_` 开头 |
| 日期 | 元信息区 `date: YYYY-MM-DD[ HH:mm]`（按 `Asia/Taipei`） > 文件名 `YYYY-MM-DD-` > `git log --follow` 首次提交 > mtime |
| 标签 / 封面 | 任意 `tags: [甲, 乙]` / 元信息区首图或正文首图 |
| 外链与媒体 | `github:`（多仓库可加名称前缀）、`bilibili:`、`music:`（OSS `personal_website_music/`）、`speech:`（OSS `personal_website_speech/`） |

- **发布时间手写规则**：每篇文章带 `> date:`，改错字或修图链**不要顺手改 `date` 行**，仅重大更新由用户手动改；`gitDate()` 遇 `.git/index.lock` 竞争失败时重试并回退缓存，不轻易回退 mtime。
- **集合与路由**：`project` / `tool` / `explore` / `daily` / `xiaomeng` 保持目录名、集合名、URL 三者严格一致；`profile` → `/about/`、`notice` → `/notice/`；新增分类同步改 5 处：`content.config.ts`、`lib/content.ts`、`config/site.ts`、`pages/<kind>/`、`sitemap.xml.ts`。分类改名由 `functions/_middleware.ts` 的 `RENAMED` 表 301 重定向。

---

## 5–6. 首页、门户与 3D 书房（约束摘要；现状详述见 `docs/site-architecture.md`，改这些模块前先读）

- 3D 书房已独立为全站首页 `/`（`src/pages/index.astro` + `src/features/study-room/*` + `src/room/*`），单画布固定站位 360° 自由视角（拖拽转向与手指方向一致、滚轮/双指捏合调 FOV、底栏快捷聚焦与回退平滑过渡）；`src/room/assets.json` 指向 OSS 上的 Draco 压缩 GLB（`public/room/draco/` 本地 WASM 解码器）与 5 套 Cycles OIDN 光照贴图（黎明/正午/拉帘正午/黄昏/夜晚），本地 `astro dev` 由 `astro.config.mjs` 的 `devRoomAssetsPlugin` 直出 `scripts/room-blender/out/` 避开局域网 OSS 防盗链。建模遵循 **路线 A**（Blender 5.3 无头模块化 `scripts/room-blender/room_pkg/` + `.blend` 存档 + Cycles 多角度自检）；`TimeDial` 采用固定尺寸卡片、双时针（当前不动 / 目标拖拽）、跨天 `+ N日` 预留槽位与拖拽冻结主题；望远镜点击分两段平滑飞入目镜（夜晚经黑洞过渡直达 `/door/`，白天置灰提示）。
- `/door/`（斯隆长城与基地黑洞）：基地黑洞与斯隆长城 5 系星图（`base` / `gallery` / `tags` / `about` / `game`，已移除 `study`）融合于同一连续对数尺度深空场景（右侧滑尺 `6 Rs -> 1.4 Gly`，触屏 `>= 48px` 热区、原地免跳变抓取、`1:1` 触控杠杆与实时刻度浮标）；`sky()` 单一调用点无分支混色；黑洞引力透镜尾段采用 C¹ 连续 Schwarzschild 积分消除外环接缝；自适应像素比统一在下一帧 `render()` 前应用 `setSize()` 防止清空缓冲黑闪；终端数据构建时写入，禁 iframe；灯光须开启 `layers.enable(IMAGE_LAYER)`。

---

## 7. 其余页面与全站通用规范

- **列表 / 搜索 / 标签**：五个分类与 `/tags/[tag]/` 共用 `ListLayout`（每页 5 条）+ 构建期预编码零字典检索（`devDependencies` 的 `pinyin-pro` 经 `src/lib/search-index.ts` 按上下文生成逐字拼音序列并写入首屏索引与懒加载 `/search/<kind>.json`，客户端 `src/lib/search-engine.ts` 支持繁简全半角逐字折叠、全拼/首字母/中拼混输、注音 `ㄅㄆㄇㄈ` 实时折算、普通话模糊音及短字段 Damerau-Levenshtein 拼写容错，并精准 `<mark>` 高亮回原汉字下标）；`PageBackdrop` 不加模糊和额外遮罩，统一 `quality,q_85`；`/tags/` 单页不分页（老链接 `/tags/page/N/` 由中间件 301），拼音首字母分组默认展示 3 行并复用同一套检索与高亮筛选。
- **详情页与音频**（`ArticleLayout` + `MusicBar`）：`preload="none"` 点前不下载，伴奏循环、朗读播完即停，换页时务必停掉旧音频，合成脚本在 `scripts/speech/`；禁跳动音柱。
- **公告栏**（`NoticeLayout`、`src/content/notice/`）：仅从顶栏小铃铛进入（不进 `ContentKind`/导图/RSS）；三栏布局，`tags` 含「置顶」置前，铃铛红点与 `NEW` 共用 `data-new-since` 按最新一篇 24h 内客户端计算；支持 ```` ```xiaomeng ```` / ```` ```post ```` / ```` ```link ```` 嵌入；正文图共用 `lightbox.ts` 放大（头图及外链图不放大）。
- **Markdown 渲染约束**：
  - ```` ```mermaid ```` 经 `remark-mermaid` 转为 `<pre class="mermaid">`，由 `MermaidRenderer.astro` 懒加载 jsDelivr ESM，配 **`htmlLabels: false`** 防裁切；**严禁定义全局 `.label` 工具类**，否则劫持 Mermaid 节点文字（本站此类改用 `.eyebrow`）；图内边标签避免裸写 `<`/`>`。
  - 触屏下代码块改为折叠 `22rem` + 展开按钮，不用内部 `overflow-y` + `overscroll-behavior: contain` 以免吃掉页面滑动。

---

## 8. 游戏大厅（`/game/`）与画廊（`/gallery/`）

均仅从顶栏图标进入，不进 `ContentKind`/导图/RSS。

- **游戏与画廊约束**（详述见 `docs/site-architecture.md`）：
  - 游戏成绩仅存 `localStorage`；重生成音频前先关闭本地游戏页；用 `py -3.14` 跑 `scripts/game-audio/upload.py` 覆盖传 OSS 并带 `?v=`，`scripts/game-audio/out/` 不入库。
  - 鹈鹕骑车：开发代码集中在 `src/features/pelican/`，现用群岛运行时代码隔离在 `earth-v2/`。新地图使用 Blender 图形界面维护 .blend 源工程，Python 仅辅助建模和校验，保留现有上传工具。此约定仅适用于鹈鹕骑车，不改变书房管线。自定义几何体必须有法线；点光源复用 `world.lamp`；画质只降不升。（`星海漫游` 已于 2026-12 下线移除）
  - 画廊：清单 `src/content/gallery.json`，分类限定 `插画`/`漫画`/`海报`/`角色立绘`/`常服设定`/`头像特写`；透明底设定设 `cutout: true`；每条 `summary` 单行（约 24～32 字、不超过 36 字）；角色设定与常服不画「call-out 拆分图」，统一画完整穿戴效果。
- **角色设定与生图作画规范**（`nuonuo_role/` 与 `xiaomeng_role/`）：
  - **画风底线**（2026-11-29 改版）：清新萌系日漫插画风，正常动漫比例的小个子（诺诺约 5 头身、小萌约 4.5 头身，不画圆滚滚的 Q 版），很细的淡紫描边、清透浅色平涂与少量柔和阴影；旧 Q 版图仅作归档，不作身份参考图（会把脸带回 Q 版）；**零颗粒噪点、零纸纹杂斑、零脏影**。
  - **姐妹锚点**：姐姐诺诺为浅紫白及腰长发、纯紫瞳、仅头顶一对白猫耳（无人类耳）、自身右侧（正面看画面左侧）五瓣粉花夹 + 淡紫发带、白卷尾尖系粉缎带与玫瑰粉圆铃铛；亲妹妹小萌矮半头、及肩微卷发 + 头顶小呆毛、同款白猫耳无人类耳、自身左侧（正面看画面右侧）四瓣小白花夹 + 柔粉发带、尾尖柔粉蝴蝶结 + 浅金星形铃铛；同框严禁画反长幼或串饰。
  - **尾巴自然度**：正/侧/背三视图及场景图中，猫尾巴必须从腰后尾椎、裙摆下缘自然探出（背面由裙摆自然遮住尾根），**严禁像贴纸一样直接粘在衣服表面**。
  - **表情与氛围**：日常插画/漫画/头像优先使用鲜活卡哇伊的猫娘小表情（小得意挑眉、纯紫瞳内星形高光、俏皮小虎牙笑、饱满柔粉腮红、软萌眯眼害羞笑），可少量点缀四角星芒、淡紫猫爪印与小爱心；借鉴外部梗图时**仅参考神态与装饰，严禁混入外部角色特征**（不异瞳、不串角色）。
  - **生图工作流**：用 `py -3.14 scripts/image-gen/openrouter_image.py` 经 OpenRouter `POST /api/v1/images`（密钥读用户环境变量 `OPENROUTER_API_KEY`，不落盘、不打印）调用 GPT Image 2.6：`openai/gpt-image-2.6-flare` 快速出构图草稿，`openai/gpt-image-2.6-sunburst` 出定稿与多轮一致性编辑；角色设定图经 `input_references`（base64 data URL，最多 16 张）作身份锚点，交代简洁自然的中文要求让模型自主构思细节；临时成图放 `test-output/`，记录每张返回的 `usage.cost`；成图须逐张目视复核，透明底设定（`background: transparent` + png/webp）额外校验 RGBA Alpha 通道。

---

## 9. 发布验收清单

- [ ] `npm run build` 无报错，`git status` 无 `console.log` / 密钥 / 本地临时音频图产物
- [ ] 无痕访问经 `/gate/`（极简居中）验证进站；`__deploy_probe.txt` 为 `deploy-ok`
- [ ] 四套主题色 × 深浅色完整，首页 3D 书房拖拽/缩放/聚焦、`TimeDial` 昼夜切换与望远镜目镜正常
- [ ] 375px / 320px 窄屏无横向溢出；列表搜索、标签拼音分组、文章目录/Mermaid/MusicBar、公告红点与嵌入卡片正常
- [ ] `/door/`、两款小游戏（果冻 2048、鹈鹕骑车）桌面与触屏均正常渲染、无控制台与 WebGL 报错，所有图片/音频均为 OSS 外链

---

## 10. 参考

- 线条骨架气质参考（不抄暖米色与字体）：https://jasonai.me
- Cloudflare Pages 自定义域 & Turnstile siteverify 文档
