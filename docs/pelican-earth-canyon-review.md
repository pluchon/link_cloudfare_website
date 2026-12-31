# 群山岛 · 第四轮裂谷复查

[23 张实机原图](../scripts/pelican-blender/out/earth_next_src/review/canyon/index.html) · [全高清采样记录](../scripts/pelican-blender/out/earth_next_src/review/canyon/fullHD.json) · [Blender 几何记录](../scripts/pelican-blender/out/earth_next_src/review/canyon/canyon_qa.log)

在独立 main 工作树的 4386 预览中，按 `[` 和 `]` 前后切换巡检点。数字 1–6 保留原相机。以下为新增的飞行相机与回归路线。

1. [瀑布正面](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=riverFall)
2. [贴水看深潭](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=plunge)
3. [中层岩阶与翻涌](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=cascadeSide)
4. [上游河湾](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=riverBend)
5. [土路骑行视角](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=towpathRide)
6. [桥下仰视拱心](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=underArch)
7. [拱券石与桥墩](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=springer)
8. [桥面骑行视角](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=bridgeRide)
9. [桥头门柱](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=stoneGate)
10. [右岸水陆衔接](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=rightBank)
11. [木屋门前与长凳](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=cedarYard)
12. [从门前走向河滩](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=cedarDoor)
13. [码头踏步与岸坡](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=cedarPier)
14. [沿河回望高桥](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=riverLane)
15. [渔棚与木梯](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=netSteps)
16. [上山步道挡土墙](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=logWalk)
17. [半山回望河口](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=hillWalk)
18. [芦苇与漂流木](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=seaGrass)
19. [白鹭与沙嘴](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=reedBar)
20. [回归 · 冰洞天窗](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=windowLight)
21. [回归 · 北坡冰瀑](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=iceStream)
22. [回归 · 冰碛湖水深](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=basinDepth)
23. [回归 · 风车公路花海](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=millRoad)

## 模型和渲染

- 以 04_canyon_river 为构图参考。河道在保留湖口和潮汐段的基础上，按河床高度取样，重建跌水和水深。水雾与浪花使用局部动画材质。沿溪分段设置岩台、半浸河石及蕨丛，松柏和榆树使用已验收的树冠分级模型。
- 高桥沿原抛物线生成两侧倒角券石和拱心石。桥墩、门柱和桥腹按立面铺设交错石缝。木屋前庭由开口篱笆、长凳、木灯、青石小路和六级码头踏步连通。
- 渔棚步道从原有路径恢复横截面。沿下坡侧放置原木与桩基，陡坡剔除零散路肩石。沙嘴增加 184 簇共享芦苇和搁浅木，避开白鹭涉水带。水雾、浪沫、芦苇和步道面层不参加实时投影。
- 河心 2,420 点检查无断流，重建段河面未检出翻面或裸露的边界采样点。日志中 above terrain 统计直接离地的构件，包括上层横木、灯罩和凳面。接触关系检查将相邻构件连接至地面，小院和挡土护边均为 0 个脱离支撑的构件。河口 27 个矮灌丛落点通过坡度与落地检查。
- 五份 GLB 合计 13,143,220 字节，较北境验收版增加 1,639,616 字节。海域和季节资源包与上一版逐字节一致。阶段备份在本地 `scripts/pelican-blender/out/earth_next_src/review/canyonBase`。从备份 .blend 执行同一源目录下的 `canyon_pass.py` 重建，`canyon_qa.py` 用于检查当前工程。模型、导出和实拍均保留在本机忽略目录。


## 本机检查

- 4386 内置浏览器实拍分辨率为 1280 × 720。切换时画面左上角的性能读数可能仍包含上一机位，另以 1920 × 1080 独立取样。控制台未见警告或报错。
- 全高清最高档，阴影 2048。首次进入瀑布时读到 58 FPS，窗口最长帧 66.7 ms。相机停稳后，19 个裂谷机位、4 个回归机位和全岛总览均读到 60 FPS，采样窗口最长帧为 16.8–17.4 ms。此处为定点抽样，未测长时间连续骑行或移动端。
- 裂谷各定点的三角面读数为 211,033–544,134，切换期间记录到的峰值为 579,841。风车公路可见 835 组近花、1,255 组中花。全岛总览为 466,538 面。
- `npm run check`、`npm run lint`、`npx vitest run --maxWorkers=1`、`npm run build` 均通过。149 项测试通过，1 项跳过。构建生成 89 页，保留已有的 Three.js 模块大于 500 kB 的 Vite 提示（638.71 kB，gzip 后 162.38 kB）。
