![儒雅的诺诺的学习基地海报](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/personal_website/20261007214017035.png)

# 儒雅的诺诺的学习基地

[去书房坐坐](https://www.nuonuoya.cn/) · [逛逛星海](https://www.nuonuoya.cn/door/) · [翻翻画廊](https://www.nuonuoya.cn/gallery/) · [玩会儿游戏](https://www.nuonuoya.cn/game/) · [关于我](https://www.nuonuoya.cn/about/)

我是诺诺，平时写 AI 应用和 Java 后端，也爱给自己做些顺手的小工具。天晴了就去海边踩踩浪，下雨了就泡杯茶，坐在窗边看云、画画。好多点子，都是沿着江边走着走着冒出来的。

有的点子后来做成了小游戏，有的折腾了好几天，只留下一篇踩坑笔记。进了书房，随手从书架上抽一本，就能翻到这些故事。

我从小就喜欢天文，所以还在窗边摆了一架望远镜。把书房切到夜晚，凑近目镜，就能从这里一路逛到斯隆长城。

## 这座基地是怎么搭的

- **页面与搜索**　Astro 5 在构建时生成静态页面、RSS 和搜索索引。页面使用 Tailwind CSS 4 和 Preact，搜索在浏览器里完成，支持拼音、注音和简繁混输。
- **书房与星图**　Three.js 和 GLSL 负责渲染。书架上每本书的厚度随文章长短变化，窗外的天空和望远镜共用同一套昼夜状态。斯隆长城的星系分布取自 [SDSS DR17 巡天数据](./scripts/door-blender/README.md)，通往各栏目的星系是导航示意。
- **资源与部署**　书房模型、光照和缩略图随站点同源发布，文章图片和音频托管在阿里云 OSS。推送到 `main` 后，Cloudflare Pages 自动构建部署，Pages Functions 负责 Turnstile 验证和旧链接重定向。

## 本地运行与构建

使用 **Node.js 22**，在仓库根目录安装依赖并启动开发服务器。

```bash
npm ci
npm run dev
```

默认访问 [localhost:4321](http://localhost:4321/)。本地开发和静态预览都不运行 Pages Functions。

| 命令 | 用途 |
| --- | --- |
| `npm run check` | 检查 Astro 和 Functions 的类型，并运行 Biome |
| `npm test -- --maxWorkers=1` | 串行运行 Vitest 测试 |
| `npm run build` | 校验发布日期，再将静态站点构建到 `dist/` |
| `npm run preview` | 在本地预览上一次构建的结果 |

动手改代码前，可以先看[协作约定](./AGENTS.md)。想了解书房的光照、黑洞的成像或游戏的实现，可以接着读[场景与架构说明](./docs/site-architecture.md)。
