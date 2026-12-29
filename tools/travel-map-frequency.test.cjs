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

Object.assign(trips[3], {
  type: 'flight', fromAirport: '示例机场甲', toAirport: '示例机场乙',
  number: 'XX6001', departure: '21:50', arrival: '00:30', arrivalDayOffset: 1
});

function zoom(page) {
  return page.locator('#chinaMap').evaluate(map =>
    echarts.getInstanceByDom(map).getModel().getComponent('geo').coordinateSystem.getZoom());
}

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
    assert.equal(await page.title(), './map');
    await page.locator('#fpChips [data-ad="120000"] button[aria-label*="抵达 2 次"]').waitFor();
    assert.equal(await page.locator('#fpRoutesPanel').isVisible(), false);
    assert.equal(await page.locator('#fpLegend, .fp-legend').count(), 0);
    const initial = await fills(page);
    assert.deepEqual(initial.map(r => r.count), [1, 2, 0, 0]);
    assert.notEqual(initial[0].color, initial[1].color);
    assert.notEqual(initial[0].color, initial[2].color);
    assert.equal(initial[2].color, initial[3].color);
    const city = page.locator('#fpChips [data-ad="120000"] button');
    await city.tap();
    assert.equal(await city.getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('#fpSelection').innerText(), /天津市 · 抵达 2 次/);
    await page.locator('#fpRoutesToggle').tap();
    await page.locator('[data-route-type="flight"]').tap();
    assert.equal(await page.locator('#fpCities').inputValue(), '120000');
    await page.locator('#fpRoutesClose').tap();
    assert.equal(await city.getAttribute('aria-pressed'), 'true');
    await city.tap();
    assert(!await page.locator('#fpSelection').isVisible());
    await page.locator('#fpRoutesToggle').tap();
    assert(!await city.isVisible());
    await page.locator('#fpCities').selectOption('110000');
    assert.match(await page.locator('#fpSelection').innerText(), /北京市/);
    await page.locator('#fpReset').tap();
    await page.locator('#fpRouteYear').selectOption('2025');
    assert.equal(await page.locator('[data-route-index]').count(), 1);
    const route = page.locator('[data-route-index="0"]');
    const before = await zoom(page);
    await route.tap();
    assert(await zoom(page) > before);
    assert.equal(await route.locator('.fp-route-places').innerText(), '示例机场甲 → 示例机场乙');
    const style = await page.locator('#chinaMap').evaluate(map => {
      const chart = echarts.getInstanceByDom(map);
      const series = chart.getOption().series.find(item => item.id === 'routes-flight');
      return series.data[0].lineStyle;
    });
    assert.equal(style.type, 'dashed');
    const sameColor = await route.locator('.fp-route-key').evaluate((el, color) =>
      echarts.color.parse(getComputedStyle(el).backgroundColor).join() === echarts.color.parse(color).join(), style.color);
    assert(sameColor, 'flight line and list marker must match');
    await route.tap();
    assert.equal(await zoom(page), before);
    assert(!await route.locator('.fp-route-places').isVisible());
    await page.locator('#fpRoutesClose').tap();
    assert(await city.isVisible());
    assert.deepEqual(await fills(page), initial);
    assert.equal(requests, 1);
    await page.route('**/travel-routes.json', route => route.fulfill({ status: 503 }));
    await page.reload();
    await page.locator('#fpStatus[hidden]').waitFor({ state: 'attached' });
    await page.locator('#fpRoutesToggle').tap();
    await page.locator('#fpRetry').waitFor();
    assert.ok(await page.locator('[data-route-type="flight"]').isDisabled());
    assert.match(await page.locator('#fpRouteState').innerText(), /加载失败/);
    await page.route('**/travel-routes.json', route => route.fulfill({ json: trips }));
    await page.locator('#fpRetry').tap();
    await page.locator('[data-route-index="0"]').waitFor();
    assert.equal(await page.locator('[data-route-index]').count(), trips.length);
    assert.ok(await page.locator('#fpRetry').isHidden());
    assert.ok(await page.locator('#fpRouteYear').isEnabled());
    await page.setViewportSize({ width: 568, height: 320 });
    await page.locator('#fpRouteYear').selectOption('2025');
    await route.tap();
    await page.evaluate(() => document.fonts.ready);
    const layout = await route.evaluate(button => {
      const oneLine = selector => {
        const el = button.querySelector(selector);
        return el.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight));
      };
      return {
        time: oneLine('.fp-route-times'), airports: oneLine('.fp-route-places'),
        fits: button.scrollWidth <= button.clientWidth
      };
    });
    assert.deepEqual(layout, { time: true, airports: true, fits: true });
    console.log('City selection, route focus, stops, planned lines, arrivals and download retry passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
