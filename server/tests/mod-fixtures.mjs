/** Mods for tests, and what tests of mods need. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardKey } from '../../src/domain/mod-content.ts';
import { startBattle } from '../battle/battle.ts';
import { findMods } from '../mod-files.ts';
import { ModRegistry, loadMods } from '../mods.ts';
import { Random } from '../random.ts';

/** Loads mods as if their folders were in `mods/_default`, so rooms start with them. */
export const loadDefaults = (...choice) => loadMods(findMods(...choice).map((mod) => ({ ...mod, isDefault: true })));

/** A card for each operation, all for everybody, so other players and the hand of the own one change too. */
const everybody = (step) => ({ ...step, to: 'everybody' });
export const shownOperations = {
  stats: {
    damage: everybody({ damage: 3 }), heal: everybody({ addHp: 9 }), pay: everybody({ addCp: -4 }), think: everybody({ addMp: 2 }),
    forget: everybody({ addMp: -12 }), set: [everybody({ setHp: 21 }), { setMp: 5 }, { setCp: 0 }],
  },
  curses: {
    fog: everybody({ addCurse: 'fog' }), ill: everybody({ setCurse: 'hell' }), cure: everybody({ removeCurse: 'fog' }),
    clean: everybody({ removeCurse: 'all' }), confuse: everybody({ confuse: 2 }), calm: everybody({ confuse: -2 }),
  },
  cards: {
    leave: everybody({ removeGuardian: true }), summon: everybody({ setGuardian: 'earth' }), lose: everybody({ removeCards: 3 }),
    gift: everybody({ giveCard: 'weapons/god-sword' }), random: everybody({ giveCard: 'random' }), redraw: everybody({ redraw: true }),
  },
};
/** Those cards, and battles that start in an unusual way. */
export async function loadShown() {
  const registry = new ModRegistry();
  registry.add({ id: 'm', name: 'M', description: '', isDefault: true, isListed: true, requires: [], directory: '/nowhere' }, { 'data.json': {
    effects: { start: [{ setHp: 33 }, { setGuardian: 'mars' }, { giveCard: 'weapons/god-sword' }] },
    cards: Object.fromEntries(Object.values(shownOperations).flatMap((group) => Object.entries(group)).map(([id, use]) =>
      [id, { category: 'sundries', imageName: '/images/items/sundries/smile-dew.webp', effects: { use } }])),
  } });
  return registry.finish();
}

/** `sample` has everything that data can add, and some code. The settings of `numbers` change the rules. */
export const samples = fileURLToPath(new URL('./mods', import.meta.url));
const loadFrom = (directory) => async (on, off = '', more = []) =>
  loadMods([...findMods(directory, on).map((mod) => ({ ...mod, isDefault: true })), ...findMods(directory, off).map((mod) => ({ ...mod, isDefault: false })), ...more]);
/** Rooms start with the mods in `on`, and their owners can turn on those in `off`. */
export const loadSamples = loadFrom(samples);
/** The same with the mods in `mods/`. */
export const load = loadFrom(undefined);
/** Mods in `mods/`, by name, as they are for players. The two below can go on top of them. */
export const loadNamed = (names) => loadMods(findMods(undefined, names));

/** Runs a test with a folder of mods, which has these files. */
export async function withMods(files, run) {
  const directory = await mkdtemp(join(tmpdir(), 'dogfield-mods-'));
  try {
    for (const [path, content] of Object.entries(files)) {
      const file = join(directory, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, typeof content === 'string' ? content : JSON.stringify(content));
    }
    return await run(directory);
  } finally {
    await rm(directory, { recursive: true });
  }
}

export const cardId = (battle, key) => battle.catalog.find((card) => card.key === key).id;
export const twoPlayers = [{ name: 'A', userId: 'a' }, { name: 'B', userId: 'b' }];

/** Bots, or these users, play a whole game. `look` sees every turn. */
export function playOut(BattleClass, seed, users, look = () => {}) {
  const random = new Random(seed);
  const game = startBattle(Array.isArray(users) ? users : Array.from({ length: users }, (_, index) => ({ name: `Bot ${index}`, isBot: true })), { random, tiebreakGF: 40, BattleClass });
  const battle = new BattleClass(game, random);
  for (let turn = 0; turn < 6000 && !game.isOver; turn++) {
    const { player, command } = battle.botCommand();
    battle.submitPlayerCommand(player.id, command);
    look(battle);
  }
  assert.equal(game.isOver, true, `seed ${seed}`);
}

/** A battle in which both players have these cards. */
export function battleWith(mods, mode, handA, handB = []) {
  const game = startBattle(twoPlayers, { random: new Random(1), BattleClass: mods.variant(mode).BattleClass });
  const battle = new (mods.variant(mode).BattleClass)(game, new Random(1));
  const [attacker, defender] = game.players;
  const hand = (keys) => keys.map((key, index) => ({ id: index + 1, modelId: cardId(battle, key) }));
  attacker.items = hand(handA);
  defender.items = hand(handB);
  return { battle, game, attacker, defender };
}

/** Cards that attack, answer and save their owner in the course of a battle. */
export async function loadLively(registry = new ModRegistry()) {
  const imageName = '/images/items/sundries/smile-dew.webp';
  registry.add({ id: 'm', name: 'M', description: '', isDefault: true, isListed: true, requires: [], directory: '/nowhere' }, { 'data.json': {
    curses: { itch: { mild: true, effects: { turnEnd: { damage: 2 }, damageTaken: 'damage + 1' } } },
    cards: {
      trap: { category: 'sundries', imageName, giftRate: 400, effects: { use: { attackWith: 'm/dart', atk: 9 } } },
      bomb: {
        category: 'sundries', imageName, targeted: true, giftRate: 300,
        effects: { use: [{ damage: 6, to: 'everybody', where: 'target.hp > 6' }, { giveCard: 'random', to: 'self' }] },
      },
      dart: { category: 'weapons', imageName, atk: 7, giftRate: 400, effects: { hit: [{ addCurse: 'itch' }, { addHp: 1, to: 'self' }] } },
      cloak: { category: 'armor', imageName, def: 3, giftRate: 500, effects: { defend: [{ attackWith: 'm/dart', atk: 'damage + 2' }, { addCp: 1, to: 'self' }] } },
      vial: { category: 'sundries', imageName, giftRate: 200, effects: { dying: { addHp: 8 }, turnEnd: { if: 'self.hp < 15', addHp: 1 } } },
    },
    patches: Object.fromEntries(['buy', 'sell', 'exchange'].map((card) => [`trade/${card}`, { giftRate: 0 }])),
    rules: { startingHp: 18 },
    effects: { start: { giveCard: 'm/dart' } },
  } });
  return registry.finish();
}

/** Meteors that go together, a card that only answers sales, and quick battles. */
export async function loadTogether(registry = new ModRegistry()) {
  registry.add({ id: 'm', name: 'M', description: '', isDefault: true, isListed: true, requires: [], directory: '/nowhere' }, { 'data.json': {
    cards: { refund: {
      category: 'armor', imageName: '/images/items/armor/god-shield.webp', defendsAgainst: ['trade/sell'], effects: { defend: { addCp: 5, to: 'self' } },
    } },
    patches: { 'miracles/meteor': { combinesWith: ['miracles/meteor'] } },
    rules: { animationPercent: 10, startingMp: 20, guardianActionPercent: 0 },
  } });
  return registry.finish();
}
export const giveTurn = (battle, player) => {
  delete battle.game.attacks;
  battle.game.gf++;
  battle.game.attackTurnPlayerId = player.id;
  battle.emit('advanceGF', { playerId: player.id });
};
/** Runs something in the battle with whoever asked. */
export const ownPlayer = ({ battle, member }, run) => battle((current) => run(current, current.game.players.find(({ userId }) => userId === member.id)));
/** Actions for it. `deal` starts the turn of the own player with cards to try, and `sell` lets somebody sell them a Meteor. */
export const togetherActions = {
  deal: (context) => ownPlayer(context, (battle, player) => {
    const cards = ['miracles/meteor', 'miracles/meteor', 'm/refund'].map((key) => battle.catalog.find((card) => cardKey(card) === key));
    for (const other of battle.alive) {
      Object.assign(other, { items: cards.map(({ id }, index) => ({ id: index + 1, modelId: id })), curses: [], confusionCount: 0 });
      battle.syncPlayer(other);
    }
    giveTurn(battle, player);
  }),
  sell: (context) => ownPlayer(context, (battle, buyer) => {
    const seller = battle.alive.find((player) => player !== buyer), sell = battle.catalog.find(({ ability }) => ability === 'sell');
    giveTurn(battle, seller);
    seller.items = [{ id: 8, modelId: sell.id }, { ...seller.items.find(({ modelId }) => modelId > 0), id: 9 }];
    battle.resolvePlayCommand(seller, { itemIds: [8, 9], targetPlayerId: buyer.id });
  }),
};
