# 门户资产

## 观测甲板

用 Blender 5.3 在独立后台运行 `build_station.py`。本地 `out/station.blend` 展示装配后的分段。确认后只将 `out/station.glb` 放入 `src/features/door/cosmos/`。它保存两个原型，网页通过自定义属性 copies 装配。每单位 5 米，甲板直径 24 米，环舱中心线直径 70 米。轨道动画使用独立的示意比例。

## 斯隆长城及周边

- 数据来自 [SDSS DR17 SkyServer](https://skyserver.sdss.org/dr17/)，感谢 [SDSS 及参与机构](https://www.sdss.org/collaboration/citing-sdss/)。网页只使用处理后的观测数值。查询见 [pack_survey.py](pack_survey.py)，脚本在本地运行，站点构建和浏览器都不访问 SkyServer。
- 用 Python 3.14 运行 `python pack_survey.py`，或用 `--csv` 指向同一查询的本地 CSV。以 SpecObj 的 SDSS Legacy 主要光谱、GALAXY 分类、zWarning=0、红移 0.049–0.105 预选 29,898 行。剔除无效标识，按 bestObjID 去重，按距离裁剪后保留 27,772 个星系。重新提取时检查服务是否截断，并同步核对页面计数和解码长度。
- 参考 [Einasto 等，2011，第 2.1 节和图 1](https://arxiv.org/pdf/1105.1632#page=3)。赤经 150°–220°，赤纬 −4°–8°，共动距离 150–300 h⁻¹ Mpc。取 Ωm=0.27、ΩΛ=0.73，用 64 个中点积分，展示换算采用 h=0.7。本网使用 DR17 红移，没有复现 DR7 的 CMB 静止系修正、成团判定或特异速度校正。星等限制、光纤冲突和红移空间畸变都会影响点密度。窗口外未观测，不据此判定空洞。
- 第一版格式每点按赤经、赤纬、共动距离依次写三个小端无符号 16 位整数，各自线性映射到上述范围。单轴最大舍入误差分别约为 0.000535°、0.000092°、0.00115 h⁻¹ Mpc。固定种子 17185，分天区和距离分箱后等距取 4,096 个概览点，另存 23,676 个互补点。颜色、星等效果和展示尺度为艺术处理。
