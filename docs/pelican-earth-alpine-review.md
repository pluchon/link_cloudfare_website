# 群山岛 · 第三轮北境复查

[冰洞教堂](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=blueHall) · [27 张实机图集](../scripts/pelican-blender/out/earth_next_src/review/alpine/index.html) · [全高清帧率采样](../scripts/pelican-blender/out/earth_next_src/review/alpine/fullHD.json)

本机在独立 main 工作树上使用 4386。按 `]` 前进，按 `[` 后退。24 个新机位之后接上轮的花海巡检路径。数字键 1–6 保留原预设。截图来自预览飞行相机。

## 建议路线

- [正面双峰](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=twinPeaks) → [背面](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=northFace) → [西峰](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=westSpur) → [东峰](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=eastSpur) → [冰川沟脚](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=icefall) → [冰舌俯视](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=seracs) → [港城后山](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=portRidge)。山脊使用同一套地形顶点和跨地块连续法线。高山积雪覆盖草地纹理，裸岩沿坡折显色。冰川沟直接落在地形中，45 块冰体向下埋入。
- [西洞口](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=westArch) → [中殿](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=nave) → [仰望西天窗](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=firstEye) → [冰道](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=iceRoad) → [仰望东天窗](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=secondEye) → [反向看中殿](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=blueHall) → [东洞口](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=eastArch) → [冰穹顶视](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=roof)。参考本机 03_ice_tunnel.jpg，洞壳内外壁、洞口与天窗倒角连为一个封闭网格。冰道与雪堤沿同一组边线建模。天光和折射使用局部着色近似。
- [南岸](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=lakeSouth) → [东岸](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=lakeEast) → [北岸](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=lakeNorth) → [西岸](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=lakeWest) → [温泉](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=hotSpring) → [渐积雪](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=snowRoad) → [雪辙](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=snowBend)。温泉雪坡由地形自身隆起，湖周重排 51 块雪岩。道路蓝色通道编码横向位置，湖泊红色通道编码相对水深。
- [南端溢流](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=meltwater) → [瀑布左上绝壁](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=headwall)。湖口与河道共用过渡水色，近处瀑布写入深度，防止下游河道透出。另查 [河口](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=estuary) 和 [水下](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=dockDive)。

## 本机记录

内置浏览器 1920 × 1080 视口和渲染缓冲，最高画质，2048 阴影。面板稳定采样如下。初次加载与快速切镜有短时波动，冷启动时记录到 55 FPS、100.1 毫秒长帧。图集为独立的 1280 × 720 巡检，切镜后画面上的面板可能滞后约 750 毫秒。没有测量其他硬件。

| 机位 | FPS | 绘制次数 | 三角形 |
| --- | ---: | ---: | ---: |
| 双峰正面 | 60 | 31 | 123,551 |
| 双峰北坡 | 60 | 136 | 389,758 |
| 沟底 | 60 | 99 | 299,843 |
| 冰洞西侧 | 60 | 67 | 239,611 |
| 冰洞东侧 | 60 | 80 | 254,626 |
| 冰碛湖北岸 | 60 | 108 | 344,871 |
| 温泉 | 60 | 116 | 358,924 |
| 湖口 | 60 | 101 | 346,479 |
| 全岛 | 60 | 163 | 464,126 |

[Blender 本机工程](../scripts/pelican-blender/out/earth_next_src/pelican_earth_next.blend) 标记为 `25C-alpine`，上一版位于同目录的 `review/alpineBase/`。重新打开工程后，[底圈逐点检查](../scripts/pelican-blender/out/earth_next_src/review/alpine/validation.log)测得 62 根垂挂冰柱最小埋入深度约 0.82 米，127 根地面晶柱最小埋入深度约 0.93 米。五个 GLB 合计 10,902,340 字节，比上一轮增加 252,136 字节。工程、导出包、生成脚本和实机图均为本机文件，未上传。

最终复查控制台无错误或警告。`npm run check`、`npm run lint`、`npx vitest run --maxWorkers=1`、`npm run build` 均通过。149 项通过，1 项跳过。构建 89 页，保留 Three.js 638.71 kB 分块提示。
