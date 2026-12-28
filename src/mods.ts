/**
 * What the server's mods add and what the current room uses, without any interface code, which is in
 * modern/src/mods.
 */
import {getSettings} from './app/settings';
import {state} from './app/state';
import {defaultItemCatalog} from './domain/item-catalog';
import {
  addCards, cardKey, changesOf, emptyModContent, patchCards, registerContent, requireCard, withChanges,
  type ModContent, type ModInfo, type RoomChoice, type RoomSetup,
} from './domain/mod-content';
import {allGameModes, type GameMode} from './domain/enums';
import type {ItemDefinition} from './domain/models';
import {baseRules, type Rules} from './domain/rules';
import {Translations} from './i18n/translations';
import {asMap, decodeJson} from './shared/collections';

const originalSetup = (mode: string): RoomSetup =>
  ({mods: [], settings: {}, rules: baseRules(mode), patches: [], hiddenCards: []});

let content = emptyModContent();
let version: string | null = null;
let gameTexts = new Map<string, unknown>();
/** The texts of the game and of mods, by group. */
let texts = gameTexts;
/** All cards, before the patches of a room. */
let gameCards: ItemDefinition[] = [];
/** Outside rooms the menu and the Bible show what training rooms use, which has every mod that is on by default. */
let current: {room: string | null; mode: string; setup: RoomSetup} = {room: null, mode: 'training', setup: originalSetup('training')};

/** What this player chose of the mods that only change the interface. */
let player: RoomChoice = {mods: [], settings: {}};

/** What rooms of a mode use unless their owner chose otherwise. */
const modeSetup = (mode: string): RoomSetup => content.setups[mode] ?? originalSetup(mode);
const setupOf = (mode: string): RoomSetup => current.mode === mode ? current.setup : modeSetup(mode);

/** With ?mods=off players leave out what mods change for themselves, in case one breaks the interface. Rooms keep their mods. */
export const areModsOff = (): boolean => new URLSearchParams(window.location.search).get('mods') === 'off';
export const loadedMods = (): readonly ModInfo[] => content.mods;
export const modOfMode = (mode: string): string | undefined => content.modes[mode]?.mod;
export const addsMode = (id: string): boolean => Object.values(content.modes).some(({mod}) => mod === id);
export const currentSetup = (): RoomSetup => current.setup;
/** The mode of the current room, or null outside a room. */
export const roomMode = (): string | null => current.room === null ? null : current.mode;
/** What the player chose, and what that needs without being in a menu. */
const isWanted = (id: string): boolean => player.mods.includes(id)
  || content.mods.some(mod => mod.id === id && !mod.isListed && mod.chosenBy === 'player') && content.mods.some(mod => mod.requires.includes(id) && isWanted(mod.id));
/** Mods of the player also need the ones they require, which a room may not have. */
const isOn = (id: string, setup: RoomSetup): boolean => setup.mods.includes(id)
  || isWanted(id) && content.mods.some(mod => mod.id === id && mod.requires.every(other => isOn(other, setup)));
/** Whether a mod is on in the current room, or in rooms of a mode. */
export const isModOn = (id: string, mode?: string): boolean => isOn(id, mode === undefined ? current.setup : setupOf(mode));
export const modSettings = (id: string): Record<string, any> => player.settings[id] ?? current.setup.settings[id] ?? {};
export const rulesOfMode = (mode: string): Readonly<Rules> => setupOf(mode).rules;
export const isCardInMode = (card: ItemDefinition, mode: string): boolean => !setupOf(mode).hiddenCards.includes(cardKey(card));
/** Whether a curse, element or guardian is an original one or belongs to a mod that is on. */
export const isContentOn = (kind: 'curses' | 'elements' | 'guardians', {key}: {key: string}): boolean =>
  current.setup.mods.includes(content[kind][key]?.mod ?? '') || !(key in content[kind]);
/** Mod-provided name of a mod, setting or option. */
export const modText = (id: string, key: string): string | undefined => asMap(texts.get(`mod:${id}`)).get(key) as string | undefined;

/** Later layers win. Mods that are off cannot replace a text, but the menu still names their modes and settings. */
function applySetup(): void {
  // English fills in for languages that a mod does not cover.
  const locales = (isOn: boolean) => ['en', state.language.key].flatMap(language => content.mods
    .filter(({id}) => isModOn(id) === isOn).map(({id}) => asMap(decodeJson(content.locales[id][language]))));
  texts = new Map();
  for (const [group, strings] of [...locales(false), gameTexts, ...locales(true)].flatMap(layer => [...layer])) {
    texts.set(group, new Map([...asMap(texts.get(group)), ...asMap(strings)]));
  }
  state.translations = Translations.fromData(texts);
  defaultItemCatalog.restore(gameCards);
  patchCards(defaultItemCatalog, current.setup.patches);
  for (const [key, name] of locales(true).flatMap(locale => [...asMap(locale.get('cards'))])) {
    requireCard(defaultItemCatalog, key).name = name as string;
  }
}

/** Switches to the mods of a room, or back to those outside rooms. Returns whether views have to be rebuilt. */
export function enterRoomSetup(mode: string | null, roomId: string | null, setup?: RoomSetup | null): boolean {
  const room = mode !== null && roomId !== null ? `${mode}/${roomId}` : null;
  const known = setup === undefined && room !== null && room === current.room ? current.setup : null;
  const next = setup ?? known ?? modeSetup(mode ?? 'training');
  const changed = JSON.stringify(next) !== JSON.stringify(current.setup);
  current = {room, mode: mode ?? 'training', setup: next};
  state.rules = next.rules;
  if (changed) applySetup();
  return changed;
}

const playerMods = () => content.mods.filter(({chosenBy}) => chosenBy === 'player');
const defaultPlayerMods = () => playerMods().filter(({isDefault}) => isDefault).map(({id}) => id);
export const playerChoice = (): RoomChoice => player;
export function choosePlayerMods(choice: RoomChoice): void {
  player = choice;
  const settings = getSettings();
  settings.playerMods = changesOf(playerMods(), defaultPlayerMods(), choice);
  settings.saveSettings();
  applySetup();
}

/** The menu has the modes of mods that are on by default until the player hides them, and others once the player adds them. */
const modInfoOf = ({key}: GameMode) => content.mods.find(({id}) => id === modOfMode(key));
const isInMenuAtFirst = (mode: GameMode): boolean => modInfoOf(mode)?.isDefault ?? true;
/** Whether players can hide the original modes too, which a mod can allow. */
export const originalModes = {canHide: () => false};
const canHide = (mode: GameMode): boolean => modInfoOf(mode)?.isListed ?? originalModes.canHide();
/** The modes that players can hide or add. */
export const optionalModes = (): GameMode[] => allGameModes.filter(canHide);
export const menuModes = (): GameMode[] => allGameModes.filter(mode => areModsOff() ? modOfMode(mode.key) === undefined
  : (canHide(mode) ? getSettings().modes?.[mode.key] : undefined) ?? isInMenuAtFirst(mode));
export function chooseMenuMode(mode: GameMode, isShown: boolean): void {
  const settings = getSettings(), {[mode.key]: _, ...others} = settings.modes ?? {};
  settings.modes = isShown === isInMenuAtFirst(mode) ? others : {...others, [mode.key]: isShown};
  settings.saveSettings();
}

/** Comes first because the language choice and saved settings depend on the content. */
export async function fetchModContent(): Promise<void> {
  if (!window.godfieldLocalServer) return;
  const response = await fetch('/mods.json');
  if (!response.ok) throw new Error(`Loading mods failed with status ${response.status}`);
  version = response.headers.get('ETag');
  content = await response.json() as ModContent;
  registerContent(content);
}

/** The server may have started again with other mods, which this page does not have. */
export async function reloadIfModsChanged(): Promise<void> {
  if (version === null) return;
  const response = await fetch('/mods.json', {method: 'HEAD'}).catch(() => null);
  if (response?.ok && response.headers.get('ETag') !== version) window.location.reload();
}

/** Takes the texts of the game and adds the content of mods to them and to the loaded cards. */
export function startWithMods(translations: Map<string, unknown>): void {
  gameTexts = translations;
  addCards(defaultItemCatalog, content.cards);
  gameCards = defaultItemCatalog.snapshot();
  if (!areModsOff()) player = withChanges(playerMods(), defaultPlayerMods(), getSettings().playerMods);
  enterRoomSetup(null, null);
  applySetup();
}
