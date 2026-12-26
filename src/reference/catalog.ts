import {elementColor} from '../ui/palette';
import {state} from '../app/state';
import {isCardInMode, isContentOn, menuModes, roomMode, rulesOfMode} from '../mods';
import {
  allCurses, allItemElements, allGuardians, type Category, type Curse, type ItemElement, CategoryArmor, CategoryDevils, CategoryGuardians, CategoryMiracles, CategoryPhenomena,
  CategorySundries, CategoryTrade, CategoryWeapons, CurseDarkcloud, GuardianVenus, ItemElementDarkness,
} from '../domain/enums';
import type {ItemDefinition} from '../domain/models';
import {defaultRules, type Rules} from '../domain/rules';

/** The modes to describe that have this card: the mode of the current room, and those in the menu outside a room. */
function modesWith(item: ItemDefinition): string[] {
  const current = roomMode();
  const modes = current === null ? menuModes().map(mode => mode.key) : [current];
  return modes.filter(mode => isCardInMode(item, mode));
}

/** Choose a row break or a larger section gap after this item in the Bible grid. */
export function groupBreak(item: ItemDefinition, view: 'desktop' | 'mobile'): 'regular' | 'section' | undefined {
  switch (item.category) {
    case CategoryTrade:
      if (item.ability === 'sacrifice') return 'section';
      break;
    case CategoryWeapons:
      if (item.ability === 'atkBy2xMP' || item.ability === 'danger') return 'section';
      break;
    case CategoryArmor:
      if (item.defense === 30 || item.guardian === GuardianVenus) return 'section';
      break;
    case CategorySundries:
      // The mobile grid has a normal row break here. Desktop adds a section gap.
      if (item.abilityValue === 20) return view === 'mobile' ? 'regular' : 'section';
      if (item.ability === 'removeAllCurses' || item.ability === (view === 'mobile' ? 'causePhenomenon' : 'callPhenomenon')) return 'section';
      break;
    case CategoryMiracles:
      if (item.attack === 25 || item.curse === CurseDarkcloud || item.attack === 30) return 'section';
      break;
    case CategoryDevils:
      if (item.abilityValue === 30) return 'section';
      break;
    case CategoryPhenomena:
      if (item.element === ItemElementDarkness) return 'regular';
      break;
  }
}

export interface ItemGroup {
  items: ItemDefinition[];
  gap?: 'regular' | 'section';
}

/** The cards of a category, with the ones that mods add in a section of their own. */
export function itemGroups(category: Category, view: 'desktop' | 'mobile'): ItemGroup[] {
  const groups: ItemGroup[] = [{items: []}];
  const close = (gap: ItemGroup['gap']) => {
    const group = groups.at(-1)!;
    if (group.items.length === 0) return;
    group.gap = gap;
    groups.push({items: []});
  };
  let addsStarted = false;
  for (const item of state.itemModels) {
    if (item.shownCategory !== category) continue;
    if (item.original === null && !addsStarted) {
      addsStarted = true;
      close('section');
    }
    if (modesWith(item).length > 0) groups.at(-1)!.items.push(item);
    // Breaks follow the original values, so patched cards do not move them.
    const gap = item.original === null ? undefined : groupBreak(item.original ?? item, view);
    if (gap) close(gap);
  }
  return groups.filter(group => group.items.length > 0);
}

const totalRate = (items: ItemDefinition[], rate: (item: ItemDefinition) => number) =>
  items.reduce((total, item) => total + rate(item), 0);

export function itemRate(item: ItemDefinition, view: 'desktop' | 'mobile'): [string, string] | undefined {
  const modes = modesWith(item);
  const mode = modes[0];
  if (mode === undefined) return;
  const title = (key: string) => state.translations.getReferenceText(key);
  const percent = (rate: number) => title('ratePercent').replace('{{rate}}', String(Math.round(rate * 10) / 10));
  const available = state.itemModels.filter(card => isCardInMode(card, mode));
  // Outside a room, say which modes have a card that others lack.
  const suffix = roomMode() !== null || modes.length === menuModes().length
    ? '' : ` (${modes.map(key => state.translations.getModeNamesText(key)).join(', ')})`;
  if (item.category === CategoryDevils) {
    const share = item.appearanceRate / totalRate(available, card => card.appearanceRate);
    return [title('appearanceRate'), percent(share * rulesOfMode(mode).devilPercent) + suffix];
  }
  if (item.category === CategoryGuardians) {
    if (item.guardianAttackRate > 0) {
      const actions = available.filter(card => card.category === CategoryGuardians && card.guardian === item.guardian);
      return [title('guardianAttackRate'), percent(item.guardianAttackRate / totalRate(actions, card => card.guardianAttackRate) * 100)];
    }
    if (view === 'desktop') return;
  }
  if (item.giftRate > 0) return [title('giftRate'), `${item.giftRate}/${totalRate(available, card => card.giftRate)}${suffix}`];
}

const noteRules: Record<string, 'diseaseWorsenPercent' | 'devilPercent' | 'guardianActionPercent' | 'guardianLeavePercent'> = {
  diseasesNote: 'diseaseWorsenPercent',
  devilsNote: 'devilPercent',
  guardianAttackNote: 'guardianActionPercent',
  guardiansNote: 'guardianLeavePercent',
};

/** A Bible note, stating the chances of the current mode. */
export function referenceNote(key: string): string {
  const text = highlightElements(state.translations.getReferenceText(key));
  const rule = noteRules[key];
  return rule === undefined || state.rules[rule] === defaultRules[rule] ? text : text.replace(/\d+/, String(state.rules[rule]));
}

/** Diseases from mild to severe, then the other curses. */
export function curseGroups(): [Curse[], Curse[]] {
  const levels = state.rules.diseases.map(({id}) => allCurses.find(curse => curse.key === id)!);
  const usual = defaultRules.diseases.map(({id}) => id);
  return [levels, allCurses.filter(curse => !levels.includes(curse) && !usual.includes(curse.key) && isContentOn('curses', curse))];
}

/** The original texts tell what the usual diseases do, so changed ones need another. */
export function curseDescription({key}: Curse): string {
  const texts = state.translations;
  const find = ({diseases}: Rules) => {
    const level = diseases.findIndex(({id}) => id === key);
    return level < 0 ? null : {damage: diseases[level].damage, next: diseases[level + 1]?.id};
  };
  const current = find(state.rules), usual = find(defaultRules);
  const text = texts.curseDescriptions.get(key);
  if (!current || (usual ? current.damage === usual.damage && current.next === usual.next : text)) return text ?? '';
  const {damage, next} = current;
  return `HP ${damage < 0 ? '+' : '−'}${Math.abs(damage)}<br>→ ${next ? texts.getCurseNamesText(next) : 'HP 0'}`;
}

export const shownElements = (): ItemElement[] => allItemElements.filter(element => isContentOn('elements', element));

export function highlightElements(markup: string): string {
  for (const element of allItemElements) {
    const name = state.translations.getElementNamesText(element.key);
    markup = markup.replaceAll(`{{${element.key}}}`, `<span style="color: ${elementColor(element)}">${name}</span>`);
  }
  return markup;
}

export const categoryNotes = new Map<Category, {desktopTop: number; keys: string[]}>([
  [CategoryTrade, {desktopTop: 220, keys: ['discardNote', 'sacrificeNote']}],
  [CategoryArmor, {desktopTop: 890, keys: ['bounceNote']}],
  [CategoryMiracles, {desktopTop: 400, keys: ['miraclesNote', 'usedMiraclesNote']}],
  [CategoryDevils, {desktopTop: 220, keys: ['devilsNote']}],
]);

export function guardianRows() {
  const items = state.itemModels.filter(item => item.category === CategoryGuardians);
  return allGuardians.filter(guardian => isContentOn('guardians', guardian)).map(guardian => ({guardian, items: items.filter(item => item.guardian === guardian)}));
}
