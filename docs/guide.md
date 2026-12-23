# 使用与维护指南

## 本地运行

在仓库根目录启动静态服务器，然后打开 `http://127.0.0.1:8000/`：

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

## 自定义足迹与线路

仓库附带一条虚构的北京至天津铁路行程。

- **已到访城市**：编辑 `index.html` 中的 `#fpChips`，`data-ad` 对应地图中的行政区代码。
- **出行线路**：保存在 `media/travel-routes.json`。起终点填写去掉末尾「市」字的行政区名（如「北京」「天津」，自治州等非市级后缀保留全称，台湾填「台湾」），交通方式为 `rail` 或 `flight`，状态为 `completed` 或 `planned`，日期可填 `YYYY-MM-DD` 或仅填四位年份。
- **着色规则**：已到访城市按已完成线路的抵达记录着色，抵达次数越多颜色越深，往返分别计入各自目的地，颜色统计全部年份和交通方式；只有足迹、没有抵达记录的城市保留浅色。手机竖屏下方城市列表中的色块与地图配色一致。

## 地图数据与构建

地理边界来自阿里云 DataV 的行政区划数据。全国视图使用简化边界，只保存一份共享顶点，加载时还原为 GeoJSON；放大后按需加载详细边界。省界由同一份市级几何数据合并生成，线路连接城市定位点。

更新边界或图表组件需要 Node.js 22+ 并安装开发依赖：

```sh
node tools/travel-city-map.mjs   # 重新生成边界数据
npm test                         # 校验省界、市界与共享顶点还原结果
npm run build:charts             # 重新生成包含地图、散点和线路的 ECharts 文件
```

发布时同步更新引用处的资源版本号（`index.html` 中的脚本与样式、`media/travel-map.js` 中的详细边界数据，以及 `media/map.css` 中的字体版本）。边界数据新增地名时，可用 `python3 tools/build-place-font.py /path/to/LXGWWenKai-Regular.ttf` 重新生成 `media/fonts/place-names.woff2`（需要 Python 3、fontTools 和 Brotli）。

## 第三方资源

页面使用 Apache ECharts 5.6.0、Lucide 图标和霞鹜文楷地名字体子集，许可文件随资源分别保存在 `media/vendor/`、`media/travel-icons/` 和 `media/fonts/`。
