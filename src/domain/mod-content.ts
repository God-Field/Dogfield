import {
  Category, Curse, GameMode, Guardian, ItemElement, Language,
  addedAbilities, allCategories, allCurses, allGameModes, allGuardians, allItemElements, allLanguages,
} from './enums';
import {applyItemOverride, decodeItemModel} from './decode';
import {cloneModel, type ItemCatalog} from './item-catalog';
import type {ItemDefinition} from './models';
import type {Rules} from './rules';
import {decodeJson} from '../shared/collections';

type CardNumbers = Partial<Record<
  'atk' | 'hitRate' | 'def' | 'abilityValue' | 'price' | 'cost' | 'giftRate' | 'appearanceRate' | 'guardianAttackRate', number>>;

/** Card fields as they appear in `public/i18n/*.json`, plus the fields only mods use. */
export interface CardFields extends CardNumbers {
  name?: string;
  /** Art name under `/images/items/<category>/`, or an absolute path with an extension. */
  imageName?: string;
  category?: string;
  element?: string;
  ability?: string;
  curse?: string;
  guardian?: string;
  isPlusAtk?: true;
  /** The player picks a target before using this card. Weapons always do. */
  targeted?: boolean;
  /** Only these modes deal the card. Every mode does when omitted. */
  modes?: string[];
  /** Cards it can be played together with, besides the usual ones. "!" keeps it apart from them. */
  combinesWith?: string[];
  /** The only attacks it can be played against, by their first card. */
  defendsAgainst?: string[];
}

/** Content by ID. The server adds which mod it comes from. */
type Added<Fields = unknown> = Record<string, Fields & {mod?: string}>;

/** What cards refer to. */
export interface CardContent {
  /** Groups of cards with a Bible page. They follow the rules of `base`, an original category. */
  categories: Added<{base: string}>;
  /** The effects that remove Cold, Fever, Fog and Flash also remove `mild` curses. */
  curses: Added<{color?: string; mild?: boolean}>;
  /**
   * `defendedBy` lists the elements that stop attacks of this one: any card when omitted, none when empty.
   * `defends` lists other elements whose attacks its cards stop.
   */
  elements: Added<{color: string; defendedBy?: string[]; defends?: string[]}>;
  /** They act with the cards that name them in the category `guardians`. */
  guardians: Added<{color: string}>;
}

/** Something that room owners can choose. The default decides the kind: a number, a switch, or one of `options`. */
export interface ModSetting {
  default: number | boolean | string;
  /** Limits of a number, 0 to 99 when omitted. */
  min?: number;
  max?: number;
  options?: readonly string[];
}

/** Values by mod ID and setting ID. */
export type SettingValues = Record<string, Record<string, any>>;

/** The headings of the Mods screen, in this order. */
export const modCategories = ['cards', 'rules', 'players'] as const;

export interface ModInfo {
  id: string;
  name: string;
  description: string;
  category?: typeof modCategories[number];
  /**
   * Who turns it on: the owner of a room, or for a mod that only changes the interface each player in the settings.
   * Nobody does for one that only adds modes, which counts wherever it is loaded, and for one that
   * only counts in its own `modes`.
   */
  chosenBy: 'room' | 'player' | 'nobody' | 'mode';
  /** Whether it is on until somebody turns it off. */
  isDefault: boolean;
  /** Otherwise no menu has it, and nobody can turn it on or off or change its settings. */
  isListed: boolean;
  requires: string[];
  settings: Record<string, ModSetting>;
}

/** The mods that are on, in load order, and all their settings. */
export interface RoomChoice {
  mods: string[];
  settings: SettingValues;
}

/** What the choice of a room comes to. Rooms without their own use the one of their mode. */
export interface RoomSetup extends RoomChoice {
  rules: Readonly<Rules>;
  patches: {key: string; fields: CardFields}[];
  /** Keys of the cards that the room does not have. */
  hiddenCards: string[];
}

export interface ModeInfo {
  /** Which room flow to reuse: one player with bots, friends with a password, or a queue. */
  base: keyof typeof modeIndexes;
  matchmaking?: {rated?: boolean; waitSeconds?: number};
}

/** Everything the server's mods add that a client has to know. Served as `/mods.json`. */
export interface ModContent extends CardContent {
  mods: ModInfo[];
  /** By card key, `<mod>/<id>`. */
  cards: Record<string, CardFields>;
  modes: Added<ModeInfo>;
  /** Those with a `base` follow the rules of that original ability. `passive` ones work from the hand. */
  abilities: Added<{base?: string; passive?: boolean}>;
  /** By mode. */
  setups: Record<string, RoomSetup>;
  /** Text groups by mod ID and language. `mod:<id>` has a mod's own strings and `cards` card names. */
  locales: Record<string, Record<string, Record<string, Record<string, string>>>>;
}

export const emptyModContent = (): ModContent =>
  ({mods: [], cards: {}, categories: {}, curses: {}, elements: {}, guardians: {}, modes: {}, abilities: {}, setups: {}, locales: {}});

/** The mods that are on in a room, with the ones they need. `wanted` is the choice of its owner. */
export function enabledMods(mods: readonly ModInfo[], modeMod?: string, wanted?: readonly string[]): string[] {
  const enabled = new Set([modeMod, ...mods
    .filter(({id, chosenBy, isDefault, isListed}) => chosenBy === 'room' && (isListed && wanted ? wanted.includes(id) : isDefault)).map(({id}) => id)]);
  // Mods load after the ones they require.
  for (const {id, chosenBy, requires} of [...mods].reverse()) {
    if (chosenBy === 'nobody' || enabled.has(id)) [id, ...requires].forEach(id => enabled.add(id));
  }
  return mods.map(({id}) => id).filter(id => enabled.has(id));
}

export const isAllowed = ({default: initial, min = 0, max = 99, options}: ModSetting, value: any): boolean =>
  options ? options.includes(value)
    : typeof initial === 'number' ? Number.isInteger(value) && value >= min && value <= max : typeof value === typeof initial;

/** Every setting of these mods. Changes that are not allowed count as not made. */
export const settingValues = (mods: readonly ModInfo[], changes: SettingValues = {}): SettingValues =>
  Object.fromEntries(mods.map(({id, settings, isListed}) => [id, Object.fromEntries(Object.entries(settings).map(([name, setting]) => {
    const value = changes[id]?.[name];
    return [name, isListed && isAllowed(setting, value) ? value : setting.default];
  }))]));

/** How a choice differs from the defaults. Browsers keep only that, so that mods and defaults that change still count. */
export interface ModChanges {
  mods?: Record<string, boolean>;
  settings?: SettingValues;
}
const changed = <Value>(values: Record<string, Value>, isChanged: (id: string, value: Value) => boolean): Record<string, Value> =>
  Object.fromEntries(Object.entries(values).filter(([id, value]) => isChanged(id, value)));

export function changesOf(mods: readonly ModInfo[], defaults: readonly string[], choice: RoomChoice): ModChanges {
  const settings = settingValues(mods, choice.settings), initial = settingValues(mods);
  return {
    mods: changed(Object.fromEntries(mods.map(({id}) => [id, choice.mods.includes(id)])), (id, isOn) => isOn !== defaults.includes(id)),
    settings: changed(Object.fromEntries(mods.map(({id}) => [id, changed(settings[id], (name, value) => value !== initial[id][name])])),
      (_, values) => Object.keys(values).length > 0),
  };
}
export const withChanges = (mods: readonly ModInfo[], defaults: readonly string[], changes: ModChanges | null): RoomChoice => ({
  mods: mods.filter(({id, isListed}) => (isListed ? changes?.mods?.[id] : undefined) ?? defaults.includes(id)).map(({id}) => id),
  settings: settingValues(mods, changes?.settings),
});

/** `category/imageName` for original cards, `mod/card` for added ones. */
export const cardKey = (card: ItemDefinition): string => card.key ?? `${card.category.key}/${card.imageName}`;

/** Whether a pattern names a card: its key, `<category>/*`, `<mod>/*` or `*`. */
export function matchesCard(pattern: string, card: ItemDefinition): boolean {
  const groups = [card.category.key, card.shownCategory.key, cardKey(card).split('/')[0]];
  return pattern === '*' || pattern === cardKey(card) || groups.some(group => pattern === `${group}/*`);
}
/** Whether a list has a card, or null when it does not mention it. "!" in front of a pattern takes cards out. */
export function listsCard(patterns: readonly string[], card: ItemDefinition): boolean | null {
  const found = patterns.filter(pattern => matchesCard(pattern.replace(/^!/, ''), card));
  return found.length === 0 ? null : !found.some(pattern => pattern.startsWith('!'));
}

export function requireCard(catalog: ItemCatalog, key: string): ItemDefinition {
  const card = catalog.find(card => cardKey(card) === key);
  if (!card) throw new Error(`Unknown card: ${key}`);
  return card;
}

function decodeFields(key: string, fields: CardFields): Map<string, unknown> {
  const known = {category: allCategories, element: allItemElements, curse: allCurses, guardian: allGuardians};
  for (const [field, values] of Object.entries(known)) {
    const id = fields[field as keyof typeof known];
    if (id !== undefined && !values.some(value => value.key === id)) throw new Error(`Card "${key}" has an unknown ${field}: ${id}`);
  }
  return decodeJson(fields) as Map<string, unknown>;
}

/** Appends cards after the original ones, so both sides agree on model IDs. Needs `registerContent` first. */
export function addCards(catalog: ItemCatalog, cards: ModContent['cards']): void {
  for (const [key, {modes, ...fields}] of Object.entries(cards)) {
    const id = key.split('/')[1];
    decodeItemModel([decodeFields(key, {name: id, imageName: id, ...fields})], catalog);
    Object.assign(catalog.requireModel(catalog.length - 1), {key, original: null, ...(modes && {modes})});
  }
}

export function patchCards(catalog: ItemCatalog, patches: RoomSetup['patches']): void {
  for (const {key, fields} of patches) {
    const card = requireCard(catalog, key);
    if (card.original === undefined) card.original = cloneModel(card);
    card.key = key;
    applyItemOverride(card, decodeFields(key, fields));
    if (fields.modes) card.modes = fields.modes;
  }
  catalog.recalculateGiftRates();
}

function register<Fields, Value extends {key: string}>(
  values: Value[], added: Record<string, Fields>, create: (id: string, index: number, fields: Fields) => Value,
): void {
  for (const [id, fields] of Object.entries(added)) {
    if (!values.some(({key}) => key === id)) values.push(create(id, values.length, fields));
  }
}

const modeIndexes = {training: 0, private: 1, duel: 2} as const;

/** The lists are shared by all rooms. `hiddenCards` and `mods` tell what a room has. */
export function registerContent({categories, curses, elements, guardians, modes, abilities, locales}: ModContent): void {
  for (const [id, ability] of Object.entries(abilities)) addedAbilities.set(id, ability);
  register(allCategories, categories, (id, _, {base}) => {
    const parent = allCategories.find(category => category.key === base);
    if (!parent) throw new Error(`Category "${id}" has an unknown base: ${base}`);
    return new Category(id, parent.index, id, parent);
  });
  register(allCurses, curses, (id, index, {color, mild}) => new Curse(id, index, id, color, mild));
  register(allItemElements, elements, (id, index, {color, defendedBy, defends}) =>
    new ItemElement(id, index, id, color, defendedBy, defends));
  register(allGuardians, guardians, (id, index, {color}) => new Guardian(id, index, id, color));
  // Views branch on `mode.index`, so an added mode shares the index of its base.
  register(allGameModes, modes, (id, _, {base, matchmaking = {}}) =>
    new GameMode(id, modeIndexes[base], id, matchmaking.rated, matchmaking.waitSeconds));
  for (const {langNames = {}} of Object.values(locales).flatMap(languages => Object.values(languages))) {
    register(allLanguages, langNames, (id, index) => new Language(id, index, id));
  }
}
