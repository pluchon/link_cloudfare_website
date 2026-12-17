# 硅基计划 兴趣类项目 Remotion纯代码渲染视频仓库

> 不用剪辑软件，纯靠写代码把脑子里的画面渲染成视频的小仓库。

***

![视频工作室封面](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/personal_website_picture/20261011195744118.png)

***

> tags: [Remotion, React, Three.js, 着色器, 视频制作, AI Coding]

> date: 2026-11-10

> github: https://github.com/pluchon/vedio_studio_remotion_personal

项目介绍、日常片段、天文科普，都在这个 Remotion 工程里做。每一期有自己的代码和素材，共用依赖、组件和工具。

画法跟着主题走：线稿、手帐、像素、2D 着色器、3D、体积渲染都试过，也会在一支片子里混着用。当前使用 Remotion 4.0.529、React 19 和 rspack。

## 一支视频怎么做

```mermaid
flowchart LR
    A[想法与原始素材] --> B[分镜、画法与声音]
    B --> C[写场景与动画]
    C --> D[Studio 预览]
    D --> E[渲染关键帧]
    E --> F{画面与节奏合适吗}
    F -->|再调一遍| C
    F -->|可以了| G[检查代码与登记信息]
    G --> H[渲染成片到 out/]
```

## 视频列表

目前已经做了十多期，题材从日常小片段、萌系手帐到天文科普、项目演示都有。点表格里的成片 ID，可以跳到 GitHub 看那一期的具体做法和素材来源。

| 期 | 成片 ID | 片名 | 时长 | 一句话 | 标签 | 渲染参数 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | [`WindDiary`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/wind-diary/README.md) | 风经过的地方 | 约 90 秒 | 日常生活三则：2D 程序化画面、手写式字幕、拍立得 | 日常、2D、手写字幕、拍立得 | — |
| 2 | [`CloudSky`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/cloud-sky/README.md) | 云走过的地方，天空都记得 | 77 秒 | 一团团叠起来的云与形变 | 日常、2D、云、形变 | — |
| 3 | [`LookingUp`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/looking-up/README.md) | 我们一直在仰望 | 5 分钟 | 人类仰望星空的历史，32 幕，按年代换画法（铜版画、海报、写实深空、光与回路），three.js 3D | 天文、历史、three.js、多种画法、铜版画 | `--gl=angle` |
| 4 | [`Horizon`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/horizon/README.md) | 光到不了的地方 | 132 秒 | 一个镜头跨二十多个数量级，真实星表与巡天数据，three.js | 天文、three.js、真实数据、星表、单镜头 | `--gl=angle` |
| 5 | [`Rain`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/rain/README.md) | 一场雨 | 30 秒 | 画面由配乐波形驱动，噪声、路径动画、弹簧，首尾循环 | 日常、配乐驱动、噪声、路径动画、循环 | — |
| 6 | [`Moe`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/moe/README.md) | 萌系手帐 | 82 秒 | 手帐底图里嵌动漫镜头，换镜头跟着配乐的起音，一格一格动的步进动画 | 手帐、动漫、配乐驱动、步进动画 | `--color-space=bt709` |
| 7 | [`Amazon`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/amazon/README.md) | 亚马逊河 | 82 秒 | 真实高程、河网和卫星底图铺成的三维地图，着色器算光影、雾和河面，亮线沿河道画到入海口 | 地理、着色器、真实数据、三维地图 | `--gl=angle --color-space=bt709 --concurrency=2` |
| 8 | [`Hanzi`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/hanzi/README.md) | 汉字的演变 | 88 秒 | 人声念白加逐字字幕，八个字从甲骨文化成楷书，字形之间靠「离笔画边缘的距离」互相变 | 汉字、人声念白、逐字字幕、字形变形 | `--color-space=bt709` |
| 9 | [`ThatDay`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/that-day/README.md) | 那一天 | 约 1 分钟，随留言长短变 | 输入日期和地点，算出那天的日出日落、星空、月相和地球的位置；可换参数，另可导出透明角标、月相动图和单独的配乐 | 天文、参数化、Skia、Lottie、可导出 | `--color-space=bt709` |
| 10 | [`Hello`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/hello/README.md) | 你好，我是 Claude | 约 130 秒 | Claude 的自我介绍：像素小螃蟹从头讲到尾，转场、镜头推拉、分层布景、颜文字，芯片音乐 | 角色、像素、转场、芯片音乐、颜文字 | `--gl=angle --color-space=bt709` |
| 11 | [`Edge`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/edge/README.md) | 宇宙的尽头 | 约 3 分 37 秒 | 朋友的朗读配一张不断被重画的老地图（全 SVG 墨线）；古地图海怪、哈勃和韦伯的真实照片；深空氛围配乐 | 天文、人声念白、SVG、古地图、真实照片 | `--color-space=bt709` |
| 12 | [`Nebula`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/nebula/README.md) | 星云 | 约 5 分 48 秒 | 朋友的朗读，放松助眠的科普：体积渲染把地球的云一路画成宇宙的云，目镜、光谱、行星状星云、极光；全是自己算的 3D；摇篮曲配乐 | 天文、人声念白、体积渲染、three.js、着色器、助眠 | `--gl=angle --color-space=bt709 --concurrency=3` |
| 13 | [`Attractor`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/attractor/README.md) | 巨引源 | 约 7 分 57 秒 | 放松助眠的科普：从床上的夜空升到银河系，用真实的微波背景、2MRS 和 Cosmicflows-4 数据自己建模，论文页上划线标注，讲「巨引源」这三十多年的追寻；ElevenLabs 逐句生成的念白，画面按句对上，深邃静谧配乐循环续长 | 天文、真实数据、论文标注、three.js、着色器、助眠 | `--gl=angle --color-space=bt709 --concurrency=3` |
| 14 | [`MengCenter`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/meng-center/README.md) | 萌部落 | 92 秒 | 萌部落社区的项目演示：网页截图装进会弹的浏览器窗口，琪露诺贴纸踩着拍子蹦，奶糖助手的聊天、记忆、语音和架构都画成小动画；日系可爱配乐用真实乐器采样渲染 | 项目介绍、网页截图、配乐驱动、贴纸、真实采样配乐 | `--color-space=bt709` |
| 15 | [`Wander`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/wander/README.md) | 宇宙漫游 | 约 4 分 56 秒 | 一个文明从海里的一团分子到点亮半条旋臂，再在意识之海里安静熄灭：没有念白，文字上屏，跟着作者自己的曲子走；Skia 着色器画的插画动画约 70 个镜头，泛光、颗粒、视差和粒子，首尾是同一张真实的哈勃超深场，资料小字标注真实研究 | 天文、文字上屏、配乐驱动、插画动画、Skia、着色器、粒子 | `--gl=angle --color-space=bt709 --concurrency=3` |
| 17 | [`Ember`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/ember/README.md) | 宇宙漫游（重制） | 约 4 分 56 秒 | 第十五期的重制，同一份稿子和曲子换成电影的拍法：一张 WebGL2 画布逐帧算出体积渲染的星系、带大气散射和城市灯火的行星、算出来的日落和银河、篝火与洞壁、会复制自己的分子、意识之海；60fps、2.4:1 画幅，正文写在黑边里；音效全部用 numpy 合成；首尾是同一张哈勃超深场 | 天文、文字上屏、配乐驱动、着色器、体积渲染、WebGL、合成音效、电影画幅 | `--gl=angle --color-space=bt709 --concurrency=2 --timeout=300000` |
| 18 | [`Yuwei`](https://github.com/pluchon/vedio_studio_remotion_personal/blob/main/src/videos/yuwei/README.md) | 雨未愁眠 | 约 2 分 | 为什么下雨天特别好睡：一张长纸上叠着海报和贴纸，镜头跟着念白在卡片之间走；雨声、掩蔽、照度、瞭望与庇护 | 科普、纸面海报、贴纸、人声念白、雨 | `--color-space=bt709` |

## 素材说明与本地运行

因为仓库是公开的，有版权的配乐、个人照片、朋友录的念白以及成片本身都不会直接上传到 Git；需要原创配乐时，我一般会写 MIDI 再用 CC0 真实乐器采样渲染出来。每一期的素材来源、署名和补齐方法，都单独记在对应那一期的 README 里。

如果你想把仓库克隆到本地预览、渲染成片，或者看看里面的通用截图、音频与静帧检查脚本是怎么组织的，直接去 [GitHub 仓库 README](https://github.com/pluchon/vedio_studio_remotion_personal) 查看就可以。
