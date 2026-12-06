const assert = require('node:assert/strict');
const { chromium } = require('playwright');

// Run against the standalone example, whose footprints are Beijing and Tianjin.
const url = process.argv[2] || 'http://127.0.0.1:8000/';
const trips = [
  ['北京', '天津', '2023', 'completed'],
  ['北京', '天津', '2024', 'completed'],
  ['天津', '北京', '2024', 'completed'],
  ['北京', '天津', '2025', 'planned'],
  ['北京', '上海', '2024', 'completed']
].map(([from, to, date, status]) => ({ from, to, date, status, type: 'rail' }));

async function fills(page) {
  return page.locator('#chinaMap').evaluate(map => {
    const regions = echarts.getInstanceByDom(map).getOption().geo[0].regions;
    return ['110000', '120000', '310000', '320100'].map(id => {
      const region = regions.find(r => r.name === id);
      return { count: region.value, color: region.itemStyle.areaColor };
    });
  });
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    let requests = 0;
    await page.route('**/travel-routes.json', route => {
      requests++;
      return route.fulfill({ json: trips });
    });
    await page.goto(url);
    await page.locator('#fpLegend').waitFor();
    assert.equal(await page.locator('#fpRoutesPanel').isVisible(), false);
    assert.equal(await page.locator('#fpLegendMax').innerText(), '2');
    const initial = await fills(page);
    assert.deepEqual(initial.map(r => r.count), [1, 2, 0, 0]);
    assert.notEqual(initial[0].color, initial[1].color);
    assert.notEqual(initial[0].color, initial[2].color);
    assert.equal(initial[2].color, initial[3].color);
    await page.locator('#fpRoutesToggle').tap();
    await page.locator('#fpRouteYear').selectOption('2025');
    assert.equal(await page.locator('[data-route-index]').count(), 1);
    await page.locator('#fpRoutesClose').tap();
    assert.deepEqual(await fills(page), initial);
    assert.equal(requests, 1);
    console.log('Arrival counts, footprint membership and filter-independent colors passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
