import {
  calculateAttackDamage, CategoryWeapons, elementColor, getAttackElement, getSharedElement, hasAttackValue, replaceFirst,
  responseBackgroundColor, responseTextColor, state, type ItemDefinition, type ItemElement,
} from '../platform';

/** The sums under the cards of each side. */
export interface AttackPanel {
  kind: 'attack';
  items: readonly ItemDefinition[];
  /** A defense card takes the attack's element away. */
  isFiltered: boolean;
  /** Fixed by the server when the cards alone do not tell. */
  attack: number;
  hitRate: number;
}
export interface DefensePanel {
  kind: 'defense';
  items: readonly ItemDefinition[];
  /** The attack is bounced, reflected or blocked. */
  response: string | null;
}
export type Panel = AttackPanel | DefensePanel;

export function attackPanel(items: readonly ItemDefinition[], {isFiltered = false, attack = 0, hitRate = 0} = {}): AttackPanel {
  // The card that calls a phenomenon does not count once the phenomenon is there.
  const shown = items.length >= 2 && items[0].ability === 'callPhenomenon' ? items.slice(1) : [...items];
  return {kind: 'attack', items: shown, isFiltered, attack, hitRate};
}
export const panelElement = (panel: AttackPanel): ItemElement | null =>
  panel.isFiltered || !panel.items.length ? null : getAttackElement(panel.items);
export const canHurt = (panel: AttackPanel): boolean => hasAttackValue(panel.items, panel.attack);

/** What a card does against an attack besides defending, if anything. */
export function responseTo(attack: AttackPanel, item: ItemDefinition): string | null {
  const [first] = attack.items;
  if (!first) return null;
  return item.getWeaponResponseAction(first.ability === 'categoryWeapons' ? CategoryWeapons : first.category, panelElement(attack));
}
export function defensePanel(items: readonly ItemDefinition[], attack: AttackPanel): DefensePanel {
  const answer = items.find(item => item.ability !== 'filterAtkElement');
  return {kind: 'defense', items: [...items], response: answer ? responseTo(attack, answer) : null};
}

export interface PanelLook {text: string; color: string; background: string; element?: ItemElement | null}

/** The words and colours of a panel, or nothing when there is nothing to sum up. */
export function lookOf(panel: Panel): PanelLook | null {
  const texts = state.translations;
  const {items} = panel;
  if (panel.kind === 'attack') {
    if (!items.length) return {text: texts.getGameText('pray'), color: '#ddeeee', background: '#008888'};
    if (!canHurt(panel)) return null;
    const element = panelElement(panel);
    return {
      text: texts.formatAttackSummaryWithHitRate(calculateAttackDamage(items, panel.attack), panel.hitRate > 0 ? panel.hitRate : items[0].hitRate),
      color: elementColor(element)!, background: 'var(--mint-pale)', element,
    };
  }
  if (!items.length) return {text: texts.getGameText('forgive'), color: '#eedddd', background: '#aa4444'};
  if (panel.response) return {
    text: texts.getGameText(panel.response), color: responseBackgroundColor(panel.response), background: responseTextColor(panel.response),
  };
  const element = getSharedElement(items);
  return {
    text: replaceFirst(texts.getGameText('def'), '{{def}}', String(items.reduce((sum, item) => sum + item.defense, 0))),
    color: elementColor(element)!, background: 'var(--mint-pale)', element,
  };
}
