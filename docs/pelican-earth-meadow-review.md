# 群山岛第二轮复查 · 西区田园与全岛植被

[从花田开始](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=roses) · [36 张实机截图](../scripts/pelican-blender/out/earth_next_src/review/meadow/index.html) · [本机 Blender 工程](../scripts/pelican-blender/out/earth_next_src/pelican_earth_next.blend)

在 4386 飞览页按 `]` 向前，按 `[` 返回。新增 21 个机位排在第一轮巡检序列之前，数字键 1–6 保留原有镜头。方向以 Blender 的东、北、海拔为准。

| 区域 | 起点与操作 |
| --- | --- |
| 七块花田 | [紫穗坡](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=lavender) 按 W 前进再按 D 横移，观察花根和花色过渡。[主风车](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=millGarden) 接着按 ] 依次看另五块与 [俯视全景](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=gardenSky) |
| 近景植被 | [樱花大道](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=cherryRide) 看露根和路面，[秋林谷](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=mapleRide) 看红金枫冠，[黑松](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=blackPines) 看各层枝叶 |
| 山坡与陡崖 | [中西部丘陵](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=windbreak) · [河口左岸](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=riverbank) |
| 海滩与牧场 | [小屋甲板](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=surf) · [沙滩全景](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=surfSky) · [谷仓前檐](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=hayloft) · [场院与羊群](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=homestead) |
| 西海 | [外海热气球](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=balloonSea) 拖动查看南北两侧的海面 |

## 实现与维护

- 花圃色带使用地表着色器中的线性覆盖图，和花根共享种植范围。四种花共 103,882 簇，保存为 Blender 顶点实例，导出时只记录平移。前端按 24 米网格查找邻近实例，按稳定种子改变花高、朝向和可见距离，在 7.5–19 米内分批渐隐。更远处由地表色带表现花田。西区低飞会沿坡抬高相机，保留外海下潜。
- 六组树木和灌木各有一对共享变换的模型，近景显示枝杈、根和叶团，远景降低面数。树和灌木切换距离分别约 35 米与 21 米。气球从实时投影列表中排除。两只羊因新增挑廊和台阶调整位置，并重算四蹄接地。
- `scripts/pelican-blender/out/` 由 Git 忽略，仅克隆仓库无法得到本机资产。主工程标记 `25B-meadow`，本轮备份位于 `earth_next_src/review/meadowBase/`，其中前端快照的 TypeScript 文件额外带有 `.bak` 后缀。仅在第一轮备份上执行 `meadow_pass.py`，再用 `meadow_map.py` 生成线性遮罩。增量导出为 season、canyon、sea 和 next_beds_01.webp，terrain、landmarks、路网与六个原始镜头均沿用第一轮。复查时以主工程和已接入的本地导出物为准。

## 实测记录

- 内置浏览器 1280 × 720，通览光。逐个巡查 21 个新增机位，另看两处水下与六个预设，实测花垄上坡和横移、樱花大道前进、西海转向。全岛停稳 60 FPS、163 次绘制、461,740 个三角形。采样峰值 179 次绘制、502,724 个三角形，切换时有 59 FPS 的采样。控制台无错误或警告。未在手机硬件实测。截图与 [HUD 记录](../scripts/pelican-blender/out/earth_next_src/review/meadow/samples.json) 最多相差约 750 毫秒，数字键切换保留上一个 detail 查询参数。
- [接地复算](../scripts/pelican-blender/out/earth_next_src/review/meadow/roots.log) 逐簇校验花根在地表下约 2.2 厘米，距所查路网采样点至少 11.06 米。核验 1,412 株重做的树木和灌木，以及羊群四蹄。[地形扫描](../scripts/pelican-blender/out/earth_next_src/review/meadow/scan.log) 检查四条路线、骑行净空和法线。五个 GLB 共 10,592,916 字节，最大单包 4,667,184 字节，另增 83,084 字节 WebP。
- `npm run check`、`npm run lint`、`npx vitest run --maxWorkers=1`、`npm run build` 通过。143 项测试通过，旧双岛路网文件缺失，按原逻辑跳过 1 项。构建 89 页，保留共享 Three.js 分块 638.71 kB 的提示。
