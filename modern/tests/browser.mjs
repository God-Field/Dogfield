import {test} from 'node:test';
import assert from 'node:assert/strict';
import {becomes, boxes, desktop, enterRoom, open, overlap, person, phone, press, put, rest, slot} from './helpers.mjs';

test('every screen fits windows from a small phone to a wall', {concurrency: true}, async t => {
  const windows = [[320, 568, true], [412, 732, true], [600, 960, true], [568, 320, true], [932, 430, true], [1180, 820, true], [640, 480], [1024, 600], [1920, 1080], [3440, 1440]];
  await Promise.all(windows.map(([width, height, touch]) => t.test(`${width} x ${height}`, async t => {
    const app = await open(t, {width, height, touch}), {page} = app;
    const check = async (screen, selector) => {
      await rest(page);
      const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
      assert.deepEqual(size, [width, height], `${screen} is larger than the window`);
      // A phone can drag anything that scrolls, even by accident. A hidden overflow can still be scrolled by a script.
      if (touch) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('*')].filter(element => element.clientWidth && element.scrollWidth > element.clientWidth
        && ['auto', 'scroll', 'hidden'].includes(getComputedStyle(element).overflowX)).map(element => element.className)), [], `${screen} scrolls sideways`);
      const found = await boxes(page, selector);
      assert.ok(found.length, `${screen}: ${selector}`);
      for (const box of found) {
        assert.ok(box.x >= -1 && box.right <= width + 1 && box.y >= -1 && box.bottom <= height + 1, `${screen}: ${selector} at ${JSON.stringify(box)}`);
      }
    };
    await check('menu', '.mode-card');
    const path = await enterRoom(app, 'training');
    await check('training', '.main-action');
    put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: [slot(1, 14), slot(2, 114)]}), person(2, 'Mia'), person(3, 'Noa')]});
    await page.locator('.hand').waitFor();
    await check('battle', '.board, .hand-card, .fighter, .command-button');
    assert.deepEqual(app.errors, []);
  })));
});

test('a battle takes 16 players and a long hand without a change to the code', {concurrency: true}, async t => {
  await Promise.all([desktop, phone, {width: 732, height: 412, touch: true}].map(size => t.test(`${size.width} x ${size.height}`, async t => {
    const app = await open(t, size), {page} = app;
    const path = await enterRoom(app, 'training');
    put(app, path, {players: Array.from({length: 16}, (_, i) => person(i + 1, `Prophet ${i + 1}`, {
      isBot: i > 0, team: 1 + i % 4, items: i ? [] : Array.from({length: 30}, (_, k) => slot(k + 1, 100 + k)),
    }))});
    await page.locator('.fighter').nth(15).waitFor();
    await rest(page);
    for (const [selector, count] of [['.fighter', 16], ['.hand > .hand-card', 30]]) {
      const all = await boxes(page, selector);
      assert.equal(all.length, count, selector);
      for (const [index, box] of all.entries()) {
        for (const other of all.slice(index + 1)) assert.ok(!overlap(box, other), `${selector}: ${JSON.stringify([box, other])}`);
      }
    }
    // Everything is on the stage at once, except on an upright phone, which scrolls.
    if (size !== phone) for (const box of [...await boxes(page, '.fighter'), ...await boxes(page, '.hand > .hand-card')]) {
      const [stage] = await boxes(page, '.battle');
      assert.ok(box.x >= stage.x - 1 && box.right <= stage.right + 1 && box.y >= stage.y - 1 && box.bottom <= stage.bottom + 1, JSON.stringify([box, stage]));
    }
    for (const target of ['.fighter >> nth=15', '.hand > .hand-card >> nth=29']) {
      await page.locator(target).scrollIntoViewIfNeeded();
      const [box] = await boxes(page, target);
      assert.ok(box.x >= -1 && box.right <= size.width + 1 && box.y >= -1 && box.bottom <= size.height + 1, `${target}: ${JSON.stringify(box)}`);
    }
    assert.deepEqual(app.errors, []);
  })));
});

test('a battle survives a reload, a turned phone and a broken event', async t => {
  const app = await open(t, phone), {page} = app;
  const path = await enterRoom(app, 'private');
  put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: [slot(1, 14), slot(2, 66), slot(3, 114)]}), person(2, 'Mia'), person(3, 'Noa')]});
  await page.locator('.command-button').waitFor();
  await press(page, 'Saw Boom Boom');
  assert.equal(await page.locator('.board-card').count(), 1);
  await page.setViewportSize({width: 732, height: 412});
  await page.locator(':root[data-layout="landscape"]').waitFor();
  assert.equal(await page.locator('.board-card').count(), 1, 'the chosen card is still chosen');
  await page.setViewportSize({width: 412, height: 732});

  // After Genesis the player is back in the same battle.
  await page.reload();
  await page.locator('input:visible').first().press('Enter');
  await page.locator('.command-button').waitFor();
  assert.equal(await page.locator('.fighter').count(), 3);

  // An event the client cannot show: it starts again from what the server knows.
  put(app, path, {events: [{action: 'dealDamage', playerId: 9, damage: 1}], players: [person(1, 'Prophet', {isBot: false, hp: 21}), person(2, 'Mia'), person(3, 'Noa')]});
  await page.locator('input:visible').first().press('Enter');
  await page.locator('.fighter', {hasText: '21'}).waitFor();
});

const ogresHelm = 150;
test('armour that can join an attack shows what it adds', async t => {
  const app = await open(t, desktop), {page} = app;
  const path = await enterRoom(app, 'training');
  put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: [slot(1, 14), slot(2, ogresHelm)]}), person(2, 'Mia')]});
  const label = page.locator('.hand-card', {has: page.locator(`[aria-label="Ogre\'s Helm"]`)}).locator('.hand-card-label');
  await page.locator('.command-button').waitFor();
  assert.match(await label.textContent(), /^DEF/);
  await press(page, 'Saw Boom Boom');
  await page.locator('.board-card').waitFor();
  assert.match(await label.textContent(), /^\+ATK/);
  assert.deepEqual(app.errors, []);
});

test('cards slide as layers', async t => {
  // Sliding them with `top` and `left` leaves traces of their edges on a zoomed stage.
  const app = await open(t, {width: 1280, height: 574}), {page} = app;
  const path = await enterRoom(app, 'training');
  put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: [slot(1, 14), slot(2, 114)]}), person(2, 'Mia')]});
  await page.locator('.command-button').waitFor();
  await press(page, 'Saw Boom Boom');
  // They slide by numbers for their places, in layers of their own. `will-change` would make layers too, but blurs the pictures.
  for (const [card, numbers] of [['.hand > .hand-card', '--cell-column, --cell-row'], ['.board-card', '--board-side, --board-offset']]) {
    assert.deepEqual(await page.locator(card).first().evaluate(element => [getComputedStyle(element).transitionProperty, getComputedStyle(element).backfaceVisibility, getComputedStyle(element).willChange]), [numbers, 'hidden', 'auto'], card);
  }
});

test('a card that moves lies over the cards that stay', {concurrency: true}, async t => {
  // A gift fills the empty place at the end of the hand. A taken card comes in at the end. Both are sorted to the start.
  const attack = {action: 'useAttackItems', items: [slot(5, 130)]};
  const ways = [[{action: 'gift', playerId: 1, item: slot(6, 14)}], [attack, {action: 'setTargetPlayer', playerId: 2}, {action: 'addItem', item: slot(6, 14)}]];
  const cases = [desktop, phone, {width: 844, height: 390, touch: true}].flatMap(size => ways.map(way => ({size, way})));
  await Promise.all(cases.map(({size, way}) => t.test(`${way.at(-1).action} at ${size.width} x ${size.height}`, async t => {
    const app = await open(t, size), {page} = app;
    const path = await enterRoom(app, 'training');
    const isGift = way.length === 1;
    const players = items => [person(1, 'Prophet', {isBot: false, items}), person(2, 'Mia')];
    const items = [66, 90, 114, 120, 130].map((model, index) => slot(index + 1, model)), empty = slot(0, 0);
    put(app, path, {players: players(isGift ? [empty, ...items] : items)});
    await page.locator('.hand > .hand-card').nth(isGift ? 5 : 4).waitFor();
    // Looks at every frame which card lies on top in the middle of the one that travels.
    await page.evaluate(() => {
      window.seen = [];
      const look = () => {
        const card = document.querySelector('.hand > .hand-card:has([aria-label="Saw Boom Boom"])');
        if (card?.getAnimations().some(animation => animation.transitionProperty?.startsWith('--cell-'))) {
          const {x, y, width} = card.getBoundingClientRect();
          window.seen.push(card.contains(document.elementFromPoint(x + width / 2, y + width / 2)));
        }
        requestAnimationFrame(look);
      };
      look();
    });
    put(app, path, {players: players([...items, slot(6, 14)]), events: [...way, {action: 'advanceGF', playerId: 2}]});
    await page.waitForFunction(() => window.seen.length > 5);
    await rest(page);
    const seen = await page.evaluate(() => window.seen);
    assert.ok(seen.every(Boolean), `under another card in ${seen.filter(onTop => !onTop).length} of ${seen.length} frames`);
    const lifts = await page.locator('.hand > .hand-card').evaluateAll(cards => cards.map(card => getComputedStyle(card).zIndex));
    assert.deepEqual([...new Set(lifts)], ['1'], 'every card lies flat again');
    assert.deepEqual(app.errors, []);
  })));
});

const hand = count => Array.from({length: count}, (_, i) => slot(i + 1, i < count - 1 ? 14 + i : ogresHelm));
/** Looks at the hand after every frame: where its cards are, in card widths from its corner, and which lie on which. */
const watchHand = page => page.evaluate(() => {
  const frames = window.frames_ = [];
  const look = () => {
    if (window.frames_ !== frames) return;
    const corner = document.querySelector('.hand').getBoundingClientRect();
    frames.push({layout: document.documentElement.dataset.layout, cards: [...document.querySelectorAll('.hand > .hand-card')].map(card => {
      const {x, y, width} = card.getBoundingClientRect();
      const top = document.elementFromPoint(x + width / 2, y + width / 2)?.closest('.hand > .hand-card');
      return {x: (x - corner.x) / width, y: (y - corner.y) / width, z: Number(getComputedStyle(card).zIndex), under: top && top !== card ? Number(getComputedStyle(top).zIndex) : 0};
    })});
    requestAnimationFrame(() => setTimeout(look));
  };
  look();
});
const away = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('another size of an upright window moves no card', async t => {
  const app = await open(t, {width: 518, height: 989, touch: true}), {page} = app;
  const path = await enterRoom(app, 'training');
  put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: hand(14)}), person(2, 'Mia')]});
  await page.locator('.command-button').waitFor();
  // The second card on the board lies lower than the first.
  await press(page, 'Saw Boom Boom');
  await press(page, "Ogre's Helm");
  await page.locator('.board-card').nth(1).waitFor();
  await rest(page);
  await page.evaluate(() => {
    window.slides = [];
    document.addEventListener('transitionrun', ({target, propertyName}) => { if (target.matches('.hand-card, .board-card')) window.slides.push(propertyName); });
  });
  await watchHand(page);
  for (let width = 509; width >= 410; width -= 9) {
    await page.setViewportSize({width, height: 989});
    await page.waitForTimeout(40);
  }
  await rest(page);
  const {slides, frames} = await page.evaluate(() => ({slides: window.slides, frames: window.frames_}));
  assert.deepEqual(slides, []);
  for (const {cards} of frames) for (const [index, card] of cards.entries()) assert.ok(away(card, frames[0].cards[index]) < .02, `card ${index} at ${JSON.stringify(card)}`);
  assert.deepEqual(app.errors, []);
});

test('texts keep their place in every size of a window', {concurrency: true}, async t => {
  const texts = '.board-badge .fit, .hand-card-label .fit, .fighter-name-text, .fighter-stat > *, .miracles-button .fit';
  await Promise.all([{width: 518, height: 989}, {width: 740, height: 989}, {width: 844, height: 390, touch: true}].map(size => t.test(`${size.width} x ${size.height}`, async t => {
    const app = await open(t, size), {page} = app, path = await enterRoom(app, 'training');
    put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: [slot(1, 14), slot(2, 114)]}), person(2, 'Mia')]});
    await page.locator('.hand').waitFor();
    // Their middles, in design pixels from the corner of the stage.
    const places = () => page.evaluate(texts => {
      const stage = document.querySelector('.stage'), {x, y, width} = stage.getBoundingClientRect(), scale = width / stage.offsetWidth;
      return [...document.querySelectorAll(texts)].map(text => {
        // The words themselves: the box around them did keep its place when they did not.
        const range = document.createRange();
        range.selectNodeContents(text);
        const box = range.getBoundingClientRect();
        return [(box.x + box.width / 2 - x) / scale, (box.y + box.height / 2 - y) / scale];
      });
    }, texts);
    await rest(page);
    const before = await places();
    // The shape of a sideways phone decides where its parts are, so there only the tilt counts.
    for (const step of size.touch ? [] : [1, 2, 5, 11]) {
      const width = size.width - step;
      await page.setViewportSize({width, height: size.height});
      await rest(page);
      const after = await places();
      after.forEach((place, index) => place.forEach((value, axis) => assert.ok(Math.abs(value - before[index][axis]) < .05, `text ${index} moved from ${before[index]} to ${place} at ${width}`)));
    }
    // Chrome rounds the baseline of any text that is tilted by less than this.
    const tilts = await page.locator(texts).evaluateAll(all => all.map(text => {
      const {width} = text.getBoundingClientRect();
      return new DOMMatrix(getComputedStyle(text).transform).b * (width / text.offsetWidth);
    }));
    assert.ok(tilts.every(tilt => tilt > 1 / 2048 && tilt < .003), String(tilts));
  })));
});

test('a resize lays out the page a few times, not once for every text', async t => {
  // One after the other, because a browser records only one trace at a time.
  for (const size of [{width: 600, height: 900}, {width: 1000, height: 900}]) await t.test(`${size.width} x ${size.height}`, async t => {
    const app = await open(t, size), {page} = app, path = await enterRoom(app, 'training'), steps = 20;
    put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: Array.from({length: 12}, (_, index) => slot(index + 1, 14))}), person(2, 'Mia'), person(3, 'A name too long for its row')]});
    await page.locator('.hand').waitFor();
    await rest(page);
    const devtools = await page.context().newCDPSession(page), events = [];
    devtools.on('Tracing.dataCollected', ({value}) => events.push(...value));
    const complete = new Promise(done => devtools.once('Tracing.tracingComplete', done));
    await devtools.send('Tracing.start', {traceConfig: {includedCategories: ['devtools.timeline']}});
    for (let step = 1; step <= steps; step++) {
      await page.setViewportSize({width: size.width - step, height: size.height});
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
    await devtools.send('Tracing.end');
    await complete;
    const layouts = events.filter(({name}) => name === 'Layout').length, styled = events.filter(({name}) => name === 'UpdateLayoutTree').reduce((sum, {args}) => sum + args.elementCount, 0);
    const elements = await page.evaluate(() => document.querySelectorAll('*').length);
    assert.ok(layouts <= 8 * steps, `${layouts} layouts in ${steps} steps`);
    // A variable that changes with the window must not reach every element.
    assert.ok(styled < elements * steps / 3, `${styled} styles for ${elements} elements in ${steps} steps`);
  });
});

test('cards that change their row lie on top and slide there together', async t => {
  // A desktop window gets the six columns of a phone when it is narrow.
  const app = await open(t, {width: 700, height: 989}), {page} = app;
  const path = await enterRoom(app, 'training');
  put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: hand(14)}), person(2, 'Mia')]});
  await page.locator('.hand > .hand-card').nth(13).waitFor();
  await rest(page);
  // Slow enough to be seen on a busy machine.
  await page.evaluate(() => document.documentElement.style.setProperty('--normal', '2s'));
  let columns = 9;
  for (const [width, layout, next] of [[518, 'portrait', 6], [700, 'desktop', 9]]) {
    await watchHand(page);
    await page.setViewportSize({width, height: 989});
    await page.locator(`:root[data-layout="${layout}"]`).waitFor();
    await rest(page);
    const frames = (await page.evaluate(() => window.frames_.splice(0))).filter(frame => frame.layout === layout);
    const ends = frames.at(-1).cards, across = ends[1].x - ends[0].x, down = ends[next].y - ends[0].y;
    const place = (index, columns) => ({x: ends[0].x + index % columns * across, y: ends[0].y + Math.floor(index / columns) * down});
    // The first six cards keep their cell.
    const wraps = index => index >= 6;
    for (const [index, end] of ends.entries()) assert.ok(away(end, place(index, next)) < .02, `card ${index} ends at ${JSON.stringify(end)}`);
    let before = 0, between = 0;
    for (const {cards} of frames) {
      for (const [index, card] of cards.entries()) if (!wraps(index)) assert.ok(away(card, ends[index]) < .02, `card ${index} left its place: ${JSON.stringify(card)}`);
      const ways = cards.flatMap((card, index) => wraps(index) ? 1 - away(card, ends[index]) / away(place(index, columns), ends[index]) : []);
      assert.ok(Math.max(...ways) - Math.min(...ways) < .02 && ways[0] >= before - .02, `${before} then ${ways.map(way => way.toFixed(2))}`);
      before = ways[0];
      if (before > .1 && before < .9) between++;
      assert.ok(cards.every((card, index) => !wraps(index) || card.under !== 1), 'a card slides under one that stays');
    }
    assert.ok(between > 2, 'they slide');
    assert.deepEqual(ends.map((_, index) => Math.max(...frames.map(({cards}) => cards[index].z)) > 1), ends.map((_, index) => wraps(index)), 'lifted');
    assert.deepEqual([...new Set(ends.map(({z}) => z))], [1], 'every card lies flat again');
    columns = next;
  }
  // Behind the Bible nothing slides, and so nothing may stay lifted.
  await page.locator('.to-bible').click();
  await page.setViewportSize({width: 518, height: 989});
  await page.locator(':root[data-layout="portrait"]').waitFor();
  await press(page, 'Back');
  await page.locator('.hand > .hand-card').first().waitFor();
  await rest(page);
  assert.deepEqual([...new Set(await page.locator('.hand > .hand-card').evaluateAll(cards => cards.map(card => getComputedStyle(card).zIndex)))], ['1']);
  assert.deepEqual(app.errors, []);
});

test('a sideways phone gives the page its whole height and the cards room for a finger', {concurrency: true}, async t => {
  // The last value is the least width of a card in screen pixels.
  const phones = [[568, 320, 9, 39], [667, 375, 18, 46], [667, 325, 18, 40], [750, 369, 9, 45], [844, 390, 9, 48], [915, 360, 9, 45], [844, 390, 18, 48]];
  await Promise.all(phones.map(([width, height, count, least]) => t.test(`${width} x ${height}, ${count} cards`, async t => {
    const app = await open(t, {width, height, touch: true}), {page} = app;
    const path = await enterRoom(app, 'private');
    put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: Array.from({length: count}, (_, i) => slot(i + 1, 14 + i))}),
      ...Array.from({length: 8}, (_, i) => person(i + 2, `Rival ${i + 1}`))]});
    await page.locator('.command-button').waitFor();
    await rest(page);
    const [body] = await boxes(page, '.shell-body');
    assert.deepEqual([body.y, body.bottom, body.right], [0, height, width]);
    const strip = await boxes(page, '.bar :is(.bar-button, .room-toolbar-button, .doom-counter)');
    assert.equal(strip.length, 6);
    const cards = await boxes(page, '.hand > .hand-card');
    const parts = [...strip, ...cards, ...await boxes(page, '.trade-card > .hand-card'),
      ...await boxes(page, '.fighter'), ...await boxes(page, '.command-button'), ...await boxes(page, '.miracles-button')];
    for (const [index, box] of parts.entries()) {
      assert.ok(box.x >= -1 && box.right <= width + 1 && box.y >= -1 && box.bottom <= height + 1, JSON.stringify(box));
      for (const other of parts.slice(index + 1)) assert.ok(!overlap(box, other), JSON.stringify([box, other]));
    }
    for (const box of cards) assert.ok(box.right - box.x >= least, `a card is ${box.right - box.x} wide`);
    const [first] = cards, [discard] = await boxes(page, '.trade-card > .hand-card');
    // The hand lies under the arena in rows of nine, and the Discard card above the ninth.
    const [arena] = await boxes(page, '.battle-arena'), [roster] = await boxes(page, '.roster');
    for (const [index, box] of cards.entries()) assert.ok(box.y >= arena.bottom && box.right < roster.x && Math.abs(box.x - cards[index % 9].x) < 1, JSON.stringify([box, arena, roster]));
    assert.ok(Math.abs(discard.x - cards[8].x) < 1, 'the Discard card lies above the ninth');
    assert.ok(Math.abs(discard.right - discard.x - first.right + first.x) < 1, 'the Discard card is as large as the others');
    for (const row of await boxes(page, '.fighter')) assert.ok(row.right - row.x < 6.2 * (first.right - first.x), 'a prophet is a giant beside the cards');
    // Holding a card shows it above the finger.
    const [card] = await boxes(page, '.hand > .hand-card');
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: card.x + 15, y: card.y + 15}]});
    await page.locator('.battle-preview .bubble').waitFor();
    const [shown] = await boxes(page, '.battle-preview');
    assert.ok(shown.bottom <= card.y && shown.y >= 0, JSON.stringify([shown, card]));
    await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    assert.deepEqual(app.errors, []);
  })));
});

test('the cards of a sideways phone keep their size, however many there are', {concurrency: true}, async t => {
  const phones = [[568, 320], [640, 360], [667, 325], [667, 375], [844, 390], [915, 360]];
  await Promise.all(phones.map(([width, height]) => t.test(`${width} x ${height}`, async t => {
    const app = await open(t, {width, height, touch: true}), {page} = app;
    const path = await enterRoom(app, 'training');
    const sizes = [];
    for (const count of [1, 9, 10, 12, 18, 11]) {
      const items = Array.from({length: count}, (_, i) => i === 10 ? slot(0, 0) : slot(i + 1, 14 + i));
      put(app, path, {players: [person(1, 'Prophet', {isBot: false, items}), person(2, 'Mia')]});
      await page.waitForFunction(count => document.querySelectorAll('.hand > .hand-card').length === count, count);
      await rest(page);
      const [discard] = await boxes(page, '.trade-card > .hand-card'), cards = await boxes(page, '.hand > .hand-card');
      for (const box of [...cards, discard]) sizes.push((box.right - box.x).toFixed(1));
      for (const [index, box] of cards.entries()) {
        assert.ok(box.bottom <= height + 1, JSON.stringify([count, box]));
        for (const other of [...cards.slice(index + 1), discard]) assert.ok(!overlap(box, other), JSON.stringify([count, box, other]));
      }
    }
    // Two rows of cards end at the lower edge of the screen, whatever its shape.
    const last = (await boxes(page, '.hand > .hand-card')).at(-1);
    assert.ok(height - last.bottom < 6, `${height - last.bottom} pixels stay empty under the hand`);
    assert.equal(new Set(sizes).size, 1, [...new Set(sizes)].join(', '));
    assert.deepEqual(app.errors, []);
  })));
});

test('leaving a battle asks first', async t => {
  const app = await open(t, desktop), {page} = app;
  const path = await enterRoom(app, 'training');
  put(app, path, {players: [person(1, 'Prophet', {isBot: false, items: [slot(1, 14)]}), person(2, 'Mia')]});
  await page.locator('.command-button').waitFor();
  await press(page, 'Back');
  await page.getByRole('dialog').waitFor();
  await press(page, 'Abandon the Battle');
  await page.getByRole('button', {name: /Royal Duel/}).waitFor();
  await becomes(() => app.store.get(path), null, 'the server forgets it at once');
  assert.deepEqual(app.errors, []);
});
