import type { ItemDefinition } from '../../src/domain/models.ts';
import { cardKey } from '../../src/domain/mod-content.ts';
import type { Battle } from '../battle/battle.ts';
import { getOccupiedItemSlots } from '../battle/inventory.ts';
import { areEnemies } from '../battle/targets.ts';
import { engine } from '../engine.ts';
import type { Attack, Player, Stat } from '../types.ts';
import { parseNumber, wholeNumber, type Known, type Names, type Scope } from './formula.ts';

/** A number, or a formula such as `value / 2`. */
export type Amount = number | string;

/** One operation, whom it affects and when it runs. */
export interface Step {
  damage?: Amount;
  addHp?: Amount;
  addMp?: Amount;
  addCp?: Amount;
  setHp?: Amount;
  setMp?: Amount;
  setCp?: Amount;
  addCurse?: string;
  setCurse?: string;
  removeCurse?: string;
  setGuardian?: string;
  removeGuardian?: true;
  confuse?: Amount;
  giveCard?: string;
  removeCards?: Amount;
  addBots?: Amount;
  redraw?: true;
  attackWith?: string;
  do?: Steps;
  oneOf?: Steps[];
  to?: keyof typeof groups;
  where?: string;
  pick?: Amount;
  if?: string;
  else?: Steps;
  times?: Amount;
  /** With `removeCards`. */
  cards?: 'held' | 'performed' | 'all';
  /** With `attackWith`. */
  atk?: Amount;
}
export type Steps = Step | Step[];

/** What happens at which moment. `atk` and `damageTaken` are formulas that change a number. */
export type Effects = Partial<Record<keyof typeof triggers, Steps>> & { atk?: string; damageTaken?: string };

interface Scene {
  battle: Battle;
  self: Player;
  target: Player;
  card?: ItemDefinition;
  damage?: number;
  atk?: number;
}
type Run = (scene: Scene) => void;
type Read = (scene: Scene) => number;

/** The names that formulas can use at each moment, besides those that always work. */
export const triggers = {
  start: [],
  use: [],
  hit: ['damage'],
  hurt: ['damage'],
  defend: ['damage'],
  turnEnd: [],
  dying: [],
} as const satisfies Record<string, Names>;
const everywhere: Names = ['settings', 'rules', 'mode', 'gf', 'players', 'self', 'target', 'value', 'random'];
/** Only these can start an attack that others defend against. */
const attackTriggers: readonly string[] = ['use', 'hit', 'hurt', 'defend'];

const others = ({ battle, self }: Scene) => battle.alive.filter((player) => player !== self);
const enemies = (scene: Scene) => others(scene).filter((player) => areEnemies(scene.self, player));
export const groups = {
  self: ({ self }: Scene) => [self],
  target: ({ target }: Scene) => [target],
  everybody: ({ battle }: Scene) => battle.alive,
  others,
  allies: ({ battle, self }: Scene) => battle.alive.filter((player) => !areEnemies(self, player)),
  enemies,
  otherEnemies: (scene: Scene) => enemies(scene).filter((player) => player !== scene.target),
};

/** Whether anyone could still win, not counting players who are about to die. */
const hasTwoSides = ({ alive }: Battle): boolean => {
  const standing = alive.filter(({ hp }) => hp > 0);
  return standing.some((player) => areEnemies(player, standing[0]));
};

function changeStat({ battle, target }: Scene, stat: Stat, amount: number): void {
  if (amount > 0) {
    battle.applyStatBoost(target, stat, amount, true);
  } else if (amount < 0) {
    battle.applyStatChange(target, stat, amount);
    battle.syncPlayer(target);
  }
}

function setStat({ battle, target }: Scene, stat: Stat, amount: number): void {
  const { maxHp, maxMp, maxCp } = battle.rules;
  target[stat] = engine.clampStat(amount, { hp: maxHp, mp: maxMp, cp: maxCp }[stat]);
  battle.syncPlayer(target);
}

function removeCurse({ battle, target }: Scene, curse: string): void {
  const { curses = [] } = target;
  if (curse === 'all' || curse === 'mild') {
    if (curse === 'all' ? curses.length : curses.some(engine.isMildCurse)) battle.removeCurses(target, curse === 'all');
  } else if (curses.includes(curse)) {
    // Dream has to reveal the cards, which only the original method does.
    target.curses = [curse];
    battle.removeCurses(target, true);
    target.curses = curses.filter((other) => other !== curse);
  }
}

function giveCard({ battle, target }: Scene, key: string): void {
  const card = key === 'random' ? battle.pickGift(target, false) : battle.catalog.find((other) => cardKey(other) === key);
  if (!card) return;
  const { item } = battle.addSlot(target, card.id, false);
  battle.applyDreamDisguise(target, item);
  battle.syncPlayer(target, item.fakeModelId ?? item.modelId);
}

function removeCards({ battle, target }: Scene, count: number, kind: NonNullable<Step['cards']> = 'held'): void {
  const cards = getOccupiedItemSlots(target).filter(({ used }) => kind === 'all' || Boolean(used) === (kind === 'performed'));
  const items = battle.random.shuffle('modRemoveCards', cards).slice(0, Math.max(0, count));
  if (items.length === 0) return;
  battle.emit(kind === 'performed' ? 'removeUsedMiracles' : 'removeItems', { items });
  battle.takeSlots(target, items, true);
}

/** Queues an attack like the counterattacks of the original rings, so its target can defend. */
function attackWith({ battle, self, target, card }: Scene, key: string, atk?: number): void {
  const definition = battle.catalog.find((other) => cardKey(other) === key);
  // Devils act while cards are dealt, when nobody can respond.
  if (!definition || target.hp <= 0 || card?.category === engine.CategoryDevils) return;
  const attack: Attack = { playerId: self.id, itemModelIds: [definition.id], targetPlayerId: target.id };
  if (atk !== undefined && atk > 0) attack.atk = atk;
  (battle.game.attacks ??= []).push(attack);
}

/** Operations whose value is a number or formula. */
export const amountOperations = {
  damage: (scene, amount) => { if (amount > 0) scene.battle.applyDamage(scene.target, amount, true); },
  addHp: (scene, amount) => changeStat(scene, 'hp', amount),
  addMp: (scene, amount) => changeStat(scene, 'mp', amount),
  addCp: (scene, amount) => changeStat(scene, 'cp', amount),
  setHp: (scene, amount) => setStat(scene, 'hp', amount),
  setMp: (scene, amount) => setStat(scene, 'mp', amount),
  setCp: (scene, amount) => setStat(scene, 'cp', amount),
  confuse({ battle, target }, amount) {
    target.confusionCount = Math.max(0, (target.confusionCount ?? 0) + amount);
    battle.syncPlayer(target);
  },
  removeCards: (scene, amount) => removeCards(scene, amount),
  addBots({ battle, target }, amount) {
    let joined = 0;
    while (joined < amount && battle.alive.length < battle.rules.maxPlayers && battle.addPlayer({ isBot: true, team: target.team })) joined++;
    if (joined === 0) battle.emit('safe');
  },
} satisfies Record<string, (scene: Scene, amount: number) => void>;

/** Operations whose value is an ID or `true`. */
export const nameOperations = {
  addCurse: ({ battle, target }, curse) => battle.addCurse(target, curse),
  setCurse({ battle, target }, curse) {
    if (battle.isRemovedDisease(curse)) return;
    battle.applyCurse(target, curse);
    battle.syncPlayer(target);
  },
  removeCurse,
  setGuardian({ battle, target }, guardian) {
    target.guardian = guardian === 'random' ? battle.random.pick('guardian', battle.guardianPool()) : guardian;
    battle.emit('setGuardian', { guardian: target.guardian });
  },
  removeGuardian({ battle, target }) {
    if (!target.guardian) return;
    battle.emit('removeGuardian', { playerId: target.id });
    delete target.guardian;
  },
  giveCard,
  redraw: ({ battle, target }) => battle.resolveRedraw(target),
  attackWith: (scene, card) => attackWith(scene, card),
} satisfies Record<string, (scene: Scene, value: string) => void>;

/** Every operation. `do` groups steps and `oneOf` picks one of several. */
export const operationNames = [...Object.keys(amountOperations), ...Object.keys(nameOperations), 'do', 'oneOf'];

/** The effects of one ability, curse, guardian or mod, ready to run. */
export interface CompiledEffects {
  run: Partial<Record<keyof typeof triggers, Run>>;
  atk?: Read;
  damageTaken?: Read;
}

/** Checks effects and prepares them. `id` is the mod whose settings formulas read. */
export function compileEffects(id: string, effects: Effects, path: string, known: Known): CompiledEffects {
  const read = (source: unknown, names: Names, where: string): Read => {
    try {
      const formula = parseNumber(source, names, known);
      return (scene) => wholeNumber(formula(scopeOf(scene)));
    } catch (error) {
      throw new Error(`${where}: ${(error as Error).message}`);
    }
  };
  const scopeOf = ({ battle, self, target, card, damage = 0, atk = 0 }: Scene): Scope => ({
    settings: battle.setup.settings[id] ?? {},
    rules: battle.rules,
    mode: battle.mode ?? '',
    gf: battle.game.gf,
    players: battle.alive.length,
    self, target, damage, atk,
    value: card?.abilityValue ?? 0,
    random: (maximum) => battle.random.value('modFormula') * maximum,
  });

  function compileSteps(steps: Steps, trigger: keyof typeof triggers, path: string): Run {
    const names: Names = [...everywhere, ...triggers[trigger]];
    const all = [steps].flat().map((step, index) => compileStep(step, Array.isArray(steps) ? `${path}[${index}]` : path));
    // The last survivor has won, so nothing may happen to them at the end of the turn any more.
    const isDecided = ({ battle }: Scene) => trigger === 'turnEnd' && !hasTwoSides(battle);
    return (scene) => all.forEach((run) => { if (!isDecided(scene)) run(scene); });

    function compileStep(step: Step, path: string): Run {
      const amount = (key: 'if' | 'where' | 'pick' | 'times' | 'atk') =>
        step[key] === undefined ? undefined : read(step[key], names, `${path}.${key}`);
      const [condition, where, pick, times, atk] = [amount('if'), amount('where'), amount('pick'), amount('times'), amount('atk')];
      const otherwise = step.else && compileSteps(step.else, trigger, `${path}.else`);
      const run = compileOperation(step, path, atk);
      const affect = (scene: Scene) => {
        const { battle } = scene;
        let players = groups[step.to ?? 'target'](scene).filter((player) => !player.dead);
        if (where) players = players.filter((target) => where({ ...scene, target }));
        if (pick) players = battle.random.shuffle('modPick', players).slice(0, Math.max(0, pick(scene)));
        for (const target of players) battle.forPlayer(target, () => run({ ...scene, target }));
      };
      return (scene) => {
        if (condition && !condition(scene)) return otherwise?.(scene);
        for (let count = Math.min(99, times?.(scene) ?? 1); count > 0; count--) affect(scene);
      };
    }

    function compileOperation(step: Step, path: string, atk?: Read): Run {
      const name = operationNames.find((key) => key in step)!;
      const value: any = step[name as keyof Step], place = `${path}.${name}`;
      if (name === 'do') return compileSteps(value, trigger, place);
      if (name === 'oneOf') {
        const choices = value.map((steps: Steps, index: number) => compileSteps(steps, trigger, `${place}[${index}]`));
        return (scene) => scene.battle.random.pick<Run>('modOneOf', choices)(scene);
      }
      if (name === 'attackWith') {
        if (!attackTriggers.includes(trigger)) throw new Error(`${place}: only works in ${attackTriggers.join(', ')}`);
        return (scene) => attackWith(scene, value, atk?.(scene));
      }
      if (name in nameOperations) return (scene) => nameOperations[name as keyof typeof nameOperations](scene, value);
      const amount = read(value, names, place);
      if (name === 'removeCards') return (scene) => removeCards(scene, amount(scene), step.cards);
      return (scene) => amountOperations[name as keyof typeof amountOperations](scene, amount(scene));
    }
  }

  const { atk, damageTaken, ...rest } = effects;
  const withoutTarget = everywhere.filter((name) => name !== 'target');
  return {
    run: Object.fromEntries(Object.entries(rest).map(([trigger, steps]) =>
      [trigger, compileSteps(steps, trigger as keyof typeof triggers, `${path}.${trigger}`)])),
    ...(atk !== undefined && { atk: read(atk, [...withoutTarget, 'atk'], `${path}.atk`) }),
    ...(damageTaken !== undefined && { damageTaken: read(damageTaken, [...withoutTarget, 'damage'], `${path}.damageTaken`) }),
  };
}

/** The effects that exist in a room, by the ID of what has them. */
export interface RoomEffects {
  abilities: ReadonlyMap<string, CompiledEffects>;
  curses: ReadonlyMap<string, CompiledEffects>;
  guardians: ReadonlyMap<string, CompiledEffects>;
  /** Those of the mods themselves, for everybody. */
  mods: readonly CompiledEffects[];
}

/** An effect with the card that brings it, if one does. */
type Source = { effects: CompiledEffects; card?: ItemDefinition };

/** Runs effects at the right moments of a battle, before the code of mods. */
export function withEffects(Base: typeof Battle, { abilities, curses, guardians, mods }: RoomEffects): typeof Battle {
  const ofCard = (card: ItemDefinition): Source[] => {
    const effects = abilities.get(card.effect ?? '');
    return effects ? [{ effects, card }] : [];
  };
  /** What a player has, and what everybody has. */
  const ofPlayer = ({ curses: ill = [], guardian = '' }: Player): Source[] =>
    [...ill.map((curse) => curses.get(curse)), guardians.get(guardian), ...mods].flatMap((effects) => effects ? [{ effects }] : []);
  const inHand = (battle: Battle, player: Player) => getOccupiedItemSlots(player)
    .flatMap((slot) => ofCard(battle.getItemDefinition(slot.modelId)).map((source) => ({ slot, source })));

  return class extends Base {
    private trigger(name: keyof typeof triggers, sources: Source[], self: Player, target = self, damage = 0): void {
      for (const { effects, card } of sources) {
        effects.run[name]?.({ battle: this, self, target, damage, ...(card && { card }) });
      }
    }

    override onStart(): void {
      super.onStart();
      for (const player of [...this.game.players]) this.trigger('start', mods.map((effects) => ({ effects })), player);
    }

    override applyItemEffect(...args: Parameters<Battle['applyItemEffect']>): boolean | void {
      const [self, target, card] = args;
      if (!card.effect) return super.applyItemEffect(...args);
      const wasAttack = this.attack !== undefined;
      // Without a base there is nothing original to do, apart from the damage of the card.
      const isOriginal = card.ability !== card.effect || card.attack > 0;
      const isWaiting = isOriginal && super.applyItemEffect(...args);
      this.trigger('use', ofCard(card), self, target);
      if (isWaiting || wasAttack || !this.attack) return isWaiting;
      const { targetPlayerId: _, ...attack } = this.currentAttack;
      this.emit('nextAttack', { attack });
      this.resolveAttackTarget();
      return true;
    }

    protected override convertMPToAttack(...args: [Player, Attack, ItemDefinition]): boolean {
      const [player, attack, first] = args;
      const isConverted = super.convertMPToAttack(...args);
      if (first.attack <= 0 && first.category !== engine.CategoryWeapons) return isConverted;
      const cards = attack.itemModelIds.map((id) => this.getItemDefinition(id));
      const before = attack.atk ?? first.attack;
      let atk = before;
      for (const { effects, card } of [...cards.flatMap(ofCard), ...ofPlayer(player)]) {
        atk = effects.atk?.({ battle: this, self: player, target: player, atk, ...(card && { card }) }) ?? atk;
      }
      if (atk !== before) {
        // Zero would mean that nothing changes the strength of the card.
        attack.atk = Math.max(1, atk);
        this.emit('nextAttack', { attack });
      }
      return isConverted;
    }

    override applyDamage(player: Player, amount: number, ...rest: [boolean?, boolean?]): void {
      const damage = ofPlayer(player).reduce(
        (value, { effects }) => effects.damageTaken?.({ battle: this, self: player, target: player, damage: value }) ?? value, amount);
      super.applyDamage(player, Math.max(0, damage), ...rest);
    }

    override onDamageDealt(...args: Parameters<Battle['onDamageDealt']>): void {
      super.onDamageDealt(...args);
      const [attacker, defender, cards, damage] = args;
      this.trigger('hit', [...cards.flatMap(ofCard), ...ofPlayer(attacker)], attacker, defender, damage);
      this.trigger('hurt', ofPlayer(defender), defender, attacker, damage);
    }

    override onDefended(...args: Parameters<Battle['onDefended']>): void {
      super.onDefended(...args);
      const [defender, attacker, cards, damage] = args;
      this.trigger('defend', [...cards.flatMap(ofCard), ...ofPlayer(defender)], defender, attacker, damage);
    }

    override onTurnEnd(player: Player): void {
      super.onTurnEnd(player);
      if (!player.dead) this.trigger('turnEnd', [...ofPlayer(player), ...inHand(this, player).map(({ source }) => source)], player);
    }

    /** A card saves its owner like the Sun Amulet: it is used up, and its effects can add HP. */
    protected override resolvePlayerDeath(player: Player): void {
      this.trigger('dying', ofPlayer(player), player);
      for (const { slot, source } of inHand(this, player)) {
        if (player.hp > 0) return;
        if (!source.effects.run.dying) continue;
        this.emit('revive', { playerId: player.id, item: slot });
        this.takeSlots(player, [slot]);
        this.trigger('dying', [source], player);
      }
      if (player.hp <= 0) super.resolvePlayerDeath(player);
    }

    /** Effects of the dying can bring down others. */
    override resolveDeaths(allowGameEnd = true): boolean {
      while (this.alive.some(({ hp }) => hp <= 0)) super.resolveDeaths(false);
      return super.resolveDeaths(allowGameEnd);
    }
  };
}
