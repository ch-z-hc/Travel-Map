const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const url = process.argv[2] || 'http://127.0.0.1:8000/';

async function check(browser) {
  const page = await browser.newPage({ viewport: { width: 900, height: 650 }, deviceScaleFactor: 1.25 });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('#fpStatus').hidden);
    if (await page.locator('#fpRoutesPanel').isVisible()) await page.locator('#fpRoutesClose').click();
    const map = page.locator('#chinaMap');
    await map.evaluate(el => {
      const chart = echarts.getInstanceByDom(el);
      const geo = chart.getModel().getComponent('geo').coordinateSystem;
      chart.setOption({ geo: { center: geo.getRegion('350100').getCenter(), zoom: 3.8 } });
    });

    // Move the repaint rectangle across each possible quarter-device-pixel offset.
    for (let i = 0; i < 4; i++) {
      await page.mouse.move(1, 1);
      const point = await map.evaluate((el, offset) => {
        const chart = echarts.getInstanceByDom(el);
        const geo = chart.getModel().getComponent('geo').coordinateSystem;
        const cp = geo.getRegion('350100').getCenter();
        const pixel = chart.convertToPixel({ geoIndex: 0 }, cp);
        const center = chart.convertFromPixel({ geoIndex: 0 }, [pixel[0] + offset, pixel[1]]);
        chart.setOption({ geo: { center } });
        chart.getZr().flush();
        const [x, y] = chart.convertToPixel({ geoIndex: 0 }, cp);
        const rect = el.getBoundingClientRect();
        return [rect.left + x, rect.top + y];
      }, i);
      await page.mouse.move(...point);
      await page.waitForFunction(() => {
        const label = document.querySelector('.fp-place-name');
        return !label.hidden && label.textContent.split(' · ')[0] === '福州市';
      });
      const badColumn = await map.evaluate(async el => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const chart = echarts.getInstanceByDom(el);
        const model = chart.getModel().getComponent('geo');
        const group = chart.getViewOfComponentModel(model).findHighDownDispatchers('350100')[0];
        const zr = chart.getZr();
        const painter = zr.painter;
        let city;
        group.traverse(el => { if (el.type === 'compound') city = el; });
        const canvas = painter.getLayer(city.zlevel).dom;
        const ctx = canvas.getContext('2d');
        const read = () => ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        // Repeat the same region redraw after the hover state has settled.
        city.dirty();
        zr.refreshImmediately();
        const hover = read();
        painter.eachBuiltinLayer(layer => layer.setUnpainted());
        painter.refresh(true);
        const reference = read();
        const columns = new Uint32Array(canvas.width);
        for (let p = 0; p < reference.length; p += 4) {
          if (reference[p + 3] === 255 && (hover[p + 3] < 255 || hover[p] !== reference[p])) {
            columns[(p / 4) % canvas.width]++;
          }
        }
        return Math.max(...columns);
      });
      assert.equal(badColumn, 0, `Hover changed a solid column at offset ${i}: ${badColumn}`);
    }
    console.log('Fuzhou hover matches full repaint at all four offsets.');
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu', '--renderer-process-limit=1'] });
  try { await check(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
