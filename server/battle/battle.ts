import type {
  Stat,
  Player,
  Slot,
  Game,
  Command,
  Attack,
  GameEvent,
  StartUser,
  DyingAttack,
} from '../types.ts';
import type { RoomChoice } from '../../src/domain/mod-content.ts';
import type { ItemDefinition } from '../../src/domain/models.ts';
import { defaultRules, type Rules } from '../../src/domain/rules.ts';
import { engine, itemCatalog } from '../engine.ts';
import { Random } from '../random.ts';
import { requireValue } from '../errors.ts';
import { generateAiNames } from '../rooms/bot-names.ts';
import * as botAI from './bots.ts';
import * as itemEffects from './item-effects.ts';
import * as inventory from './inventory.ts';
import * as trade from './trade.ts';
import * as guardians from './guardians.ts';
import * as defenseEffects from './defense.ts';
import {
  areEnemies,
  createAttackQueue,
  selectDirectAttackTarget,
} from './targets.ts';
import {
  clearItemDisguise,
  getOccupiedItemSlots,
  getSortedOccupiedItemSlots,
  isPlaceholderSlot,
  renumberOccupiedItemSlots,
} from './inventory.ts';
import { pruneWireFields } from './wire.ts';

const cloneState = structuredClone;

/** As many as clients have room for. */
const MOST_PLAYERS = 16;

// Taken before mods add to the list, because only some battles have those.
const originalGuardians = engine.allGuardians.map((guardian) => guardian.key);

type AttackTargeting =
  | { readonly kind: 'none' }
  | { readonly kind: 'danger' }
  | { readonly kind: 'selected' }
  | {
    readonly kind: 'enemies';
    readonly cycles: number;
    readonly guardian: boolean;
  };

function getAttackTargeting(
  player: Player,
  command: Command,
  definition: ItemDefinition,
  itemDefinitions: readonly ItemDefinition[],
  guardian: boolean,
  convertsMPToAttack: boolean,
): AttackTargeting {
  const ability = definition.ability;
  if (ability === 'callPhenomenon') {
    return { kind: 'none' };
  }

  const cycles = itemDefinitions.filter(
    (itemDefinition) => itemDefinition.ability === 'attackEveryEnemy',
  ).length;
  if (cycles > 0 || definition.hitRate > 0) {
    return { kind: 'enemies', cycles: Math.max(cycles, 1), guardian: false };
  }

  const danger = ability === 'danger';
  const redundantSelfTarget =
    command.targetPlayerId === player.id &&
    [
      'removeMildCurses',
      'removeAllCurses',
      'boostHP',
      'boostMP',
      'boostCP',
      'setGuardian',
    ].includes(ability);
  const hasRequestedTarget = command.targetPlayerId !== undefined &&
    !redundantSelfTarget;
  const directTarget = definition.isDirectTargetCommand(guardian) ||
    convertsMPToAttack ||
    (!guardian && (ability === 'boostMPAndAddCurse' || hasRequestedTarget));

  if (ability === 'exchange' || (!danger && !directTarget)) {
    return { kind: 'none' };
  }
  if (danger) {
    return { kind: 'danger' };
  }
  return guardian
    ? { kind: 'enemies', cycles: 1, guardian: true }
    : { kind: 'selected' };
}

export class Battle {

  /** The mode key of the room. Unset when a battle runs outside a room. */
  readonly mode?: string;
  readonly rules: Readonly<Rules> = defaultRules;
  /** The mods that are on and their settings. */
  readonly setup: RoomChoice = { mods: [], settings: {} };
  protected playedThisSubmit = new Set<number>();
  private shownPlayerId?: number;

  constructor(
    readonly game: Game,
    readonly random = new Random(),
  ) {
    for (const player of game.players) {
      player.items ??= [];
    }
    const hasOfficialScheduler = game.guardianPlayerIds !== undefined ||
      this.attack !== undefined;
    const hasCompletedOfficialDiseaseTick = !game.serverTurn &&
      game.diseasePlayerId === undefined && hasOfficialScheduler;
    if (hasCompletedOfficialDiseaseTick) {
      game.serverTurn = { diseaseDone: true };
      if (game.guardianPlayerIds === undefined) {
        game.serverTurn.guardians = game.players.map((player) => player.id);
      }
    }
  }

  private get diseaseKeys(): string[] {
    return this.rules.diseases.map((disease) => disease.id);
  }

  /** Cards that give one of the original diseases do nothing once the rules leave it out. */
  isRemovedDisease(curse: string): boolean {
    return !this.diseaseKeys.includes(curse) && defaultRules.diseases.some((disease) => disease.id === curse);
  }

  get alive() {
    return this.game.players.filter((player) => !player.dead);
  }

  get catalog(): engine.ItemCatalog {
    return itemCatalog;
  }

  getItemDefinition(modelId: number): ItemDefinition {
    const definition = this.catalog.findById(modelId);
    if (!definition) {
      throw new Error(`Unknown item model: ${modelId}`);
    }
    return definition;
  }

  getSlotDefinition(itemSlot: Slot): ItemDefinition {
    return this.getItemDefinition(itemSlot.fakeModelId || itemSlot.modelId);
  }

  protected getCatalogItem(
    description: string,
    predicate: (definition: ItemDefinition) => boolean,
  ): ItemDefinition {
    const definition = this.catalog.find(predicate);
    if (!definition) {
      throw new Error(`Missing catalog item: ${description}`);
    }
    return definition;
  }

  commandSelectionContext(
    player: Player,
    mode: 'normal' | 'defense',
    incomingDefinitions: readonly ItemDefinition[],
  ): engine.CommandSelectionContext {
    return {
      mode,
      hasFlashCurse: player.curses?.includes('flash') ?? false,
      incomingAttack: {
        items: incomingDefinitions,
        hasAttackValue: engine.hasAttackValue(
          incomingDefinitions,
          this.attack?.atk ?? 0,
        ),
      },
    };
  }

  findPlayer(playerId: number | undefined): Player | undefined {
    return this.game.players.find((player) => player.id === playerId);
  }

  requirePlayer(playerId: number | undefined): Player {
    const player = this.findPlayer(playerId);
    requireValue(player);
    return player;
  }

  pruneEmptyWireFields(
    emptyItemPlayerIds: ReadonlySet<number> = new Set(),
  ): void {
    for (const event of this.game.events) {
      pruneWireFields(event, new Set(['action']));
    }
    for (const attack of this.game.attacks ?? []) {
      delete (attack as { serverTurn?: unknown }).serverTurn;
      pruneWireFields(
        attack as unknown as Record<string, unknown>,
        new Set(),
      );
    }
    for (const player of this.game.players) {
      if (!player.isBot) {
        delete player.isBot;
      }
      pruneWireFields(
        player as unknown as Record<string, unknown>,
        new Set(['id', 'hp', 'mp', 'cp', 'items']),
      );
      if (
        emptyItemPlayerIds.has(player.id)
        && Array.isArray(player.items)
        && player.items.length === 0
      ) {
        (player as unknown as { items: Slot[] | null }).items = null;
      }
    }
  }

  /**
   * Makes `change` affect this player, wherever the attack is. The original events
   * leave out whom they are about when that is the player who has to respond.
   */
  forPlayer(player: Player, change: () => void): void {
    const previous = this.shownPlayerId;
    this.shownPlayerId = player.id;
    try {
      change();
    } finally {
      this.shownPlayerId = previous;
    }
  }

  /**
   * Shows clients a player as they are now, for changes that no original event describes.
   * `itemModelId` is a card that the player was given.
   */
  syncPlayer(player: Player, itemModelId = 0): void {
    const { id, hp, mp, cp, items, curses, guardian, confusionCount, team, dead } = player;
    this.emit('syncPlayer', { itemModelId, player: { id, hp, mp, cp, items, curses, guardian, confusionCount, team, dead } });
  }

  emit(action: string, fields: Omit<GameEvent, 'action'> = {}) {
    const event: GameEvent = {
      action,
      ...(this.shownPlayerId ? { shownPlayerId: this.shownPlayerId } : {}),
      ...cloneState(fields),
    };
    pruneWireFields(event, new Set(['action']));
    this.game.events.push(event);
  }

  pickFromPool<Value>(
    label: string,
    values: readonly Value[],
    weight: (value: Value) => number = () => 1,
  ): Value | null {
    return values.length === 0
      ? null
      : this.random.pick(label, values, weight);
  }

  get attack() {
    return this.game.attacks?.[0];
  }

  get currentAttack(): Attack {
    const attack = this.attack;
    requireValue(attack);
    return attack;
  }

  get apocalypse() {
    return this.game.tiebreakGF != null && this.game.gf >= this.game.tiebreakGF;
  }

  get battleEngine() {
    const decodedGame = engine.decodeJson(this.game);
    const gameFields = engine.asMap(decodedGame);
    const gameState = engine.decodeGameState(gameFields);
    return engine.BattleEngine.fromGameState(gameState, this.catalog);
  }

  get expectedCommandPlayerId(): number | undefined {
    const pendingAttack = this.attack;
    if (!pendingAttack) {
      return this.game.attackTurnPlayerId;
    }
    if (pendingAttack.buyingItemModelId) {
      return pendingAttack.playerId;
    }
    return pendingAttack.targetPlayerId;
  }

  applyStatChange(player: Player, field: Stat, amount: number) {
    switch (field) {
      case 'hp':
        Object.assign(player, engine.changeHp(player.hp, amount, this.rules));
        break;
      case 'mp':
        Object.assign(player, engine.changeMp(player.hp, player.mp, amount, this.rules));
        break;
      case 'cp':
        Object.assign(
          player,
          engine.changeCp(player.hp, player.mp, player.cp, amount, this.rules),
        );
        break;
    }
  }

  applyStatBoost(
    player: Player,
    field: Stat,
    amount: number,
    includePlayerId = false,
  ): void {
    this.emit(
      {
        hp: 'boostHP',
        mp: 'boostMP',
        cp: 'boostCP',
      }[field],
      {
        [field]: amount,
        ...(includePlayerId
          ? {
              playerId: player.id,
            }
          : {}),
      },
    );
    this.applyStatChange(player, field, amount);
  }

  takeSlots(player: Player, selectedSlots: Slot[], removePermanently = false): void {
    inventory.takeSlots(this, player, selectedSlots, removePermanently);
  }

  addSlot(
    player: Player,
    modelId: number,
    fillPlaceholder = true,
  ): inventory.ItemAcquisition {
    return inventory.addSlot(
      this,
      player,
      modelId,
      fillPlaceholder,
    );
  }

  applyDreamDisguise(player: Player, item: Slot): void {
    inventory.applyDreamDisguise(this, player, item);
  }

  addPlaceholderSlot(player: Player): boolean {
    return inventory.addPlaceholderSlot(this, player);
  }

  /**
   * Whether somebody in the room can see the cards of another player. Everybody sees their own.
   * `viewer` is undefined for people who do not play.
   */
  canSeeHand(_viewer: Player | undefined, _owner: Player): boolean {
    return false;
  }

  /** Runs after the opening hands are dealt and before the first turn. */
  onStart(): void {}

  /**
   * Runs once per turn after its commands and diseases, before guardians act and cards are dealt.
   * Does not run once a side has won.
   */
  onTurnEnd(_player: Player): void {}

  /** Runs when only one side is left. The battle goes on if this adds somebody from another one. */
  onSideWon(): void {}

  /**
   * Lets somebody join a battle that has started, with the usual values unless `player` has others.
   * Their first turn comes when the round gets to them. Dead bots make room when there is none left,
   * and otherwise this returns null.
   */
  addPlayer(player: Partial<Omit<Player, 'id' | 'items'>>, cardCount = this.rules.initialItems): Player | null {
    const { game, rules } = this, { players } = game;
    if (players.length >= MOST_PLAYERS && !players.some((other) => !other.userId && this.removePlayer(other))) return null;
    const added: Player = {
      hp: rules.startingHp, mp: rules.startingMp, cp: rules.startingCp,
      ...player,
      // Never one that clients knew somebody else by.
      id: game.lastPlayerId = Math.max(game.lastPlayerId ?? 0, ...players.map(({ id }) => id)) + 1,
      name: player.name ?? generateAiNames(1, players.map(({ name }) => name), 'en', this.random)[0],
      items: [],
    };
    players.push(added);
    // Clients do not know them yet, so the event that tells about them has their cards too.
    const { events } = game;
    game.events = [];
    for (let count = 0; count < cardCount; count++) this.resolveGift(added, false);
    game.events = events;
    this.emit('join', { player: added });
    return added;
  }

  /** Takes a dead player off the list. Returns false for one who still matters for the current turn. */
  removePlayer(player: Player): boolean {
    const { game } = this, { id } = player;
    const isNeeded = game.attackTurnPlayerId === id
      || game.attacks?.some(({ playerId, targetPlayerId }) => playerId === id || targetPlayerId === id)
      || game.serverTurn?.dyingAttacks?.some(({ playerId }) => playerId === id);
    if (!player.dead || isNeeded) return false;
    game.players.splice(game.players.indexOf(player), 1);
    for (const list of [game.guardianPlayerIds, game.dyingPlayerIds]) if (list?.includes(id)) list.splice(list.indexOf(id), 1);
    this.emit('leave', { playerId: id });
    return true;
  }

  /** Runs after an attack takes HP and before anyone is declared dead. */
  onDamageDealt(
    _attacker: Player,
    _defender: Player,
    _definitions: readonly ItemDefinition[],
    _damage: number,
  ): void {}

  /** Runs after a defense. `damage` is what got through. */
  onDefended(
    _defender: Player,
    _attacker: Player,
    _definitions: readonly ItemDefinition[],
    _damage: number,
  ): void {}

  /** The guardians that cards can summon. */
  guardianPool(): string[] {
    return originalGuardians;
  }

  /** Picks the next dealt card, or a devil after the Apocalypse. */
  pickGift(player: Player, devil: boolean): ItemDefinition | null {
    return inventory.pickGift(this, player, devil);
  }

  drawGift(player: Player, allowDevil = true): inventory.GiftDraw | null {
    return inventory.drawGift(this, player, allowDevil);
  }

  deliverGift(player: Player, gift: inventory.GiftDraw): void {
    inventory.deliverGift(this, player, gift);
  }

  resolveGift(player: Player, allowDevil = true): void {
    inventory.resolveGift(this, player, allowDevil);
  }

  applyDamage(
    player: Player,
    amount: number,
    includePlayerId = false,
    deferGuardianLeave = false,
  ) {
    this.emit('dealDamage', {
      damage: amount,
      ...(includePlayerId
        ? {
            playerId: player.id,
          }
        : {}),
    });
    this.applyStatChange(player, 'hp', -amount);
    if (!deferGuardianLeave) {
      this.checkGuardianLeave(player);
    }
  }

  checkGuardianLeave(player: Player) {
    if (
      player.guardian &&
      this.random.chance('guardianLeave', this.rules.guardianLeavePercent)
    ) {
      this.emit('removeGuardian', {
        playerId: player.id,
      });
      delete player.guardian;
    }
  }

  applyCurse(player: Player, curse: string | undefined) {
    if (!curse) {
      return;
    }
    player.curses ??= [];
    if (this.diseaseKeys.includes(curse)) {
      player.curses = player.curses.filter(
        (curseName) => !this.diseaseKeys.includes(curseName),
      );
    }
    if (!player.curses.includes(curse)) {
      player.curses.push(curse);
    }
  }

  applyDisease(player: Player, incomingCurse: string | null, natural = false) {
    const existingDisease = player.curses?.find((curseName) =>
      this.diseaseKeys.includes(curseName),
    );
    if (!existingDisease) {
      if (incomingCurse === null) {
        return null;
      }
      this.emit('addCurse', {
        curse: incomingCurse,
      });
      player.curses ??= [];
      player.curses.push(incomingCurse);
      return incomingCurse;
    }
    const existingLevel = this.diseaseKeys.indexOf(existingDisease);
    const incomingLevel =
      incomingCurse === null
        ? existingLevel
        : this.diseaseKeys.indexOf(incomingCurse);
    const nextLevel =
      incomingLevel > existingLevel ? incomingLevel : existingLevel + 1;
    if (nextLevel >= this.diseaseKeys.length) {
      this.emit('upgradeHeaven', {
        playerId: player.id,
        ...(existingDisease === 'heaven' ? {} : { curse: existingDisease }),
        ...(natural
          ? {
              natural: true,
            }
          : {}),
      });
      this.applyDamage(player, player.hp, true);
      return null;
    }
    const nextCurse = this.diseaseKeys[nextLevel];
    if (incomingLevel > existingLevel) {
      this.emit('addCurse', {
        curse: nextCurse,
      });
    } else {
      this.emit('upgradeDisease', {
        playerId: player.id,
        curse: nextCurse,
        ...(natural
          ? {
              natural: true,
            }
          : {}),
      });
    }
    player.curses = player.curses!.filter(
      (curseName) => !this.diseaseKeys.includes(curseName),
    );
    player.curses.push(nextCurse);
    return nextCurse;
  }

  addCurse(player: Player, curse: string | undefined, reportDuplicate = false) {
    if (!curse || this.isRemovedDisease(curse)) {
      return;
    }
    if (this.diseaseKeys.includes(curse)) {
      this.applyDisease(player, curse, false);
      return;
    }
    if (!player.curses?.includes(curse)) {
      this.emit('addCurse', {
        curse,
      });
      player.curses ??= [];
      player.curses.push(curse);
    } else if (reportDuplicate) {
      this.emit('safe');
    }
  }

  applySelfCurse(player: Player, curse: string | undefined) {
    this.addCurse(player, curse);
  }

  removeCurses(player: Player, removeAll: boolean) {
    const removedCurses = (player.curses ?? [])
      .filter(
        (curseName) =>
          removeAll || engine.isMildCurse(curseName),
      )
      .sort(
        (firstCurse, secondCurse) =>
          engine.allCurses.findIndex(
            (curse) => curse.key === firstCurse,
          ) -
          engine.allCurses.findIndex(
            (curse) => curse.key === secondCurse,
          ),
      );
    this.emit(
      removedCurses.length ? 'removeCurses' : 'safe',
      removedCurses.length
        ? {
            curses: removedCurses,
          }
        : {},
    );
    player.curses = (player.curses ?? []).filter(
      (curseName) => !removedCurses.includes(curseName),
    );
    if (removedCurses.includes('dream')) {
      for (const itemSlot of player.items) {
        clearItemDisguise(itemSlot);
      }
    }
  }

  getDyingAttackItems(player: Player): Slot[] {
    return getOccupiedItemSlots(player).filter(
      (itemSlot) =>
        this.getItemDefinition(itemSlot.modelId).ability === 'attackDyingly',
    );
  }

  enqueueDyingAttack(player: Player): void {
    const items = this.getDyingAttackItems(player);
    if (items.length === 0) {
      return;
    }
    const turnProgress = (this.game.serverTurn ??= {});
    turnProgress.dyingAttacks ??= [];
    for (const item of items) {
      const isAlreadyQueued = turnProgress.dyingAttacks.some(
        (dyingAttack: DyingAttack) =>
          dyingAttack.playerId === player.id &&
          dyingAttack.itemId === item.id,
      );
      if (isAlreadyQueued) {
        continue;
      }
      turnProgress.dyingAttacks.push({
        playerId: player.id,
        itemId: item.id,
        modelId: item.modelId,
      });
    }
  }

  protected resolvePlayerDeath(player: Player): void {
    const amulets = getOccupiedItemSlots(player).filter(
      (itemSlot) => this.getItemDefinition(itemSlot.modelId).ability === 'revive',
    );
    if (amulets.length > 0) {
      const amulet = amulets.length === 1
        ? amulets[0]
        : this.random.pick('reviveItem', amulets);
      this.emit('revive', {
        playerId: player.id,
        item: amulet,
      });
      this.takeSlots(player, [amulet]);
      this.applyStatBoost(
        player,
        'hp',
        this.getItemDefinition(amulet.modelId).abilityValue,
        true,
      );
      return;
    }

    player.dead = true;
    if ((player.confusionCount ?? 0) > 0) {
      const pendingAttack = this.game.attacks?.[0];
      const diedOutsideAttack = pendingAttack === undefined
        || pendingAttack.targetPlayerId === undefined;
      player.confusionCount = this.playedThisSubmit.has(player.id)
        && diedOutsideAttack
        ? -1
        : 0;
    }
    this.emit('die', {
      playerId: player.id,
    });
    this.enqueueDyingAttack(player);
    const turnProgress = (this.game.serverTurn ??= {});
    turnProgress.turnDeaths ??= [];
    turnProgress.turnDeaths.push(player.id);
    if ((this.game.attacks?.length ?? 0) >= 1) {
      this.game.dyingPlayerIds ??= [];
      if (!this.game.dyingPlayerIds.includes(player.id)) {
        this.game.dyingPlayerIds.push(player.id);
      }
    }
  }

  protected endGameIfWon(): boolean {
    if (
      this.game.dyingPlayerIds?.length ||
      this.game.serverTurn?.dyingAttacks?.length ||
      !this.isWon()
    ) {
      return false;
    }
    delete this.game.attacks;
    this.game.isOver = true;
    delete this.game.guardianPlayerIds;
    delete this.game.diseasePlayerId;
    delete this.game.dyingPlayerIds;
    for (const player of this.game.players) {
      const diedThisSubmit = this.game.serverTurn?.turnDeaths?.includes(player.id);
      if ((player.confusionCount ?? 0) < 0 && !diedThisSubmit) {
        delete player.confusionCount;
      }
    }
    this.emit('endGame');
    return true;
  }

  resolveDeaths(allowGameEnd = true): boolean {
    const target = this.findPlayer(this.attack?.targetPlayerId);
    const deathOrder = target && !target.dead
      ? [target, ...this.alive.filter((player) => player !== target)]
      : this.alive;
    for (const player of deathOrder) {
      if (player.hp <= 0) {
        this.resolvePlayerDeath(player);
      }
    }
    return allowGameEnd && this.endGameIfWon();
  }

  hasWinningSide(): boolean {
    const survivingPlayers = this.alive;
    const remainingTeam = survivingPlayers[0]?.team;
    const hasOneTeam = Boolean(remainingTeam) && survivingPlayers.every(
      (player) => player.team === remainingTeam,
    );
    return survivingPlayers.length <= 1 || hasOneTeam;
  }

  /** Whether only one side is left, after mods could add another. */
  private isWon(): boolean {
    if (this.hasWinningSide()) this.onSideWon();
    return this.hasWinningSide();
  }

  selectCommandItems(player: Player, command: Command, defense: boolean) {
    const selection = this.trySelectCommandItems(player, command, defense);
    requireValue(selection);
    return selection;
  }

  /** The cards of a command, or `null` when it is not allowed. */
  trySelectCommandItems(player: Player, command: Command, defense: boolean) {
    const selectedItemIds = command.itemIds ?? [];
    if (
      !Array.isArray(selectedItemIds) ||
      !selectedItemIds.every(Number.isInteger) ||
      new Set(selectedItemIds).size !== selectedItemIds.length
    ) {
      return null;
    }
    let virtualModelId = 0;
    const usesVirtualSlot = selectedItemIds.includes(0) && !defense;
    if (usesVirtualSlot) {
      virtualModelId = this.apocalypse
        ? this.getCatalogItem(
            'sacrifice card',
            (itemDefinition) => itemDefinition.ability === 'sacrifice',
          ).id
        : this.getCatalogItem(
            'discard card',
            (itemDefinition) => itemDefinition.ability === 'discard',
          ).id;
    }
    const selectedSlots = selectedItemIds.map((itemId) =>
      itemId === 0 && !defense
        ? {
            id: 0,
            modelId: virtualModelId,
          }
        : player.items.find(
            (itemSlot) => itemSlot.id === itemId && itemSlot.modelId > 0,
          ),
    );
    if (!selectedSlots.every((slot): slot is Slot => !!slot)) {
      return null;
    }
    const itemDefinitions = selectedSlots.map((itemSlot) =>
      this.getSlotDefinition(itemSlot),
    );
    if (
      !defense &&
      itemDefinitions[0]?.ability === 'sell' &&
      selectedSlots.length > 1 &&
      selectedSlots[1]!.used === true
    ) {
      return null;
    }
    const incomingDefinitions =
      this.attack === undefined
        ? []
        : this.attackDefinitions(this.attack);
    const context = this.commandSelectionContext(
      player,
      defense ? 'defense' : 'normal',
      incomingDefinitions,
    );
    const selectedDefinitions: ItemDefinition[] = [];
    for (const definition of itemDefinitions) {
      if (!engine.canApplyCommand(selectedDefinitions, definition, context)) {
        return null;
      }
      selectedDefinitions.push(definition);
    }
    const problem = engine.validateItemAction({
      models: itemDefinitions,
      availableMp: player.mp,
      mode: context.mode,
      hasSpecialItemCommand:
        !defense &&
        getOccupiedItemSlots(player).some(
          (itemSlot) =>
            this.getSlotDefinition(itemSlot).category ===
            engine.CategoryWeapons,
        ),
    });
    if (problem !== null || ('bought' in command && !defense)) {
      return null;
    }
    return {
      slots: cloneState(selectedSlots),
      definitions: selectedSlots.map((itemSlot) =>
        this.getItemDefinition(itemSlot.modelId),
      ),
      mpCost: engine.calculateMpCost(itemDefinitions),
    };
  }

  stepBots(maxSteps = 10_000): void {
    let stepCount = 0;
    while (!this.game.isOver && stepCount < maxSteps) {
      let botChoice;
      try {
        botChoice = this.botCommand();
      } catch {
        break;
      }
      if (!botChoice) {
        break;
      }
      const isConfusedAttackTurn =
        (botChoice.player.confusionCount ?? 0) > 0 && !this.attack;
      const isAutoPlayableSeat = botChoice.player.isBot || isConfusedAttackTurn;
      if (!isAutoPlayableSeat) {
        break;
      }
      for (const dyingPlayerId of this.game.dyingPlayerIds ?? []) {
        const dyingPlayer = this.findPlayer(dyingPlayerId);
        if (dyingPlayer) {
          this.enqueueDyingAttack(dyingPlayer);
        }
      }
      const player = botChoice.player;
      const command = botChoice.command;
      const pendingAttack = this.attack;
      try {
        this.applyCommand(player, command, pendingAttack);
      } catch {
        break;
      }
      stepCount++;
    }
  }

  submit(userId: string, input: unknown, stepBots = false) {
    const player = this.requirePlayer(this.expectedCommandPlayerId);
    requireValue(typeof userId === 'string' && player.userId === userId);
    return this.submitPlayerCommand(player.id, input, stepBots);
  }

  submitPlayerCommand(playerId: number, input: unknown, stepBots = false) {
    const command = input as Command;
    requireValue(
      !this.game.isOver &&
        command &&
        typeof command === 'object' &&
        !Array.isArray(command),
    );
    const pendingAttack = this.attack;
    const player = this.requirePlayer(this.expectedCommandPlayerId);
    requireValue(!player.dead && player.id === playerId);
    this.game.events = [];
    this.playedThisSubmit.clear();
    const emptyHandsAtSubmitStart = new Set<number>();
    for (const gamePlayer of this.game.players) {
      const wireItems = (
        gamePlayer as unknown as { items: Slot[] | null | undefined }
      ).items;
      if (
        wireItems === null
        || wireItems === undefined
        || wireItems.length === 0
      ) {
        emptyHandsAtSubmitStart.add(gamePlayer.id);
      }
      gamePlayer.items ??= [];
    }
    const turnProgress = (this.game.serverTurn ??= {});
    turnProgress.turnDeaths = [];
    for (const dyingPlayerId of this.game.dyingPlayerIds ?? []) {
      const dyingPlayer = this.findPlayer(dyingPlayerId);
      if (dyingPlayer) {
        this.enqueueDyingAttack(dyingPlayer);
      }
    }
    this.applyCommand(player, command, pendingAttack);
    if (stepBots) {
      this.stepBots();
    }
    this.game.updateCount++;
    this.game.updatedAt = new Date().toISOString();
    for (const player of this.game.players) {
      if (!player.dead && (player.confusionCount ?? 0) < 0) {
        player.confusionCount = 0;
      }
    }
    this.pruneEmptyWireFields(emptyHandsAtSubmitStart);
    return this.game;
  }

  protected applyCommand(
    player: Player,
    command: Command,
    pendingAttack: Attack | undefined,
  ): void {
    if (pendingAttack?.buyingItemModelId) {
      this.confirmPurchase(player, command);
    } else if (pendingAttack) {
      this.resolveDefenseCommand(player, command);
    } else {
      this.resolvePlayCommand(player, command);
    }
  }

  protected validatePlayCommand(
    player: Player,
    command: Command,
    itemDefinitions: readonly ItemDefinition[],
  ): void {
    const firstDefinition = itemDefinitions[0];
    const ability = firstDefinition?.ability;
    if (
      firstDefinition?.isDirectTargetCommand() &&
      !itemDefinitions.some(
        (itemDefinition) => itemDefinition.ability === 'attackEveryEnemy',
      )
    ) {
      requireValue(
        command.targetPlayerId === undefined ||
          (Number.isInteger(command.targetPlayerId) &&
            this.findPlayer(command.targetPlayerId) &&
            !this.requirePlayer(command.targetPlayerId).dead),
      );
    }
    if (ability === 'exchange') {
      requireValue(
        typeof command.mp === 'number' &&
          typeof command.cp === 'number' &&
          Number.isInteger(command.mp) &&
          Number.isInteger(command.cp) &&
          command.mp >= 0 &&
          command.mp <= this.rules.maxMp &&
          command.cp >= 0 &&
          command.cp <= this.rules.maxCp,
      );
      const remainingHealth =
        player.hp + player.mp + player.cp - command.mp - command.cp;
      requireValue(
        remainingHealth >= 0 && remainingHealth <= this.rules.maxHp,
      );
    }
  }

  resolvePlayCommand(player: Player, command: Command): void {
    this.playedThisSubmit.add(player.id);
    const {
      slots: selectedSlots,
      definitions: itemDefinitions,
      mpCost: magicPointCost,
    } = this.selectCommandItems(player, command, false);
    const firstDefinition = itemDefinitions[0];
    const ability = firstDefinition?.ability;

    this.validatePlayCommand(player, command, itemDefinitions);
    this.emit(
      'useAttackItems',
      selectedSlots.length
        ? {
            items: selectedSlots,
          }
        : {},
    );
    this.applyStatChange(player, 'mp', -magicPointCost);
    if ((player.confusionCount ?? 0) > 0) {
      player.confusionCount!--;
    }
    if (!firstDefinition) {
      this.resolvePrayer(player);
      return;
    }
    this.takeSlots(
      player,
      selectedSlots,
      ['discard', 'sacrifice', 'sell'].includes(ability),
    );
    if (ability === 'discard' || ability === 'sacrifice') {
      this.emit(ability);
      if (ability === 'sacrifice') {
        for (let index = 1; index < selectedSlots.length; index++) {
          this.addPlaceholderSlot(player);
        }
      }
      // Discarded cards leave no pending refill. A Sun Amulet used up by the disease of this turn does, and earns its card.
      this.finishTurn();
      return;
    }
    if (ability === 'sell') {
      const turnProgress = (this.game.serverTurn ??= {});
      turnProgress.sellingItemId = selectedSlots[1]?.id;
      this.addPlaceholderSlot(player);
    }
    const attack: Attack = {
      playerId: player.id,
      itemModelIds: itemDefinitions.map((itemDefinition) => itemDefinition.id),
    };
    if (ability === 'exchange') {
      attack.mp = command.mp;
      attack.cp = command.cp;
    }
    if (this.resolveItemAttack(player, attack, itemDefinitions, command)) {
      return;
    }
    if (this.applyItemEffects(player, player, itemDefinitions, attack)) {
      return;
    }
    delete this.game.attacks;
    this.finishTurn();
  }

  protected convertMPToAttack(
    player: Player,
    attack: Attack,
    definition: ItemDefinition,
  ): boolean {
    if (definition.ability !== 'atkBy2xMP') {
      return false;
    }
    const attackValue = this.rules.mpAttackMultiplier * player.mp;
    if (attackValue !== 0) {
      attack.atk = attackValue;
    }
    player.mp = 0;

    return true;
  }

  protected resolvePrayer(player: Player): void {
    const hasPlaceholder = player.items.some(isPlaceholderSlot);
    const hasRoom = player.items.length < this.rules.maxItems;
    let overflowItem: Slot | undefined;
    if (!hasPlaceholder && !hasRoom) {
      overflowItem = this.random.pick('overflowItem', getOccupiedItemSlots(player));
      this.takeSlots(player, [overflowItem], true);
    }
    this.addPlaceholderSlot(player);
    this.emit('pray', overflowItem ? { overflowItem } : {});
    this.finishTurn();
  }

  protected resolveItemAttack(
    player: Player,
    attack: Attack,
    itemDefinitions: readonly ItemDefinition[],
    command: Command = {},
  ): boolean {
    const firstDefinition = itemDefinitions[0];
    if (!firstDefinition) {
      return false;
    }
    const convertsMPToAttack = this.convertMPToAttack(
      player,
      attack,
      firstDefinition,
    );
    const guardian = attack.guardian !== undefined;
    const targeting = getAttackTargeting(
      player,
      command,
      firstDefinition,
      itemDefinitions,
      guardian,
      convertsMPToAttack,
    );
    if (targeting.kind === 'none') {
      return false;
    }
    let targets: Player[];
    if (targeting.kind === 'danger') {
      // Danger chooses its recipient when each strike resolves.
      targets = [player];
    } else if (targeting.kind === 'enemies') {
      targets = this.alive.filter((candidatePlayer) =>
        areEnemies(player, candidatePlayer),
      );
      if (targets.length === 0) {
        delete this.game.attacks;
        return false;
      }
      if (targeting.guardian) {
        targets = [this.random.pick('guardianTarget', targets)];
      }
    } else {
      targets = [selectDirectAttackTarget(
        this,
        player,
        firstDefinition,
        command.targetPlayerId,
      )];
    }
    this.game.attacks = createAttackQueue(attack, targets, this.random, {
      cycleCount: targeting.kind === 'enemies' ? targeting.cycles : 1,
      strikesPerTarget: firstDefinition.ability === 'attackTwice'
        ? this.rules.doubleAttackStrikes
        : 1,
    });
    this.resolveAttackTarget();
    return true;
  }

  attackDefinitions(attack: Attack) {
    const itemDefinitions = attack.itemModelIds.map((modelId) =>
      this.getItemDefinition(modelId));
    const isPhenomenon = itemDefinitions[0]?.ability === 'callPhenomenon';
    return isPhenomenon && itemDefinitions.length > 1
      ? itemDefinitions.slice(1)
      : itemDefinitions;
  }

  turnOrderAfter(previousPlayerId: number) {
    return [
      ...this.alive.filter((player) => player.id > previousPlayerId),
      ...this.alive.filter((player) => player.id <= previousPlayerId),
    ];
  }

  resolveAttackTarget(): void {
    const attack = this.currentAttack;
    const definition = this.attackDefinitions(attack)[0];
    if (definition.ability === 'danger') {
      this.emit('danger');
      if (this.resolveDangerHolder()) {
        return;
      }
      attack.targetPlayerId = this.random.pick('dangerTarget', this.alive).id;
    }
    const player = this.requirePlayer(attack.targetPlayerId);
    const resolvesWithoutDefense =
      attack.targetPlayerId === attack.playerId || player.dead;
    if (resolvesWithoutDefense && definition.hitRate === 0) {
      this.emit('setTargetPlayer', {
        playerId: player.id,
      });
      this.resolveDefenseCommand(player, {}, false);
      return;
    }
    if ((attack.hitRate || definition.hitRate) > 0 && !attack.reversed) {
      const hit =
        player.curses?.includes('darkcloud') ||
        this.random.chance('hit', attack.hitRate || definition.hitRate);
      this.emit(hit ? 'hit' : 'miss', {
        playerId: player.id,
      });
      if (!hit) {
        this.completeAttack();
        return;
      }
    } else {
      this.emit('setTargetPlayer', {
        playerId: player.id,
      });
    }
    if (player.dead) {
      this.resolveDefenseCommand(player, {}, false);
    }
  }

  resolveDefenseCommand(player: Player, command: Command, announce = true): void {
    defenseEffects.resolveDefenseCommand(this, player, command, announce);
  }

  completeAttack(): void {
    this.resolveDeaths(false);
    this.game.attacks!.shift();
    if (this.attack) {
      const { targetPlayerId, ...nextAttack } = this.attack;
      this.emit('nextAttack', {
        attack: nextAttack,
      });
      this.resolveAttackTarget();
      return;
    }
    delete this.game.attacks;
    this.finishTurn();
  }

  offerPurchase(buyer: Player, seller: Player): void {
    trade.offerPurchase(this, buyer, seller);
  }

  confirmPurchase(buyer: Player, command: Command): void {
    trade.confirmPurchase(this, buyer, command);
  }

  resolveSale(
    seller: Player,
    buyer: Player,
    definition: ItemDefinition,
    restoredItemId?: number,
  ): void {
    trade.resolveSale(this, seller, buyer, definition, restoredItemId);
  }

  spreadStatTotal(totalStats: number) {
    const { maxHp, maxMp, maxCp } = this.rules;
    requireValue(
      Number.isInteger(totalStats) &&
        totalStats >= 0 &&
        totalStats <= maxHp + maxMp + maxCp,
    );

    const minimumHp = Math.max(0, totalStats - maxMp - maxCp);
    const maximumHp = Math.min(maxHp, totalStats);
    const hp =
      minimumHp +
      Math.floor(
        this.random.value('guardianExchangeHp') *
          (maximumHp - minimumHp + 1),
      );
    const minimumMp = Math.max(0, totalStats - hp - maxCp);
    const maximumMp = Math.min(maxMp, totalStats - hp);
    const mp =
      minimumMp +
      Math.floor(
        this.random.value('guardianExchangeMp') *
          (maximumMp - minimumMp + 1),
      );
    return {
      hp,
      mp,
      cp: totalStats - hp - mp,
    };
  }

  applyItemEffect(
    attacker: Player,
    target: Player,
    definition: ItemDefinition,
    attack: Partial<Attack> = {},
  ): boolean | void {
    return itemEffects.applyItemEffect(
      this,
      attacker,
      target,
      definition,
      attack,
    );
  }

  /** What cards that are no attack do: the first one, and those that mods let players add to it. */
  applyItemEffects(
    attacker: Player,
    target: Player,
    [first, ...added]: readonly ItemDefinition[],
    attack: Partial<Attack>,
  ): boolean | void {
    if (this.applyItemEffect(attacker, target, first, attack)) {
      return true;
    }
    for (const definition of added) {
      if (definition.combinesWith && engine.goesAlong(first, definition)) {
        this.applyItemEffect(attacker, target, definition, attack);
      }
    }
  }

  resolveRedraw(player: Player) {
    this.emit('redraw');
    const redrawPool = this.catalog.filter(
      (itemDefinition) => itemDefinition.giftRate > 0,
    );
    if (redrawPool.length === 0) {
      return;
    }
    const redrawnItems: Slot[] = [];
    for (const itemSlot of player.items) {
      if (isPlaceholderSlot(itemSlot)) {
        redrawnItems.push(itemSlot);
        continue;
      }
      const modelId = this.random.pick(
        'redrawItem',
        redrawPool,
        (itemDefinition) => itemDefinition.giftRate,
      ).id;
      const item: Slot = {
        id: itemSlot.id,
        modelId,
      };
      this.applyDreamDisguise(player, item);
      redrawnItems.push(item);
    }
    player.items = redrawnItems;
    renumberOccupiedItemSlots(player);
    this.emit('replaceItems', {
      playerId: player.id,
      items: getSortedOccupiedItemSlots(player),
    });
  }

  resolveCounterAttack(
    player: Player,
    attacker: Player,
    definition: ItemDefinition,
    index: number,
    damage: number,
  ) {
    this.emit('counterAttack', {
      index,
    });
    const attack: Attack = {
      playerId: player.id,
      itemModelIds: [definition.id],
      targetPlayerId: attacker.id,
    };
    if (definition.ability === 'counterAtk') {
      attack.atk = Math.max(0, damage);
    }
    if (definition.ability === 'counter2xAtk') {
      attack.atk = damage * this.rules.counterMultiplier;
    }
    if (definition.ability === 'counterBoost2xMP') {
      attack.mp = damage * this.rules.counterMultiplier;
      attack.targetPlayerId = player.id;
    }
    if (definition.ability === 'counterTakeCP') {
      attack.cp = damage;
    }
    const counterAttacks =
      definition.hitRate > 0
        ? this.random
            .shuffle(
              'targetOrder',
              this.alive.filter((candidatePlayer) =>
                areEnemies(player, candidatePlayer),
              ),
            )
            .map((candidatePlayer) => ({
              ...attack,
              targetPlayerId: candidatePlayer.id,
            }))
        : [attack];
    this.game.attacks!.push(...counterAttacks);
  }

  resolveDangerHolder(): boolean {
    const holders = this.alive.filter((candidatePlayer) =>
      getOccupiedItemSlots(candidatePlayer).some(
        (itemSlot) =>
          this.getItemDefinition(itemSlot.modelId).ability === 'attractDanger',
      ),
    );
    if (holders.length === 0) {
      return false;
    }
    const holder = holders.length === 1
      ? holders[0]
      : this.random.pick('dangerHolder', holders);
    const dangerItems = getOccupiedItemSlots(holder).filter(
      (itemSlot) =>
        this.getItemDefinition(itemSlot.modelId).ability === 'attractDanger',
    );
    const item = dangerItems.length === 1
      ? dangerItems[0]
      : this.random.pick('dangerItem', dangerItems);
    this.emit('attractDanger', {
      playerId: holder.id,
      item,
    });
    this.takeSlots(holder, [item], false);
    this.applyDamage(
      holder,
      this.getItemDefinition(item.modelId).abilityValue,
      false,
    );
    this.completeAttack();
    return true;
  }

  resolvePhenomenon(
    player: Player,
    sourceDefinition?: ItemDefinition,
  ): boolean | void {
    const phenomenonPool = this.catalog.filter(
      (itemDefinition) =>
        itemDefinition.category === engine.CategoryPhenomena,
    );
    const definition = this.pickFromPool('phenomenon', phenomenonPool);
    if (definition === null) {
      this.emit('safe');
      return;
    }
    this.emit('phenomenon', {
      itemModelId: definition.id,
    });
    const triggerDefinition = sourceDefinition ?? this.getCatalogItem(
      'phenomenon trigger card',
      (itemDefinition) => itemDefinition.ability === 'callPhenomenon',
    );
    const attack: Attack = {
      playerId: player.id,
      itemModelIds: [triggerDefinition.id, definition.id],
    };
    const queuedAttack = this.resolveItemAttack(
      player,
      attack,
      [definition],
    );
    if (queuedAttack) {
      return true;
    }
    return this.applyItemEffect(player, player, definition, attack);
  }

  resolveDying() {
    const turnProgress = (this.game.serverTurn ??= {});
    while (turnProgress.dyingAttacks?.length) {
      const dyingAttack = turnProgress.dyingAttacks.shift()!;
      const player = this.requirePlayer(dyingAttack.playerId);
      const item = getOccupiedItemSlots(player).find(
        (itemSlot) =>
          itemSlot.id === dyingAttack.itemId &&
          itemSlot.modelId === dyingAttack.modelId,
      );
      if (!item) {
        continue;
      }
      const attack: Attack = {
        playerId: player.id,
        itemModelIds: [item.modelId],
        atk: this.rules.dyingAttack,
        hitRate: this.rules.dyingHitRate,
      };

      this.emit('attackDyingly', {
        attack,
        item,
      });
      this.takeSlots(player, [item]);

      const currentDyingPlayerIds = this.game.dyingPlayerIds ?? [];
      this.game.dyingPlayerIds = [
        ...new Set([
          ...currentDyingPlayerIds,
          player.id,
          ...(turnProgress.turnDeaths ?? []),
        ]),
      ];
      let targets = this.alive.filter((candidatePlayer) =>
        areEnemies(player, candidatePlayer),
      );
      if (!targets.length) {
        continue;
      }
      if (targets.length > 1) {
        targets = this.random.shuffle('dyingTargets', targets);
      }
      this.game.attacks = targets.map((candidatePlayer) => ({
        ...attack,
        targetPlayerId: candidatePlayer.id,
      }));
      this.resolveAttackTarget();
      return true;
    }
    delete turnProgress.dyingAttacks;
    delete this.game.dyingPlayerIds;
    return false;
  }

  getEarthDropPool(): ItemDefinition[] {
    return guardians.getEarthDropPool(this);
  }

  pickEarthDropItem(): ItemDefinition | null {
    return guardians.pickEarthDropItem(this);
  }

  selectGuardianAction(player: Player): ItemDefinition[] | null {
    return guardians.selectGuardianAction(this, player);
  }

  protected applyTurnDisease(player: Player): void {
    let curse: string | null | undefined = player.curses?.find((curseName) =>
      this.diseaseKeys.includes(curseName),
    );
    if (!curse) {
      return;
    }
    this.emit('disease', { playerId: player.id });
    if (this.random.chance('upgradeDisease', this.rules.diseaseWorsenPercent)) {
      curse = this.applyDisease(player, null, true);
    }
    const hasLivingTarget = player.hp > 0;
    if (!curse || !hasLivingTarget) {
      return;
    }
    const { damage } = this.rules.diseases.find((disease) => disease.id === curse)!;
    if (damage < 0) {
      this.applyStatBoost(player, 'hp', -damage, true);
    } else if (damage > 0) {
      this.applyDamage(player, damage, true);
    }
  }

  protected resolveTurnDisease(
    actingPlayer: Player,
    turnProgress: NonNullable<Game['serverTurn']>,
  ): void {

    const diseasePlayer = this.requirePlayer(
      this.game.diseasePlayerId ?? actingPlayer.id,
    );
    if (!turnProgress.diseaseDone) {
      if (!diseasePlayer.dead) {
        this.applyTurnDisease(diseasePlayer);
      }
      turnProgress.diseaseDone = true;
      this.resolveDeaths(false);
      if (!this.hasWinningSide()) {
        this.onTurnEnd(actingPlayer);
      }
    }
    delete this.game.diseasePlayerId;
  }

  /** Returns true when a guardian attack suspends turn completion for a response. */
  protected resolveTurnGuardians(
    actingPlayer: Player,
    turnProgress: NonNullable<Game['serverTurn']>,
  ): boolean {
    turnProgress.guardians ??= [];
    const guardianCandidates = this.game.guardianPlayerIds === undefined
      ? this.alive
      : this.game.guardianPlayerIds.map((playerId) => this.requirePlayer(playerId));
    for (const player of guardianCandidates) {
      const canAct = !player.dead && player.guardian
        && areEnemies(player, actingPlayer)
        && !turnProgress.guardians.includes(player.id);
      if (!canAct) {
        continue;
      }
      turnProgress.guardians.push(player.id);
      if (!this.random.chance('guardianAttack', this.rules.guardianActionPercent)) {
        continue;
      }
      const definitions = this.selectGuardianAction(player);
      if (definitions === null || definitions.length === 0) {
        continue;
      }
      const definition = definitions[0];
      const attack: Attack = {
        playerId: player.id,
        guardian: player.guardian,
        itemModelIds: definitions.map(
          (guardianDefinition) => guardianDefinition.id,
        ),
      };
      this.emit('attackByGuardian', {
        attack,
      });
      if (this.resolveItemAttack(player, attack, definitions)) {
        return true;
      }
      if (this.applyItemEffect(player, player, definition, attack)) {
        return true;
      }
    }
    return false;
  }

  protected resolvePendingDeaths(allowGameEnd = false): boolean {
    this.resolveDeaths(false);
    if (this.resolveDying()) {
      return true;
    }
    return allowGameEnd && this.resolveDeaths();
  }

  protected finishWinningTurn(actingPlayer: Player, gift: boolean): void {
    if (gift && this.apocalypse) {
      this.refillConsumedSlots(actingPlayer);
    }
    if (this.resolveDying()) {
      return;
    }
    // Somebody may have joined another side since.
    if (!this.resolveDeaths() && !this.hasWinningSide()) {
      this.advanceTurn();
    }
  }

  finishTurn({ gift = true } = {}): void {
    this.resolveDeaths(false);
    const turnProgress = (this.game.serverTurn ??= {});

    if ((turnProgress.dyingAttacks?.length ?? 0) === 0) {
      delete this.game.dyingPlayerIds;
    }
    const actingPlayer = this.requirePlayer(this.game.attackTurnPlayerId);
    this.resolveTurnDisease(actingPlayer, turnProgress);
    if (this.resolvePendingDeaths()) {
      return;
    }
    if (this.isWon()) {
      this.finishWinningTurn(actingPlayer, gift);
      return;
    }
    if (this.resolveTurnGuardians(actingPlayer, turnProgress)) {
      return;
    }
    // Official logs refill consumed slots only after guardian attacks resolve.
    if (gift) {
      this.refillConsumedSlots(actingPlayer);
    }
    if (this.resolvePendingDeaths(true)) {
      return;
    }
    this.advanceTurn();
  }

  nextTurnPlayer() {
    const survivingPlayers = this.alive;
    return (
      survivingPlayers.find(
        (player) => player.id > this.game.attackTurnPlayerId,
      ) ??
      survivingPlayers[0] ??
      this.game.players.find(
        (player) => player.id === this.game.attackTurnPlayerId,
      )!
    );
  }

  refillConsumedSlots(actingPlayer: Player): void {
    inventory.refillConsumedSlots(this, actingPlayer);
  }

  advanceTurn() {
    delete this.game.attacks;
    delete this.game.serverTurn;
    const nextPlayer = this.nextTurnPlayer();
    this.game.gf++;
    this.game.attackTurnPlayerId = nextPlayer.id;
    this.game.diseasePlayerId = nextPlayer.id;
    this.game.guardianPlayerIds = this.random
      .shuffle(
        'guardianOrder',
        this.turnOrderAfter(nextPlayer.id).filter((player) =>
          areEnemies(player, nextPlayer),
        ),
      )
      .map((player) => player.id);
    this.emit('advanceGF', {
      playerId: nextPlayer.id,
    });
  }

  botDefenseCandidates(player: Player, selectedItemIds: number[] = []) {
    return botAI.botDefenseCandidates(this, player, selectedItemIds);
  }

  chooseBotDefense(player: Player): Command {
    return botAI.chooseBotDefense(this, player);
  }

  chooseBotBuyDecision(offerModelId: number): boolean {
    return botAI.chooseBotBuyDecision(this, offerModelId);
  }

  chooseBotTarget(
    enemies: Player[],
    definition?: ItemDefinition,
  ): number | undefined {
    return botAI.chooseBotTarget(this, enemies, definition);
  }

  addBotAttackFollowUps(
    player: Player,
    command: Command,
    definition: ItemDefinition,
  ): void {
    botAI.addBotAttackFollowUps(this, player, command, definition);
  }

  buildConfusedBotCommand(
    player: Player,
    itemSlot: Slot,
    definition: ItemDefinition,
    occupiedSlots: readonly Slot[],
  ): Command | null {
    return botAI.buildConfusedBotCommand(
      this,
      player,
      itemSlot,
      definition,
      occupiedSlots,
    );
  }

  chooseBotConfusedCommand(
    player: Player,
    pendingAttack: Attack | undefined,
  ) {
    return botAI.chooseBotConfusedCommand(this, player, pendingAttack);
  }

  isValidBotCommand(player: Player, command: Command): boolean {
    return botAI.isValidBotCommand(this, player, command);
  }

  buildBotAttackCommand(
    player: Player,
    itemSlot: Slot,
    definition: ItemDefinition,
    enemies: Player[],
  ): Command | null {
    return botAI.buildBotAttackCommand(
      this,
      player,
      itemSlot,
      definition,
      enemies,
    );
  }

  botCommand() {
    return botAI.botCommand(this);
  }
}
export type BattleOpener = (game: Game, random?: Random) => Battle;

export function openBattle(
  game: Game,
  random: Random = new Random(),
): Battle {
  return new Battle(game, random);
}

export function startBattle(
  users: StartUser[],
  {
    random = new Random(),
    tiebreakGF = null,
    stepBots = false,
    BattleClass = Battle,
    open = (game, random) => new BattleClass(game, random),
  }: {
    random?: Random;
    tiebreakGF?: number | null;
    stepBots?: boolean;
    BattleClass?: typeof Battle;
    /** Another engine, with the rules of `BattleClass`. */
    open?: BattleOpener;
  } = {},
) {
  const game: Game = {
    players: [],
    gf: 0,
    attackTurnPlayerId: 1,
    updateCount: 1,
    events: [
      {
        action: 'startGame',
      },
    ],
    diseasePlayerId: 1,
  };
  // Engines open games that have players, whose first values come from the rules.
  const { rules } = new BattleClass(structuredClone(game), random);
  const players = random.shuffle('playerOrder', users).map((user, index) => ({
    id: index + 1,
    ...user,
    hp: rules.startingHp,
    mp: rules.startingMp,
    cp: rules.startingCp,
    items: [],
  }));
  game.players = players;
  game.guardianPlayerIds = random
    .shuffle('guardianOrder', players.slice(1))
    .map((player) => player.id);
  if (tiebreakGF != null) {
    game.tiebreakGF = tiebreakGF;
  }

  const battle = open(game, random);
  for (let slotIndex = 0; slotIndex < rules.initialItems; slotIndex++) {
    for (const player of players) {
      battle.resolveGift(player, false);
    }
  }
  battle.onStart();
  describeUnusualStart(game, rules);
  game.gf = 1;
  battle.emit('advanceGF', {
    playerId: 1,
  });
  if (stepBots) {
    battle.stepBots();
  }
  return game;
}

/** Clients draw the usual starting state themselves, so only tell them about a different one. */
function describeUnusualStart(game: Game, rules: Readonly<Rules>): void {
  const [startGame] = game.events;
  if (rules.initialItems !== defaultRules.initialItems) {
    startGame.itemCount = rules.initialItems;
  }
  const isUsual = (player: Player) =>
    player.hp === defaultRules.startingHp &&
    player.mp === defaultRules.startingMp &&
    player.cp === defaultRules.startingCp &&
    !player.curses?.length && !player.guardian && !player.confusionCount;
  if (!game.players.every(isUsual)) {
    startGame.players = game.players.map(({ items, ...player }) => cloneState(player));
  }
}
