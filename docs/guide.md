# 使用与维护指南

## 本地运行

在仓库根目录启动静态服务器，然后打开 [本地地图](http://127.0.0.1:8000/)。预览不需要安装 Node.js 依赖。

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

仓库示例中，北京和天津都是已到访城市，只有一段虚构的北京 → 天津火车行程。点选天津可看到「天津市 · 抵达 1 次」，北京只显示地名。

桌面端默认展开线路，手机端点「线路」展开。蓝线表示火车，青绿色线表示飞机，虚线表示计划行程。点选列表中的行程可查看已填写的车站或机场，再点一次恢复原视图。收起面板会隐藏连线。

## 自定义足迹与线路

地图只读。修改下面两处后刷新页面即可。部署到公开站点时，访客也能下载行程文件。

1. 在 [index.html](../index.html) 的 `#fpChips` 中为每座到访城市添加一项，如 `<li data-ad="120000">天津</li>`。`data-ad` 填 [市级边界数据](../media/china-cities.json) 中的 `properties.adcode`。
2. 在 [media/travel-routes.json](../media/travel-routes.json) 数组中为每段行程添加一条记录。往返分两条写。没有行程时保留空数组 `[]`。

| 字段 | 填法 |
| --- | --- |
| `from`、`to` | 两个不同的城市。用 `properties.name` 去掉末尾的「市」，如「北京」「天津」。自治州等保留全称，台湾填「台湾」 |
| `date` | 字符串，如 `"2000-01-01"` 或 `"2000"` |
| `type` | 火车用 `rail`，飞机用 `flight` |
| `status` | 已确认完成用 `completed`，计划用 `planned` |
| `number`、`departure`、`arrival` | 可选。车次或航班号，出发和抵达时间按北京时间成对填写，如 `"23:10"`、`"01:30"`。跨日时用 `arrivalDayOffset` 填相隔天数，次日填 `1` |
| `fromStation`、`toStation` 或 `fromAirport`、`toAirport` | 可选。成对填写车站或机场名，与城市名有区别时才显示 |

填好完整日期和起止时刻后，`planned` 行程会按北京时间自动更新。出发前显示「计划」和虚线，出发时显示「途中」并改为实线，抵达时去掉状态标记，给目的地增加 1 次抵达记录。页面打开期间也会更新，无需改写文件。只有年份、缺少时刻或抵达时间早于出发时间的行程会保留原状态。遇到改签、退票或误车，请修改或删除原记录。

只有列在 `#fpChips` 里的城市才会着色。筛选年份或交通方式只改变列表和连线，城市颜色不变。若出现「线路加载失败」，检查文件是否可读，以及每条记录的城市名、日期、交通方式和状态。修正后点「重试」。

## 地图数据与构建

边界来自阿里云 DataV。全国视图先还原简化边界，放大到 4 倍后按需加载详细边界。省界由同一份市界合并，线路连接城市定位点。

维护地图或图表组件时，用 Node.js 22 或更高版本在仓库根目录执行 `npm ci`，再按需运行以下命令。

```sh
node tools/travel-city-map.mjs   # 联网更新市界，连同省界和全国视图一起重建
npm test                         # 校验市界、省界和简化边界
npm run build:charts             # 重新打包 ECharts
```

新增地名时，安装 Python 3、fontTools 和 Brotli，用 `python3 tools/build-place-font.py /path/to/LXGWWenKai-Regular.ttf` 重建地名字体。发布时同步更新 `index.html` 引用的脚本和样式版本、`media/travel-map.js` 的详细边界版本及 `media/map.css` 的字体版本。

## 第三方资源

[Apache ECharts 5.6.0](../media/vendor/ECharts-LICENSE)（[NOTICE](../media/vendor/ECharts-NOTICE)） · [Lucide 图标](../media/travel-icons/LICENSE) · [霞鹜文楷地名字体子集](../media/fonts/WenKai-OFL.txt)
