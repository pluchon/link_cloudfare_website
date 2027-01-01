# 站点实现现状详述

> 配合根目录 `AGENTS.md` 阅读，记录 3D 书房、门户黑洞与游戏/画廊的本地实现细节。线上版本以 Pages 部署记录为准。

## 场景的入口和寿命

- 普通页面用 Astro ClientRouter。书房和门户分别在有效首帧、GPU 就绪后记下本标签页的访问状态。回访加快进度追赶和收幕，减弱动效优先。失败、无 WebGL 和超时不能单独确认成功。
- 望远镜夜间进入目镜时可预取门户，确认时复用在途请求。门户向目标页俯冲时准备资源。[预取](../src/shared/transition/prefetch.ts)负责去重、慢网降级、失效和重试，[离场](../src/features/door/loader.ts)只协调转场。返回书房沿用首帧揭幕。
- [书房](../src/features/study-room/scene.ts)由 room-client 连接 UI，study-loader 管进度，load-assets 读清单，model-parts 装配交互部件、遮挡和拾取。两个 JSON 留在 src/room 供脚本写入。保留五套光照图、Cycles 多角度自检和 .blend 原件。
- [门户](../src/features/door/scene.ts)独立启动。cosmos 保存星图与光学实现，probes 定义五个分类，navigation 判断返回目标，labels 布局标注。相机与帧调度由场景统一驱动。
- [骑车](../src/features/pelican/game-session.ts)协调骑手、物理和阶段。gameplay/input 管键盘和指针，gameplay/score 管拾取与连击，ui/status 更新仪表。earth-v2/island-transfer 在跨海桥中点移交预加载的地形，先释放原岛再创建下一座。未交接的模型由预加载方释放，迟到的模型由接收方丢弃并释放。音效和当前区域曲目不阻塞开场，按行进方向准备下一段音乐，保留 99% 处的首次奖励。重生成前关闭游戏页面。

## 5. 独立 3D 书房首页（`/`）

- **空间与建模管线**：中世纪学者风封闭式阁楼书房（斜屋顶 + 观星老虎窗 + 拱形主窗 + 西墙五格书柜 + 复古电视机 + 地板休闲阅读角 + 东墙实时走时挂钟与画廊），采用本机 Blender 5.3 无头模块化管线 `scripts/room-blender/room_pkg/`（`architecture` / `furniture` / `scholar_corner` / `rest_nook` / `ceiling_decor` / `materials` / `baking` / `utils`）构建并同步导出 `.blend` 与 Draco 压缩 `study-room.glb`（约 1.09 MB，本地解码器 `public/room/draco/`）及 2048 Contact AO（发布 WebP 缩至 1024） + 5 套 OIDN 降噪光照贴图（黎明/正午/拉帘正午/黄昏/夜晚），经 `upload.py` 上传 OSS 写入 `src/room/assets.json`；本地 `astro dev` 经 `devRoomAssetsPlugin` 直出 `scripts/room-blender/out/` 避免局域网联调被 OSS 防盗链拦截。
- **相机、交互与昼夜**：固定站位 360° 自由环视 + 脚下淡灰锚点，支持滚轮与移动端双指捏合调 FOV；悬停家具用 `EdgesGeometry` 勾勒 1px 轮廓；点击窗帘触发弹簧布料物理拉合与实时日光/拉帘光照图过渡；点击墙钟或底栏时钟图标打开原神风 `TimeDial` 星盘（固定尺寸卡片、双时针、多日 `+ N日` 预留槽位、拖拽冻结主题、确认后平滑扫过昼夜与房间灯光）；点击望远镜分两段慢速飞入黄铜目镜（可摇镜看 3D 银河，夜晚可前往 `/door/`，白天置灰提示）；五格书柜 1:1 陈列文章精装书与可点击铭牌，展开 3D 纸质阅读册；电视机播放鹈鹕骑车开场选角画面。
- **性能与移动端**：关闭角落点光源 6 面立方体投影与百余本内嵌书本实时投影；阴影按太阳角变化节流刷新；窄屏按实物与铭牌范围取景。`static-culling.ts` 对大型静态网格按可见分区重排三角形索引，阴影和拾取保留完整模型。移动端 DPR 封顶 `1.25`、阴影减半且仅留主日光与台灯两路，并支持拖拽期动态降档兜底（统一在 `render()` 前 `setSize()` 防止清空缓冲黑闪）。

---

## 6. 门户页（`/door/`）与斯隆长城连续深空

- **单场景多尺度融合**：基地黑洞（人马座 A*）与斯隆长城 5 系星图（`base` / `gallery` / `tags` / `about` / `game`，节点定义位于 `src/features/door/cosmos/nodes.ts`，星图渲染位于 `src/features/door/cosmos/starmap.ts`，微缩图在 `src/features/door/mini-map.ts`）位于同一 WebGL 深空场景，经右侧连续对数尺度滑尺（`6 Rs -> 1.4 Gly`）无停顿过渡。移动端滑尺热区 `>= 48px`、`touch-action: none` + `stopPropagation()` 防画布穿透、靠近游标原地免跳变抓取、`1:1` 触控杠杆与拖拽期实时刻度浮标。
- **全程序黑洞与光学**：`src/features/door/cosmos/shaders/hole.frag.glsl` 采用全屏光线步进，尾段使用 C¹ 连续 Schwarzschild 积分消除高碰撞参数外环接缝；`sky()` 保持单一调用点无分支混色；空间站/探测器/小行星经 `warp.ts` 顶点透镜对齐，灯光须启用 `layers.enable(IMAGE_LAYER)`；与书房共用 `src/shared/utils/render-scale.ts`，连续两个 30 帧窗口平均帧间隔低于 18.5ms 且无拖动时逐步恢复清晰度，统一于下一帧 `render()` 前调整画布尺寸防闪黑；终端数据在构建期直写 HTML（禁 iframe）。

---

## 8. 游戏大厅（`/game/`）与画廊（`/gallery/`）详述

- **游戏大厅**：每款游戏一份 `src/content/game/*.md`，成绩存 `localStorage`；音频经 `src/game/audio-cache.ts` 分格写入 `Cache Storage`，由 `scripts/game-audio/pelican.py` 合成、`py -3.14 scripts/game-audio/upload.py` 上传 OSS（重生成前先关本地游戏页）。
  - **果冻 2048**（`src/game/jelly/`）：手写位置动力学软体 + Web Audio 现场合成。
  - **鹈鹕骑车**（`src/features/pelican/`）：`/game/pelican-ride/` 从 `game-session.ts` 启动。`earth-v2/` 保留现有双岛、路网、气候与实例数据校验。`rider/` 和 `camera/` 仍依赖旧样条接口，迁移路网时需一起验证。`stages/` 管理阶段交接和升空，宇宙篇尚未接入。自定义几何体必须有法线，点光源复用 `world.lamp`，画质只降不升。
    - 本地开发沿用 `scripts/pelican-blender/out/` 与 `scripts/game-audio/out/`，生产资源由 `pelican-assets.json` 和 `audio/audio.json` 指向 OSS。保留 `nn-pelican-ride`、`nn-pelican-rider` 及原有音频缓存键。两份本地路网导出都缺失时，跨岛接缝集成测试会跳过。
    - 地图制作以 Blender 图形界面的 .blend 工程为准。`scripts/pelican-blender/pelican_pkg/` 提供可选的骑手、动物、道具、植被与材质辅助函数，导入时不清场。导出 GLB 时保留节点名、局部轴心、法线和顶点色。用 `py -3.14 scripts/pelican-blender/verify_assets.py` 检查四份通用模型。`upload.py` 仍对应 v2 整套资产。清理工作区前确认忽略的源工程和导出物没有遗漏。
    - v3 先做 4.5 km 空镜与自由飞览，验收后再接入三级路网和骑行。当前游戏入口仍运行 v2。
- **画廊**（`/gallery/`）：清单 `src/content/gallery.json`，分类限定 `插画`/`漫画`/`海报`/`角色立绘`/`常服设定`/`头像特写`，透明底设 `cutout: true`，`summary` 控制单行内；角色与常服统一画完整穿戴效果，不画拆分图。
