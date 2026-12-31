# 群山岛 · 外海岛链与船队验收

[打开西北岛链](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=westReach)，用 `]` 向前巡检，`[` 回到上一处。22 个外海与主岛补查机位沿用原飞览控制器。按 1 回到全岛。另有 [货轮跟拍](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=cargo) 和 [渡轮跟拍](http://127.0.0.1:4386/game/pelican-earth-preview/?detail=ferry)，移动相机会解除跟拍。

## 本机工程与回滚

工程根目录为 `scripts/pelican-blender/out/earth_next_src/`。当前 `pelican_earth_next.blend` 标记为 `25H-tide`。唯一回滚目录 `review/rolling/` 保存第六轮验收的 `25G-ink` 主工程和 14 份导出物。工程、建模脚本和本地导出仍由 Git 忽略，尚未发布。恢复时将备份中的主工程放回工程根目录，五个 GLB、七张 WebP 与两个 JSON 放回上一级。前端代码需对应还原本轮的船首浪、排烟、机位和外海地表调整。

- Blender 5.3 加载滚动备份，执行 `tide_pass.py`，在 `review/tide/` 暂存主工程、四个区域包和 `shelf.bin`。不要对新工程重复叠加。landmarks 保持原文件。
- Python 3.14 执行 `tide_shelf.py` 将实测水线的深度场无损编码为 `next_shelf_01.webp`。复用现有五张视觉图，花圃遮罩不变。
- 在 Blender 加载待验工程运行 `tide_qa.py`，复核底圈、网格闭合、石阶、外岛植被和雪草交界。复测依赖本机 `review/fleet/track.json`，航线变更后应先更新轨迹样本。校验通过再替换工程与对应导出，核对哈希后清掉临时副本。

## 数值复核

- 429 处外岛树灌与地表相交，港后补种 64 棵松树。14 组海冰含 35 个闭合冰体，冰裙按浮体处理。
- 按约 1 米间隔采样，计算船心到两组新礁完整水平包围盒的距离，再扣除 32 米船体包络。货轮最小余量 80.71 米，渡轮 753.29 米。仅适用于这两组新礁。
- 五包 GLB 从 13,800,792 增至 14,279,772 字节。计入七张 WebP 后共 15,062,010 字节，合计增量 492,492 字节。

巡检原图、机位链接、HUD 读数与几何检查日志见本机 `review/tide/index.html`。帧率是当前设备在机位停稳后的窗口读数。
