# 硅基计划 个人网站项目 Cloudflare&GitHub仓库纯前端静态托管个人网站

> 个人博客与学习资料站：Astro 生成纯静态页面，推送到 GitHub 后由 Cloudflare Pages 自动构建上线，文章不写 frontmatter，进站前过一道 Turnstile 验证

***

![personal-website-poster](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/personal_website_picture/20261007214017035.png)

***

> tags: [Astro, Cloudflare Pages, 静态网站, 着色器, 前端, 游戏开发, AI Coding]

> date: 2026-11-14

> github: https://github.com/pluchon/link_cloudfare_website

## 站里有什么

每个会话第一次打开首页时，会先经过一个黑洞门户页 `/door/`，做法写在后面。

首页是一张可以拖动、缩放的思维导图，背景是白天和夜里两张小萌的插画，跟着深浅主题切换。点开一个分类，右边长出一块书架，放最新 5 篇文章的竖卡（封面、日期、标题、摘要与底部标签），其余内容从「全部 N 篇」进入。手机上用同一套内容排成竖向树，正常向下滚动。

```mermaid
flowchart LR
    Door["门户甲板 /door/"] -->|穿过视界| Home[学习基地首页]
    Home --> Project[项目] & Tool[工具] & Explore[探究] & Daily[日常] & Xiaomeng[小萌]
    Project --> Shelf["文章书架（最新 5 篇 + 全部 N 篇）"]
    TopBar[顶栏入口] --> Game["游戏大厅 /game/"] & Notice["公告栏 /notice/"] & Tags["标签 /tags/"] & About["关于 /about/"]
```

图中只展开了「项目」这一支，其余分类结构相同。关于页放个人介绍，标签页把不同分类的文章串起来，右上角的手柄通向游戏大厅、小铃铛通向公告栏、行星图标随时飞回黑洞门户。

列表页可以搜索和翻页。文章页有目录、阅读进度、代码复制、Mermaid 图、前后篇，也能下载 Markdown 原文；配了音乐的文章，日期那一行会多一个歌名按钮，点了才播放。

## 一篇文章怎样变成网页

页面在构建时生成，访问时直接读取 HTML。RSS、sitemap 和 Markdown 下载文件也在这一步产出。

```mermaid
flowchart LR
    MD[Markdown 文件] --> Loader[提取标题、简介等信息]
    Loader --> Collection[按目录归入内容集合]
    Collection --> Astro[Astro 套用页面布局]
    Astro --> Dist[生成 dist 静态文件]
```

为了让平时写东西顺手一点，站里的文章**不写传统 frontmatter**：直接用普通 Markdown 写，一级标题就是文章名，开头引用当简介，封面图、标签、日期、GitHub、B 站链接和伴奏音乐也顺手写在开头几行里，构建时会自动提取出来。图片全部放在阿里云 OSS 图床上。想看具体目录划分和写作模板，可以直接去 [GitHub 仓库](https://github.com/pluchon/link_cloudfare_website) 的 `src/content/` 目录翻阅。

## 搜索怎样工作

搜索不需要后端。构建时把每个分类的全部文章做成 JSON 索引；输入关键词后，浏览器直接筛选并显示结果，范围不限于当前页。

```mermaid
flowchart LR
    Articles[该分类的全部文章] --> Index[构建时写入 JSON 索引]
    Index --> Filter[浏览器按关键词筛选]
    Input[搜索框输入] --> Filter
    Filter --> Result[显示匹配的文章]
```

列表页里内嵌标题、简介、标签和正文前 500 字，打开就能搜；全文索引等搜索框第一次获得焦点时才拉取，所以正文深处的词也搜得到。可以用空格分开多个词，命中的词会标出来。

## 公告栏

公告栏同样直接由 Markdown 生成，页面分成左列表、中正文、右索引三栏。有新公告发布时，顶栏的小铃铛会亮 24 小时红点，到点后在浏览器端自动消掉，不用重新部署。公告正文里还可以嵌小萌的寄语卡片、站内文章卡片和站外链接卡片。

## 提交后怎样上线

站点使用 Astro 5，构建输出目录是 `dist/`。Cloudflare Pages 连接 GitHub 的 `main` 分支，推送后自动构建和发布。

```mermaid
sequenceDiagram
    participant Me as 本地
    participant Git as GitHub
    participant Pages as Cloudflare Pages
    Me->>Git: git push origin main
    Git->>Pages: 触发部署
    Pages->>Git: 拉取代码，补全 Git 历史
    Pages->>Pages: npm run build
    Pages->>Pages: 发布 dist 静态文件与 Functions
```

构建命令会先运行 `scripts/unshallow.mjs`。Pages 的浅克隆缺少旧提交，直接构建会让文章日期失真；补全历史后再生成页面，补全失败就停止构建。

域名是 `www.nuonuoya.cn`，裸域跳转到 www。DNS 保留在阿里云，www 通过 CNAME 指向 Pages，HTTPS 由 Cloudflare 提供。

## 进站验证怎样工作

正文是静态的，访问验证由 Pages Functions 处理。首次访问先进入极简 Turnstile 验证页；验证通过后，浏览器拿到一个有效期 24 小时的 HMAC 签名 Cookie，再回到原先要看的页面。

```mermaid
sequenceDiagram
    participant Browser as 浏览器
    participant Pages as Pages Functions
    participant Turnstile as Turnstile
    Browser->>Pages: 请求文章，尚无有效 Cookie
    Pages-->>Browser: 302 跳转到 /gate/，保留原地址
    Browser->>Turnstile: 完成验证
    Turnstile-->>Browser: 返回 token
    Browser->>Pages: POST /api/turnstile-verify
    Pages->>Turnstile: siteverify 校验 token
    Turnstile-->>Pages: 验证通过
    Pages-->>Browser: 下发签名 Cookie
    Browser->>Pages: 携带 Cookie，再次请求文章
    Pages-->>Browser: 校验通过，返回静态页面
```

Cookie 有效时直接放行；两个验证 Secret 未配齐时也会放行，避免配置遗漏把站点锁死。旧分类链接在验证前做 301 重定向。

## 门户页怎样做的

![门户页：站在观测甲板上望向黑洞](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/personal_website/door.png)

进站先到门户页 `/door/`：站在绕黑洞公转的空间站甲板上，按住拖动可以离开甲板、绕着黑洞自由观察，五个内容分类探测器绕黑洞运行。点击右上角星图入口还能拉远进入**斯隆长城星图总览**——「基地、标签、画廊、关于、游戏」五座星系分布在四层空间高度上，由拉尼亚凯亚引力流与斯隆主拱脊串联，点击任意星系会飞过去贴盘停靠并切换对应的黑洞主题；点击黑洞或终端屏幕，就穿过视界进入站点。

门户页用 three.js 搭出来，只在门户和两款 3D 游戏页加载，平时看文章不会被拖慢。整个场景没有用一张外部贴图或模型文件，全靠代码实时算出来：

- **纯代码算出的黑洞与深空**：吸积盘的亮暗渐变、光子环和不同星系之间的切换，全在着色器里实时渲染，切主题时画面顺滑过渡，不会卡顿。
- **绕着黑洞转的轨道景物**：空间站、五个旅行者号造型的分类探测器、小行星带和岩质行星都在各自轨道上慢慢公转；转到黑洞背后时，还会跟着引力透镜效果被拉成弯弧。
- **穿过视界的进站体验**：点击黑洞或终端屏幕后，周围星空会往前方收拢，随后经过网格跃迁画面并提前拉好目标页资源，落进正文页时直接淡出衔接。

```mermaid
flowchart LR
    Boot[校准星图加载画面] --> Deck[甲板视角]
    Deck -->|按住拖动| Free[自由视角]
    Free -->|双击| Deck
    Deck & Free -->|右上星图| Sloan[斯隆长城星图]
    Sloan -->|选择星系| Realm[跨尺度飞往星系近景]
    Deck & Free -->|点探测器| Dock[对接与终端]
    Realm -->|点屏幕| Dive[穿过视界]
    Dock -->|点屏幕| Dive
    Deck -->|点黑洞| Dive
    Dive --> Warp[网格加载画面] --> Page[首页或分类页]
```

每个会话第一次打开首页时会先到门户；从文章链接直接进站的，不会被打扰。

## 游戏大厅：果冻 2048、鹈鹕骑车与星海漫游

![星海漫游：白天封面](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/personal_website_picture/game/cosmic-roam/20261117/cover-day.webp?v=20261129)

顶栏手柄图标通向 `/game/` 游戏大厅。每款游戏的标题、昼夜双封面、标签、`play:` 入口、小萌提示与玩法规则都写在 `src/content/game/` 的零 frontmatter Markdown 里，最新上线的可玩游戏自动挂上 `HOT · 正热乎` 角标，点击「游戏规则」弹出规则面板，点击「游戏画册」看实机截图。

```mermaid
flowchart LR
    MD["src/content/game/*.md<br/>昼夜封面 · 标签 · play 入口 · 规则"] --> Lobby["游戏大厅 /game/<br/>日夜双图切换 · HOT 角标 · 瞄准光标"]
    Lobby -->|游戏规则| Modal["规则弹窗 dialog<br/>小萌提示 + 操作列表"]
    Lobby -->|游戏画册| Album["实机截图<br/>两大三小或九宫格"]
    Lobby -->|开始游戏| Play["果冻 2048 /game/jelly-2048/"]
    Lobby -->|开始游戏| Ride["鹈鹕骑车 /game/pelican-ride/"]
    Lobby -->|开始游戏| Roam["星海漫游 /game/cosmic-roam/"]
```

第一款是软体物理合成游戏**果冻 2048**（`/game/jelly-2048/`）：数字是会挤压、变形、Q 弹晃动的软体果冻。按住顶部托盘里的果冻往外拉，瞄准虚线抛物线松手弹入井中，相同数字贴合即合成升级（`2 → 8192`），在托盘里也能起跳预合成到 `64`。

```mermaid
flowchart TD
    Deal([托盘发牌与盘内预合成]) --> Pull[按住拖拽瞄准抛物线]
    Pull --> Drop[弹入井中 · 自动补齐托盘]
    Drop --> PBD["手写 PBD 软体物理<br/>边长抗压 · 面积守恒 · 双谐波保形 · 内核防穿模"]
    PBD --> Merge{同数果冻接触满阈值？}
    Merge -->|是| Chain["合成升级 2→8192<br/>连锁慢放 + Web Audio 合成音效"]
    Chain --> PBD
    Merge -->|否| Danger{越过顶部警戒虚线？}
    Danger -->|持续满 2.5s| Over([结算本局并写入本机记录])
    Danger -->|安全| Deal
```

- **手写软体物理**：没引入第三方物理引擎，全靠自己写的位置动力学规则撑出软弹手感——压扁会往两边鼓、晃几下才停稳，里面还塞了防穿模的硬核。
- **现场合成音效与慢放**：合成时的「噔」声由 Web Audio 实时算出来，触发多级连锁时画面和声音会一起慢放。
- **断点续玩与离开保护**：进度和最高分存在浏览器本地，误刷新后 15 分钟内回来可以接着玩；有分数时点别的页面也会先弹窗提醒。

![鹈鹕骑车：海滨晨光](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/personal_website_picture/game/pelican-ride/album/20261113/01-beach.webp?v=20261216)

第二款是 3D 兜风游戏**鹈鹕骑车**（`/game/pelican-ride/`）：从车后方看，鹈鹕骑着小单车沿一条长路穿过十六处风景（每处 900 米，顺序和路形每局随机），三条车道上吃小鱼、穿金圈、飞跳台和弹簧、绕开路障，峡谷和云海断桥里还有要冲刺才飞得过去的断口。开局可以从三种鹈鹕和企鹅、白熊里挑骑手，生命是四颗心，很宽松。

```mermaid
flowchart LR
    Load["场景搭建中<br/>预下载配乐与音效"] --> Pick[选骑手]
    Pick --> Ride["十六处风景<br/>随机顺序与路形"]
    Ride --> Items["小鱼 · 金圈连击<br/>辣椒 · 火箭 · 磁铁 · 纪念品"]
    Ride --> Gaps["跳台 · 弹簧 · 断口<br/>撞路障掉半颗心"]
    Items & Gaps --> Finish([到终点绕镜结算])
```

- **算与画分开**：路线和物理（`track` / `course` / `bike`）不依赖 three.js，可以直接用 Node 跑模拟，断口宽度、弹簧弧线和金圈位置都按同一套物理反推
- **全部程序生成**：景物、门、路面、群山和极光都由几何体和着色器生成，没有贴图和模型文件；后期是泛光加一道氛围（太阳光束、冷暖色调、暗角），画质按帧时间自动降档
- **真实乐器配乐**：每个场景一首配乐，音效和配乐都用 CC0 乐器采样离线渲染成 mp3 放在 OSS；开局前一次下完并存进 Cache Storage，刷新后不用重下
- 两个游戏大概是怎么做的，单独写了一篇：[做小游戏：果冻 2048 和鹈鹕骑车是怎么做出来的](/tool/做小游戏：果冻2048和鹈鹕骑车是怎么做出来的/)

![星海漫游：视界掠影](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/personal_website_picture/game/cosmic-roam/album/20261117/02-horizon.webp)

第三款是 3D 深空巡航游戏**星海漫游**（`/game/cosmic-roam/`）：直接复用门户页 `/door/` 的斯隆长城五座星系与黑洞着色器底座（整体尺度放大 11.5 倍、黑洞放大 5.4 倍），驾驶三艘不同涂装的漫游艇沿随机漫游航线高速掠过黑洞、穿越三环星门并收集 25 件星海遗珍。

```mermaid
flowchart LR
    Gen["洗牌四座外围星系 + 二分锁定总航程 ~745 Mpc"] --> Cruise["自动巡航 · 方向偏移 · 曲速推进"]
    Cruise --> Gate["十八座三环星门<br/>电磁引航捕获漏斗"]
    Cruise --> Hole["五座黑洞外围弯道<br/>三段引力弹弓 + 奥伯特加速"]
    Hole & Gate --> Relic["25 件藏品就地缩小<br/>抛物线飞入图鉴按钮"]
    Relic --> End(["冲出终点门高速掠航结算"])
```

- **每局都是新航线**：每次出发都会先过「基地」，再把其余四座星系随机洗牌并自动调整绕飞弧度，保证总航程差不多，但每局飞过的风景顺序都不一样。
- **贴近真空的太空手感**：黑洞周围的尘埃弧与微行星带按轨道差速旋转；加速时没有刻意加呼呼的风声，只保留推进尾焰与加压舱里的低沉谐振音。
- **顺手的界面与图鉴**：顶部只留一条细长的航程进度条，捡到藏品时会直接划出一道弧线飞进左上角「图鉴」，点开能看全部 25 件藏品的线框模型。
- 门户星图扩展与「星海漫游」的完整做法单独写了一篇：[斯隆长城与星海漫游：门户星图和太空巡航是怎么做出来的](/tool/斯隆长城与星海漫游：门户星图和太空巡航是怎么做出来的/)

## 源码与部署说明

这个网站的代码全部开源在 [GitHub 仓库](https://github.com/pluchon/link_cloudfare_website)。如果你想在本地跑起来试试、参考 Astro 静态构建与 Cloudflare Pages 部署配置，或者查看 Turnstile 环境变量说明，直接去看仓库里的 README 就可以。
