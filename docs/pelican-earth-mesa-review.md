# 群山岛 · 第五轮红岩与月牙湾

[28 张全高清实拍](../scripts/pelican-blender/out/earth_next_src/review/mesa/index.html) · [各机位性能](../scripts/pelican-blender/out/earth_next_src/review/mesa/fullHD.json) · [Blender 几何检查](../scripts/pelican-blender/out/earth_next_src/review/mesa/mesa_qa.log)

在 main 独立工作树的 4386 页面按 `[`、`]` 切换巡检机位，前 22 项按下面的顺序排列。六个原预设相机保留。截图使用通览光。

1. [红岩南面全景](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=mesaFront)
2. [北面回望](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=mesaBack)
3. [穿拱骑行视线](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=mesaRide)
4. [拱腹与木栏](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=mesaVault)
5. [海崖出弯](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=mesaExit)
6. [原木护栏与路肩](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=mesaRail)
7. [左壁风化层理](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=mesaWall)
8. [月牙湾鸟瞰](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=coveSky)
9. [南岬沙滩弧线](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=coveArc)
10. [椰树吊床](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=coveSling)
11. [吊床系绳](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=coveShade)
12. [沿岸椰林](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=coveGrove)
13. [北岬与港城方向](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=coveNorth)
14. [茅草吧入口](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=tikiRoad)
15. [甲板吧台](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=tikiDeck)
16. [海侧露台](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=tikiSea)
17. [俯视浅水礁盘](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=reefShelf)
18. [潜水看珊瑚扇](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=reefFan)
19. [礁台与海草](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=reefDive)
20. [左岸石拱座](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=ribWest)
21. [右岸石拱座](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=ribEast)
22. [木屋回望高桥](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=ribCabin)
23. [回归·三级瀑布](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=riverFall)
24. [回归·河心](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=riverLane)
25. [回归·沙嘴](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=seaGrass)
26. [回归·冰碛湖](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=basinDepth)
27. [回归·风车公路](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=millRoad)
28. [全岛总览](http://127.0.0.1:4386/game/pelican-earth-preview/)

## 几何与材质

- 对照 `06_redrock_arch` 重塑拱腹、错落岩柱和叠压崖脚。拱区按世界坐标生成风蚀槽和砂岩沉积纹。保留原路线、道路宽度及海岸外侧红岩台地。
- 8.6 米宽路面上采样 6,321 条垂直射线，拱下最小净高 33.36 米。101 根立柱各埋入 0.76 米，200 根横木随纵坡分档。立柱离车道边线最小约 0.56 米。道路周边栽种 95 株柱状仙人掌、155 丛旱生植物，布置 400 块共享红岩。
- 63 株椰树使用一对高低模与共享变换数据，沿用原有分块、细节分级及阴影代理。按树干曲率和实例缩放计算两端的真实吊点，吊床最低处约高于沙面 0.84 米。南角在原地形加密，局部海面独立处理透明度。43 片礁台上布置 92 簇扇状珊瑚，另有 103 簇海草。逐点检查根部均进入承托面。
- 双岸原有拱肋经测量已深入山体。沿拱肋曲线的入岩段补连续的阶梯石基，将两条拱肋一起托住。两侧各四处断面均有实体重叠。

## 下载体积

| GLB | 第四轮字节 | 第五轮字节 |
| --- | ---: | ---: |
| terrain | 4,810,784 | 4,852,624 |
| landmarks | 1,909,764 | 2,002,312 |
| canyon | 2,217,132 | 2,529,048 |
| season | 3,317,436 | 3,269,664 |
| sea | 888,104 | 888,104 |
| 合计 | 13,143,220 | 13,541,752 |

增量 398,532 字节，占 500,000 字节预算的 79.7%。保留 Draco 地形包位置精度，修正导出器依赖最后一个网格名判断精度的问题。旧版季节包中残留的旧芦苇杆随第四轮工程同步移除，沙嘴金穗芦苇回归检查通过。海域包未重导。

本地建模目录为 `scripts/pelican-blender/out/earth_next_src/`。Blender 5.3 从 `review/mesaBase/pelican_earth_next.blend` 运行 `mesa_pass.py`，生成阶段文件到 `review/mesa/`。当前工作文件为源目录的 `pelican_earth_next.blend`，几何检查使用 `mesa_qa.py`。模型、脚本、导出包和实拍文件位于 Git 忽略目录。

## 本机验证

- `npm run check` 通过，182 个文件无诊断。`npm run lint` 通过，224 个文件。`npx vitest run --maxWorkers=1` 通过，150 项通过，1 项跳过。`npm run build` 生成 89 页，保留 Vite 的 Three.js 分块提示，638.71 kB，gzip 后 162.38 kB。
- 4386 内置浏览器 1920 × 1080，最高画质，阴影 2048。首次加载红岩南面读到 55 FPS，最长帧 83.3 ms。28 个机位停稳后均为 60 FPS，采样窗口最长帧 16.8–17.4 ms。穿拱骑行视角 526,021 面，全岛 467,284 面，切换过程峰值 584,710 面。风车公路近花 835、中花 1,255。浏览器控制台未见警告或报错。
- 本次为飞览页面的多角度定点检查及切换采样，未测移动端或长时间骑行。
