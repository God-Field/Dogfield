import {signal} from '@preact/signals';
import {GameModeTraining, playSound, sounds, state, type GameMode} from '../platform';
import type {Fighter} from './fighters';
import {wait} from './timing';

/** How long a turn lasts. The gauge warns for the last third. Training has no limit. */
const limitOf = (mode: GameMode) => mode.index === GameModeTraining.index ? null
  : {total: state.rules.turnSeconds * 1000, alarm: Math.round(state.rules.turnSeconds * 2 / 3) * 1000};
/** How long after the end of a turn a player reports someone who does not answer. */
const graceMs = 3000, wakingGraceMs = 9000;
/** Players take turns to report, so that not everyone does it at once. */
const reportStepMs = 2000;

/** The gauge under the board. `total` is null for a turn without a limit. */
export interface Gauge {key: number; startedAt: number; total: number | null; isAlarming: boolean}

export class TurnTimer {
  readonly gauge = signal<Gauge | null>(null);
  /** Prophets who just woke from a dream, and need more time because their hand is still changing. */
  readonly waking = new Set<Fighter>();
  private run = 0;

  constructor(private readonly mode: GameMode) {}

  startOwnTurn(leave: () => void): void {
    const run = ++this.run;
    const limit = limitOf(this.mode);
    playSound(sounds.startTurn);
    this.gauge.value = {key: run, startedAt: Date.now(), total: limit?.total ?? null, isAlarming: !limit};
    if (!limit) return;
    void (async () => {
      await wait(limit.alarm);
      if (run !== this.run) return;
      playSound(sounds.timeGaugeAlarm);
      this.gauge.value = {...this.gauge.value!, isAlarming: true};
      await wait(limit.total - limit.alarm);
      if (run === this.run) leave();
    })();
  }
  /** Watches over somebody else's turn. */
  watch(fighter: Fighter, self: Fighter, report: () => void): void {
    const limit = limitOf(this.mode);
    if (!limit) return;
    const run = ++this.run;
    const turn = this.mode.isQueue ? 0 : self.id - 1;
    void wait(limit.total + (this.waking.has(fighter) ? wakingGraceMs : graceMs) + turn * reportStepMs)
      .then(() => { if (run === this.run) report(); });
  }
  stop(): void {
    this.run++;
    this.waking.clear();
    this.gauge.value = null;
  }
}
