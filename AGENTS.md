# Travel Map 协作约定

## 源码与数据

- 从仓库根目录启动静态服务器即可使用地图。入口是 `index.html`，地图样式在 `media/map.css`，地图交互和线路筛选分别在 `media/travel-map.js`、`media/travel-map-routes.js`。
- 仓库只放虚构行程和示例足迹。部署方用自己的数据替换 `#fpChips` 和 `media/travel-routes.json`。保留这两个入口，分别维护已到访城市和行程。页面提供只读浏览。
- 资源使用相对路径。详细边界和线路数据相对于加载它们的脚本定位，确保从域名根目录和子路径都能运行。更新带版本参数的脚本或数据时，同步修改引用处的版本。
- ECharts 和图标随仓库提供，保留资源的许可文件。边界生成与数据格式见 [使用与维护指南](docs/guide.md)。

## 顶栏与地图交互

- 地图占满项目顶栏下方的可用空间，标签页标题为 `./map`。顶栏左侧的 Logo 返回主站，项目名展开切换菜单；右侧放「线路」和 GitHub 链接。顶栏样式在 `media/project-nav.css`。按 Escape 关闭项目菜单时，保留线路面板的展开状态。
- 桌面默认展开线路侧栏。手机默认收起，竖屏在地图下方展开，横屏在侧边展开。关闭线路面板时同步隐藏连线。按交通方式或年份筛选时，保留同一行程的颜色和弧度；列表圆点与地图连线同色，计划行程用虚线。
- 桌面拖动平移、滚轮缩放；手机单指平移、双指捏合。点选城市将其移到主图中心，保持当前缩放。命中测试和居中坐标以地图容器为准，计入顶栏与面板所占空间。
- 市界和省界共用一个绘制组，省界从同一份市界合并生成。全国视图先加载简化边界，放大后按需加载详细边界；切换精度和复位时保持地名与线路对齐。台湾按整体边界展示。
- 手势过程中先平移或缩放已绘制的画布，再提交坐标变换。保留地图及选中地名上的 `data-no-spacing`，防止悬停更新地名时触发宿主页的全文排版。验证拖动时同时检查光标旁的地名，以及松开时地图是否意外跳转。

地图地名统一使用霞鹜文楷子集 `media/fonts/place-names.woff2`。边界数据新增地名时，用 `python3 tools/build-place-font.py LXGWWenKai-Regular.ttf` 重新生成（需要 fontTools 和 Brotli），并更新 `media/map.css` 中的字体版本和 `index.html` 中的样式版本。检查悬停、选中和手机画布标注，尤其是生僻字。

## 验证

在仓库根目录运行 `npm ci` 安装开发依赖，再运行 `npm test`，检查省界与市界关系，以及简化边界能否从源数据复现。修改界面或手势时，按 [使用与维护指南](docs/guide.md#本地运行) 启动本地服务器，在另一终端运行：

```sh
npx playwright install chromium
node tools/travel-map-frequency.test.cjs
node tools/travel-map-hover.test.cjs
node tools/travel-map-selection.test.cjs
node tools/travel-map-zoom.test.cjs
```

浏览器测试默认访问 `http://127.0.0.1:8000/`，也接受页面 URL 作为首个参数。抵达次数与线路测试使用北京、天津两座示例城市，在独立仓库的示例页面上运行。顶栏改动另查桌面和手机视口的菜单、返回主站、GitHub、线路开关，以及地图上边缘是否紧接顶栏。
