import { ruleNumbers } from '../../src/domain/rules.ts';
import { engine, itemCatalog } from '../engine.ts';
import { cardKey, modCategories } from '../../src/domain/mod-content.ts';
import type { Reference, Schema } from './check.ts';
import { amountOperations, groups, nameOperations, operationNames, triggers } from './effects.ts';

/*
 * The format of mods, written once. The server checks mods with it, and the build saves it in
 * `dist/schemas/`, which editors use for suggestions and warnings.
 */

const text = (description: string): Schema => ({ type: 'string', description });
const amount = (description: string, limits: Pick<Schema, 'minimum' | 'maximum'> = {}): Schema =>
  ({ description, anyOf: [{ type: 'integer', ...limits }, { type: 'string', description: 'A formula, for example "value / 2"' }] });
const formula = (description: string): Schema => ({ type: 'string', description: `Formula: ${description}` });
const list = (items: Schema, description?: string): Schema => ({ type: 'array', items, ...(description && { description }) });
const object = (description: string, properties: Schema['properties'], more: Schema = {}): Schema =>
  ({ type: 'object', description, additionalProperties: false, properties, ...more });
const byId = (description: string, additionalProperties: Schema, pattern = '^[\\w-]+$'): Schema => ({
  type: 'object', description, additionalProperties,
  propertyNames: { type: 'string', pattern, description: 'use letters, digits and "_"' + (pattern.includes('-') ? ' or "-"' : '') },
});
const ref = (name: string): Schema => ({ $ref: `#/$defs/${name}` });
const steps = (description: string): Schema => ({ description, anyOf: [ref('step'), { type: 'array', items: ref('step') }] });

/** The IDs that the original game has. */
export const originals: Record<Reference, readonly string[]> = {
  cards: itemCatalog.models.map(cardKey),
  categories: engine.allCategories.map(({ key }) => key),
  elements: engine.allItemElements.map(({ key }) => key),
  curses: engine.allCurses.map(({ key }) => key),
  guardians: engine.allGuardians.map(({ key }) => key),
  modes: engine.allGameModes.map(({ key }) => key),
  abilities: [...new Set(itemCatalog.models.map(({ ability }) => ability).filter(Boolean))],
};
const id = (kind: Reference, description: string, extra: readonly string[] = []): Schema =>
  ({ type: 'string', description, examples: [...originals[kind], ...extra], 'x-reference': kind });

const color: Schema = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'write it like #3377dd' };
const names = { name: text('Its name in English. The i18n files can translate it'), text: text('What it does, in English') };
const effects = { effects: ref('effects') };

const operationTexts: Record<keyof typeof amountOperations | keyof typeof nameOperations, string> = {
  damage: 'Takes this much HP',
  addHp: 'Adds HP, or takes it when negative',
  addMp: 'Adds MP. A loss that is larger than the MP continues with the HP',
  addCp: 'Adds money. A loss that is larger than the money continues with the MP',
  setHp: 'Sets the HP',
  setMp: 'Sets the MP',
  setCp: 'Sets the money',
  confuse: 'Loses control for this many turns, or gets it back when negative',
  removeCards: 'Takes this many random cards away. `cards` chooses the kind',
  addBots: 'This many bots join the battle, on the team of the target. Never more players than `maxPlayers` are alive',
  addCurse: 'Gives a curse. An illness that the player has gets worse',
  setCurse: 'Gives a curse, and replaces an illness without making it worse',
  removeCurse: 'Removes a curse, `mild` ones or `all`',
  setGuardian: 'Summons a guardian, or a `random` one',
  removeGuardian: 'Sends the guardian away',
  giveCard: 'Gives a card, or a `random` one',
  redraw: 'Replaces all cards',
  attackWith: 'Attacks with this card, and the target can defend. Only in `use`, `hit`, `hurt` and `defend`',
};
const operationValues: Record<keyof typeof nameOperations, Schema> = {
  addCurse: id('curses', operationTexts.addCurse),
  setCurse: id('curses', operationTexts.setCurse),
  removeCurse: id('curses', operationTexts.removeCurse, ['mild', 'all']),
  setGuardian: id('guardians', operationTexts.setGuardian, ['random']),
  removeGuardian: { enum: [true], description: operationTexts.removeGuardian },
  giveCard: id('cards', operationTexts.giveCard, ['random']),
  redraw: { enum: [true], description: operationTexts.redraw },
  attackWith: id('cards', operationTexts.attackWith),
};
const step = object('One operation, whom it affects and when it happens', {
  ...Object.fromEntries(Object.keys(amountOperations).map((name) => [name, amount(operationTexts[name as keyof typeof amountOperations])])),
  ...operationValues,
  do: steps('Runs several steps. Inside, `target` is whoever `to` chose'),
  oneOf: list(steps('One of the choices'), 'Runs one of these at random'),
  to: {
    enum: Object.keys(groups), type: 'string',
    description: 'Whom it affects. `target` when left out',
  },
  where: formula('which of them, checked for each as `target`, for example "target.hp < 10"'),
  pick: amount('Only this many of them, at random'),
  if: formula('whether it happens at all, for example "chance(25)"'),
  else: steps('What happens instead when `if` is false'),
  times: amount('How often it happens'),
  cards: { enum: ['held', 'performed', 'all'], type: 'string', description: 'For `removeCards`: cards in the hand (default), miracles in use, or both' },
  atk: amount('For `attackWith`: the strength instead of that of the card', { minimum: 0 }),
}, { oneOf: operationNames.map((name) => ({ required: [name] })) });

const triggerTexts: Record<keyof typeof triggers, string> = {
  start: 'When a battle starts, for every player. Only in the `effects` of the mod',
  use: 'When the card takes effect. `self` used it and `target` was chosen. Only for cards',
  hit: 'When an attack took HP. `self` attacked and `target` was hit',
  hurt: 'When an attack took HP. `self` was hit and `target` attacked. Not for cards',
  defend: 'After a defense. `self` defended, `target` attacked, and `damage` is what got through',
  turnEnd: 'When the turn of `self` ends. For a card, while it is in the hand',
  dying: 'When the HP of `self` is 0. Whoever has HP afterwards lives. For a card in the hand, which is used up',
};
export const cardTriggers: readonly string[] = ['use', 'hit', 'defend', 'turnEnd', 'dying'];

const cardFields: Schema['properties'] = {
  ...names,
  imageName: text('The art in `/images/items/<category>/`, or an absolute path such as `/images/items/weapons/saver-rod.webp`'),
  category: id('categories', 'The group it belongs to, which decides how it is played'),
  element: id('elements', 'Its element'),
  ability: id('abilities', 'What it does besides its numbers: an original ability, an added one, or "" for nothing', ['']),
  effects: ref('effects'),
  curse: id('curses', 'The curse that its ability gives'),
  guardian: id('guardians', 'The guardian that acts with it'),
  isPlusAtk: { type: 'boolean', description: 'Whether it adds its ATK to a weapon' },
  targeted: { type: 'boolean', description: 'Whether the player picks a target. Always the case for weapons' },
  modes: list(id('modes', 'A mode'), 'The only modes that have it'),
  combinesWith: list(ref('cards'),
    'Cards it can be played together with, besides the usual ones: keys, "miracles/*", "my-mod/*" or "*". "!" in front keeps it apart from them'),
  defendsAgainst: list(ref('cards'),
    'The only attacks it can be played against, by their first card and whatever their element: keys, "weapons/*", "my-mod/*" or "*". "!" in front takes some out'),
  atk: amount('Attack', { minimum: 0 }),
  hitRate: amount('Chance to hit in percent. Such a card attacks every enemy', { minimum: 0, maximum: 100 }),
  def: amount('Defense', { minimum: 0 }),
  abilityValue: amount('The number that its ability uses, `value` in formulas and `{{value}}` in texts', { minimum: 0 }),
  price: amount('Price in money', { minimum: 0 }),
  cost: amount('MP that a miracle costs', { minimum: 0 }),
  giftRate: amount('How often it is dealt, compared with other cards. Never when left out', { minimum: 0 }),
  appearanceRate: amount('How often a devil appears after the Apocalypse', { minimum: 0 }),
  guardianAttackRate: amount('How often the guardian chooses it, compared with its other cards', { minimum: 0 }),
};
const ruleFields: Schema['properties'] = {
  ...Object.fromEntries(Object.entries(ruleNumbers).map(([name, [original, minimum, maximum]]) =>
    [name, amount(`Originally ${original}. From ${minimum} to ${maximum}`, { minimum, maximum })])),
  tiebreakValues: list({ type: 'integer', minimum: 1, maximum: 9999 }, 'The years of the Apocalypse that a room can choose'),
  diseases: list(object('One level', { id: id('curses', 'A curse'), damage: amount('HP lost each turn. Negative heals') },
    { required: ['id', 'damage'] }), 'From mild to severe. A player has one at most, and an illness past the last one kills'),
};
const condition = { if: formula('whether this part counts, for example "settings.hard"') };
const block = (description: string, schema: Schema): Schema =>
  ({ description, 'x-function': true, anyOf: [schema, { type: 'array', items: { ...schema, 'x-function': true } }] });
const rules = (description: string) => block(description, object('Rules', { ...condition, ...ruleFields }));

const content: Schema['properties'] = {
  settings: byId('What the owner of a room can choose on the Mods screen', object('A setting', {
    default: { description: 'Its kind decides that of the setting', anyOf: [{ type: 'integer' }, { type: 'boolean' }, { type: 'string' }] },
    min: { type: 'integer', description: 'Smallest number, 0 when left out' },
    max: { type: 'integer', description: 'Largest number, 99 when left out' },
    options: list({ type: 'string', pattern: '^\\w+$', description: 'use letters, digits and "_"' }, 'The texts to choose from'),
    name: names.name,
  }, { required: ['default'] }), '^[a-zA-Z_]\\w*$'),
  cards: byId('New cards', object('A card', cardFields, { required: ['category'] })),
  patches: block('Changes to cards that exist, by key or by group such as "weapons/*"', {
    type: 'object', properties: condition,
    propertyNames: { type: 'string', 'x-reference': 'cards', 'x-pattern': true },
    additionalProperties: object('The fields to change', cardFields),
  }),
  rules: rules('Changes to the numbers of the game'),
  categories: byId('New groups of cards with a page in the Bible', object('A category', {
    base: id('categories', 'The original category whose rules it follows'), name: names.name,
  }, { required: ['base'] })),
  elements: byId('New elements', object('An element', {
    color: color, ...names,
    defendedBy: list(id('elements', 'An element'), 'What stops its attacks: any card when left out, none when empty'),
    defends: list(id('elements', 'An element'), 'Other elements that its cards stop'),
  }, { required: ['color'] })),
  curses: byId('New curses', object('A curse', {
    color: color, ...names, ...effects,
    mild: { type: 'boolean', description: 'Whether effects that remove mild curses remove it' },
  })),
  guardians: byId('New guardians. Their cards have the category `guardians`', object('A guardian', {
    color: color, ...names, ...effects,
  }, { required: ['color'] })),
  abilities: byId('New abilities that several cards can have', object('An ability', {
    base: id('abilities', 'An original ability that it has too'), text: names.text, ...effects,
  })),
  modes: byId('New modes in the menu', object('A mode', {
    ...names,
    base: { enum: originals.modes, type: 'string', description: 'How players come together: alone with bots, with a password or in a queue' },
    rules: rules('Applied after those of mods'),
    cards: { ...list({ type: 'string' }, 'The only cards it has, such as "weapons/*", "my-mod/*" or, to leave some out, "!weapons/saver-rod"'), 'x-function': true },
    matchmaking: object('For the base `duel`', {
      players: { type: 'integer', minimum: 2, maximum: 16, description: 'Players who start together, 2 when left out' },
      rated: { type: 'boolean', description: 'False removes ratings and the ranking' },
      botsAfterSeconds: { type: 'integer', minimum: 0, description: 'When bots take the free places' },
      waitSeconds: { type: 'integer', minimum: 1, description: 'How long clients wait' },
      tiebreakGF: { type: 'integer', minimum: 1, description: 'The Apocalypse, 150 when left out' },
      canMatch: { 'x-function': true, enum: [] },
    }),
  }, { required: ['base'] })),
  effects: { ...ref('effects'), description: 'What happens to everybody where the mod is on' },
};
const $defs = {
  step,
  cards: { ...id('cards', 'A card or several', [...originals.categories.map((key) => `${key}/*`), '*']), 'x-pattern': true } as Schema,
  effects: object('What happens at which moment', {
    ...Object.fromEntries(Object.entries(triggerTexts).map(([name, description]) => [name, steps(description)])),
    atk: formula('the strength of attacks, for example "atk + 2"'),
    damageTaken: formula('the damage that `self` takes, for example "damage * 2". Not for cards'),
  }),
};

export const codeSchema: Schema = object('What server.ts exports', {
  ...content,
  ...Object.fromEntries(['extendBattle', 'extendRooms', 'onGameOver', 'onServer'].map((name) => [name, { 'x-function': true, enum: [] }])),
  actions: byId('Actions', { 'x-function': true, enum: [] }, '^\\w+$'),
  queries: byId('Queries', { 'x-function': true, enum: [] }, '^\\w+$'),
}, { $defs });

/** Saved as a file, so nothing that only code can have. */
const forFile = (title: string, schema: Schema) => ({
  $schema: 'http://json-schema.org/draft-07/schema#', title,
  ...JSON.parse(JSON.stringify(schema, (key, value) => ['x-function', 'canMatch'].includes(key) ? undefined : value)) as Schema,
});
export const dataSchema = forFile('data.json of a Dogfield mod',
  object('The data of a mod. docs/MODDING.md has the guide', { $schema: text('This file'), ...content }, { $defs }));

export const manifestSchema = forFile('mod.json of a Dogfield mod', object('What the server and the Mods screen know about a mod', {
  $schema: text('This file'),
  name: text('Its name in English'),
  description: text('What it does, in English'),
  category: { enum: modCategories, type: 'string', description: 'Its heading on the Mods screen of rooms. Without one it comes last, under Other' },
  listed: { type: 'boolean', description: 'False for a mod without a switch in any menu: always on in mods/_default, otherwise only where another mod requires it' },
  requires: list({ type: 'string' }, 'IDs of mods that have to load first'),
  onlyInOwnModes: { type: 'boolean', description: 'True for a mod that does nothing outside the modes it adds, so that other rooms do not list it' },
}));

export const textSchema = (groups: readonly string[]): Schema => ({
  type: 'object',
  propertyNames: { type: 'string', enum: [...groups, 'cards', 'strings'] },
  additionalProperties: { type: 'object', additionalProperties: { type: 'string' } },
});
