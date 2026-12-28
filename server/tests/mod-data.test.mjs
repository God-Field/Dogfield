// What data.json can do: formulas, effects, and the original abilities written as data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startBattle } from '../battle/battle.ts';
import { itemCatalog } from '../engine.ts';
import { cardKey } from '../../src/domain/mod-content.ts';
import { defaultRules } from '../../src/domain/rules.ts';
import { ModRegistry } from '../mods.ts';
import { parseFormula, parseNumber } from '../mods/formula.ts';
import { Random } from '../random.ts';
import { playOut } from './mod-fixtures.mjs';

/** Loads mods from their `data.json` and `server.ts` as objects. */
function load(mods) {
  const registry = new ModRegistry();
  for (const [id, { data, code }] of Object.entries(mods)) {
    registry.add({ id, name: id, description: '', isDefault: true, isListed: true, requires: [], directory: '/nowhere' }, {
      ...(data && { 'data.json': data }), ...(code && { 'server.ts': code }),
    });
  }
  return registry.finish();
}
const loadData = (data) => load({ t: { data } });

/** The same dice for both sides of a comparison: the first choice and every chance, or the last and none. */
class FixedRandom extends Random {
  constructor(isLucky = true) {
    super(1);
    this.isLucky = isLucky;
  }
  value() { return this.isLucky ? 0 : 0.999; }
  chance() { return this.isLucky; }
  shuffle(_, values) { return [...values]; }
}

function open(registry, { players = 3, isLucky = true, choice, mode = 'training' } = {}) {
  const { BattleClass } = registry.variant(mode, choice);
  const users = Array.from({ length: players }, (_, index) => ({ name: `P${index + 1}`, userId: `p${index + 1}` }));
  const random = new FixedRandom(isLucky);
  const game = startBattle(users, { random, BattleClass });
  const battle = new BattleClass(game, random);
  for (const player of game.players) player.items = [];
  const find = (key) => battle.catalog.find((card) => cardKey(card) === key);
  const deal = (player, ...keys) => {
    player.items = keys.map((key, index) => ({ id: index + 1, modelId: find(key).id }));
  };
  // Nobody defends, until the turn is over.
  const settle = () => {
    while (battle.attack) battle.submitPlayerCommand(battle.expectedCommandPlayerId, {});
  };
  return { battle, game, find, deal, settle, players: game.players };
}

const state = ({ hp, mp, cp, curses = [], guardian, confusionCount = 0, dead = false, items }) =>
  ({ hp, mp, cp, curses, guardian, confusionCount, dead, items: (items ?? []).filter(({ modelId }) => modelId > 0).length });

test('formulas calculate, compare and choose', () => {
  const names = ['settings', 'rules', 'mode', 'gf', 'self', 'target', 'value', 'random'];
  const player = { hp: 12, mp: 3, cp: 0, items: [{ modelId: 4 }, { modelId: 0 }], curses: ['fog'], guardian: 'mars' };
  const scope = {
    settings: { power: 5, hard: true }, rules: defaultRules, mode: 'duel', gf: 7, value: 9, random: (maximum) => maximum * 0.5,
    self: player, target: { ...player, hp: 40, curses: [] },
  };
  const run = (source) => parseFormula(source, names, { settings: { power: 1, hard: false }, rules: defaultRules })(scope);
  for (const [source, expected] of [
    ['1 + 2 * 3', 7], ['(1 + 2) * 3', 9], ['-self.hp + 2', -10], ['7 % 4', 3], ['10 - 3 - 2', 5], ['1 / 0', 0],
    ['value / 2', 4.5], ['floor(value / 2) + ceil(0.2)', 5], ['min(self.hp, target.hp)', 12], ['max(1, 2)', 2],
    ['settings.power * 2', 10], ['rules.maxHp - 1', 98], ['self.items', 1], ['self.curses', 1],
    ["mode == 'duel' and gf >= 7", true], ['not settings.hard or gf < 3', false], ["has(self, 'fog')", true], ["has(target, 'fog')", false],
    ["self.guardian == 'mars' ? 1 : 2", 1], ['gf > 9 ? 1 : gf > 5 ? 2 : 3', 2], ['random(1, 6)', 4], ['chance(51)', true], ['chance(50)', false],
  ]) assert.equal(run(source), expected, source);
});

test('mistakes in formulas are found when they load', () => {
  const known = { settings: { power: 1 }, rules: defaultRules };
  for (const [source, message] of [
    ['1 +', /something is missing at the end/], ['1 2', /unexpected "2"/], ['(1', /"\)" is missing at the end/],
    ['self.hq', /unknown name "self.hq"/], ['damage', /unknown name "damage" \(possible here: settings, self\)/],
    ['settings.powr', /unknown setting "powr" \(did you mean "power"\?\)/], ['sqrt(2)', /unknown function "sqrt"/],
    ['constructor', /unknown name/], ['self.constructor', /unknown name/], ['toString(1)', /unknown function/],
    ['chance(5)', /"chance" cannot be used here/], ['1 $ 2', /cannot read/], ["'text'", /does not give a number/], ['self', /does not give a number/],
  ]) assert.throws(() => parseNumber(source, ['settings', 'self'], known), message, source);
});

/**
 * Original abilities as data: a card that has it, and how it is played. The comment on the others
 * says what is missing; cards can still have those by name and add effects to them.
 */
const asData = {
  boostHP: ['use', 'sundries/smile-dew', { use: { addHp: 'value' } }],
  boostMP: ['use', 'sundries/smile-flower', { use: { addMp: 'value' } }],
  boostCP: ['use', 'miracles/treasure', { use: { addCp: 'value' } }],
  boostCPToEnemy: ['use', 'guardians/bribe', { use: { addCp: 'value' } }],
  boostMPAndAddCurse: ['use', 'sundries/heaven-herb', { use: [{ addMp: 'value' }, { addCurse: 'heaven' }] }],
  boostHPOrDealDamage: ['use', 'sundries/thump-thump-tear', { use: { if: 'chance(rules.tearHealPercent)', addHp: 'value', else: { damage: 'value' } } }],
  removeMildCurses: ['use', 'sundries/smile-shell', { use: { removeCurse: 'mild' } }],
  removeAllCurses: ['use', 'sundries/heart-shell', { use: { removeCurse: 'all' } }],
  setGuardian: ['use', 'sundries/guardian-pot', { use: { setGuardian: 'random' } }],
  removeItems: ['use', 'sundries/nocturnal-broom', { use: { removeCards: 'rules.broomItems' } }],
  removeUsedMiracles: ['use', 'sundries/goddess-s-soap', { use: { removeCards: 'rules.soapMiracles', cards: 'performed' } }],
  addCurse: ['use', 'miracles/wind', { use: { addCurse: 'cold' } }],
  takeCP: ['use', 'guardians/fine', { use: [{ addCp: '-value' }, { addCp: 'value', to: 'self' }] }],
  boostCPOfEverybody: ['use', 'guardians/coin-scattering', { use: { addCp: 'value', to: 'everybody' } }],
  addItem: ['use', 'guardians/drop', { use: { giveCard: 'random', to: 'self' } }],
  setCurseOfEverybody: ['use', 'phenomena/afterglow', { use: { setCurse: 'fever', to: 'everybody' } }],
  confuseEverybody: ['use', 'phenomena/mushroom-outbreak', { use: { confuse: 'rules.confusionTurns', to: 'everybody' } }],
  setHPOfEverybody: ['use', 'phenomena/tornado', { use: { setHp: 'value', to: 'everybody' } }],
  dealDamage: ['devil', 'devils/small-devil', { use: { damage: 'value' } }],
  boostSomething: ['devil', 'devils/charity-fairy', { use: { oneOf: [{ addHp: 'value' }, { addMp: 'value' }, { addCp: 'value' }] } }],
  removeSomething: ['devil', 'devils/trickster', { use: { removeCards: 'rules.tricksterItems', cards: 'all' } }],
  addCurseOnDamage: ['attack', 'weapons/hell-scissors', { hit: { addCurse: 'hell' } }],
  absorbHP: ['attack', 'weapons/ghost-sword', { hit: { addHp: 'damage', to: 'self' } }],
  dealSameDamage: ['attack', 'weapons/evil-broadsword', { hit: { damage: 'damage', to: 'self' } }],
  selfCurse: ['defend', 'armor/fever-mask', { defend: { addCurse: 'fever', to: 'self' } }],
  selfCurseAndRedraw: ['defend', 'armor/dreaming-hat', { defend: [{ addCurse: 'dream', to: 'self' }, { redraw: true, to: 'self' }] }],
  counterAtk: ['defend', 'armor/mars-ring', { defend: { if: 'damage > 0', attackWith: 'armor/mars-ring', atk: 'damage', to: 'enemies' } }],
  counter2xAtk: ['defend', 'armor/saturn-ring', { defend: { if: 'damage > 0', attackWith: 'armor/saturn-ring', atk: 'damage * rules.counterMultiplier' } }],
  counterCurse: ['defend', 'armor/mercury-ring', { defend: { if: 'damage > 0', addCurse: 'fog' } }],
  counterBoost2xMP: ['defend', 'armor/neptune-ring', { defend: { if: 'damage > 0', addMp: 'damage * rules.counterMultiplier', to: 'self' } }],
  counterTakeCP: ['defend', 'armor/venus-ring', { defend: { if: 'damage > 0', do: [{ addCp: '-damage' }, { addCp: 'damage', to: 'self' }] } }],
  revive: ['dying', 'sundries/sun-amulet', { dying: { addHp: 'value' } }],
};
const onlyAsBase = {
  'how cards are chosen and combined': [
    'discard', 'sacrifice', 'exchange', 'sell', 'buy', 'cutCost', 'setElement', 'filterAtkElement', 'categoryWeapons', 'doubleAtk',
    'attackEveryEnemy', 'attackTwice', 'atkBy2xMP',
  ],
  'answers to an attack': ['bounceWeapon', 'bounceMiracle', 'reflectWeapon', 'reflectMiracle', 'reflectAnything', 'blockMiracle', 'blockWeapon'],
  'who is hit by chance or after a death': ['danger', 'attractDanger', 'attackSomebody', 'callPhenomenon', 'attackDyingly'],
  'all players together': ['collectCPOfEverybody', 'shuffleItemsOfEverybody', 'setGuardianOfEverybody'],
};

test('every original ability is either written as data or known to need its name', () => {
  const abilities = [...new Set(itemCatalog.models.map(({ ability }) => ability).filter(Boolean))];
  assert.deepEqual([...Object.keys(asData), ...Object.values(onlyAsBase).flat()].sort(), abilities.sort());
  assert.deepEqual([Object.keys(asData).length, abilities.length], [32, 60]);
});

for (const [ability, [moment, key, effects]] of Object.entries(asData)) {
  test(`${ability} as data does the same as the original`, () => {
    const asEffects = loadData({ patches: { [key]: { ability: '', effects } } });
    const original = new ModRegistry().finish();
    const play = (registry, isLucky) => {
      const { battle, deal, settle, players, find } = open(registry, { isLucky });
      const [first, second, third] = players, card = find(key);
      Object.assign(second, { hp: 30, mp: 20, cp: 15, curses: ['fog', 'fever', 'darkcloud'] });
      Object.assign(first, { hp: 25, cp: 4 });
      deal(third, 'weapons/saver-rod', 'miracles/wind');
      if (moment === 'use') {
        deal(second, ...Array(5).fill('weapons/saver-rod'));
        second.items.slice(0, 3).forEach((slot) => { slot.used = ability === 'removeUsedMiracles'; });
        battle.applyItemEffect(first, second, card);
      } else if (moment === 'devil') {
        deal(first, ...Array(5).fill('weapons/saver-rod'));
        battle.deliverGift(first, { isDevilGift: true, definition: card, slot: battle.addSlot(first, card.id) });
      } else if (moment === 'attack') {
        battle.rules = { ...battle.rules, guardianActionPercent: 0 };
        deal(first, key);
        battle.submitPlayerCommand(first.id, { itemIds: [1], targetPlayerId: second.id });
        settle();
      } else if (moment === 'defend') {
        battle.rules = { ...battle.rules, guardianActionPercent: 0 };
        deal(first, 'weapons/hell-scissors');
        deal(second, key, 'weapons/saver-rod');
        battle.submitPlayerCommand(first.id, { itemIds: [1], targetPlayerId: second.id });
        battle.submitPlayerCommand(second.id, { itemIds: [1] });
        settle();
      } else {
        deal(second, key);
        second.hp = 0;
        battle.resolveDeaths();
      }
      return players.map(state);
    };
    const nothing = loadData({ patches: { [key]: { ability: '', effects: {} } } });
    const results = [true, false].map((isLucky) => {
      const result = play(asEffects, isLucky);
      assert.deepEqual(result, play(original, isLucky));
      return result;
    });
    assert.notDeepEqual(results, [true, false].map((isLucky) => play(nothing, isLucky)), 'the situation shows what the ability does');
  });
}

/** Plays one attack with a sword, or with another card, and nobody defends. */
function hit(world, attacker = world.players[0], defender = world.players[1], card = 'weapons/god-sword') {
  world.battle.rules = { ...world.battle.rules, guardianActionPercent: 0, diseaseWorsenPercent: 0 };
  world.deal(attacker, card);
  world.battle.submitPlayerCommand(attacker.id, { itemIds: [1], targetPlayerId: defender.id });
  world.settle();
}
const power = (key) => itemCatalog.find((card) => cardKey(card) === key).attack;
const sword = power('weapons/god-sword');

test('curses and guardians have effects at every moment of their owner', () => {
  const registry = loadData({
    curses: {
      thorns: { effects: { hurt: { damage: 3 } } },
      frail: { effects: { damageTaken: 'damage + 2' } },
      weak: { effects: { atk: 'atk - 4' } },
      drain: { effects: { hit: { addMp: 'damage', to: 'self' } } },
      rot: { effects: { turnEnd: [{ damage: 4 }, { removeCurse: 'rot' }] } },
      stubborn: { effects: { dying: [{ setHp: 1 }, { removeCurse: 'stubborn' }] } },
    },
    guardians: { nurse: { color: '#ffffff', effects: { turnEnd: { addHp: 5 }, defend: { addCp: 1, to: 'self' } } } },
  });
  const cursed = (side, curse) => {
    const world = open(registry), [first, second] = world.players;
    (side === 'attacker' ? first : second).curses = [curse];
    hit(world);
    return [state(first), state(second)];
  };
  assert.equal(cursed('defender', 'thorns')[0].hp, 37);
  assert.equal(cursed('defender', 'frail')[1].hp, 40 - sword - 2);
  assert.equal(cursed('attacker', 'weak')[1].hp, 40 - sword + 4);
  assert.equal(cursed('attacker', 'drain')[0].mp, 10 + sword);
  assert.deepEqual(cursed('attacker', 'rot').map(({ hp, curses }) => [hp, curses]), [[36, []], [40 - sword, []]]);

  const world = open(registry), [first, second] = world.players;
  second.curses = ['stubborn'];
  second.hp = 3;
  hit(world);
  assert.deepEqual([second.hp, second.dead, second.curses ?? []], [1, undefined, []]);
  first.guardian = 'nurse';
  world.battle.random.isLucky = false;
  world.battle.onTurnEnd(first);
  assert.equal(first.hp, 45);
});

test('cards work from the hand, and effects of a mod reach everybody', () => {
  const registry = loadData({
    cards: {
      charm: { category: 'sundries', abilityValue: 3, effects: { turnEnd: { addCp: 'value' } } },
    },
    effects: { start: { setHp: 'players * 10' }, turnEnd: { if: 'gf % 2 == 1', addMp: 2, to: 'everybody', else: { setMp: 0, to: 'everybody' } } },
  });
  const world = open(registry), { battle, game, players: [first, second] } = world;
  assert.deepEqual(world.players.map(({ hp }) => hp), [30, 30, 30]);
  assert.equal(game.events[0].action, 'startGame');
  world.deal(first, 't/charm', 't/charm');
  const card = world.find('t/charm');
  assert.equal(card.isItemTargetingCommand(), false, 'it cannot be played');
  battle.onTurnEnd(first);
  assert.deepEqual([first.cp, first.mp, second.cp, second.mp], [26, 12, 20, 12]);
  game.gf = 2;
  battle.onTurnEnd(second);
  assert.deepEqual([first.mp, second.mp], [0, 0]);
});

test('steps choose whom they affect, how often and whether', () => {
  const run = (steps, value = 0) => {
    const world = open(loadData({ cards: { x: { category: 'sundries', abilityValue: value, effects: { use: steps } } } }), { players: 4 });
    const { players, battle } = world;
    players.forEach((player, index) => { player.team = index < 2 ? 1 : 2; });
    players[3].hp = 9;
    battle.applyItemEffect(players[0], players[2], world.find('t/x'));
    return players.map(({ hp }) => hp);
  };
  assert.deepEqual(run({ damage: 1 }), [40, 40, 39, 9]);
  for (const [to, expected] of Object.entries({
    self: [39, 40, 40, 9], target: [40, 40, 39, 9], everybody: [39, 39, 39, 8], others: [40, 39, 39, 8],
    allies: [39, 39, 40, 9], enemies: [40, 40, 39, 8], otherEnemies: [40, 40, 40, 8],
  })) assert.deepEqual(run({ damage: 1, to }), expected, to);
  assert.deepEqual(run({ damage: 1, to: 'everybody', where: 'target.hp < 10' }), [40, 40, 40, 8]);
  assert.deepEqual(run({ damage: 1, to: 'everybody', pick: 2 }), [39, 39, 40, 9]);
  assert.deepEqual(run({ damage: 2, times: 'value' }, 3), [40, 40, 34, 9]);
  assert.deepEqual(run({ if: 'target.hp > self.hp', damage: 1, else: [{ damage: 5 }, { damage: 'target.hp', to: 'self' }] }), [0, 40, 35, 9], '`target` is whoever the step affects');
  assert.deepEqual(run({ do: [{ damage: 'target.hp / 2' }, { addHp: 3, to: 'self' }], to: 'enemies' }), [46, 40, 20, 5]);
  assert.deepEqual(run({ setHp: 500 }), [40, 40, 99, 9], 'the rules still limit HP');
});

test('effects can attack, and the target can defend', () => {
  const registry = loadData({ cards: {
    trap: { category: 'sundries', effects: { use: { attackWith: 'weapons/god-sword', atk: 7 } } },
  } });
  for (const [shield, left] of [[false, 33], [true, 40]]) {
    const world = open(registry), { battle, game, players: [first, second] } = world;
    battle.rules = { ...battle.rules, guardianActionPercent: 0 };
    world.deal(first, 't/trap');
    if (shield) world.deal(second, 'armor/god-shield');
    battle.submitPlayerCommand(first.id, { itemIds: [1], targetPlayerId: second.id });
    while (battle.attack) {
      assert.equal(battle.expectedCommandPlayerId, second.id);
      const isAttack = battle.attackDefinitions(battle.attack)[0].attack > 0;
      battle.submitPlayerCommand(second.id, shield && isAttack ? { itemIds: [1] } : {});
    }
    assert.equal(second.hp, left);
    assert.equal(game.attacks, undefined);
  }
});

test('data and code of one mod work together, and code comes last', () => {
  const registry = load({ t: {
    data: {
      settings: { power: { default: 6 } },
      cards: { club: { category: 'weapons', atk: 'settings.power * 2', ability: 'mark' } },
      patches: { 'weapons/god-sword': { atk: 3 } },
      rules: { startingHp: 50, startingMp: 7 },
    },
    code: {
      settings: { extra: { default: 1 } },
      abilities: { mark: {} },
      rules: ({ settings }, { startingHp }) => ({ startingHp: startingHp + settings.t.extra }),
      patches: ({ settings }) => ({ 'weapons/god-sword': { price: settings.t.power } }),
      extendBattle: (Base) => class extends Base {
        onDamageDealt(...args) {
          super.onDamageDealt(...args);
          if (args[2].some(({ ability }) => ability === 'mark')) args[1].cp = 0;
        }
      },
    },
  } });
  const world = open(registry, { choice: { mods: ['t'], settings: { t: { power: 9 } } } }), [first, second] = world.players;
  assert.deepEqual([first.hp, first.mp, world.find('weapons/god-sword').attack, world.find('weapons/god-sword').price], [51, 7, 3, 9]);
  hit(world, first, second, 't/club');
  assert.deepEqual([second.hp, second.cp], [51 - 18, 0]);
});

test('a mod turns off with everything it added', () => {
  const registry = loadData({ effects: { damageTaken: '0' }, curses: { x: { effects: { turnEnd: { setHp: 1 } } } }, rules: { maxHp: 200 } });
  const on = registry.variant('private'), off = registry.variant('private', { mods: [] });
  assert.deepEqual([on.isVanilla, off.isVanilla, registry.variant('training').isVanilla], [false, true, false]);
  assert.equal(off.BattleClass, new ModRegistry().variant('private').BattleClass, 'a room without mods runs the original class');
  assert.deepEqual(off.setup.rules, defaultRules);
});

test('nothing happens at the end of a turn that decided the game', () => {
  const registry = loadData({ effects: { turnEnd: [{ damage: 99, to: 'everybody' }] } });
  const world = open(registry, { players: 2 }), [first, second] = world.players;
  second.hp = 1;
  hit(world);
  assert.deepEqual([world.game.isOver, second.dead, first.dead, first.hp], [true, true, undefined, 40]);
  // While both live, the same effect does not go on after it has left only one side standing.
  const other = open(loadData({ effects: { turnEnd: [{ damage: 99, to: 'enemies' }, { damage: 99, to: 'everybody' }] } }), { players: 2 });
  other.deal(other.players[0], 'armor/leather-cap');
  other.battle.submitPlayerCommand(other.players[0].id, { itemIds: [0, 1] });
  assert.deepEqual([other.game.isOver, other.players.filter(({ dead }) => !dead).length], [true, 1]);
});

test('names and texts in data are the English texts, and cards can be left out of a mode by pattern', () => {
  const { content } = loadData({
    cards: { x: { name: 'X', category: 'weapons', atk: 1, text: 'Just a text' } },
    curses: { y: { name: 'Y', text: 'Why' }, z: {} },
    settings: { hard: { name: 'Hard', default: false } },
    modes: {
      swords: { name: 'Swords', base: 'training', cards: ['weapons/*', 't/*', '!weapons/god-sword'] },
      most: { base: 'training', cards: ['!t/*'] },
    },
  });
  assert.partialDeepStrictEqual(content.locales.t.en, {
    abilities: { 't/x': 'Just a text' }, curseNames: { y: 'Y', z: 'z' }, curseDescriptions: { y: 'Why' },
    'mod:t': { 'settings.hard': 'Hard' }, modeNames: { swords: 'Swords', most: 'most' },
  });
  assert.equal(content.cards['t/x'].text, undefined);
  const { swords, most } = content.setups;
  assert.deepEqual(['weapons/god-sword', 'weapons/saver-rod', 't/x', 'armor/god-shield', 'trade/discard'].map((key) => swords.hiddenCards.includes(key)),
    [true, false, false, true, false]);
  assert.deepEqual(most.hiddenCards, ['t/x']);
});

const weapon = { category: 'weapons', atk: 1 };
for (const [name, data, message] of [
  ['field', { crads: {} }, /mods\/t\/data.json: unknown field "crads" \(did you mean "cards"\?\)$/],
  ['card field', { cards: { a: { ...weapon, attack: 3 } } }, /data.json: cards.a: unknown field "attack"/],
  ['type', { cards: { a: { ...weapon, price: [1] } } }, /cards.a.price: must be a whole number or a text, not \[1\]/],
  ['missing', { cards: { a: { atk: 1 } } }, /cards.a: "category" is missing/],
  ['category', { cards: { a: { category: 'weapon' } } }, /cards.a.category: unknown category "weapon" \(did you mean "weapons"\?\)/],
  ['ability', { cards: { a: { ...weapon, ability: 'absorbHp' } } }, /cards.a.ability: unknown ability "absorbHp" \(did you mean "absorbHP"\?\)/],
  ['guardian', { cards: { a: { category: 'guardians', guardian: 'marz' } } }, /cards.a.guardian: unknown guardian "marz" \(did you mean "mars"\?\)/],
  ['card to patch', { patches: { 'weapons/god-swrod': { atk: 1 } } }, /unknown card "weapons\/god-swrod" \(did you mean "weapons\/god-sword"\?\)/],
  ['trigger', { effects: { onHit: { damage: 1 } } }, /effects: unknown field "onHit"/],
  ['operation', { effects: { hit: { damge: 1 } } }, /effects.hit: unknown field "damge" \(did you mean "damage"\?\)/],
  ['no operation', { effects: { hit: { to: 'self' } } }, /effects.hit: needs exactly one of damage/],
  ['two operations', { effects: { hit: [{ damage: 1, addHp: 1 }] } }, /effects.hit\[0\]: needs exactly one of .*, but has damage and addHp/],
  ['group', { effects: { hit: { damage: 1, to: 'enemy' } } }, /effects.hit.to: unknown value "enemy".*Possible: self, target/],
  ['curse in a step', { effects: { hit: { do: [{ addCurse: 'fogg' }] } } }, /effects.hit.do\[0\].addCurse: unknown curse "fogg"/],
  ['formula', { effects: { hit: { damage: 'dmage * 2' } } }, /effects.hit.damage: unknown name "dmage"/],
  ['formula of a rule', { rules: { maxHp: 'settings.x' } }, /data.json: rules.maxHp: unknown setting "x"/],
  ['formula of a card', { cards: { a: { ...weapon, atk: 'self.hp' } } }, /cards.a.atk: unknown name "self"/],
  ['rule', { rules: { startHp: 1 } }, /rules: unknown field "startHp" \(did you mean "startingHp"\?\)/],
  ['range', { rules: [{ maxTeams: 90 }] }, /rules\[0\].maxTeams: must be from 0 to 8, not 90/],
  ['result out of range', { settings: { n: { default: 50 } }, rules: { maxTeams: 'settings.n' } }, /mods\/t.*"maxTeams" cannot be 50/],
  ['setting', { settings: { n: { default: 5, max: 3 } } }, /settings.n: the default is not one of the allowed values/],
  ['option', { settings: { n: { default: 'c', options: ['a', 'b'] } } }, /settings.n: the default is not/],
  ['taken ID', { curses: { fog: {} } }, /curses.fog: "fog" already exists/],
  ['color', { guardians: { g: { color: 'red' } } }, /guardians.g.color: "red" is not allowed: write it like #3377dd/],
  ['function', { extendBattle: () => {} }, /unknown field "extendBattle"/],
  ['moment of a curse', { curses: { c: { effects: { use: { damage: 1 } } } } }, /curses.c.effects: "use" does not work here/],
  ['moment of a card', { cards: { a: { ...weapon, effects: { hurt: { damage: 1 } } } } }, /cards.a.effects: "hurt" does not work here/],
  ['use of a weapon', { cards: { a: { ...weapon, effects: { use: { damage: 1 } } } } }, /cards.a.effects: "use" never happens for "t\/a"/],
  ['useless card', { cards: { a: { category: 'sundries' } } }, /"t\/a" would do nothing/],
  ['attack at the end', { effects: { turnEnd: { attackWith: 'weapons/god-sword' } } }, /attackWith: only works in use, hit, hurt, defend/],
  ['two abilities', { abilities: { b: {} }, cards: { a: { ...weapon, ability: 'b', effects: {} } } }, /cards.a: cannot have effects or a text next to the added ability "b"/],
  ['base', { categories: { c: { base: 'typo' } } }, /categories.c.base: unknown category "typo"/],
  ['pattern', { modes: { m: { base: 'training', cards: ['weapon/*'] } } }, /modes.m.cards: no card is called "weapon\/\*"/],
  ['matchmaking', { modes: { m: { base: 'training', matchmaking: { players: 3 } } } }, /modes.m.matchmaking: only works with the base "duel"/],
]) test(`a mistake stops the server: ${name}`, () => assert.throws(() => loadData(data), message));

test('mistakes in code are found too, also in what its functions return', () => {
  const loadCode = (code) => () => load({ t: { code } });
  assert.throws(loadCode({ crads: {} }), /mods\/t\/server.ts: unknown field "crads"/);
  assert.throws(loadCode({ extendBattle: {} }), /server.ts: extendBattle: must be/);
  assert.throws(loadCode({ rules: () => ({ maxHpp: 1 }) }), /mods\/t\/server.ts: rules: unknown field "maxHpp"/);
  assert.throws(loadCode({ patches: () => ({ 'weapons/god-sword': { curse: 'typo' } }) }), /server.ts: patches: weapons\/god-sword.curse: unknown curse "typo"/);
  assert.throws(loadCode({ patches: () => ({ 'weapons/typo': {} }) }), /unknown card "weapons\/typo"/);
  assert.throws(loadCode({ cards: { a: { ...weapon, ability: 'madeUp' } } }), /cards.a.ability: unknown ability "madeUp"/);
  assert.throws(() => load({ t: { data: { cards: { a: weapon } }, code: { cards: { a: weapon } } } }), /server.ts: cards.a: exists in both files/);
});

test('bots finish games in which everything has effects', () => {
  const registry = loadData({
    settings: { power: { default: 2 } },
    curses: { itch: { mild: true, effects: { turnEnd: [{ damage: 'settings.power' }, { if: 'chance(30)', removeCurse: 'itch' }], damageTaken: 'damage + 1' } } },
    guardians: { imp: { color: '#aa0000', effects: { hurt: { addCurse: 'itch' }, atk: 'atk + 1' } } },
    cards: {
      claw: { category: 'guardians', guardian: 'imp', atk: 3, hitRate: 80, guardianAttackRate: 1 },
      bomb: { category: 'sundries', targeted: true, giftRate: 30, abilityValue: 6, price: 9, effects: { use: { damage: 'value', to: 'everybody', where: 'target.hp > 6' } } },
      dart: { category: 'weapons', atk: 5, giftRate: 30, price: 7, effects: { hit: [{ addCurse: 'itch' }, { if: 'chance(20)', confuse: 1 }] } },
      cloak: { category: 'armor', def: 5, giftRate: 30, price: 7, effects: { defend: { attackWith: 't/dart', atk: 'damage + 1' } } },
      vial: { category: 'sundries', giftRate: 30, price: 9, effects: { dying: { addHp: 8 }, turnEnd: { if: 'self.hp < 9', addHp: 1 } } },
      spell: { category: 'miracles', cost: 3, giftRate: 30, price: 9, effects: { use: { oneOf: [{ redraw: true }, { giveCard: 'random' }, { setGuardian: 'imp' }, { removeCards: 2 }, { attackWith: 't/dart' }] } } },
      gremlin: { category: 'devils', appearanceRate: 5, effects: { use: [{ addCurse: 'itch' }, { attackWith: 't/dart' }] } },
    },
    effects: { turnEnd: { if: 'gf % 10 == 0', oneOf: [{ addCp: 5, to: 'everybody' }, { setGuardian: 'random' }] }, start: { giveCard: 't/dart' } },
  });
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const users = Array.from({ length: 2 + seed % 6 }, (_, index) => ({ name: `Bot ${index}`, isBot: true, ...(seed % 3 === 0 && { team: 1 + index % 2 }) }));
    playOut(registry.variant('private').BattleClass, seed, users, (battle) => {
      const { game } = battle;
      for (const { items = [] } of game.events) items?.forEach(({ modelId }) => seen.add(battle.getItemDefinition(modelId).key));
      for (const { hp, items } of game.players) assert.ok(hp >= 0 && hp <= 99 && (items ?? []).length <= 18, `seed ${seed}`);
    });
  }
  for (const id of ['bomb', 'dart', 'cloak', 'spell']) assert.ok(seen.has(`t/${id}`), id);
});

/** Which of the `candidates` a player could add to the chosen cards. */
function partners(world, chosen, candidates, player = world.players[0]) {
  return candidates.filter((key) => {
    world.deal(player, ...chosen, key);
    Object.assign(player, { mp: 99 });
    return world.battle.trySelectCommandItems(player, { itemIds: player.items.map(({ id }) => id) }, false) !== null;
  });
}

test('a card says what it can be played together with', () => {
  const meteor = 'miracles/meteor', rock = 'miracles/rock', spring = 'miracles/spring', wind = 'miracles/wind', sale = 'trade/exchange';
  const some = [meteor, rock, spring, 'miracles/tone', wind, 'miracles/wall', 'weapons/god-sword', sale];
  const usual = open(loadData({}));
  assert.deepEqual(partners(usual, [meteor], some), []);
  assert.deepEqual(partners(usual, ['weapons/god-sword'], some), [meteor]);

  const stacked = open(loadData({ patches: { [meteor]: { combinesWith: [meteor] } } }));
  assert.deepEqual(partners(stacked, [meteor], some), [meteor]);
  assert.deepEqual(partners(stacked, [meteor, meteor], some), [meteor]);
  assert.deepEqual(partners(stacked, ['weapons/god-sword'], some), [meteor], 'the usual cards still work');

  const all = open(loadData({ patches: { '*': { combinesWith: ['miracles/*'] }, 'miracles/tone': { combinesWith: ['miracles/*', `!${spring}`] } } }));
  assert.deepEqual(partners(all, [rock], some), [meteor, rock, 'weapons/god-sword'], 'attacks go with attacks');
  assert.deepEqual(partners(all, [spring], some), [spring], 'and others with what helps the same player');
  assert.deepEqual(partners(all, ['miracles/treasure'], some), [spring, 'miracles/tone']);
  assert.deepEqual(partners(all, [wind], some), [wind]);
  assert.deepEqual(partners(all, [sale], some), []);
  const discard = 'trade/discard', sword = 'weapons/god-sword';
  assert.deepEqual(partners(usual, [discard], [sword, spring]), [spring]);
  const loose = open(loadData({ patches: { [sword]: { combinesWith: [discard] }, [spring]: { combinesWith: [`!${discard}`] } } }));
  assert.deepEqual(partners(loose, [discard], [sword, spring]), [sword]);
  const apart = open(loadData({ patches: { [meteor]: { combinesWith: ['!*'] } } }));
  assert.deepEqual(partners(apart, ['weapons/god-sword'], some), []);
  assert.deepEqual(partners(apart, [discard], [sword, meteor]), [meteor], 'a card that is played alone can still be discarded');
});

test('cards that are played together all count and cost', () => {
  const world = open(loadData({ patches: { 'miracles/*': { combinesWith: ['miracles/*'] } } })), { battle, players: [first, second] } = world;
  battle.rules = { ...battle.rules, guardianActionPercent: 0 };
  first.mp = 30;
  world.deal(first, 'miracles/meteor', 'miracles/meteor', 'miracles/rock');
  battle.submitPlayerCommand(first.id, { itemIds: [1, 2, 3], targetPlayerId: second.id });
  world.settle();
  assert.deepEqual([second.hp, first.mp], [40 - 28, 30 - 18]);

  const { players: [healer, other] } = world;
  battle.game.attackTurnPlayerId = healer.id;
  healer.mp = 30;
  world.deal(healer, 'miracles/spring', 'miracles/treasure');
  const [spring, treasure] = ['miracles/spring', 'miracles/treasure'].map(world.find);
  battle.submitPlayerCommand(healer.id, { itemIds: [1, 2], targetPlayerId: other.id });
  world.settle();
  assert.deepEqual([other.hp, other.cp, healer.mp], [12 + spring.abilityValue, 20 + treasure.abilityValue, 30 - spring.cost - treasure.cost]);
});

test('a card says what it defends against, also a sale', () => {
  const registry = loadData({ cards: {
    refund: { category: 'armor', defendsAgainst: ['trade/sell'], effects: { defend: { addCp: 5, to: 'self' } } },
    dam: { category: 'armor', def: 9, element: 'fire', defendsAgainst: ['weapons/*', '!weapons/god-sword'] },
  } });
  const world = open(registry), { battle, players: [first, second] } = world;
  battle.rules = { ...battle.rules, guardianActionPercent: 0 };
  const attackWith = (...keys) => {
    delete battle.game.attacks;
    battle.game.attackTurnPlayerId = first.id;
    world.deal(first, ...keys);
    world.deal(second, 't/refund', 't/dam');
    battle.submitPlayerCommand(first.id, { itemIds: keys.map((_, index) => index + 1), targetPlayerId: second.id });
    return [1, 2].filter((id) => battle.trySelectCommandItems(second, { itemIds: [id] }, true) !== null);
  };
  assert.deepEqual(attackWith('weapons/god-sword'), []);
  assert.deepEqual(attackWith('weapons/saver-rod'), [2], 'whatever its element');
  const { price } = world.find('weapons/saver-rod');
  assert.deepEqual(attackWith('trade/sell', 'weapons/saver-rod'), [1]);
  battle.submitPlayerCommand(second.id, { itemIds: [1] });
  assert.equal(second.cp, 20 - price + 5);
});

test('an answer to Buy comes before the offer', () => {
  const world = open(loadData({ cards: {
    greed: { category: 'armor', defendsAgainst: ['trade/buy'], effects: { defend: { setCp: 0 } } },
  } })), { battle, players: [first, second] } = world;
  world.deal(first, 'trade/buy');
  world.deal(second, 't/greed', 'weapons/god-sword');
  battle.submitPlayerCommand(first.id, { itemIds: [1], targetPlayerId: second.id });
  battle.submitPlayerCommand(second.id, { itemIds: [1] });
  assert.equal(first.cp, 0);
  assert.ok(battle.game.events.some(({ action }) => action === 'canNotBuy'), 'no money is left');
});

test('patches of a group reach each of its cards, and mistakes are named', () => {
  const registry = loadData({
    categories: { gems: { base: 'weapons' } },
    cards: { ruby: { category: 'gems', atk: 1 }, club: { category: 'weapons', atk: 1 } },
    patches: { 'weapons/*': { price: 2 }, 'gems/*': { price: 3 }, 't/*': { atk: 7 } },
  });
  const { find } = open(registry);
  assert.deepEqual(['weapons/saver-rod', 't/club', 't/ruby', 'armor/god-shield'].map((key) => find(key).price), [2, 2, 3, itemCatalog.find((card) => cardKey(card) === 'armor/god-shield').price]);
  assert.deepEqual([find('t/ruby').attack, find('weapons/saver-rod').attack], [7, power('weapons/saver-rod')]);
  for (const [patches, message] of [
    [{ 'weapon/*': { price: 1 } }, /unknown card "weapon\/\*"/],
    [{ 'weapons/saver-rod': { combinesWith: ['miracles/meteo'] } }, /combinesWith\[0\]: unknown card "miracles\/meteo" \(did you mean "miracles\/meteor"\?\)/],
    [{ 'weapons/*': { effects: { hit: { addHp: 1 } } } }, /put the effects or text under "abilities"/],
  ]) assert.throws(() => loadData({ patches }), message);
});
