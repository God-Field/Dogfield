import {batch, signal} from '@preact/signals';
import {itemModel, type AttackCommand, type Guardian, type ItemDefinition} from '../platform';
import type {ItemDisplay} from '../cards/summary';
import type {Fighter} from './fighters';
import {attackPanel, type AttackPanel, type Panel} from './panels';
import {LEFT, otherSide, RIGHT, type Side} from './sides';
import {ms, type Clock} from './timing';

let count = 0;

export interface CardFace extends ItemDisplay {model: ItemDefinition; disguised?: boolean}

/** A played card. Without a face it only keeps room for the guardian behind it. */
export class BoardCard {
  readonly key = ++count;
  readonly face = signal<CardFace | null>(null);
  /** Hidden by fog, and the moment the fog lifts. A card that turns out to be a dream is seen early. */
  readonly cover = signal<'closed' | 'seen' | 'opening' | null>(null);
  /** A former face that fades away and shows the new one below. */
  readonly fading = signal<{face: CardFace; duration: number} | null>(null);
  readonly glow = signal<'damage' | 'pulse' | null>(null);

  constructor(face: CardFace | null, isCovered = false, private readonly clock: Clock) {
    this.face.value = face;
    this.cover.value = isCovered ? 'closed' : null;
  }
  get model(): ItemDefinition | null { return this.face.value?.model ?? null; }

  async uncover(): Promise<void> {
    if (this.cover.value === null) return;
    this.cover.value = 'opening';
    await this.clock.wait(ms.normal);
    this.cover.value = null;
  }
  async change(face: CardFace, isSlow: boolean): Promise<void> {
    const duration = isSlow ? ms.slow : ms.fast;
    batch(() => {
      this.fading.value = {face: this.face.value!, duration};
      this.face.value = face;
      if (this.cover.value) this.cover.value = 'seen';
    });
    await this.clock.wait(duration);
    this.fading.value = null;
  }
  async showDamage(damage: number): Promise<void> {
    this.glow.value = 'damage';
    await this.clock.wait(ms.fast);
    this.face.value = {model: this.model!, damage, isAttack: true};
    await this.clock.wait(ms.fast);
    this.glow.value = null;
  }
  async pulse(): Promise<void> {
    this.glow.value = 'pulse';
    await this.clock.wait(2 * ms.normal);
    this.glow.value = null;
  }
}

export interface Badge {key: number; fighter: Fighter; cover: 'closed' | 'opening' | null}

/** Everything that lies on the board between the two sides. */
export class Board {
  readonly badges = signal<readonly [Badge | null, Badge | null]>([null, null]);
  readonly cards = signal<readonly [readonly BoardCard[], readonly BoardCard[]]>([[], []]);
  readonly panels = signal<readonly [Panel | null, Panel | null]>([null, null]);
  /** Points at the side an attack is aimed at. */
  readonly target = signal<Side | null>(null);
  readonly guardian = signal<Guardian | null>(null);
  /** The side whose prophet is blinded by Flash. */
  readonly flash = signal<Side | null>(null);
  readonly banner = signal<'opening' | 'apocalypse' | null>(null);
  readonly ending = signal<{winners: readonly Fighter[]} | null>(null);
  /** How fast cards slide to their places. */
  readonly slideMs = signal<number>(ms.normal);
  isReversed = false;

  constructor(private readonly clock: Clock) {}

  /** The side the attack comes from. */
  get attackSide(): Side { return this.isReversed ? RIGHT : LEFT; }
  get targetSide(): Side { return otherSide(this.attackSide); }
  /** The side of whoever is affected: the target, or the prophet acting alone. */
  get affectedSide(): Side { return this.fighterOn(this.targetSide) ? this.targetSide : this.attackSide; }

  fighterOn(side: Side): Fighter | null { return this.badges.value[side]?.fighter ?? null; }
  sideOf(fighter: Fighter): Side | null {
    return fighter === this.fighterOn(this.targetSide) ? this.targetSide : fighter === this.fighterOn(this.attackSide) ? this.attackSide : null;
  }
  setBadge(side: Side, fighter: Fighter | null, isCovered = false): void {
    this.setSide(this.badges, side, fighter && {key: ++count, fighter, cover: isCovered ? 'closed' : null});
  }
  /** Keeps what lies on both sides. The returned function puts it back. */
  remember(): () => void {
    const {badges, cards, panels} = this, before = [badges.value, cards.value, panels.value] as const;
    return () => batch(() => { [badges.value, cards.value, panels.value] = before; });
  }
  /** Shows who is behind the fog. */
  async uncoverBadge(side: Side): Promise<void> {
    const badge = this.badges.value[side];
    if (!badge) return;
    this.setSide(this.badges, side, {...badge, cover: 'closed'});
    await this.clock.wait(ms.fast);
    this.setSide(this.badges, side, {...badge, cover: 'opening'});
    await this.clock.wait(ms.fast);
    this.setSide(this.badges, side, {...badge, cover: null});
  }

  cardsOn(side: Side): readonly BoardCard[] { return this.cards.value[side]; }
  modelsOn(side: Side): ItemDefinition[] { return this.cardsOn(side).flatMap(card => card.model ?? []); }
  get isAttackHidden(): boolean { return (this.cards.value[LEFT][0]?.cover.value ?? null) !== null; }
  addCard(side: Side, face: CardFace | null, isCovered = false): void {
    this.setCards(side, [...this.cardsOn(side), new BoardCard(face, isCovered, this.clock)]);
  }
  setCards(side: Side, cards: readonly BoardCard[]): void { this.setSide(this.cards, side, cards); }
  /** Keeps the space of a former card, for what happens to its picture next. */
  keepFirst(side: Side): void { this.setCards(side, this.cardsOn(side).slice(0, 1)); }

  setPanel(side: Side, panel: Panel | null): void { this.setSide(this.panels, side, panel); }
  get attack(): AttackPanel {
    const panel = this.panels.value.find(panel => panel?.kind === 'attack');
    if (!panel) throw new Error('No attack on the board');
    return panel as AttackPanel;
  }

  aimAt(fighter: Fighter): void {
    if (fighter === this.fighterOn(this.attackSide)) this.target.value = this.attackSide;
    else {
      this.setBadge(this.targetSide, fighter);
      this.target.value = this.targetSide;
    }
  }
  /** Clears one side for something new to appear there. */
  clearSide(side: Side): void {
    this.setCards(side, []);
    this.setPanel(side, null);
  }

  /** The attack slides over and continues from the other side. */
  async turnAround(): Promise<void> {
    const {attack, hitRate} = this.attack;
    const side = this.attackSide, opposite = this.targetSide;
    batch(() => {
      this.setBadge(side, null);
      this.target.value = null;
      this.setPanel(side, null);
      this.guardian.value = null;
      this.flash.value = null;
      // Cards that filter the element stay with the attack; the rest of the defense is gone.
      const defense = [...this.cardsOn(opposite)];
      while (defense.length && defense.at(-1)!.model?.ability !== 'filterAtkElement') defense.pop();
      this.slideMs.value = ms.slow;
      this.setCards(opposite, [...this.cardsOn(side), ...defense].filter(card => card.model));
      this.setCards(side, []);
    });
    await this.clock.wait(ms.slow);
    this.slideMs.value = ms.normal;
    this.isReversed = !this.isReversed;
    this.setPanel(this.attackSide, attackPanel(this.modelsOn(this.attackSide), {attack, hitRate}));
  }

  /** Lays out an attack from a snapshot. */
  load(command: AttackCommand, fighter: Fighter): void {
    this.clear();
    this.isReversed = command.reversed;
    const side = this.attackSide;
    this.setBadge(side, fighter);
    this.guardian.value = command.guardian;
    if (command.guardian) this.keepRoomForGuardian(side, command.itemModelIds.length);
    const models = command.itemModelIds.map(itemModel);
    for (const model of models) this.addCard(side, attackFace(model, command));
    this.setPanel(side, attackPanel(models, {attack: command.attack, hitRate: command.hitRate}));
  }
  keepRoomForGuardian(side: Side, itemCount: number): void {
    this.addCard(side, null);
    if (itemCount === 1) this.addCard(side, null);
  }
  clear(): void {
    batch(() => {
      this.banner.value = this.target.value = this.guardian.value = this.flash.value = null;
      this.badges.value = [null, null];
      this.cards.value = [[], []];
      this.panels.value = [null, null];
      this.isReversed = false;
    });
  }

  private setSide<T>(pair: {value: readonly [T, T]}, side: Side, value: T): void {
    pair.value = side === LEFT ? [value, pair.value[RIGHT]] : [pair.value[LEFT], value];
  }
}

function attackFace(model: ItemDefinition, {attack: damage, hitRate, mp, cp}: AttackCommand): CardFace {
  switch (model.ability) {
    case 'atkBy2xMP': return {model, damage, isAttack: true};
    case 'attackDyingly': return {model, damage, hitRate};
    case 'counterAtk':
    case 'counter2xAtk': return {model, damage};
    case 'counterBoost2xMP': return {model, mpBoost: mp};
    case 'counterTakeCP': return {model, cpTaken: cp};
    case 'counterCurse': return {model, counterCurse: model.curse};
    default: return {model};
  }
}
