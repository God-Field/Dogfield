import {elementColor} from '../ui/palette';
import {state} from '../app/state';
import {
  allItemElements, allGuardians, type Category, CategoryArmor, CategoryDevils, CategoryGuardians, CategoryMiracles, CategoryPhenomena,
  CategorySundries, CategoryTrade, CategoryWeapons, CurseDarkcloud, GuardianVenus, ItemElementDarkness,
} from '../domain/enums';
import type {ItemDefinition} from '../domain/models';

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

export function itemRate(item: ItemDefinition, view: 'desktop' | 'mobile'): [string, string] | undefined {
  const title = (key: string) => state.translations.getReferenceText(key);
  const percent = (rate: number) => title('ratePercent').replace('{{rate}}', String(rate));
  if (item.category === CategoryDevils) return [title('appearanceRate'), percent(item.appearanceRate)];
  if (item.category === CategoryGuardians) {
    if (item.guardianAttackRate > 0) return [title('guardianAttackRate'), percent(item.guardianAttackRate * 5)];
    if (view === 'desktop') return;
  }
  if (item.giftRate > 0) return [title('giftRate'), `${item.giftRate}/${state.totalGiftRate}`];
}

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
  return allGuardians.map(guardian => ({guardian, items: items.filter(item => item.guardian === guardian)}));
}
