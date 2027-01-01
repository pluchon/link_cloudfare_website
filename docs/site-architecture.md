# 站点实现现状详述

> 配合根目录 `AGENTS.md` 阅读，记录 3D 书房、门户黑洞与游戏/画廊的本地实现细节。线上版本以 Pages 部署记录为准。

## 场景的入口和寿命

- 普通页面用 Astro ClientRouter。书房和门户分别在有效首帧、GPU 就绪后记下本标签页的访问状态。回访加快进度追赶和收幕，减弱动效优先。失败、无 WebGL 和超时不能单独确认成功。
- 望远镜夜间进入目镜时可预取门户，确认时复用在途请求。门户向目标页俯冲时准备资源。[预取](../src/shared/transition/prefetch.ts)负责去重、慢网降级、失效和重试，[离场](../src/features/door/loader.ts)只协调转场。返回书房沿用首帧揭幕。
- [书房](../src/features/study-room/scene.ts)由 room-client 连接 UI，study-loader 管进度，load-assets 读清单，model-parts 装配交互部件、遮挡和拾取。书脊颜色由 src/room/book-colors.json 提供。保留五套光照图、Cycles 多角度自检和 .blend 原件。
- [门户](../src/features/door/scene.ts)独立启动。cosmos 保存星图与光学实现，probes 定义五个分类，navigation 判断返回目标，labels 布局标注。相机与帧调度由场景统一驱动。
- [骑车](../src/features/pelican/game-session.ts)协调骑手、物理和阶段。gameplay/input 管键盘和指针，gameplay/score 管拾取与连击，ui/status 更新仪表。earth-v2/island-transfer 在跨海桥中点移交预加载的地形，先释放原岛再创建下一座。未交接的模型由预加载方释放，迟到的模型由接收方丢弃并释放。音效和当前区域曲目不阻塞开场，按行进方向准备下一段音乐，保留 99% 处的首次奖励。重生成前关闭游戏页面。

## 5. 独立 3D 书房首页（`/`）

- **模型和光照**　Blender 5.3 后台运行 `scripts/room-blender/build_room.py`。木作在 `joinery.py`，家具与观星角在 `furniture.py` 和 `scholar_corner.py`。源工程和诊断图只留在 `out/indirect/`。Cycles 单独烘焙接触遮蔽与五套间接光，太阳、窗影和灯具直射由网页计算。当前导出使用 ROOM_AO_SAMPLES=16、ROOM_LIGHT_SAMPLES=48、ROOM_PREVIEW_SAMPLES=12。
- **同源分发**　检查导出后用 `py -3.14 -B scripts/room-blender/prepare_assets.py --install` 更新 `src/room/` 内的 GLB 和 WebP。构建只依赖仓库文件。首页和预取共用 `shared/assets/room.ts`，Vite 生成带哈希的文件。缩略图保留在 `src/room/thumbs/`，将原图在 personal_website_picture 下的相对路径用下划线连接，再附加 .webp。增换头像、画作或封面时同步更新，检查预览请求。缺图会回退到内容链接。
- **按需加载**　初始只取权重非零的时段图。打开时间盘可预取邻近时段，慢网或省流量跳过。白天拉帘再请求闭帘图。光照图加载失败时保持已显示的光照，后续操作重试。`lightmap-cache.ts` 复用在途请求。
- **相机、交互与昼夜**：固定站位 360° 自由环视 + 脚下淡灰锚点，支持滚轮与移动端双指捏合调 FOV；悬停家具用 `EdgesGeometry` 勾勒 1px 轮廓；点击窗帘触发弹簧布料物理拉合与实时日光/拉帘光照图过渡；点击墙钟或底栏时钟图标打开原神风 `TimeDial` 星盘（固定尺寸卡片、双时针、多日 `+ N日` 预留槽位、拖拽冻结主题、确认后平滑扫过昼夜与房间灯光）；点击望远镜分两段慢速飞入黄铜目镜（可摇镜看 3D 银河，夜晚可前往 `/door/`，白天置灰提示）；五格书柜 1:1 陈列文章精装书与可点击铭牌，展开 3D 纸质阅读册；电视机播放鹈鹕骑车开场选角画面。
- **性能与移动端**：关闭角落点光源 6 面立方体投影与百余本内嵌书本实时投影；阴影按太阳角变化节流刷新；窄屏按实物与铭牌范围取景。`static-culling.ts` 对大型静态网格按可见分区重排三角形索引，阴影和拾取保留完整模型。移动端 DPR 封顶 `1.25`、阴影减半且仅留主日光与台灯两路，并支持拖拽期动态降档兜底（统一在 `render()` 前 `setSize()` 防止清空缓冲黑闪）。

---

## 6. 门户页（`/door/`）与斯隆长城连续深空

- **单场景多尺度融合**：基地黑洞（人马座 A*）与斯隆长城 5 系星图（`base` / `gallery` / `tags` / `about` / `game`，节点定义位于 `src/features/door/cosmos/nodes.ts`，星图渲染位于 `src/features/door/cosmos/starmap.ts`，微缩图在 `src/features/door/mini-map.ts`）位于同一 WebGL 深空场景，经右侧连续对数尺度滑尺（`6 Rs -> 1.4 Gly`）无停顿过渡。移动端滑尺热区 `>= 48px`、`touch-action: none` + `stopPropagation()` 防画布穿透、靠近游标原地免跳变抓取、`1:1` 触控杠杆与拖拽期实时刻度浮标。
- **可见结构和数据来源**　银河、近邻与栏目星系为导航示意。近邻方位和距离参考 [McConnachie 等](https://articles.adsabs.harvard.edu/pdf/2005MNRAS.356..979M)。巡天点来自 [SDSS DR17](https://www.sdss4.org/dr17/)，范围依据 [Einasto 等第 2.1 节](https://arxiv.org/pdf/1105.1632#page=3)。见 [提取和误差说明](../scripts/door-blender/README.md)。点集按缩放意图加载，缺失时保留标签和重试入口。请勿用随机点补齐巡天边界。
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
