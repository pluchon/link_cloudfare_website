# 群山岛 · 骑行视距与花海复查

[从风车公路出发](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=millRoad) · [40 张原图](../scripts/pelican-blender/out/earth_next_src/review/sight/index.html) · [实时面板采样](../scripts/pelican-blender/out/earth_next_src/review/sight/samples.json) · [Blender 工程](../scripts/pelican-blender/out/earth_next_src/pelican_earth_next.blend)

新增 12 个巡检机位，按 `]` 前进、`[` 返回，后面接第二轮和第一轮机位。数字键 1–6 保留原有预设。以下通过开发飞览模拟骑行高度，没有切换游戏的实际骑行入口。

| 复查内容 | 建议操作 |
| --- | --- |
| 三色花海 | [南风车路面](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=millVerge) 沿坡看紫、粉、金三带。按 E 短暂抬高看花团如何接到地表色带 |
| 公路连续性 | [主风车公路](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=millRoad) 按 W 前进，再在 1280 像素宽的窗口横拖约 1047 像素掉头，检查身后花带。另看 [金黄路缘](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=roadGold) 和 [蔷薇路缘](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=roadPink) |
| 花田内部 | [粉花坡](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=roses) 按 ] 到薰衣草，按 W 上坡一秒，连续掉头两次 |
| 投影与树根 | [樱花大道](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=cherryRun) 按 W 推进约 2.4 秒，观察前方枝叶和投影。[斜坡露根](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=steepRoots) 向前约两米看接地 |
| 西区缓坡和高度变化 | [中西部林带](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=lowerBank) · [177 米](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=canopyRise) · [264 米](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=flowerFlight) · [全岛总览](http://127.0.0.1:4386/game/pelican-earth-preview/) |
| 水下 | [海底峡谷](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=canyonDive) 接着按 ] 绕外岛、陆架、深海、[仰望水面](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=upDive) 和港湾水下结构 |

## 最高档实测

内置浏览器视口 1280 × 720，实际渲染 1920 × 1080，通览光，2048 阴影。下表取面板稳定采样。标题提示另记两层花、精细植被的提交数量和窗口最长帧。面板每 750 毫秒更新，切镜后第一张图可能仍显示上一段数据，数字键不改地址栏的 detail。

| 位置 | FPS | 绘制次数 | 三角形 | 近花 / 中花 |
| --- | ---: | ---: | ---: | ---: |
| 主风车公路 | 60 | 80 | 378,201 | 835 / 1,255 |
| 南风车公路 | 60 | 51 | 418,375 | 1,476 / 3,493 |
| 樱花大道 | 60 | 119 | 398,532 | 0 / 0 |
| 全岛 | 60 | 163 | 467,720 | 0 / 0 |
| 河口水下峡谷 | 60 | 16 | 112,488 | 0 / 0 |

公路掉头和大道推进采样为 60 FPS。密集花田内掉头与连续切镜有短暂 59 FPS、33.4 毫秒长帧。密集区最高采到 698,112 个三角形，公路至全岛巡检段最高采到 498,634 个三角形和 178 次绘制。复测无控制台错误或警告。实测未触发降档。低配硬件表现、任意视角逐帧表现和全页堆分配没有通过这些抽样验证。

## 实现与复测

- 草花使用 48 米分块，树木和灌木使用 160 米分块。包围盒包含模型旋转、缩放及花枝摆动余量。相机周边 15 米内分块保留，密集花簇再按视锥细筛。原地转向、镜头变焦、切换画质均能刷新。投影矩阵先拓宽再乘观察矩阵，避免视锥偏离远处相机。分块调度复用临时向量、矩阵、包围体和上传区间。
- 低空优先保障前景，树冠和灌木在约 80 米及 50 米切换，返回时留 4% 距离差。海拔 120–250 米平滑切换高低空预算。545,000 与 468,000 是分配远景余量的参考值，近景保留、阴影和其他通道可能使实测面数高于此值。
- 近花沿用原生网格并适当增大。18–28 米与每团四个三角形的交叉花簇接力。中景从实际根部抽取落点，约 69–85 米收回地表。花团贴图由本地画布一次生成，复用时间与区域色调。低模投影复用原始变换，独立于主镜头的可见列表，林木最多使用 18,000 个投影三角形，和其他投影共享 36,000 的低空预算。
- 画质控制只对当前飞览实例生效。连续三个 1.5 秒窗口的平均帧时间都超过 20 毫秒，才降一级。第二档渲染倍率为初始值的 82%，第三档中花 63 米、阴影半径 87 米，第四档阴影 1024、树冠 57 米、灌木 34 米。切换后台会重置采样，画质不会回升。相邻档位通过模拟慢帧和恢复窗口的单元测试验证。
- Blender 阶段为 `25B-sight`。仅在 `review/sightBase/` 的第二轮备份上执行 `sight_pass.py`。新增 4,074 簇路边野花、两组共 15 棵树、41 株矮灌丛和草岩。只下压樱花露根末端。复用 [接地检查](../scripts/pelican-blender/out/earth_next_src/review/sight/roots.log) 和 [道路扫描](../scripts/pelican-blender/out/earth_next_src/review/sight/scan.log)。五个 GLB 共 10,650,204 字节，比第二轮增加 57,288 字节。工程、导出包和实机图集在 Git 忽略的本机目录，未上传。
- `npm run check`、`npm run lint`、`npx vitest run --maxWorkers=1`、`npm run build` 均通过。149 项通过、1 项旧双岛路网测试按原逻辑跳过。构建 89 页，保留 Three.js 638.71 kB 分块提示。
