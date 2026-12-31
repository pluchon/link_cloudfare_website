# 群山岛海床与海蚀崖复查

[本机预览](http://127.0.0.1:4386/game/pelican-earth-preview/) · [巡检图集](../scripts/pelican-blender/out/earth_next_src/review/coast/index.html) · [可编辑工程](../scripts/pelican-blender/out/earth_next_src/pelican_earth_next.blend)

按 `]` 进入下一处，按 `[` 返回上一处。43 个机位依次覆盖 18 个水下角度、13 段海岸、12 个陆上细节。可复制带 `?detail=` 的链接复拍。数字键 1–6 保留原有预设。Q 下潜，E 上升，拖动视角，WASD 平移，Shift 加速。

| 复查对象 | 建议起点 |
| --- | --- |
| 河口下切、海盆和水面背面 | [沟底](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=canyonDive) · [冲积扇](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=fanDive) · [仰视](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=upDive) |
| 外海岛基 | [风车岛](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=millDive) · [鹈鹕岩背面](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=rookBack) |
| 涉水结构 | [发射台](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=launchDive) · [桥墩](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=pilesDive) · [护岸](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=quayBack) · [渔棚](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=dockDive) |
| 环岛海蚀崖 | [南岸起点](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=southCliff) · [西北](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=northWest) · [北背](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=basalt) · [灯塔](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=capeCliff) · [红岩](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=redShelf) |
| 牧场、木亭和蜂箱 | [场院](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=yard) · [木亭](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=lookout) · [盘山弯道](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=bend) · [蜂箱](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=apiary) |
| 瀑布与湖口 | [侧面](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=spillSide) · [首级跌水](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=weir) · [高桥](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=fromBridge) · [木屋](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=fromCabin) |

## 设计与维护记录

- 海床沿海面与各岛网格的交线生成浅滩与礁台，外围使用逐渐变疏的环形网格。南向水道在鹈鹕岩西侧弯过，进入冲积扇。水面背面有波纹亮斑，水下散射随视线、水深改变。水上视角不绘制外圈海床。下潜时按实际地形限制相机高度。
- 灰岩、玄武岩与砂岩分区铺设岩裙。按概念图保留开阔草坪和湾口，砂岩用多层退台，北面压低草色。六段海岸由同一套可编辑原型导出近景和减面远景。模型切换保留距离差，贴近地面的植被和碎石保留至少 190 米的距离带。
- 桥台与桩基向下埋入实测地形。牧场校验坡度、距海岸和道路的间距，谷仓前留空。木亭保留位置，用错缝砌石承托。15 个蜂箱各有四根支腿。瀑布六块苔石按河床落位，湖面按 157 米水位裁切，仅保留相连的湖盆。
- 本机工程、辅助脚本、导出物和复查图集均在忽略目录 `scripts/pelican-blender/out/`。备份在 `earth_next_src/review/coastBase/`。日常以当前主工程和同目录 `publish.py`、`packing.py` 为准。只在原版快照上运行增量建模脚本 `coast_pass.py`，不要重复应用。共享地形边界保留原精度，独立模型采用 17 位位置量化。单独克隆 Git 无法还原本地素材。
- 变更仅用于开发飞览。保留现役双岛和骑行入口，未进行全局光照重做、上传或发布。

## 验证范围

内置浏览器 1280×720，通览光。全岛停稳为 60 FPS、170 次绘制、461,804 个三角形。整轮采样峰值 182 次绘制、492,768 个三角形，包含重绘阴影。转向和切镜窗口存在短暂波动。截图 HUD 最多滞后约 750 ms，停稳数据见 [采样记录](../scripts/pelican-blender/out/earth_next_src/review/coast/samples.json)。最终巡检无控制台警告或错误。320×700、375×812 仅模拟窗口，未测手机硬件。

[接地与截面](../scripts/pelican-blender/out/earth_next_src/review/coast/contacts.log) 显示 714 个海床边界点均匹配，外环反向面 0。[地形扫描](../scripts/pelican-blender/out/earth_next_src/review/coast/scan.log) 检查四条路线、骑行净空、1,865 棵树和法线，未检出挡路、压水、异常悬空或浮根。导出校验记录五包共 9,144,316 字节，最大单包 4,667,184 字节，不计贴图与代码。抽样不能覆盖所有视线或证明任意两个网格之间完全没有相交。

仓库检查包括 `npm run check`、`npm run lint`、`npx vitest run --maxWorkers=1` 和 `npm run build`。旧双岛跨岛接缝测试在两份本地路网导出均缺失时按原逻辑跳过，构建保留 Three.js 大分块提示。
