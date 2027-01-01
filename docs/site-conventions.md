# 内容、视觉与发布约定

按任务阅读对应小节。代码入口见 [AGENTS.md](../AGENTS.md)，3D 场景见[实现细节](site-architecture.md)。

## UI 与资源

- 优先使用 Tailwind v4 和 [语义令牌](../src/shared/styles/tailwind.css)。使用系统字体和 1px 发丝线，禁用 Web 字体、卡片阴影、大圆角、大色块和渐变填充。朱红 `#C6462F` 仅用于交互反馈。
- 动效由交互或滚动触发。自循环关键帧例外限于首页连线流光、TargetCursor 空闲慢转和门户吸积盘。使用 `--dur-1/2/3`、`--stagger`，减弱动效模式下压缩时长。
- 图片和音频使用阿里云 OSS 完整 HTTPS 地址。书房例外，模型、光照及缩略图随 `src/room/` 同源构建，通用材质和 Draco 在 `public/room/`。不建 `public/uploads/`，不用 R2。新增纯静态资源目录同步更新 `public/_routes.json`。
- UI 改动覆盖 320px、375px、桌面、四套配色及深浅模式。检查窄屏溢出、触控目标、返回导航和控制台。模拟窗口的帧率不能代替手机实测。

## 内容和路由

- 内容不写 frontmatter。先读[文章](../src/content/content_format.md)、[个人简介](../src/content/profile_format.md)或[游戏](../src/content/game_format.md)模板。加载器在 `src/loaders/plain-markdown.ts`，解析规则在 `src/loaders/meta-parser.ts`。
- 首个一级标题为标题，紧随其后的首个引用块为简介。子目录决定分类，文件名以 `_` 开头即草稿。每篇文章写 `> date: YYYY-MM-DD[ HH:mm]`，时区 Asia/Taipei。校对和修图链保留原日期，重大更新由用户手动改。保留文件名、Git 首次提交和 mtime 的日期回退顺序。
- `project`、`tool`、`explore`、`daily`、`xiaomeng` 的目录、集合与 URL 同名。分类变更同步检查 `src/content.config.ts`、`src/lib/content.ts`、`src/config/site.ts`、`src/pages/[kind]/`、搜索、RSS 及 `astro.config.mjs` 的 sitemap 集成。旧链接在 `functions/_middleware.ts` 的 `RENAMED` 中保留 301。
- `profile` 对应 `/about/`。游戏与画廊不进 `ContentKind` 或 RSS。
- 分类与标签详情共用 `ListLayout`，每页 5 条。`/tags/` 单页按拼音分组，默认 3 行。检索修改要同时验证 `search-index.ts`、`search-engine.ts`、`/search/<kind>.json` 和原文高亮位置。保留拼音、注音、繁简、混输及容错。PageBackdrop 不加遮罩和模糊，使用 `quality,q_85`。
- Mermaid 保持 `htmlLabels: false`，禁用全局 `.label`，用 `.eyebrow`。边标签避免裸写尖括号。触屏代码块按 22rem 折叠并提供展开按钮，避免嵌套纵向滚动。
- MusicBar 保持 `preload="none"`，点击前不下载。伴奏循环，朗读播完即停，离页停掉旧音频。保留 OSS 的 `personal_website_music/` 与 `personal_website_speech/` 路径，不加跳动音柱。
- 构建先执行 [日期检查](../scripts/check-dates.mjs)，再由 Astro 输出 `dist/`。五个文章集合和游戏的已发布 Markdown 缺少手写日期时构建失败。检查跳过草稿和个人简介，无需补全 Git 历史。

## 画廊与角色

- 清单 `src/content/gallery.json`。分类仅限插画、漫画、海报、角色立绘、常服设定、头像特写。透明底标 `cutout: true`。简介单行，建议 24～32 字，最多 36 字。设定展示完整穿戴效果，不画拆分图。
- 参考 `nuonuo_role/`、`xiaomeng_role/` 的现行设定。清新萌系日漫、极细淡紫线、浅色平涂与柔和阴影，无纸纹、颗粒和脏影。旧 Q 版仅归档。表情鲜活，外部梗图只借鉴神态与装饰。
- 姐姐诺诺约 5 头身，浅紫白及腰长发、纯紫瞳，自身右侧五瓣粉花与淡紫发带，白卷尾尖系粉缎带与玫瑰粉圆铃。妹妹小萌约 4.5 头身，矮半头，及肩微卷发与小呆毛，自身左侧四瓣白花与柔粉发带，尾尖柔粉蝴蝶结与浅金星铃。两人均只有一对白猫耳，无人耳。尾巴从尾椎经裙摆下缘自然探出，背面遮住尾根。
- 角色图工作流见 `scripts/image-gen/openrouter_image.py`。用 `py -3.14`，从环境读取 `OPENROUTER_API_KEY`，不打印或落盘。GPT Image 2.6 使用 flare 起稿、sunburst 定稿，最多 16 张身份参考。临时图放 `test-output/`，记录每张 `usage.cost`，逐张目检并核对透明图 Alpha。

## 发布边界

- 正式站 https://www.nuonuoya.cn 使用 Cloudflare Pages 项目 `link-cloudfare-website`。保留阿里云 NS、www CNAME、裸域到 www 的 301 和 `_dnsauth` TXT。保持 `wrangler.toml` 的 Pages 输出 `dist`，禁止改为 Workers SPA 回退。
- Turnstile 中间件、验证和签名全部留在 `functions/`。站点键为 `PUBLIC_TURNSTILE_SITE_KEY`。任一服务端密钥 `TURNSTILE_SECRET_KEY`、`GATE_COOKIE_SECRET` 缺失时按设计放行。`/gate/` 只保留居中验证。
- 发布验收用无痕窗口核对闸门与 `/__deploy_probe.txt` 的 `deploy-ok`。检查列表搜索、标签、文章目录、Mermaid、音频、3D 场景及两款游戏，确认无 WebGL 报错。
