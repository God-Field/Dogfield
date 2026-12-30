import {signal} from '@preact/signals';
import {
  CategoryMiracles, CategoryWeapons, itemModel, ITEM_SLOTS_PER_ROW, removalActions, state,
  type ItemDefinition, type ItemSlot,
} from '../platform';
import {ms, type Clock} from './timing';

let count = 0;

/** Where a card lies: counted from the start of the hand, or from its end for used miracles. */
export interface Place {from: 'start' | 'end'; index: number}

export class HandCard {
  readonly key = ++count;
  /** The server's number for the card. Empty places have none. */
  id = 0;
  /** What the card really is. Null for an empty place. */
  readonly model = signal<ItemDefinition | null>(null);
  /** What a dreaming player takes it for. */
  readonly fake = signal<ItemDefinition | null>(null);
  /** A miracle that was performed. It stays at the end of the hand. */
  readonly used = signal(false);
  /** The two flaps over an empty place, which open when a gift arrives. */
  readonly cover = signal<'closed' | 'opening' | null>('closed');
  /** The dream about this card is fading. */
  readonly isWaking = signal(false);
  /** Part of the command the player is putting together. */
  readonly isChosen = signal(false);
  readonly place = signal<Place>({from: 'start', index: 0});
  /** Where a new card comes in. It is drawn there first, and then slides to its place. */
  entry: Place | null = null;

  constructor(slot?: ItemSlot) {
    // The server hides the cards of others, whose number is below zero then. They look like covered places.
    if (!slot || slot.modelId <= 0) return;
    this.fill(slot);
    this.cover.value = null;
  }
  fill(slot: ItemSlot): void {
    this.id = slot.id;
    this.model.value = itemModel(slot.modelId);
    this.fake.value = slot.fakeModelId ? itemModel(slot.fakeModelId) : null;
    this.used.value = slot.used;
  }
  enterAt(place: Place): void { this.place.value = this.entry = place; }
  /** What the player believes the card to be. */
  get shown(): ItemDefinition | null { return this.fake.value ?? this.model.value; }
}

/** The player's cards. Drawing decides how many fit in a row; this only knows their order. */
export class Hand {
  readonly cards = signal<readonly HandCard[]>([]);
  /** The Discard or Sacrifice card beside the hand during the player's own turn. */
  readonly trade = signal<HandCard | null>(null);

  constructor(private readonly clock: Clock) {}

  get hasWeapon(): boolean { return this.cards.value.some(card => card.shown?.category === CategoryWeapons); }
  get hasEmptyPlace(): boolean { return this.cards.value.some(card => !card.model.value); }

  find(id: number): HandCard {
    const card = id === 0 ? this.trade.value : this.cards.value.find(card => card.id === id);
    if (!card) throw new Error(`No card ${id} in the hand`);
    return card;
  }
  load(slots: readonly ItemSlot[]): void {
    this.cards.value = slots.map(slot => new HandCard(slot));
    this.arrange();
  }
  /** The places the first gifts of a battle go to. */
  prepare(count: number = ITEM_SLOTS_PER_ROW): void { for (let i = 0; i < count; i++) this.add(); }

  add(slot?: ItemSlot): void {
    const cards = [...this.cards.value];
    if (cards.length >= state.rules.maxItems) {
      const index = cards.map(card => !card.model.value).lastIndexOf(true);
      if (index >= 0) cards.splice(index, 1);
    }
    const card = new HandCard(slot);
    card.enterAt({from: 'start', index: cards.filter(card => !card.used.value).length});
    this.cards.value = [...cards, card];
  }
  async receive(slot: ItemSlot, playGift: () => void): Promise<void> {
    const card = this.cards.value.find(card => !card.model.value);
    if (!card) throw new Error('No empty place for a gift');
    card.fill(slot);
    card.cover.value = 'opening';
    playGift();
    await this.clock.wait(ms.fast);
    card.cover.value = null;
  }
  remove(card: HandCard): void { this.cards.value = this.cards.value.filter(other => other !== card); }

  /** New cards for a redraw, each in the place of an old one. A shuffle of all hands can bring more, which go to the empty places. */
  replace(slots: readonly ItemSlot[]): void {
    const rest = [...slots];
    const renew = (card: HandCard): HandCard => {
      const next = new HandCard(rest.shift());
      next.enterAt(card.place.value);
      return next;
    };
    this.cards.value = this.cards.value
      .map(card => card.model.value ? renew(card) : card)
      .map(card => card.model.value || !rest.length ? card : renew(card));
    for (const slot of rest) this.add(slot);
  }

  /** Clears the chosen cards away once they are played. `commandId` is the first card of an attack. */
  settle(commandId: number | null = null): void {
    const ability = commandId === null ? '' : this.find(commandId).model.value!.ability;
    const keepsMiracles = !removalActions.has(ability);
    const cards = [...this.cards.value];
    for (const [index, card] of [...cards].entries()) {
      if (!card.isChosen.value) continue;
      if (card.shown!.category === CategoryMiracles && keepsMiracles) {
        if (!card.used.value) {
          card.used.value = true;
          cards.splice(cards.indexOf(card), 1);
          cards.push(card);
        }
        card.isChosen.value = false;
        if (cards.length >= state.rules.maxItems) continue;
      } else {
        cards.splice(cards.indexOf(card), 1);
        // Discarded and sold cards leave no empty place behind.
        if (ability === 'discard' || ability === 'sell' && card.id !== commandId) continue;
      }
      const empty = new HandCard();
      empty.enterAt(card.place.value);
      cards.splice(index, 0, empty);
    }
    this.cards.value = cards;
  }

  /** Sorts by kind, or only moves empty places and used miracles to the end. */
  arrange(keepOrder = false): void {
    const rank = (card: HandCard, index: number): number => !card.model.value ? 100_000 + index
      : (card.used.value ? 200_000 : 0) + (keepOrder ? 0 : 100 * card.shown!.id) + index;
    const cards = this.cards.value.map((card, index) => ({card, rank: rank(card, index)})).sort((a, b) => a.rank - b.rank).map(({card}) => card);
    for (const [index, card] of cards.entries()) {
      card.place.value = card.used.value ? {from: 'end', index: cards.length - index} : {from: 'start', index};
    }
    this.cards.value = cards;
  }

  async wake(): Promise<void> {
    for (const card of this.cards.value) if (card.fake.value) {
      card.isWaking.value = true;
      await this.clock.wait(ms.normal);
      card.fake.value = null;
      card.isWaking.value = false;
    }
  }
}
