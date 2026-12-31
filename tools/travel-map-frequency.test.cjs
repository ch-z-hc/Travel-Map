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

async function checkSchedule(browser) {
  const page = await browser.newPage({ timezoneId: 'America/Los_Angeles' });
  const train = { type: 'rail', from: '北京', to: '天津', status: 'planned',
    date: '2030-12-31', number: 'TEST1', departure: '21:00', arrival: '22:00' };
  const flight = { type: 'flight', from: '天津', to: '北京', status: 'planned',
    date: train.date, number: 'TEST2', departure: '23:00', arrival: '00:30', arrivalDayOffset: 1 };
  await page.route('**/travel-routes.json', route => route.fulfill({ json: [
    train, flight, { ...train, date: '2020', number: 'YEAR' },
    { ...train, date: '2020-01-01', number: 'PARTIAL', arrival: '' }
  ] }));
  await page.clock.install({ time: new Date('2030-12-31T20:50:00+08:00') });
  await page.clock.pauseAt(new Date('2030-12-31T20:59:59+08:00'));
  await page.goto(url);
  const row = page.locator('[data-route-index]').filter({ hasText: train.number });
  await row.waitFor();
  await page.locator('#fpRouteYear').selectOption('2030');
  await page.locator('[data-route-type="rail"]').click();
  await row.click();
  const before = await zoom(page);
  async function checkTrain(label, style, count) {
    assert.equal(await row.getAttribute('aria-pressed'), 'true');
    assert.equal(await row.locator('.fp-route-meta > span').innerText(), label);
    assert.equal(await page.locator('#fpRouteYear').inputValue(), '2030');
    assert.equal(await page.locator('[data-route-index]').count(), 1);
    assert.equal(await zoom(page), before);
    assert.equal(await page.locator('#chinaMap').evaluate(map =>
      echarts.getInstanceByDom(map).getOption().series.find(s => s.id === 'routes-rail').data[0].lineStyle.type), style);
    assert.equal((await fills(page))[1].count, count);
  }
  await checkTrain('火车 · 计划', 'dashed', 0);
  await page.clock.fastForward(1000);
  await checkTrain('火车 · 途中', 'solid', 0);
  await page.clock.fastForward(3600000);
  await checkTrain('火车', 'solid', 1);

  // Resume after departure without running the timer that was due in the background.
  await page.locator('[data-route-type="flight"]').click();
  await page.clock.setSystemTime(new Date('2030-12-31T23:30:00+08:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.equal(await page.locator('.fp-route-meta > span').innerText(), '飞机 · 途中');
  await page.locator('#fpRoutesClose').click();
  await page.locator('#fpCities').selectOption('110000');
  await page.clock.fastForward(3600000 - 1000);
  assert.deepEqual((await fills(page)).slice(0, 2).map(r => r.count), [0, 1]);
  await page.clock.fastForward(1000);
  assert.equal(await page.locator('#fpSelection').innerText(), '北京市 · 抵达 1 次');
  assert.equal(await page.locator('#fpRoutesPanel').isVisible(), false);

  await page.reload();
  await page.locator('[data-route-index]').first().waitFor();
  assert.deepEqual((await fills(page)).slice(0, 2).map(r => r.count), [1, 1]);
  assert.equal(await page.locator('.fp-route-meta').filter({ hasText: '计划' }).count(), 2);
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await checkSchedule(browser);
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
    console.log('City selection, route focus, stops, scheduled trips, arrivals and download retry passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
