# 站点实现现状详述

> 配合根目录 `AGENTS.md` 阅读，记录 3D 书房、门户黑洞与游戏/画廊的本地实现细节。线上版本以 Pages 部署记录为准。

## 场景的入口和寿命

- 普通页面用 Astro ClientRouter。书房和门户分别在有效首帧、GPU 就绪后记下本标签页的访问状态。回访加快进度追赶和收幕，减弱动效优先。失败、无 WebGL 和超时不能单独确认成功。
- 望远镜夜间进入目镜时可预取门户，确认时复用在途请求。门户向目标页俯冲时准备资源。[预取](../src/shared/transition/prefetch.ts)负责去重、慢网降级、失效和重试，[离场](../src/features/door/loader.ts)只协调转场。返回书房沿用首帧揭幕。
- [书房](../src/features/study-room/scene.ts)由 room-client 连接 UI，study-loader 管进度，load-assets 读清单，model-parts 装配交互部件、遮挡和拾取。书脊颜色由 src/room/book-colors.json 提供。day-cycle 计算三态权重，lighting 控制光源，lightmap 负责间接光混合，场景统一调度绘制。
- [门户](../src/features/door/scene.ts)独立启动。cosmos 保存星图与光学实现，probes 定义五个分类，navigation 判断返回目标，labels 布局标注。相机与帧调度由场景统一驱动。
- [骑车](../src/features/pelican/game-session.ts)协调骑手、物理和阶段。gameplay/input 管键盘和指针，gameplay/score 管拾取与连击，ui/status 更新仪表。earth-v2/island-transfer 在跨海桥中点移交预加载的地形，先释放原岛再创建下一座。未交接的模型由预加载方释放，迟到的模型由接收方丢弃并释放。音效和当前区域曲目不阻塞开场，按行进方向准备下一段音乐，保留 99% 处的首次奖励。重生成前关闭游戏页面。

## 5. 独立 3D 书房首页（`/`）

- **模型和光照**　通过 Blender MCP 编辑 `scripts/room-blender/out/west_window/study-room.blend`，保留原始材质、分组与导出坐标。木作在 `joinery.py`，家具与观星角在 `furniture.py` 和 `scholar_corner.py`，书桌和游戏区细节在 `observatory.py`。当前源工程和诊断图留在 `out/west_window/`。Cycles 烘焙接触遮蔽与白日、日落、夜晚、普通闭帘四张间接光。西窗朝 −Z，天窗朝 +X，按世界方向共用天空。太阳方向同时驱动窗影和直射，保留墙体、窗棂与家具遮挡。当前导出使用 ROOM_AO_SAMPLES=24、ROOM_LIGHT_SAMPLES=96、ROOM_PREVIEW_SAMPLES=16。
- **同源分发**　检查导出后用 `py -3.14 -B scripts/room-blender/prepare_assets.py --install` 更新 `src/room/` 内的 GLB 和 WebP。构建只依赖仓库文件。首页和预取共用 `shared/assets/room.ts`，Vite 生成带哈希的文件。缩略图保留在 `src/room/thumbs/`，将原图在 personal_website_picture 下的相对路径用下划线连接，再附加 .webp。增换头像、画作或封面时同步更新，检查预览请求。缺图会回退到内容链接。
- **按需加载**　首帧只取当前时段的间接光。白日和日落共用闭帘图，夜晚始终使用夜景图。悬停窗帘按意图预取，慢网或省流量时等到点击再取。`lightmap-cache.ts` 复用在途请求，失败可重试。迟到的请求不能改变当前选择，静止时不重复更新阴影。
- **相机、交互与昼夜**　固定站位环视，竖屏全景偏向书桌。底栏按白日 → 日落 → 夜晚 → 白日循环。日落使用浅色并记入 `nn-room-sunset`。主动切换站内明暗清除日落，换配色和普通导航保留。仅夜间在目镜显示星座并启用目镜内的星图入口。五格书柜按文章长度对数映射厚度，拥挤时等比例压缩余量。
- **性能与移动端**　移动端 DPR 上限 1.25，Draco 最多使用两个解码线程。保留太阳、窗影和台灯投影，桌面另有落地灯。固定灯具复用阴影，太阳与窗影随角度节流更新。书本使用接触阴影，抽出和归位动画由书架模块报告是否需要下一帧。`static-culling.ts` 仅对移动端的大型静态网格重排索引，阴影和拾取保留完整模型。

---

## 6. 门户页（`/door/`）与斯隆长城连续深空

- **单场景多尺度融合**：基地黑洞（人马座 A*）与斯隆长城 5 系星图（`base` / `gallery` / `tags` / `about` / `game`，节点定义位于 `src/features/door/cosmos/nodes.ts`，星图渲染位于 `src/features/door/cosmos/starmap.ts`，微缩图在 `src/features/door/mini-map.ts`）位于同一 WebGL 深空场景，经右侧连续对数尺度滑尺（`6 Rs -> 1.4 Gly`）无停顿过渡。移动端滑尺热区 `>= 48px`、`touch-action: none` + `stopPropagation()` 防画布穿透、靠近游标原地免跳变抓取、`1:1` 触控杠杆与拖拽期实时刻度浮标。 巡天点云与导航节点共用星图变换。手动拉远时从 `U_STARMAP_UI` 开始回到基地，到 `U_MAP_REF` 锁定。
- **可见结构和数据来源**　银河、近邻与栏目星系为导航示意。近邻方位和距离参考 [McConnachie 等](https://articles.adsabs.harvard.edu/pdf/2005MNRAS.356..979M)。巡天点来自 [SDSS DR17](https://www.sdss4.org/dr17/)，范围依据 [Einasto 等第 2.1 节](https://arxiv.org/pdf/1105.1632#page=3)。见 [提取和误差说明](../scripts/door-blender/README.md)。概览和细节按需加载。缺失时保留已有点集与标签，在星图内延迟两秒静默重试一次，离开再进入可重试。请勿用随机点补齐巡天边界。
- **成像**　`light-paths.ts` 在 CPU 计算非旋转黑洞的径向轨迹和逆表，`hole.frag.glsl` 求薄盘交点并过滤背景星光。有限距离实体与标签共用连续、有界的近似偏折，保留遮挡。不要把光轴两侧的顶点分别投到环的两端或重复绘制反面。模型细节按投影尺寸分级。探测器与空间站共用模拟时钟。伴飞时镜头跟随轨道，不接收鼠标视差，减弱动效时暂停轨道。终端是整卡链接。
- **显卡预算**　门户和书房共用 `shared/utils/frame-budget.ts`，按实际像素数限制绘图缓冲。上一帧未完成时等待下一次动画帧，失去上下文或超时后使用静态入口。页面隐藏暂停绘制。编译与实际首帧完成分开处理，禁止用超时标记加载成功。
- **工程来源**　只用 Blender MCP，核实活动工程和未保存改动后再操作。空间站主工程为 `scripts/door-blender/out/meridian/station.blend`，骑行新地图为 `scripts/pelican-blender/out/earth_next_src/pelican_earth_next.blend`。骑行地图保留 `publish.py`、`packing.py`、`textures/`、`refs/` 与上层素材。旧评审记录中的造景脚本和快照不再作为工作入口。

---

## 8. 游戏大厅（`/game/`）与画廊（`/gallery/`）详述

- **游戏大厅**：每款游戏一份 `src/content/game/*.md`，成绩存 `localStorage`；音频经 `src/game/audio-cache.ts` 分格写入 `Cache Storage`，由 `scripts/game-audio/pelican.py` 合成、`py -3.14 scripts/game-audio/upload.py` 上传 OSS（重生成前先关本地游戏页）。
  - **果冻 2048**（`src/game/jelly/`）：手写位置动力学软体 + Web Audio 现场合成。
  - **鹈鹕骑车**（`src/features/pelican/`）：`/game/pelican-ride/` 从 `game-session.ts` 启动。`earth-v2/` 保留现有双岛、路网、气候与实例数据校验。`rider/` 和 `camera/` 仍依赖旧样条接口，迁移路网时需一起验证。`stages/` 管理阶段交接和升空，宇宙篇尚未接入。自定义几何体必须有法线，点光源复用 `world.lamp`，画质只降不升。
    - 本地开发沿用 `scripts/pelican-blender/out/` 与 `scripts/game-audio/out/`，生产资源由 `pelican-assets.json` 和 `audio/audio.json` 指向 OSS。保留 `nn-pelican-ride`、`nn-pelican-rider` 及原有音频缓存键。两份本地路网导出都缺失时，跨岛接缝集成测试会跳过。
    - 地图制作以 Blender 图形界面的 .blend 工程为准。`scripts/pelican-blender/pelican_pkg/` 提供可选的骑手、动物、道具、植被与材质辅助函数，导入时不清场。导出 GLB 时保留节点名、局部轴心、法线和顶点色。用 `py -3.14 scripts/pelican-blender/verify_assets.py` 检查四份通用模型。`upload.py` 仍对应 v2 整套资产。清理工作区前确认忽略的源工程和导出物没有遗漏。
    - v3 先做 4.5 km 空镜与自由飞览，验收后再接入三级路网和骑行。当前游戏入口仍运行 v2。
- **画廊**（`/gallery/`）：清单 `src/content/gallery.json`，分类限定 `插画`/`漫画`/`海报`/`角色立绘`/`常服设定`/`头像特写`，透明底设 `cutout: true`，`summary` 控制单行内；角色与常服统一画完整穿戴效果，不画拆分图。
