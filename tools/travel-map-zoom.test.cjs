const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const url = process.argv[2] || 'http://127.0.0.1:8000/';
const detailed = /\/media\/china-(?:cities|provinces)\.json/;

async function view(page) {
  return page.locator('#chinaMap').evaluate(map => {
    const chart = echarts.getInstanceByDom(map);
    const model = chart.getModel().getComponent('geo');
    const geo = model.coordinateSystem;
    const transform = geo.getRoamTransform();
    const drawn = chart.getViewOfComponentModel(model)._mapDraw.group.getLocalTransform();
    const size = [chart.getWidth(), chart.getHeight()];
    const anchor = chart.convertToPixel({geoIndex: 0}, geo.getRegion('110000').getCenter());
    const surface = chart.getZr().painter.getViewportRoot();
    const point = new DOMPoint(...anchor).matrixTransform(new DOMMatrix(surface.style.transform || undefined));
    return { zoom: geo.getZoom(), center: geo.getCenter(), size, map: model.get('map'),
      anchor: [point.x, point.y], aligned: drawn.every((v, i) => Math.abs(v - transform[i]) < 0.001) };
  });
}

function near(actual, expected, tolerance = 0.01) {
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < tolerance, `${actual} vs ${expected}`));
}

async function check(browser) {
  const page = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
  const errors = [];
  const requests = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/status/api/track', route => route.fulfill({status: 204}));
  let release, bothRequested;
  const pending = new Promise(resolve => { bothRequested = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(detailed, async route => {
    requests.push(route.request().url());
    if (requests.length === 2) bothRequested();
    await gate;
    await route.continue();
  });
  try {
    await page.goto(url);
    await page.waitForFunction(() => document.querySelector('#fpStatus').hidden);
    const initial = await view(page);
    assert.equal(initial.map, 'travel-cities');
    assert.deepEqual(requests, []);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, coords) => cdp.send('Input.dispatchTouchEvent', {type,
      touchPoints: coords.map(([x, y], i) => ({id: i + 1, x, y}))});

    // Move the midpoint as well as spreading the fingers. The painted point must
    // end up in the same place before and after the canvas is redrawn.
    await touch('touchStart', [[110, 380], [190, 380]]);
    await touch('touchMove', [[106, 384], [210, 384]]);
    const box = await page.locator('#chinaMap').boundingBox();
    const offset = [box.x, box.y];
    const expected = initial.anchor.map((p, i) => [158, 384][i] - offset[i] + (p - [150, 380][i] + offset[i]) * 1.3);
    near((await view(page)).anchor, expected);
    await touch('touchEnd', []);
    const settled = await view(page);
    near(settled.anchor, expected);
    assert.ok(settled.aligned);
    assert.ok(Math.abs(settled.zoom - 1.3) < 0.001);

    for (let i = 0; i < 3; i++) await page.locator('#fpZoomIn').tap();
    assert.ok((await view(page)).zoom >= 4);
    let timeout;
    try {
      await Promise.race([pending, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Detail requests did not start')), 15000);
      })]);
    } finally { clearTimeout(timeout); }
    assert.equal(requests.length, 2);
    assert.equal((await view(page)).map, 'travel-cities');
    // Reset while detail is in flight, then revisit. The late response must
    // neither move the viewport nor trigger another download.
    await page.locator('#fpReset').tap();
    release();
    await page.waitForFunction(() => !!echarts.getMap('travel-detail'));
    near((await view(page)).center, initial.center);
    assert.equal((await view(page)).map, 'travel-cities');
    for (let i = 0; i < 3; i++) await page.locator('#fpZoomIn').tap();
    const beforeSwap = await view(page);
    await page.waitForFunction(() => echarts.getInstanceByDom(document.querySelector('#chinaMap'))
      .getModel().getComponent('geo').get('map') === 'travel-detail');
    const detail = await view(page);
    near(detail.anchor, beforeSwap.anchor);
    near(detail.center, initial.center);
    assert.ok(detail.aligned);
    await page.locator('#fpReset').tap();
    await page.waitForFunction(() => echarts.getInstanceByDom(document.querySelector('#chinaMap'))
      .getModel().getComponent('geo').get('map') === 'travel-cities');
    near((await view(page)).anchor, initial.anchor);
    assert.equal(requests.length, 2);

    await page.locator('#fpRoutesToggle').tap();
    await page.locator('[data-route-type=rail]').tap();
    await page.locator('[data-route-index="0"]').tap();
    assert.equal(await page.locator('[data-route-index="0"]').getAttribute('aria-pressed'), 'true');
    const route = await page.locator('#chinaMap').evaluate(map => {
      const chart = echarts.getInstanceByDom(map);
      const rail = chart.getModel().getSeriesByType('lines').find(s => s.id === 'routes-rail');
      const data = rail.getData();
      const shape = data.getItemGraphicEl(0).childAt(0);
      const actual = shape.transformCoordToGlobal(shape.shape.x1, shape.shape.y1);
      const expected = chart.convertToPixel({geoIndex: 0}, rail.get('data')[0].coords[0]);
      return {actual, expected};
    });
    near(route.actual, route.expected);
    assert.deepEqual(errors, []);
    console.log('Pinch anchor, delayed detail, reset, shared geometry transform and route alignment passed.');
  } finally { release(); await page.close(); }
}

(async () => {
  const browser = await chromium.launch({args: ['--disable-gpu', '--renderer-process-limit=1']});
  try { await check(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
