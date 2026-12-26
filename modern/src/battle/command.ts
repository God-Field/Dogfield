import {batch, computed, signal} from '@preact/signals';
import {
  calculateMpCost, canApplyCommand, createCommandPayload, CurseFlash, CurseFog, getCommandDiscardMode, isDiscardOrSaleCommand,
  ItemSlot, playSound, randomIndex, sounds, state, transferStat, validateItemAction,
  type CommandSelectionContext, type StatValues,
} from '../platform';
import type {Battle} from './battle';
import type {Fighter} from './fighters';
import {HandCard} from './hand';
import {attackPanel, canHurt, defensePanel, type AttackPanel} from './panels';
import type {Side} from './sides';

/** What the player is asked for. */
export type Phase = 'attack' | 'defense' | 'purchase';
/** The model numbers of the cards beside the hand. */
const discardModel = 1, sacrificeModel = 2;

/** The most HP, and the most of what it is exchanged for. */
export const exchangeLimits = (stat: 'mp' | 'cp'): [number, number] => [state.rules.maxHp, stat === 'mp' ? state.rules.maxMp : state.rules.maxCp];

/** What the player is putting together during their own turn. */
export class Command {
  readonly phase = signal<Phase | null>(null);
  /** The attack to defend against. It stays known when others change the board in the meantime. */
  incoming: AttackPanel | null = null;
  readonly chosen = signal<readonly HandCard[]>([]);
  readonly aim = signal<Fighter | null>(null);
  /** The values the player sets with Exchange. */
  readonly exchange = signal<StatValues | null>(null);
  readonly alert = signal<{key: number; name: string} | null>(null);
  private alertCount = 0;

  constructor(private readonly battle: Battle) {}

  /** Whether cards can be chosen now. */
  readonly isChoosing = computed(() => this.phase.value === 'attack' || this.phase.value === 'defense');
  readonly isDefending = computed(() => this.phase.value === 'defense');
  private readonly models = computed(() => this.chosen.value.map(card => card.shown!));
  readonly isSelling = computed(() => this.isChoosing.value && this.models.value[0]?.ability === 'sell');
  /** Whether a card that lowers costs would lower one of the chosen miracles. */
  readonly canCutCost = computed(() => getCommandDiscardMode(this.isChoosing.value, this.models.value));

  /** The side the player's own cards go to. */
  get side(): Side {
    const {board} = this.battle;
    return this.isDefending.value ? board.targetSide : board.attackSide;
  }

  start(phase: Phase): void {
    batch(() => {
      this.chosen.value = [];
      this.aim.value = null;
      this.exchange.value = null;
      this.incoming = phase === 'defense' ? this.battle.board.attack : null;
      this.phase.value = phase;
      this.battle.hand.trade.value = phase === 'attack'
        ? new HandCard(new ItemSlot(0, this.battle.isLastJudgment ? sacrificeModel : discardModel, 0, false)) : null;
      if (phase !== 'purchase') this.updatePanels();
    });
  }
  stop(): void {
    batch(() => {
      for (const card of this.chosen.value) card.isChosen.value = false;
      this.chosen.value = [];
      this.aim.value = null;
      this.exchange.value = null;
      this.phase.value = null;
      this.battle.hand.trade.value = null;
    });
  }

  /** Takes the choice back when the battle goes on before the player has decided, which only mods and the end can cause. */
  withdraw(): void {
    if (!this.isChoosing.value) return this.stop();
    const {board} = this.battle, {side} = this;
    batch(() => {
      this.keepOnly([]);
      if (this.phase.value === 'attack') {
        board.setBadge(board.targetSide, null);
        board.target.value = null;
      }
      this.updatePanels();
      board.setPanel(side, null);
      this.stop();
    });
  }

  private contextOf(card: HandCard): CommandSelectionContext {
    if (!this.isDefending.value) return {mode: 'normal', hasFlashCurse: false, candidateHasSelectionOverlay: card.used.value};
    const attack = this.incoming!;
    return {
      mode: 'defense',
      hasFlashCurse: this.battle.self!.has(CurseFlash),
      incomingAttack: {items: attack.items, hasAttackValue: canHurt(attack)},
    };
  }
  canChoose(card: HandCard): boolean {
    if (!this.isChoosing.value || !card.model.value) return false;
    return card.isChosen.value || isDiscardOrSaleCommand(this.models.value, card.shown!, this.contextOf(card));
  }
  private fits(chosen: readonly HandCard[], card: HandCard): boolean {
    return canApplyCommand(chosen.map(({shown}) => shown!), card.shown!, this.contextOf(card));
  }

  toggle(card: HandCard): void {
    if (this.battle.isPlaying || !this.canChoose(card)) return;
    playSound(card.isChosen.value ? sounds.cancelItem : sounds.selectItem);
    batch(() => card.isChosen.value ? this.putBack(card) : this.choose(card));
  }
  private choose(card: HandCard): void {
    const {board} = this.battle;
    // Cards that do not go together with the new one go back.
    const kept = [...this.chosen.value];
    while (!this.fits(kept, card)) {
      if (!kept.length) throw new Error('This card cannot be played');
      kept.pop();
    }
    this.keepOnly(kept);
    card.isChosen.value = true;
    this.chosen.value = [...kept, card];
    board.addCard(this.side, {model: card.shown!, disguised: card.fake.value !== null});
    this.updatePanels();
    if (this.isDefending.value || this.chosen.value.length !== 1) return;
    const self = this.battle.self!;
    this.exchange.value = card.shown!.ability === 'exchange' ? self.stats.value : null;
    const isAimedAtEnemy = this.aim.value?.isEnemyOf(self) ?? false;
    if (card.shown!.isDirectTargetCommand()) {
      if (isAimedAtEnemy) return;
      const enemies = this.battle.fighters.enemiesOf(self);
      this.aimAt(enemies[randomIndex(enemies.length)]);
    } else if (isAimedAtEnemy) this.aimAt(null);
  }
  private putBack(card: HandCard): void {
    const chosen = this.chosen.value, index = chosen.indexOf(card);
    if (index === 0 && !this.isDefending.value) this.keepOnly([]);
    else {
      const kept: HandCard[] = [];
      for (const other of chosen) if (other !== card && this.fits(kept, other)) kept.push(other);
      // Cards before this one always stay.
      this.keepOnly(chosen.filter((other, position) => position < index || kept.includes(other)));
    }
    this.updatePanels();
    if (!this.chosen.value.length) this.exchange.value = null;
  }
  private keepOnly(kept: readonly HandCard[]): void {
    const {board} = this.battle, chosen = this.chosen.value, cards = board.cardsOn(this.side);
    for (const card of chosen) if (!kept.includes(card)) card.isChosen.value = false;
    board.setCards(this.side, cards.filter((_, index) => kept.includes(chosen[index])));
    this.chosen.value = kept;
  }

  private updatePanels(): void {
    const {board, self} = this.battle;
    const attackers = board.modelsOn(board.attackSide);
    if (this.isDefending.value) {
      const {attack, hitRate} = board.attack;
      const isFiltered = this.models.value[0]?.ability === 'filterAtkElement';
      board.setPanel(board.attackSide, attackPanel(attackers, {isFiltered, attack, hitRate}));
      board.setPanel(board.targetSide, defensePanel(board.modelsOn(board.targetSide), board.attack));
    } else {
      const attack = attackers[0]?.ability === 'atkBy2xMP' ? Math.max(0, state.rules.mpAttackMultiplier * (self!.stats.value.mp - calculateMpCost(attackers))) : 0;
      board.setPanel(board.attackSide, attackPanel(attackers, {attack}));
    }
  }

  /** Points at a prophet. Null leaves the choice to fate. */
  aimAt(fighter: Fighter | null): void {
    if (this.battle.isPlaying || this.phase.value !== 'attack' || this.aim.value === fighter) return;
    const {board, fighters} = this.battle, self = this.battle.self!;
    const isUnsure = self.has(CurseFog) && fighter?.isEnemyOf(self) && fighters.enemiesOf(self).length >= 2;
    playSound(isUnsure ? sounds.fog : sounds.targetPlayer);
    batch(() => {
      this.aim.value = fighter;
      const isOther = fighter !== null && fighter !== self;
      board.setBadge(board.targetSide, isOther ? fighter : null, isOther && fighter.isHidden);
      board.target.value = fighter === null ? null : isOther ? board.targetSide : board.attackSide;
    });
  }

  change(stat: 'mp' | 'cp', amount: number): void {
    playSound(sounds.increase);
    const values = this.exchange.value!;
    const {hp, target} = transferStat(values.hp, values[stat], amount, ...exchangeLimits(stat));
    this.exchange.value = {...values, hp, [stat]: target};
  }

  async submit(): Promise<void> {
    if (this.battle.isPlaying || !this.isChoosing.value) return;
    const {board, hand, self, timer} = this.battle;
    const isDefending = this.isDefending.value, chosen = this.chosen.value;
    const alert = validateItemAction({
      models: this.models.value,
      availableMp: self!.stats.value.mp,
      mode: isDefending ? 'defense' : 'normal',
      hasSpecialItemCommand: !isDefending && !chosen.length && hand.hasWeapon,
    });
    if (alert !== null) return this.warn(alert);
    playSound(sounds.command);
    timer.stop();
    const itemIds = chosen.map(card => card.id);
    const {exchange, aim} = this;
    const payload = createCommandPayload(isDefending ? {itemIds} : {
      itemIds, mp: exchange.value?.mp, cp: exchange.value?.cp, targetPlayerId: aim.value?.id,
    });
    batch(() => {
      board.clearSide(this.side);
      if (isDefending) hand.settle();
      else {
        board.setBadge(board.targetSide, null);
        board.target.value = null;
        hand.settle(chosen.length ? itemIds[0] : null);
        if (!chosen.length && hand.cards.value.length < state.rules.maxItems) hand.add();
      }
      if (chosen.length) hand.arrange();
      this.stop();
    });
    await this.battle.send(payload);
  }
  async answerOffer(isBought: boolean): Promise<void> {
    if (this.battle.isPlaying) return;
    playSound(sounds.command);
    this.stop();
    await this.battle.send(new Map([['bought', isBought]]));
  }

  private warn(name: string): void {
    playSound(sounds.alert);
    this.alert.value = {key: ++this.alertCount, name};
  }
}
