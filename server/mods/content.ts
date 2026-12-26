import type { CardFields, RoomChoice } from '../../src/domain/mod-content.ts';
import type { Disease, Rules } from '../../src/domain/rules.ts';
import type { ItemDefinition } from '../../src/domain/models.ts';
import { itemCatalog } from '../engine.ts';
import { cardKey } from '../../src/domain/mod-content.ts';
import { checkValue, type Refer, type Schema } from './check.ts';
import type { Amount, Effects } from './effects.ts';
import { parseNumber, wholeNumber, type Known, type Names } from './formula.ts';
import { codeSchema } from './schema.ts';

/** A card as mods write it: numbers can be formulas that read settings and rules. */
export interface ModCard extends Omit<CardFields, keyof typeof numberFields> {
  text?: string;
  effects?: Effects;
}
export interface ModCard extends Partial<Record<keyof typeof numberFields, Amount>> {}
const numberFields = {
  atk: 1, hitRate: 1, def: 1, abilityValue: 1, price: 1, cost: 1, giftRate: 1, appearanceRate: 1, guardianAttackRate: 1,
};
export const isNumberField = (name: string): name is keyof typeof numberFields => Object.hasOwn(numberFields, name);

export type RuleChanges = Partial<Omit<Rules, 'diseases'> | Record<Exclude<keyof Rules, 'diseases' | 'tiebreakValues'>, Amount>>
  & { diseases?: readonly (Omit<Disease, 'damage'> & { damage: Amount })[] };

/** One part of the changes, which can depend on a condition. */
type Block<Fields> = Fields & { if?: string };
/** Works changes out from the settings of a room and the rules so far. */
export type FromRoom<Fields> = (choice: RoomChoice, rules: Readonly<Rules>) => Fields;
export type Changes<Fields> = Block<Fields> | FromRoom<Fields> | (Block<Fields> | FromRoom<Fields>)[];

const names: Names = ['settings', 'rules'];
type Read = (choice: RoomChoice, rules: Readonly<Rules>) => number;

function reader(id: string, path: string, source: unknown, known: Known): Read {
  if (typeof source === 'number') return () => source;
  try {
    const formula = parseNumber(source, names, known);
    return ({ settings }, rules) => wholeNumber(formula({ settings: settings[id] ?? {}, rules }));
  } catch (error) {
    throw new Error(`${path}: ${(error as Error).message}`);
  }
}

/** What formulas can read, and where IDs that functions return are looked up. */
export interface Context extends Known {
  /** `mods/<mod>/<file>`, for messages. */
  place: string;
  refer: Refer;
}

/** Prepares every formula in `changes`, and checks what functions return. */
function compile<Fields extends object>(
  kind: 'rules' | 'patches', id: string, path: string, changes: Changes<Fields>, known: Context,
  prepare: (fields: Fields, path: string) => FromRoom<Fields>,
): FromRoom<Fields>[] {
  const compileBlock = ({ if: condition, ...fields }: Block<Fields>, path: string): FromRoom<Fields> => {
    const isOn = condition === undefined ? () => 1 : reader(id, `${path}.if`, condition, known);
    const resolve = prepare(fields as unknown as Fields, path);
    return (choice, rules) => isOn(choice, rules) ? resolve(choice, rules) : {} as Fields;
  };
  const schema: Schema = { ...codeSchema.properties![kind].anyOf![0], $defs: codeSchema.$defs };
  return [changes].flat().map((change, index) => {
    const place = Array.isArray(changes) ? `${path}[${index}]` : path;
    if (!(change instanceof Function)) return compileBlock(change as Block<Fields>, place);
    return (choice, rules) => {
      const result = change(choice, rules);
      try {
        checkValue(schema, result, known.refer);
      } catch (error) {
        throw new Error(`mods/${id}/server.ts: ${place}: ${(error as Error).message}`);
      }
      return compileBlock(result, place)(choice, rules);
    };
  });
}

const mapValues = <From, To>(fields: Record<string, From>, map: (value: From, key: string) => To): Record<string, To> =>
  Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, map(value, key)]));

export const compileRules = (id: string, path: string, changes: Changes<RuleChanges>, known: Context): FromRoom<Partial<Rules>>[] =>
  compile('rules', id, path, changes, known, (fields, path) => {
    const diseases = fields.diseases?.map(({ id: curse, damage }, index) =>
      ({ curse, damage: reader(id, `${path}.diseases[${index}].damage`, damage, known) }));
    const numbers = Object.entries(fields).filter(([name]) => name !== 'diseases' && name !== 'tiebreakValues')
      .map(([name, value]) => [name, reader(id, `${path}.${name}`, value, known)] as const);
    return (choice, rules) => ({
      ...fields,
      ...Object.fromEntries(numbers.map(([name, read]) => [name, read(choice, rules)])),
      ...(diseases && { diseases: diseases.map(({ curse, damage }) => ({ id: curse, damage: damage(choice, rules) })) }),
    }) as Partial<Rules>;
  }) as FromRoom<Partial<Rules>>[];

export const compilePatches = (
  id: string, path: string, changes: Changes<Record<string, ModCard>>, known: Context,
): FromRoom<Record<string, CardFields>>[] =>
  compile('patches', id, path, changes, known, (cards, path) => {
    const readers = mapValues(cards, ({ effects, text, ...fields }, key) => {
      // Effects become an ability when the mod loads, which is too early for functions.
      if (effects || text) throw new Error(`${path}.${key}: put the effects under "abilities" and name the ability here`);
      return mapValues(fields, (value, name) => isNumberField(name) ? reader(id, `${path}.${path === 'cards' ? key.split('/')[1] : key}.${name}`, value, known) : () => value);
    });
    return (choice, rules) => mapValues(readers, (fields) => mapValues<Read | (() => unknown), unknown>(fields, (read) => read(choice, rules)));
  }) as FromRoom<Record<string, CardFields>>[];

/** Turns `["weapons/*", "!weapons/saver-rod"]` into a filter. */
export function cardFilter(patterns: readonly string[], path: string, keys: readonly string[]): (card: ItemDefinition) => boolean {
  const rules = patterns.map((pattern) => {
    const isLeftOut = pattern.startsWith('!'), name = pattern.replace(/^!/, '');
    const matches = name.endsWith('*') ? (key: string) => key.startsWith(name.slice(0, -1)) : (key: string) => key === name;
    if (!keys.some(matches)) throw new Error(`${path}: no card is called "${name}"`);
    return { isLeftOut, matches };
  });
  const [without, only] = [true, false].map((value) => rules.filter(({ isLeftOut }) => isLeftOut === value));
  return (card) => {
    const isIn = ({ matches }: typeof rules[number]) => matches(cardKey(card));
    return !without.some(isIn) && (only.length === 0 || only.some(isIn));
  };
}

/** The ability that an original card has. */
export const originalAbility = (key: string): string | undefined =>
  itemCatalog.find((card) => cardKey(card) === key)?.ability;
