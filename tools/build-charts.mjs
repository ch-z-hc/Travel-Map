import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

// Ship only the chart types and renderer used by the map. Keep the public API used by the tests.
const licenses = await Promise.all([
  'echarts/licenses/LICENSE-d3', 'zrender/LICENSE', 'tslib/LICENSE.txt'
].map(file => readFile('node_modules/' + file, 'utf8')));
await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      import { use } from 'echarts/core';
      import { LinesChart, ScatterChart } from 'echarts/charts';
      import { GeoComponent } from 'echarts/components';
      import { CanvasRenderer } from 'echarts/renderers';
      import { LabelLayout } from 'echarts/features';
      use([GeoComponent, LinesChart, ScatterChart, LabelLayout, CanvasRenderer]);
      export { init, registerMap, getMap, getInstanceByDom, color, version } from 'echarts/core';
    `,
  },
  globalName: 'echarts',
  bundle: true,
  minify: true,
  legalComments: 'none', // Include the full notices in the banner instead.
  target: 'es2020',
  banner: { js: '/*! Apache ECharts, custom build. See ECharts-LICENSE and ECharts-NOTICE.\n' + licenses.join('\n') + '*/' },
  outfile: 'media/vendor/echarts.min.js',
});
