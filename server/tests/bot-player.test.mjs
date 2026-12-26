import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openBattle } from '../battle/battle.ts';
import { Random } from '../random.ts';
import { RoomService } from '../rooms/service.ts';
import { Store } from '../store.ts';

const settled = () => new Promise((resolve) => setImmediate(resolve));

/** A training duel of one person against `botPlayer`. */
function trainingRoom(botPlayer, { Rooms = RoomService, ...options } = {}) {
  const store = new Store();
  const rooms = new Rooms(store, { random: new Random(7), botPlayer, ...options });
  const { roomId } = rooms.invoke('create-room', 'person', { mode: 'training', userName: 'Person' });
  rooms.invoke('start-game', 'person', { mode: 'training', roomId, playerCount: 2, gf: 50 });
  const path = rooms.path('training', roomId);
  const game = () => store.get(path).game;
  /** Moves for whoever is next, until it is the bot's turn or the game ends. */
  const untilBot = () => {
    while (!game().isOver) {
      const battle = openBattle(structuredClone(game()), new Random(1));
      const player = battle.findPlayer(battle.expectedCommandPlayerId);
      if (player.isBot) return player;
      player.isBot = true;
      rooms.invoke('submit-command', 'person', {
        mode: 'training', roomId, updateCount: game().updateCount, command: battle.botCommand().command,
      });
    }
    return null;
  };
  return { rooms, game, untilBot, path };
}

test('a bot player moves in place of the built-in bot', async () => {
  const asked = [];
  const seen = [];
  const { rooms, game, untilBot, path } = trainingRoom({
    plays: (players) => players.length === 2 && players.some((player) => player.isBot),
    see: (roomPath, state) => {
      seen.push(state.updateCount);
      state.players.length = 0; // a copy: the room must not notice
    },
    decide: async (roomPath, state, playerId) => {
      asked.push([roomPath, state.updateCount, playerId]);
      return openBattle(state, new Random(3)).botCommand().command;
    },
  });
  for (let turn = 0; turn < 200 && untilBot(); turn++) {
    const before = game().updateCount;
    rooms.advanceBotTurns();
    rooms.advanceBotTurns();
    await settled();
    assert.equal(game().updateCount, before + 1, 'one move, however often the server looks');
  }
  assert.ok(game().isOver);
  assert.ok(asked.length > 2);
  assert.ok(asked.every(([roomPath]) => roomPath === path));
  assert.deepEqual(seen, Array.from({ length: seen.length }, (_, i) => seen[0] + i), 'every update once');
  assert.equal(seen.at(-1), game().updateCount);
});

test('the built-in bot moves when the bot player fails or chooses an illegal move', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const answers = [() => { throw new Error('broken'); }, () => ({ itemIds: [99] })];
  let calls = 0;
  const { rooms, game, untilBot } = trainingRoom({ plays: () => true, decide: async () => answers[calls++ % 2]() });
  for (let turn = 0; turn < 4 && untilBot(); turn++) {
    const before = game().updateCount;
    rooms.advanceBotTurns();
    await settled();
    assert.equal(game().updateCount, before + 1);
  }
  assert.ok(calls >= 2);
  assert.equal(errors.mock.callCount(), calls);
});

test('mods can bring their own bot player', async () => {
  let calls = 0;
  const seen = [];
  const own = { plays: () => true, see: (_path, state) => { seen.push(state.updateCount); }, decide: async (_path, state) => { calls++; return openBattle(state, new Random(3)).botCommand().command; } };
  const { rooms, game, untilBot } = trainingRoom(undefined, { Rooms: class extends RoomService { botPlayerOf() { return own; } } });
  assert.ok(untilBot());
  const before = game().updateCount;
  rooms.advanceBotTurns();
  await settled();
  assert.deepEqual([calls, game().updateCount], [1, before + 1]);
  assert.deepEqual(seen, Array.from({ length: before + 1 }, (_, index) => index + 1), 'it sees every state');
});

test('a decision that comes too late is not played', async () => {
  let answer;
  const { rooms, game, untilBot, path } = trainingRoom({
    plays: () => true, decide: () => new Promise((resolve) => { answer = resolve; }),
  });
  assert.ok(untilBot());
  rooms.advanceBotTurns();
  const room = rooms.store.getRoomForUpdate(path);
  room.game.updateCount++;
  rooms.publish('training', path.split('/').at(-1), room);
  const after = structuredClone(game());
  answer({});
  await settled();
  assert.deepEqual(game(), after);
});

test('rooms open their battles with the given engine', () => {
  let opened = 0;
  const { untilBot } = trainingRoom(undefined, {
    openBattle: (game, random) => { opened++; return openBattle(game, random); },
  });
  untilBot();
  assert.ok(opened > 0);
});
