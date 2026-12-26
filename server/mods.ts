import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { ItemDefinition } from '../src/domain/models.ts';
import {
  addCards, cardKey, emptyModContent, ModInfo, enabledMods, isAllowed, matchesCard, patchCards, registerContent, requireCard, settingValues,
  type CardContent, type CardFields, type ModeInfo, type ModSetting, type RoomChoice, type RoomSetup,
} from '../src/domain/mod-content.ts';
import { baseRules, changeRules, defaultRules, type Rules } from '../src/domain/rules.ts';
import { Battle } from './battle/battle.ts';
import { engine, itemCatalog, translations } from './engine.ts';
import { hasInterface } from './client-bundle.ts';
import { findMods, inFile, readJson, type ModFiles } from './mod-files.ts';
import { checkValue, unknown, type Refer, type Reference } from './mods/check.ts';
import {
  cardFilter, compilePatches, compileRules, isNumberField, originalAbility,
  type Changes, type Context, type FromRoom, type ModCard, type RuleChanges,
} from './mods/content.ts';
import { compileEffects, withEffects, type CompiledEffects, type Effects } from './mods/effects.ts';
import { cardTriggers, codeSchema, dataSchema, originals, textSchema } from './mods/schema.ts';
import type { Matchmaking } from './rooms/duel.ts';
import type { RoomService } from './rooms/service.ts';
import type { Game, Player, Room } from './types.ts';

/** Receives the class built so far and returns one that extends it. */
type Mixin<Class> = (Base: Class) => Class;

/** English texts for what a mod adds. Its i18n files can translate them. */
interface Texts {
  name?: string;
  text?: string;
}

export interface Mode extends ModeInfo, Texts {
  /** Only for the `duel` base. */
  matchmaking?: Matchmaking;
  /** Applied after the rules of mods. */
  rules?: Changes<RuleChanges>;
  /**
   * Limits which cards exist, for example `['weapons/*', '!weapons/saver-rod']`. Discard, Sacrifice
   * and guardian cards without `modes` always do.
   */
  cards?: readonly string[] | ((card: ItemDefinition) => boolean);
}

interface RoomContext {
  rooms: RoomService;
  /** A working copy. Changes are saved and sent when the action or hook returns. */
  room: Room;
  mode: string;
  setup: RoomSetup;
}

export interface ActionContext extends RoomContext {
  member: Room['users'][number];
  isOwner: boolean;
  /** Whatever the client sent. Validate it. */
  data: unknown;
  /** Runs changes on the current battle and sends the events they emit. */
  battle(change: (battle: Battle) => void): void;
}

export interface QueryContext {
  rooms: RoomService;
  userId: string;
  /** Whatever the client sent. Validate it. */
  data: unknown;
}

export interface GameOver extends RoomContext {
  game: Game;
  /** The last player, or their whole team. Players who left have a `userId` and `isBot`. */
  winners: Player[];
}

type Described<Content> = { [Id in keyof Content]: Content[Id] & Texts };
type Active<Content> = { [Id in keyof Content]: Content[Id] & { effects?: Effects } };

/**
 * What a mod adds, in `data.json`, `server.ts` or both; docs/MODDING.md has the guide. IDs are the
 * keys. Content and hooks only count in rooms that have the mod on, except for `extendRooms` and
 * `onServer`. Functions are only possible in `server.ts`.
 */
export interface ServerMod {
  settings?: Record<string, ModSetting & Texts>;
  cards?: Record<string, ModCard>;
  /** Changes to original cards (`weapons/saver-rod`) or ones that a mod adds (`mod/card`). */
  patches?: Changes<Record<string, ModCard>>;
  rules?: Changes<RuleChanges>;
  categories?: Described<CardContent['categories']>;
  elements?: Described<CardContent['elements']>;
  curses?: Active<Described<CardContent['curses']>>;
  guardians?: Active<Described<CardContent['guardians']>>;
  /** Every new ability that cards name, also those that only `extendBattle` gives a meaning. */
  abilities?: Record<string, { base?: string; text?: string; effects?: Effects }>;
  modes?: Record<string, Mode>;
  /** What happens to everybody. */
  effects?: Effects;
  /** Overrides battle methods. `this.mode` is the mode and `this.setup` has the settings. */
  extendBattle?: Mixin<typeof Battle>;
  /** Overrides the service behind joining, starting, commands and chat. */
  extendRooms?: Mixin<typeof RoomService>;
  /** Called with `mod.action(room, name, data)`. Not async. Throw `HttpError` to refuse. Returns the reply. */
  actions?: Record<string, (context: ActionContext) => object | void>;
  /** Like `actions`, but outside any room. Called with `mod.query(name, data)`. */
  queries?: Record<string, (context: QueryContext) => object | void>;
  /** Runs once when a game ends, for example to change `rooms.playerData`. */
  onGameOver?(result: GameOver): void;
  /** Runs before the server starts listening, for example to add routes. */
  onServer?(server: FastifyInstance, rooms: RoomService): unknown;
}

/**
 * A mode with the mods and settings of a room. A vanilla one is the untouched original game:
 * `BattleClass` is `Battle` itself, with the original cards and rules.
 */
export type Variant = Readonly<{ setup: RoomSetup; BattleClass: typeof Battle; isVanilla: boolean }>;

/** A mode ready to use. */
interface LoadedMode extends ModeInfo {
  matchmaking: Matchmaking;
  rules: FromRoom<Partial<Rules>>[];
  accepts(card: ItemDefinition): boolean;
}

/** Both files of a mod together. Code comes after data. */
interface LoadedMod extends Pick<ServerMod, 'extendBattle' | 'extendRooms' | 'actions' | 'queries' | 'onGameOver' | 'onServer'> {
  settings: Record<string, ModSetting>;
  patches: FromRoom<Record<string, CardFields>>[];
  rules: FromRoom<Partial<Rules>>[];
}

const originalModes: Record<string, LoadedMode> = Object.fromEntries((['training', 'private', 'duel'] as const)
  .map((base) => [base, { base, matchmaking: {}, rules: [], accepts: () => true }]));
/** Whether `use` happens. Attacks and defenses have `hit` and `defend`, and three devils act without it. */
const canUse = ({ attack, category, ability }: ItemDefinition): boolean => attack <= 0
  && [engine.CategorySundries, engine.CategoryMiracles, engine.CategoryGuardians, engine.CategoryPhenomena, engine.CategoryDevils].includes(category)
  && !['dealDamage', 'boostSomething', 'removeSomething'].includes(ability);
/** Where clients find the texts of added content: the group for names and the one for descriptions. */
const textGroups = {
  categories: ['reference'],
  elements: ['elementNames', 'elementDescriptions'],
  curses: ['curseNames', 'curseDescriptions'],
  guardians: ['guardianNames', 'guardianDescriptions'],
  modes: ['modeNames', 'modeDescriptions'],
} as const;
const { abilities: originalAbilities, cards: _, ...otherOriginals } = originals;
const originalContent = Object.values(otherOriginals).flat();
const singular: Record<Reference, string> = {
  cards: 'card', categories: 'category', elements: 'element', curses: 'curse', guardians: 'guardian', modes: 'mode', abilities: 'ability',
};

export class ModRegistry {
  readonly content = emptyModContent();
  readonly mods = new Map<string, LoadedMod>();
  readonly modes: Record<string, LoadedMode> = { ...originalModes };
  /** `public` folders, with the last loaded mod first because its files win. */
  readonly publicDirectories: string[] = [];
  /** Those with a client.tsx or style.css. */
  readonly interfaces: ModFiles[] = [];
  /** Every card that a loaded mod adds, before any patch. IDs are the same in all rooms. */
  private readonly catalog = new engine.ItemCatalog();
  private readonly variants = new Map<string, Variant>();
  /** By the ID of what has the effects, or the ID of the mod. */
  private readonly effects = { abilities: new Map(), curses: new Map(), guardians: new Map(), mods: new Map() } as
    Record<'abilities' | 'curses' | 'guardians' | 'mods', Map<string, { mod: string; place: string; effects: CompiledEffects }>>;
  /** IDs that mods use, to look up once all of them are loaded. */
  private readonly references: { file: string; reference: Parameters<Refer>[0] }[] = [];

  /** Whether results change ratings and a ranking. */
  isRated(mode: string): boolean {
    return this.hasMode(mode) && this.modes[mode].base === 'duel' && this.modes[mode].matchmaking.rated !== false;
  }

  hasMode(mode: string): boolean {
    return Object.hasOwn(this.modes, mode);
  }

  /** `name` is `<mod>:<action>`. */
  action(name: string) {
    const [id, action] = name.split(':');
    const { actions = {} } = this.mods.get(id) ?? {};
    return Object.hasOwn(actions, action) ? actions[action] : undefined;
  }

  /** `name` is `<mod>:<query>`. */
  query(name: string) {
    const [id, query] = name.split(':');
    const { queries = {} } = this.mods.get(id) ?? {};
    return Object.hasOwn(queries, query) ? queries[query] : undefined;
  }

  /** Stored games refer to cards by position, so they only stay valid while this does not change. */
  get contentKey(): string {
    const { cards, setups } = this.content;
    const key = JSON.stringify([Object.keys(cards), Object.entries(setups).map(([mode, { hiddenCards }]) => [mode, hiddenCards])]);
    return key === '[[],[["training",[]],["private",[]],["duel",[]]]]' ? '' : createHash('sha256').update(key).digest('hex');
  }

  /** `parts` are the contents of `data.json` and `server.ts`, by file. */
  add(files: ModFiles, parts: Record<string, ServerMod>): void {
    const { directory, onlyInOwnModes, settings: chosen = {}, ...info } = files;
    const { id } = info, { content } = this, texts: Record<string, Record<string, string>> = {};
    const inPart = (file: string, run: () => void) => inFile(`mods/${id}/${file}`, run);
    const entries = Object.entries(parts);
    const mod: LoadedMod = Object.assign({}, ...entries.map(([, part]) => part), { settings: {}, patches: [], rules: [] });
    this.mods.set(id, mod);
    for (const [file, part] of entries) {
      inPart(file, () => {
        checkValue(file.endsWith('.json') ? dataSchema : codeSchema, part, (reference) => {
          this.references.push({ file: `mods/${id}/${file}`, reference });
        });
        this.addSettings(mod, part.settings ?? {}, id, texts);
      });
    }
    inFile(`mods/settings.json: ${id}`, () => Object.entries(chosen).forEach(([name, value]) => {
      const setting = mod.settings[name];
      if (!setting) throw new Error(unknown('setting', name, Object.keys(mod.settings)));
      if (!isAllowed(setting, value)) throw new Error(`${name} cannot be ${JSON.stringify(value)}`);
      setting.default = value as ModSetting['default'];
    }));
    // Formulas of one file can read the settings of the other.
    const defaults = Object.fromEntries(Object.entries(mod.settings).map(([name, setting]) => [name, setting.default]));
    for (const [file, part] of entries) inPart(file, () => this.addPart(id, mod, part, { place: `mods/${id}/${file}`, settings: defaults, rules: defaultRules, refer: this.lookUp }, texts));
    const folder = join(directory, 'i18n');
    content.locales[id] = Object.fromEntries((existsSync(folder) ? readdirSync(folder) : []).map((file) => {
      const path = join(folder, file), found = readJson(path);
      inPart(`i18n/${file}`, () => checkValue(textSchema(Object.keys(translations.texts)), found));
      const { strings, ...groups } = found;
      return [basename(file, '.json'), { ...groups, [`mod:${id}`]: strings }];
    }));
    const english = content.locales[id].en ?? {};
    content.locales[id].en = Object.fromEntries([...Object.keys(texts), ...Object.keys(english)]
      .map((group) => [group, { ...texts[group], ...english[group] }]));
    content.mods.push({ ...info, chosenBy: this.whoChooses(files, Object.assign({}, ...Object.values(parts))), settings: mod.settings });
    if (existsSync(join(directory, 'public'))) this.publicDirectories.unshift(join(directory, 'public'));
    if (hasInterface(files)) this.interfaces.push(files);
  }

  private whoChooses({ id, directory, requires, onlyInOwnModes }: ModFiles, parts: ServerMod): ModInfo['chosenBy'] {
    if (onlyInOwnModes) {
      if (!('modes' in parts)) throw new Error(`mods/${id}/mod.json: onlyInOwnModes needs "modes"`);
      return 'mode';
    }
    const { mods, locales } = this.content;
    const addsToMenu = 'modes' in parts || 'extendRooms' in parts || Object.values(locales[id]).some(({ langNames }) => langNames);
    const changesRooms = Object.keys(parts).some((key) => !['$schema', 'settings', 'modes', 'extendRooms', 'queries', 'onServer'].includes(key));
    if (changesRooms) return 'room';
    if (!addsToMenu && (hasInterface({ directory }) || existsSync(join(directory, 'i18n')))) return 'player';
    return 'settings' in parts || mods.some((mod) => mod.chosenBy === 'room' && requires.includes(mod.id)) ? 'room' : 'nobody';
  }

  private addSettings(mod: LoadedMod, settings: NonNullable<ServerMod['settings']>, id: string, texts: Record<string, Record<string, string>>): void {
    for (const [name, { name: title, ...setting }] of Object.entries(settings)) {
      if (Object.hasOwn(mod.settings, name)) throw new Error(`settings.${name}: exists in both files`);
      if (!isAllowed(setting, setting.default)) throw new Error(`settings.${name}: the default is not one of the allowed values`);
      mod.settings[name] = { ...setting };
      if (title) (texts[`mod:${id}`] ??= {})[`settings.${name}`] = title;
    }
  }

  private addPart(id: string, mod: LoadedMod, part: ServerMod, known: Context, texts: Record<string, Record<string, string>>): void {
    const { content } = this;
    const addEffects = (kind: keyof ModRegistry['effects'], key: string, effects: Effects | undefined, path: string, allowed: readonly string[]) => {
      const wrong = Object.keys(effects ?? {}).find((name) => !allowed.includes(name));
      if (wrong) throw new Error(`${path}: "${wrong}" does not work here. Possible: ${allowed.join(', ')}`);
      const both = kind === 'mods' ? `mods/${this.effects.mods.size}` : key;
      if (effects) this.effects[kind].set(both, { mod: id, place: `${known.place}: ${path}`, effects: compileEffects(id, effects, path, known) });
    };
    const addAbility = (key: string, { text, effects, base }: NonNullable<ServerMod['abilities']>[string], path: string) => {
      addEffects('abilities', key, effects, `${path}.effects`, [...cardTriggers, 'atk']);
      if (text) (texts.abilities ??= {})[key] = text;
      const passive = effects !== undefined && !effects.use && !base;
      content.abilities[key] = { mod: id, ...(base && { base }), ...(passive && { passive }) };
    };
    /** Effects or a text of a card make an ability of its own, on top of the one it names. */
    const ownAbility = (key: string, card: ModCard, path: string, original = card.ability): CardFields => {
      const { effects, text, ...fields } = card;
      if (!effects && !text) return fields as CardFields;
      if (key.endsWith('*')) throw new Error(`${path}: put the effects or text under "abilities" and name the ability here`);
      let ability = `${id}/${key}`;
      while (content.abilities[ability]) ability += "'";
      const base = card.ability ?? original;
      if (base && !originalAbilities.includes(base)) {
        throw new Error(`${path}: cannot have effects or a text next to the added ability "${base}". Put them there`);
      }
      addAbility(ability, { text, effects, base }, path);
      return { ...fields, ability } as CardFields;
    };

    for (const kind of ['categories', 'curses', 'elements', 'guardians', 'modes', 'abilities'] as const) {
      for (const [key, fields] of Object.entries(part[kind] ?? {})) {
        const isTaken = originalContent.includes(key) || Object.hasOwn(content[kind], key) || (kind === 'abilities' && originalAbilities.includes(key));
        if (isTaken) throw new Error(`${kind}.${key}: "${key}" already exists`);
        if (kind === 'abilities') {
          addAbility(key, fields, `abilities.${key}`);
          continue;
        }
        const { name = key, text, effects, ...rest } = fields as Texts & { effects?: Effects };
        const [names, descriptions] = textGroups[kind];
        (texts[names] ??= {})[key] = name;
        if (text && descriptions) (texts[descriptions] ??= {})[key] = text;
        if (kind === 'curses' || kind === 'guardians') {
          addEffects(kind, key, effects, `${kind}.${key}.effects`, ['hit', 'hurt', 'defend', 'turnEnd', 'dying', 'atk', 'damageTaken']);
        }
        if (kind === 'modes') this.addMode(id, key, rest as Mode, known);
        else Object.assign(content[kind], { [key]: { ...rest, mod: id } });
      }
    }
    addEffects('mods', id, part.effects, 'effects', ['start', 'hit', 'hurt', 'defend', 'turnEnd', 'dying', 'atk', 'damageTaken']);

    const formulas: Record<string, ModCard> = {};
    for (const [name, card] of Object.entries(part.cards ?? {})) {
      const key = `${id}/${name}`;
      if (content.cards[key]) throw new Error(`cards.${name}: exists in both files`);
      const fields = Object.entries(ownAbility(name, card, `cards.${name}`));
      const isFormula = ([field, value]: [string, unknown]) => isNumberField(field) && typeof value === 'string';
      content.cards[key] = Object.fromEntries(fields.filter((field) => !isFormula(field)));
      if (fields.some(isFormula)) formulas[key] = Object.fromEntries(fields.filter(isFormula));
    }
    // Cards are the same in all rooms, so numbers that settings decide are changes like any other.
    mod.patches.push(...compilePatches(id, 'cards', formulas, known));
    const withAbilities = <Change>(change: Change, path: string): Change => change instanceof Function ? change
      : Object.fromEntries(Object.entries(change as Record<string, ModCard>).map(([key, card]) => [key, key === 'if' ? card
        : ownAbility(key, card, `${path}.${key}`, originalAbility(key) ?? content.cards[key]?.ability)])) as Change;
    const { patches = {}, rules = {} } = part;
    mod.patches.push(...compilePatches(id, 'patches', Array.isArray(patches)
      ? patches.map((change, index) => withAbilities(change, `patches[${index}]`)) : withAbilities(patches, 'patches'), known));
    mod.rules.push(...compileRules(id, 'rules', rules, known));
  }

  private addMode(id: string, key: string, { base, rules = {}, cards, matchmaking = {} }: Mode, known: Context): void {
    // Clients have to wait longer than it takes the bots to come.
    const waitSeconds = (matchmaking.botsAfterSeconds ?? 5) + 5, path = `modes.${key}`;
    if (Object.keys(matchmaking).length > 0 && base !== 'duel') throw new Error(`${path}.matchmaking: only works with the base "duel"`);
    const mode: LoadedMode = {
      base,
      matchmaking: { waitSeconds, ...matchmaking },
      rules: compileRules(id, `${path}.rules`, rules, known),
      accepts: cards instanceof Function ? cards : () => true,
    };
    this.modes[key] = mode;
    this.content.modes[key] = { base, matchmaking: mode.matchmaking, mod: id };
    // Patterns can name cards of mods that load later.
    if (Array.isArray(cards)) this.filters.push(() => { mode.accepts = cardFilter(cards, `mods/${id}: ${path}.cards`, this.catalog.models.map(cardKey)); });
  }

  private readonly filters: (() => void)[] = [];

  /** Throws unless something has this ID. */
  private readonly lookUp: Refer = ({ kind, id, path, isPattern }) => {
    if (isPattern) {
      const name = id.replace(/^!/, ''), group = name.replace(/\/\*$/, '');
      if (name === '*' || (group !== name && (this.mods.has(group) || originals.categories.includes(group) || Object.hasOwn(this.content.categories, group)))) return;
      id = name;
    }
    // Only original ones have rules of their own that others can follow.
    const added = path.endsWith('.base') ? {} : this.content[kind];
    if (!originals[kind].includes(id) && !Object.hasOwn(added, id)) {
      throw new Error(`${path}: ${unknown(singular[kind], id, [...originals[kind], ...Object.keys(added)])}`);
    }
  };

  /** Checks and applies the content once every mod was added. */
  finish(): this {
    const { cards, locales, mods, setups } = this.content;
    this.references.forEach(({ file, reference }) => inFile(file, () => this.lookUp(reference)));
    registerContent(this.content);
    this.catalog.restore(itemCatalog.models);
    addCards(this.catalog, cards);
    this.filters.forEach((apply) => apply());
    for (const [id, languages] of Object.entries(locales)) {
      for (const [language, groups] of Object.entries(languages)) {
        inFile(`mods/${id}/i18n/${language}.json`, () => Object.keys(groups.cards ?? {}).forEach((key) => requireCard(this.catalog, key)));
      }
    }
    for (const mode of Object.keys(this.modes)) setups[mode] = this.variant(mode).setup;
    // Mods that are off by default have to work too.
    this.variant('private', { mods: mods.map(({ id }) => id) });
    return this;
  }

  /** `choice` is what the owner of a room picked. Mods and settings that do not exist are ignored. */
  variant(mode: string, choice?: Partial<RoomChoice>): Variant {
    const mods = enabledMods(this.content.mods, this.content.modes[mode]?.mod, choice?.mods);
    const settings = settingValues(this.content.mods.filter(({ id }) => mods.includes(id)), choice?.settings);
    const key = JSON.stringify([mode, settings]);
    const variant = this.variants.get(key) ?? this.createVariant(mode, { mods, settings });
    // Room owners choose settings freely, so do not keep all of them.
    if (this.variants.size > 200) this.variants.clear();
    this.variants.set(key, variant);
    return variant;
  }

  private createVariant(mode: string, choice: RoomChoice): Variant {
    const mods = choice.mods.map((id) => this.mods.get(id)!);
    const { base, rules: modeRules, accepts } = this.modes[mode];
    let rules = baseRules(base);
    const changes = [...choice.mods.map((id) => ({ place: `mods/${id}`, rules: this.mods.get(id)!.rules })), { place: `mode ${mode}`, rules: modeRules }];
    for (const { place, rules: ofPlace } of changes) {
      inFile(place, () => ofPlace.forEach((change) => {
        rules = changeRules(rules, change(choice, rules), engine.allCurses.map((curse) => curse.key));
      }));
    }
    const all = new engine.ItemCatalog();
    all.restore(this.catalog.length ? this.catalog.models : itemCatalog.models);
    const keysOf = (pattern: string) => pattern.endsWith('*') ? all.filter((card) => matchesCard(pattern, card)).map(cardKey) : [pattern];
    const patches = mods.flatMap((mod) => mod.patches.flatMap((change) => Object.entries(change(choice, rules))
      .flatMap(([pattern, fields]) => keysOf(pattern).map((key) => ({ key, fields })))));
    patchCards(all, patches);
    for (const card of all.models) {
      const added = this.effects.abilities.get(card.effect ?? '');
      if (added?.effects.run.use && !canUse(card)) throw new Error(`${added.place}: "use" never happens for "${cardKey(card)}". Attacks have "hit", defenses "defend"`);
      if (card.key && !card.ability && canUse(card) && !card.isPlusAttack) {
        throw new Error(`The card "${card.key}" would do nothing when played. Give it an ability or effects`);
      }
    }
    const isGuardian = (card: ItemDefinition) => card.category === engine.CategoryGuardians;
    const [cards, hidden] = [true, false].map((dealt) => all.filter((card) => {
      const isEssential = isGuardian(card) ? !card.modes : ['discard', 'sacrifice'].includes(card.ability);
      const isLoaded = card.id <= itemCatalog.length || choice.mods.includes(card.key!.split('/')[0]);
      return dealt === (isLoaded && (isEssential || ((card.modes?.includes(mode) ?? true) && accepts(card))));
    }));
    const catalog = new engine.ItemCatalog();
    cards.forEach((card) => catalog.add(card));
    const setup: RoomSetup = { ...choice, rules, patches, hiddenCards: hidden.map(cardKey) };
    if (mods.length === 0) return { setup, BattleClass: Battle, isVanilla: true };
    const guardians = Object.keys(this.content.guardians)
      .filter((id) => cards.some((card) => isGuardian(card) && card.guardian?.key === id && card.guardianAttackRate > 0));
    const RoomBattle: typeof Battle = class extends Battle {
      override readonly mode = mode;
      override readonly setup = setup;
      override readonly rules = rules;
      override get catalog() {
        return catalog;
      }
      override guardianPool() {
        return [...super.guardianPool(), ...guardians];
      }
    };
    const effectsOf = (kind: keyof ModRegistry['effects']) =>
      new Map([...this.effects[kind]].filter(([, { mod }]) => choice.mods.includes(mod)).map(([id, { effects }]) => [id, effects]));
    const withData = withEffects(RoomBattle, {
      abilities: effectsOf('abilities'), curses: effectsOf('curses'), guardians: effectsOf('guardians'), mods: [...effectsOf('mods').values()],
    });
    return { setup, BattleClass: mods.reduce((Result, { extendBattle }) => extendBattle?.(Result) ?? Result, withData), isVanilla: false };
  }
}

/** Reads and checks all mods. Any mistake stops the server with the mod, the file and the problem. */
export async function loadMods(files: readonly ModFiles[] = findMods()): Promise<ModRegistry> {
  const registry = new ModRegistry();
  for (const mod of files) {
    const parts: Record<string, ServerMod> = {};
    const data = join(mod.directory, 'data.json'), code = join(mod.directory, 'server.ts');
    if (existsSync(data)) parts['data.json'] = readJson(data);
    if (existsSync(code)) {
      try {
        const { default: exported } = await import(pathToFileURL(code).href);
        if (exported === undefined) throw new Error('needs "export default { … } satisfies ServerMod"');
        parts['server.ts'] = exported;
      } catch (error) {
        throw new Error(`mods/${mod.id}/server.ts: ${error instanceof Error ? error.message : error}`, { cause: error });
      }
    }
    registry.add(mod, parts);
  }
  return registry.finish();
}
