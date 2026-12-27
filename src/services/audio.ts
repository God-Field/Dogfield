import {getSettings} from '../app/settings';
import {state} from '../app/state';

export const maxVolume = 100;
export const volumeStep = 10;
export const volumeSteps = maxVolume / volumeStep;
const defaultVolume = 50;

export const sounds = {
  addCurse: 'add-curse',
  addItem: 'add-item',
  alert: 'alert',
  atkBy2xMp: 'atk-by-2x-mp',
  attackByGuardian: 'attack-by-guardian',
  attackDyingly: 'attack-dyingly',
  attractDanger: 'attract-danger',
  block: 'block',
  boostCp: 'boost-cp',
  boostHp: 'boost-hp',
  boostMp: 'boost-mp',
  bounce: 'bounce',
  buy: 'buy',
  cancelEntry: 'cancel-entry',
  cancelItem: 'cancel-item',
  click: 'click',
  command: 'command',
  confusion: 'confusion',
  counterAttack: 'counter-attack',
  darkcloud: 'darkcloud',
  dealDamage: 'deal-damage',
  dealDarkDamage: 'deal-dark-damage',
  devilToBoostSomething: 'devil-to-boost-something',
  devilToDealDamage1: 'devil-to-deal-damage-1',
  devilToDealDamage2: 'devil-to-deal-damage-2',
  devilToDealDamage3: 'devil-to-deal-damage-3',
  devilToRemoveSomething: 'devil-to-remove-something',
  die: 'die',
  disease: 'disease',
  drawGame: 'draw-game',
  dream: 'dream',
  exchange: 'exchange',
  fog: 'fog',
  gift: 'gift',
  hit: 'hit',
  increase: 'increase',
  makeEntry: 'make-entry',
  miss: 'miss',
  moveCp: 'move-cp',
  phenomenon: 'phenomenon',
  poor: 'poor',
  pray: 'pray',
  redraw: 'redraw',
  reference: 'reference',
  reflect: 'reflect',
  removeCurses: 'remove-curses',
  removeGuardian: 'remove-guardian',
  removeItems: 'remove-items',
  revive: 'revive',
  sacrifice: 'sacrifice',
  safe: 'safe',
  selectItem: 'select-item',
  selfCurse: 'self-curse',
  setGuardian: 'set-guardian',
  showRemovedItem: 'show-removed-item',
  shuffleTeams: 'shuffle-teams',
  startGame: 'start-game',
  startTurn: 'start-turn',
  targetPlayer: 'target-player',
  tiebreak: 'tiebreak',
  timeGaugeAlarm: 'time-gauge-alarm',
  turnPlayer: 'turn-player',
  upgradeDisease: 'upgrade-disease',
  upgradeHeaven: 'upgrade-heaven',
  useNoItems: 'use-no-items',
  winGame: 'win-game',
} as const;
export type SoundName = typeof sounds[keyof typeof sounds];

const soundNames: SoundName[] = Object.values(sounds);
export function initializeVolumeControls(): void {
  if (state.audioElements.size !== 0) return;
  const settings = getSettings();
  state.isMuted = settings.isMuted;
  state.volume = settings.volume ?? defaultVolume;
  preloadSound(sounds.click);
}
export function applyMuteSetting(): void {
  const settings = getSettings();
  settings.isMuted = state.isMuted;
  settings.volume = state.volume === defaultVolume ? null : state.volume;
  settings.saveSettings();
}
/** Where a sound comes from. Mods can have others. */
let sourceOf = (name: string): string => `/audio/${name}.mp3`;
export const setSoundSource = (change: (original: typeof sourceOf) => typeof sourceOf): void => { sourceOf = change(sourceOf); };
export function createAudioElement(name: string): HTMLAudioElement {
  const audio = document.createElement('audio');
  audio.src = sourceOf(name);
  return audio;
}
export function playSound(name: string): void {
  if (typeof document === 'undefined' || state.isMuted || !state.audioElements.has(name)) return;
  const audio = createAudioElement(name);
  audio.volume = state.volume / maxVolume;
  void audio.play();
}
export function preloadSound(name: string): void {
  if (typeof document === 'undefined' || state.audioElements.has(name)) return;
  state.audioElements.add(name);
  const audio = createAudioElement(name);
  audio.preload = 'auto';
  audio.load();
}
export function preloadAllSounds(): void { for (const name of soundNames) preloadSound(name); }
