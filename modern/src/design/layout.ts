import {computed, signal} from '@preact/signals';

/**
 * The three arrangements of the original game. Every length inside a stage is
 * written in the original's design pixels; the stage is then zoomed to fit.
 * Changing a size here moves everything that depends on it.
 */
export const profiles = {
  /** A fixed box with thin bars that shrinks to fit the window. */
  desktop: {stageWidth: 1080, stageHeight: 660, bar: 30, margin: 8, maxScale: 1, handColumns: 9, handRows: 2},
  /** A phone held sideways, or a tablet: the same stage between two finger-sized bars. */
  landscape: {stageWidth: 1080, stageHeight: 660, bar: 56, margin: 0, maxScale: Infinity, handColumns: 9, handRows: 2},
  /** A phone held upright: a narrow stage that fills the width and may scroll. */
  portrait: {stageWidth: 660, stageHeight: 0, bar: 56, margin: 0, maxScale: Infinity, handColumns: 6, handRows: 2},
  /** The same on a phone, where height is scarce: one strip of buttons on the left, and stages that fill all the rest. */
  compact: {stageWidth: 1080, stageHeight: 540, bar: 56, margin: 0, maxScale: Infinity, handColumns: 9, handRows: 2},
} as const;

/** Sideways screens lower than this many screen pixels are phones and get the compact arrangement. */
const compactBelow = 500;
/**
 * The least room each page needs in the compact arrangement, in design pixels: [width, height].
 * Smaller numbers make a page larger. A stage grows beyond them to the shape of the screen.
 */
export const compactStages = {
  battle: [1080, 540],
  bible: [1080, 500],
  duel: [1080, 420],
  home: [1080, 460],
  lobby: [1080, 480],
  menu: [1080, 400],
  training: [1080, 540],
} as const;
export type CompactStage = keyof typeof compactStages;

export type Layout = Exclude<keyof typeof profiles, 'compact'>;

/** Touch devices and narrow windows use the phone arrangement. */
const touchQuery = matchMedia('(pointer: coarse), (max-width: 620px)');
const portraitQuery = matchMedia('(orientation: portrait)');

const readLayout = (): Layout => !touchQuery.matches ? 'desktop' : portraitQuery.matches ? 'portrait' : 'landscape';
export const layout = signal<Layout>(readLayout());
export const isTouch = computed(() => layout.value !== 'desktop');
/** Upright phones look like the Android app; everything else like the website. */
export const isUpright = computed(() => layout.value === 'portrait');
/** A sideways phone. Its layout is still `landscape`; this only changes the arrangement. */
export const isCompact = signal(false);
export const profile = computed(() => profiles[isCompact.value ? 'compact' : layout.value]);

/** Space for a page between the bars, in screen pixels. */
export const bodySize = signal({width: 0, height: 0});

/** The zoom of a page in the compact arrangement, and the size of its stage in design pixels. */
export function compactStage(name: CompactStage): {scale: number; width: number; height: number} {
  const {width, height} = bodySize.value, [leastWidth, leastHeight] = compactStages[name];
  const scale = Math.min(width / leastWidth, height / leastHeight) || 1;
  return {scale, width: Math.floor(width / scale), height: Math.floor(height / scale)};
}
/** Changes when fonts arrive, so that fitted text is measured again. */
export const fontEpoch = signal(0);

function applyLayout(): void {
  layout.value = readLayout();
  isCompact.value = layout.value === 'landscape' && window.innerHeight < compactBelow;
  const {stageWidth, stageHeight, bar, margin, maxScale, handColumns} = profile.value;
  const root = document.documentElement;
  root.dataset.layout = layout.value;
  root.toggleAttribute('data-compact', isCompact.value);
  const set = (name: string, value: string) => root.style.setProperty(name, value);
  set('--stage-width', `${stageWidth}px`);
  set('--stage-height', `${stageHeight}px`);
  set('--hand-columns', String(handColumns));
  set('--bar', `${bar}px`);
  set('--margin', `${margin}px`);
  // On desktop the bars are part of the picture, so the whole frame scales.
  const frame = layout.value === 'desktop' ? Math.min(maxScale,
    (window.innerWidth - 2 * margin) / stageWidth,
    (window.innerHeight - 2 * margin) / (stageHeight + 2 * bar)) : 1;
  set('--frame-scale', String(frame));
  // Chat messages are as large as the page behind them; the people sheet shrinks on narrow phones.
  set('--chat-scale', String(layout.value === 'portrait' ? window.innerWidth / stageWidth : 1));
  set('--sheet-scale', String(Math.min(1, window.innerWidth / 466)));
  // Only the chat composer follows the on-screen keyboard.
  const view = window.visualViewport;
  set('--visible-bottom', view?.scale === 1 ? `${view.offsetTop + view.height}px` : '100dvh');
}

export function watchLayout(): void {
  touchQuery.addEventListener('change', applyLayout);
  portraitQuery.addEventListener('change', applyLayout);
  window.addEventListener('resize', applyLayout);
  window.visualViewport?.addEventListener('resize', applyLayout);
  window.visualViewport?.addEventListener('scroll', applyLayout);
  document.fonts.addEventListener('loadingdone', () => fontEpoch.value++);
  applyLayout();
}
