/** What a player can count on, apart from how a page looks: typing, going back, drags and holds, and what survives a turned phone. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {itemCatalog} from '../../server/engine.ts';
import {becomes, desktop, enterRoom, open, person, phone, press, put, rest, seen, slot, visit} from './helpers.mjs';

const sideways = {width: 732, height: 412};
const near = (actual, expected, text) => assert.ok(Math.abs(actual - expected) < 1, `${text ?? 'value'}: ${actual}, expected ${expected}`);
const button = (page, name, options) => page.getByRole('button', {name, ...options}).filter({visible: true});
const back = page => press(page, 'Back');
const box = locator => locator.boundingBox();
const countClicks = page => page.evaluate(() => {
  const {play} = HTMLMediaElement.prototype;
  window.clicks = 0;
  HTMLMediaElement.prototype.play = function () { if (this.src.endsWith('/click.mp3')) window.clicks++; return play.call(this); };
});
/** The visible part shrinks and moves, as it does above a keyboard. */
const keyboard = (page, height, offsetTop) => page.evaluate(([height, offsetTop]) => {
  for (const [name, value] of Object.entries({height, offsetTop})) {
    if (value === undefined) Reflect.deleteProperty(visualViewport, name);
    else Object.defineProperty(visualViewport, name, {configurable: true, value});
  }
  visualViewport.dispatchEvent(new Event('resize'));
  visualViewport.dispatchEvent(new Event('scroll'));
}, [height, offsetTop]);
/** A message is refused while the history of the room is still loading. */
const send = async (page, input) => {
  for (let attempt = 0; attempt < 8 && await input.isVisible() && await input.inputValue(); attempt++) {
    await input.press('Enter');
    if (await input.isVisible() && await input.inputValue()) await page.waitForTimeout(500);
  }
};
const touch = async page => {
  const session = await page.context().newCDPSession(page);
  return (type, x, y) => session.send('Input.dispatchTouchEvent', {type, touchPoints: x === undefined ? [] : [{x, y}]});
};

const checks = {
  'the game can be installed': async t => {
    const {page} = await open(t, phone);
    const session = await page.context().newCDPSession(page);
    const {url, data, errors} = await session.send('Page.getAppManifest');
    assert.equal(url, new URL('/manifest.webmanifest', page.url()).href);
    assert.deepEqual(errors, []);
    const manifest = JSON.parse(data), touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    const sizes = await page.evaluate(paths => Promise.all(paths.map(async path => {
      const {width, height} = await createImageBitmap(await (await fetch(path)).blob());
      return `${width}x${height}`;
    })), [...manifest.icons.map(icon => icon.src), touchIcon]);
    assert.deepEqual(sizes, ['192x192', '512x512', '180x180']);
    assert.equal(await page.locator('meta[name="apple-mobile-web-app-capable"]').getAttribute('content'), 'yes');
  },

  'a name survives a turned phone and other windows': async t => {
    const {page} = await open(t, phone);
    await back(page);
    const name = page.getByRole('textbox', {name: 'Prophet Name'});
    await name.fill('Keyboard draft');
    await name.evaluate(input => input.setSelectionRange(9, 14));
    await page.keyboard.insertText('予言者');
    assert.equal(await name.inputValue(), 'Keyboard 予言者');
    const before = await box(name);
    await keyboard(page, 420, 16);
    assert.deepEqual(await box(name), before, 'the page stays behind the keyboard');
    await keyboard(page);
    await name.fill('Local player');
    for (const size of [sideways, {width: 820, height: 1180}, phone]) {
      await page.setViewportSize({width: size.width, height: size.height});
      assert.equal(await name.inputValue(), 'Local player');
    }
  },

  'Back closes what is open, with one click': async t => {
    const {page} = await open(t, phone);
    await countClicks(page);
    for (const dismiss of [() => back(page), () => page.keyboard.press('Escape')]) {
      await press(page, /Hidden Melee/);
      const dialog = page.getByRole('dialog', {name: 'Room Password'});
      await dialog.waitFor();
      const before = await page.evaluate(() => window.clicks);
      await dismiss();
      await dialog.waitFor({state: 'hidden'});
      assert.equal(await page.evaluate(() => window.clicks), before + 1);
    }
    await press(page, 'Bible');
    await button(page, 'Curses').waitFor();
    await page.keyboard.press('Escape');
    await button(page, /Training/).waitFor();
  },

  'a password has at most twenty characters as a player counts them': async t => {
    const {page} = await open(t, phone);
    await press(page, /Hidden Melee/);
    const input = page.getByRole('dialog').getByRole('textbox'), full = '123456789012345678e\u0301🧑‍🚀';
    await input.fill(full + 'x');
    assert.equal(await input.inputValue(), full);
    await input.press('Home');
    await page.keyboard.insertText('x');
    assert.equal(await input.inputValue(), full);
    await input.fill('   ');
    await input.press('Enter');
    assert.equal(await input.inputValue(), '');
  },

  'the Bible keeps its place': async t => {
    const {page} = await open(t, {...phone, height: 480});
    await press(page, 'Bible');
    const index = page.locator('.bible-index');
    const scrolled = await index.evaluate(index => { index.scrollTop = index.scrollHeight; return index.scrollTop; });
    assert.ok(scrolled > 0);
    await press(page, 'Phenomena');
    await page.locator('.bible-heading button').click();
    assert.equal(await index.evaluate(index => index.scrollTop), scrolled);
    // The same page stays open in another window.
    await press(page, 'Guardians');
    await page.setViewportSize(sideways);
    await button(page, 'Guardians').and(page.locator('[aria-current="true"]')).waitFor();
    await button(page, 'Fire Whisper').click();
    await page.locator('.bible-rate').getByText('30%').waitFor();
    await page.setViewportSize({width: 412, height: 732});
    await page.locator('.bible-heading').getByRole('button', {name: 'Guardians'}).waitFor();
    await page.locator('.bible-rate').getByText('30%', {exact: true}).waitFor();
  },

  'phones write like the Android app, the desktop like the website': async t => {
    const seen = await Promise.all([desktop, phone, sideways].map(async window => {
      const {page} = await open(t, {touch: window !== desktop, ...window}), found = {};
      const read = async selectors => {
        for (const selector of selectors) found[selector] = await page.locator(selector).first().evaluate(text => {
          // Before it shrinks to its box, whose width depends on the arrangement.
          text.style.fontSize = '';
          const {fontFamily, fontSize, fontWeight} = getComputedStyle(text);
          return [fontFamily, fontSize, fontWeight].join(' ');
        });
      };
      await read(['.mode-name', '.mode-players', '.mode-about']);
      await press(page, 'Bible');
      await press(page, 'Curses');
      await read(['.bubble-title', '.bubble-text']);
      await page.goto(page.url());
      await read(['.text-caption', '.text-field input', '.text-submit']);
      return found;
    }));
    assert.equal(seen[0]['.text-caption'], 'Meiryo, system-ui, sans-serif 25px 700');
    const app = 'Roboto, system-ui, sans-serif', upright = {
      '.mode-name': `${app} 70px 700`, '.mode-players': `${app} 35px 400`, '.mode-about': `${app} 30px 400`, '.bubble-title': `${app} 24px 700`,
      '.bubble-text': `${app} 18px 400`, '.text-caption': `${app} 30px 400`, '.text-field input': `${app} 50px 400`, '.text-submit': `${app} 90px 700`,
    };
    assert.deepEqual(seen.slice(1), [upright, {...upright, '.mode-about': `${app} 34px 400`}]);
  },

  'a button that cannot be used is dark up to its edge, once': async t => {
    const app = await open(t, desktop), {page} = app;
    await enterRoom(app, 'private');
    const shade = selector => page.locator(selector).first().evaluate(button => {
      const {top, left, backgroundColor} = getComputedStyle(button, '::before');
      return [button.disabled, top, left, backgroundColor, getComputedStyle(button).filter];
    });
    assert.deepEqual(await shade('.lobby-start'), [true, '-4px', '-4px', 'rgba(0, 0, 0, 0.5)', 'none']);
    await page.locator('.team-button').first().evaluate(button => { button.disabled = true; });
    assert.deepEqual(await shade('.team-button'), [true, '-1px', '-1px', 'rgba(0, 0, 0, 0.5)', 'none']);
  },

  'every mouse button presses a card alike, until the pointer leaves it': async t => {
    // As in the original. `:active` would end with a move of the right button and return after a drag of the others.
    const app = await open(t, desktop), {page} = app, path = await enterRoom(app, 'training');
    put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: [slot(1, 14), slot(2, 15)]}), person(2, 'Mia')]});
    await page.locator('.command-button').waitFor();
    await countClicks(page);
    await page.evaluate(() => { window.menus = []; window.addEventListener('contextmenu', event => window.menus.push(event.defaultPrevented)); });
    // Both can be chosen, alone or after the other.
    const cards = [button(page, 'Saw Boom Boom'), button(page, 'Boomerang')], [sword, other] = await Promise.all(cards.map(box));
    const tints = () => Promise.all(cards.map(card => card.evaluate(card =>
      ({'rgba(255, 255, 255, 0.25)': 'light', 'rgba(0, 0, 0, 0.25)': 'dark', 'rgba(0, 0, 0, 0)': ''})[getComputedStyle(card, '::before').backgroundColor])));
    const over = (card, x = 20) => page.mouse.move(card.x + x, card.y + 20);
    for (const mouseButton of ['left', 'right', 'middle']) {
      const down = () => page.mouse.down({button: mouseButton}), up = () => page.mouse.up({button: mouseButton}), seen = [];
      for (const step of [() => over(sword), down, () => over(sword, 25), () => over(other), () => over(sword), up, down, up, () => page.mouse.move(sword.x, sword.y - 60)]) {
        await step();
        seen.push(await tints());
      }
      assert.deepEqual(seen, [['light', ''], ['dark', ''], ['dark', ''], ['', 'light'], ['light', ''], ['light', ''], ['dark', ''], ['light', ''], ['', '']], mouseButton);
      // The other buttons only look and point.
      if (mouseButton === 'left') continue;
      const clicks = await page.evaluate(() => window.clicks);
      await over(sword);
      await down();
      await over(other);
      await page.locator('.battle-preview', {hasText: 'Boomerang'}).waitFor();
      await up();
      await over(sword);
      await down();
      await up();
      assert.equal(await page.evaluate(() => window.clicks), clicks, mouseButton);
      assert.equal(await cards[0].getAttribute('aria-pressed'), 'false', mouseButton);
    }
    const menus = await page.evaluate(() => window.menus);
    assert.ok(menus.length && menus.every(Boolean), 'no menu of the browser');
    // A key does not darken.
    await over(sword);
    await cards[0].focus();
    await page.keyboard.down('Space');
    assert.deepEqual(await tints(), ['light', '']);
    await page.keyboard.up('Space');
  },

  'the notes of the Bible stay as large as their lines on a sideways phone': async t => {
    const {page} = await open(t, {...sideways, touch: true});
    await press(page, 'Bible');
    await press(page, 'Elements');
    assert.deepEqual(await page.locator('.bible-note .fit-block').evaluateAll(notes => notes.map(note => getComputedStyle(note).fontSize)), ['24px', '25px']);
  },

  'a swipe over a list leaves no ink': async t => {
    const {page} = await open(t, phone);
    await press(page, 'Bible');
    await press(page, 'Weapons');
    const card = button(page, 'Bronze Club');
    assert.deepEqual(await card.evaluate(card => {
      const sample = (type, clientY) => card.dispatchEvent(new PointerEvent(type, {pointerType: 'touch', isPrimary: true, pointerId: 123, bubbles: true, clientY}));
      sample('pointerdown', 20);
      const immediate = !!card.querySelector('.ink');
      sample('pointermove', 11);
      sample('pointerup', 20);
      return [immediate, !!card.querySelector('.ink')];
    }), [false, false]);
    await card.tap();
    await page.locator('.bible-rate').getByText('3/500', {exact: true}).waitFor();
  },

  'the volume follows taps and sideways drags': async t => {
    const {page} = await open(t, phone);
    await back(page);
    await press(page, 'Settings');
    const slider = page.getByRole('slider', {name: 'Volume'}), field = page.locator('.volume-slider');
    const bounds = await box(field), value = () => slider.inputValue();
    assert.deepEqual([bounds.width, bounds.height], [192, 48]);
    for (let step = 0; step <= 10; step++) {
      await Promise.all([field.and(page.locator('.show-value')).waitFor(), field.tap({position: {x: 26 + 14 * step, y: 24}})]);
      assert.equal(await value(), String(10 * step));
    }
    await field.and(page.locator('.show-value')).waitFor({state: 'hidden'});
    await slider.press('ArrowLeft');
    assert.equal(await value(), '90');
    const finger = await touch(page);
    // Together, because a finger that rests for a moment takes hold of the slider.
    await Promise.all([finger('touchStart', bounds.x + 24, bounds.y + 24), finger('touchMove', bounds.x + 24, bounds.y + 78)]);
    await finger('touchEnd');
    assert.equal(await value(), '90', 'a swipe up or down belongs to the page');
    await finger('touchStart', bounds.x + 24, bounds.y + 24);
    await finger('touchMove', bounds.x + 96, bounds.y + 24);
    await finger('touchEnd');
    assert.equal(await value(), '50');
  },

  'a new language opens in Settings again': async t => {
    const {page} = await open(t, phone);
    await back(page);
    await press(page, 'Settings');
    await button(page, 'Language').click();
    assert.equal(await page.getByRole('dialog').getByRole('button').count(), 10);
    await Promise.all([page.waitForEvent('load'), button(page, '日本語').click()]);
    await button(page, '言語').waitFor();
    assert.equal(new URL(page.url()).search, '');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.godfield).language), 'ja');
  },

  'the credits are a page behind Settings': async t => {
    for (const size of [phone, desktop]) {
      const {page} = await open(t, size);
      await back(page);
      await page.locator('.to-settings').click();
      assert.equal(await page.getByText('Guuji').count(), 0);
      await press(page, 'Credits');
      await page.getByText('Guuji', {exact: true}).waitFor();
      assert.equal(await page.locator('.credit').count(), 11);
      await back(page);
      await button(page, 'Credits').waitFor();
    }
  },

  'an account can be deleted': async t => {
    const {page} = await open(t, phone);
    await back(page);
    await press(page, 'Settings');
    await press(page, 'Delete Account');
    const [response] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/auth') && response.request().method() === 'DELETE'),
      page.getByRole('dialog').getByRole('button', {name: 'DELETE', exact: true}).click(),
    ]);
    assert.ok(response.ok());
    await page.getByRole('dialog').waitFor({state: 'hidden'});
    assert.equal(await page.evaluate(() => localStorage.getItem('godfield.local.identity')), null);
    await back(page);
    await press(page, 'Genesis');
    await button(page, /Training/).waitFor();
  },

  'a held button shows ink, and a drag is no press': async t => {
    const app = await open(t, phone), {page} = app;
    await enterRoom(app, 'training');
    const trainees = button(page, '2 trainees'), bounds = await box(trainees), ink = trainees.locator('.ink'), picker = page.getByRole('dialog', {name: 'Trainees'});
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2, finger = await touch(page);
    await finger('touchStart', x, y);
    assert.deepEqual(await ink.evaluate(ink => ink.getAnimations({subtree: true}).map(animation => animation.effect.getTiming().duration).sort()), [200, 617, 617]);
    await finger('touchCancel');
    await ink.waitFor({state: 'detached'});
    assert.equal(await picker.count(), 0);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 9, y);
    await page.mouse.move(x, y);
    await page.mouse.up();
    assert.equal(await picker.count(), 0);
    await finger('touchStart', x, y);
    await finger('touchMove', x + 8, y);
    await finger('touchEnd');
    await picker.waitFor();
    // A drag on the dark part does not close it either, but a tap does.
    await page.mouse.move(10, 170);
    await page.mouse.down();
    await page.mouse.move(10, 200);
    await page.mouse.up();
    assert.equal(await picker.isVisible(), true);
    await press(page, 'Bible');
    await picker.waitFor({state: 'hidden'});
    await back(page);
    await picker.waitFor();
    await page.touchscreen.tap(10, 170);
    await picker.waitFor({state: 'hidden'});
    await trainees.click();
    await picker.getByRole('button', {name: '3'}).click();
    await page.setViewportSize(sideways);
    await button(page, '3 trainees').waitFor();
  },

  'one thing at a time in a Hidden Melee': async t => {
    const app = await open(t, phone), {page} = app;
    await enterRoom(app, 'private');
    const picker = page.getByRole('dialog', {name: 'Apocalypse'}), sheet = page.locator('.user-sheet'), log = page.locator('.chat-log');
    const composer = page.getByRole('textbox', {name: 'Oracle to All'});
    await press(page, /Apocalypse/);
    await picker.waitFor();
    await press(page, '1 prophets');
    await sheet.waitFor();
    assert.equal(await picker.count(), 0);
    await press(page, /Apocalypse/);
    await picker.waitFor();
    assert.equal(await sheet.count(), 0);
    await press(page, 'Oracle Log');
    await log.waitFor();
    assert.equal(await picker.count(), 0);
    await back(page);
    await log.waitFor({state: 'detached'});
    await press(page, 'Oracle');
    await composer.fill('A draft');
    await press(page, 'Close');
    await press(page, 'Oracle');
    assert.equal(await composer.inputValue(), '', 'Close throws the draft away');
    await composer.fill('Kept');
    await back(page);
    await press(page, 'Oracle');
    assert.equal(await composer.inputValue(), 'Kept', 'Back keeps it');
    await press(page, 'Close');
    // The lock is a switch: its dialog stays, and shows what the room says.
    await press(page, '1 prophets');
    await sheet.getByRole('button', {name: 'Block new users'}).click();
    const lock = page.getByRole('dialog', {name: 'Block new users'}).getByRole('button');
    await lock.click();
    await lock.and(page.locator('[aria-pressed="true"]')).waitFor();
    await page.touchscreen.tap(206, 120);
    await sheet.locator('[aria-label="Block new users"][aria-pressed="true"]').waitFor();
    await back(page);
    await sheet.waitFor({state: 'detached'});
    await button(page, 'Start Battle').waitFor();
  },

  'only what one writes rises above the keyboard': async t => {
    const app = await open(t, phone), {page} = app;
    await enterRoom(app, 'private');
    await press(page, 'Oracle');
    const input = page.getByRole('textbox', {name: 'Oracle to All'}), start = button(page, 'Start Battle');
    assert.deepEqual(await input.evaluate(input => [input.maxLength, input.enterKeyHint]), [50, 'send']);
    const before = await Promise.all([box(start), box(input)]);
    await keyboard(page, 420, 16);
    assert.deepEqual(await box(start), before[0]);
    const {y, height} = await box(input);
    near(y + height, 420 + 16 - 4);
    await keyboard(page);
    assert.deepEqual(await Promise.all([box(start), box(input)]), before);
    await input.fill('Rises');
    await send(page, input);
    const crossing = page.locator('.chat-crossing').filter({hasText: 'Rises'});
    await crossing.waitFor({state: 'attached'});
    const path = await crossing.evaluate(element => {
      const [animation] = element.getAnimations(), {duration} = animation.effect.getTiming();
      const at = time => { animation.currentTime = time; return element.getBoundingClientRect().top; };
      animation.pause();
      return {duration, start: at(0), middle: at(duration / 2)};
    });
    assert.equal(path.duration, 12_000);
    near(path.start, 732 - 56);
    near(path.middle, (732 - 100 * 412 / 660) / 2);
  },

  'people see each other, and a team keeps its secrets': async t => {
    const app = await open(t, phone), {page} = app;
    await enterRoom(app, 'private');
    const others = [];
    for (const [name, team] of [['Friend', 'team1'], ['Stranger', 'team2']]) {
      const other = await visit(t, phone, app, {name});
      const flow = [];
      other.page.on('request', request => { const {pathname, searchParams} = new URL(request.url()); if (pathname.endsWith('/join-room') || searchParams.get('path')?.startsWith('modes/private/rooms/')) flow.push(pathname.split('/').pop()); });
      await press(other.page, /Hidden Melee/);
      await press(other.page, 'Chant');
      await button(other.page, team).click();
      assert.deepEqual(flow.slice(0, 2), ['watch', 'join-room'], 'one looks before one joins');
      others.push(other.page);
    }
    await button(page, 'team1').click();
    await page.locator('.lobby-entry').filter({hasText: 'Stranger'}).waitFor();
    await press(page, 'Start Battle');
    for (const one of [page, ...others]) await one.locator('.hand-card').first().waitFor();
    // Every page ignores messages to its team at first, since they could be old ones.
    await page.waitForTimeout(2_000);
    const toTeam = button(page, 'Oracle to Team');
    await press(page, 'Oracle');
    await toTeam.click();
    const input = page.locator('.chat-composer input');
    await input.fill('Between us');
    await send(page, input);
    await press(page, 'Oracle');
    if (await toTeam.getAttribute('aria-pressed') === 'true') await toTeam.click();
    await input.fill('Hello all');
    await send(page, input);
    for (const [one, sees] of [[others[0], true], [others[1], false]]) {
      await press(one, 'Oracle Log');
      await one.locator('.chat-log').getByText('Hello all').waitFor();
      assert.equal(await one.locator('.chat-log').getByText('Between us').count(), sees ? 1 : 0);
    }
  },

  'a draft goes along between the interfaces of a window': async t => {
    const app = await open(t, desktop), {page} = app;
    await enterRoom(app, 'private');
    const chat = page.locator('.chat-input, .chat-composer input').filter({visible: true});
    await chat.fill('   ');
    await chat.press('Enter');
    assert.equal(await chat.inputValue(), '   ', 'nothing to say is not sent');
    await chat.fill('Shared');
    await page.setViewportSize({width: 900, height: 600});
    assert.equal(await chat.inputValue(), 'Shared');
    await send(page, chat);
    assert.equal(await chat.inputValue(), '');
  },

  'a locked room lets its people back in': async t => {
    const app = await open(t, phone), {page} = app, path = await enterRoom(app, 'private');
    app.rooms.invoke('set-room-locked', app.store.get(path).users[0].id, {mode: 'private', roomId: path.split('/')[3], isLocked: true});
    await page.reload();
    await page.locator('input:visible').first().press('Enter');
    await press(page, /Hidden Melee/);
    await press(page, 'Chant');
    await button(page, 'Start Battle').waitFor();
  },

  'the ranking is asked for once, and only when it is opened': async t => {
    const app = await open(t, phone), {page, store} = app;
    store.set('rankings/duel', {records: [
      {userName: 'First', rating: 56}, {userName: 'A Name That Fills The Available Space', rating: 56}, {userName: 'No score'}, {rating: 0},
      ...Array.from({length: 40}, (_, index) => ({userName: `Prophet ${index}`, rating: -index - 1})),
    ]});
    let requests = 0;
    page.on('request', request => { if (new URL(request.url()).searchParams.get('path') === 'rankings/duel') requests++; });
    await press(page, /Royal Duel/);
    await page.getByText('1500', {exact: true}).waitFor();
    assert.equal(requests, 0);
    await press(page, 'Ranking');
    const rows = page.locator('.ranking-row');
    await rows.first().waitFor();
    const texts = index => rows.nth(index).locator('span').allTextContents();
    assert.deepEqual(await texts(1), ['1', 'A Name That Fills The Available Space', '1556']);
    assert.deepEqual([await texts(2), await texts(3)], [['3', 'No score', '1500'], ['3', '', '1500']]);
    for (const {x, right} of await rows.nth(1).locator('span').evaluateAll(cells => cells.map(cell => { const {x, right} = cell.getBoundingClientRect(); return {x, right}; }))) assert.ok(x >= 0 && right <= 412);
    await page.setViewportSize(sideways);
    await rows.first().waitFor();
    await page.keyboard.press('Escape');
    await rows.first().waitFor({state: 'detached'});
    await press(page, 'Ranking');
    await rows.first().waitFor();
    assert.equal(requests, 1);
  },

  'a search for opponents ends with Back or after ten seconds': async t => {
    const {page} = await open(t, phone);
    await press(page, /Royal Duel/);
    const matching = page.getByRole('progressbar', {name: 'Royal Duel'}), left = () => page.waitForResponse(response => response.url().endsWith('/leave-room'));
    await press(page, 'Fight');
    await matching.waitFor();
    assert.equal((await Promise.all([left(), back(page)]))[0].status(), 200);
    await page.evaluate(() => { const {setTimeout} = window; window.setTimeout = (action, ms, ...rest) => setTimeout(action, ms === 10_000 ? 500 : ms, ...rest); });
    const [answer] = await Promise.all([left(), press(page, 'Fight')]);
    assert.equal(answer.status(), 200);
    await button(page, 'Fight').waitFor();
  },

  'whoever goes back while a room opens stays out of it': async t => {
    const app = await open(t, desktop), {page} = app;
    let answer;
    await page.route('**/create-room', async route => { await new Promise(resolve => { answer = resolve; }); await route.continue(); });
    await press(page, /Training/);
    await becomes(() => !!answer, true);
    await back(page);
    await page.locator('.mode-card').first().waitFor({state: 'detached'});
    const left = page.waitForResponse(response => response.url().endsWith('/leave-room'));
    answer();
    assert.equal((await left).status(), 200);
    assert.equal([...app.store.roomDocuments()].length, 0);
    assert.equal(await page.locator('.training').count(), 0);
    assert.deepEqual(app.errors, []);
  },

  'a battle goes on in a hidden tab': async t => {
    const app = await open(t, desktop), {page} = app, {page: other} = await visit(t, desktop, app, {name: 'Opponent'}), players = [page, other];
    const turnHidden = isHidden => players.map(one => one.evaluate(isHidden => {
      // Pages of tests always count as visible. A hidden one does not move its animations.
      const {animate} = Element.prototype;
      if (isHidden) Element.prototype.animate = function (...args) { const animation = animate.apply(this, args); animation.pause(); return animation; };
      Object.defineProperty(document, 'hidden', {value: isHidden, configurable: true});
      document.dispatchEvent(new Event('visibilitychange'));
    }, isHidden));
    await Promise.all(turnHidden(true));
    for (const one of players) { await press(one, /Royal Duel/); await press(one, 'Fight'); }
    const own = await Promise.any(players.map(one => one.locator('.gauge i').waitFor({state: 'attached'}).then(() => one)));
    await own.waitForTimeout(1500);
    await Promise.all(turnHidden(false));
    const spent = await own.locator('.gauge i').evaluate(bar => new Promise(resolve => requestAnimationFrame(() => resolve(bar.getAnimations()[0].effect.getComputedTiming().progress * 45))));
    assert.ok(spent > 1.4 && spent < 10, `${spent} seconds of the turn are over`);
  },

  'the clock of a turn goes on in a turned phone, and a duel ends with new ratings': async t => {
    const app = await open(t, phone), {page, store} = app, other = await visit(t, phone, app, {name: 'Opponent'});
    for (const one of [page, other.page]) { await press(one, /Royal Duel/); await press(one, 'Fight'); }
    for (const one of [page, other.page]) await one.locator('.hand-card').first().waitFor();
    const [path] = [...store.roomDocuments()].find(([path]) => path.startsWith('modes/duel/'));
    const room = structuredClone(store.get(path)), mine = room.game.players.find(player => player.name === 'Prophet'), loser = room.game.players.find(player => player.name === 'Opponent');
    const active = room.game.attackTurnPlayerId === mine.id ? page : other.page;
    await active.locator('.gauge i').waitFor();
    const total = () => active.locator('.gauge i').evaluate(gauge => gauge.getAnimations()[0].effect.getTiming().duration);
    const before = await total();
    await active.waitForTimeout(600);
    await active.setViewportSize(sideways);
    await active.waitForTimeout(100);
    const spent = await active.locator('.gauge i').evaluate(gauge => { const [animation] = gauge.getAnimations(); return animation.effect.getTiming().duration - animation.currentTime; });
    assert.ok(spent < before - 500, `${spent} of ${before} left`);
    await active.setViewportSize({width: 412, height: 732});
    Object.assign(loser, {dead: true, hp: 0});
    Object.assign(room.game, {isOver: true, attacks: [], updateCount: room.game.updateCount + 1, events: [{action: 'setTargetPlayer', playerId: loser.id}, {action: 'dealDamage', playerId: loser.id, damage: 9}, {action: 'die', playerId: loser.id}, {action: 'endGame'}]});
    app.rooms.recordDuel(room.game);
    store.set(path, room);
    await page.getByText('Victory', {exact: true}).waitFor();
    await page.locator('.rating-button').click();
    await page.locator('.fighter-gain').first().waitFor();
    assert.deepEqual((await page.locator('.fighter-gain').allTextContents()).map(text => text[0]).sort(), ['+', '-']);
    await press(page, 'Performed Miracles');
    await page.locator('.fighter-gain').first().waitFor({state: 'detached'});
    await back(page);
    await button(page, 'Fight').waitFor();
  },

  'a card explains itself while it is held, and everything lasts through a turn of the phone': async t => {
    const app = await open(t, phone), {page} = app, path = await enterRoom(app, 'training');
    const items = [slot(1, 3), slot(2, 14), slot(3, 114)];
    put(app, path, {players: [person(1, 'Prophet', {isBot: false, items, curses: ['fog', 'flash']}), person(2, 'Yohannan', {curses: ['cold'], guardian: 'mars'})]});
    const exchange = button(page, 'Exchange').first();
    await exchange.waitFor();
    await rest(page);
    const finger = await touch(page), hold = async (locator, text) => {
      const {x, y, width, height} = await box(locator);
      await finger('touchStart', x + width / 2, y + height / 2);
      const shown = page.locator('.battle-preview, .preview').filter({hasText: text});
      await shown.waitFor();
      const bounds = await box(shown);
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 412 && bounds.y >= 56 && bounds.y + bounds.height <= 732, JSON.stringify(bounds));
      await finger('touchEnd');
      await shown.waitFor({state: 'detached'});
    };
    // A drag chooses nothing. The end of a hold does.
    const {x, y} = await box(exchange);
    await page.mouse.move(x + 15, y + 15);
    await page.mouse.down();
    await page.mouse.move(x + 30, y + 15);
    await page.mouse.move(x + 15, y + 15);
    await page.mouse.up();
    assert.equal(await page.locator('.exchange-controls').count(), 0);
    await hold(exchange, 'Exchange');
    // A curse explains itself too, also where a tap on its prophet would aim.
    for (const curse of ['flash']) await hold(page.locator(`.fighter-curse[src*="/${curse}."]`).first(), 'Flash');
    const mp = page.locator('.exchange-steps[data-stat="mp"] [data-amount="10"]'), values = page.locator('.exchange-controls .stat-bar');
    await mp.tap();
    await values.getByText('30', {exact: true}).waitFor();
    await page.setViewportSize(sideways);
    await values.getByText('30', {exact: true}).waitFor();
    await back(page);
    const abandon = page.getByRole('dialog', {name: 'Abandon the Battle'});
    await abandon.waitFor();
    await page.setViewportSize({width: 412, height: 600});
    await abandon.waitFor();
    await back(page);
    await abandon.waitFor({state: 'hidden'});
    await values.getByText('30', {exact: true}).waitFor();
    // The hand scrolls under the board, which stays with the fog behind it.
    const board = page.locator('.command-button'), still = await box(board), scrolled = await page.evaluate(() => {
      const scroller = [...document.querySelectorAll('*')].find(element => element.querySelector(':scope .hand') && element.scrollHeight > element.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(element).overflowY));
      scroller.scrollTop = scroller.scrollHeight;
      const moved = scroller.scrollTop;
      scroller.scrollTop = 0;
      return moved;
    });
    assert.ok(scrolled > 0);
    assert.deepEqual(await box(board), still);
    const [request] = await Promise.all([page.waitForRequest(request => request.url().endsWith('/submit-command')), board.tap()]);
    assert.equal(request.postDataJSON().command.mp, 20);
  },

  'a warning appears once': async t => {
    const app = await open(t, phone), {page} = app, path = await enterRoom(app, 'training');
    const mine = person(1, 'Prophet', {isBot: false, items: [slot(1, 14)]}), seller = person(2, 'Yohannan', {items: [slot(1, 14)]});
    put(app, path, {players: [mine, seller]});
    const pray = page.locator('.command-button'), alert = page.getByRole('alert');
    await pray.waitFor();
    await rest(page);
    await pray.tap();
    await alert.waitFor();
    assert.equal(await alert.textContent(), 'Can not pray because having weapons');
    const first = await alert.elementHandle();
    await pray.tap();
    await page.waitForFunction(first => !first.isConnected, first);
    assert.equal(await alert.count(), 1);
    await alert.waitFor({state: 'detached'});
  },

  'texts of cards only shrink when a part of them would be hidden': async t => {
    // What is wrong with the texts about curses. Which ones shrink depends on the font of the system.
    const faults = async (window, language) => {
      const {page} = await open(t, window);
      await page.evaluate(language => localStorage.setItem('godfield', JSON.stringify({userName: 'Prophet', language})), language);
      await page.reload();
      await page.locator('input:visible').first().press('Enter');
      await page.locator('.mode-card').first().waitFor();
      await page.locator('.to-bible').click();
      await page.locator('.bible-category').nth(1).click();
      await page.locator('.bible-card .bubble-text').nth(7).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await rest(page);
      return page.locator('.bubble-text').evaluateAll(texts => texts.flatMap(text => {
        const range = document.createRange(), size = parseFloat(getComputedStyle(text).fontSize);
        range.selectNodeContents(text);
        if (range.getBoundingClientRect().right > text.closest('.bubble').getBoundingClientRect().right) return [`hidden: ${text.textContent}`];
        const {width} = text.getBoundingClientRect();
        text.style.fontSize = '';
        if (parseFloat(getComputedStyle(text).fontSize) === size) return [];
        text.style.fontSize = `${size + 1}px`;
        return range.getBoundingClientRect().width < width - 1 ? [`needlessly small: ${text.textContent}`] : [];
      }));
    };
    assert.deepEqual(await Promise.all([faults(desktop, 'ru'), faults(desktop, 'pt'), faults(phone, 'ru')]), [[], [], []]);
  },

  'a card looks the same while it moves': async t => {
    // One with a line of its own and a second one, and one with a longer text.
    const ids = ['boostHPOrDealDamage', 'removeUsedMiracles'].map(ability => itemCatalog.models.find(item => item.ability === ability).id);
    for (const window of [desktop, phone]) {
      const app = await open(t, window), {page} = app, path = await enterRoom(app, 'training');
      put(app, path, {players: [person(1, 'Prophet', {isBot: false}), person(2, 'Mia')]});
      await page.locator('.fighter').first().waitFor();
      await rest(page);
      await page.evaluate(() => {
        window.styles = {};
        new MutationObserver(() => {
          for (const part of document.querySelectorAll('.effect .bubble > .fit, .effect .bubble-body > .fit')) {
            const {textAlign, fontWeight} = getComputedStyle(part);
            window.styles[part.className.match(/bubble-(\w+)/)[1]] = `${textAlign} ${fontWeight}`;
          }
        }).observe(document.body, {childList: true, subtree: true});
      });
      put(app, path, {events: ids.map((id, index) => ({action: 'addItem', item: slot(index + 1, id)}))});
      await page.waitForFunction(() => Object.keys(window.styles).length === 4);
      assert.deepEqual(await page.evaluate(() => window.styles), {title: 'left 700', primary: 'left 700', secondary: 'left 400', text: 'left 400'});
    }
  },

  'a hit and a miss have one frame': async t => {
    for (const window of [desktop, phone]) {
      const app = await open(t, window), {page} = app, path = await enterRoom(app, 'training');
      put(app, path, {players: [person(1, 'Prophet', {isBot: false}), person(2, 'Mia')]});
      await page.locator('.fighter').first().waitFor();
      await rest(page);
      await page.evaluate(() => {
        window.frames = {};
        new MutationObserver(() => {
          const box = document.querySelector('.fx-outcome > div');
          if (box) window.frames[box.dataset.outcome] = [box, ...box.querySelectorAll('*')].filter(part => getComputedStyle(part).boxShadow !== 'none').length;
        }).observe(document.body, {childList: true, subtree: true});
      });
      put(app, path, {events: [{action: 'hit', playerId: 2}, {action: 'miss', playerId: 2}]});
      await page.waitForFunction(() => Object.keys(window.frames).length === 2);
      assert.deepEqual(await page.evaluate(() => window.frames), {hit: 1, miss: 1});
    }
  },

  'the word under the damage is on the right, and the frame of confusion in front of curses': async t => {
    for (const window of [desktop, phone]) {
      const app = await open(t, window), {page} = app, path = await enterRoom(app, 'training');
      put(app, path, {players: [person(1, 'Prophet', {isBot: false}), person(2, 'Mia', {curses: ['cold'], confusionCount: 2})]});
      const curse = page.locator('.fighter-curse');
      await curse.waitFor();
      await rest(page);
      assert.ok(await curse.evaluate(curse => {
        const frame = curse.parentElement.querySelector('.fighter-confused');
        frame.style.pointerEvents = 'auto';
        const {x, y, width} = curse.getBoundingClientRect();
        return document.elementFromPoint(x + width / 2, y + 2) === frame;
      }));
      put(app, path, {events: [{action: 'dealDamage', playerId: 2, damage: 7}]});
      assert.equal(await page.locator('.fx-damage-caption').evaluate(word => getComputedStyle(word).textAlign), 'right');
    }
  },

  'an offer can be refused': async t => {
    const app = await open(t, phone), {page} = app, path = await enterRoom(app, 'training');
    put(app, path, {players: [person(1, 'Prophet', {isBot: false}), person(2, 'Yohannan', {items: [slot(1, 194)]})], attackTurnPlayerId: 1, attacks: [{playerId: 1, targetPlayerId: 2, itemModelIds: [5], buyingItemModelId: 194, atk: 0, hitRate: 0, mp: 0, cp: 0, reversed: false}]});
    await page.locator('.offer').waitFor();
    const [request] = await Promise.all([page.waitForRequest(request => request.url().endsWith('/submit-command')), page.locator('.offer').getByRole('button', {name: 'Do NOT Buy'}).click()]);
    assert.equal(request.postDataJSON().command.bought, false);
  },

  'a request that the page gives up does not reload it': async t => {
    const app = await open(t, desktop), {page} = app;
    await enterRoom(app, 'training');
    // It never gets an answer, and leaving the page ends it.
    await page.evaluate(() => {
      window.fetch = (url, {signal}) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
      window.isSamePage = true;
    });
    await press(page, 'Start Battle');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true})));
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.isSamePage), true);
  },

  'whoever loses the connection is shown as away, and comes back into the lobby and the battle': async t => {
    const app = await open(t, desktop), {page, store, rooms} = app, path = await enterRoom(app, 'private');
    const {page: other} = await visit(t, phone, app, {name: 'Friend'});
    const watches = [], {token} = await other.evaluate(() => JSON.parse(localStorage.getItem('godfield.local.identity')));
    app.server.server.on('request', ({url}, response) => { if (url.startsWith('/api/watch?') && url.includes(token)) watches.push({url, response}); });
    await press(other, /Hidden Melee/);
    await press(other, 'Chant');
    for (const one of [page, other]) await button(one, 'Solo').first().click();
    const friend = page.locator('.room-user', {hasText: 'Friend'}), entry = page.locator('.lobby-entry', {hasText: 'Friend'}), start = button(page, 'Start Battle');
    await entry.waitFor();
    const {id} = store.get(path).users[1];
    await other.evaluate(() => { window.isSamePage = true; });
    /** Cuts them off, lets some time pass and lets them back in. */
    const lose = async (ms, meanwhile) => {
      await other.context().setOffline(true);
      for (const {url, response} of watches) if (decodeURIComponent(url).includes(path)) response.destroy();
      while (rooms.presence.absence(path, id) === 0) await page.waitForTimeout(10);
      rooms.checkPresence(Date.now() + ms);
      await meanwhile();
      await other.context().setOffline(false);
      while (rooms.presence.absence(path, id) > 0 || !store.get(path).users.some(user => user.id === id)) await page.waitForTimeout(50);
      rooms.checkPresence();
    };
    await lose(4_000, async () => {
      await page.locator('.room-user[data-away="true"]', {hasText: 'Friend'}).waitFor();
      assert.equal(await entry.getAttribute('data-away'), 'true');
      assert.equal(await start.isDisabled(), true, 'nobody is left to play against');
    });
    await page.locator('.room-user[data-away="false"]', {hasText: 'Friend'}).waitFor();
    assert.equal(await start.isDisabled(), false);
    await lose(60_000, () => friend.waitFor({state: 'detached'}));
    await friend.waitFor();
    // Chat is refused until they are back in the room.
    const chat = other.locator('.chat-crossing', {hasText: 'Welcome back'});
    for (let attempt = 0; attempt < 10 && await chat.count() === 0; attempt++, await page.waitForTimeout(1000)) {
      rooms.invoke('post-message', store.get(path).users[0].id, {mode: 'private', roomId: path.split('/')[3], text: 'Welcome back'});
    }
    await chat.first().waitFor();
    const count = await chat.count();
    for (const {response} of watches) response.destroy();
    await page.waitForTimeout(4000);
    assert.equal(await chat.count(), count, 'a new connection does not repeat the last message');
    await button(other, 'Solo').first().click();
    await entry.waitFor();
    await start.click();
    for (const one of [page, other]) await one.locator('.hand-card').first().waitFor();
    const seat = () => store.get(path).game.players.find(player => player.userId === id).isBot === true;
    await lose(10_000, async () => {
      const room = store.get(path), {game} = room;
      store.set(path, {...room, game: {...game, updateCount: game.updateCount + 2, players: game.players.map(player => ({...player, hp: 7}))}});
    });
    await becomes(async () => (await seen(other)).players.map(({stats}) => stats[0]), [7, 7]);
    await lose(30_000, async () => assert.equal(seat(), true));
    assert.equal(seat(), false);
    await other.locator('.hand-card').first().waitFor();
    assert.equal(await other.evaluate(() => window.isSamePage), true, 'without loading the page again');
  },

  'whoever is removed without being away does not come back, like on the official server': async t => {
    const app = await open(t, desktop), {page, store} = app, path = await enterRoom(app, 'private');
    const joins = [];
    page.on('request', request => { if (request.url().endsWith('/join-room')) joins.push(request); });
    store.set(path, {...store.get(path), users: []});
    await button(page, /Training/).waitFor();
    assert.equal(joins.length, 0);
  },

  'a phone cannot pull the page away': async t => {
    const {page} = await open(t, phone);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY), 'none');
    // Browsers of iOS need more than the style.
    await page.addInitScript(() => { const supports = CSS.supports.bind(CSS); CSS.supports = (...args) => args[0] === '-webkit-touch-callout' || supports(...args); });
    await page.reload();
    await page.locator('input:visible').first().waitFor();
    assert.deepEqual(await page.evaluate(() => {
      const panel = document.createElement('div');
      panel.style.cssText = 'height:100px; overflow-y:auto';
      panel.innerHTML = '<div style="height:300px"></div>';
      document.body.append(panel);
      const dispatch = (type, touches) => panel.firstChild.dispatchEvent(Object.defineProperty(new Event(type, {bubbles: true, cancelable: true}), 'touches', {value: touches}));
      const drag = (x, y, others = []) => { dispatch('touchstart', [{clientX: 0, clientY: 0}, ...others]); return dispatch('touchmove', [{clientX: x, clientY: y}, ...others]); };
      const allowed = [drag(0, 40), drag(0, -40), drag(40, 5), drag(0, 40, [{clientX: 100, clientY: 100}])];
      panel.scrollTop = 50;
      return [...allowed, drag(0, 40)];
    }), [false, true, true, true, true]);
  },
};

test('the game behaves', {concurrency: 6}, async t => {
  await Promise.all(Object.entries(checks).map(([name, check]) => t.test(name, {timeout: 60_000}, check)));
});
