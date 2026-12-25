# 儒雅的诺诺的学习基地 · 仓库指南

适用于本仓库。站点是 Astro 5 静态博客与学习资料站，使用 Markdown、Preact Islands、Tailwind CSS v4 和 Three.js。本站没有登录、数据库或评论后端。已发布版本以 Cloudflare Pages 的部署记录为准，本地 `main` 可能领先线上。

## 开发与验证

- 使用 Node.js 22（见 `.nvmrc`）。恢复依赖用 `npm ci`。更新锁文件时保留 Linux 原生可选依赖，避免 Pages 构建失败。
- `npm run dev` 默认监听 `127.0.0.1:4321`。本地 Astro 不运行 Pages Functions。若遇 `504 Outdated Optimize Dep`，停掉 dev，清理本项目的 `node_modules/.vite` 后重启。
- 重构前记录检查基线。每个可独立验证的步骤完成后运行下列命令。先核对已有告警，再处理新增问题。

```powershell
npm run check
npm run lint
npx vitest run --maxWorkers=1
npm run build
```

- `check` 依次执行 Astro、Functions 类型检查及完整 `lint`。`lint` 检查 `src`、`functions` 和 `tests`，保留作者手写 Markdown 排版。Windows 下 Vitest 固定单 worker。
- 构建先执行 [日期检查](scripts/check-dates.mjs)，再由 Astro 输出 `dist/`。五个文章集合、公告和游戏的已发布 Markdown 缺少手写日期时构建失败。检查跳过草稿和个人简介，无需补全 Git 历史。
- 排查 Biome 告警用 `npm run lint -- --max-diagnostics=none`。优先核实 DOM 查询与非空断言的前提。改 CSS 优先级或移除 `!important` 前检查隐藏状态、触控穿透与减弱动效。
- 类型检查、测试与构建通过后再分批提交。检查 diff，排除密钥、`ssl/`、`console.log`、临时图片和音频。**推送 `main` 会自动部署，只有用户明确要求发布或推送时才执行。**

## Gemini / Antigravity 接手本仓库

沿用个人全局规则。仓库只维护这份 `AGENTS.md`。接续任务或压缩上下文后，先用 `git status -sb`、`git diff` 和最近提交确认已完成的范围。历史摘要中的路径、测试结果和部署状态只作线索。

- 改动前定位当前入口、实际调用方和对应测试。引用新 API 前对照 `package.json`、锁文件和已安装包的导出或类型，尤其是 Astro 5、Preact 和 Three.js。找不到符号时先查别名、重导出和动态加载，不要凭名称补一个同名实现或虚构配置。
- 分清构建期、浏览器和 Pages Functions。构建时解析 Markdown、生成搜索索引并写入门户终端数据。浏览器只消费公开数据，禁止把 Node 模块或服务端密钥引入客户端。不要手改 `dist/`、`.astro/` 来修复源文件问题。
- 改动时按下表追到数据源。保留已有入口，避免为同一功能创建第二套状态、监听器、渲染循环或资源清单。

| 改动 | 先查哪里 | 最小回归 |
| --- | --- | --- |
| 文章、画廊、游戏大厅 | `src/layouts/`、`src/features/{article,gallery,game-lobby}/client.ts` | 进入 → 离开 → 返回。每个普通代码块一个复制按钮，Mermaid 零个。画廊与大厅一次点击只打开一次 |
| 检索 | `src/lib/search-alphabet.ts` 的 `RE_ZH`、`search-index.ts`、`search-engine.ts` | 在项目页逐字输入 `meng部落`，确认 `meng` 阶段不卡死，完整输入后高亮「萌部落」。核对 JSON 与原文 UTF-16 下标 |
| 门户 | `src/shared/cosmos/nodes.ts` 的星图节点、`src/door/probes.ts` 的分类探测器 | 区分星系与分类。核对微缩图、场景命中、目的链接和返回 |
| 书房 | `src/room/assets.json` → `src/shared/assets/room.ts` → `src/features/study-room/load-assets.ts` | dev 本地映射与构建后的 OSS 路径分别核对。窄屏转向、取书、回退时检查遮挡和点击 |
| 旧链接、闸门 | `functions/_middleware.ts`、`functions/_lib/gate.ts`、`tests/pages.test.mjs` | 覆盖重定向顺序、查询串与会话。Astro 预览不执行 Functions |

## Code Review Rules

- 依赖方向为 `src/pages/` → `src/features/` → `src/shared/`。页面组装数据与视图，交互放在现有功能入口，状态由创建它的模块管理。先查 `src/shared/utils/` 和 `src/shared/assets/`。别名见 `tsconfig.json`。
- 禁止 `shared` 导入 `features` 或 `pages`，禁止 `features` 导入 `pages`。[架构测试](tests/architecture.test.mjs) 检查 JS、TS 直接导入。手查 Astro 脚本、动态路径和重导出链，避免绕过边界。跨功能只传必要的数据、回调或类型。
- `BaseLayout` 页面用 [onPageMount](src/shared/utils/lifecycle.ts)。参照[文章页](src/features/article/client.ts)，先判断根元素，离页释放全局监听器、观察器、动画帧、音频与 GPU 资源。异步完成后确认挂载实例仍有效。禁止新增 `window.__*` 判重标记。`/door/` 为独立 HTML 入口。
- 只有首页书房、`/door/` 和 3D 小游戏页可加载 Three.js。改动 3D、游戏或画廊前先读[实现细节](docs/site-architecture.md)。场景入口协调加载、更新、渲染与释放。取景、热点、资源和画质策略分开，大段着色器放 `.glsl`。帧循环复用向量与矩阵，静止时跳过重复计算。书房与门户共用 [RenderScale](src/shared/utils/render-scale.ts)，游戏保持只降档。
- 纯重构保留路由、重定向、OSS 路径、存储与缓存键、文案、画面和操作。缺陷修复及画质调整分开提交。删除资源前核对代码、Markdown、动态路径、构建和上传脚本。
- 评审先看测试差异。缺陷用例要能复现旧行为并验证修复。禁止删减断言、跳过失败用例、用固定返回值替代被测逻辑，或用 `any`、`@ts-ignore`、放宽 Biome 和测试范围换取通过。外部数据在入口校验并收窄类型。
- 交付时列出实际运行的检查、页面路径与操作结果。区分未执行、失败和已有告警。Canvas 和着色器改动需浏览器查看画面与控制台。性能结论注明机位、视口和指标，三角形数量不能换算成真机帧率。

## UI 与资源

- 优先使用 Tailwind v4 和 [语义令牌](src/shared/styles/tailwind.css)。使用系统字体和 1px 发丝线，禁用 Web 字体、卡片阴影、大圆角、大色块和渐变填充。朱红 `#C6462F` 仅用于交互反馈。
- 动效由交互或滚动触发。自循环关键帧例外限于首页连线流光、TargetCursor 空闲慢转和门户吸积盘。使用 `--dur-1/2/3`、`--stagger`，减弱动效模式下压缩时长。
- 图片和音频使用阿里云 OSS 完整 HTTPS 地址。仅书房四张无缝材质可放在 `public/room/tex/`。不建 `public/uploads/`，不用 R2。新增纯静态资源目录同步更新 `public/_routes.json`。
- UI 改动覆盖 320px、375px、桌面、四套配色及深浅模式。检查窄屏溢出、触控目标、返回导航和控制台。模拟窗口的帧率不能代替手机实测。

## 内容和路由

- 内容不写 frontmatter。先读 `src/content/{content,profile,notice,game}_format.md` 中对应模板。加载器在 `src/loaders/plain-markdown.ts`，解析规则在 `src/loaders/meta-parser.ts`。
- 首个一级标题为标题，紧随其后的首个引用块为简介。子目录决定分类，文件名以 `_` 开头即草稿。每篇文章写 `> date: YYYY-MM-DD[ HH:mm]`，时区 Asia/Taipei。校对和修图链保留原日期，重大更新由用户手动改。保留文件名、Git 首次提交和 mtime 的日期回退顺序。
- `project`、`tool`、`explore`、`daily`、`xiaomeng` 的目录、集合与 URL 同名。分类变更同步检查 `src/content.config.ts`、`src/lib/content.ts`、`src/config/site.ts`、`src/pages/[kind]/`、搜索、RSS 及 `astro.config.mjs` 的 sitemap 集成。旧链接在 `functions/_middleware.ts` 的 `RENAMED` 中保留 301。
- `profile` 对应 `/about/`。公告、游戏与画廊不进 `ContentKind` 或 RSS。公告由铃铛进入，保留置顶、24 小时红点与 NEW、xiaomeng/post/link 嵌入以及正文图片放大规则。
- 分类与标签详情共用 `ListLayout`，每页 5 条。`/tags/` 单页按拼音分组，默认 3 行。检索修改要同时验证 `search-index.ts`、`search-engine.ts`、`/search/<kind>.json` 和原文高亮位置。保留拼音、注音、繁简、混输及容错。PageBackdrop 不加遮罩和模糊，使用 `quality,q_85`。
- Mermaid 保持 `htmlLabels: false`，禁用全局 `.label`，用 `.eyebrow`。边标签避免裸写尖括号。触屏代码块按 22rem 折叠并提供展开按钮，避免嵌套纵向滚动。
- MusicBar 保持 `preload="none"`，点击前不下载。伴奏循环，朗读播完即停，离页停掉旧音频。保留 OSS 的 `personal_website_music/` 与 `personal_website_speech/` 路径，不加跳动音柱。

## 3D 场景

| 场景 | 入口与资产 | 必须保留和验证 |
| --- | --- | --- |
| 书房 `/` | `src/pages/index.astro`、`src/features/study-room/`、`src/room/` | 360° 同向转视角、滚轮和捏合、书架取景与回退、窗帘、TimeDial 跨日与主题冻结、望远镜两段飞入及昼夜分流 |
| 门户 `/door/` | `src/pages/door.astro`、`src/features/door/`、`src/door/`、`src/shared/cosmos/` | 基地和五系共用连续对数尺度，6 Rs 至 1.4 Gly。触控热区至少 48px，滑尺原地抓取、1:1 拖拽、实时浮标。终端数据构建期写入，禁 iframe |
| 鹈鹕骑车 | `src/features/pelican/`，现有群岛在 `earth-v2/` | 自定义几何体有法线，复用 `world.lamp`，游戏画质只降不升。新地图用 Blender 图形界面维护 .blend，Python 辅助建模和校验 |

- 书房保留 Blender 5.3 无头管线 `scripts/room-blender/room_pkg/`、.blend 存档和 Cycles 多角度自检。前端读 `src/room/assets.json`，使用本地 Draco 解码器和五套光照图。dev 由 `astro.config.mjs` 映射到 `scripts/room-blender/out/`。
- 门户保留单一 `sky()` 调用点、C¹ 连续透镜尾段和 `layers.enable(IMAGE_LAYER)`。自适应分辨率在下一帧渲染前应用，避免黑闪。回归检查甲板、星图、星系近景与返回。
- 游戏成绩仅存 localStorage，音频复用 `src/game/audio-cache.ts`。重生成前关闭本地游戏页。使用 `py -3.14 scripts/game-audio/upload.py` 更新 OSS 和版本参数，本地 `out/` 不入库。

## 画廊与角色

- 清单 `src/content/gallery.json`。分类仅限插画、漫画、海报、角色立绘、常服设定、头像特写。透明底标 `cutout: true`。简介单行，建议 24～32 字，最多 36 字。设定展示完整穿戴效果，不画拆分图。
- 参考 `nuonuo_role/`、`xiaomeng_role/` 的现行设定。清新萌系日漫、极细淡紫线、浅色平涂与柔和阴影，无纸纹、颗粒和脏影。旧 Q 版仅归档。表情鲜活，外部梗图只借鉴神态与装饰。
- 姐姐诺诺约 5 头身，浅紫白及腰长发、纯紫瞳，自身右侧五瓣粉花与淡紫发带，白卷尾尖系粉缎带与玫瑰粉圆铃。妹妹小萌约 4.5 头身，矮半头，及肩微卷发与小呆毛，自身左侧四瓣白花与柔粉发带，尾尖柔粉蝴蝶结与浅金星铃。两人均只有一对白猫耳，无人耳。尾巴从尾椎经裙摆下缘自然探出，背面遮住尾根。
- 角色图工作流见 `scripts/image-gen/openrouter_image.py`。用 `py -3.14`，从环境读取 `OPENROUTER_API_KEY`，不打印或落盘。GPT Image 2.6 使用 flare 起稿、sunburst 定稿，最多 16 张身份参考。临时图放 `test-output/`，记录每张 `usage.cost`，逐张目检并核对透明图 Alpha。

## 发布边界

- 正式站 https://www.nuonuoya.cn 使用 Cloudflare Pages 项目 `link-cloudfare-website`。保留阿里云 NS、www CNAME、裸域到 www 的 301 和 `_dnsauth` TXT。保持 `wrangler.toml` 的 Pages 输出 `dist`，禁止改为 Workers SPA 回退。
- Turnstile 中间件、验证和签名全部留在 `functions/`。站点键为 `PUBLIC_TURNSTILE_SITE_KEY`。任一服务端密钥 `TURNSTILE_SECRET_KEY`、`GATE_COOKIE_SECRET` 缺失时按设计放行。`/gate/` 只保留居中验证。
- 发布验收用无痕窗口核对闸门与 `/__deploy_probe.txt` 的 `deploy-ok`。检查列表搜索、标签、文章目录、Mermaid、音频、公告、3D 场景及两款游戏，确认无 WebGL 报错。
