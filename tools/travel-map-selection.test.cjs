const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const url = process.argv[2] || 'http://127.0.0.1:8000/';

async function check(browser, width, height, touch) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  try {
    await page.route('**/status/api/track', route => route.fulfill({ status: 204 }));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('#fpStatus[hidden]').waitFor({ state: 'attached' });
    if (await page.locator('#fpRoutesPanel').isVisible()) await page.locator('#fpRoutesClose').click();

    // Both regions are outside the footprint list. Click the drawn area itself.
    for (const [id, name] of [['650100', '乌鲁木齐市'], ['110000', '北京市']]) {
      const point = await page.locator('#chinaMap').evaluate((map, id) => {
        const chart = echarts.getInstanceByDom(map);
        const geo = chart.getModel().getComponent('geo').coordinateSystem;
        const cp = geo.getRegion(id).getCenter();
        if (geo.getRegionByCoord(cp).name !== id) throw new Error('Test point is outside its region');
        const [x, y] = chart.convertToPixel({ geoIndex: 0 }, cp);
        const rect = map.getBoundingClientRect();
        return [rect.left + x, rect.top + y];
      }, id);
      if (touch) await page.touchscreen.tap(...point);
      else await page.mouse.click(...point);

      const label = page.locator('#fpSelection');
      await page.waitForFunction(name => document.getElementById('fpSelection').textContent.split(' · ')[0] === name, name);
      assert(await label.isVisible(), name);
      const box = await label.boundingBox();
      const mapBox = await page.locator('#chinaMap').boundingBox();
      assert(Math.abs(box.x + box.width / 2 - (mapBox.x + mapBox.width / 2)) <= 2, name);
      assert(Math.abs(box.y + box.height + 9 - (mapBox.y + mapBox.height / 2)) <= 2, name);
      assert.equal(await page.locator('.fp-place-name:visible').count(), 0, 'stale hover name');
      if (touch && id === '650100' && process.env.TRAVEL_SELECTION_SCREENSHOT) {
        await page.screenshot({ path: process.env.TRAVEL_SELECTION_SCREENSHOT, scale: 'css' });
      }
      console.log(width, touch ? 'touch' : 'click', name);
    }
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu', '--renderer-process-limit=1'] });
  try {
    await check(browser, 390, 844, true);
    await check(browser, 390, 844, false);
    await check(browser, 1440, 900, false);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
