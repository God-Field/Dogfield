import type { Player } from '../types.ts';
import { unknown } from './check.ts';

export type Value = number | string | boolean | Player;

/** What a formula can read. The names it may use are checked when the mod loads. */
export interface Scope {
  settings: Record<string, any>;
  rules: Record<string, any>;
  mode?: string;
  /** The year, and how many players are alive. */
  gf?: number;
  players?: number;
  self?: Player;
  target?: Player;
  /** `abilityValue` of the card. */
  value?: number;
  damage?: number;
  atk?: number;
  random?: (maximum: number) => number;
}

export type Formula = (scope: Scope) => Value;
export type Names = readonly (keyof Scope)[];

const playerFields: Record<string, (player: Player) => Value> = {
  hp: ({ hp }) => hp,
  mp: ({ mp }) => mp,
  cp: ({ cp }) => cp,
  items: ({ items }) => items.filter(({ modelId }) => modelId > 0).length,
  curses: ({ curses = [] }) => curses.length,
  confusion: ({ confusionCount = 0 }) => Math.max(0, confusionCount),
  guardian: ({ guardian = '' }) => guardian,
  team: ({ team = 0 }) => team,
};

/** Name, number of arguments and result. */
const functions: Record<string, [number, (scope: Scope, ...values: any[]) => Value]> = {
  min: [2, (_, first, second) => Math.min(first, second)],
  max: [2, (_, first, second) => Math.max(first, second)],
  floor: [1, (_, value) => Math.floor(value)],
  ceil: [1, (_, value) => Math.ceil(value)],
  random: [2, ({ random }, from, to) => Math.floor(from) + Math.floor(random!(Math.floor(to) - Math.floor(from) + 1))],
  chance: [1, ({ random }, percent) => random!(100) < percent],
  has: [2, (_, player: Player, curse: string) => player.curses?.includes(curse) ?? false],
};

const operators: Record<string, (first: any, second: any) => Value>[] = [
  { or: (first, second) => first || second },
  { and: (first, second) => first && second },
  {
    '==': (first, second) => first === second,
    '!=': (first, second) => first !== second,
    '<=': (first, second) => first <= second,
    '>=': (first, second) => first >= second,
    '<': (first, second) => first < second,
    '>': (first, second) => first > second,
  },
  { '+': (first, second) => first + second, '-': (first, second) => first - second },
  {
    '*': (first, second) => first * second,
    '/': (first, second) => second === 0 ? 0 : first / second,
    '%': (first, second) => second === 0 ? 0 : first % second,
  },
];
const comparisons = 2;
const token = /\s*(?:(\d+(?:\.\d+)?)|'([^']*)'|([a-zA-Z_]\w*(?:\.\w+)*)|([=!<>]=|[-+*/%()<>?:,]))\s*/y;

/** What the formulas of a mod can read anywhere: its settings, with their defaults, and the rules. */
export type Known = Required<Pick<Scope, 'settings' | 'rules'>>;

/**
 * Reads a formula such as `target.hp / 2` or `chance(25) and has(self, 'fog')`. Everything is
 * checked here, so a typo stops the server and not a battle.
 */
export function parseFormula(source: unknown, names: Names, known: Known): Formula {
  if (typeof source !== 'string') return () => source as Value;
  const fail = (problem: string): never => {
    throw new Error(`${problem} in the formula "${source}"`);
  };
  const tokens: { text: string; kind: 'number' | 'text' | 'name' | 'sign' }[] = [];
  for (token.lastIndex = 0; token.lastIndex < source.length;) {
    const start = token.lastIndex, match = token.exec(source);
    if (!match) return fail(`cannot read "${source.slice(start).trim()}"`);
    const kind = (['number', 'text', 'name', 'sign'] as const)[match.slice(1).findIndex((part) => part !== undefined)];
    tokens.push({ kind, text: match.slice(1).find((part) => part !== undefined)! });
  }
  const accepts = (text: string) => tokens[0]?.text === text && tokens[0].kind !== 'text' && Boolean(tokens.shift());
  const expect = (text: string) => accepts(text) || fail(`"${text}" is missing${tokens[0] ? ` before "${tokens[0].text}"` : ' at the end'}`);

  function choice(): Formula {
    const condition = binary(0);
    if (!accepts('?')) return condition;
    const yes = choice();
    expect(':');
    const no = choice();
    return (scope) => condition(scope) ? yes(scope) : no(scope);
  }
  function binary(level: number): Formula {
    if (level === operators.length) return single();
    if (level === comparisons && accepts('not')) {
      const value = binary(level);
      return (scope) => !value(scope);
    }
    let result = binary(level + 1);
    for (;;) {
      const name = Object.keys(operators[level]).find(accepts);
      if (!name) return result;
      const operate = operators[level][name], first = result, second = binary(level + 1);
      result = (scope) => operate(first(scope), second(scope));
    }
  }
  function single(): Formula {
    if (accepts('-')) {
      const value = single();
      return (scope) => -(value(scope) as number);
    }
    if (accepts('(')) {
      const value = choice();
      expect(')');
      return value;
    }
    const next = tokens.shift();
    if (!next || next.kind === 'sign') return fail(next ? `unexpected "${next.text}"` : 'something is missing at the end');
    if (next.kind === 'text') return () => next.text;
    if (next.kind === 'number') return () => Number(next.text);
    if (next.text === 'true' || next.text === 'false') return () => next.text === 'true';
    return accepts('(') ? call(next.text) : read(next.text);
  }
  function call(name: string): Formula {
    if (!Object.hasOwn(functions, name)) return fail(`unknown function "${name}"`);
    const [count, run] = functions[name];
    if (['random', 'chance'].includes(name) && !names.includes('random')) fail(`"${name}" cannot be used here`);
    const values: Formula[] = [];
    while (values.length < count) {
      if (values.length > 0) expect(',');
      values.push(choice());
    }
    expect(')');
    return (scope) => run(scope, ...values.map((value) => value(scope)));
  }
  function read(path: string): Formula {
    const [name, field, ...rest] = path.split('.') as [keyof Scope, string?, ...string[]];
    if (name === 'random' || !names.includes(name)) {
      return fail(`unknown name "${name}" (possible here: ${names.filter((known) => known !== 'random').join(', ')})`);
    }
    if (rest.length > 0) return fail(`unknown name "${path}"`);
    if (name === 'settings' || name === 'rules') {
      const isKnown = field && Object.hasOwn(known[name], field) && typeof known[name][field] !== 'object';
      if (!isKnown) return fail(unknown(name.slice(0, -1), field ?? '', Object.keys(known[name])));
      return (scope) => scope[name][field];
    }
    if (field === undefined) return (scope) => scope[name] as Value;
    if (!(name === 'self' || name === 'target') || !Object.hasOwn(playerFields, field)) return fail(`unknown name "${path}"`);
    return (scope) => playerFields[field](scope[name] as Player);
  }

  const result = choice();
  return tokens.length > 0 ? fail(`unexpected "${tokens[0].text}"`) : result;
}

/** A battle to try formulas on when a mod loads. */
const trial = (known: Known): Required<Scope> => {
  const player: Player = { id: 1, name: '', hp: 1, mp: 1, cp: 1, items: [] };
  return { ...known, mode: '', gf: 1, players: 2, self: player, target: player, value: 1, damage: 1, atk: 1, random: () => 0 };
};

/** Like `parseFormula`, but refuses texts and players as the result. */
export function parseNumber(source: unknown, names: Names, known: Known): Formula {
  const formula = parseFormula(source, names, known);
  const result = formula(trial(known));
  if (!['number', 'boolean'].includes(typeof result)) throw new Error(`the formula "${source}" does not give a number`);
  return formula;
}

/** Numbers in the game are whole. */
export const wholeNumber = (value: Value): number => Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0;
