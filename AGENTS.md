# 儒雅的诺诺的学习基地

Astro 5 静态站，Markdown 在构建期处理，Preact 与 Three.js 在浏览器运行，Cloudflare Pages Functions 处理旧链接和闸门。没有数据库、账号和评论服务。先看 `git status -sb`、差异和最近提交，保留已有改动。

## 从哪里改

从实际路由追到调用方、数据源和测试。路径以 `src/` 为起点，别名见 [tsconfig](tsconfig.json)。

| 改动 | 入口与边界 | 最小回归 |
| --- | --- | --- |
| 文章、画廊、游戏大厅 | `layouts/` → `features/{article,gallery,game-lobby}/` | 进入、离开、返回。普通代码块一个复制按钮，Mermaid 零个。一次点击只开一个弹窗 |
| 搜索 | `layouts/ListLayout.astro` → `features/search/`。构建期 `lib/search-index.ts` 与浏览器 `lib/search-engine.ts` 共用 `search-alphabet.ts` | 在 `/project/` 逐字输入 `meng部落`，高亮「萌部落」。返回后清空，检查列表、分页及 `/search/project.json` 与原文 UTF-16 下标 |
| 书房与门户 | `pages/index.astro`、`pages/door.astro` → `features/study-room/`、`features/door/`。跨页加载见 `shared/transition/` | 取书、还书、三态切换与拉帘、日落回访、夜间目镜、预取失败重试。甲板 → 星图 → 星系 → 返回，首访和回访均检查画面与输入 |
| 游戏 | `pages/game/` → `features/pelican/game-session.ts`、`game/jelly/game.ts` | 开始、暂停、恢复、静音、离开再进。改骑行时加测奖励及跨岛交接 |
| 旧链接与闸门 | [中间件](functions/_middleware.ts) → [会话验证](functions/_lib/gate.ts) | [路由测试](tests/pages.test.mjs) 覆盖重定向顺序、查询串和会话。Astro 预览不运行 Functions |

## Code Review Rules

- 依赖沿 `pages → features → shared`。页面组装数据与视图，功能拥有自己的状态。只把真正跨功能的能力放入 shared。禁止反向导入，检查重导出、动态路径和 Astro 脚本，见[架构测试](tests/architecture.test.mjs)。
- 先读同类实现。用业务名称表达意图，让入口能看清正常、失败和清理路径。拆分要能隔离副作用、独立验证规则或消除重复。只传所需数据、类型和回调，避免转发层和整份场景状态。注释说明原因与例外。
- BaseLayout 交互用 [onPageMount](src/shared/utils/lifecycle.ts)，先判断根节点。谁创建谁释放监听、观察器、计时器、动画帧、音频和 GPU 资源。异步返回先确认实例有效。Preact 在 effect 中清理。禁止新增 `window.__*` 判重、重复循环和第二份资源清单。
- 沿用 Astro 链接预取。大资源按明确意图、空闲和网络条件准备，复用在途请求，失败可重试。回访标记只缩短动画，书房实际首帧和门户 GPU 就绪后才能记成功。MusicBar 保持 `preload="none"`，点击前不下载。
- 仅首页书房、独立 HTML 门户和 3D 游戏加载 Three.js。场景负责协调，模型、交互和画质独立维护。帧内复用对象，静止时避免重复绘制。改 3D、游戏或画廊先读[场景与资产约束](docs/site-architecture.md)。
- Blender 只通过 MCP 操作。先核对当前文件和未保存状态，正式工程见[场景与资产约束](docs/site-architecture.md)。禁用后台造景、恢复出厂和旧稿覆盖。WebGL 异常先离线检查，避免连续重载与大尺寸压力测试。
- 构建、浏览器、Functions 分界明确，密钥和签名留在服务端。外部数据先校验。引入新 API 先查锁文件、已安装类型和官方文档。纯重构保留路由、画面、操作、OSS 地址、缓存和存储键。

## 验证与交付

Node 22，按需用 `npm ci` 恢复依赖。保留锁文件中的 Linux 可选依赖。Windows 串行执行，重构前记基线，完成后逐项验证。

```powershell
npm run check
npm run lint
npx vitest run --maxWorkers=1
npm run build
```

先看测试差异。缺陷先复现，再验证修复。禁止减少断言、跳过失败、伪造结果、放宽检查或用 `any`、`@ts-ignore` 掩盖问题。不要改生成目录。用 `npm run dev` 启动本地站，先确认端口归属。网页验收使用 Codex 内置浏览器，不额外安装或临时下载浏览器自动化工具。UI 检查 320px、375px、桌面、四套配色、深浅模式和减弱动效。Canvas 和着色器须查看画面与控制台。报告实际操作、失败与未测项，性能注明环境和指标。

改内容、UI、素材和发布前查[专项约定](docs/site-conventions.md)。先查忽略文件和脚本引用，保护本地 Blender 工程与未同步素材。只暂存本次变更，排除密钥、证书、临时产物和调试输出。**推送 main 会自动部署，必须得到用户明确授权。**
