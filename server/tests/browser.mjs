import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createServer } from '../http/server.ts';
import { Battle } from '../battle/battle.ts';
import { getItemDefinition } from '../engine.ts';

test('mobile client exercises native portrait and landscape flows', async () => {
  const { server, store, rooms } = await createServer({ botInterval: 0 });
  await server.listen({ port: 0, host: '127.0.0.1' });
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
      headless: true,
      args: ['--no-sandbox'],
    });
    const page = await browser.newPage({
      locale: 'en-US',
      viewport: { width: 412, height: 732 },
      isMobile: true,
      hasTouch: true,
    });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto(`http://localhost:${server.server.address().port}/?lang=en`);

    const cdp = await page.context().newCDPSession(page);
    const { url: manifestUrl, data: manifestData, errors: manifestErrors } = await cdp.send('Page.getAppManifest');
    await cdp.detach();
    assert.equal(manifestUrl, new URL('/manifest.webmanifest', page.url()).href);
    assert.equal(await page.evaluate(() => isSecureContext), true);
    assert.deepEqual(manifestErrors, []);
    const manifest = JSON.parse(manifestData);
    assert.equal(manifest.name, 'God Field');
    assert.equal(manifest.scope, '/');
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.display, 'standalone');
    const touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    const iconSizes = await page.evaluate(async (paths) => Promise.all(paths.map(async (path) => {
      const icon = new Image();
      icon.src = path;
      await icon.decode();
      return `${icon.naturalWidth}x${icon.naturalHeight}`;
    })), [...manifest.icons.map(icon => icon.src), touchIcon]);
    assert.deepEqual(iconSizes, ['192x192', '512x512', '180x180']);
    assert.deepEqual(manifest.icons.map(icon => icon.sizes), iconSizes.slice(0, -1));

    const menu = page.locator('.mobile-main-menu');
    const name = menu.getByRole('textbox', { name: 'Prophet Name' });
    const genesis = menu.getByRole('button', { name: 'Genesis' });
    await name.waitFor();

    for (const [width, height] of [[745, 761], [820, 1180], [1024, 1024], [412, 732]]) {
      await page.setViewportSize({width, height});
      await page.waitForFunction(() => {
        const button = document.querySelector('.mobile-home-submit').getBoundingClientRect();
        return button.bottom <= document.querySelector('.mobile-main-menu footer').getBoundingClientRect().top;
      });
      assert.deepEqual(await menu.boundingBox(), {x: 0, y: 0, width, height});
      assert.deepEqual(await menu.locator('.mobile-main-menu-backdrop').boundingBox(),
        {x: 0, y: 56, width, height: height - 56});
    }
    const portraitName = await name.boundingBox();
    const portraitGenesis = await genesis.boundingBox();
    const scale = 412 / 660;
    assert.ok(Math.abs(portraitName.width - 600 * scale) < 1);
    assert.ok(Math.abs(portraitGenesis.width - 500 * scale) < 1);
    assert.ok(Math.abs(portraitGenesis.y - portraitName.y - portraitName.height - 80 * scale) < 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 412);
    assert.equal(await page.locator('.web-client-canvas img[src*="/badges/"]').first().isVisible(), false);

    const homeArtwork = menu.locator('.mobile-main-menu-backdrop');
    const settingsBar = menu.locator('footer');
    const settingsBounds = await settingsBar.boundingBox();
    await name.fill('Keyboard draft');
    await name.evaluate(input => input.setSelectionRange(9, 14));
    await page.keyboard.insertText('予言者');
    assert.equal(await name.inputValue(), 'Keyboard 予言者');
    await name.fill('Keyboard draft');
    async function checkKeyboardLayout(stationary, composer, whileOpen) {
      const bounds = () => Promise.all(stationary.map(element => element.boundingBox()));
      const before = await bounds();
      const inputBounds = await composer?.boundingBox();
      await page.evaluate(() => {
        Object.defineProperty(visualViewport, 'height', {configurable: true, value: 420});
        visualViewport.dispatchEvent(new Event('resize'));
        Object.defineProperty(visualViewport, 'offsetTop', {configurable: true, value: 16});
        visualViewport.dispatchEvent(new Event('scroll'));
      });
      assert.deepEqual(await bounds(), before);
      if (composer) {
        const input = await composer.boundingBox();
        assert.ok(Math.abs(input.y + input.height - (420 + 16 - 4)) < 1);
      }
      await whileOpen?.();
      await page.evaluate(() => {
        Reflect.deleteProperty(visualViewport, 'height');
        Reflect.deleteProperty(visualViewport, 'offsetTop');
        visualViewport.dispatchEvent(new Event('resize'));
      });
      assert.deepEqual(await bounds(), before);
      if (composer) assert.deepEqual(await composer.boundingBox(), inputBounds);
    }
    await checkKeyboardLayout([homeArtwork, settingsBar, name]);
    await name.blur();
    assert.deepEqual(await settingsBar.boundingBox(), settingsBounds);
    assert.equal(await name.inputValue(), 'Keyboard draft');

    await menu.getByRole('button', { name: 'Bible' }).tap();
    const bible = menu.locator('.mobile-reference-menu');
    const categories = bible.getByRole('button');
    assert.deepEqual(await categories.allTextContents(), [
      'Elements', 'Curses', 'Trade', 'Weapons', 'Armor', 'Sundries', 'Miracles', 'Devils', 'Guardians', 'Phenomena',
    ]);
    await page.setViewportSize({width: 412, height: 480});
    const bibleIndex = bible.locator('.mobile-reference-index');
    await page.waitForFunction(() => {
      const index = document.querySelector('.mobile-reference-index');
      return index.scrollHeight > index.clientHeight;
    });
    const indexOffset = await bibleIndex.evaluate(index => {
      index.scrollTop = index.scrollHeight;
      return index.scrollTop;
    });
    assert.ok(indexOffset > 0);
    await bible.getByRole('button', {name: 'Phenomena'}).tap();
    await bible.locator('.mobile-reference-heading').tap();
    assert.equal(await bibleIndex.evaluate(index => index.scrollTop), indexOffset);
    await page.setViewportSize({width: 412, height: 732});
    const elements = bible.getByRole('button', { name: 'Elements', exact: true });
    await elements.tap();
    await bible.getByText('Attacks of Non-element', { exact: false }).waitFor();
    await elements.tap();
    const trade = bible.getByRole('button', { name: 'Trade', exact: true });
    await trade.tap();
    await bible.getByRole('button', { name: 'Discard', exact: true }).tap();
    await bible.locator('.mobile-reference-preview').getByText('Discard', {exact: true}).waitFor();
    assert.ok(Math.abs((await bible.boundingBox()).height - 676) < 1);
    await trade.tap();
    await bible.getByRole('button', {name: 'Weapons', exact: true}).tap();
    const bronzeClub = bible.getByRole('button', {name: 'Bronze Club', exact: true});
    // A swipe in the scrollable catalog can lose the tap before ink appears.
    assert.deepEqual(await bronzeClub.evaluate(button => {
      const sample = (type, clientY) => button.dispatchEvent(new PointerEvent(type, {
        pointerType: 'touch', isPrimary: true, pointerId: 123, bubbles: true, clientY,
      }));
      sample('pointerdown', 20);
      const immediate = !!button.querySelector('.mobile-ink');
      sample('pointermove', 11);
      sample('pointerup', 20);
      return [immediate, !!button.querySelector('.mobile-ink')];
    }), [false, false]);
    await bronzeClub.tap();
    const preview = bible.locator('.mobile-reference-preview');
    await preview.getByText('3/500', {exact: true}).waitFor();
    const catalog = bible.locator('.mobile-reference-grid');
    const previewBeforeScroll = await preview.boundingBox();
    const heading = bible.locator('.mobile-reference-heading');
    const headingBeforeScroll = await heading.boundingBox();
    await catalog.evaluate(element => {element.scrollTop = element.scrollHeight;});
    assert.ok(await catalog.evaluate(element => element.scrollTop > 0));
    assert.deepEqual(await preview.boundingBox(), previewBeforeScroll);
    assert.deepEqual(await heading.boundingBox(), headingBeforeScroll);
    await heading.tap();
    await bible.getByRole('button', {name: 'Curses', exact: true}).tap();
    const fogNote = bible.getByText('When using artifacts to an enemy from Fog', {exact: false});
    await fogNote.scrollIntoViewIfNeeded();
    assert.equal(await fogNote.isVisible(), true);
    await heading.tap();
    await bible.getByRole('button', {name: 'Guardians', exact: true}).tap();
    await bible.getByRole('button', {name: 'Mars God', exact: true}).tap();
    const guardianCard = bible.locator('.mobile-reference-guardian-preview');
    await guardianCard.getByText('Governs Fire').waitFor();
    assert.equal(await guardianCard.locator('img:visible').count(), 1);
    assert.ok(Math.abs((await guardianCard.boundingBox()).width - 450 * scale) < 1);
    await bible.getByRole('button', {name: 'Fire Whisper', exact: true}).tap();
    await preview.getByText('30%', {exact: true}).waitFor();
    await bible.getByText('Guardians leave by 10% chance when damaged.').scrollIntoViewIfNeeded();
    await bible.getByText('Earth God uses trade, weapons, armor, and sundries.').scrollIntoViewIfNeeded();
    // Chromium dispatches Escape and Android Back through CloseWatcher.
    await page.keyboard.press('Escape');
    await bible.waitFor({state: 'hidden'});
    await menu.getByRole('button', { name: 'Settings' }).tap();
    const volume = menu.getByRole('slider', {name: 'Volume'});
    await volume.waitFor();
    const savedVolume = await volume.inputValue();
    const volumeBox = await volume.boundingBox();
    assert.deepEqual([volumeBox.width, volumeBox.height], [192, 48]);
    const field = menu.locator('.mobile-volume-slider');
    const valueLabel = field.locator('.mobile-volume-thumb > span');
    await field.tap({position: {x: 4, y: 4}});
    assert.equal(await volume.inputValue(), '0');
    await field.and(page.locator('.show-value')).waitFor();
    assert.equal(await valueLabel.textContent(), '0');
    await field.and(page.locator('.show-value')).waitFor({state: 'hidden'});
    await page.mouse.move(volumeBox.x + 96, volumeBox.y + 24);
    await page.mouse.down();
    await field.and(page.locator('.adjusting')).waitFor();
    assert.equal(await volume.inputValue(), '50');
    await page.mouse.move(volumeBox.x + 167, volumeBox.y + 24);
    assert.equal(await volume.inputValue(), '100');
    assert.equal(await valueLabel.textContent(), '100');
    assert.deepEqual(await field.evaluate(element => {
      const thumb = element.querySelector('.mobile-volume-thumb');
      const label = thumb.firstElementChild;
      return [getComputedStyle(element).transitionDuration, getComputedStyle(thumb).transitionDuration,
        getComputedStyle(label).transitionDuration, getComputedStyle(label).fontSize];
    }), ['0.075s', '0.1s', '0.1s', '25px']);
    await page.mouse.up();
    await volume.press('ArrowLeft');
    assert.equal(await volume.inputValue(), '90');
    const volumeSession = await page.context().newCDPSession(page);
    const volumeTouch = (type, x, y) => volumeSession.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{x: volumeBox.x + x, y: volumeBox.y + y}],
    });
    await volumeTouch('touchStart', 24, 24);
    await volumeTouch('touchMove', 24, 78);
    await volumeTouch('touchEnd');
    assert.equal(await volume.inputValue(), '90', 'vertical swipe should leave volume unchanged');
    await volumeTouch('touchStart', 24, 24);
    await volumeTouch('touchMove', 96, 24);
    await volumeTouch('touchEnd');
    assert.equal(await volume.inputValue(), '50');
    await volumeSession.detach();
    await field.tap({position: {x: 24 + 1.44 * Number(savedVolume), y: 24}});
    assert.equal(await volume.inputValue(), savedVolume);
    await menu.getByRole('button', { name: 'Language', exact: true }).tap();
    const language = menu.getByRole('dialog', { name: 'Language' });
    const languageOverlay = menu.locator('.mobile-route-dialog');
    const languageChoices = language.getByRole('button');
    assert.equal(await languageChoices.count(), 10);
    await page.setViewportSize({width: 1920, height: 1080});
    await page.waitForFunction(() => document.querySelector('.mobile-settings-language-panel').getBoundingClientRect().width === 920);
    assert.deepEqual(await languageOverlay.boundingBox(), {x: 0, y: 56, width: 1920, height: 968});
    assert.deepEqual(await language.boundingBox(), {x: 500, y: 245, width: 920, height: 590});
    assert.deepEqual(await languageChoices.first().boundingBox(), {x: 540, y: 300, width: 400, height: 80});
    assert.deepEqual(await languageChoices.nth(5).boundingBox(), {x: 980, y: 300, width: 400, height: 80});
    await page.setViewportSize({width: 732, height: 412});
    await page.waitForFunction(() => {
      const panel = document.querySelector('.mobile-settings-language-panel');
      return panel && Math.abs(panel.getBoundingClientRect().width - 920 * 300 / 590) < 1;
    });
    const landscapeDialog = await language.boundingBox();
    assert.deepEqual(await languageOverlay.boundingBox(), {x: 0, y: 56, width: 732, height: 300});
    const landscapeFirst = await languageChoices.first().boundingBox();
    const landscapeSixth = await languageChoices.nth(5).boundingBox();
    const landscapeScale = 300 / 590;
    assert.ok(Math.abs(landscapeDialog.x - (732 - 920 * landscapeScale) / 2) < 1);
    assert.ok(Math.abs(landscapeDialog.y - 56) < 1);
    assert.ok(Math.abs(landscapeDialog.width - 920 * landscapeScale) < 1);
    assert.ok(Math.abs(landscapeDialog.height - 300) < 1);
    assert.ok(Math.abs(landscapeFirst.x - (landscapeDialog.x + 40 * landscapeScale)) < 1);
    assert.ok(Math.abs(landscapeFirst.y - (landscapeDialog.y + 55 * landscapeScale)) < 1);
    assert.ok(Math.abs(landscapeFirst.width - 400 * landscapeScale) < 1);
    assert.ok(Math.abs(landscapeFirst.height - 80 * landscapeScale) < 1);
    assert.ok(Math.abs(landscapeSixth.x - (landscapeDialog.x + 480 * landscapeScale)) < 1);
    assert.ok(Math.abs(landscapeSixth.y - landscapeFirst.y) < 1);
    await page.setViewportSize({width: 320, height: 480});
    await page.waitForFunction(() => Math.abs(document.querySelector('.mobile-settings-language-panel').getBoundingClientRect().height - 368) < 1);
    const shortLanguage = await language.boundingBox();
    assert.deepEqual(await languageOverlay.boundingBox(), {x: 0, y: 56, width: 320, height: 368});
    assert.ok(Math.abs(shortLanguage.width - 224) < 1 && Math.abs(shortLanguage.y - 56) < 1);
    const shortFirst = await languageChoices.first().boundingBox();
    const shortLast = await languageChoices.last().boundingBox();
    assert.ok(Math.abs(shortFirst.width - 160) < 1 && Math.abs(shortFirst.height - 32) < 1);
    assert.ok(Math.abs(shortFirst.x - 80) < 1 && Math.abs(shortFirst.y - 62) < 1);
    assert.ok(Math.abs(shortLast.y - shortFirst.y - 9 * 36) < 1);
    assert.ok(shortLast.y + shortLast.height < 424);
    await page.setViewportSize({width: 412, height: 732});
    await page.waitForFunction(() => {
      const panel = document.querySelector('.mobile-settings-language-panel');
      return panel && Math.abs(panel.getBoundingClientRect().width - 560 * 412 / 660) < 1;
    });
    const portraitDialog = await language.boundingBox();
    assert.deepEqual(await languageOverlay.boundingBox(), {x: 0, y: 56, width: 412, height: 620});
    const portraitPanel = await page.locator('.mobile-settings-language-panel').boundingBox();
    const portraitFirst = await languageChoices.first().boundingBox();
    const portraitLast = await languageChoices.last().boundingBox();
    const portraitScale = 412 / 660;
    assert.ok(Math.abs(portraitDialog.x - 31.21875) < 1);
    assert.ok(Math.abs(portraitDialog.y - 78.84375) < 1);
    assert.ok(Math.abs(portraitDialog.width - 560 * portraitScale) < 1);
    assert.ok(Math.abs(portraitDialog.height - 920 * portraitScale) < 1);
    assert.ok(Math.abs(portraitPanel.width - 560 * portraitScale) < 1);
    assert.ok(Math.abs(portraitPanel.height - 920 * portraitScale) < 1);
    assert.ok(Math.abs(portraitFirst.width - 400 * portraitScale) < 1);
    assert.ok(Math.abs(portraitFirst.height - 80 * portraitScale) < 1);
    assert.ok(Math.abs(portraitFirst.x - (portraitPanel.x + 80 * portraitScale)) < 1);
    assert.ok(Math.abs(portraitFirst.y - (portraitPanel.y + 15 * portraitScale)) < 1);
    assert.ok(Math.abs(portraitLast.y - portraitFirst.y - 9 * 90 * portraitScale) < 1);
    assert.ok(portraitLast.y + portraitLast.height < portraitDialog.y + portraitDialog.height);
    // Changing language reloads into Settings and persists without a query string.
    await Promise.all([page.waitForEvent('load'), language.getByRole('button', { name: '日本語' }).tap()]);
    const languageSetting = menu.locator('.mobile-settings-language');
    await languageSetting.filter({hasText: '言語'}).waitFor();
    assert.equal(new URL(page.url()).search, '');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('godfield')).language), 'ja');
    await languageSetting.tap();
    await Promise.all([page.waitForEvent('load'), menu.getByRole('button', { name: 'English' }).tap()]);
    await languageSetting.filter({hasText: 'Language'}).waitFor();
    assert.equal(await menu.getByRole('button', {name: 'Licenses', exact: true}).count(), 0);
    await menu.getByRole('link', {name: 'Privacy Policy'}).waitFor();
    await menu.getByRole('button', {name: 'Delete Account'}).waitFor();
    await menu.getByRole('button', { name: 'Back' }).tap();

    const draft = 'あいうえおかきくけこ';
    await name.fill(draft);
    await page.setViewportSize({ width: 732, height: 412 });
    await page.waitForFunction(() => document.querySelector('.mobile-main-menu-stage').style.width === '1080px');
    assert.equal(await name.inputValue(), draft);
    assert.ok((await genesis.boundingBox()).width > (await name.boundingBox()).width);
    await name.press('Enter');

    const cards = menu.locator('.mobile-mode-card');
    await cards.first().waitFor();
    assert.deepEqual(await cards.evaluateAll(elements => elements.map(card => card.dataset.mode)), ['training', 'private', 'duel']);
    assert.equal(await cards.evaluateAll(elements => elements[1].offsetTop - elements[0].offsetTop - elements[0].offsetHeight), 15);
    const footerName = menu.locator('footer > .mobile-footer-name');
    assert.equal(await footerName.isVisible(), false);
    await page.setViewportSize({width: 1049, height: 768});
    assert.equal(await footerName.isVisible(), false);
    await page.setViewportSize({width: 1050, height: 768});
    await footerName.filter({hasText: draft.slice(0, 9)}).waitFor();
    assert.deepEqual(await footerName.boundingBox(), {x: 10, y: 712, width: 280, height: 56});
    await page.setViewportSize({width: 593, height: 597});
    assert.equal((await menu.boundingBox()).width, 593);
    await page.setViewportSize({width: 603, height: 612});
    assert.equal((await menu.boundingBox()).width, 603);
    await page.setViewportSize({width: 760, height: 800});
    const tabletMenu = await menu.boundingBox();
    assert.deepEqual(tabletMenu, {x: 0, y: 0, width: 760, height: 800});
    await page.waitForFunction(() => document.querySelector('.mobile-mode-card:last-child')
      .getBoundingClientRect().bottom <= document.querySelector('.mobile-main-menu footer').getBoundingClientRect().top);
    await page.setViewportSize({ width: 412, height: 732 });
    await page.waitForFunction(() => Math.abs(document.querySelector('.mobile-main-menu-stage').getBoundingClientRect().width - 412) < 1);
    const portraitGap = await cards.evaluateAll(elements =>
      elements[1].getBoundingClientRect().top - elements[0].getBoundingClientRect().bottom);
    assert.ok(Math.abs(portraitGap - 50 * scale) < 1);
    await cards.first().locator('.mobile-mode-count').filter({ hasText: '0 prophets' }).waitFor();
    await page.evaluate(() => {
      const play = HTMLMediaElement.prototype.play;
      window.clickSounds = 0;
      HTMLMediaElement.prototype.play = function () {
        if (this.src.endsWith('/audio/click.mp3')) window.clickSounds++;
        return play.call(this);
      };
    });
    async function expectClick(action) {
      const before = await page.evaluate(() => window.clickSounds);
      await action();
      assert.equal(await page.evaluate(() => window.clickSounds), before + 1);
    }
    const back = () => menu.getByRole('button', {name: 'Back'}).tap();
    const escape = () => page.keyboard.press('Escape');
    const hiddenMelee = menu.getByRole('button', {name: /Hidden Melee/});
    for (const dismiss of [back, escape]) {
      await hiddenMelee.tap();
      await menu.getByRole('dialog', {name: 'Room Password'}).waitFor();
      await expectClick(dismiss);
      await hiddenMelee.waitFor();
    }
    await menu.getByRole('button', { name: 'Hidden Melee', exact: false }).tap();
    const passwordDialog = menu.getByRole('dialog', { name: 'Room Password' });
    const passwordInput = passwordDialog.getByRole('textbox');
    await passwordInput.focus();
    await checkKeyboardLayout([menu, cards.first(), cards.last(), passwordDialog, passwordInput, settingsBar]);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.mobile-password-form input + span')).fontSize === '22.5px');
    const fullPassword = '123456789012345678' + 'e\u0301' + '🧑‍🚀';
    await passwordInput.fill(fullPassword + 'x');
    assert.equal(await passwordInput.inputValue(), fullPassword);
    await passwordDialog.getByText('20/20', {exact: true}).waitFor();
    await passwordInput.press('Home');
    await page.keyboard.insertText('x');
    assert.equal(await passwordInput.inputValue(), fullPassword);
    await passwordInput.fill('   ');
    await passwordInput.press('Enter');
    await passwordDialog.getByText('0/20', {exact: true}).waitFor();
    assert.equal(await passwordInput.inputValue(), '');
    await passwordInput.fill('test room');
    await passwordDialog.getByText('9/20', { exact: true }).waitFor();
    // Hold the first snapshot so even a one-frame desktop flash is observable.
    async function enterRoom(mode, button, check) {
      let release;
      const pending = new Promise(resolve => { release = resolve; });
      const watch = url => url.pathname === '/api/watch' &&
        url.searchParams.get('path')?.startsWith(`modes/${mode}/rooms/`);
      await page.route(watch, async route => {
        await pending;
        await route.continue();
      }, {times: 1});
      try {
        await Promise.all([page.waitForRequest(request => watch(new URL(request.url()))), button.tap()]);
        assert.equal(await page.locator('.web-client-canvas').isVisible(), true);
        assert.notEqual(await menu.getAttribute('data-view'), mode === 'duel' ? 'matching' : mode);
      } finally {
        release();
      }
      await check?.();
    }
    await enterRoom('private', passwordDialog.getByRole('button', { name: 'Chant' }));
    const melee = menu.locator('.mobile-private-lobby');
    await melee.getByRole('button', { name: 'Solo' }).tap();
    await melee.getByRole('button', { name: 'Solo' }).and(page.locator('[aria-pressed="true"]')).waitFor();
    const teamMarks = melee.locator('.mobile-private-team .battle-team-icon > div');
    assert.deepEqual(await teamMarks.evaluateAll(marks => marks.map(mark =>
      [mark.style.width, mark.style.transform])), [
      ['70px', ''], ['70px', ''], ['70px', 'rotate(180deg)'], ['60px', 'rotate(45deg)'], ['70px', ''],
    ]);
    await melee.getByRole('button', { name: 'Solo' }).tap();
    await melee.getByRole('button', { name: 'Solo' }).and(page.locator('[aria-pressed="false"]')).waitFor();
    await melee.getByRole('button', { name: 'Solo' }).tap();
    await melee.locator('.mobile-private-entries').getByText(draft.slice(0, 9)).waitFor();
    await page.setViewportSize({ width: 732, height: 412 });
    await page.waitForFunction(() => document.querySelector('.mobile-main-menu-stage').style.width === '1080px');
    const soloBounds = await melee.getByRole('button', { name: 'Solo' }).boundingBox();
    assert.ok(Math.abs(soloBounds.width - 200 * 300 / 660) < 1);
    const toolbarName = menu.locator('.mobile-private-toolbar .mobile-footer-name');
    assert.equal(await toolbarName.isVisible(), false);
    await page.setViewportSize({width: 1180, height: 820});
    await toolbarName.waitFor();
    assert.equal((await toolbarName.boundingBox()).width, 280);
    await page.setViewportSize({width: 732, height: 412});
    await page.screenshot({ path: '/tmp/dogfield-private-landscape.png' });
    await menu.getByRole('button', { name: 'Bible' }).tap();
    const landscapeBible = menu.locator('.mobile-reference-menu');
    await landscapeBible.waitFor();
    await menu.getByRole('button', {name: 'Oracle', exact: true}).waitFor();
    for (const category of ['Curses', 'Elements', 'Weapons', 'Armor', 'Sundries', 'Miracles', 'Devils', 'Guardians', 'Phenomena', 'Trade']) {
      await landscapeBible.getByRole('button', { name: category, exact: true }).tap();
    }
    await landscapeBible.getByRole('button', {name: 'Guardians', exact: true}).tap();
    await landscapeBible.getByRole('button', {name: 'Fire Whisper', exact: true}).tap();
    await landscapeBible.locator('.mobile-reference-guardian-preview > img').waitFor();
    await page.setViewportSize({width: 412, height: 732});
    await landscapeBible.locator('.mobile-reference-heading').getByText('Guardians').waitFor();
    await landscapeBible.locator('.mobile-reference-preview').getByText('30%', {exact: true}).waitFor();
    await page.setViewportSize({width: 732, height: 412});
    await landscapeBible.getByRole('button', {name: 'Elements', exact: true}).tap();
    const landscapeNote = landscapeBible.getByText('If different elements are used together', {exact: false});
    assert.equal(await landscapeNote.evaluate(text => {
      const range = document.createRange();
      range.selectNodeContents(text);
      return range.getBoundingClientRect().right < text.parentElement.getBoundingClientRect().right;
    }), true);
    await page.screenshot({ path: '/tmp/dogfield-bible-landscape.png' });
    await menu.getByRole('button', { name: 'Back' }).tap();
    await page.setViewportSize({ width: 412, height: 732 });

    async function checkPickerUnderBible(name) {
      const picker = menu.getByRole('dialog', {name});
      await picker.waitFor();
      await menu.getByRole('button', {name: 'Bible'}).tap();
      await menu.locator('.mobile-reference-index').waitFor();
      assert.equal(await picker.isVisible(), false);
      await back();
      await picker.waitFor();
    }
    const users = menu.getByRole('button', {name: '1 prophets'});
    const apocalypse = melee.getByRole('button', {name: /Apocalypse/});
    const picker = menu.getByRole('dialog', {name: 'Apocalypse'});
    const oracle = menu.getByRole('button', {name: 'Oracle', exact: true});
    const log = menu.getByRole('button', {name: 'Oracle Log'});
    await oracle.tap();
    await apocalypse.tap();
    await checkPickerUnderBible('Apocalypse');
    await users.tap();
    assert.equal(await picker.isVisible(), false);
    const userSheet = menu.locator('.mobile-private-footer-overlay');
    await userSheet.waitFor();
    // Force an overlap independent of message animation timing. Hit testing
    // must find the footer sheet before the normally non-interactive messages.
    assert.equal(await userSheet.evaluate(sheet => {
      const floating = document.querySelector('.mobile-private-floating');
      const original = floating.style.cssText;
      floating.style.pointerEvents = 'auto';
      floating.style.height = '1500px';
      const box = sheet.getBoundingClientRect();
      const stack = document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      floating.style.cssText = original;
      return stack.includes(sheet) && stack.indexOf(floating) > stack.indexOf(sheet);
    }), true);
    await apocalypse.tap();
    await picker.waitFor();
    assert.equal(await userSheet.isVisible(), false);
    await log.tap();
    await menu.locator('.mobile-private-log').waitFor();
    assert.equal(await picker.isVisible(), false);
    await log.tap();
    await apocalypse.tap();
    await oracle.tap();
    assert.equal(await picker.isVisible(), false);
    await menu.getByRole('textbox', {name: 'Oracle to All'}).fill('Discard lobby draft');
    await menu.getByRole('button', {name: 'Close'}).tap();
    await users.tap();
    const lock = menu.locator('.mobile-private-user-actions').getByRole('button', { name: 'Block new users' });
    const lockSwitch = menu.getByRole('dialog', { name: 'Block new users' }).getByRole('button', { name: 'Block new users' });
    await lock.tap();
    await lockSwitch.tap();
    await lockSwitch.and(page.locator('[aria-pressed="true"]')).waitFor();
    await page.touchscreen.tap(206, 120);
    await lock.and(page.locator('[aria-pressed="true"]')).waitFor();
    await expectClick(back);
    await menu.getByRole('button', { name: 'Oracle', exact: true }).tap();
    assert.equal(await menu.getByRole('textbox', { name: 'Oracle to All' }).inputValue(), '');
    await expectClick(() => menu.getByRole('button', { name: 'Close' }).tap());
    await users.tap();
    await lock.tap();
    await lockSwitch.tap();
    await lockSwitch.and(page.locator('[aria-pressed="false"]')).waitFor();
    await page.touchscreen.tap(206, 120);
    await lock.and(page.locator('[aria-pressed="false"]')).waitFor();
    await users.tap();

    await melee.getByRole('button', { name: 'Solo' }).tap();
    await melee.getByRole('button', { name: 'team1', exact: true }).tap();
    async function joinMelee(name, team) {
      const client = await browser.newPage({ viewport: { width: 412, height: 732 }, hasTouch: true });
      await client.goto(page.url());
      const clientMenu = client.locator('.mobile-main-menu');
      await clientMenu.locator('.mobile-home-form input').fill(name);
      await clientMenu.locator('.mobile-home-form input').press('Enter');
      await clientMenu.getByRole('button', { name: /Hidden Melee/ }).tap();
      const password = clientMenu.getByRole('dialog', { name: 'Room Password' });
      await password.getByRole('textbox').fill('test room');
      await password.getByRole('button', { name: 'Chant' }).tap();
      await clientMenu.getByRole('button', { name: team, exact: true }).tap();
      return client;
    }
    const guest = await joinMelee('Melee Guest', 'team1');
    const outsider = await joinMelee('Other Team', 'team2');
    await menu.getByRole('button', { name: 'Oracle', exact: true }).tap();
    const lobbyMessage = menu.getByRole('textbox', { name: 'Oracle to All', exact: true });
    const floatingMessages = page.locator('.mobile-private-floating');
    await checkKeyboardLayout([menu, melee, settingsBar, floatingMessages], lobbyMessage, async () => {
      await guest.getByRole('button', {name: 'Oracle', exact: true}).tap();
      const input = guest.getByRole('textbox', {name: 'Oracle to All', exact: true});
      await input.fill('Incoming while typing');
      await sendByKeyboard(input);
      await checkMessagePath('Incoming while typing');
    });
    assert.deepEqual(await lobbyMessage.evaluate(input => [input.maxLength, input.enterKeyHint]), [50, 'send']);
    await lobbyMessage.fill('   ');
    await lobbyMessage.press('Enter');
    assert.equal(await lobbyMessage.inputValue(), '   ');
    await lobbyMessage.fill('Lobby message');
    await menu.getByRole('button', {name: 'Send', exact: true}).tap();
    await lobbyMessage.waitFor({state: 'detached'});
    async function checkMessagePath(text) {
      const row = floatingMessages.locator(':scope > div').filter({hasText: text});
      await row.waitFor({state: 'attached'});
      const path = await row.evaluate(element => {
        const animation = element.getAnimations()[0];
        const duration = animation.effect.getTiming().duration;
        animation.pause();
        animation.currentTime = 0;
        const start = element.getBoundingClientRect().top;
        animation.currentTime = duration / 2;
        const middle = element.getBoundingClientRect().top;
        animation.currentTime = 0;
        animation.play();
        return {start, middle, duration, height: innerHeight, scale: innerWidth > innerHeight ? 1 : innerWidth / 660};
      });
      assert.equal(path.duration, 12000);
      assert.ok(Math.abs(path.start - (path.height - 56)) < 1, JSON.stringify(path));
      assert.ok(Math.abs(path.middle - (path.height - 100 * path.scale) / 2) < 1, JSON.stringify(path));
    }
    await checkMessagePath('Lobby message');
    await page.setViewportSize({width: 732, height: 412});
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.mobile-private-floating')).zoom === '1');
    await checkMessagePath('Lobby message');
    await page.setViewportSize({width: 412, height: 732});

    await melee.getByRole('button', { name: 'Start Battle' }).tap();
    const dock = page.locator('.mobile-battle-dock');
    await dock.getByRole('button', { name: 'Oracle Log' }).tap();
    await dock.locator('.mobile-private-log').waitFor();
    await page.locator('.mobile-room-navigation').getByRole('button', { name: 'Back' }).tap();
    await dock.locator('.mobile-private-log').waitFor({ state: 'hidden' });
    await dock.getByRole('button', { name: 'Oracle', exact: true }).tap();
    const audience = dock.getByRole('button', { name: 'Oracle to Team', exact: true });
    await audience.tap();
    const teamMessage = dock.getByRole('textbox', { name: 'Oracle to Team', exact: true });
    await teamMessage.fill('Discard team draft');
    await dock.getByRole('button', {name: 'Close', exact: true}).tap();
    await dock.getByRole('button', {name: 'Oracle', exact: true}).tap();
    assert.equal(await teamMessage.inputValue(), '');
    await teamMessage.fill('Team-only message');
    await checkKeyboardLayout([dock, page.locator('.mobile-room-navigation'), page.locator('.mobile-battle-canvas'), floatingMessages], teamMessage);
    // The initial history window can temporarily reject a send. Only an
    // accepted message should unmount the composer.
    async function sendByKeyboard(input) {
      for (let attempt = 0; attempt < 6 && await input.isVisible(); attempt++) {
        await input.press('Enter');
        if (await input.isVisible()) await page.waitForTimeout(500);
      }
      assert.equal(await input.count(), 0);
    }
    await sendByKeyboard(teamMessage);
    await checkMessagePath('Team-only message');
    await dock.getByRole('button', {name: 'Oracle', exact: true}).tap();
    await audience.tap();
    const message = dock.getByRole('textbox', { name: 'Oracle to All' });
    await message.fill('Hello from Battle');
    await sendByKeyboard(message);
    await dock.getByRole('button', { name: 'Oracle Log' }).tap();
    await dock.locator('.mobile-private-log').getByText('Hello from Battle', { exact: false }).waitFor();
    await dock.locator('.mobile-private-log').getByText('Team-only message', { exact: false }).waitFor();
    await outsider.locator('.mobile-battle-dock').getByRole('button', { name: 'Oracle Log' }).tap();
    await outsider.locator('.mobile-battle-dock .mobile-private-log').getByText('Hello from Battle', { exact: false }).waitFor();
    assert.equal(await outsider.locator('.mobile-battle-dock .mobile-private-log').getByText('Team-only message', { exact: false }).count(), 0);
    await dock.getByRole('button', { name: 'Oracle Log' }).tap();
    await page.locator('.mobile-room-navigation').getByRole('button', { name: 'Back' }).tap();
    await page.locator('.battle-abandon-action').click();
    await guest.close();
    await outsider.close();
    await cards.first().waitFor();
    await menu.getByRole('button', { name: 'Back' }).tap();
    assert.equal(await name.inputValue(), draft.slice(0, 9));
    await genesis.tap();
    await menu.getByRole('button', { name: /Royal Duel/ }).tap();
    await menu.getByText('1500', { exact: true }).waitFor();
    store.set('rankings/duel', {records: [
      {userName: 'First Prophet', rating: 56},
      {userName: 'A Name That Fills The Available Space', rating: 56},
      {userName: 'No score'},
      {rating: 0},
      ...Array.from({length: 40}, (_, i) => ({userName: 'Prophet ' + i, rating: -i - 1})),
    ]});
    const rankingButton = menu.getByRole('button', {name: 'Ranking'});
    assert.deepEqual(await rankingButton.boundingBox(), await settingsBar.boundingBox());
    await rankingButton.tap({position: {x: 2, y: 28}});
    const rankingPanel = menu.locator('.mobile-duel-ranking');
    const ranked = rankingPanel.locator('div').nth(1);
    await ranked.getByText('1556', {exact: true}).waitFor();
    assert.deepEqual(await ranked.locator('span').allTextContents(), ['1', 'A Name That Fills The Available Space', '1556']);
    for (const cell of await ranked.locator('span').all()) {
      const bounds = await cell.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 412);
    }
    assert.deepEqual(await rankingPanel.locator('div').nth(2).locator('span').allTextContents(), ['3', 'No score', '1500']);
    assert.deepEqual(await rankingPanel.locator('div').nth(3).locator('span').allTextContents(), ['3', '', '1500']);
    for (const [width, height] of [[412, 732], [932, 430], [412, 732]]) {
      await page.setViewportSize({width, height});
      await page.waitForFunction(() => {
        const panel = document.querySelector('.mobile-duel-ranking');
        return panel.clientHeight === document.querySelector('.mobile-main-menu-body').clientHeight;
      });
      const rankingBounds = await rankingButton.boundingBox();
      assert.equal(rankingBounds.width, width > height ? 230 : width);
      assert.equal(rankingBounds.x, (width - rankingBounds.width) / 2);
      assert.equal(await ranked.locator('span').nth(1).evaluate(cell => cell.scrollWidth <= cell.clientWidth + 1), true);
      assert.equal(await rankingPanel.evaluate(panel => {
        panel.scrollTop = panel.scrollHeight;
        return panel.scrollTop > 0 && panel.closest('.mobile-main-menu-body').scrollTop === 0;
      }), true);
    }
    await expectClick(escape);
    await rankingPanel.waitFor({state: 'hidden'});
    await menu.getByRole('button', { name: 'Fight' }).waitFor();
    const matching = menu.getByRole('progressbar', { name: 'Royal Duel' });
    await enterRoom('duel', menu.getByRole('button', {name: 'Fight'}), () => matching.waitFor());
    const [cancel] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/functions/leave-room')),
      menu.getByRole('button', {name: 'Back'}).tap(),
    ]);
    assert.equal(cancel.status(), 200);
    await menu.getByRole('button', {name: 'Fight'}).tap();
    await matching.waitFor();
    const [timeout] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/functions/leave-room')),
      page.waitForFunction(() => {
        const timeout = document.querySelector('.room-route')?.getAnimations()
          .find(animation => animation.effect.getTiming().duration === 10000);
        timeout?.finish();
        return !!timeout;
      }),
    ]);
    assert.equal(timeout.status(), 200);
    await menu.getByRole('button', {name: 'Fight'}).tap();
    await matching.waitFor();
    const matchingBounds = await matching.boundingBox();
    assert.equal(matchingBounds.width, 660);
    assert.equal(matchingBounds.height, 300);
    await page.screenshot({ path: '/tmp/dogfield-duel-matching-portrait.png' });
    const opponent = await browser.newPage({ viewport: { width: 412, height: 732 }, hasTouch: true });
    await opponent.goto(page.url());
    const opponentMenu = opponent.locator('.mobile-main-menu');
    await opponentMenu.locator('.mobile-home-form input').fill('Duel Opponent');
    await opponentMenu.locator('.mobile-home-form input').press('Enter');
    await opponentMenu.getByRole('button', { name: /Royal Duel/ }).tap();
    await opponentMenu.getByRole('button', { name: 'Fight' }).tap();
    await page.locator('.mobile-battle-canvas .mobile-room-navigation').waitFor();
    await matching.waitFor({ state: 'hidden' });
    const [duelPath, duelRoom] = [...store.roomDocuments()].find(([path, room]) =>
      path.startsWith('modes/duel/') && room.game?.players.some(player => player.name === 'Duel Opponent'));
    const active = duelRoom.game.players.find(player => player.id === duelRoom.game.attackTurnPlayerId);
    const activePage = active.name === 'Duel Opponent' ? opponent : page;
    const gauge = activePage.locator('.battle-turn-gauge');
    await gauge.waitFor();
    const initialAnimation = await gauge.evaluate(element => element.getAnimations()[0].effect.getTiming().duration);
    await activePage.setViewportSize({width: 732, height: 412});
    await activePage.locator('.mobile-landscape-battle').waitFor();
    await activePage.waitForFunction(() => document.querySelector('.battle-turn-gauge')?.style.height === '15px');
    assert.ok(await gauge.evaluate(element => element.getAnimations()[0].effect.getTiming().duration) < initialAnimation);
    await activePage.setViewportSize({width: 412, height: 732});
    await activePage.waitForFunction(() => document.querySelector('.battle-turn-gauge')?.style.height === '10px');
    const defeated = duelRoom.game.players.find(player => player.name === 'Duel Opponent');
    const damage = defeated.hp;
    defeated.dead = true;
    defeated.hp = 0;
    duelRoom.game.isOver = true;
    delete duelRoom.game.attacks;
    duelRoom.game.updateCount++;
    duelRoom.game.events = [
      {action: 'setTargetPlayer', playerId: defeated.id},
      {action: 'dealDamage', playerId: defeated.id, damage},
      {action: 'die', playerId: defeated.id},
      {action: 'endGame'},
    ];
    rooms.recordDuel(duelRoom.game);
    store.set(duelPath, duelRoom);
    const result = page.locator('.mobile-battle-canvas');
    await result.getByText('Victory', {exact: true}).waitFor();
    const resultAction = result.locator('.battle-rating-action');
    assert.deepEqual(await resultAction.evaluate(el => [el.style.left, el.style.top]), ['80px', '330px']);
    await resultAction.tap();
    const ratingRows = result.locator('.battle-rating-row');
    await ratingRows.first().waitFor();
    const ratingBounds = await ratingRows.first().boundingBox();
    assert.ok(Math.abs(ratingBounds.width - 510 * 412 / 660) < 1);
    assert.ok(Math.abs(ratingBounds.height - 60 * 412 / 660) < 1);
    const defeatedRow = ratingRows.filter({hasText: 'Duel Opponent'});
    const defeatedBounds = await defeatedRow.boundingBox();
    const miraclesBounds = await result.locator('.battle-miracles-action').boundingBox();
    assert.ok(defeatedBounds.y > miraclesBounds.y + miraclesBounds.height);
    await page.screenshot({path: '/tmp/dogfield-mobile-duel-rating-result.png'});
    await page.setViewportSize({width: 732, height: 412});
    await page.waitForFunction(() => document.querySelector('.battle-rating-row')?.style.width === '390px');
    assert.deepEqual(await resultAction.evaluate(el => [el.style.left, el.style.top]), ['90px', '330px']);
    await page.setViewportSize({width: 412, height: 732});
    await page.waitForFunction(() => document.querySelector('.battle-rating-row')?.style.width === '510px');
    await result.locator('.battle-miracles-action').tap();
    await ratingRows.first().waitFor({state: 'hidden'});
    await result.getByRole('button', { name: 'Back' }).tap();
    await opponent.close();
    await menu.getByRole('button', { name: 'Fight' }).waitFor();

    await menu.getByRole('button', { name: 'Back' }).tap();
    const trainees = menu.locator('.mobile-training-count');
    await enterRoom('training', menu.getByRole('button', {name: /Training/}), async () => {
      await menu.locator('.mobile-training-screen:not([inert])').waitFor();
      assert.equal(await menu.getAttribute('data-view'), 'training');
      assert.equal(await trainees.textContent(), '2 trainees');
      assert.equal(await trainees.evaluate(button => getComputedStyle(button).webkitTapHighlightColor), 'rgba(0, 0, 0, 0)');
    });
    await menu.getByRole('button', {name: '2 trainees'}).waitFor();
    const countBounds = await trainees.boundingBox();
    const press = await page.context().newCDPSession(page);
    const holdCount = () => press.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{x: countBounds.x + countBounds.width / 2, y: countBounds.y + countBounds.height / 2}],
    });
    const countInk = trainees.locator('.mobile-ink');
    await holdCount();
    assert.deepEqual(await countInk.evaluate(ink => {
      const style = getComputedStyle(ink);
      return [style.overflow, style.pointerEvents, style.borderRadius, ...ink.getAnimations({subtree: true})
        .map(animation => animation.effect.getTiming().duration).sort()];
    }), ['hidden', 'none', '30px', 200, 617, 617]);
    const waveStyles = await countInk.locator('.mobile-ink-wave').evaluate(wave => [
      getComputedStyle(wave).backgroundImage, getComputedStyle(wave, '::after').maskImage,
    ]);
    for (const style of waveStyles) assert.match(style, /radial-gradient/);
    await page.waitForFunction(() => {
      const tint = document.querySelector('.mobile-training-count .mobile-ink > i');
      return tint && getComputedStyle(tint).opacity === '1';
    });
    await press.send('Input.dispatchTouchEvent', {type: 'touchCancel', touchPoints: []});
    assert.equal(await countInk.evaluate(async ink => {
      const [highlight] = ink.firstElementChild.getAnimations();
      await highlight.ready;
      return highlight.playbackRate;
    }), -1);
    assert.equal(await menu.locator('.mobile-training-picker').count(), 0);
    await countInk.waitFor({state: 'detached'});

    // Stay inside the button so the browser still generates a click on release.
    const x = countBounds.x + countBounds.width / 2;
    const y = countBounds.y + countBounds.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 9, y);
    await page.mouse.move(x, y);
    await page.mouse.up();
    assert.equal(await menu.locator('.mobile-training-picker').count(), 0);
    await countInk.waitFor({state: 'detached'});

    // Exactly the slop is still a tap. Freeze the wave to prove activation
    // doesn't depend on its completion.
    await holdCount();
    await press.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: x + 8, y}]});
    await countInk.locator('.mobile-ink-wave').evaluate(wave => {
      for (const animation of wave.getAnimations()) animation.pause();
    });
    await press.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await menu.locator('.mobile-training-picker').waitFor();
    assert.equal(await countInk.count(), 1);
    assert.equal(await countInk.isVisible(), false);
    await countInk.locator('.mobile-ink-wave').evaluate(wave => {
      for (const animation of wave.getAnimations()) animation.play();
    });
    await countInk.waitFor({state: 'detached'});
    await press.detach();
    const backdrop = menu.locator('.mobile-route-dialog');
    assert.equal(await backdrop.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0.7)');
    await page.mouse.move(10, 170);
    await page.mouse.down();
    await page.mouse.move(10, 200);
    await page.mouse.up();
    assert.equal(await menu.locator('.mobile-training-picker').isVisible(), true);
    await page.touchscreen.tap(10, 170);
    await menu.locator('.mobile-training-picker').waitFor({state: 'hidden'});
    await trainees.tap();
    await checkPickerUnderBible('Trainees');
    await expectClick(escape);
    await menu.locator('.mobile-training-picker').waitFor({state: 'hidden'});
    await trainees.tap();
    await menu.getByRole('dialog', { name: 'Trainees' }).getByRole('button', { name: '3' }).tap();
    await menu.getByRole('button', { name: '3 trainees' }).waitFor();
    await menu.getByRole('button', { name: /Apocalypse/ }).tap();
    await checkPickerUnderBible('Apocalypse');
    await menu.getByRole('dialog', { name: 'Apocalypse' }).getByRole('button', { name: /G\.F\.\s*50/ }).tap();
    await menu.getByRole('button', { name: /Apocalypse.*G\.F\.\s*50/ }).waitFor();
    const startGame = rooms.startGame.bind(rooms);
    let trainingScenario = 'exchange';
    rooms.startGame = (room, mode, member, payload) => {
      startGame(room, mode, member, payload);
      if (mode !== 'training' || trainingScenario === 'opening') return;
      const trainee = room.game.players.find(player => player.userId === member.id);
      const item = trainee.items[0];
      item.modelId = trainingScenario === 'exchange' ? 3 : 5;
      trainee.hp = 40;
      trainee.mp = 10;
      trainee.cp = 20;
      room.game.attackTurnPlayerId = trainee.id;
      delete room.game.attacks;
      if (trainingScenario === 'purchase') {
        const seller = room.game.players.find(player => player !== trainee);
        seller.items = [{id: 1, modelId: 10}];
        new Battle(room.game).submit(member.id, {itemIds: [item.id], targetPlayerId: seller.id}, true);
      } else if (trainingScenario === 'defense' || trainingScenario === 'full-hand') {
        const attacker = room.game.players.find(player => player !== trainee);
        trainee.curses = ['flash'];
        const models = [10, 123, 226];
        if (trainingScenario === 'full-hand') models.push(123, 123, 123, 123, 123, 123, 123, 123, 123, 123);
        trainee.items = models.map((modelId, index) => ({id: index + 1, modelId, used: modelId === 226}));
        room.game.attackTurnPlayerId = attacker.id;
        const attack = trainingScenario === 'full-hand'
          ? {guardian: 'mars', itemModelIds: [245]} // Fire Whisper
          : {itemModelIds: [10]};
        room.game.attacks = [{playerId: attacker.id, targetPlayerId: trainee.id, ...attack}];
      } else {
        trainee.items[1].modelId = 10; // Ensure Pray triggers the weapon warning.
        trainee.curses = ['fog', 'flash', 'dream'];
      }
      room.game.events = [];
    };
    await menu.getByRole('button', { name: 'Start Battle' }).tap();
    const battle = page.locator('.mobile-battle-canvas');
    await battle.locator('.mobile-room-navigation').waitFor();
    const flash = battle.locator('img[src$="/curses/small/flash.webp"]');
    const assertStatsAboveCurses = async () => {
      await flash.waitFor();
      assert.equal(await flash.evaluate(icon => {
        const strip = icon.getBoundingClientRect();
        const row = icon.parentElement.parentElement;
        const stats = [...row.firstElementChild.querySelectorAll('span')].slice(-6);
        const box = icon.parentElement.style;
        const portrait = row.style.height === '60px';
        return stats.length === 6 && box.width === (portrait ? '45px' : '30px') &&
          box.height === (portrait ? '24px' : '16px') &&
          strip.bottom <= row.getBoundingClientRect().bottom + 0.1 &&
          stats.every(stat => stat.getBoundingClientRect().bottom <= strip.top + 0.1);
      }), true);
    };
    await assertStatsAboveCurses();
    const pray = battle.locator('.battle-command-action');
    const warning = battle.locator('.battle-command-alert');
    await pray.tap();
    await warning.waitFor();
    assert.equal(await warning.textContent(), 'Can not pray because having weapons');
    assert.deepEqual(await warning.evaluate(el => {
      const label = el.querySelector('span');
      return [el.style.left, el.style.top, el.style.width, el.style.height, el.style.borderRadius,
        getComputedStyle(el).pointerEvents, parseFloat(label.style.fontSize) > 30,
        label.scrollWidth <= label.clientWidth + 1, el.getAnimations()[0].effect.getTiming().duration];
    }), ['5px', '170px', '650px', '70px', '10px', 'none', true, true, 1500]);
    const firstWarning = await warning.elementHandle();
    await pray.tap();
    assert.equal(await warning.count(), 1);
    assert.equal(await firstWarning.evaluate(el => el.isConnected), false);
    await warning.waitFor({state: 'detached'});
    await page.setViewportSize({width: 732, height: 412});
    await page.locator('.mobile-landscape-battle').waitFor();
    await pray.tap();
    assert.deepEqual(await warning.evaluate(el => [el.style.left, el.style.top]), ['15px', '170px']);
    await page.setViewportSize({width: 412, height: 732});
    await page.locator('.mobile-landscape-battle').waitFor({state: 'detached'});
    const exchange = battle.locator('.battle-hand-item').filter({has: page.locator('img[src*="/exchange."]')}).first();
    const hand = battle.locator('.battle-hand-slot');
    const tradeControl = battle.locator('.battle-trade-control');
    assert.deepEqual(await tradeControl.evaluate(element => [element.style.left, element.style.top]), ['551px', '310px']);
    const slots = await hand.evaluateAll(elements => elements.map(element => {
      const {x, y} = element.getBoundingClientRect();
      return {x, y};
    }).sort((a, b) => a.y - b.y || a.x - b.x));
    const [firstSlot, secondSlot] = slots;
    const seventhSlot = slots[6];
    assert.ok(Math.abs(secondSlot.x - firstSlot.x - 108 * scale) < 1);
    assert.ok(Math.abs(seventhSlot.y - firstSlot.y - 139.25 * scale) < 1);
    const exchangeBounds = await exchange.boundingBox();
    await page.mouse.move(exchangeBounds.x + 15, exchangeBounds.y + 15);
    await page.mouse.down();
    await page.mouse.move(exchangeBounds.x + 30, exchangeBounds.y + 15);
    await page.mouse.move(exchangeBounds.x + 15, exchangeBounds.y + 15);
    await page.mouse.up();
    assert.equal(await battle.locator('.battle-exchange').isVisible(), false);
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{x: exchangeBounds.x + 15, y: exchangeBounds.y + 15}],
    });
    const detail = battle.locator('.battle-item-details');
    await detail.waitFor();
    assert.equal(await detail.evaluate(element => element.style.left), '105px');
    const detailBounds = await detail.boundingBox();
    const viewport = page.viewportSize();
    assert.ok(detailBounds.x >= 0 && detailBounds.x + detailBounds.width <= viewport.width);
    assert.ok(detailBounds.y >= 56 && detailBounds.y + detailBounds.height <= viewport.height);
    await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await detail.waitFor({state: 'hidden'});
    await touch.detach();
    const exchangeControls = battle.locator('.battle-exchange');
    const mpStepper = exchangeControls.locator('[data-exchange-stat="mp"]').filter({hasText: /^\+10$/});
    const stepperBounds = await mpStepper.boundingBox();
    assert.ok(Math.abs(stepperBounds.width - 120 * scale) < 1);
    assert.ok(Math.abs(stepperBounds.height - 80 * scale) < 1);
    await mpStepper.tap();
    await exchangeControls.getByText('30', {exact: true}).waitFor();
    await exchangeControls.getByText('20', {exact: true}).first().waitFor();

    await battle.getByRole('button', { name: 'Bible' }).tap();
    await menu.locator('.mobile-reference-index').waitFor();
    await page.keyboard.press('Escape');
    await menu.locator('.mobile-reference-index').waitFor({state: 'hidden'});
    const battleNavigation = battle.locator('.mobile-room-navigation');
    assert.equal(await battleNavigation.isVisible(), true);
    for (const width of [599, 600, 610, 620, 622, 745, 820, 599]) {
      await page.setViewportSize({width, height: Math.max(648, width + 16)});
      await page.waitForFunction(expected => {
        const navigation = document.querySelector('.mobile-battle-canvas .mobile-room-navigation');
        return navigation && Math.abs(navigation.getBoundingClientRect().width - expected) < 1;
      }, width);
      const bounds = await battleNavigation.boundingBox();
      assert.ok(Math.abs(bounds.x) < 1);
    }
    await page.setViewportSize({ width: 732, height: 412 });
    await page.locator('.mobile-landscape-battle').waitFor();
    await page.waitForFunction(() => document.querySelector('.battle-hand-item')?.style.width === '80px');
    await exchangeControls.getByText('30', {exact: true}).waitFor();
    await assertStatsAboveCurses();
    assert.deepEqual(await tradeControl.evaluate(element => [element.style.left, element.style.top]), ['674px', '363px']);
    const landscapeSlots = await hand.evaluateAll(elements =>
      elements.map(element => [parseFloat(element.style.left), parseFloat(element.style.top)]).sort((a, b) => a[0] - b[0]));
    assert.deepEqual(landscapeSlots, Array.from({length: 9}, (_, index) => [83 * index, 0]));
    const landscapeNavigation = await battleNavigation.boundingBox();
    assert.ok(Math.abs(landscapeNavigation.x) < 1);
    assert.ok(Math.abs(landscapeNavigation.width - 732) < 1);
    assert.ok(Math.abs(landscapeNavigation.height - 56) < 1);
    const title = await battle.locator('.mobile-battle-title').boundingBox();
    assert.ok(title.x + title.width < 277);
    await page.screenshot({ path: '/tmp/dogfield-mobile-battle-landscape.png' });
    await page.keyboard.press('Escape');
    const abandon = page.locator('.battle-abandon-action');
    await abandon.waitFor();
    const abandonBounds = await abandon.boundingBox();
    assert.ok(Math.abs(abandonBounds.width - 500) < 1);
    assert.ok(Math.abs(abandonBounds.height - 150) < 1);
    assert.ok(Math.abs(abandonBounds.x + abandonBounds.width / 2 - 366) < 1);
    await page.screenshot({ path: '/tmp/dogfield-mobile-abandon-landscape.png' });
    await page.setViewportSize({width: 412, height: 600});
    await page.waitForFunction(() => !document.querySelector('.mobile-landscape-battle'));
    const portraitAbandon = await abandon.boundingBox();
    assert.ok(Math.abs(portraitAbandon.width - 500 * scale) < 1);
    assert.ok(Math.abs(portraitAbandon.y + portraitAbandon.height / 2 - 328) < 1);
    await battle.getByRole('button', { name: 'Back' }).tap();
    await abandon.waitFor({ state: 'hidden' });
    await exchangeControls.getByText('30', {exact: true}).waitFor();

    const scroller = battle.locator('.battle-hand-scroll');
    const fogBackdrop = battle.locator('img[src$="/screens/fog.webp"]');
    const boardAction = battle.locator('.battle-command-action');
    const [fogBounds, boardBounds, handBounds] = await Promise.all([
      fogBackdrop.boundingBox(), boardAction.boundingBox(), hand.first().boundingBox()
    ]);
    assert.ok(Math.abs(fogBounds.y - 56) < 1 && Math.abs(fogBounds.height - 544) < 1);
    assert.equal(await fogBackdrop.evaluate(image => getComputedStyle(image).objectFit), 'cover');
    await scroller.evaluate(element => {element.scrollTop = element.scrollHeight;});
    assert.ok(await scroller.evaluate(element => element.scrollTop > 0));
    assert.ok((await hand.first().boundingBox()).y < handBounds.y);
    assert.deepEqual(await boardAction.boundingBox(), boardBounds);
    assert.deepEqual(await fogBackdrop.boundingBox(), fogBounds);
    assert.ok(Math.abs((await battleNavigation.boundingBox()).y) < 1);
    await scroller.evaluate(element => {element.scrollTop = 0;});
    const [exchangeResponse] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/functions/submit-command')),
      battle.locator('.battle-command-action').tap(),
    ]);
    assert.equal(exchangeResponse.status(), 200);
    assert.equal(exchangeResponse.request().postDataJSON().command.mp, 20);

    await page.setViewportSize({ width: 412, height: 732 });
    await page.waitForFunction(() => document.querySelector('.battle-hand-item')?.style.width === '100px');
    const portraitNavigation = await battle.locator('.mobile-room-navigation').boundingBox();
    assert.ok(Math.abs(portraitNavigation.width - 412) < 1);
    await page.screenshot({ path: '/tmp/dogfield-mobile-battle-portrait.png' });

    await battle.getByRole('button', {name: 'Back'}).tap();
    await abandon.tap();
    await cards.first().waitFor();
    trainingScenario = 'purchase';
    await menu.getByRole('button', {name: /Training/}).tap();
    await menu.getByRole('button', {name: 'Start Battle'}).tap();
    const purchaseChoices = battle.locator('.battle-purchase-choice');
    await purchaseChoices.getByText('Buy', {exact: true}).waitFor();
    const [purchaseResponse] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/functions/submit-command')),
      purchaseChoices.filter({hasText: /^Do NOT Buy$/}).tap(),
    ]);
    assert.equal(purchaseResponse.status(), 200);
    assert.equal(purchaseResponse.request().postDataJSON().command.bought, false);
    await battle.getByRole('button', {name: 'Back'}).tap();
    await abandon.tap();
    await cards.first().waitFor();
    trainingScenario = 'defense';
    await menu.getByRole('button', {name: /Training/}).tap();
    await menu.getByRole('button', {name: 'Start Battle'}).tap();
    const dazzled = battle.getByText('Dazzled', {exact: true});
    const checkFlash = async left => {
      assert.deepEqual(await dazzled.evaluate(label => {
        const {style} = label.parentElement;
        const text = document.createRange();
        text.selectNodeContents(label);
        const fillsWidth = Math.abs(text.getBoundingClientRect().width - label.getBoundingClientRect().width) < 1;
        const board = label.parentElement.parentElement;
        const effects = board.parentElement.querySelector('.battle-effects');
        const center = el => {
          const box = el.getBoundingClientRect();
          return box.x + box.width / 2;
        };
        const centered = Math.abs(center(board) - center(effects)) < 1;
        return [style.left, style.top, label.style.left, label.style.width, fillsWidth, centered];
      }), [left, '160px', '10px', '280px', true, true]);
    };
    await checkFlash('350px');
    const disabledWeapon = hand.filter({has: page.locator('img[src*="/whip."]')});
    const armor = hand.filter({has: page.locator('img[src*="/iron-gauntlet."]')});
    for (const [item, label] of [[disabledWeapon, 'ATK2'], [armor, 'DEF3']]) {
      const value = item.locator('.battle-hand-value');
      await value.getByText(label, {exact: true}).waitFor();
      assert.ok(await value.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const slot = element.parentElement.parentElement.getBoundingClientRect();
        return bounds.height > 0 && bounds.top < slot.bottom && bounds.bottom <= slot.bottom + 0.1;
      }));
    }
    const mask = disabledWeapon.locator('[style*="pointer-events: none"] > [style*="opacity: 0.5"]');
    assert.deepEqual(await mask.boundingBox(), await disabledWeapon.locator('img').boundingBox());
    const performedMiracle = hand.filter({has: page.locator('img[src*="/avalanche."]')});
    assert.deepEqual(await performedMiracle.evaluate(item => [item.style.left, item.style.top]), ['540px', '139.25px']);
    const longValue = performedMiracle.getByText('75%ATK8', {exact: true});
    const portraitValue = await longValue.evaluate(label => ({
      inset: label.style.left,
      width: label.style.width,
      lineHeight: label.style.lineHeight,
      fontSize: parseFloat(label.style.fontSize),
    }));
    assert.deepEqual([portraitValue.inset, portraitValue.width, portraitValue.lineHeight], ['2.5px', '95px', '35px']);
    assert.ok(portraitValue.fontSize < 31.25);
    const teamIcons = await battle.locator('.battle-team-icon').evaluateAll(elements => elements.map(icon => {
      const bounds = icon.getBoundingClientRect();
      const row = icon.parentElement.getBoundingClientRect();
      return {
        rowHeight: icon.parentElement.style.height,
        offset: bounds.y + bounds.height / 2 - (row.y + row.height / 2),
      };
    }));
    assert.equal(teamIcons.filter(icon => icon.rowHeight === '40px').length, 2);
    assert.ok(teamIcons.filter(icon => icon.rowHeight === '60px').length >= 2);
    assert.ok(teamIcons.every(icon => Math.abs(icon.offset) < 1));
    await page.setViewportSize({width: 732, height: 412});
    await page.waitForFunction(() => document.querySelector('.battle-hand-item')?.style.width === '80px');
    assert.deepEqual(await longValue.evaluate(label => [label.style.left, label.style.width]), ['2px', '76px']);
    await checkFlash('360px');
    const forgive = battle.getByText('Forgive', {exact: true});
    await forgive.waitFor();
    assert.deepEqual(await forgive.evaluate(label => {
      const {style} = label.parentElement;
      const boardHeight = parseFloat(label.parentElement.parentElement.style.height);
      return [style.left, style.top, style.height, boardHeight >= parseFloat(style.top) + parseFloat(style.height)];
    }), ['370px', '360px', '50px', true]);
    const battleName = page.locator('.mobile-battle-dock .mobile-footer-name');
    assert.equal(await battleName.isVisible(), false);
    await page.setViewportSize({width: 1180, height: 820});
    await battleName.filter({hasText: draft.slice(0, 9)}).waitFor();
    await page.setViewportSize({width: 412, height: 732});
    await battle.getByRole('button', {name: 'Back'}).tap();
    await abandon.tap();
    await cards.first().waitFor();
    trainingScenario = 'full-hand';
    await menu.getByRole('button', {name: /Training/}).tap();
    await menu.getByRole('button', {name: 'Start Battle'}).tap();
    await performedMiracle.waitFor();
    const guardian = battle.locator('img[src$="/guardians/large/mars.webp"]');
    assert.deepEqual(await guardian.evaluate(img => [img.style.left, img.style.top]), ['10px', '55px']);
    assert.equal(await hand.count(), 13);
    assert.deepEqual(await performedMiracle.evaluate(item => [item.style.left, item.style.top]), ['540px', '278.5px']);
    const rosterIcon = battle.locator('.battle-team-icon').last();
    const [fullHandBounds, rosterIconBounds] = await Promise.all([performedMiracle.boundingBox(), rosterIcon.boundingBox()]);
    assert.ok(fullHandBounds.y + fullHandBounds.height < rosterIconBounds.y);
    await battle.getByRole('button', {name: 'Back'}).tap();
    await abandon.tap();
    await cards.first().waitFor();
    await menu.getByRole('button', {name: 'Back'}).tap();
    await menu.getByRole('button', {name: 'Settings'}).tap();
    await menu.getByRole('button', {name: 'Delete Account'}).tap();
    const deletion = menu.getByRole('dialog', {name: 'Delete Account'});
    const [deleteResponse] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/auth') && response.request().method() === 'DELETE'),
      deletion.getByRole('button', {name: 'DELETE', exact: true}).tap(),
    ]);
    assert.ok(deleteResponse.ok());
    await deletion.waitFor({state: 'hidden'});
    assert.equal(await page.evaluate(() => localStorage.getItem('godfield.local.identity') === null), true);
    await menu.getByRole('button', {name: 'Back'}).tap();
    await genesis.tap();
    await cards.first().waitFor();
    trainingScenario = 'opening';
    await page.setViewportSize({width: 515, height: 597});
    await menu.getByRole('button', {name: /Training/}).tap();
    await menu.getByRole('button', {name: 'Start Battle'}).tap();
    await battle.locator('.battle-opening').waitFor();
    assert.equal(await page.locator('.web-client-canvas').evaluate(canvas => canvas.scrollTop), 0);
    assert.equal(await scroller.evaluate(element => element.scrollTop), 0);
    assert.equal(await hand.count(), 9);
    const empty = await hand.first().evaluate(slot => {
      const doors = [...slot.lastElementChild.children];
      return doors.map(door => [door.style.width, door.style.height, door.style.top]);
    });
    assert.deepEqual(empty, [['100px', '50px', '0px'], ['100px', '50px', '50px']]);
    await page.setViewportSize({width: 732, height: 412});
    await page.waitForFunction(() => {
      const slots = document.querySelectorAll('.mobile-landscape-battle .battle-hand-item');
      return slots.length === 9 && slots[0].style.height === '105px';
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('local client signs in and plays through HTTP snapshots', async () => {
  const { server, store } = await createServer({
    botInterval: 0,
  });
  await server.listen({
    port: 0,
    host: '127.0.0.1',
  });
  const base = `http://127.0.0.1:${server.server.address().port}`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', '--disable-crash-reporter', '--disable-breakpad'],
  });
  try {
    const context = await browser.newContext({
      locale: 'en-US',
      viewport: {
        width: 1200,
        height: 850,
      },
    });
    await context.addInitScript(() => {
      const timeout = window.setTimeout.bind(window);
      window.setTimeout = (callback, delay, ...args) =>
        timeout(callback, Math.min(Number(delay) || 0, 20), ...args);
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        if (frames[0]?.clipPath?.startsWith('inset(')) return animate.call(this, frames, options);
        return animate.call(
          this,
          frames,
          typeof options === 'number'
            ? 10
            : {
                ...options,
                duration: 10,
                delay: 0,
              },
        );
      };
    });
    const page = await context.newPage();
    const errors = [];
    const external = [];
    page.on('pageerror', (entry) => errors.push(String(entry)));
    page.on('request', (request) => {
      if (
        !request.url().startsWith(base) &&
        !request.url().startsWith('data:')
      ) {
        external.push(request.url());
      }
    });
    const diagnostic = await build({
      entryPoints: ['server/tests/browser-entry.ts'],
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
    });
    await page.route('**/main.dart.js', (route) =>
      route.fulfill({
        body: diagnostic.outputFiles[0].text,
        contentType: 'text/javascript',
      }),
    );
    await page.goto(base + '/?lang=en');
    const resizeDesktop = async (width, height) => {
      await page.setViewportSize({width, height});
      const scale = Math.min(1, (width - 16) / 1080, (height - 16) / 720);
      await page.waitForFunction(expectedScale => {
        const bounds = window.localServerTest.getApplication().domElement.getBoundingClientRect();
        return Math.abs(bounds.width - 1080 * expectedScale) < 1
          && Math.abs(bounds.height - 720 * expectedScale) < 1
          && bounds.left >= 0 && bounds.right <= innerWidth
          && bounds.top >= 0 && bounds.bottom <= innerHeight;
      }, scale);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    };
    await resizeDesktop(980, 600);
    await page.evaluate(() => window.localServerTest.getApplication().showCreditsPage(true));
    await page.locator('select:visible').waitFor();
    const settingsRows = await page.evaluate(() => {
      const credits = window.localServerTest.getApplication().dialog.domElement.lastElementChild;
      return Array.from(credits.children, row => [row.textContent, row.offsetTop, row.offsetHeight]);
    });
    for (let i = 1; i < settingsRows.length; i++) {
      const [, top, height] = settingsRows[i - 1];
      assert.ok(settingsRows[i][1] >= top + height, `Settings row ${i} overlaps its predecessor`);
    }
    await page.locator('.web-client-canvas a[href="/privacy"]').waitFor();
    await page.getByText('Delete Account', {exact: true})
      .locator('xpath=ancestor::div[contains(@style,"cursor: pointer")][1]').click();
    const confirmation = page.locator('.home-dialog-layer').getByText('DELETE', {exact: true});
    await confirmation.waitFor();
    await page.evaluate(() => window.localServerTest.getApplication().backButton.navigateBack());
    await confirmation.waitFor({state: 'hidden'});
    const setDesktopVolume = index => page.evaluate(i => {
      window.localServerTest.getApplication().volumeControl.volumeBars[i].domElement.click();
    }, index);
    await setDesktopVolume(6);
    await page.setViewportSize({width: 412, height: 732});
    const slider = page.getByRole('slider', {name: 'Volume'});
    await slider.waitFor();
    const mobileRows = page.locator('.mobile-settings-screen > :is(.mobile-settings-version, .mobile-settings-credit, .mobile-settings-author, .mobile-settings-privacy, .mobile-settings-delete)');
    assert.deepEqual(await mobileRows.allTextContents(), settingsRows.map(([text]) => text));
    assert.equal(await page.locator('.mobile-settings-privacy').getAttribute('href'), 'https://godfield.net/privacy');
    assert.equal(await slider.inputValue(), '70');
    await slider.press('ArrowLeft');
    assert.equal(await slider.inputValue(), '60');
    await resizeDesktop(740, 850);
    assert.equal(await page.evaluate(() => window.localServerTest.getApplication().volumeControl.volumeBars
      .filter(bar => getComputedStyle(bar.barWidget.domElement).opacity === '1').length), 6);
    await page.evaluate(() => window.localServerTest.getApplication().backButton.navigateBack());
    const desktopName = page.locator('.web-client-canvas input');
    assert.equal(await desktopName.evaluate(input => input.offsetWidth), 360);
    await desktopName.fill('Local');
    await page.setViewportSize({width: 412, height: 732});
    const mobileName = page.getByRole('textbox', {name: 'Prophet Name'});
    assert.equal(await mobileName.inputValue(), 'Local');
    await mobileName.fill('Local player');
    await resizeDesktop(740, 850);
    assert.equal(await desktopName.inputValue(), 'Local player');
    await desktopName.press('Enter');
    await page.getByText('Training', {exact: true}).waitFor();
    const desktopButton = text => page.getByText(text, {exact: true})
      .locator('xpath=ancestor::div[contains(@style,"cursor: pointer")][1]');
    store.set('rankings/duel', {records: [{userName: 'Ranking probe', rating: 56}]});
    let rankingRequests = 0;
    page.on('request', request => {
      if (new URL(request.url()).searchParams.get('path') === 'rankings/duel') rankingRequests++;
    });
    await desktopButton('Royal Duel').click();
    await page.getByText('1500', {exact: true}).waitFor();
    assert.equal(rankingRequests, 0);
    await desktopButton('Ranking').click();
    await page.getByText('Ranking probe', {exact: true}).waitFor();
    await desktopButton('Ranking').click();
    await page.setViewportSize({width: 412, height: 732});
    await page.getByRole('button', {name: 'Ranking'}).click();
    await page.locator('.mobile-duel-ranking').getByText('Ranking probe').waitFor();
    assert.equal(rankingRequests, 1);
    await page.getByRole('button', {name: 'Ranking'}).click();
    await page.getByRole('button', {name: 'Back'}).click();
    await resizeDesktop(740, 850);
    await page.evaluate(() => window.localServerTest.getApplication().setReferenceMenuVisible(true));
    await desktopButton('Phenomena').click();
    await page.setViewportSize({width: 412, height: 732});
    const bibleHeading = page.locator('.mobile-reference-heading');
    await bibleHeading.getByText('Phenomena', {exact: true}).waitFor();
    await bibleHeading.click();
    await page.getByRole('button', {name: 'Curses', exact: true}).click();
    await resizeDesktop(1250, 540);
    await page.locator('.reference-category-action[aria-current="true"]').getByText('Curses').waitFor();
    await page.getByText('When using artifacts to an enemy from Fog', {exact: false}).waitFor();
    await page.evaluate(() => window.localServerTest.getApplication().backButton.navigateBack());
    await page
      .getByText('Training', {
        exact: true,
      })
      .locator('xpath=ancestor::div[contains(@style,"cursor: pointer")][1]')
      .click();
    await resizeDesktop(960, 580);
    await desktopButton('2 trainees').click();
    await desktopButton('3').click();
    await page.setViewportSize({width: 412, height: 732});
    await page.getByRole('button', {name: '3 trainees'}).click();
    await page.getByRole('dialog', {name: 'Trainees'}).getByRole('button', {name: '2'}).click();
    await resizeDesktop(960, 580);
    await desktopButton('2 trainees').waitFor();
    await page
      .getByText('Start Battle', {
        exact: true,
      })
      .locator('xpath=ancestor::div[contains(@style,"cursor: pointer")][1]')
      .click();
    await page.waitForFunction(
      () => document.querySelectorAll('img[src*="/images/items/"]').length >= 9,
    );
    await resizeDesktop(1200, 850);
    const path = [...store.docs.keys()].find((player) =>
      player.startsWith('modes/training/rooms/'),
    );
    assert.ok(path);
    let room = store.get(path);
    assert.equal(room.game.players.length, 2);
    await page.waitForFunction(
      () =>
        !window.localServerTest.getApplication().dialog?.gamePage
          ?.turnController?.isProcessing,
    );
    const desktopBattle = await page.evaluate(() => {
      const {itemPanel, commandOverlay} = window.localServerTest.getApplication().dialog.gamePage;
      const item = itemPanel.items.find(item => item.itemModel !== null);
      return [item.getHeight(), item.clickControl.getHeight(), commandOverlay.getLeft()];
    });
    assert.deepEqual(desktopBattle, [100, 80, 0]);

    const activeTraining = () => page.evaluate(() => {
      const {dialog} = window.localServerTest.getApplication();
      return [dialog.roomId, dialog.gamePage.updateCount,
        dialog.gamePage.itemPanel.items.map(item => item.slotIndex)];
    });
    const trainingBeforeResize = await activeTraining();
    await page.evaluate(() => window.localServerTest.getApplication().backButton.navigateBack());
    const abandonButton = page.locator('.battle-abandon-action');
    await abandonButton.waitFor();
    for (const [width, height, portrait] of [
      [980, 700, false], [620, 648, true], [600, 648, true],
      [550, 500, false], [599, 648, true], [1200, 850, false],
    ]) {
      const mobile = width <= 620;
      if (mobile) await page.setViewportSize({width, height});
      else await resizeDesktop(width, height);
      await page.waitForFunction(({mobile, portrait, width, height}) => {
        const game = window.localServerTest.getApplication().dialog.gamePage;
        const expectedTileHeight = portrait ? 131.25 : mobile ? 105 : 100;
        const bounds = game.domElement.getBoundingClientRect();
        return game.mobileViewport === mobile && game.board.mobileLayout === portrait
          && game.itemPanel.items[0]?.getHeight() === expectedTileHeight
          && bounds.left >= -1 && bounds.right <= width + 1
          && bounds.top >= -1 && bounds.bottom <= height + 1
          && (!portrait || Math.abs(bounds.width - width) < 1);
      }, {mobile, portrait, width, height});
      const safe = await page.evaluate(async () => {
        const {effects} = window.localServerTest.getApplication().dialog.gamePage;
        const animation = effects.createCombatTextEffect('safe', {index: 0});
        const label = effects.domElement.lastElementChild.lastElementChild;
        const bounds = [label.textContent, label.style.fontSize, label.style.left, label.style.width];
        await animation;
        return bounds;
      });
      assert.deepEqual(safe, ['Safe', '80px', mobile ? '18px' : '10px', mobile ? '244px' : '260px']);
      if (mobile) {
        const redraw = await page.evaluate(async right => {
          const {effects} = window.localServerTest.getApplication().dialog.gamePage;
          const done = effects.createRedrawEffect({index: right ? 1 : 0});
          const panel = effects.domElement.lastElementChild;
          const label = panel.lastElementChild;
          const [animation] = panel.getAnimations();
          animation.pause();
          const clips = [0, 500, 1000, 1500].map(time => {
            animation.currentTime = time;
            return parseFloat(getComputedStyle(panel).clipPath.slice('inset('.length));
          });
          const result = {clips, duration: animation.effect.getTiming().duration, top: panel.offsetTop,
            left: panel.offsetLeft, width: label.offsetWidth, size: parseFloat(label.style.fontSize)};
          animation.finish();
          await done;
          return result;
        }, portrait);
        assert.equal(redraw.duration, 2000);
        assert.deepEqual([redraw.top, redraw.left, redraw.width], [105, portrait ? 370 : 30, 240]);
        assert.ok(redraw.size > 60 && redraw.size <= 80);
        assert.deepEqual(redraw.clips.map(Math.round), [50, 34, 0, 0]);
      }
      const notices = await page.evaluate(async () => {
        const {effects} = window.localServerTest.getApplication().dialog.gamePage;
        const holds = [];
        const hold = effects.animateAsync;
        effects.animateAsync = async ms => holds.push(ms);
        try {
          const hit = effects.createCombatOutcomeEffect('hit');
          const box = effects.domElement.lastElementChild;
          const panel = box.firstElementChild;
          const hitBounds = [box.offsetTop, panel.firstElementChild.style.borderTopWidth, panel.lastElementChild.offsetWidth];
          await hit;
          const confusion = effects.createConfusionEffect();
          const rings = effects.domElement.lastElementChild;
          const tops = rings.getAnimations()[0].effect.getKeyframes().map(frame => frame.top);
          const radius = rings.firstElementChild.style.borderTopLeftRadius;
          await confusion;
          await effects.createDeathEffect({index: 0});
          return {hitBounds, holds, tops, radius};
        } finally {
          effects.animateAsync = hold;
        }
      });
      assert.deepEqual(notices.hitBounds, mobile ? [60, '3px', 254] : [55, '2px', 260]);
      assert.deepEqual(notices.holds, mobile ? [750] : [500, 500]);
      assert.equal(notices.radius, mobile ? '20px' : '15px');
      if (mobile) assert.deepEqual(notices.tops, ['130px', '60px', '130px', '200px', '120px']);
      const damageLabels = await page.evaluate(async dark => {
        const {effects} = window.localServerTest.getApplication().dialog.gamePage;
        const animation = effects.createDamagePopup(42, dark, {index: 0});
        const panel = effects.domElement.lastElementChild.firstElementChild;
        const labels = Array.from(panel.children, label => {
          const style = getComputedStyle(label);
          const offsets = Array.from(style.textShadow.matchAll(/(-?[\d.]+)px (-?[\d.]+)px 0px/g),
            match => [Number(match[1]), Number(match[2])]);
          return {height: label.offsetHeight, size: parseFloat(style.fontSize), offsets};
        });
        await animation;
        return labels;
      }, portrait);
      assert.deepEqual(damageLabels.map(label => label.height), mobile ? [80, 50] : [120, 50]);
      for (const [index, {size, offsets}] of damageLabels.entries()) {
        const distance = mobile ? 2 * size / [60, 40][index] : 1;
        assert.equal(offsets.length, 8);
        for (const [x, y] of offsets) {
          assert.ok(Math.abs(Math.max(Math.abs(x), Math.abs(y)) - distance) < 0.001);
        }
      }
      assert.equal(await abandonButton.evaluate(button => button.style.width), mobile ? '500px' : '440px');
      assert.deepEqual(await activeTraining(), trainingBeforeResize);
    }
    await page.evaluate(() => window.localServerTest.getApplication().backButton.navigateBack());
    await abandonButton.waitFor({state: 'hidden'});

    // Drive the battle through real HTTP while the real client subscribes.
    for (let index = 0; index < 8 && !room.game.isOver; index++) {
      const battle = new Battle(structuredClone(room.game));
      let choice = battle.botCommand();
      const pendingAttack = battle.attack;
      const actor = battle.requirePlayer(
        pendingAttack
          ? pendingAttack.buyingItemModelId
            ? pendingAttack.playerId
            : pendingAttack.targetPlayerId
          : room.game.attackTurnPlayerId,
      );
      if (!choice) {
        if (pendingAttack) {
          choice = {
            player: actor,
            command: pendingAttack.buyingItemModelId
              ? {
                  bought: false,
                }
              : {},
          };
        } else {
          const weapon = actor.items.find(
            (itemSlot) =>
              getItemDefinition(itemSlot.modelId)?.category.key === 'weapons',
          );
          choice = {
            player: actor,
            command: weapon
              ? {
                  itemIds: [weapon.id],
                  targetPlayerId: room.game.players.find(
                    (player) => player.id !== actor.id,
                  ).id,
                }
              : {},
          };
        }
      }
      if (choice.player.isBot) {
        const player = room.game.players.find(
          (candidatePlayer) => candidatePlayer.id === choice.player.id,
        );
        player.userId = 'browser-bot';
        const commandBattle = new Battle(room.game);
        commandBattle.submit('browser-bot', choice.command);
        delete player.userId;
        store.set(path, room);
      } else {
        const [response] = await Promise.all([
          page.waitForResponse((response) =>
            response.url().endsWith('/api/functions/submit-command'),
          ),
          page.evaluate(async (command) => {
            const page = window.localServerTest.getApplication().dialog.gamePage;
            const rules = page.commandRules;
            if (command.bought !== undefined) {
              await rules.submitCommand(command.bought);
              return;
            }
            for (const id of command.itemIds ?? []) {
              rules.selectExchangeItem(page.itemPanel.getItemAtSlot(id));
            }
            if (command.targetPlayerId !== undefined) {
              rules.resolveActiveTarget(
                page.playerRoster.requirePlayer(command.targetPlayerId),
              );
            }
            await window.localServerTest.submitItemActionCommand(rules)();
          }, choice.command),
        ]);
        assert.equal(response.status(), 200, await response.text());
      }
      room = store.get(path);
      await page.waitForFunction(
        (update) => {
          const page =
            window.localServerTest.getApplication().dialog?.gamePage;
          return (
            window.localServerTest.errors.length > 0 ||
            (page?.updateCount >= update &&
              !page.turnController?.isProcessing)
          );
        },
        room.game.updateCount,
      );
      assert.deepEqual(
        await page.evaluate(() => window.localServerTest.errors),
        [],
      );
    }
    await page.waitForFunction(
      (expected) =>
        window.localServerTest.getApplication().dialog?.gamePage
          ?.tiebreakBadge?.currentCount === expected,
      room.game.gf,
    );
    assert.equal(
      await page.evaluate(
        () =>
          window.localServerTest.getApplication().dialog.gamePage.tiebreakBadge
            .currentCount,
      ),
      room.game.gf,
    );
    assert.ok(room.game.updateCount > 3);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, [], 'All game assets should be served locally');
    await page.screenshot({
      path: '/tmp/godfield-local-battle.png',
    });
    await page.setViewportSize({width: 980, height: 700});
    if (!room.game.isOver) {
      room.game.isOver = true;
      room.game.updateCount++;
      room.game.events = [{action: 'endGame'}];
      store.set(path, room);
    }
    const finish = page.getByText('Finish Battle', {exact: true});
    await finish.waitFor();
    assert.deepEqual(await page.evaluate(() => {
      const {resetButton} = window.localServerTest.getApplication().dialog.gamePage;
      return [resetButton.getLeft(), resetButton.getTop()];
    }), [100, 340]);
    console.log(
      'Local browser: sign-in, training lobby, battle snapshots and 8 HTTP turns passed.',
    );
  } finally {
    await browser.close();
    await server.close();
  }
});
test('a second browser subscribes to Hidden Melee before joining, like the official client', async () => {
  const { server, store, rooms } = await createServer({
    botInterval: 0,
  });
  await server.listen({
    port: 0,
    host: '127.0.0.1',
  });
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
      headless: true,
      args: ['--no-sandbox', '--disable-crash-reporter', '--disable-breakpad'],
    });
    const base = `http://127.0.0.1:${server.server.address().port}`;
    const owner = await browser.newContext({
      locale: 'en-US',
    });
    const visitor = await browser.newContext({
      locale: 'en-US',
    });
    const ownerPage = await owner.newPage();
    const visitorPage = await visitor.newPage();
    const errors = [];
    const visitorFlow = [];
    for (const page of [ownerPage, visitorPage]) {
      page.on('pageerror', (error) => errors.push(String(error)));
    }
    visitorPage.on('request', (request) => {
      const url = new URL(request.url());
      if (
        url.pathname === '/api/functions/join-room' ||
        url.pathname === '/api/watch'
      ) {
        visitorFlow.push(url.pathname);
      }
    });
    const click = async (page, text) =>
      page
        .getByText(text, {
          exact: true,
        })
        .locator('xpath=ancestor::div[contains(@style,"cursor: pointer")][1]')
        .click();
    async function openLobby(page, name) {
      await page.goto(base + '/?lang=en');
      await page.locator('input').fill(name);
      await page.locator('input').press('Enter');
      await click(page, 'Hidden Melee');
      await page.locator('input').fill('localjoin');
      const watch = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === '/api/watch' &&
          new URL(response.url()).searchParams
            .get('path')
            ?.match(/^modes\/private\/rooms\/[^/]+$/),
      );
      await page.locator('input').press('Enter');
      assert.equal((await watch).status(), 200);
    }
    await openLobby(ownerPage, 'Lobby owner');
    await openLobby(visitorPage, 'Lobby visitor');
    await visitorPage
      .getByText('Lobby owner', {
        exact: true,
      })
      .waitFor();
    await ownerPage
      .getByText('Lobby visitor', {
        exact: true,
      })
      .waitFor();
    const path = [...store.docs.keys()].find((path) =>
      /^modes\/private\/rooms\/[^/]+$/.test(path),
    );
    const room = store.get(path);
    assert.deepEqual(
      room.users.map((user) => user.name),
      ['Lobby owner', 'Lobby visitor'],
    );
    assert.ok(visitorFlow.indexOf('/api/functions/join-room') >= 0);
    assert.ok(
      visitorFlow.indexOf('/api/watch') <
        visitorFlow.indexOf('/api/functions/join-room'),
    );
    const desktopChat = ownerPage.locator('.web-client-canvas input');
    await desktopChat.fill('Desktop draft');
    await ownerPage.setViewportSize({width: 412, height: 732});
    await ownerPage.getByRole('button', {name: 'Oracle', exact: true}).click();
    const mobileChat = ownerPage.getByRole('textbox', {name: 'Oracle to All'});
    assert.equal(await mobileChat.inputValue(), 'Desktop draft');
    await mobileChat.fill('Edited on mobile');
    await ownerPage.setViewportSize({width: 1280, height: 720});
    assert.equal(await desktopChat.inputValue(), 'Edited on mobile');
    await desktopChat.fill('   ');
    await desktopChat.press('Enter');
    await ownerPage.setViewportSize({width: 412, height: 732});
    assert.equal(await mobileChat.inputValue(), '   ');
    await mobileChat.fill('Shared draft');
    await ownerPage.setViewportSize({width: 1280, height: 720});
    // Retry while the initial history window blocks new messages.
    for (let attempt = 0; attempt < 6 && await desktopChat.inputValue(); attempt++) {
      await desktopChat.press('Enter');
      if (await desktopChat.inputValue()) await ownerPage.waitForTimeout(500);
    }
    assert.equal(await desktopChat.inputValue(), '');
    await ownerPage.setViewportSize({width: 412, height: 732});
    assert.equal(await mobileChat.inputValue(), '');
    await ownerPage.setViewportSize({width: 1280, height: 720});
    assert.equal(await desktopChat.inputValue(), '');
    // Reconnecting an existing member must also work once the room is locked.
    rooms.invoke('set-room-locked', room.users[0].id, {
      mode: 'private',
      roomId: path.split('/')[3],
      isLocked: true,
    });
    visitorFlow.length = 0;
    await openLobby(visitorPage, 'Lobby visitor');
    assert.ok(!visitorFlow.includes('/api/functions/join-room'));
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('mobile viewport blocks pull-to-refresh and preserves panel scrolling and zoom', async () => {
  const {server} = await createServer({botInterval: 0});
  await server.listen({port: 0, host: '127.0.0.1'});
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
      args: ['--no-sandbox'],
    });
    const page = await browser.newPage({viewport: {width: 412, height: 732}, isMobile: true, hasTouch: true});
    await page.addInitScript(() => {
      // Exercise the iOS fallback in browsers that honor the CSS rule alone.
      const supports = CSS.supports.bind(CSS);
      CSS.supports = (...args) => args[0] === '-webkit-touch-callout' || supports(...args);
    });
    await page.goto(`http://localhost:${server.server.address().port}/?lang=en`);
    await page.locator('.mobile-main-menu:not([hidden])').waitFor();
    const result = await page.evaluate(() => {
      const panel = document.createElement('div');
      panel.style.cssText = 'height:100px; overflow-y:auto';
      panel.innerHTML = '<div style="height:300px"></div>';
      document.body.append(panel);
      function dispatch(type, touches) {
        const event = new Event(type, {bubbles: true, cancelable: true});
        Object.defineProperty(event, 'touches', {value: touches});
        return panel.firstChild.dispatchEvent(event);
      }
      function drag(x, y, pinch = false) {
        const fingers = pinch ? [{clientX: 100, clientY: 100}] : [];
        dispatch('touchstart', [{clientX: 0, clientY: 0}, ...fingers]);
        return dispatch('touchmove', [{clientX: x, clientY: y}, ...fingers]);
      }
      const allowed = [drag(0, 40), drag(0, -40), drag(40, 5), drag(0, 40, true)];
      panel.scrollTop = 50;
      allowed.push(drag(0, 40));
      return {allowed, root: getComputedStyle(document.documentElement).overscrollBehaviorY};
    });
    assert.deepEqual(result, {allowed: [false, true, true, true, true], root: 'none'});
  } finally {
    await browser?.close();
    await server.close();
  }
});
