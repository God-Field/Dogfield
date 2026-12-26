import {computed, signal} from '@preact/signals';
import {
  asMap, CurseFlash, CurseFog, decodePlayerStatus, getFirebaseUserId, itemModel, roomAction, type GameState,
} from '../platform';
import {isRestoringRoom} from '../app/store';
import type {Room} from '../rooms/room';
import {Board} from './board';
import {Command} from './command';
import {Director} from './director';
import {Effects} from './effects';
import {Fighters, type Fighter} from './fighters';
import {Hand} from './hand';
import {LEFT} from './sides';
import {Clock, ms} from './timing';
import {TurnTimer} from './turn-timer';

/** Something that covers the page behind the battle, and the moments it appears or fades. */
export type Cover = 'off' | 'appearing' | 'on' | 'fading';

/**
 * A battle as this player sees it. Snapshots from the server come in, the director
 * plays their events one after another, and the drawing part follows the signals.
 */
export class Battle {
  readonly clock = new Clock();
  readonly fighters: Fighters;
  readonly board = new Board(this.clock);
  readonly hand = new Hand(this.clock);
  readonly effects = new Effects(this.clock);
  readonly timer: TurnTimer;
  readonly command = new Command(this);
  /** Hand, roster and counter appear with the first event. */
  readonly hasStarted = signal(false);
  /** Turns until everybody dies, as the counter in the top bar shows it. */
  readonly doomCount = signal(0);
  readonly doomLimit: number | null;
  /** What this player sees of the fog, and the darkness of the last judgment. */
  readonly fog = signal<Cover>('off');
  readonly darkness = signal<{state: Cover; duration: number}>({state: 'off', duration: 0});
  readonly isOver = signal(false);
  private readonly director = new Director(this);
  /** Snapshots whose events are still to be shown. */
  private readonly waiting: GameState[] = [];
  /** The last snapshot whose events are over. */
  readonly shown = signal<GameState | null>(null);
  private updateCount = 0;
  /** Events are being shown. The board belongs to them until they are over. */
  isPlaying = false;

  readonly isDoomed = computed(() => this.doomLimit !== null && this.doomCount.value >= this.doomLimit);
  /** Dark colours are used while the darkness can be seen. */
  readonly isDark = computed(() => this.isDoomed.value && this.fog.value !== 'on');

  constructor(private readonly room: Room, game: GameState) {
    this.fighters = new Fighters(game.players, getFirebaseUserId());
    this.timer = new TurnTimer(room.mode);
    this.doomLimit = game.tiebreakGF;
  }

  get self(): Fighter | null { return this.fighters.self; }
  get isLastJudgment(): boolean { return this.isDoomed.value; }
  /** Whether leaving now means giving up. */
  get canAbandon(): boolean { return !this.isOver.value && this.self !== null && !this.self.dead.value; }

  /** Whether the connection was gone for so long that `game` does not follow what this page has. */
  hasMissed({updateCount, events}: GameState): boolean {
    return updateCount !== this.updateCount && (updateCount !== this.updateCount + 1 || events.length === 0);
  }

  receive(game: GameState): void {
    if (game.updateCount < this.updateCount) return;
    // Whoever is not here yet joins during the events.
    for (const player of game.players) {
      const fighter = this.fighters.find(player.id);
      if (fighter) fighter.isBot.value = player.isBot;
    }
    if (game.updateCount === this.updateCount) return;
    if (game.isOver && this.room.mode.isQueue && this.room.mode.rated) {
      for (const {id, rating, ratingGain} of game.players) {
        const fighter = this.fighters.find(id);
        if (fighter) fighter.rating.value ??= {rating, gain: ratingGain};
      }
    }
    const isNext = game.updateCount === this.updateCount + 1 && game.events.length > 0;
    const isFirst = this.updateCount === 0;
    this.updateCount = game.updateCount;
    if (isRestoringRoom.value || !isNext) return this.load(game);
    // The first snapshot already has everybody who joins during its events.
    if (isFirst) for (const {action, data} of game.events) {
      if (action === 'join') this.fighters.remove(decodePlayerStatus(asMap(data.get('player'))).id);
    }
    void this.play(game);
  }

  private async play(game: GameState): Promise<void> {
    this.timer.stop();
    this.waiting.push(game);
    if (this.isPlaying) return;
    this.command.withdraw();
    this.isPlaying = true;
    try {
      for (let next = this.waiting.shift(); next; next = this.waiting.shift()) {
        for (const event of next.events) await this.director.play(event);
        this.shown.value = next;
      }
    } catch (error) {
      // The server still knows how the battle stands.
      console.error(error);
      return window.location.reload();
    }
    this.isPlaying = false;
    if (!this.isOver.value) this.startTurn();
  }

  /** Shows a battle that is already going on. */
  private load(game: GameState): void {
    const {board, fighters, self} = this;
    this.shown.value = game;
    this.doomCount.value = game.gf;
    if (this.isDoomed.value) this.darkness.value = {state: 'on', duration: 0};
    for (const player of game.players) fighters.get(player.id).load(player);
    this.hasStarted.value = true;
    if (self) {
      if (self.has(CurseFog) && !self.dead.value && !game.isOver) {
        this.fog.value = 'on';
        for (const enemy of fighters.enemiesOf(self)) enemy.fog.value = 'closed';
      }
      this.hand.load(game.players.find(player => player.id === self.id)!.items);
    }
    if (game.isOver) return this.end();
    board.clear();
    const {attack} = game;
    if (!attack) board.setBadge(LEFT, fighters.get(game.attackTurnPlayerId));
    else {
      board.load(attack, fighters.get(attack.playerId));
      if (attack.targetPlayerId > 0) {
        board.aimAt(fighters.get(attack.targetPlayerId));
        if (attack.buyingItemModelId > 0) {
          board.addCard(board.targetSide, null);
          board.addCard(board.targetSide, {model: itemModel(attack.buyingItemModelId)});
        }
      }
    }
    this.startTurn();
  }

  /** Waits for whoever has to decide now. */
  private startTurn(): void {
    const {board, self} = this;
    const attacker = board.fighterOn(board.attackSide)!, target = board.fighterOn(board.targetSide);
    const isOffer = board.cardsOn(board.targetSide).length > 0;
    const isDefense = target !== null && !isOffer;
    if (isDefense && target.has(CurseFlash) && !target.isHidden) board.flash.value = board.targetSide;
    const fighter = isDefense ? target : attacker;
    if (fighter !== self) {
      this.command.stop();
      if (self) this.timer.watch(fighter, self, () => void this.room.send(roomAction.kickUser));
      return;
    }
    this.timer.startOwnTurn(() => void this.room.forfeit());
    if (target && isOffer) {
      board.guardian.value = null;
      board.setCards(board.attackSide, []);
      this.command.start('purchase');
    } else this.command.start(isDefense ? 'defense' : 'attack');
  }
  /** The fog around this player closes or lifts, and with it all enemies. */
  async setFog(isFoggy: boolean): Promise<void> {
    const self = this.self!;
    if ((this.fog.value === 'on') === isFoggy) return;
    const enemies = this.fighters.enemiesOf(self);
    if (!enemies.length) return;
    for (const enemy of enemies) void this.hide(enemy, isFoggy);
    await this.fadeFog(isFoggy);
  }
  async fadeFog(isFoggy: boolean): Promise<void> {
    this.fog.value = isFoggy ? 'appearing' : 'fading';
    await this.clock.wait(ms.normal);
    this.fog.value = isFoggy ? 'on' : 'off';
  }
  async hide(fighter: Fighter, isHidden: boolean): Promise<void> {
    fighter.fog.value = isHidden ? 'closing' : 'opening';
    await this.clock.wait(ms.normal);
    fighter.fog.value = isHidden ? 'closed' : 'clear';
  }
  async darken(duration: number): Promise<void> {
    this.darkness.value = {state: 'appearing', duration};
    await this.clock.wait(duration);
    this.darkness.value = {state: 'on', duration};
  }

  end(): void {
    this.isOver.value = true;
    this.command.stop();
    this.board.ending.value = {winners: this.fighters.winners};
  }
  send(command: Map<string, unknown>): Promise<void> { return this.room.send(roomAction.submitCommand, {command}, true); }
  close(): void {
    this.timer.stop();
    this.clock.close();
  }
}
