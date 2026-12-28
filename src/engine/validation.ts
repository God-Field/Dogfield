import {CategoryArmor, CategoryMiracles, CategoryTrade, CategoryWeapons} from '../domain/enums';
import type {Category, ItemElement} from '../domain/enums';
import {listsCard} from '../domain/mod-content';
import type {ItemDefinition} from '../domain/models';
import {first, last} from '../shared/collections';
import {calculateMpCost, getAttackElement} from './calculations';

/** Commands that remove an item instead of applying it to a new target. */
export const removalActions: ReadonlySet<string> = new Set(['discard', 'sacrifice', 'sell']);

export type CommandMode = 'normal' | 'defense';

export interface IncomingAttackContext {

  items: readonly ItemDefinition[];

  hasAttackValue: boolean;
}

export interface CommandSelectionContext {
  mode: CommandMode;

  hasFlashCurse: boolean;

  incomingAttack?: IncomingAttackContext;

  candidateHasSelectionOverlay?: boolean;
}

const filterCommand = 'filterAtkElement';
const nonTargetActions = new Set(['revive', 'attractDanger']);

export function hasAttackValue(
  items: readonly ItemDefinition[],
  attackOverride = 0,
): boolean {
  if (items.length === 0) return false;
  const firstAttack = items[0];
  // Weapon attacks still open a defense phase when their computed ATK is zero.
  return attackOverride > 0
    || firstAttack.attack > 0
    || firstAttack.category === CategoryWeapons;
}

const isAttack = ({attack, category}: ItemDefinition): boolean => attack > 0 || category === CategoryWeapons;
const aimOf = (card: ItemDefinition): string => card.hitRate > 0 ? 'enemies' : card.isDirectTargetCommand() ? 'target' : 'self';
/** They decide later what happens, so nothing can go along with them. */
const isAlone = ({ability, category}: ItemDefinition): boolean => category === CategoryTrade || ability === 'callPhenomenon' || ability === 'addItem';

/**
 * Whether an added card would do anything next to the first one, which decides the kind of the command:
 * either both attack, or both do something else to the same players.
 */
export function goesAlong(first: ItemDefinition, added: ItemDefinition): boolean {
  if (isAlone(first) || isAlone(added)) return false;
  if (isAttack(first)) return isAttack(added) || added.isPlusAttack;
  return !isAttack(added) && added.isItemTargetingCommand() && aimOf(first) === aimOf(added);
}

export function canApplyCommand(
  selected: readonly ItemDefinition[],
  candidate: ItemDefinition,
  context: CommandSelectionContext,
): boolean {
  if (context.mode === 'defense') {
    if (context.hasFlashCurse && selected.length !== 0) return false;
    if (selected.length !== 0 && last(selected).category === CategoryMiracles && candidate.ability === 'cutCost') return true;
    const incomingAttack = context.incomingAttack;
    if (!incomingAttack) throw new Error('Missing incoming attack context');
    const attacks = incomingAttack.items;
    const firstAttack = first(attacks);
    if (candidate.defendsAgainst && !listsCard(candidate.defendsAgainst, firstAttack)) return false;
    const category = firstAttack.ability === 'categoryWeapons' ? CategoryWeapons : firstAttack.category;
    const element = selected.length !== 0 && first(selected).ability === filterCommand
      ? null
      : attacks.length === 0 ? null : getAttackElement(attacks);
    const candidateResponse = candidate.getWeaponResponseAction(
      category,
      element,
    );
    if (candidateResponse !== null) {
      return selected.length === 0 || last(selected).ability === filterCommand;
    }
    const selectedHasResponse = selected.some(
      (item) => item.getWeaponResponseAction(category, element) !== null,
    );
    if (selectedHasResponse) {
      return false;
    }
    if (candidate.defendsAgainst) return true;
    if (!incomingAttack.hasAttackValue || !(candidate.defense > 0 || candidate.category === CategoryArmor)) return false;
    if (candidate.ability === filterCommand) {
      return selected.length === 0 || last(selected).ability === filterCommand;
    }
    return candidate.matchesCommandElement(element);
  }

  if (selected.length === 0) return candidate.isItemTargetingCommand();
  const initial = first(selected);
  switch (initial.ability) {
    case 'discard':
    case 'sacrifice':
      // "*" is about cards that are played together.
      return listsCard((candidate.combinesWith ?? []).filter((pattern) => !/^!?\*$/.test(pattern)), initial) ?? (candidate.category !== CategoryWeapons && !nonTargetActions.has(candidate.ability));
    case 'sell':
      return selected.length === 1
        && !context.candidateHasSelectionOverlay
        && candidate.ability !== 'discard'
        && candidate.ability !== 'sacrifice';
  }
  const partners = selected.map(card => listsCard(candidate.combinesWith ?? [], card));
  if (partners.includes(false)) return false;
  if (partners.includes(true) && goesAlong(initial, candidate)) return true;
  if (last(selected).category === CategoryMiracles && candidate.ability === 'cutCost') return true;
  return candidate.isPlusAttack && initial.category === CategoryWeapons && initial.hitRate === 0;
}

export function findDefenseResponse(
  selected: readonly ItemDefinition[],
  attackCategory: Category,
  attackElement: ItemElement | null,
): string | null {
  for (const item of selected) {
    const response = item.getWeaponResponseAction(attackCategory, attackElement);
    if (response !== null) {
      return response;
    }
  }
  return null;
}

export function getCommandDiscardMode(
  hasActionControl: boolean,
  selected: readonly ItemDefinition[],
): boolean {
  return hasActionControl
    && selected.length !== 0
    && !removalActions.has(first(selected).ability)
    && selected.some(item => item.category === CategoryMiracles);
}

export function isDiscardOrSaleCommand(
  selected: readonly ItemDefinition[],
  candidate: ItemDefinition,
  context: CommandSelectionContext,
): boolean {
  const trial = selected.slice();
  while (!canApplyCommand(trial, candidate, context)) {
    if (trial.length === 0) return false;
    if (trial.length === 1 && removalActions.has(first(trial).ability)) return false;
    trial.pop();
  }
  return true;
}

export interface ItemActionValidation {
  models: readonly ItemDefinition[];
  availableMp: number;
  mode: CommandMode;
  hasSpecialItemCommand: boolean;
}

export function validateItemAction(input: ItemActionValidation): string | null {
  if (input.availableMp < calculateMpCost(input.models)) return 'miracles';
  if (input.mode === 'normal') {
    if (input.models.length === 0) {
      if (input.hasSpecialItemCommand) return 'pray';
    } else {
      const action = input.models[0].ability;
      if ((action === 'discard' || action === 'sacrifice') && input.models.length < 2) return action;
      if (action === 'sell' && input.models.length !== 2) return 'sell';
    }
  }
  return null;
}
