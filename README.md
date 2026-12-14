![personal-website-poster](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/personal_website/20261007214017035.png)

# 儒雅的诺诺的学习基地

个人静态网站仓库，在线地址：[www.nuonuoya.cn](https://www.nuonuoya.cn)。  
基于 Astro 5 构建，推送到 `main` 后由 Cloudflare Pages 自动部署，媒体资源托管在阿里云 OSS。

## 技术栈

- **框架**：Astro 5（`output: 'static'`）+ Preact + Tailwind CSS v4
- **图形与检索**：Three.js、GLSL（`vite-plugin-glsl`）、`pinyin-pro`、`opencc-js`
- **工程检查**：TypeScript（`astro check`）、Biome、Vitest
- **部署与边缘层**：Cloudflare Pages + Pages Functions（Turnstile 闸门与旧路径 301 重定向）

## 目录结构

```text
├── functions/           # Cloudflare Pages Functions（验证闸门与路由重定向）
├── public/              # 静态资源（favicon、字体、模型等）
├── scripts/             # 构建校验与离线辅助脚本
└── src/
    ├── config/          # 站点配置与分类定义
    ├── content/         # 零 frontmatter Markdown 内容源
    ├── door/            # 门户 3D 场景与轨道计算
    ├── features/        # 页面交互岛与客户端模块（搜索、主题切换、门户脚本）
    ├── game/            # 内置小游戏模块
    ├── layouts/         # 页面布局
    ├── lib/             # 内容读取与检索引擎
    ├── loaders/         # 自定义 Markdown 加载器与元信息解析
    ├── pages/           # 静态路由与动态分类路由
    ├── plugins/         # Remark 插件
    └── shared/          # 公共工具、OSS 辅助、共享 3D 底座与 Tailwind 变量
```

## 内容写法

文章直接放在 `src/content/<分类>/` 目录下，不写 YAML frontmatter，图片与音视频统一填 OSS 链接：

```markdown
# 文章标题

> 一句话简介

![封面](https://你的图床域名/cover.webp)

> tags: [Astro, 静态网站]
> date: 2026-11-18

正文内容
```

- 第一个 `#` 为标题，紧跟的 `>` 为简介，所在目录名即分类，文件名以 `_` 开头表示草稿。
- 完整格式说明见：[文章](./src/content/content_format.md) · [关于](./src/content/profile_format.md) · [公告](./src/content/notice_format.md) · [游戏](./src/content/game_format.md)。

## 本地运行与构建

需要 **Node.js 22**：

```bash
npm install
npm run dev      # 本地开发：http://127.0.0.1:4321（不含 Pages Functions）
npm run check    # Astro / Functions 类型检查 + Biome 校验
npm test         # Vitest 单元测试
npm run build    # 日期校验 + 静态构建，输出到 dist/
npm run preview  # 预览 dist/ 构建产物
```

> 修改代码或内容前可先看 [AGENTS.md](./AGENTS.md)。
