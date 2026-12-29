# 群山岛 · Stage 2.5A 查房记录

[进入本机飞览](http://127.0.0.1:4321/game/pelican-earth-preview/) · [磁盘工程](../scripts/pelican-blender/out/earth_next_src/review/25a/../../pelican_earth_next.blend) · [截图索引](../scripts/pelican-blender/out/earth_next_src/review/25a/proof.jpg) · [原始采样](../scripts/pelican-blender/out/earth_next_src/review/25a/samples.json) · [扫描](../scripts/pelican-blender/out/earth_next_src/review/25a/scan.log) · [导出与路网](../scripts/pelican-blender/out/earth_next_src/review/25a/metrics.txt)

本轮止于 2.5A。以磁盘 Stage 2 副本增量修整，保留 stage2_saved/，整个过程使用独立 Blender 5.3 进程，未操作未保存窗口、现役游戏及 earth-v2。工程、GLB、图集和 Python 工具在本机忽略目录内，单独复制仓库不会包含这些文件。河口仅有静态渔船，未开展岛链、航运和生物。

## 实机预算

内置浏览器 1280×720。按 1–6 切换，01 通览，其余随区。HUD 每约 750 ms 更新，悬停查看本次页面载入以来峰值，包含阴影重绘。各机位按停稳帧记录，北背和垂直俯视分别重新加载。

| 机位 | FPS | Calls | △ |
| --- | ---: | ---: | ---: |
| 01 全岛 | 60 | 135 | 448,576 |
| 02 高桥 | 60 | 88 | 287,413 |
| 03 冰洞 | 60 | 40 | 175,800 |
| 04 裂谷 | 60 | 110 | 336,720 |
| 05 港湾 | 60 | 60 | 235,980 |
| 06 红岩 | 60 | 97 | 354,308 |
| 北背 | 60 | 134 | 448,324 |
| 垂直俯视 | 60 | 135 | 448,576 |

全岛重新载入与垂直俯视峰值 479,534 △、148 calls，北背 479,282 △、147 calls。离 600k 还有 120,466 △。没有手动清浏览器缓存。全岛首个窗口 58 FPS，六台预设停稳均为 60。部分独立近景初载 57–61 FPS，不承诺每一帧都跑满。环视中面板可能仍显示上一朝向的读数。控制台未见 warning/error。320×700、375×812 是模拟视口，未测手机硬件。

| 本地文件 | 字节 |
| --- | ---: |
| next_terrain.glb | 2,273,932 |
| next_landmarks.glb | 1,295,740 |
| next_canyon.glb | 435,584 |
| next_season.glb | 4,409,952 |
| 合计 | 8,415,208 |

61 个 EXT_mesh_gpu_instancing 节点，Draco。包体仅计四份 GLB。Blender 全量场景与按视锥和距离筛选后的浏览器帧数值分开统计。

## 几何复核

| 路线 | 长度 m | 最大纵坡 | 单步最大折角 |
| --- | ---: | ---: | ---: |
| Meridian | 5893.50 | 16.48% | 5.78° |
| Towpath | 1765.42 | 15.46% | 5.60° |
| Glacier | 203.75 | 0% | 0.79° |
| Launch | 429.83 | 17.14% | 0.69° |

重开磁盘工程，中心和两侧采样的地形挡路、压水、意外悬空、左右边及中心线自交均为 0。冰壳非流形边 0，1,658 棵树的树根高于落点 0。扫描覆盖采样点与骑行净空，不能据此推断所有道具在任意视角都无交叠。修整时发现的湖水盖路、港区吊臂和冰川岩脊占道已回归通过。

## 复拍索引

在飞览路径后加 `?detail=shack`，将值换成下表同名文件的主名即可复位。图集共 49 张浏览器原片，另有 Blender b1–b6。13 组鼠标横拖两次各约 180°，文件带 -1 为反打，主名为转回。抽检范围内未再看到原来的屋顶开口、阶梯挡路、崖面飘片、方山叠盖和河口直切。

| 区域 | 复拍 |
| --- | --- |
| 预设与高空 | w1–w6、north、zenith |
| 海滩与西岸 | umbrellas、beach、farm、grove、ranch |
| 河口与裂谷 | estuary、delta、dock、shack、cliff、falls |
| 北境 | snowback、spring、lake、spill、entry、exit |
| 东南 | summit、bar、lagoon |
| 港湾 | terrace、quay、pierNorth、pierSouth、tower、launch |
| 窄屏 | mobile320、mobile375 |

## 品味与设计决策日志

| 区域 | 取舍与落地 |
| --- | --- |
| 木屋与裂谷 | 用双坡板缝、压脊、出檐遮实木墙，柴堆、挂网钓台、薄烟提供尺度。移除悬挑薄片并让岩纹沿连续坡面走，保留深潭苔石、雾、芦苇和菌菇。桥面用世界坐标石纹和带抗锯齿的横缝，省去逐块铺石。 |
| 河口与浅海 | 按实际陆海交点计算水深色，河面外扩、下沉并随距离羽化。弯沙洲、潮礁、浮木和灯标打散水线。木码头岸端向陆地延伸 12.6 m，接入实测岸坡。 |
| 牧场与花田 | 留出海风视廊，栅栏、草卷、红顶谷仓与观景亭集中成组。花田沿曲边散落花头，蜂箱、农具车和彩旗放在地边。樱冠多球簇使用径向法线，风车 0.51 rad/s。海蚀岩沿岸布置，阳伞按伞面余量避礁，三组九把配躺椅、冲浪板和木亭。 |
| 雪山与冰湖 | 北背用两侧不对称、贴地的玄武岩断脊衬冰川舌，避开整条道路。湖缘顺地形调整，溢流口收窄，冰口积雪渐薄。风旗、石堆、木牌和石池围出休息点。温泉、轻烟和瀑雾复用透明材质，过近可辨低面数轮廓。 |
| 红岩与秋谷 | 风蚀阶梯共享环边和单一顶盖，峰体分叉偏移，碎石扇收脚。降低夕照雾密度，保留暖侧光。枫林间放野餐桌和石灯笼，护栏、仙人掌衔接湾岸的草顶吧、吊床和珊瑚。 |
| 港城与海角 | 南北木道改连续缓坡；石坝、石板巷、后山挡墙衔接街面。原 512×1536 图带调整 6/20 窗格，熄灯与柔橙共 30%，窗格不增加绘制。四栋楼补檐顶设备与细灯带。黑松、观海亭、弯道路灯、货棚吊臂、防波堤、航标、守塔屋和引导浮列串起岸线。 |
| 性能与光影 | 高空仍筛掉微物。散布实例按距离带筛选，大树按坐标稳定抽稀，树冠树干共享种子，护栏桥桩保持完整。合批近物按包围球剔除，个别组合边缘会同时显隐。阴影按焦点限额，减少远处细物投影。纹理预上传与异步编译将部分成本移到加载阶段。 |

## 回归

[npm run check](../scripts/pelican-blender/out/earth_next_src/review/25a/check.log) 为 0 错误、0 警告、0 提示，含 lint。 [npx vitest run --maxWorkers=1](../scripts/pelican-blender/out/earth_next_src/review/25a/vitest.log) 通过 21 文件、141 项。 [npm run build](../scripts/pelican-blender/out/earth_next_src/review/25a/build.log) 生成 89 页，Vite 提醒 Three.js 共享分块 638.71 kB 超过 500 kB。未发布。

---

# 群山岛 · Stage 2 历史交房记录与品味设计决策日志

[进入本机飞览](http://127.0.0.1:4321/game/pelican-earth-preview/) · [Blender 工程](../scripts/pelican-blender/out/earth_next_src/pelican_earth_next.blend) · [本机图集](../scripts/pelican-blender/out/earth_next_src/review/stage2/)

数字键 1–6 切机位。左上「通览光」切到「随区昼夜光」，再次点击恢复。选 1 时高空日照自动回到清透通览。拖动转向、滚轮推进，WASD 飞行，Q/E 升降。鼠标悬停性能读数查看当前采样窗峰值。预览只在本地 dev 加载模型。保留旧游戏、现役资源和窗口里的未保存工作。未接入骑行玩法。

## 实机指标

内置浏览器桌面 1280×720，01 用通览光，02–06 用随区光。数字取自机位停稳后页面的 WebGLRenderer.info。另记录约 750 ms 窗口内的帧峰值，含重新生成的阴影。截图中转身途中 HUD 可能显示上一个窗口。[采样序列](../scripts/pelican-blender/out/earth_next_src/review/stage2/samples.json)保留同名视点的转身与复位读数。

| 实机截图 | FPS | Calls | △ |
| --- | ---: | ---: | ---: |
| [01 全岛](../scripts/pelican-blender/out/earth_next_src/review/stage2/w1.jpg) | 60 | 175 | 523,614 |
| [02 高桥](../scripts/pelican-blender/out/earth_next_src/review/stage2/w2.jpg) | 60 | 92 | 288,539 |
| [03 冰洞](../scripts/pelican-blender/out/earth_next_src/review/stage2/w3.jpg) | 60 | 40 | 180,202 |
| [04 裂谷](../scripts/pelican-blender/out/earth_next_src/review/stage2/w4.jpg) | 60 | 113 | 329,158 |
| [05 港湾](../scripts/pelican-blender/out/earth_next_src/review/stage2/w5.jpg) | 60 | 58 | 210,228 |
| [06 红岩](../scripts/pelican-blender/out/earth_next_src/review/stage2/w6.jpg) | 60 | 100 | 334,162 |

- 冷启动首个窗口 28 FPS，峰值 196 calls、598,574 △，仅余 1,426 △。北背首次 195 calls、598,322 △。后续增加物件需重新评估远景。快速转身读到 56–60 FPS，近景记录中最高 144 calls、390,379 △。这些为所测窗口，不能外推全部飞行帧。
- [375×812 港湾](../scripts/pelican-blender/out/earth_next_src/review/stage2/mobile.jpg)切光照和机位后 60 FPS、60 calls、210,308 △。仅模拟窄屏。最终浏览器复测无新增 error/warn，前期出现过的天空重复声明已修复。
- [自动验收输出](../scripts/pelican-blender/out/earth_next_src/review/stage2/metrics.txt)和[地基复扫](../scripts/pelican-blender/out/earth_next_src/review/stage2/validation.txt)。四个 GLB 共 6,999,240 字节，包括 terrain 2,270,356、landmarks 1,296,220、canyon 957,340、season 2,475,324，68 组 EXT_mesh_gpu_instancing，Draco 压缩。总量不含贴图、JSON、JS 与解码器。
- npm run check 通过，Astro 168 文件 0 错误、0 警告、0 提示，Functions 及 Biome 211 文件通过。npx vitest run --maxWorkers=1 通过 21 文件、141 项。npm run build 生成 89 页，仍有 Vite 大分块提示。

## 路网与地基

| 路线 | 三维里程 m | 最大纵坡 | 最大三维折角 |
| --- | ---: | ---: | ---: |
| Meridian | 5893.50 | 16.48% | 5.78° |
| Towpath | 1765.42 | 15.46% | 5.60° |
| Glacier | 203.75 | 0 | 0.79° |
| Launch | 429.83 | 17.14% | 0.69° |

按 next_route.json 毫米精度计算，纵坡为高差绝对值除水平距离。主环含闭合接缝，冰道与其重叠。逐线检查中心及左右边线的平面自交均为 0。按约 1.25 m 间隔取中心及双侧采样，地形顶穿、水面压路、非桥区异常净空均为 0。另沿骑手高度对独立建筑网格做射线检查。1,707 棵树根部与地表比对无悬空，冰隧道壳体非流形边 0。扫描不等同于全空间每个三角面的碰撞证明，飞览仍可自由穿墙。

## 环视截图清单

[图集目录](../scripts/pelican-blender/out/earth_next_src/review/stage2/)含 72 张浏览器截图、6 张 Blender Cycles 构图小样。以实际鼠标水平拖动约 2,094 像素完成一圈。带 -1、-2、-3 的主机位图片为分次转身记录。下表每个辅助视点均有单独入口，配对图为原朝向与约 180° 反打。

| 视点 | 取景 | 反打 |
| --- | --- | --- |
| [西洞口](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=exit) | [exit](../scripts/pelican-blender/out/earth_next_src/review/stage2/exit.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/exit-1.jpg) |
| [东洞口](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=entry) | [entry](../scripts/pelican-blender/out/earth_next_src/review/stage2/entry.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/entry-1.jpg) |
| [冰道与天窗](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=crystal) | [crystal](../scripts/pelican-blender/out/earth_next_src/review/stage2/crystal.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/crystal-1.jpg) |
| [雪脊上空](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=ridge) | [ridge](../scripts/pelican-blender/out/earth_next_src/review/stage2/ridge.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/ridge-1.jpg) |
| [冰碛湖](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=lake) | [lake](../scripts/pelican-blender/out/earth_next_src/review/stage2/lake.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/lake-1.jpg) |
| [溢流口](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=spill) | [spill](../scripts/pelican-blender/out/earth_next_src/review/stage2/spill.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/spill-1.jpg) |
| [桥头](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=bridge) | [bridge](../scripts/pelican-blender/out/earth_next_src/review/stage2/bridge.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/bridge-1.jpg) |
| [桥下回望](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=viaduct) | [viaduct](../scripts/pelican-blender/out/earth_next_src/review/stage2/viaduct.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/viaduct-1.jpg) |
| [入海口](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=mouth) | [mouth](../scripts/pelican-blender/out/earth_next_src/review/stage2/mouth.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/mouth-1.jpg) |
| [小屋](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=cabin) | [cabin](../scripts/pelican-blender/out/earth_next_src/review/stage2/cabin.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/cabin-1.jpg) |
| [瀑布](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=falls) | [falls](../scripts/pelican-blender/out/earth_next_src/review/stage2/falls.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/falls-1.jpg) |
| [北引坡](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=pierNorth) | [pierNorth](../scripts/pelican-blender/out/earth_next_src/review/stage2/pierNorth.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/pierNorth-1.jpg) |
| [南引坡](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=pierSouth) | [pierSouth](../scripts/pelican-blender/out/earth_next_src/review/stage2/pierSouth.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/pierSouth-1.jpg) |
| [木栈道](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=pier) | [pier](../scripts/pelican-blender/out/earth_next_src/review/stage2/pier.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/pier-1.jpg) |
| [港池](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=quay) | [quay](../scripts/pelican-blender/out/earth_next_src/review/stage2/quay.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/quay-1.jpg) |
| [后山观景弯](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=pass) | [pass](../scripts/pelican-blender/out/earth_next_src/review/stage2/pass.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/pass-1.jpg) |
| [灯塔](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=tower) | [tower](../scripts/pelican-blender/out/earth_next_src/review/stage2/tower.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/tower-1.jpg) |
| [斜拉桥](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=rail) | [rail](../scripts/pelican-blender/out/earth_next_src/review/stage2/rail.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/rail-1.jpg) |
| [发射台](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=launch) | [launch](../scripts/pelican-blender/out/earth_next_src/review/stage2/launch.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/launch-1.jpg) |
| [红岩背面](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=reverse) | [reverse](../scripts/pelican-blender/out/earth_next_src/review/stage2/reverse.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/reverse-1.jpg) |
| [秋谷](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=autumn) | [autumn](../scripts/pelican-blender/out/earth_next_src/review/stage2/autumn.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/autumn-1.jpg) |
| [林荫道](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=grove) | [grove](../scripts/pelican-blender/out/earth_next_src/review/stage2/grove.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/grove-1.jpg) |
| [樱林上空](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=orchard) | [orchard](../scripts/pelican-blender/out/earth_next_src/review/stage2/orchard.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/orchard-1.jpg) |
| [风车花田](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=farm) | [farm](../scripts/pelican-blender/out/earth_next_src/review/stage2/farm.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/farm-1.jpg) |
| [起点海滩](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=beach) | [beach](../scripts/pelican-blender/out/earth_next_src/review/stage2/beach.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/beach-1.jpg) |
| [北背全景](http://127.0.0.1:4321/game/pelican-earth-preview/?detail=north) | [north](../scripts/pelican-blender/out/earth_next_src/review/stage2/north.jpg) | [反打](../scripts/pelican-blender/out/earth_next_src/review/stage2/north-1.jpg) |

## 品味与设计决策日志

| 选择 | 备选及取舍 |
| --- | --- |
| 港城后山北绕，观景弯留出朝海的低侧护栏。瀑布支线沿西坡双折返 | 直接插值压低峰顶会毁掉湖面高差。延长线路能保留冰洞、桥面和雪湖标高，代价是主环比初版长约 2.11 km |
| 圆滑转角后按弧长重采样，支路端点锁回主线 | 仅增加插值点会保留锐角。新曲线按实际坡度、内外缘和分岔复验 |
| 顺地形下折的路肩加噪声混色，碎石分簇摆放。桥头分层拱座、外张翼墙、成对灯柱 | 全路透明叠面容易排序闪烁。窄石带在近景交代土石交界，主桥留出天际线 |
| 冰洞共用边环形成闭合厚壳，双天窗内收，晶体用蓝青棱面，光片小幅叠加 | 完整体积散射成本较高。透明光片和掠射高光成本低，冰面反射为近似，未使用实时平面反射 |
| 湖岸抬高后单独挖出溢流槽。路牌和积雪石块错开路缘 | 湖面整体扩大容易穿到瀑布两侧。将河槽与湖面局部重叠消除远看断层 |
| 三色花田顺坡弯曲，风车 3 座，独立翼轴，海上气球 3 只。樱林集中在下坡弯道 | 全坡铺花会弱化樱花与海面的揭示。花田用地表色带和着色器小花，近距离仍有插画化的块面 |
| 红岩加厚背拱，脚下留碎石扇，背坡台地保留横向色带。椰林与枫树分开 | 同色岩块难读层次。采用夸张而有节制的风蚀层线，远处方山和树冠保留明显低多边形风格 |
| 沿港池三排建筑共享一张 512×1536 自绘 Trim Sheet，整排合批，4 座较高的灯带楼 | 单窗几何和逐户独立材质会显著增加提交。共用窗带、檐口与砖色，远处仍能看出窗格重复 |
| 栈道纵向走向保持连贯，横板缝、石阶、长椅与系泊灯控制节奏。灯塔保留暖金色，发射台用冷色环轨 | 密集霓虹会抢走灯塔焦点。水面按湾弧和波纹模拟灯影，局部加色光晕代替全屏泛光 |
| 五区按相机坐标渐混，固定日照方向，修改光色、天光、雾、云与极光 | 自转太阳会让阴影贴图持续重绘。气氛跟随空间，和骑行速度解耦。灯塔扫光为透明光锥 |
| 近处按距离带压缩实例，阴影额外限制投射批次和三角形 | 只检查静止帧会漏算转向重绘。以次要远物投影和个别远景实例的显隐变化换取帧预算，保留 HUD 峰值方便查房 |

## 增量维护

以磁盘 .blend 为源。out/ 受忽略规则管理，需连同本地材质和建模脚本保存。stage1_saved/ 为修补前备份，foundation/ 为铺装前的地基副本。日常增量编辑后用独立 Blender 5.3 加载已保存工程，执行 publish.py、scan.py，再用 py -3.14 verify.py 检查实际导出。inspect_views.py 传入绝对输出目录生成小样。不要把阶段迁移脚本当成日常导出命令。手绘图带由 harbor.ts 定义，bands.mjs 输出同源绘制指令供 look.py 在 Blender 打包。预览代码不依赖 Node 运行时。
