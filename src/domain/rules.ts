import {
  CONFUSION_TURNS, INITIAL_ITEM_COUNT, MAX_CHAT_INPUT_LENGTH, MAX_ITEM_SLOTS, MAX_PLAYERS, MAX_STAT, MAX_TEAMS,
  MIN_PLAYERS, STARTING_CP, STARTING_HP, STARTING_MP, TIEBREAK_VALUES,
} from './constants';
import {DUEL_TURN_TIMEOUT_MS, PRIVATE_TURN_TIMEOUT_MS} from './turn-timing';

/** The numbers that modes, mods and room settings can change: original value, minimum and maximum. */
export const ruleNumbers = {
  startingHp: [STARTING_HP, 1, 9999],
  startingMp: [STARTING_MP, 0, 9999],
  startingCp: [STARTING_CP, 0, 9999],
  maxHp: [MAX_STAT, 1, 9999],
  maxMp: [MAX_STAT, 1, 9999],
  maxCp: [MAX_STAT, 1, 9999],
  initialItems: [INITIAL_ITEM_COUNT, 0, 99],
  maxItems: [MAX_ITEM_SLOTS, 1, 99],
  minPlayers: [MIN_PLAYERS, 1, 16],
  maxPlayers: [MAX_PLAYERS, 2, 16],
  /** Without teams everybody plays alone. */
  maxTeams: [MAX_TEAMS, 0, 8],
  turnSeconds: [PRIVATE_TURN_TIMEOUT_MS / 1000, 5, 3600],
  /** How long battles show what happens, compared with the original. */
  animationPercent: [100, 10, 200],
  maxChatLength: [MAX_CHAT_INPUT_LENGTH, 1, 200],
  confusionTurns: [CONFUSION_TURNS, 1, 99],
  guardianLeavePercent: [10, 0, 100],
  guardianActionPercent: [25, 0, 100],
  diseaseWorsenPercent: [5, 0, 100],
  devilPercent: [25, 0, 100],
  tearHealPercent: [50, 0, 100],
  broomItems: [3, 0, 99],
  soapMiracles: [2, 0, 99],
  tricksterItems: [2, 0, 99],
  mpAttackMultiplier: [2, 0, 99],
  doubleAttackStrikes: [2, 1, 20],
  counterMultiplier: [2, 0, 99],
  /** The strike that a dying player's Ascension Bow makes. */
  dyingAttack: [30, 0, 9999],
  dyingHitRate: [75, 1, 100],
};

/** One level of the illness that a player has at most one of. `id` is a curse, and negative damage heals. */
export interface Disease {
  id: string;
  damage: number;
}

export type Rules = Record<keyof typeof ruleNumbers, number> & {
  /** Choices for the Apocalypse, next to none. */
  tiebreakValues: readonly number[];
  /** From mild to severe. An illness that worsens past the last one kills. */
  diseases: readonly Disease[];
};

export const defaultRules: Readonly<Rules> = {
  ...Object.fromEntries(Object.entries(ruleNumbers).map(([name, [value]]) => [name, value])) as Record<keyof typeof ruleNumbers, number>,
  tiebreakValues: TIEBREAK_VALUES,
  diseases: [{id: 'cold', damage: 1}, {id: 'fever', damage: 2}, {id: 'hell', damage: 5}, {id: 'heaven', damage: -5}],
};

export const baseRules = (base: string): Readonly<Rules> =>
  base === 'duel' ? {...defaultRules, turnSeconds: DUEL_TURN_TIMEOUT_MS / 1000} : defaultRules;

const isWhole = (value: unknown, minimum: number, maximum: number): boolean =>
  Number.isInteger(value) && value as number >= minimum && value as number <= maximum;

/** Applies a change, refuses what the game cannot handle, and keeps starting values within their maximum. */
export function changeRules(rules: Readonly<Rules>, change: Partial<Rules>, curses: readonly string[]): Rules {
  const next = {...rules, ...change};
  const isValid = (name: string, value: unknown) => {
    if (name === 'tiebreakValues') return next.tiebreakValues.length <= 12 && next.tiebreakValues.every(gf => isWhole(gf, 1, 9999));
    if (name === 'diseases') return next.diseases.every(({id, damage}) => curses.includes(id) && isWhole(damage, -9999, 9999));
    const [, minimum, maximum] = Object.hasOwn(ruleNumbers, name) ? ruleNumbers[name as keyof typeof ruleNumbers] : [];
    return minimum !== undefined && isWhole(value, minimum, maximum);
  };
  for (const [name, value] of Object.entries(change)) {
    if (!isValid(name, value)) throw new Error(`Rule "${name}" cannot be ${JSON.stringify(value)}`);
  }
  for (const [name, limit] of [
    ['startingHp', 'maxHp'], ['startingMp', 'maxMp'], ['startingCp', 'maxCp'], ['initialItems', 'maxItems'], ['minPlayers', 'maxPlayers'],
  ] as const) next[name] = Math.min(next[name], next[limit]);
  return next;
}
