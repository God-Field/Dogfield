import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../http/server.ts';
import { ABSENCE_LIMITS } from '../rooms/presence.ts';
import { RoomService } from '../rooms/service.ts';
import { Random } from '../random.ts';
import { Store } from '../store.ts';

const { shown, queue, battle, room: roomLimit, emptyRoom, training } = ABSENCE_LIMITS;

/** Rooms with a clock that only moves with `pass`. */
function openRooms(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T00:00:00Z') });
  const store = new Store();
  const rooms = new RoomService(store, { random: new Random(1) });
  const pages = new Map();
  return {
    store, rooms,
    pass(ms) {
      t.mock.timers.tick(ms);
      rooms.checkPresence();
    },
    open(path, userId) { pages.set(`${path} ${userId}`, rooms.presence.connect(path, userId)); },
    close(path, userId) {
      pages.get(`${path} ${userId}`)();
      // The next check notices it.
      rooms.checkPresence();
    },
  };
}

/** A private room of these players, who all have it open. The first one owns it. */
function openPrivateRoom(t, ...names) {
  const app = openRooms(t);
  const { rooms, store } = app;
  const { roomId } = rooms.invoke('create-room', names[0], { mode: 'private', userName: names[0], password: 'x' });
  const path = rooms.path('private', roomId);
  const send = (action, userId, data = {}) => rooms.invoke(action, userId, { mode: 'private', roomId, ...data });
  for (const name of names) {
    app.open(path, name);
    send('join-room', name, { userName: name });
    send('make-entry', name);
  }
  return {
    ...app, path, send,
    room: () => store.get(path),
    names: () => store.get(path).users.map(({ name }) => name),
    owner: () => store.rooms.get(path).owner,
    isBot: (name) => store.get(path).game.players.find((player) => player.name === name).isBot === true,
    /** Makes it the turn of somebody. */
    giveTurn(name) {
      const room = store.getRoomForUpdate(path);
      room.game.attackTurnPlayerId = room.game.players.find((player) => player.name === name).id;
      store.set(path, room);
    },
  };
}

test('whoever closes the game in a lobby is shown as away and then dropped, and the next one owns the room', (t) => {
  const { pass, close, path, room, names, owner, send } = openPrivateRoom(t, 'a', 'b', 'c');
  close(path, 'a');
  pass(shown - 1);
  assert.equal(room().users[0].away, undefined, 'a reload is not shown');
  pass(1);
  assert.deepEqual(room().users.map(({ away = false }) => away), [true, false, false]);
  assert.equal(owner(), 'a');
  pass(roomLimit - shown - 1);
  assert.deepEqual(names(), ['a', 'b', 'c']);
  pass(1);
  assert.deepEqual(names(), ['b', 'c']);
  assert.deepEqual(room().entries.map(({ userId }) => userId), ['b', 'c']);
  assert.deepEqual(room().droppedUserIds, ['a']);
  assert.equal(owner(), 'b');
  send('start-game', 'b');
  assert.ok(room().game);
});

test('coming back in time changes nothing, and coming back late joins again, also into a locked room', (t) => {
  const { pass, open, close, path, room, names, owner, send } = openPrivateRoom(t, 'a', 'b');
  close(path, 'b');
  pass(roomLimit - 1);
  assert.equal(room().users[1].away, true);
  open(path, 'b');
  pass(1);
  assert.equal(room().users[1].away, undefined);
  close(path, 'b');
  pass(roomLimit - 1);
  assert.deepEqual(names(), ['a', 'b'], 'the time starts anew');
  pass(1);
  assert.deepEqual(names(), ['a']);
  send('set-room-locked', 'a', { isLocked: true });
  open(path, 'b');
  send('join-room', 'b', { userName: 'b' });
  assert.deepEqual(names(), ['a', 'b']);
  assert.equal(room().droppedUserIds, undefined);
  assert.equal(owner(), 'a');
  assert.throws(() => send('join-room', 'stranger', { userName: 'stranger' }), /403/);
});

test('a locked room is open again once everybody is gone', (t) => {
  const { pass, close, path, names, send } = openPrivateRoom(t, 'a', 'b');
  send('leave-room', 'b');
  send('set-room-locked', 'a', { isLocked: true });
  close(path, 'a');
  pass(roomLimit);
  send('join-room', 'b', { userName: 'b' });
  assert.deepEqual(names(), ['b']);
});

test('people who leave or are kicked are not marked as dropped', (t) => {
  const { pass, room, send } = openPrivateRoom(t, 'a', 'b', 'c');
  send('leave-room', 'b');
  send('kick-user', 'a', { userId: 'c' });
  pass(roomLimit);
  assert.equal(room().droppedUserIds, undefined);
});

test('somebody with the game open twice is there until both are closed', (t) => {
  const { pass, close, path, names, rooms } = openPrivateRoom(t, 'a', 'b');
  const closeSecond = rooms.presence.connect(path, 'b');
  close(path, 'b');
  pass(roomLimit * 2);
  assert.deepEqual(names(), ['a', 'b']);
  closeSecond();
  closeSecond();
  pass(roomLimit);
  assert.deepEqual(names(), ['a']);
});

test('a battle begins without those who are away', (t) => {
  const { pass, close, path, room, send } = openPrivateRoom(t, 'a', 'b', 'c');
  close(path, 'c');
  pass(shown);
  send('start-game', 'a');
  assert.deepEqual(room().game.players.map(({ name }) => name).sort(), ['a', 'b']);
});

test('a battle does not begin when too few are there', (t) => {
  const { pass, close, path, room, send } = openPrivateRoom(t, 'a', 'b');
  close(path, 'b');
  pass(shown);
  send('start-game', 'a');
  assert.equal(room().game, undefined);
});

test('a bot takes over in a battle, and gives the seat back', (t) => {
  const { pass, open, close, path, room, names, send, isBot, giveTurn } = openPrivateRoom(t, 'a', 'b', 'c');
  send('start-game', 'a');
  giveTurn('a');
  close(path, 'b');
  pass(battle - 1);
  assert.equal(isBot('b'), false);
  pass(1);
  assert.equal(isBot('b'), true);
  assert.deepEqual(names(), ['a', 'c']);
  assert.deepEqual(room().droppedUserIds, ['b']);
  open(path, 'b');
  send('join-room', 'b', { userName: 'b' });
  assert.equal(isBot('b'), false);
});

test('spectators have as much time as in a lobby', (t) => {
  const { pass, open, close, path, names, send } = openPrivateRoom(t, 'a', 'b');
  send('start-game', 'a');
  open(path, 'viewer');
  send('join-room', 'viewer', { userName: 'viewer' });
  close(path, 'viewer');
  pass(battle);
  assert.ok(names().includes('viewer'));
  pass(roomLimit - battle);
  assert.ok(!names().includes('viewer'));
});

test('the server ends turns that nobody reports, soon for those who are away and later for the others', (t) => {
  const { pass, path, rooms, send, isBot, giveTurn } = openPrivateRoom(t, 'a', 'b', 'c');
  send('start-game', 'a');
  giveTurn('a');
  pass(80_000);
  rooms.advanceBotTurns();
  assert.equal(isBot('a'), false, 'their page may still show the last turn');
  pass(10_000);
  rooms.advanceBotTurns();
  assert.equal(isBot('a'), true);
  assert.equal(rooms.store.get(path).droppedUserIds, undefined, 'they were there and did nothing');
});

test('whoever is away on the first turn of a battle runs out of time', (t) => {
  const { close, path, rooms, send, room, isBot } = openPrivateRoom(t, 'a', 'b');
  send('start-game', 'a');
  const { name } = room().game.players[0], other = name === 'a' ? 'b' : 'a';
  close(path, name);
  t.mock.timers.tick(62_000);
  rooms.invoke('kick-user', other, { mode: 'private', roomId: path.split('/')[3] });
  assert.equal(isBot(name), true);
});

test('a battle that everybody closed ends, and its room goes', (t) => {
  const { pass, close, path, room, rooms, send, store } = openPrivateRoom(t, 'a', 'b');
  send('post-message', 'a', { text: 'Hello' });
  send('start-game', 'a');
  close(path, 'a');
  close(path, 'b');
  pass(battle);
  for (let turn = 0; turn < 3000 && !room().game.isOver; turn++) rooms.advanceBotTurns();
  assert.equal(room().game.isOver, true);
  pass(1);
  pass(emptyRoom - 2);
  assert.ok(room());
  pass(2);
  assert.equal(room(), null);
  assert.equal(store.get(`${path}/messages/all`), null);
  assert.equal(store.rooms.get(path), undefined);
  assert.notEqual(rooms.invoke('create-room', 'c', { mode: 'private', userName: 'c', password: 'x' }).roomId, path.split('/')[3]);
});

test('an empty room that somebody enters again stays', (t) => {
  const { pass, path, room, send } = openPrivateRoom(t, 'a');
  send('leave-room', 'a');
  pass(1);
  pass(emptyRoom - 2);
  send('join-room', 'a', { userName: 'a' });
  pass(emptyRoom);
  pass(1);
  assert.ok(room(), path);
});

test('nobody is matched with a player who closed the game while waiting', (t) => {
  const { rooms, store, open, close, pass } = openRooms(t);
  const queueUp = (userId) => rooms.path('duel', rooms.invoke('create-room', userId, { mode: 'duel', userName: userId }).roomId);
  const first = queueUp('a');
  open(first, 'a');
  close(first, 'a');
  const second = queueUp('b');
  assert.notEqual(second, first);
  assert.equal(store.get(second).game, undefined);
  open(second, 'b');
  assert.equal(queueUp('c'), second);
  assert.equal(store.get(second).game.players.length, 2);
  pass(queue);
  assert.deepEqual(store.get(first).users, []);
  assert.equal(store.get(first).droppedUserIds, undefined);
});

test('a player who just began to wait can be matched before their page is connected', (t) => {
  const { rooms, pass } = openRooms(t);
  const queueUp = (userId) => rooms.invoke('create-room', userId, { mode: 'duel', userName: userId }).roomId;
  const first = queueUp('a');
  pass(0);
  pass(1000);
  assert.equal(queueUp('b'), first);
});

test('Training can be resumed for a while', (t) => {
  const { rooms, store, open, close, pass } = openRooms(t);
  const { roomId } = rooms.invoke('create-room', 'a', { mode: 'training', userName: 'a' });
  const path = rooms.path('training', roomId);
  rooms.invoke('start-game', 'a', { mode: 'training', roomId, playerCount: 2, lang: 'en' });
  open(path, 'a');
  pass(training * 2);
  assert.ok(store.get(path));
  close(path, 'a');
  pass(training - 1);
  assert.equal(store.get(path).users.length, 1);
  pass(1);
  assert.equal(store.get(path), null);
});

test('after a start of the server, players have the usual time to connect', (t) => {
  const { store, pass, path } = openPrivateRoom(t, 'a', 'b');
  const rooms = new RoomService(store);
  rooms.checkPresence();
  pass(0);
  rooms.presence.connect(path, 'a');
  t.mock.timers.tick(roomLimit - 1);
  rooms.checkPresence();
  assert.equal(store.get(path).users.length, 2);
  t.mock.timers.tick(1);
  rooms.checkPresence();
  assert.deepEqual(store.get(path).users.map(({ name }) => name), ['a']);
});

async function waitUntil(check, text) {
  for (let attempt = 0; attempt < 300; attempt++) {
    if (await check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(text);
}

test('connections show who is there, and pages that stop to answer are disconnected', async () => {
  const { server, rooms } = await createServer({ botInterval: 0, pingInterval: 60 });
  const base = await server.listen({ host: '127.0.0.1', port: 0 });
  const account = async () => (await fetch(`${base}/api/auth`, { method: 'POST' })).json();
  const [a, b] = [await account(), await account()];
  const { roomId } = rooms.invoke('create-room', a.uid, { mode: 'private', userName: 'A', password: 'x' });
  const path = rooms.path('private', roomId);
  const aborts = [];
  const watch = async ({ token }, isAnswering, answerer = token) => {
    const abort = new AbortController();
    aborts.push(abort);
    const { body } = await fetch(`${base}/api/watch?path=${path}&token=${token}`, { signal: abort.signal });
    const page = { isClosed: false, pings: 0, close: () => abort.abort() };
    void (async () => {
      let text = '';
      for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
        text += chunk;
        const events = text.split('\n\n');
        text = events.pop();
        for (const event of events) {
          const id = /^event: ping$/m.test(event) && JSON.parse(/^data: (.*)$/m.exec(event)[1]);
          if (!id) continue;
          page.pings++;
          if (isAnswering) await fetch(`${base}/api/watch/answer`, {
            method: 'POST', body: JSON.stringify({ id }),
            headers: { authorization: `Bearer ${answerer}`, 'content-type': 'application/json' },
          });
        }
      }
    })().catch(() => {}).finally(() => { page.isClosed = true; });
    return page;
  };
  const isThere = ({ uid }) => rooms.presence.absence(path, uid) === 0;
  try {
    const answering = await watch(a, true);
    const silent = await watch(b, false);
    assert.ok(isThere(a) && isThere(b));
    await waitUntil(() => silent.isClosed, 'the silent page is disconnected');
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.ok(!isThere(b));
    const forged = await watch(b, true, a.token);
    await waitUntil(() => forged.isClosed, 'others cannot answer');
    await waitUntil(() => answering.pings >= 8, 'pings go on');
    assert.ok(!answering.isClosed && isThere(a));
    answering.close();
    await waitUntil(() => !isThere(a), 'closing the page ends the visit');
  } finally {
    aborts.forEach((abort) => abort.abort());
    await server.close();
  }
});
