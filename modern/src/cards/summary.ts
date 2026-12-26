import {CategoryArmor, CategorySundries, CategoryWeapons, replaceFirst, state, type Curse, type ItemDefinition} from '../platform';

/** The words on an item card: a bold line, a small line, or one text over both. */
export interface ItemSummary {
  primary: string | null;
  secondary: string | null;
  markup: string | null;
}
/** What happened to an item in battle changes some of its words. */
export interface ItemDisplay {
  damage?: number;
  isAttack?: boolean;
  cpTaken?: number;
  counterCurse?: Curse | null;
  hitRate?: number;
  mpBoost?: number;
}

const fill = (text: string, field: string, value: string | number): string => replaceFirst(text, `{{${field}}}`, String(value));

export function summarizeItem(item: ItemDefinition, options: ItemDisplay = {}): ItemSummary {
  const texts = state.translations, summary: ItemSummary = {primary: null, secondary: null, markup: null};
  if (item.attack > 0) {
    if (item.category === CategoryArmor || item.category === CategorySundries) summary.secondary = texts.formatAttackSummaryWithoutHitRate(item.attack, item.isPlusAttack);
    else summary.primary = texts.formatAttackSummary(item.attack, item.hitRate, item.isPlusAttack);
  }
  if (item.defense > 0) {
    const defense = fill(texts.getGameText('def'), 'def', item.defense);
    if (item.category === CategoryWeapons) summary.secondary = defense;
    else if (item.category === CategoryArmor) summary.primary = defense;
  }
  return Object.assign(summary, abilityWords(item, options, summary.primary === null));
}

function abilityWords(item: ItemDefinition, options: ItemDisplay, isPrimaryFree: boolean): Partial<ItemSummary> {
  const {damage = 0, isAttack = false, cpTaken = 0, counterCurse = null, hitRate = 0, mpBoost = 0} = options;
  const texts = state.translations, value = item.abilityValue, textOf = (name: string) => texts.getAbilitiesText(name);
  // The text of an ability that a mod adds replaces the one of its base.
  const added = textOf(item.effect ?? ''), action = added ? item.effect! : item.ability, text = added || textOf(action);
  const curse = item.curse ? texts.getCurseNamesText(item.curse.key) : '';
  /** A ring that waits for an attack. */
  const waiting = {primary: texts.getGameText('counter'), secondary: text};
  switch (action) {
    case '': return {};
    case 'setElement': return {secondary: fill(text, 'element', texts.getElementNamesText(item.element!.key))};
    case 'danger': return {secondary: textOf('attackSomebody')};
    case 'attackDyingly': return {...(damage > 0 && {primary: texts.formatAttackSummaryWithHitRate(damage, hitRate)}), secondary: text};
    case 'atkBy2xMP': return {primary: isAttack ? texts.formatBasicAttackSummary(damage) : texts.getGameText(action), secondary: textOf('consumeAllMP')};
    case 'dealDamage': return {primary: fill(text, 'damage', value)};
    case 'boostHP': return {primary: fill(text, 'hp', value)};
    case 'boostMP': return {primary: fill(text, 'mp', value)};
    case 'boostCP':
    case 'takeCP': return {primary: fill(text, 'cp', value)};
    case 'boostHPOrDealDamage': return {primary: fill(textOf('boostHP'), 'hp', value), secondary: fill(textOf('orDealDamage'), 'damage', value)};
    case 'boostMPAndAddCurse': return {primary: fill(textOf('boostMP'), 'mp', value), secondary: curse};
    case 'boostCPToEnemy':
    case 'boostCPOfEverybody': return {primary: fill(textOf('boostCP'), 'cp', value), secondary: text};
    case 'revive':
    case 'setHPOfEverybody': return {markup: fill(text, 'hp', value)};
    case 'addCurse': return {primary: curse};
    case 'addCurseOnDamage':
    case 'selfCurse':
    case 'selfCurseAndRedraw': return {secondary: fill(text, 'curse', curse)};
    case 'setCurseOfEverybody': return {markup: fill(text, 'curse', curse)};
    case 'counterAtk': return damage > 0 ? {primary: texts.formatAttackSummaryWithHitRate(damage, item.hitRate)}
      : {...waiting, secondary: fill(texts.getGameText('hitRate'), 'hitRate', item.hitRate) + text};
    case 'counter2xAtk': return damage > 0 ? {primary: texts.formatBasicAttackSummary(damage)} : waiting;
    case 'counterBoost2xMP': return mpBoost > 0 ? {primary: fill(textOf('boostMP'), 'mp', mpBoost)} : waiting;
    case 'counterTakeCP': return cpTaken > 0 ? {primary: fill(textOf('takeCP'), 'cp', cpTaken)} : waiting;
    case 'counterCurse': return counterCurse ? {primary: texts.getCurseNamesText(counterCurse.key)} : {...waiting, secondary: curse};
    case 'boostSomething': return {markup: text.replaceAll('{{value}}', String(value))};
    case 'blockWeapon':
    case 'bounceMiracle':
    case 'cutCost': return {secondary: text};
    default: return {[isPrimaryFree ? 'markup' : 'secondary']: text.replaceAll('{{value}}', String(value))};
  }
}
