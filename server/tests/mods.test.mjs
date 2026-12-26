// Runs in its own process: added curses join a list that the whole engine shares.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, symlink, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import Ajv from 'ajv';
import { AccountService } from '../accounts.ts';
import { bundleClient } from '../client-bundle.ts';
import { HttpError, requireValue } from '../errors.ts';
import { Battle, openBattle, startBattle } from '../battle/battle.ts';
import { engine, itemCatalog } from '../engine.ts';
import { createServer } from '../http/server.ts';
import { findMods } from '../mod-files.ts';
import { loadMods } from '../mods.ts';
import { dataSchema, manifestSchema } from '../mods/schema.ts';
import { battleWith, cardId, loadDefaults, loadSamples, playOut, samples, twoPlayers, withMods } from './mod-fixtures.mjs';
import { Random } from '../random.ts';
import { RoomService } from '../rooms/service.ts';
import { Store } from '../store.ts';

const sample = () => loadSamples('sample');
/** A server for one test. */
async function serve(t, options) {
  const created = await createServer({ botInterval: 0, ...options });
  t.after(() => created.server.close());
  return created;
}

test('without mods/_default nothing is on, and MODS picks what is loaded', async () => {
  await withMods({ 'one/mod.json': {}, 'one/data.json': {}, 'two/mod.json': {}, 'two/data.json': {}, '_default/three/mod.json': {}, '_default/three/data.json': {}, '.git/config': '' }, (directory) => {
    const found = (selection) => findMods(directory, selection).map(({ id, isDefault }) => [id, isDefault]);
    assert.deepEqual(found(), [['one', false], ['three', true], ['two', false]]);
    assert.deepEqual(found('two'), [['two', false]]);
    assert.deepEqual(found(''), []);
    assert.throws(() => found('nope'), /"nope" is not in/);
  });
  assert.deepEqual(findMods('/nowhere', undefined), [], 'the folder may be missing');
});

test('rooms start with the mods in mods/_default, and only with those', () => withMods({
  '_default/a/mod.json': {}, '_default/a/data.json': { rules: { startingHp: 50 } },
  '_default/both/mod.json': { name: 'The one in _default' }, '_default/both/data.json': { rules: { startingMp: 20 } },
  '_default/README.md': '',
  'both/mod.json': {}, 'both/data.json': { rules: { startingMp: 30 } },
  'off/mod.json': {}, 'off/data.json': { rules: { startingCp: 1 } },
  '.hidden/mod.json': {}, '.hidden/data.json': { rules: { maxTeams: 3 } },
  'theme/mod.json': {}, 'theme/style.css': '',
  'needs/mod.json': { requires: ['off'] }, 'needs/style.css': '',
  '_default/look/mod.json': {}, '_default/look/style.css': '', '_default/look/data.json': { settings: { size: { default: 3 } } },
  'words/mod.json': {}, 'words/i18n/en.json': { home: { userName: 'Hero' } },
  'mode/mod.json': {}, 'mode/server.ts': "export default { modes: { friends: { base: 'private' } }, queries: { ask: () => ({}) } };",
}, async (directory) => {
  await symlink('../.hidden', join(directory, '_default/linked'));
  await symlink('../gone', join(directory, '_default/broken'));
  const on = (mods, mode = 'private') => mods.variant(mode).setup.mods;
  const mods = await loadMods(findMods(directory, undefined));
  assert.deepEqual(mods.content.mods.map(({ id, chosenBy, isDefault }) => [id, chosenBy, isDefault]), [
    ['a', 'room', true], ['both', 'room', true], ['linked', 'room', true], ['look', 'player', true], ['mode', 'nobody', false],
    ['off', 'room', false], ['needs', 'player', false], ['theme', 'player', false], ['words', 'player', false],
  ]);
  assert.equal(mods.content.mods.find(({ id }) => id === 'both').name, 'The one in _default');
  for (const mode of ['training', 'private', 'duel']) assert.deepEqual(on(mods, mode), ['a', 'both', 'linked', 'mode']);
  assert.deepEqual(mods.variant('private', { mods: ['theme', 'off'] }).setup.mods, ['mode', 'off'], 'a room cannot choose for the players');
  assert.deepEqual(on(await loadMods(findMods(directory, 'a,off'))), ['a'], 'MODS picks what is loaded, not what is on');
}));

test('a mod that is linked from elsewhere can change the interface', () => withMods({
  'client.tsx': "import { Fit, RoomButton } from '#modern/mods/api.ts';\nexport default { roomButtons: [() => <RoomButton action={() => {}}><Fit>From afar</Fit></RoomButton>] };",
}, async (directory) => {
  const link = join(import.meta.dirname, '../../dist/linked-mod');
  await mkdir(join(link, '..'), { recursive: true });
  await symlink(directory, link);
  try {
    const files = await bundleClient([{ id: 'linked', directory: link }]);
    assert.match(files['main.js'], /From afar/);
  } finally {
    await unlink(link);
  }
}));

test('nobody can change a mod that is not listed', () => withMods({
  '_default/always/mod.json': { listed: false }, '_default/always/data.json': { settings: { hp: { default: 50 } }, rules: { startingHp: 'settings.hp' } },
  'helper/mod.json': { listed: false }, 'helper/data.json': { rules: { startingMp: 20 } },
  'user/mod.json': { requires: ['helper'] }, 'user/data.json': { rules: { startingCp: 1 } },
}, async (directory) => {
  const mods = await loadMods(findMods(directory, undefined)), on = (choice) => mods.variant('private', choice).setup;
  assert.deepEqual(on().mods, ['always']);
  assert.deepEqual(on({ mods: ['helper'], settings: { always: { hp: 60 } } }), on());
  assert.deepEqual(on({ mods: ['user'] }).mods, ['always', 'helper', 'user'], 'another mod brings it');
}));

test('mods/settings.json changes what settings start with', async () => {
  const files = { 'm/mod.json': {}, 'm/data.json': { settings: { hp: { default: 50 }, isOn: { default: true } }, rules: { startingHp: 'settings.hp' } }, '_default/link/mod.json': { requires: ['m'] }, '_default/link/data.json': { rules: {} } };
  const load = (settings) => withMods({ ...files, 'settings.json': settings }, async (directory) => loadMods(findMods(directory, undefined)));
  const mods = await load({ m: { hp: 70 } }), hp = (mode, choice) => mods.variant(mode, choice).setup.rules.startingHp;
  assert.equal(hp('duel'), 70);
  assert.equal(hp('private', { mods: ['m'], settings: { m: { hp: 60 } } }), 60, 'owners of rooms can still change it');
  await assert.rejects(load({ n: {} }), /mods\/settings.json: unknown mod "n"/);
  await assert.rejects(load({ m: { hq: 1 } }), /mods\/settings.json: m: unknown setting "hq" \(did you mean "hp"\?\)/);
  await assert.rejects(load({ m: { hp: 'many' } }), /mods\/settings.json: m: hp cannot be "many"/);
});

test('required mods load first, and cycles are reported', () => withMods({
  'a/mod.json': { requires: ['b'] },
  'b/mod.json': {},
  'c/mod.json': {},
  'x/mod.json': { requires: ['y'] },
  'y/mod.json': { requires: ['x'] },
  ...Object.fromEntries(['a', 'b', 'c'].map((id) => [`${id}/data.json`, {}])),
}, (directory) => {
  assert.deepEqual(findMods(directory, 'a,b,c').map(({ id }) => id), ['b', 'a', 'c']);
  assert.throws(() => findMods(directory, 'x'), /mods\/x\/mod.json: requires itself: x → y → x/);
}));

test('without mods the battle keeps the original catalog', async () => {
  const mods = await loadMods([]);
  const { battle } = battleWith(mods, 'training', []);
  assert.deepEqual(battle.catalog.models, itemCatalog.models);
  assert.equal(mods.contentKey, '');
});

test('card content is checked when mods load', () => withMods({
  'bad/mod.json': {},
  'bad/server.ts': "export default { cards: { x: { category: 'weapons', element: 'typo' } } };",
  'names/mod.json': {},
  'names/i18n/en.json': { cards: { 'weapons/typo': 'X' } },
}, async (directory) => {
  await assert.rejects(loadDefaults(directory, 'bad'), /mods\/bad\/server.ts: cards.x.element: unknown element "typo"/);
  await assert.rejects(loadDefaults(directory, 'names'), /Unknown card: weapons\/typo/);
}));

test('mods change original cards and each other, limit cards to modes, and stack battle overrides', () => withMods({
  'one/mod.json': {},
  'one/server.ts': `export default {
    patches: { 'weapons/saver-rod': { atk: 33 } },
    cards: { 'only-duel': { category: 'weapons', atk: 1, giftRate: 5, modes: ['duel'] } },
    extendBattle: (Base) => class extends Base { get order() { return ['one']; } },
  };`,
  'two/mod.json': { requires: ['one'] },
  'two/server.ts': `export default {
    patches: { 'one/only-duel': { atk: 7 } },
    extendBattle: (Base) => class extends Base { get order() { return [...super.order, 'two']; } },
  };`,
}, async (directory) => {
  const mods = await loadDefaults(directory, undefined);
  const { battle } = battleWith(mods, 'duel', []);
  assert.deepEqual(battle.order, ['one', 'two']);
  assert.equal(battle.catalog.find((card) => card.key === 'weapons/saver-rod').attack, 33);
  const added = battle.catalog.find((card) => card.key === 'one/only-duel');
  assert.equal(added.attack, 7);
  assert.equal(added.id, itemCatalog.length + 1);
  assert.equal(battleWith(mods, 'private', []).battle.catalog.findById(added.id), null);
  assert.equal(itemCatalog.find((card) => card.imageName === 'saver-rod').attack, 2, 'the shared catalog is untouched');
}));

test('a targeted ability resolves on its target and reaches the next enemy', async () => {
  const { battle, game, attacker, defender } = battleWith(await sample(), 'training', ['sample/lightning-jar']);
  battle.submit(attacker.userId, { itemIds: [1], targetPlayerId: defender.id });
  battle.submit(defender.userId, {});
  assert.equal(defender.hp, 32);
  assert.ok(game.events.some((event) => event.action === 'dealDamage' && event.shownPlayerId === defender.id));
});

test('hit and defense abilities run with the added curse', async () => {
  const mods = await sample();
  const { battle, attacker, defender } = battleWith(
    mods, 'training', ['sample/thunder-rod', 'sample/thunder-rod'], ['sample/rubber-boots'],
  );
  battle.rules = { ...battle.rules, guardianActionPercent: 0 };
  battle.submit(attacker.userId, { itemIds: [1], targetPlayerId: defender.id });
  battle.submit(defender.userId, {});
  assert.equal(defender.hp, 34);
  assert.deepEqual(defender.curses, ['static']);
  battle.submitPlayerCommand(defender.id, { itemIds: [0, 1] });
  defender.items.push({ id: 9, modelId: cardId(battle, 'sample/rubber-boots') });
  battle.submit(attacker.userId, { itemIds: [2], targetPlayerId: defender.id });
  battle.submit(defender.userId, { itemIds: [9] });
  assert.equal(defender.hp, 34 - (6 - 4 + 2));
  assert.deepEqual(defender.curses ?? [], []);
  assert.equal(engine.isMildCurse('static'), true);
});

test('an unusual start is described to clients and a usual one is not', async () => {
  const mods = await sample();
  const start = (mode) => startBattle(twoPlayers, { random: new Random(2), BattleClass: mods.variant(mode).BattleClass }).events[0];
  assert.deepEqual(start('training'), { action: 'startGame' });
  const unusual = start('thunderstorm');
  assert.equal(unusual.itemCount, 12);
  assert.deepEqual(unusual.players.map(({ hp }) => hp), [60, 60]);
  assert.equal('items' in unusual.players[0], false);
});

test('bots finish games with mod cards in every kind of mode', async () => {
  const mods = await sample();
  const played = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    playOut(mods.variant(seed % 2 ? 'thunderstorm' : 'training').BattleClass, seed, 2 + seed % 5, (battle) => {
      for (const { items } of battle.game.events) items?.forEach(({ modelId }) => played.add(battle.getItemDefinition(modelId).key));
    });
  }
  for (const key of ['sample/thunder-rod', 'sample/lightning-jar', 'sample/rubber-boots']) {
    assert.ok(played.has(key), key);
  }
});

test('the server runs a mod mode, its action, its files and its content list', async (t) => {
  const mods = await sample();
  mods.mods.get('sample').actions = {
    // Each player can call one strike per game, on their turn.
    call: ({ mode, member, battle }) => battle((current) => {
      const player = current.requirePlayer(current.game.attackTurnPlayerId);
      const state = ((current.game.mods ??= {}).sample ??= { called: [] });
      requireValue(mode === 'thunderstorm' && player.userId === member.id && !state.called.includes(player.id), 403);
      state.called.push(player.id);
      const target = current.alive.find((other) => other !== player);
      current.forPlayer(target, () => current.applyDamage(target, 10));
      current.resolveDeaths();
    }),
  };
  const { server, store, rooms } = await serve(t, { mods });
  const { uid, token } = (await server.inject({ method: 'POST', url: '/api/auth' })).json();
  const call = (action, payload) => server.inject({
    method: 'POST', url: `/api/functions/${action}`, payload, headers: { authorization: `Bearer ${token}` },
  });
  const mode = 'thunderstorm';
  const { roomId } = (await call('create-room', { mode, userName: 'Zeus' })).json();
  assert.equal((await call('start-game', { mode, roomId, playerCount: 3, gf: null })).statusCode, 200);
  const path = `modes/${mode}/rooms/${roomId}`;
  const doc = await server.inject({ url: `/api/doc?path=${path}`, headers: { authorization: `Bearer ${token}` } });
  assert.equal(doc.json().game.players.length, 3);

  const room = store.getRoomForUpdate(path);
  delete room.game.attacks;
  room.game.attackTurnPlayerId = room.game.players.find((player) => player.userId === uid).id;
  store.set(path, room);
  assert.equal((await call('sample:call', { mode, roomId })).statusCode, 200);
  const { game } = store.get(path);
  assert.equal(game.updateCount, room.game.updateCount + 1);
  assert.equal(game.events[0].action, 'dealDamage');
  assert.deepEqual(game.mods.sample.called, [game.attackTurnPlayerId]);
  assert.equal((await call('sample:call', { mode, roomId })).statusCode, 403, 'only once per game');
  assert.equal((await call('sample:nope', { mode, roomId })).statusCode, 404);
  assert.equal((await call('create-room', { mode: 'nope', userName: 'Zeus' })).statusCode, 400);

  rooms.publishUserCounts();
  assert.deepEqual(store.get('status/user_count'), {
    training: 0, private: 0, duel: 0, thunderstorm: 1, 'storm-royale': 0,
  });

  const art = await server.inject({ url: '/images/items/weapons/thunder-rod.webp' });
  assert.equal(art.statusCode, 200);
  assert.equal(art.headers['cache-control'], 'no-cache');
  const original = await server.inject({ url: '/images/items/weapons/saver-rod.webp' });
  assert.equal(original.headers['cache-control'], 'max-age=2592000');
  assert.equal((await server.inject({ url: '/server.ts' })).statusCode, 404);

  const content = (await server.inject({ url: '/mods.json' })).json();
  assert.partialDeepStrictEqual(content.modes, {
    [mode]: { mod: 'sample', base: 'training' },
    'storm-royale': { mod: 'sample', base: 'duel', matchmaking: { waitSeconds: 13 } },
  });
  assert.equal(content.setups['storm-royale'].rules.devilPercent, 50);
  assert.equal(content.locales.sample.fr.cards['sample/thunder-rod'], 'Bâton de tonnerre');
  assert.equal(content.locales.sample.en.curseNames.static, 'Static', 'the names in data.json are the English texts');
});

test('a private mod mode keeps its rooms apart, and a mod can replace files, lineups and room logic', (t) => withMods({
  'm/mod.json': {},
  'm/public/images/logo.webp': 'not really an image',
  'm/server.ts': `export default {
    modes: { solo: { base: 'private' } },
    extendRooms: (Base) => class extends Base {
      invoke(action, userId, input) { return super.invoke(action, userId, { ...input, userName: 'Renamed' }); }
      lineup(room, mode, member, payload) {
        const users = super.lineup(room, mode, member, payload);
        return users ?? (mode === 'solo' ? [{ userId: member.id, name: member.name }, { name: 'Boss', isBot: true }] : null);
      }
    },
    onServer: (server) => server.get('/hello', async () => 'hi'),
  };`,
}, async (directory) => {
  const mods = await loadDefaults(directory, undefined);
  const { server, store, rooms } = await serve(t, { mods });
  const create = (mode, userId) => rooms.invoke('create-room', userId, { mode, userName: 'x', password: 'same' }).roomId;
  const solo = create('solo', 'u1');
  assert.notEqual(create('private', 'u2'), solo);
  assert.equal(create('solo', 'u3'), solo);
  rooms.invoke('start-game', 'u1', { mode: 'solo', roomId: solo });
  assert.deepEqual(
    store.get(`modes/solo/rooms/${solo}`).game.players.map(({ name }) => name).sort(), ['Boss', 'Renamed'],
  );
  assert.equal((await server.inject({ url: '/images/logo.webp' })).body, 'not really an image');
  assert.equal((await server.inject({ url: '/hello' })).body, 'hi');
}));

test('rooms are dropped when mod content changes, but accounts and records stay', async () => {
  const store = new Store();
  store.set('modes/training/rooms/r', { users: [] });
  store.set('records/u', { rating: 1600 });
  store.useContent('');
  assert.ok(store.get('modes/training/rooms/r'));
  store.useContent((await sample()).contentKey);
  assert.equal(store.get('modes/training/rooms/r'), null);
  assert.equal(store.get('records/u').rating, 1600);
});

test('queries need no room, and actions still do', (t) => withMods({
  'q/mod.json': {}, 'q/server.ts': `
    export default { queries: {
      who: ({ userId, data }) => ({ userId, data }),
      count: ({ rooms, userId }) => rooms.playerData('q', userId, { count: (rooms.playerData('q', userId).count ?? 0) + 1 }),
      late: async () => ({}),
      silent: () => {},
    }, actions: { act: () => ({}) } };`,
}, async (directory) => {
  const { server, rooms } = await serve(t, { mods: await loadDefaults(directory, undefined) });
  assert.deepEqual(rooms.invoke('q:who', 'user', { data: [1] }), { userId: 'user', data: [1] });
  assert.deepEqual(rooms.invoke('q:who', 'user', null), { userId: 'user', data: undefined });
  assert.equal(rooms.invoke('q:silent', 'user', {}), null);
  rooms.invoke('q:count', 'user', {});
  assert.equal(rooms.invoke('q:count', 'user', {}).count, 2);
  assert.throws(() => rooms.invoke('q:late', 'user', {}), /must not be async/);
  for (const name of ['q:act', 'q:toString', 'q:nope', 'other:who']) assert.throws(() => rooms.invoke(name, 'user', {}), HttpError, name);
}));

test('actions must be synchronous, and a refusal saves nothing', (t) => withMods({
  'm/mod.json': {},
  'm/server.ts': `import { HttpError } from '${new URL('../errors.ts', import.meta.url)}';
  export default { actions: {
    late: async ({ room }) => { room.mods = { m: 1 }; throw new HttpError(403); },
    refuse: ({ room }) => { room.mods = { m: 1 }; throw new HttpError(403); },
  } };`,
}, async (directory) => {
  const mods = await loadDefaults(directory, undefined);
  const { server, store, rooms } = await serve(t, { mods });
  const { roomId } = rooms.invoke('create-room', 'u1', { mode: 'training', userName: 'x' });
  for (const action of ['m:late', 'm:refuse']) {
    assert.throws(() => rooms.invoke(action, 'u1', { mode: 'training', roomId }));
    assert.equal(store.get(`modes/training/rooms/${roomId}`).mods, undefined);
  }
}));

test('a devil runs its own ability', () => withMods({
  'm/mod.json': {},
  'm/server.ts': `export default {
    abilities: { imp: {} },
    cards: { imp: { category: 'devils', ability: 'imp', appearanceRate: 1 } },
    extendBattle: (Base) => class extends Base {
      applyItemEffect(attacker, target, card, ...rest) {
        if (card.ability === 'imp') this.applyStatBoost(target, 'mp', 7);
        else super.applyItemEffect(attacker, target, card, ...rest);
      }
    },
  };`,
}, async (directory) => {
  const { battle, attacker, game } = battleWith(await loadDefaults(directory, undefined), 'training', []);
  const definition = battle.catalog.find((card) => card.key === 'm/imp');
  battle.deliverGift(attacker, { isDevilGift: true, definition, slot: battle.addSlot(attacker, definition.id) });
  assert.equal(attacker.mp, 17);
  assert.deepEqual(game.events.slice(-2).map((event) => event.action), ['useDevilItem', 'boostMP']);
}));

test('players only get their own cards, and what mods let them see', (t) => withMods({
  'open/mod.json': {},
  'open/server.ts': `export default { extendBattle: (Base) => class extends Base {
    canSeeHand(viewer, owner) { return !viewer || viewer.team === owner.team; }
  } }`,
}, async (directory) => {
  const { server, rooms, store } = await serve(t, { mods: await loadMods(findMods(directory)) });
  const base = await server.listen({ host: '127.0.0.1', port: 0 });
  const [a, b, c, watcher, stranger] = await Promise.all(Array.from({ length: 5 }, async () => (await fetch(`${base}/api/auth`, { method: 'POST' })).json()));
  const { roomId } = rooms.invoke('create-room', a.uid, { mode: 'private', userName: 'a', password: 'x' }), room = { mode: 'private', roomId };
  [b, c, watcher].forEach(({ uid }, index) => rooms.invoke('join-room', uid, { ...room, userName: `guest ${index}` }));
  [[a, 1], [b, 1], [c, 2]].forEach(([{ uid }, team]) => rooms.invoke('make-entry', uid, { ...room, team }));
  rooms.invoke('start-game', a.uid, room);
  const path = rooms.path('private', roomId), seatOf = ({ uid }) => store.get(path).game.players.find(({ userId }) => userId === uid)?.id;
  /** Whose cards somebody can read, in the hands and in the events, on both routes. */
  const readable = async ({ token }) => {
    const { body } = await fetch(`${base}/api/watch?path=${path}&token=${token}`), reader = body.getReader();
    const watched = JSON.parse(new TextDecoder().decode((await reader.read()).value).split('\n\n')[0].slice('data: '.length));
    await reader.cancel();
    assert.deepEqual(await (await fetch(`${base}/api/doc?path=${path}`, { headers: { authorization: `Bearer ${token}` } })).json(), watched);
    const { players, events } = watched.game, isKnown = ({ modelId }) => modelId > 0;
    assert.ok(players.every(({ items }) => items.length === 9));
    const inHands = players.filter(({ items }) => items.some(isKnown)).map(({ id }) => id);
    const inEvents = new Set(events.flatMap(({ playerId, player, item, items = player?.items ?? [item] }) => items.some((slot) => slot && isKnown(slot)) ? player?.id ?? playerId : []));
    assert.deepEqual([...inEvents].sort(), inHands);
    assert.equal(events.filter(({ action }) => action === 'secret').length, inHands.length);
    assert.equal(events.length, store.get(path).game.events.length);
    return inHands;
  };
  const publish = (mods, change = () => {}) => {
    const stored = store.getRoomForUpdate(path), { game } = stored;
    stored.setup = rooms.mods.variant('private', { mods }).setup;
    game.events = game.players.flatMap((player) => [
      { action: 'gift', playerId: player.id, item: player.items[0] }, { action: 'replaceItems', playerId: player.id, items: player.items },
      { action: 'syncPlayer', player }, { action: 'secret', secretOf: player.id },
    ]);
    change(game);
    store.set(path, stored);
  };
  const see = (...people) => people.map(seatOf).sort();
  publish([]);
  for (const one of [a, b, c]) assert.deepEqual(await readable(one), see(one));
  for (const one of [watcher, stranger]) assert.deepEqual(await readable(one), []);
  publish(['open']);
  for (const one of [a, b]) assert.deepEqual(await readable(one), see(a, b));
  assert.deepEqual(await readable(c), see(c));
  assert.deepEqual(await readable(watcher), see(a, b, c));
  assert.deepEqual(await readable(stranger), [], 'whoever is not in the room');
  // Everybody sees used miracles, and the order of hidden cards says nothing.
  publish([], ({ players }) => { for (const { items } of players) { items.reverse(); items[0].used = true; } });
  const { game } = await (await fetch(`${base}/api/doc?path=${path}`, { headers: { authorization: `Bearer ${stranger.token}` } })).json();
  for (const { items } of game.players) assert.deepEqual(items.map(({ id, modelId }) => [id, modelId > 0]), [1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => [id, id === 9]));
}));

test('room data depends on which cards a mode has', () => withMods({
  'm/mod.json': {},
  'm/server.ts': `export default { patches: { 'weapons/saver-rod': { modes: ['duel'] } } };`,
  'n/mod.json': {},
  'n/server.ts': `export default { patches: { 'weapons/saver-rod': { atk: 20 } } };`,
}, async (directory) => {
  assert.notEqual((await loadDefaults(directory, 'm')).contentKey, '');
  assert.equal((await loadDefaults(directory, 'n')).contentKey, '');
}));

test('added elements decide what defends against them and what they defend', () => withMods({
  'm/mod.json': {},
  'm/server.ts': `export default { elements: {
    iron: { color: '#777777', defendedBy: ['fire'], defends: ['wood'] },
    void: { color: '#222222', defendedBy: [] },
    mist: { color: '#dddddd' },
  } };`,
  'bad/mod.json': {},
  'bad/server.ts': "export default { elements: { fire: { color: '#000000' } } };",
}, async (directory) => {
  await loadDefaults(directory, 'm');
  const element = (key) => engine.allItemElements.find((value) => value.key === key) ?? null;
  const defends = (card, attack) => {
    const definition = Object.assign(Object.create(Object.getPrototypeOf(itemCatalog.models[0])), { element: element(card) });
    return definition.matchesCommandElement(element(attack));
  };
  assert.deepEqual(['fire', 'water', 'light', 'iron', undefined].map((card) => defends(card, 'iron')), [true, false, false, false, false]);
  assert.deepEqual(['wood', 'fire', 'water', undefined].map((attack) => defends('iron', attack)), [true, false, false, true]);
  assert.equal(defends('light', 'void'), false);
  assert.equal(defends(undefined, 'mist'), true);
  assert.equal(defends('stone', 'wood'), true, 'original elements are unchanged');
  await assert.rejects(loadDefaults(directory, 'bad'), /"fire" already exists/);
}));

test('an added guardian is summoned and acts with its cards', async () => {
  const { battle, game, attacker, defender } = battleWith(await sample(), 'training', ['sample/rubber-boots']);
  assert.ok(battle.guardianPool().includes('raijin'));
  assert.ok(!new Battle(game).guardianPool().includes('raijin'), 'games without mods keep the original guardians');
  battle.rules = { ...battle.rules, guardianActionPercent: 100 };
  defender.guardian = 'raijin';
  game.guardianPlayerIds = [defender.id];
  battle.submit(attacker.userId, { itemIds: [0, 1] });
  const attack = game.attacks?.[0] ?? game.attack;
  assert.equal(attack.guardian, 'raijin');
  assert.match(battle.getItemDefinition(attack.itemModelIds[0]).key, /^sample\/(spark|thunderclap|static-field)$/);
});

const endGame = ({ member, battle }) => battle((current) => {
  for (const player of current.alive.filter(({ userId }) => userId !== member.id)) {
    player.items = []; // An Ascension Bow would keep the game going.
    current.forPlayer(player, () => current.applyDamage(player, 99));
  }
  current.resolveDeaths();
});

test('a queue mode has its own matchmaking, records and ranking', async (t) => {
  const mods = await sample();
  const { server, store, rooms } = await serve(t, { mods });
  const mode = 'storm-royale';
  const join = (userId, lang) => rooms.invoke('create-room', userId, { mode, userName: userId, lang }).roomId;
  store.set('records/a', { rating: 5000 });
  const roomId = join('a', 'fr');
  assert.notEqual(rooms.invoke('create-room', 'd', { mode: 'duel', userName: 'd' }).roomId, roomId);
  assert.equal(join('b', 'ja'), roomId, 'the Royal Duel rating does not count here');
  const path = `modes/${mode}/rooms/${roomId}`;
  assert.equal(store.get(path).game, undefined);
  assert.equal(join('c'), roomId);
  const { game } = store.get(path);
  assert.deepEqual(game.players.map((player) => player.userId).sort(), ['a', 'b', 'c']);
  assert.equal(new Set(game.players.flatMap(({ name, alias }) => [name, alias])).size, 6);
  assert.notEqual(join('e'), roomId);

  mods.mods.get('sample').actions = { win: endGame };
  rooms.invoke('sample:win', 'c', { mode, roomId });
  const over = store.get(path).game;
  assert.equal(over.isOver, true);
  assert.deepEqual(['a', 'b', 'c'].map((id) => rooms.invoke('get-record', id, { mode })), [
    { rating: -16, gameCount: 1 }, { rating: -16, gameCount: 1 }, { rating: 16, gameCount: 1 },
  ]);
  assert.deepEqual(store.get(`modeRecords/${mode}/c`).matchedUserIds.sort(), ['a', 'b']);
  assert.deepEqual(store.get(`rankings/${mode}`).records.map(({ userId, rating }) => [userId, rating])
    // Equal ratings stay in the order of play, which is random.
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b)), [['c', 16], ['a', -16], ['b', -16]]);
  assert.equal(store.get('records/a').rating, 5000);

  const { token } = (await server.inject({ method: 'POST', url: '/api/auth' })).json();
  const read = (document) => server.inject({ url: `/api/doc?path=${document}`, headers: { authorization: `Bearer ${token}` } });
  assert.equal((await read(`rankings/${mode}`)).statusCode, 200);
  assert.equal((await read('rankings/thunderstorm')).statusCode, 403);
  assert.equal((await read(`modeRecords/${mode}/c`)).statusCode, 403);
});

test('bots take the free places of a queue, and abandoned rooms are skipped', async (t) => {
  const { server, store, rooms } = await serve(t, { mods: await sample() });
  const mode = 'storm-royale';
  const join = (userId) => rooms.invoke('create-room', userId, { mode, userName: userId }).roomId;
  const age = (path, seconds) => {
    store.docs.get(path).updatedAt = new Date(Date.now() - seconds * 1000).toISOString();
    store.rooms.get(path).queuedSince = Date.now() - seconds * 1000;
  };
  const abandoned = join('a');
  age(`modes/${mode}/rooms/${abandoned}`, 60);
  const roomId = join('b');
  assert.notEqual(roomId, abandoned);
  const path = `modes/${mode}/rooms/${roomId}`;
  age(path, 7);
  rooms.advanceBotTurns();
  assert.equal(store.get(path).game, undefined);
  age(path, 9);
  assert.equal(join('c'), roomId, 'a late player does not delay the bots');
  rooms.advanceBotTurns();
  assert.deepEqual(store.get(path).game.players.map(({ isBot = false }) => isBot).sort(), [false, false, true]);

  // Players who are gone run out of time without another client, and the game still counts.
  for (let turn = 0; turn < 3000 && !store.get(path).game.isOver; turn++) {
    const room = store.docs.get(path);
    room.game.updatedAt = new Date(Date.now() - 60_000).toISOString();
    rooms.advanceBotTurns();
  }
  assert.equal(store.get(path).game.isOver, true);
  assert.equal(rooms.invoke('get-record', 'b', { mode }).gameCount, 1);
  assert.throws(() => rooms.invoke('reset-game', 'b', { mode, roomId }), /403/);
});

test('queueing again gives up the old place, and losing to bots costs rating', async (t) => {
  const { server, store, rooms } = await serve(t, { mods: await sample() });
  const mode = 'storm-royale';
  const join = (userId) => rooms.invoke('create-room', userId, { mode, userName: userId }).roomId;
  const first = join('a');
  join('a');
  assert.deepEqual(store.get(`modes/${mode}/rooms/${first}`).users, []);
  const seats = [...store.roomDocuments()].flatMap(([, room]) => room.users.map(({ id }) => id));
  assert.deepEqual(seats, ['a']);

  rooms.recordDuel({ players: [
    { id: 1, name: 'a', userId: 'a', dead: true }, { id: 2, name: 'Bot', isBot: true },
  ] }, mode);
  assert.equal(rooms.invoke('get-record', 'a', { mode }).rating, -16);
});

test('the cards of a guardian can limit it to a mode', () => withMods({
  'm/mod.json': {},
  'm/server.ts': `export default {
    guardians: { local: { color: '#000000' } },
    cards: { tap: { category: 'guardians', guardian: 'local', atk: 1, guardianAttackRate: 1, modes: ['private'] } },
  };`,
}, async (directory) => {
  const mods = await loadDefaults(directory, undefined);
  const has = (mode) => battleWith(mods, mode, []).battle.guardianPool().includes('local');
  assert.deepEqual([has('private'), has('training')], [true, false]);
}));

test('a mode decides who can meet, and an unrated one keeps no records', (t) => withMods({
  'm/mod.json': {},
  'm/server.ts': `export default { modes: {
    pairs: {
      base: 'duel',
      matchmaking: { rated: false, canMatch: (joining, waiting) => waiting.every(({ name }) => name[0] === joining.name[0]) },
    },
    open: { base: 'duel', matchmaking: { rated: false } },
  } };`,
}, async (directory) => {
  const mods = await loadDefaults(directory, undefined);
  const { server, store, rooms } = await serve(t, { mods });
  const join = (mode, userId) => rooms.invoke('create-room', userId, { mode, userName: userId }).roomId;
  const roomId = join('pairs', 'x1');
  assert.notEqual(join('pairs', 'y1'), roomId);
  assert.equal(join('pairs', 'x2'), roomId);
  mods.mods.get('m').actions = { win: endGame };
  rooms.invoke('m:win', 'x1', { mode: 'pairs', roomId });
  assert.equal(store.get(`modes/pairs/rooms/${roomId}`).game.isOver, true);
  assert.equal(store.get('rankings/pairs'), null);
  assert.throws(() => rooms.invoke('get-record', 'x1', { mode: 'pairs' }));
}));

test('clients learn which cards each mode lacks', () => withMods({
  'm/mod.json': {},
  'm/server.ts': `export default {
    modes: { rods: { base: 'training', cards: (card) => card.key === 'weapons/saver-rod' || card.category.key === 'devils' } },
    patches: { 'weapons/saver-rod': { modes: ['rods', 'duel'] } },
  };`,
}, async (directory) => {
  const { setups } = (await loadDefaults(directory, undefined)).content;
  assert.deepEqual(setups.private.hiddenCards, ['weapons/saver-rod']);
  assert.deepEqual(setups.duel.hiddenCards, []);
  assert.ok(setups.rods.hiddenCards.length > 200);
  assert.ok(!setups.rods.hiddenCards.some((key) => key === 'weapons/saver-rod' || key.startsWith('guardians/')));
}));

const always = { id: 'global', name: 'Global', description: '', isDefault: false, isListed: true, requires: [], directory: '/nowhere' };
const all = async () => {
  const mods = await loadSamples('sample', 'numbers', [always]);
  mods.mods.get('sample').actions = {};
  mods.mods.get('sample').onGameOver = ({ rooms, winners }) => {
    for (const { userId } of winners.filter((winner) => winner.userId)) {
      const { wins = 0 } = rooms.playerData('sample', userId);
      rooms.playerData('sample', userId, { wins: wins + 1 });
    }
  };
  return mods;
};

/** A Hidden Melee whose owner is `a`, in which `b` is a guest. */
async function withRoom(mods, run, options = {}) {
  const created = await createServer({ botInterval: 0, mods, ...options });
  const { server, store, rooms } = created;
  try {
    const mode = 'private';
    const roomId = rooms.invoke('create-room', 'a', { mode, userName: 'a', password: 'p' }).roomId;
    const join = (userId) => rooms.invoke('join-room', userId, { mode, roomId, userName: userId });
    join('b');
    const path = `modes/${mode}/rooms/${roomId}`;
    const call = (action, userId, payload = {}) => rooms.invoke(action, userId, { mode, roomId, ...payload });
    return await run({ ...created, mode, roomId, path, call, join, room: () => store.get(path) });
  } finally {
    await server.close();
  }
}

test('mods can be on by default, off by default, or on wherever they are loaded', async () => {
  const { content } = await all();
  assert.deepEqual(content.mods.map(({ id, chosenBy, isDefault }) => [id, chosenBy, isDefault]), [
    ['sample', 'room', true], ['numbers', 'room', false], ['global', 'nobody', false],
  ]);
  assert.deepEqual(content.setups.private.mods, ['sample', 'global']);
});

test('the owner of a Hidden Melee chooses its mods and settings', async () => {
  const mods = await all();
  await withRoom(mods, ({ call, room, rooms, store, path }) => {
    const choose = (userId, chosen, settings) => call('set-mods', userId, { mods: chosen, settings });
    assert.throws(() => choose('b', []), /403/);
    choose('a', ['numbers'], { 'numbers': { startingHp: 500, maxStats: 700, illness: 'deadly', turnSeconds: 30 } });
    const { setup } = room();
    assert.deepEqual(setup.mods, ['numbers', 'global'], 'global mods stay on');
    assert.partialDeepStrictEqual(setup.rules, {
      startingHp: 500, maxHp: 700, maxMp: 700, maxCp: 700, turnSeconds: 30,
      diseases: [{ id: 'cold', damage: 2 }, { id: 'fever', damage: 4 }, { id: 'hell', damage: 10 }],
    });
    assert.ok(setup.hiddenCards.includes('sample/thunder-rod'), 'cards of a mod that is off are gone');

    call('make-entry', 'a', { team: 0 });
    call('make-entry', 'b', { team: 0 });
    call('start-game', 'a');
    assert.deepEqual(room().game.players.map(({ hp }) => hp), [500, 500]);
    assert.throws(() => choose('a', ['sample']), /400|403/, 'not during a game');
    // The battle follows the room and not the mode.
    const player = room().game.players.find(({ id }) => id === room().game.attackTurnPlayerId);
    const live = store.getRoomForUpdate(path);
    // The turn is spent on discarding a cap.
    Object.assign(live.game.players.find(({ id }) => id === player.id), {
      curses: ['hell'], items: [{ id: 1, modelId: itemCatalog.find((card) => card.imageName === 'leather-cap').id }],
    });
    store.set(path, live);
    rooms.random.chance = () => false; // No devil, and the disease stays as it is.
    call('submit-command', player.userId, { command: { itemIds: [0, 1] } });
    assert.equal(room().game.players.find(({ id }) => id === player.id).hp, 490);
  });
});

test('choices that make no sense fall back, and the usual choice changes nothing', async () => {
  const mods = await all();
  await withRoom(mods, ({ call, room }) => {
    call('set-mods', 'a', { mods: ['numbers', 'nope'], settings: {
      'numbers': { startingHp: 1e9, maxPlayers: '3', illness: 'typo', turnSeconds: 45.5, constructor: 1 },
      nope: { x: 1 },
    } });
    const { settings, rules } = room().setup;
    assert.deepEqual(Object.keys(settings), ['numbers', 'global']);
    assert.equal(settings['numbers'].startingHp, 40);
    assert.equal(Object.hasOwn(settings['numbers'], 'constructor'), false);
    assert.deepEqual(rules, engine.defaultRules);
    for (const bad of [undefined, 'sample', [1], null]) {
      assert.throws(() => call('set-mods', 'a', { mods: bad }), /400/);
    }
    assert.throws(() => call('set-mods', 'a', { mods: [], settings: [] }), /400/);
    assert.throws(() => call('set-mods', 'a', { mods: [], settings: { sample: 3 } }), /400/);
    call('set-mods', 'a', { mods: ['sample'] });
    assert.deepEqual(room().setup, mods.variant('private').setup);
  });
});

test('a smaller room drops entries, and nobody chooses the mods of a Royal Duel', async () => {
  await withRoom(await all(), ({ call, room, join, rooms }) => {
    join('c');
    call('make-entry', 'a', { team: 0 });
    call('make-entry', 'b', { team: 0 });
    call('make-entry', 'c', { team: 0 });
    call('set-mods', 'a', { mods: ['numbers'], settings: { 'numbers': { maxPlayers: 2 } } });
    assert.equal(room().entries.length, 2);
    assert.throws(() => call('make-entry', 'c', { team: 0 }));
    const mode = 'duel';
    const { roomId } = rooms.invoke('create-room', 'x', { mode, userName: 'x' });
    assert.throws(() => rooms.invoke('set-mods', 'x', { mode, roomId, mods: [] }), /400/);
  });
});

test('Training starts with the mods that the player asks for', async (t) => {
  t.mock.method(Battle.prototype, 'stepBots', () => {});
  const mods = await all();
  await withRoom(mods, ({ rooms, store }) => {
    const create = (choice, mode = 'training') => {
      const { roomId } = rooms.invoke('create-room', 'x', { mode, userName: 'x', password: `${Math.random()}`, ...choice });
      return { mode, roomId, setup: () => store.get(`modes/${mode}/rooms/${roomId}`).setup };
    };
    const usual = mods.variant('training').setup, settings = { 'numbers': { startingHp: 55, initialItems: 5 } };
    assert.deepEqual(create({}).setup() ?? usual, usual);
    const room = create({ mods: ['numbers', 'gone'], settings: { ...settings, gone: { x: 1 } } });
    assert.deepEqual(room.setup().mods, ['numbers', 'global']);
    assert.equal(room.setup().rules.startingHp, 55);
    rooms.invoke('set-mods', 'x', { ...room, mods: ['sample', 'numbers'], settings });
    assert.deepEqual(room.setup().mods, ['sample', 'numbers', 'global']);
    rooms.invoke('start-game', 'x', { ...room, playerCount: 3, gf: 100, lang: 'en' });
    const { game } = store.get(`modes/training/rooms/${room.roomId}`);
    assert.deepEqual(game.players.map(({ hp }) => hp), [55, 55, 55]);
    assert.throws(() => rooms.invoke('set-mods', 'x', { ...room, mods: [] }), /400|403/, 'not during a battle');
    assert.deepEqual(create({ mods: ['numbers'], settings }, 'private').setup() ?? mods.variant('private').setup, mods.variant('private').setup, 'only Training');
  });
});

test('more players and teams than in the original', async () => {
  await withRoom(await all(), ({ call, room, join }) => {
    const users = ['a', 'b', ...Array.from({ length: 14 }, (_, index) => `u${index}`)];
    users.slice(2).forEach(join);
    assert.throws(() => call('make-entry', 'a', { team: 7 }), /400|403/);
    call('set-mods', 'a', { mods: ['numbers'], settings: { 'numbers': { maxPlayers: 16, maxTeams: 8 } } });
    users.forEach((userId, index) => call('make-entry', userId, { team: 1 + index % 8 }));
    call('start-game', 'a');
    const { players } = room().game;
    assert.equal(players.length, 16);
    assert.equal(new Set(players.map(({ team }) => team)).size, 8);
  });
});

test('actions of a mod that is off are refused, and its battle code does not run', async () => {
  const mods = await all();
  mods.mods.get('sample').actions.test = () => ({ ok: true });
  await withRoom(mods, ({ call }) => {
    assert.deepEqual(call('sample:test', 'a'), { ok: true });
    call('set-mods', 'a', { mods: [] });
    assert.throws(() => call('sample:test', 'a'), /403/);
  });
  const off = mods.variant('private', { mods: [] }).BattleClass;
  const game = startBattle(twoPlayers, { random: new Random(3), BattleClass: off });
  const battle = new off(game, new Random(3));
  assert.deepEqual(battle.setup.mods, ['global']);
  assert.ok(!battle.guardianPool().includes('raijin'));
  game.players[0].curses = ['static'];
  battle.applyDamage(game.players[0], 5);
  assert.equal(game.players[0].hp, 35);
});

test('settings reach battles, rules, patches and modes', () => withMods({
  'm/mod.json': {},
  'm/server.ts': `export default {
    settings: { power: { default: 3, max: 50 }, on: { default: true } },
    cards: { club: { category: 'weapons', atk: 1, giftRate: 1 } },
    patches: ({ settings }) => ({ 'm/club': { atk: settings.m.power } }),
    rules: ({ settings }, rules) => settings.m.on ? { startingHp: rules.startingHp + settings.m.power } : {},
    extendBattle: (Base) => class extends Base { get power() { return this.setup.settings.m.power; } },
    modes: { friends: { base: 'private', rules: ({ settings }) => ({ turnSeconds: 10 + settings.m.power }) } },
  };`,
  'n/mod.json': { requires: ['m'] },
  'n/data.json': {},
}, async (directory) => {
  const mods = await loadMods(findMods(directory).map((mod) => ({ ...mod, isDefault: mod.id === 'm' })));
  const at = (mode, choice) => {
    const variant = mods.variant(mode, choice);
    const battle = new variant.BattleClass({ players: [], events: [] }, new Random(1));
    return [battle.rules.startingHp, battle.rules.turnSeconds, battle.power, battle.catalog.find((card) => card.key === 'm/club')?.attack];
  };
  assert.deepEqual(at('private'), [43, 60, 3, 3]);
  assert.deepEqual(at('friends'), [43, 13, 3, 3]);
  assert.deepEqual(at('private', { mods: ['m'], settings: { m: { power: 20, on: false } } }), [40, 60, 20, 20]);
  assert.deepEqual(at('private', { mods: [] }), [40, 60, undefined, undefined]);
  assert.deepEqual(mods.variant('private', { mods: ['n'] }).setup.mods, ['m', 'n'], 'required mods come along');
  assert.deepEqual(mods.variant('friends', { mods: [] }).setup.mods, ['m'], 'the mod of a mode stays on');
  assert.equal(mods.variant('private', { mods: ['m'] }), mods.variant('private'), 'the same choice is the same variant');
}));

test('rules are checked, and starting values stay below their maximum', () => withMods({
  'typo/mod.json': {},
  'typo/server.ts': 'export default { rules: { startHp: 1 } };',
  'range/mod.json': {},
  'range/server.ts': 'export default { rules: { maxPlayers: 40 } };',
  'ill/mod.json': {},
  'ill/server.ts': "export default { rules: { diseases: [{ id: 'typo', damage: 1 }] } };",
  'low/mod.json': {},
  'low/server.ts': 'export default { rules: { maxHp: 25, maxItems: 5 } };',
}, async (directory) => {
  await assert.rejects(loadDefaults(directory, 'typo'), /mods\/typo\/server.ts: rules: unknown field "startHp" \(did you mean "startingHp"\?\)/);
  await assert.rejects(loadDefaults(directory, 'range'), /rules.maxPlayers: must be from 2 to 16, not 40/);
  await assert.rejects(loadDefaults(directory, 'ill'), /rules.diseases\[0\].id: unknown curse "typo"/);
  const mods = await loadDefaults(directory, 'low');
  const { game, battle } = battleWith(mods, 'training', []);
  assert.deepEqual(game.players.map(({ hp }) => hp), [25, 25]);
  battle.applyStatBoost(game.players[0], 'hp', 50);
  assert.equal(game.players[0].hp, 25);
}));

test('old and new diseases follow the list in the rules', () => withMods({
  'm/mod.json': {},
  'm/server.ts': `export default {
    curses: { plague: { color: '#558800' } },
    rules: (room, { diseases }) => ({
      diseases: [...diseases.filter(({ id }) => id !== 'heaven'), { id: 'plague', damage: 20 }], diseaseWorsenPercent: 0,
    }),
  };`,
}, async (directory) => {
  const mods = await loadDefaults(directory, undefined);
  const { battle, game, attacker, defender } = battleWith(mods, 'training', []);
  battle.forPlayer(attacker, () => {
    battle.addCurse(attacker, 'cold');
    battle.addCurse(attacker, 'hell');
    assert.deepEqual(attacker.curses, ['hell'], 'only one at a time');
    battle.addCurse(attacker, 'hell');
    assert.deepEqual(attacker.curses, ['plague'], 'it gets worse');
  });
  battle.forPlayer(defender, () => battle.addCurse(defender, 'heaven'));
  assert.deepEqual(defender.curses ?? [], [], 'one that was taken out has no effect');
  battle.applyTurnDisease(attacker);
  assert.equal(attacker.hp, 20);
  battle.forPlayer(attacker, () => battle.addCurse(attacker, 'plague'));
  assert.equal(attacker.hp, 0, 'past the last one it kills');
  assert.equal(game.events.find(({ action }) => action === 'upgradeHeaven').curse, 'plague');
}));

test('added categories follow the rules of their base', () => withMods({
  'm/mod.json': {},
  'm/server.ts': `export default {
    categories: { tools: { base: 'weapons' } },
    cards: { hammer: { category: 'tools', atk: 12, giftRate: 1 } },
  };`,
  'bad/mod.json': {},
  'bad/server.ts': "export default { categories: { x: { base: 'typo' } } };",
}, async (directory) => {
  await assert.rejects(loadDefaults(directory, 'bad'), /categories.x.base: unknown category "typo"/);
  const mods = await loadDefaults(directory, 'm');
  const { battle, attacker, defender } = battleWith(mods, 'training', ['m/hammer']);
  const card = battle.catalog.find(({ key }) => key === 'm/hammer');
  assert.equal(card.category.key, 'weapons');
  assert.equal(card.shownCategory.key, 'tools');
  battle.submit(attacker.userId, { itemIds: [1], targetPlayerId: defender.id });
  battle.submit(defender.userId, {});
  assert.equal(defender.hp, 28);
}));

test('data about players outlives rooms, is private, and goes with the account', async () => {
  await withRoom(await all(), async ({ call, room, server, store, mods, rooms }) => {
    call('make-entry', 'a', { team: 0 });
    call('make-entry', 'b', { team: 0 });
    call('start-game', 'a');
    Object.assign(rooms.mods.mods.get('sample').actions, {
      win: endGame, refused(context) { endGame(context); throw new Error('refused'); },
    });
    assert.throws(() => call('sample:refused', 'b'), /refused/);
    assert.equal(store.get('playerData/sample/b'), null);
    call('sample:win', 'b');
    assert.equal(room().game.isOver, true);
    assert.deepEqual(store.get('playerData/sample/b'), { wins: 1 });
    assert.equal(store.get('playerData/sample/a'), null);

    const { uid, token } = (await server.inject({ method: 'POST', url: '/api/auth' })).json();
    const headers = { authorization: `Bearer ${token}` };
    const read = (path) => server.inject({ url: `/api/doc?path=${path}`, headers });
    store.set(`playerData/sample/${uid}`, { wins: 4 });
    assert.equal((await read(`playerData/sample/${uid}`)).json().wins, 4);
    assert.equal((await read('playerData/sample/b')).statusCode, 403);

    call('reset-game', 'a');
    ['a', 'b'].forEach((userId) => call('make-entry', userId, { team: 0 }));
    call('start-game', 'a');
    new AccountService(store).delete('b');
    assert.equal(store.get('playerData/sample/b'), null);
    call('sample:win', 'b');
    assert.equal(store.get('playerData/sample/b'), null, 'a later game does not bring it back');
  });
});

test('rooms from an earlier start follow the mods that are loaded now', async (t) => {
  const mods = await all();
  await withRoom(mods, async ({ call, path, store }) => {
    call('set-mods', 'a', { mods: ['sample', 'numbers'], settings: { 'numbers': { startingHp: 77 } } });
    const saved = store.getRoomForUpdate(path);
    saved.setup = { ...saved.setup, mods: ['sample', 'removed', 'numbers'], rules: { startingHp: 1 } };
    store.set(path, saved);
    const { server } = await serve(t, { mods, store });
    const { setup } = store.get(path);
    assert.deepEqual(setup.mods, ['sample', 'numbers', 'global']);
    assert.equal(setup.rules.startingHp, 77);
  });
});

test('clients can ask whether the mods changed', async (t) => {
  const tag = async (names) => {
    const { server } = await serve(t, { mods: await loadSamples(names) });
    const head = await server.inject({ method: 'HEAD', url: '/mods.json' });
    const get = await server.inject({ url: '/mods.json' });
    assert.equal(head.headers.etag, get.headers.etag);
    return head.headers.etag;
  };
  assert.ok(await tag('sample'));
  assert.equal(await tag('sample'), await tag('sample'));
  assert.notEqual(await tag('sample'), await tag('sample,numbers'));
});

test('bots finish games with unusual numbers', async () => {
  const mods = await all();
  const settings = [
    { startingHp: 999, maxStats: 999, initialItems: 36, maxItems: 36 },
    { startingHp: 5, maxStats: 10, initialItems: 1, maxItems: 9, illness: 'deadly' },
    { maxStats: 300, busyGuardians: true, illness: 'harmless', initialItems: 27, maxItems: 27 },
  ];
  for (let seed = 1; seed <= 30; seed++) {
    const { BattleClass, setup: { rules } } = mods.variant('private', {
      mods: ['sample', 'numbers'], settings: { numbers: settings[seed % 3], sample: { staticDamage: 9 } },
    });
    playOut(BattleClass, seed, 2 + seed % 15, ({ game }) => {
      for (const { hp, mp, cp, items } of game.players) {
        assert.ok(hp <= rules.maxHp && mp <= rules.maxMp && cp <= rules.maxCp && (items?.length ?? 0) <= rules.maxItems, `seed ${seed}`);
      }
    });
  }
});

test('a saved room whose settings no longer work goes back to the usual mods', (t) => withMods({
  'm/mod.json': {},
  'm/data.json': { settings: { teams: { default: 4 } }, rules: { maxTeams: 'settings.teams' } },
}, async (directory) => {
  const mods = await loadDefaults(directory, undefined);
  await withRoom(mods, async ({ path, store, call, room }) => {
    assert.throws(() => call('set-mods', 'a', { mods: ['m'], settings: { m: { teams: 50 } } }), /400/);
    const saved = store.getRoomForUpdate(path);
    // An earlier version of the mod allowed this.
    saved.setup = { mods: ['m'], settings: { m: { teams: 50 } }, rules: {}, patches: [], hiddenCards: [] };
    store.set(path, saved);
    const { server } = await serve(t, { mods, store });
    assert.equal(room().setup, undefined);
    assert.equal(room().users.length, 2);
  });
}));

test('data about players is only saved when the action goes through', async () => {
  const mods = await all();
  Object.assign(mods.mods.get('sample').actions, {
    add({ rooms, member, data }) {
      const { count = 0 } = rooms.playerData('sample', member.id);
      rooms.playerData('sample', member.id, { count: count + 1 });
      assert.equal(rooms.playerData('sample', member.id).count, count + 1, 'the action sees its own changes');
      if (data === 'refuse') throw new Error('refused');
    },
  });
  await withRoom(mods, ({ call, store, rooms }) => {
    const saved = () => store.get('playerData/sample/a')?.count;
    assert.throws(() => call('sample:add', 'a', { data: 'refuse' }), /refused/);
    assert.equal(saved(), undefined);
    call('sample:add', 'a');
    assert.throws(() => call('sample:add', 'a', { data: 'refuse' }), /refused/);
    assert.equal(saved(), 1);
    rooms.playerData('sample', 'a', { count: 7 });
    assert.equal(saved(), 7, 'outside actions it is saved at once');
  });
});

test('mistakes in the files of a mod are named', () => withMods({
  'typo/mod.json': { requries: [] }, 'typo/data.json': {},
  'rooms/mod.json': { rooms: 'always' }, 'rooms/data.json': {},
  'broken/mod.json': {}, 'broken/data.json': '{ "cards": ',
  'name/mod.json': {}, 'name/dta.json': {},
  'empty/mod.json': {},
  'none/data.json': {},
  'style/mod.json': {}, 'style/data.json': {}, 'style/styles.css': '',
  'text/mod.json': {}, 'text/i18n/en.json': { curseName: {} },
  'code/mod.json': {}, 'code/server.ts': 'export const cards = {};',
  'throws/mod.json': {}, 'throws/server.ts': "throw new Error('oops');",
  'needs/mod.json': { requires: ['lost'] }, 'needs/data.json': {},
  'Upper/mod.json': {}, 'Upper/data.json': {},
}, async (directory) => {
  for (const [id, message] of Object.entries({
    typo: /mods\/typo\/mod.json: unknown field "requries" \(did you mean "requires"\?\)/,
    rooms: /mods\/rooms\/mod.json: unknown field "rooms"/,
    broken: /broken\/data.json: .*JSON/,
    name: /mods\/name\/dta.json: unknown file "dta.json" \(did you mean "data.json"\?\)/,
    empty: /mods\/empty: has nothing besides mod.json/,
    none: /mods\/none: has no mod.json/,
    style: /mods\/style\/styles.css: unknown file "styles.css" \(did you mean "style.css"\?\)/,
    text: /mods\/text\/i18n\/en.json: curseName: unknown value "curseName" \(did you mean "curseNames"\?\)/,
    code: /mods\/code\/server.ts: needs "export default/,
    throws: /mods\/throws\/server.ts: oops/,
    needs: /mods\/needs\/mod.json: requires "lost", which is not in/,
    Upper: /mods\/Upper: the name of the folder can only have/,
    nope: /"nope" is not in/,
  })) await assert.rejects(async () => loadDefaults(directory, id), message, id);
}));

test('the engine and the bot player of a plugin only get the rooms without mods', async () => {
  const mods = await loadSamples('', 'numbers'), used = [];
  const rooms = new RoomService(new Store(), {
    random: new Random(1), mods,
    openBattle: (game, random) => { used.push('engine'); return openBattle(game, random); },
    botPlayer: { plays: () => true, see: () => used.push('see'), decide: async () => { used.push('decide'); return {}; } },
  });
  for (const [chosen, expected] of [[['numbers'], []], [[], ['decide', 'engine', 'see']]]) {
    const { roomId } = rooms.invoke('create-room', 'zeus', { mode: 'training', userName: 'Zeus' }), path = rooms.path('training', roomId);
    rooms.store.set(path, { ...rooms.store.getRoomForUpdate(path), setup: mods.variant('training', { mods: chosen }).setup });
    rooms.invoke('start-game', 'zeus', { mode: 'training', roomId, playerCount: 3, gf: null });
    const room = rooms.store.getRoomForUpdate(path);
    delete room.game.attacks;
    room.game.attackTurnPlayerId = room.game.players.find(({ isBot }) => isBot).id;
    rooms.publish('training', roomId, room);
    const before = room.game.updateCount;
    rooms.advanceBotTurns();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(rooms.store.get(path).game.updateCount, before + 1, 'a bot moved');
    assert.deepEqual([...new Set(used)].sort(), expected);
  }
});

test('dead bots make room, and never while the turn is about them', async () => {
  const game = startBattle([...twoPlayers, { name: 'C', isBot: true }], { random: new Random(1) });
  const battle = new Battle(game, new Random(1)), bot = game.players.find(({ isBot }) => isBot);
  while (battle.addPlayer({ isBot: true }));
  assert.equal(game.players.length, 16);
  assert.equal(new Set(game.players.map(({ name }) => name)).size, 16);
  assert.equal(battle.removePlayer(bot), false, 'they are alive');
  bot.dead = true;
  game.attackTurnPlayerId = bot.id;
  assert.equal(battle.addPlayer({ isBot: true }), null);
  game.attackTurnPlayerId = game.players.find(({ userId }) => userId).id;
  game.events = [];
  assert.equal(battle.addPlayer({ isBot: true }, 2).id, 17, 'an ID is never used again');
  assert.deepEqual(game.events.map(({ action }) => action), ['leave', 'join']);
  assert.equal(game.players.at(-1).items.length, 2);
  for (const player of game.players.slice(3)) player.dead = true;
  assert.ok(battle.removePlayer(game.players.at(-1)));
  assert.equal(battle.addPlayer({ isBot: true }).id, 18);
});

test('mods can stay out of all modes but their own', () => withMods(Object.fromEntries(['own', 'other', 'any'].flatMap((id) => [
  [`${id}/mod.json`, id === 'any' ? {} : { onlyInOwnModes: true }],
  [`${id}/data.json`, { rules: { startingHp: 50 }, ...(id !== 'any' && { modes: { [id]: { name: id, base: 'private' } } }) }],
])), async (directory) => {
  const mods = await loadDefaults(directory), wanted = { mods: ['any', 'other', 'own'] };
  assert.deepEqual(mods.content.mods.map(({ id, chosenBy }) => [id, chosenBy]), [['any', 'room'], ['other', 'mode'], ['own', 'mode']]);
  assert.deepEqual(['private', 'own', 'other'].map((mode) => mods.variant(mode, wanted).setup.mods), [['any'], ['any', 'own'], ['any', 'other']]);
}));

test('editors accept the files of a mod and mark mistakes', async () => {
  for (const [file, schema] of Object.entries({ 'data.json': dataSchema, 'mod.json': manifestSchema })) {
    const isValid = new Ajv({ strict: false }).compile(schema);
    for (const id of ['sample', 'numbers']) assert.ok(isValid(JSON.parse(await readFile(join(samples, id, file), 'utf8'))), JSON.stringify(isValid.errors));
    assert.equal(isValid({ typo: 1 }), false);
  }
});
