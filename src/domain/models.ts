import {Category, ItemElement, Curse, Guardian, Team, CategoryMiracles, CategorySundries, CategoryTrade, CategoryWeapons, ItemElementFire, ItemElementLight, ItemElementStone, ItemElementWater, ItemElementWood, addedAbilities} from './enums';
import {defaultItemCatalog, type ItemCatalog} from './item-catalog';

const nonTargetingSundryAbilities: ReadonlySet<string> = new Set([
  'cutCost',
  'revive',
  'attractDanger',
]);
const responseAbilities: ReadonlySet<string> = new Set([
  'bounceWeapon',
  'reflectWeapon',
  'blockWeapon',
  'reflectAnything',
  'bounceMiracle',
  'reflectMiracle',
  'blockMiracle',
]);
/** Targeted economic/status abilities resolved against a chosen player. */
const directTargetAbilities: ReadonlySet<string> = new Set([
  'sell',
  'buy',
  'boostCPToEnemy',
  'takeCP',
  'addCurse',
  'removeItems',
  'removeUsedMiracles',
]);
const weaponCategoryIndex = 1;
const miracleCategoryIndex = 4;
const weaponResponses: ReadonlyMap<string, string> = new Map([
  ['bounceWeapon', 'bounce'],
  ['reflectWeapon', 'reflect'],
  ['blockWeapon', 'block'],
]);
const miracleResponses: ReadonlyMap<string, string> = new Map([
  ['bounceMiracle', 'bounce'],
  ['reflectMiracle', 'reflect'],
  ['blockMiracle', 'block'],
]);

export class ChatMessage {
  constructor(
    public userId: string,
    public messageText: string,
    public sender: string | null = null,
    public isTeamMessage = false,
  ) {}
}

export class BattleEvent {
  /** Every wire field, including the ones mods add. */
  declare data: Map<string, unknown>;
  constructor(
    public action: string,
    public playerId: number,
    public attack: AttackCommand | null,
    public damage: number,
    public hp: number,
    public mp: number,
    public cp: number,
    public curse: Curse | null,
    public curses: Curse[],
    public guardian: Guardian | null,
    public guardians: Guardian[],
    public itemModelId: number,
    public item: ItemSlot | null,
    public items: ItemSlot[],
    public overflowItem: ItemSlot | null,
    public index: number,
    public bought: boolean,
    public natural: boolean,
  ) {}
}

export class AttackCommand {
  constructor(
    public playerId: number,
    public guardian: Guardian | null,
    public itemModelIds: number[],
    public attack: number,
    public hitRate: number,
    public mp: number,
    public cp: number,
    public targetPlayerId: number,
    public reversed: boolean,
    public buyingItemModelId: number,
  ) {}
}

export class GameState {
  constructor(
    public players: PlayerStatus[],
    public gf: number,
    public tiebreakGF: number | null,
    public attackTurnPlayerId: number,
    public attack: AttackCommand | null,
    public isOver: boolean,
    public events: BattleEvent[],
    public updateCount: number,
  ) {}
}

export class ItemSlot {
  constructor(
    public id: number,
    public modelId: number,
    public fakeModelId: number,
    public used: boolean,
  ) {}

  getItemModel(catalog: ItemCatalog = defaultItemCatalog) {
    const index = (this.fakeModelId > 0 ? this.fakeModelId : this.modelId) - 1;
    return catalog.requireModel(index);
  }
}

export class ItemDefinition {
  declare disabled?: boolean;
  /** Set on cards that mods add or change; see `cardKey`. */
  declare key?: string;
  /** The card before mods changed it, or null for a card that a mod added. */
  declare original?: ItemDefinition | null;
  /** Modes that deal this card. Every mode does when unset. */
  declare modes?: readonly string[];
  /** A category added by a mod. `category` is then its base, which decides the rules. */
  declare group?: Category;
  /** An ability added by a mod. `ability` is then its base, if it has one, which decides the rules. */
  declare effect?: string;
  /** Mod cards ask for a target through this flag instead of a known ability. */
  declare targeted?: boolean;
  /** Cards that mods let it be played together with, or keep apart from it; see `listsCard`. */
  declare combinesWith?: readonly string[];
  /** The only attacks it can be played against, whatever their element. The usual rules decide when unset. */
  declare defendsAgainst?: readonly string[];
  constructor(
    public id: number,
    public name: string,
    public imageName: string,
    public category: Category,
    public element: ItemElement | null,
    public attack: number,
    public isPlusAttack: boolean,
    public hitRate: number,
    public defense: number,
    public ability: string,
    public abilityValue: number,
    public curse: Curse | null,
    public guardian: Guardian | null,
    public price: number,
    public cost: number,
    public giftRate: number,
    public appearanceRate: number,
    public guardianAttackRate: number,
  ) {}

  /** The category to show, whose key is also the folder of the art. */
  get shownCategory(): Category {
    return this.group ?? this.category;
  }

  setCategory(category: Category): void {
    this.category = category.base ?? category;
    if (category.base) this.group = category;
    else delete this.group;
  }

  setAbility(ability: string): void {
    const added = addedAbilities.get(ability);
    this.ability = added?.base ?? ability;
    if (added) this.effect = ability;
    else delete this.effect;
  }

  private get isPassive(): boolean {
    return addedAbilities.get(this.effect ?? '')?.passive === true;
  }

  isItemTargetingCommand(): boolean {
    const category = this.category;
    if (category === CategoryTrade || category === CategoryWeapons) {
      return true;
    }
    if (category === CategorySundries) {
      if (this.isPlusAttack) {
        return false;
      }
      return !nonTargetingSundryAbilities.has(this.ability) && !this.isPassive;
    }
    if (category === CategoryMiracles) {
      if (this.isPlusAttack && this.attack === 0) {
        return false;
      }
      return !responseAbilities.has(this.ability) && !this.isPassive;
    }
    return false;
  }

  /**
   * True for commands resolved against a chosen target through the fixed-target
   * branch: weapons/damaging actions and targeted economic or status abilities.
   * Random hit-rate actions are handled by the separate random-target branch.
   */
  isDirectTargetCommand(guardian = false): boolean {
    if (this.hitRate > 0) {
      return false;
    }
    if (this.attack > 0 || (!guardian && this.category === CategoryWeapons)) {
      return true;
    }
    return this.targeted === true || directTargetAbilities.has(this.ability);
  }

  getWeaponResponseAction(itemCategory: Category, filter: ItemElement | null): string | null {
    const commandType = this.ability;
    if (commandType === 'reflectAnything') {
      return 'reflect';
    }
    if (itemCategory.index === weaponCategoryIndex && filter === null) {
      return weaponResponses.get(commandType) ?? null;
    }
    if (itemCategory.index === miracleCategoryIndex) {
      return miracleResponses.get(commandType) ?? null;
    }
    return null;
  }

  matchesCommandElement(element: ItemElement | null): boolean {
    const commandElement = this.element;
    if (element !== null && commandElement?.defends.includes(element.key)) return true;
    if (element?.defendedBy) return commandElement !== null && element.defendedBy.includes(commandElement.key);
    switch (element) {
      case ItemElementFire:
        return commandElement === ItemElementWater || commandElement === ItemElementLight;
      case ItemElementWater:
        return commandElement === ItemElementFire || commandElement === ItemElementLight;
      case ItemElementWood:
        return commandElement === ItemElementStone || commandElement === ItemElementLight;
      case ItemElementStone:
        return commandElement === ItemElementWood || commandElement === ItemElementLight;
      case ItemElementLight:
        return false;
      default:
        return true;
    }
  }
}

export class PlayerStatus {
  constructor(
    public id: number,
    public userId: string | null,
    public name: string,
    public alias: string | null,
    public team: Team,
    public isBot: boolean,
    public hp: number,
    public mp: number,
    public cp: number,
    public curses: Set<Curse>,
    public guardian: Guardian | null,
    public confusionCount: number,
    public dead: boolean,
    public items: ItemSlot[],
    public rating: number,
    public ratingGain: number,
  ) {}
}

export class RoomState {
  constructor(
    public users: RoomUser[],
    public isLocked: boolean,
    public entries: RoomPlayer[],
    public tiebreakGF: number | null,
    public game: GameState | null,
    public teamsShuffled: boolean | null = null,
  ) {}
}

export class RoomUser {
  constructor(
    public userId: string,
    public displayName: string,
    /** They closed the game or lost the connection. Only servers of this repository say so. */
    public isAway = false,
  ) {}
}

export class RoomPlayer {
  constructor(
    public userId: string,
    public team: Team,
  ) {}
}
