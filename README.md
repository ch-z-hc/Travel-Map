# Travel Map

在中国市级地图上查看旅行足迹、铁路和航班线路。可按年份和交通方式筛选，点选行程后高亮对应线路；计划行程以虚线显示。支持鼠标拖动、滚轮缩放和手机双指缩放。

## 本地运行

在仓库根目录启动静态服务器，然后打开 `http://127.0.0.1:8000/`。

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

仓库附带一条虚构的北京至天津铁路行程。编辑 `index.html` 中的 `#fpChips` 设置去过的城市，`data-ad` 对应地图中的行政区代码。行程单独保存在 `media/travel-routes.json`。起终点填城市名，交通方式为 `rail` 或 `flight`，状态为 `completed` 或 `planned`。行程日期可填写完整日期或只填年份。

## 地图数据

地理边界来自阿里云 DataV 的行政区划数据。全国视图使用简化边界，放大后按需加载详细边界。省界由同一份市级几何数据合并生成。线路连接城市定位点。

页面使用 Apache ECharts 5.6.0 和 Lucide 图标，许可文件随资源保存在 `media/vendor/` 和 `media/travel-icons/`。更新边界使用 Node.js 22 及以上版本，在安装开发依赖后运行 `node tools/travel-city-map.mjs`，再运行 `npm test` 校验。
