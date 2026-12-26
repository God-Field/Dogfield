import {signal} from '@preact/signals';
import type {ComponentChildren} from 'preact';
import {
  CurseHeaven, playSound, sounds, type Curse, type Guardian, type ItemDefinition, type StatValues, type Team,
} from '../platform';
import type {Side} from './sides';
import {holds, ms, type Clock} from './timing';

export type Outcome = 'hit' | 'miss' | 'darkcloud';
export type Word = 'pray' | 'bounce' | 'reflect' | 'block' | 'safe' | 'poor';

/** A picture that plays over the board. The drawing part decides what it looks like. */
export type Effect =
  | {kind: 'outcome'; outcome: Outcome}
  | {kind: 'word'; word: Word; side: Side}
  | {kind: 'damage'; amount: number; isDark: boolean; side: Side}
  | {kind: 'stat'; stat: 'hp' | 'mp' | 'cp'; amount: number; side: Side}
  | {kind: 'exchange'; team: Team; before: StatValues; after: StatValues; step: number}
  | {kind: 'purchase'; isBought: boolean; side: Side}
  | {kind: 'coins'; amount: number; from: Side; to: Side; hasItem: boolean}
  | {kind: 'item'; model: ItemDefinition; from: Side; to: Side; isAlone: boolean}
  | {kind: 'removal'; models: readonly (ItemDefinition | null)[]; isOffering: boolean; side: Side}
  | {kind: 'curse'; curse: Curse; side: Side}
  | {kind: 'disease'; curse: Curse; side: Side}
  | {kind: 'disease-worse'; before: Curse; after: Curse; isMoving: boolean; side: Side}
  | {kind: 'heaven'; curse: Curse; isOpen: boolean; side: Side}
  | {kind: 'curses-removed'; curses: readonly Curse[]; side: Side}
  | {kind: 'guardian'; guardian: Guardian; move: 'arrives' | 'attacks' | 'leaves'; side: Side}
  | {kind: 'confusion'}
  | {kind: 'redraw'; side: Side}
  | {kind: 'death'; side: Side}
  | {kind: 'picture'; content: ComponentChildren};

export interface PlayingEffect {key: number; effect: Effect}

let count = 0;

/** Plays the pictures and their sounds. Every method ends when its picture is gone. */
export class Effects {
  readonly playing = signal<readonly PlayingEffect[]>([]);
  constructor(private readonly clock: Clock) {}

  outcome(outcome: Outcome) {
    playSound(sounds[outcome]);
    return this.show({kind: 'outcome', outcome}, ms.fast + holds.outcome);
  }
  word(word: Word, side: Side) {
    playSound(sounds[word]);
    return this.show({kind: 'word', word, side}, ms.fast + holds.text);
  }
  damage(amount: number, side: Side) {
    playSound(sounds.dealDamage);
    return this.show({kind: 'damage', amount, isDark: false, side}, damageMs.fall + damageMs.hold);
  }
  darkDamage(amount: number, side: Side) {
    playSound(sounds.dealDarkDamage);
    return this.show({kind: 'damage', amount, isDark: true, side}, darkDamageMs.fall + darkDamageMs.hold);
  }
  stat(stat: 'hp' | 'mp' | 'cp', amount: number, side: Side) {
    playSound({hp: sounds.boostHp, mp: sounds.boostMp, cp: sounds.boostCp}[stat]);
    return this.show({kind: 'stat', stat, amount, side}, ms.long);
  }
  async exchange(team: Team, before: StatValues, after: StatValues) {
    const key = this.add({kind: 'exchange', team, before, after, step: 1});
    playSound(sounds.exchange);
    for (const step of [2, 3]) {
      await this.clock.wait(ms.normal);
      playSound(sounds.exchange);
      this.change(key, {kind: 'exchange', team, before, after, step});
    }
    await this.clock.wait(ms.display);
    this.remove(key);
  }
  purchase(isBought: boolean, side: Side) {
    playSound(sounds.buy);
    return this.show({kind: 'purchase', isBought, side}, isBought ? ms.normal : ms.long);
  }
  /** An item goes one way and its price the other. */
  sale(model: ItemDefinition, itemFrom: Side, itemTo: Side, isItemAlone = false) {
    void this.item(model, itemFrom, itemTo, isItemAlone);
    return this.coins(model.price, itemTo, itemFrom, !isItemAlone);
  }
  async coins(amount: number, from: Side, to: Side, hasItem = false) {
    const key = amount > 0 ? this.add({kind: 'coins', amount, from, to, hasItem}) : null;
    await this.clock.wait(ms.slow);
    playSound(sounds.moveCp);
    await this.clock.wait(ms.long);
    if (key !== null) this.remove(key);
  }
  item(model: ItemDefinition, from: Side, to: Side, isAlone: boolean) {
    return this.show({kind: 'item', model, from, to, isAlone}, ms.slow + ms.long);
  }
  removal(models: readonly (ItemDefinition | null)[], side: Side, isOffering = false) {
    playSound(isOffering ? sounds.sacrifice : sounds.removeItems);
    return this.show({kind: 'removal', models, isOffering, side}, 2 * ms.normal);
  }
  curse(curse: Curse, side: Side) {
    playSound(sounds.addCurse);
    return this.show({kind: 'curse', curse, side}, ms.normal + ms.fast + ms.long);
  }
  disease(curse: Curse, side: Side) {
    playSound(sounds.disease);
    return this.show({kind: 'disease', curse, side}, ms.slow);
  }
  async diseaseWorse(before: Curse, after: Curse, isNatural: boolean, side: Side) {
    const key = this.add({kind: 'disease-worse', before, after, isMoving: false, side});
    if (!isNatural) await this.clock.wait(ms.normal);
    playSound(sounds.upgradeDisease);
    this.change(key, {kind: 'disease-worse', before, after, isMoving: true, side});
    await this.clock.wait(ms.normal + ms.long);
    this.remove(key);
  }
  async heaven(isNatural: boolean, side: Side, cause: Curse | null = null) {
    const curse = cause ?? CurseHeaven;
    const key = this.add({kind: 'heaven', curse, isOpen: false, side});
    if (!isNatural) await this.clock.wait(ms.normal);
    playSound(sounds.upgradeHeaven);
    this.change(key, {kind: 'heaven', curse, isOpen: true, side});
    await this.clock.wait(2 * ms.slow);
    this.remove(key);
  }
  cursesRemoved(curses: readonly Curse[], side: Side) {
    playSound(sounds.removeCurses);
    return this.show({kind: 'curses-removed', curses, side}, curses.length * ms.normal + ms.display);
  }
  guardian(move: 'arrives' | 'attacks' | 'leaves', guardian: Guardian, side: Side) {
    playSound({arrives: sounds.setGuardian, attacks: sounds.attackByGuardian, leaves: sounds.removeGuardian}[move]);
    const duration = {arrives: ms.message + ms.long, attacks: ms.normal, leaves: ms.long + ms.normal}[move];
    return this.show({kind: 'guardian', guardian, move, side}, duration);
  }
  confusion() {
    playSound(sounds.confusion);
    return this.show({kind: 'confusion'}, 4 * ms.fast);
  }
  redraw(side: Side) {
    playSound(sounds.redraw);
    return this.show({kind: 'redraw', side}, 2 * ms.long);
  }
  death(side: Side) {
    playSound(sounds.die);
    return this.show({kind: 'death', side}, ms.death + holds.death);
  }

  /** A picture of a mod, for this many milliseconds. */
  picture(content: ComponentChildren, duration: number) { return this.show({kind: 'picture', content}, duration); }

  private async show(effect: Effect, duration: number): Promise<void> {
    const key = this.add(effect);
    await this.clock.wait(duration);
    this.remove(key);
  }
  private add(effect: Effect): number {
    this.playing.value = [...this.playing.value, {key: ++count, effect}];
    return count;
  }
  private change(key: number, effect: Effect): void {
    this.playing.value = this.playing.value.map(entry => entry.key === key ? {key, effect} : entry);
  }
  private remove(key: number): void { this.playing.value = this.playing.value.filter(entry => entry.key !== key); }
}

export const damageMs = {fall: 150, hold: 850};
export const darkDamageMs = {fall: 500, hold: 1250};
