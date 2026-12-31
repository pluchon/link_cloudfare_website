# 群山岛 · 北境造型复查

[13 张实机原图](../scripts/pelican-blender/out/earth_next_src/review/glacier/index.html) · [全高清面板读数](../scripts/pelican-blender/out/earth_next_src/review/glacier/fullHD.json) · [湖面解码](../scripts/pelican-blender/out/earth_next_src/review/glacier/depthReport.json)

本机 personal_website-main 的 4386 预览使用 earth-next。打开任一机位，用 `[` 和 `]` 切换。按数字 1–6 仍可返回原来的六个预设。

1. [西窗下的冰柱根裙](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=rime)
2. [仰看东窗与垂冰](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=rimeEast)
3. [穿过冰穹的天光](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=windowLight)
4. [南坡积雪与迎风脊](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=iceRidge)
5. [冰脊背坡](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=backRidge)
6. [北坡冰瀑全貌](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=iceStream)
7. [冰塔、雪桥与暗蓝裂隙](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=blueSteps)
8. [冰碛湖水深色阶](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=basinDepth)
9. [西岸低视角](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=snowBank)
10. [贴水看西岸雪坡](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=snowEdge)
11. [温泉外圈与雪松](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=bathView)
12. [湖畔冷杉落雪](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=lakeFir)
13. [温泉旁的石堆](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=cairn)

## 改动与核对

- 62 根垂冰的外扩根部按冰穹三角面插值取色和法线。顶圈 682 个采样点向上埋入约 0.74 米。外壳的迎风面和背坡收进地形，天窗光束和冰道反照使用局部着色近似。
- 45 块独立冰体换成一条封闭冰舌，横断面随坡变化。两侧保留碎石带，移除上方两株孤树。几何检查仍能测到地下封口的局部交叠和相邻冰柱根裙的相交。地表以上的洞壳和冰舌检查未检出外露交叉，实拍未见白尖或断缝。
- 157 米水位与湖床三角面求交。Draco 解码后 1,222 个顶点有 235 档水深，范围 0 至 30.49 米，最大量化误差 6.3 厘米。湖周 49 棵覆雪冷杉共享两级模型，近景 4,956 面，远景 936 面。温泉旁的叠石与外圈雪岩分别布置。

## 本机验证

内置浏览器 1280 × 720 逐机位截图，另测 1920 × 1080。最高画质、2048 阴影下，13 个细节机位和全岛总览稳定采样均为 60 FPS。细节机位 134,762 至 400,454 面，全岛 467,746 面。全高清初次载入读到 59 FPS，窗口最长帧 66.6 ms。服务重启前旧页有 Vite 连接错误，重新载入后的巡检未新增错误。以上为本机窗口采样。

`npm run check` 和 `npm run lint` 通过。`npx vitest run --maxWorkers=1` 通过 149 项、跳过 1 项。`npm run build` 构建 89 页，保留 Three.js 分包 638.71 kB 的体积警告。

本轮五个 GLB 合计 11,503,604 字节，比上一版增加 601,264 字节。模型、脚本和实拍保存在本机忽略目录 `scripts/pelican-blender/out/earth_next_src` 及其相邻导出目录，未上传。上一轮工程与导出备份在 `review/glacierBase`。从该备份启动 Blender 后可用 `glacier_pass.py` 重建至 `review/glacier`。在当前工程运行 `glacier_qa.py` 生成几何检查数据，再从仓库根目录执行 `node scripts/pelican-blender/out/earth_next_src/review/glacier/decode.cjs` 检查实际导出物。
