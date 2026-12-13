import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from '../http/server.ts';

test('mobile settings volume control matches native sizing and range behavior', async () => {
  const { server } = await createServer({ botInterval: 0 });
  await server.listen({ port: 0, host: '127.0.0.1' });
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
      headless: true,
      args: ['--no-sandbox'],
    });

    for (const viewport of [{ width: 412, height: 732 }, { width: 320, height: 480 }]) {
      const page = await browser.newPage({
        locale: 'en-US',
        viewport,
        isMobile: true,
        hasTouch: true,
      });
      await page.goto(`http://127.0.0.1:${server.server.address().port}/?lang=en`);
      const menu = page.locator('.mobile-main-menu');
      await menu.getByRole('button', { name: 'Settings' }).tap();

      const row = menu.locator('.mobile-settings-volume');
      const slider = menu.getByRole('slider', { name: 'Volume' });
      const track = row.locator('.mobile-volume-slider');
      const thumb = row.locator('.mobile-volume-thumb');
      await slider.waitFor();

      const rowBox = await row.boundingBox();
      assert.equal(rowBox.width, 280);
      assert.equal(rowBox.height, 60);
      assert.equal(rowBox.x, (viewport.width - rowBox.width) / 2);
      const box = await slider.boundingBox();
      assert.deepEqual(box, await track.boundingBox());
      assert.equal(box.width, 192);
      assert.equal(box.height, 48);
      assert.deepEqual(await slider.evaluate(input => [input.min, input.max, input.step]), ['0', '100', '10']);
      assert.deepEqual(await track.evaluate(element => {
        const rail = getComputedStyle(element, '::before');
        return [rail.left, rail.width, rail.backgroundSize];
      }), ['24px', '144px', '14px 100%']);

      // The hit area includes both end caps. Thumb centers follow the painted ticks.
      for (let step = 0; step <= 10; step++) {
        const center = 26 + step * 14;
        await track.tap({position: {x: center, y: 24}});
        assert.equal(await slider.inputValue(), String(step * 10));
        await track.evaluate(async element => {
          await Promise.all(element.getAnimations().map(animation => animation.finished));
        });
        const knob = await thumb.boundingBox();
        assert.equal(knob.width, 20);
        assert.equal(knob.height, 20);
        assert.equal(knob.x + knob.width / 2, box.x + center);
        assert.equal(await track.evaluate(element => getComputedStyle(element, '::after').width), `${center - 24}px`);
      }
      await slider.press('Home');
      assert.equal(await slider.inputValue(), '0');
      await slider.press('End');
      assert.equal(await slider.inputValue(), '100');
      await page.close();
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
