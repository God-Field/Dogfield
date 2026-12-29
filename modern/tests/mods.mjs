import {describe, test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {becomes, both, boxes, choose, desktop, enterRoom, open, openBible, overlap, phone, press, real, rest, seen, userId, visit} from './helpers.mjs';
import {createServer} from '../../server/http/server.ts';
import {findMods} from '../../server/mod-files.ts';
import {loadMods} from '../../server/mods.ts';
import {loadLively, loadSamples, loadShown, loadTogether, shownOperations, togetherActions} from '../../server/tests/mod-fixtures.mjs';

describe('content of mods', {concurrency: 4}, () => {
  for (const [name, window] of both) {
    test(`modes, cards, curses and settings follow the room (${name})`, async t => {
      const app = await open(t, window, {mods: await loadSamples('sample', 'numbers')}), {page, store} = app;
      await choose(page, 'Storm Royale');
      assert.equal(await page.locator('.bar-title').innerText(), 'Storm Royale');
      await page.getByRole('button', {name: 'Fight'}).waitFor();
      await page.locator('.back').click();
      const path = await enterRoom(app, 'private');
      await press(page, 'Mods (1)');
      const section = page.locator('[data-mod="numbers"]');
      assert.equal(await section.locator('input').count(), 1, 'settings of a mod that is off are hidden');
      await section.locator('input').check();
      await section.locator('input[type="number"]').first().fill('150');
      await section.getByRole('button', {name: 'Seconds per turn −'}).click();
      await section.getByRole('button', {name: 'Teams +'}).click();
      await section.getByRole('combobox', {name: 'Illness'}).selectOption('deadly');
      await section.getByRole('switch', {name: 'Busy guardians'}).check();
      await page.locator('[data-mod="sample"] input[type="checkbox"]').uncheck();
      await press(page, 'Update');
      await page.locator('.mod-settings').waitFor({state: 'detached'});
      const {setup} = store.get(path);
      assert.deepEqual(setup.mods, ['numbers']);
      const {startingHp, turnSeconds, maxTeams, illness, busyGuardians} = setup.settings['numbers'];
      assert.deepEqual([startingHp, turnSeconds, maxTeams, illness, busyGuardians], [150, 59, 5, 'deadly', true]);
      await page.getByRole('button', {name: 'Mods (1)'}).waitFor();
      await page.locator('.to-bible').click();
      assert.equal(await page.locator('.bible-category', {hasText: 'Gadgets'}).count(), 0, 'the mod is off in this room');
      await page.locator('.back').click();
      await page.locator('.back').click();
      await page.locator('.mode-card').first().waitFor();
      await openBible(page, 'Gadgets');
      await page.locator('.bible-tile').first()[window.touch ? 'click' : 'hover']();
      await page.locator('.bible-card', {hasText: 'Lightning Jar'}).waitFor();
      assert.deepEqual(app.errors, []);
    });
    test(`others only look at the mods of a room (${name})`, async t => {
      const app = await open(t, window, {mods: await loadSamples('sample')}), {page, store} = app;
      const path = await enterRoom(app, 'private'), room = structuredClone(store.get(path));
      room.users.unshift({...room.users[0], id: 'owner', name: 'Owner'});
      store.set(path, room);
      await becomes(() => page.locator(window.touch ? '.lobby-start:disabled' : '.lobby-start').count(), window.touch ? 1 : 0);
      await press(page, 'Mods (1)');
      assert.equal(await page.locator('.mod-settings :is(input, select):enabled, .mod-settings button').count(), 0);
    });
    for (const [kind, operations] of Object.entries(shownOperations)) test(`what effects do to ${kind} (${name})`, async t => {
      const mods = await loadShown(), app = await open(t, window, {mods, speed: 8}), {page, store, rooms} = app;
      const path = await enterRoom(app, 'training'), {catalog} = mods.variant('training').BattleClass.prototype;
      await press(page, 'Start Battle');
      await page.locator('.fighter').first().waitFor();
      mods.mods.get('m').actions = {use: ({battle, member, data}) => battle(current => {
        const user = current.game.players.find(player => player.userId === member.id);
        current.applyItemEffect(user, user, current.catalog.find(({key}) => key === `m/${data}`));
        current.resolveDeaths();
      })};
      const check = async step => {
        await becomes(async () => { await rest(page); return seen(page); }, real(store.get(path).game, catalog), step);
      };
      await check('start');
      for (const operation of Object.keys(operations)) {
        rooms.invoke('m:use', userId(app, path), {mode: 'training', roomId: path.split('/')[3], data: operation});
        await check(operation);
      }
      assert.deepEqual(app.errors.concat(app.logs.filter(text => !text.includes('404'))), []);
    });
    test(`cards go together, answer a sale and hurry (${name})`, async t => {
      const mods = await loadTogether(), app = await open(t, window, {mods}), {page, store, rooms} = app;
      mods.mods.get('m').actions = togetherActions;
      rooms.random.seed = 8;
      const path = await enterRoom(app, 'training'), {catalog} = mods.variant('training').BattleClass.prototype;
      await page.evaluate(() => {
        const {animate} = Element.prototype;
        window.durations = [];
        Element.prototype.animate = function (frames, options) {
          window.durations.push(options.duration);
          return animate.call(this, frames, options);
        };
      });
      await press(page, 'Start Battle');
      await page.locator('.fighter').first().waitFor();
      const act = action => rooms.invoke(`m:${action}`, userId(app, path), {mode: 'training', roomId: path.split('/')[3]});
      const choose = card => page.locator('.hand-card[data-filled]:not(:has(.hand-card-used)) button[aria-pressed="false"]').and(page.getByLabel(card, {exact: true})).first().click();
      const own = () => store.get(path).game.players.find(({userId}) => userId);
      const same = async message => becomes(async () => { await rest(page); return seen(page); }, real(store.get(path).game, catalog), message);
      await rest(page);
      act('deal');
      await same('new cards');
      await choose('<Meteor>');
      await choose('<Meteor>');
      await page.locator('.board-panel', {hasText: '20'}).waitFor();
      await page.locator('.command-button').click();
      await becomes(() => store.get(path).game.events.find(({action}) => action === 'useAttackItems')?.items?.length, 2, 'both Meteors attack');
      await same('two Meteors');
      assert.equal(own().mp, 20 - 2 * 7);
      const {cp} = own();
      act('sell');
      await same('an offer');
      await choose('refund');
      await page.locator('.command-button').click();
      await becomes(() => own().cp, cp - catalog.find(({imageName}) => imageName === 'meteor').price + 5, 'the refund counts');
      await same('an answered sale');
      assert.ok(Math.max(...await page.evaluate(() => window.durations)) <= 250, 'everything takes a tenth of the time');
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--normal')), '50ms');
      assert.deepEqual(app.errors, []);
    });
  }
});

test('a whole battle in which effects attack, answer and save', async t => {
  const mods = await loadLively(), app = await open(t, desktop, {mods, speed: 8}), {page, store, rooms} = app;
  const path = await enterRoom(app, 'training'), {BattleClass} = mods.variant('training'), attacks = new Set();
  const {catalog} = BattleClass.prototype, modelOf = id => catalog.find(({id: other}) => other === id);
  rooms.random.seed = 8;
  await press(page, 'Start Battle');
  await page.locator('.fighter').first().waitFor();
  let loads = 0;
  page.on('load', () => loads++);
  for (let move = 0; ; move++) {
    assert.ok(move < 80, 'the battle ends');
    await becomes(async () => { await rest(page); return seen(page); }, real(store.get(path).game, catalog), `move ${move}`);
    const {game} = store.get(path);
    for (const {attack} of game.events) if (attack) attacks.add(modelOf(attack.itemModelIds[0]).key);
    if (game.isOver) break;
    // The own player does in the browser what a bot would do.
    const copy = structuredClone(game);
    for (const player of copy.players) player.isBot = true;
    const {player, command} = new BattleClass(copy, rooms.random).botCommand();
    if (!player.userId || player.confusionCount && !game.attack) rooms.advanceBotTurns();
    else await play(page, game, command, slot => modelOf(slot.fakeModelId || slot.modelId).name);
    await becomes(() => store.get(path).game.updateCount > game.updateCount, true, `move ${move} is made`);
  }
  assert.equal(loads, 0, 'the page kept up with the battle');
  assert.ok(attacks.has('m/dart'), 'an effect started an attack');
  assert.deepEqual(app.errors, []);
});
/** Presses what a command consists of. */
async function play(page, {players, attack}, {itemIds = [], targetPlayerId, bought}, nameOf) {
  if (bought !== undefined) return page.locator(`.offer-choice[data-buying="${bought}"]`).click();
  const {items} = players.find(({userId}) => userId);
  for (const id of itemIds) {
    const slot = items.find(item => item.id === id);
    await (slot ? page.locator('.hand-card[data-filled]:not(:has(.hand-card-used)) button[aria-pressed="false"]').and(page.getByLabel(nameOf(slot), {exact: true})).first()
      : page.locator('.trade-card button')).click();
  }
  if (!attack && targetPlayerId) await page.locator('.fighter').nth(players.findIndex(({id}) => id === targetPlayerId)).locator('.fighter-aim').click();
  await page.locator('.command-button').click();
}

describe('interfaces of mods', {concurrency: 4}, () => {
  test('screens open each other, and Back returns', async t => {
    const app = await open(t, desktop, {mods: await loadFolder(t, {
      'far/mod.json': '{}', 'far/i18n/en.json': '{"strings": {"second": "Second"}}',
      'far/client.tsx': `
        import {after, Button, modTools, type ClientMod} from '${source}/mods/api';
        import {TiebreakButton} from '${source}/rooms/Tiebreak';
        const mod = modTools('far');
        export default {
          views: [after(TiebreakButton, () => <Button class="go" style="position: absolute; z-index: 9" action={() => mod.open('first')}>Go</Button>)],
          screens: {
            first: () => <Button class="next" action={() => mod.open('second', {count: 7})}>Next</Button>,
            second: ({count}: {count: number}) => { if (count === 8) throw new Error('count'); return <p class="count">{count}<button class="fail" onClick={() => mod.open('second', {count: 8})}>Fail</button></p>; },
          },
        } satisfies ClientMod;`,
    })}), {page} = app, title = page.locator('.bar-title');
    await enterRoom(app, 'private');
    await page.locator('.go').click();
    await page.locator('.next').click();
    assert.equal(await page.locator('.count').innerText(), '7Fail');
    assert.equal(await title.innerText(), 'Second');
    await page.locator('.back').click();
    await page.locator('.next').waitFor();
    await page.locator('.back').click();
    // Still in the room.
    await page.getByRole('button', {name: 'Start Battle'}).waitFor();
    await page.locator('.go').click();
    await page.locator('.next').click();
    await page.locator('.fail').click();
    await page.locator('.count').waitFor({state: 'detached'});
    assert.ok(app.logs.some(text => text.startsWith('[far]') && text.includes('count')));
    await page.locator('.back').click();
    await page.locator('.count').waitFor();
    assert.deepEqual(app.errors, []);
  });
  test('styles and pages only count where the mod is on', async t => {
    const app = await open(t, desktop, {mods: await loadSamples('sample')}), {page} = app;
    const sheets = () => page.evaluate(() => document.adoptedStyleSheets.length);
    assert.equal(await sheets(), 1);
    await enterRoom(app, 'private');
    await press(page, 'Mods (1)');
    await page.locator('[data-mod="sample"] input[type="checkbox"]').uncheck();
    await press(page, 'Update');
    await becomes(sheets, 0);
    await page.locator('.to-bible').click();
    assert.equal(await page.locator('.bible-category', {hasText: 'Records'}).count(), 0);
    await page.locator('.back').click();
    await page.locator('.back').click();
    await becomes(sheets, 1);
  });
  test('mods see with `data-held` what holds a button', async t => {
    const mods = await loadFolder(t, {
      'look/mod.json': '{}', 'look/style.css': '.back { --look: up; &:hover { --look: over; } &[data-held] { --look: down; } }',
    });
    const lookOf = page => () => page.locator('.back').evaluate(button => getComputedStyle(button).getPropertyValue('--look'));
    const {page} = await open(t, desktop, {mods}), look = lookOf(page), {x, y} = await page.locator('.back').boundingBox();
    // Only the looks count here. A release of the left button would open the menu.
    await page.evaluate(() => window.addEventListener('click', event => event.stopPropagation(), {capture: true}));
    const over = (by = 10) => page.mouse.move(x + by, y + 10), away = () => page.mouse.move(x + 500, y + 300);
    for (const button of ['left', 'right', 'middle']) {
      const seen = [];
      for (const step of [over, () => page.mouse.down({button}), () => over(15), away, over, () => page.mouse.up({button}), away]) {
        await step();
        seen.push(await look());
      }
      assert.deepEqual(seen, ['over', 'down', 'down', 'up', 'over', 'over', 'up'], button);
    }
    await over();
    await page.mouse.down();
    await page.locator('.back').evaluate(button => { button.disabled = true; });
    await page.mouse.up();
    await page.locator('.back').evaluate(button => { button.disabled = false; });
    assert.equal(await look(), 'over', 'a button that was disabled meanwhile is not held for ever');

    const {page: touched} = await open(t, phone, {mods}), touchLook = lookOf(touched), box = await touched.locator('.back').boundingBox();
    const finger = await touched.context().newCDPSession(touched), at = (by = 0) => [{x: box.x + box.width / 2 + by, y: box.y + box.height / 2}];
    const touch = (type, touchPoints = []) => finger.send('Input.dispatchTouchEvent', {type, touchPoints});
    await touch('touchStart', at());
    await becomes(touchLook, 'down');
    await touch('touchMove', at(30));
    await becomes(async () => await touchLook() === 'down', false, 'a drag is no press');
    await touch('touchEnd');
  });
  test('a mod has other sounds where it is on', async t => {
    const mods = await loadFolder(t, {
      'loud/mod.json': '{}',
      'loud/client.tsx': `import {sounds} from '${source}/mods/api'; export default {sounds: {[sounds.click]: '/audio/start-game.mp3?loud'}};`,
    });
    const {page} = await open(t, desktop, {mods});
    await page.evaluate(() => { HTMLMediaElement.prototype.play = async function () { window.played = this.src.split('/').at(-1); }; });
    const enter = async () => {
      await page.locator('input:visible').first().press('Enter');
      return page.evaluate(() => window.played);
    };
    await page.locator('.back').click();
    assert.equal(await enter(), 'start-game.mp3?loud');
    await page.locator('.back').click();
    await page.locator('.to-settings').click();
    await page.locator('[data-mod="loud"] > fieldset input').uncheck();
    await page.locator('.back').click();
    assert.equal(await enter(), 'click.mp3');
  });
  test('the menu has the styles of modes, and rooms of other modes do not', async t => {
    const app = await open(t, desktop, {mods: await loadSamples('', 'sample')}), {page} = app;
    const sheets = () => page.evaluate(() => document.adoptedStyleSheets.length);
    assert.equal(await sheets(), 1);
    await enterRoom(app, 'training');
    await becomes(sheets, 0);
    for (const count of [1, 0]) {
      await press(page, /^Mods/);
      await page.locator('[data-mod="sample"] input[type="checkbox"]').first().setChecked(count === 1);
      await press(page, 'Update');
      await becomes(sheets, count);
    }
    await page.locator('.back').click();
    await becomes(sheets, 1);
  });
  test('the mods of a room do not cover the battle when it begins', async t => {
    const app = await open(t, desktop, {mods: await loadSamples('sample')}), {page, store, rooms} = app, path = await enterRoom(app, 'private');
    const {page: friend} = await visit(t, phone, app, {name: 'Friend'}), [, mode, , roomId] = path.split('/');
    await enterRoom({...app, page: friend}, 'private');
    for (const {id} of store.get(path).users) rooms.invoke('make-entry', id, {mode, roomId});
    await press(friend, 'Mods (1)');
    await friend.locator('.mod-settings').waitFor();
    await press(page, 'Start Battle');
    await friend.locator('.battle').waitFor();
    assert.equal(await friend.locator('.mod-settings').count(), 0);
  });
  test('Training has a Mods button and remembers what was chosen', async t => {
    for (const size of [desktop, phone]) {
      const app = await open(t, size, {mods: await loadSamples('', 'numbers,sample')}), {page} = app;
      const enter = async () => {
        await press(page, /Training/);
        await page.getByRole('button', {name: 'Start Battle'}).waitFor();
      };
      await enter();
      await press(page, 'Mods (0)');
      await page.locator('[data-mod="numbers"] input[type="checkbox"]').check();
      await page.locator('[data-mod="numbers"] input[type="number"]').first().fill('55');
      await press(page, 'Update');
      await page.getByRole('button', {name: 'Mods (1)'}).waitFor();
      await page.locator('.back').click();
      await enter();
      await page.getByRole('button', {name: 'Mods (1)'}).waitFor();
      await page.reload();
      await page.locator('input:visible').first().press('Enter');
      await enter();
      await page.getByRole('button', {name: 'Mods (1)'}).waitFor();
      const [button, start, count] = (await Promise.all(['.mods-button', '.main-action', '.training-count'].map(name => boxes(page, name)))).flat();
      assert.ok(!overlap(button, start) && !overlap(button, count));
      await press(page, 'Start Battle');
      await becomes(async () => (await seen(page)).players.map(({stats}) => stats[0]).every(hp => hp === 55), true);
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('godfield')).trainingMods.mods), {'numbers': true});
      assert.deepEqual(app.errors, []);
    }
    const {page} = await open(t, desktop);
    await press(page, /Training/);
    await page.getByRole('button', {name: 'Start Battle'}).waitFor();
    assert.equal(await page.locator('.mods-button').count(), 0);
  });
  test('buttons of several mods share the space', async t => {
    const client = names => `import {RoomButton} from '${source}/mods/api';
      export default {roomButtons: ${JSON.stringify(names)}.map(name => () => <RoomButton action={() => {}}>{name}</RoomButton>)};`;
    const mods = await loadFolder(t, {
      'one/mod.json': '{}', 'one/data.json': '{"rules": {"startingMp": 11}}', 'one/client.tsx': client(['A']),
      'two/mod.json': '{}', 'two/data.json': '{"rules": {"startingHp": 41}}', 'two/client.tsx': client(['B', 'C', 'D', 'E', 'F']),
    });
    for (const size of [desktop, phone, {width: phone.height, height: phone.width}]) {
      const app = await open(t, size, {mods}), {page} = app;
      for (const mode of ['training', 'private']) {
        await enterRoom(app, mode);
        const buttons = await boxes(page, '.room-buttons > *');
        assert.equal(buttons.length, 8);
        if (mode === 'training') assert.ok(Math.abs(buttons[0].y - buttons[1].y) < 2 && buttons[1].x > buttons[0].x, 'Mods is beside the Apocalypse');
        const places = [...buttons, ...(await Promise.all(['.training-count', '.team-button', '.main-action'].map(name => boxes(page, name)))).flat()];
        places.forEach((place, index) => places.slice(index + 1).forEach(other => assert.ok(!overlap(place, other), `${mode} ${index} ${JSON.stringify(size)}`)));
        // An upright phone scrolls.
        assert.ok(buttons.every(({x, y, right, bottom}) => x >= 0 && y >= 0 && right <= size.width && (size === phone || bottom <= size.height)));
        for (const button of await page.locator('.room-buttons > :not(:disabled)').all()) await button.click({trial: true});
        await page.locator('.back').click();
      }
      assert.deepEqual(app.errors, []);
    }
  });
  test('players choose the mods of their interface in Settings', async t => {
    const mods = await loadMods(await folder(t, {
      '_default/plain/mod.json': '{}', '_default/plain/style.css': '.store-badges { display: none; }',
      'night/mod.json': '{}', 'night/style.css': ':root { --brand: #4fb598; }',
      'tint/mod.json': '{"name": "Tint"}',
      'tint/data.json': '{"settings": {"strong": {"name": "Strong", "default": false}, "tone": {"default": "red", "options": ["red", "blue"]}}}',
      'tint/style.css': ':root[data-tint-tone="blue"] { --page: blue; } :root[data-tint-strong="true"] { --mint: red; }',
      'tint/client.tsx': `
        import {after, modTools} from '${source}/mods/api';
        import {LanguageControl} from '${source}/screens/Settings';
        const mod = modTools('tint');
        export default {views: [after(LanguageControl, () => <b class="tint">{mod.settings.tone}</b>)]};`,
    }));
    for (const size of [desktop, phone]) {
      const app = await open(t, size, {mods}), {page} = app;
      const token = name => page.evaluate(name => getComputedStyle(document.documentElement).getPropertyValue(name), name);
      const home = async (query = '') => {
        await page.goto(`${page.url().split('?')[0]}${query}`);
        await page.locator('input:visible').first().waitFor();
      };
      const isOn = id => page.locator(`[data-mod="${id}"] > fieldset input`);
      await home();
      assert.equal(await page.locator('.store-badges:visible').count(), 0, 'a mod in mods/_default is on');
      assert.equal(await token('--brand'), '#008f6f', 'the others are off');
      await page.locator('.to-settings').click();
      assert.equal(await page.locator('.tint').count(), 0);
      await isOn('night').check();
      await isOn('tint').check();
      await becomes(() => token('--brand'), '#4fb598');
      assert.equal(await page.locator('.tint').innerText(), 'red');
      await page.locator('[data-mod="tint"] select').selectOption('blue');
      await page.getByRole('switch', {name: 'Strong'}).check();
      await becomes(async () => [await token('--page'), await token('--mint'), await page.locator('.tint').innerText()], ['blue', 'red', 'blue']);
      await isOn('plain').uncheck();
      await home();
      assert.deepEqual([await token('--page'), await token('--mint'), await token('--brand')], ['blue', 'red', '#4fb598'], 'the choice is kept');
      assert.equal(await page.locator('.store-badges:visible').count(), size.touch ? 0 : 1);
      await page.locator('input:visible').first().press('Enter');
      await enterRoom(app, 'private');
      assert.equal(await token('--page'), 'blue', 'it also counts in rooms');
      assert.equal(await page.locator('.mods-button').count(), 0, 'which cannot choose it');
      await home('?mods=off');
      assert.equal(await token('--brand'), '#008f6f');
      await page.locator('.to-settings').click();
      assert.equal(await page.locator('.player-mods').count(), 0);
      assert.deepEqual(app.errors, []);
    }
  });
  test('the mods of a room have headings, unless there is only one', async t => {
    const rules = '{"rules": {"startingHp": 50}}', mod = (id, category) => ({[`${id}/mod.json`]: JSON.stringify({name: id, category}), [`${id}/data.json`]: rules});
    const list = async (files, mode = 'Hidden Melee') => {
      const app = await open(t, desktop, {mods: await loadMods(await folder(t, files))}), {page} = app;
      await choose(page, mode);
      await press(page, 'Chant');
      await press(page, /^Mods \(/);
      const found = await page.locator('.mod-list :is(h3, .mod > fieldset span)').allInnerTexts();
      assert.deepEqual(app.errors, []);
      return found;
    };
    assert.deepEqual(await list({...mod('a'), ...mod('b', 'players'), ...mod('c', 'cards'), ...mod('d', 'cards')}), ['Cards', 'c', 'd', 'Players', 'b', 'Other', 'a']);
    assert.deepEqual(await list({...mod('a', 'rules'), ...mod('b', 'rules')}), ['a', 'b']);
    const own = {'_default/own/mod.json': '{"name": "own", "onlyInOwnModes": true}', '_default/own/data.json': '{"settings": {"hp": {"default": 5}}, "modes": {"own": {"name": "Own", "base": "private"}}}'};
    assert.deepEqual(await list({...own, ...mod('a', 'rules'), ...mod('b', 'cards')}, 'Own'), ['own', 'Cards', 'b', 'Rules', 'a'], 'the mode comes first');
  });
  test('no menu has a mod that is not listed', async t => {
    const manifest = '{"listed": false}', mode = '{"modes": {"MODE": {"name": "MODE", "base": "private"}}}';
    const app = await open(t, desktop, {mods: await loadMods(await folder(t, {
      '_default/look/mod.json': manifest, '_default/look/style.css': ':root { --brand: red; }',
      '_default/rules/mod.json': manifest, '_default/rules/data.json': '{"rules": {"startingHp": 50}}',
      '_default/shown/mod.json': manifest, '_default/shown/data.json': mode.replaceAll('MODE', 'shown'),
      'hidden/mod.json': manifest, 'hidden/data.json': mode.replaceAll('MODE', 'hidden'),
      'off/mod.json': manifest, 'off/style.css': ':root { --page: blue; }',
      'helper/mod.json': manifest, 'helper/style.css': ':root { --mint: red; }',
      'user/mod.json': '{"requires": ["helper"]}', 'user/style.css': '',
    }))}), {page} = app;
    const tokens = () => page.evaluate(() => ['--brand', '--page', '--mint'].map(name => getComputedStyle(document.documentElement).getPropertyValue(name)));
    assert.equal(await page.locator('.mode-card').count(), 4, 'the mode in mods/_default is in the menu');
    await page.goto(page.url());
    await page.locator('.to-settings').click();
    assert.deepEqual(await page.locator('.mod').evaluateAll(all => all.map(({dataset}) => dataset.mod)), ['user']);
    const [, pageColor, mint] = await tokens();
    assert.deepEqual([pageColor === 'blue', mint === 'red'], [false, false]);
    await page.locator('[data-mod="user"] input').check();
    await becomes(tokens, ['red', pageColor, 'red']);
    await page.goto(page.url());
    await page.locator('input:visible').first().press('Enter');
    await enterRoom(app, 'training');
    assert.equal(await page.locator('.mods-button').count(), 0);
    assert.deepEqual(app.errors, []);
  });
  test('the menu has the modes of mods that are on by default, and those that the player adds', async t => {
    const added = ['Thunderstorm', 'Storm Royale'];
    for (const size of [desktop, phone]) for (const isDefault of [true, false]) {
      const app = await open(t, size, {mods: await loadSamples(...isDefault ? ['sample'] : ['', 'sample'])}), {page} = app;
      const menu = () => page.locator('.mode-card .mode-name').allInnerTexts();
      const before = await menu(), original = before.filter(name => !added.includes(name));
      assert.deepEqual([original.length, before.length], [3, isDefault ? 5 : 3]);
      if (size === phone) {
        const card = page.locator('.mode-card').last();
        assert.equal(Math.round((await card.boundingBox()).width), 375, 'cards keep their size');
        assert.equal(await page.locator('.shell-body').evaluate(body => body.scrollHeight > body.clientHeight), isDefault, 'too many modes scroll');
      }
      await page.goto(page.url());
      await page.locator('.to-settings').click();
      const modes = page.getByRole('region', {name: 'Game Modes'});
      assert.deepEqual(await modes.getByRole('switch').evaluateAll(all => all.map(({checked}) => checked)), [isDefault, isDefault]);
      await modes.getByRole('switch', {name: 'Storm Royale'}).click();
      await page.goto(page.url());
      await page.locator('input:visible').first().press('Enter');
      await page.locator('.mode-card').first().waitFor();
      assert.deepEqual(await menu(), [...original, isDefault ? 'Thunderstorm' : 'Storm Royale'], 'the choice is kept');
      await page.goto(`${page.url().split('?')[0]}?mods=off`);
      await page.locator('input:visible').first().press('Enter');
      await page.locator('.mode-card').first().waitFor();
      assert.deepEqual(await menu(), original);
      assert.deepEqual(app.errors, []);
    }
  });
  test('a mod that fails does not stop the game', async t => {
    const mods = await loadFolder(t, {
      'broken/mod.json': '{}',
      'broken/client.tsx': `
        import {after, wrap, type ClientMod} from '${source}/mods/api';
        import {Training} from '${source}/rooms/Training';
        import {ModeCard} from '${source}/screens/Menu';
        import {Gauge} from '${source}/battle/BattlePage';
        export default {
          views: [
            wrap(Training, () => () => { throw new Error('view'); }),
            wrap(ModeCard, () => { throw new Error('change'); }),
            after(Gauge, () => <b class="added">Added</b>),
          ],
          events: {
            startGame: () => { throw new Error('event'); },
            advanceGF: async (event, battle, next) => { await next(); throw new Error('later'); },
          },
        } satisfies ClientMod;`,
    });
    const app = await open(t, desktop, {mods, speed: 8}), {page} = app;
    await enterRoom(app, 'training');
    await press(page, 'Start Battle');
    await page.locator('.command-button').waitFor();
    await page.locator('.added').waitFor();
    for (const problem of ['view', 'change', 'event', 'later']) {
      assert.ok(app.logs.some(text => text.startsWith('[broken]') && text.includes(problem)), `${problem}: ${app.logs}`);
    }
    assert.deepEqual(app.errors, []);
  });
  test('mistakes stop the server and name the file', async t => {
    for (const [files, message] of [
      [{'client.tsx': `import {after} from '${source}/mods/api';\nimport {Trainin} from '${source}/rooms/Training';\nexport default {views: [after(Trainin, () => null)]};`}, /client\.tsx:2.*No matching export.*Trainin/s],
      [{'client.tsx': 'export const views = [];'}, /No matching export.*default/s],
      [{'style.css': ':root { --brand: red;\n.a { colr: red; }'}, /style\.css:2.*colr/s],
    ]) {
      const mods = await loadFolder(t, {'wrong/mod.json': '{}', ...Object.fromEntries(Object.entries(files).map(([name, text]) => [`wrong/${name}`, text]))});
      await assert.rejects(createServer({botInterval: 0, mods}), message);
    }
  });
});

const source = fileURLToPath(new URL('../src', import.meta.url));
/** Loads mods from a folder inside the repository, where their imports are found. */
const loadFolder = async (t, files) => loadMods((await folder(t, files)).map(mod => ({...mod, isDefault: true})));
async function folder(t, files) {
  const root = fileURLToPath(new URL('../../dist/', import.meta.url));
  await mkdir(root, {recursive: true});
  const directory = await mkdtemp(join(root, 'test-mods-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(directory, path)), {recursive: true});
    await writeFile(join(directory, path), content);
  }
  return findMods(directory, undefined);
}
