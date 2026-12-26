import {effect, signal} from '@preact/signals';
import {isTouch} from '../design/layout';
import {state} from '../platform';

/** How long the parts of a battle take, in milliseconds. */
export const ms = {fast: 250, normal: 500, slow: 750, long: 1000, display: 1500, message: 2000, death: 2500} as const;

/** How long that takes in this room, where mods can shorten it. */
export const paced = (duration: number): number => duration * state.rules.animationPercent / 100;
/** The same table for style sheets, from `--fast` to `--death`. */
effect(() => {
  for (const [name, duration] of Object.entries(ms)) document.documentElement.style.setProperty(`--${name}`, `${paced(duration)}ms`);
});

/** The phone version of the original holds a few pictures longer than the desktop version. */
export const holds = {
  get outcome() { return isTouch.value ? ms.slow : ms.normal; },
  get text() { return isTouch.value ? ms.long : ms.slow; },
  get death() { return isTouch.value ? 0 : ms.normal; },
};

export const isHidden = signal(document.hidden);
document.addEventListener('visibilitychange', () => { isHidden.value = document.hidden; });

/** Browsers stop the animations of a hidden tab and slow down its timers, but not those of a worker. */
const timers = new Worker(URL.createObjectURL(new Blob(['onmessage = ({data: [id, duration]}) => setTimeout(() => postMessage(id), duration)'])));
const waits = new Map<number, () => void>();
timers.onmessage = ({data: id}) => { waits.get(id)?.(); waits.delete(id); };
let lastWait = 0;

/** Waits like an animation does, so that sounds and pictures share one clock. In a hidden tab the time goes on. */
export function wait(duration: number): Promise<unknown> {
  const animation = document.body.animate([], {duration}), wasHidden = document.hidden;
  waits.set(++lastWait, () => { if ((wasHidden || document.hidden) && animation.playbackRate > 0) animation.finish(); });
  timers.postMessage([lastWait, duration]);
  return animation.finished;
}

/** The time of a battle. A closed battle never continues. */
export class Clock {
  private isClosed = false;
  wait(duration: number): Promise<void> {
    return new Promise(resolve => {
      void wait(paced(duration)).then(() => { if (!this.isClosed) resolve(); }, () => {});
    });
  }
  close(): void { this.isClosed = true; }
}
