import {signal} from '@preact/signals';
import {applyMuteSetting, initializeVolumeControls, state} from '../platform';

/** What the player hears; zero while muted. The last audible level is kept for unmuting. */
export const volume = signal(0);
export const lastVolume = (): number => state.volume;

export function loadVolume(): void {
  initializeVolumeControls();
  volume.value = state.isMuted ? 0 : state.volume;
}
export function setVolume(next: number): void {
  if (next === volume.value) return;
  state.isMuted = next === 0;
  if (next > 0) state.volume = next;
  applyMuteSetting();
  volume.value = next;
}
