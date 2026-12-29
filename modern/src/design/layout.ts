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
  /**
   * The same on a phone, where height is scarce: one strip of buttons on the left, and stages that fill all the rest.
   * They need at least this much room, and grow beyond it to the shape of the screen. So everything has the same scale.
   */
  compact: {stageWidth: 1080, stageHeight: 540, bar: 56, margin: 0, maxScale: Infinity, handColumns: 9, handRows: 2},
} as const;

/** Sideways screens lower than this many screen pixels are phones and get the compact arrangement. */
const compactBelow = 500;

export type Layout = Exclude<keyof typeof profiles, 'compact'>;

/** Touch devices and narrow windows use the phone arrangement. */
const touchQuery = matchMedia('(pointer: coarse), (max-width: 620px)');
const portraitQuery = matchMedia('(orientation: portrait)');

const readLayout = (): Layout => !touchQuery.matches ? 'desktop' : portraitQuery.matches ? 'portrait' : 'landscape';
export const layout = signal<Layout>(readLayout());
export const isTouch = computed(() => layout.value !== 'desktop');
/** A sideways phone. Its layout is still `landscape`; this only changes the arrangement. */
export const isCompact = signal(false);
export const profile = computed(() => profiles[isCompact.value ? 'compact' : layout.value]);

/** Space for a page between the bars, in screen pixels. */
export const bodySize = signal({width: 0, height: 0});

/** The zoom of a page in the compact arrangement, and the size of its stage in design pixels. */
export function compactStage(): {scale: number; width: number; height: number} {
  const {width, height} = bodySize.value, {stageWidth, stageHeight} = profiles.compact;
  const scale = Math.min(width / stageWidth, height / stageHeight) || 1;
  return {scale, width: Math.floor(width / scale), height: Math.floor(height / scale)};
}
/** Changes when fonts arrive, so that fitted text is measured again. */
export const fontEpoch = signal(0);

const applied = new Map<string, string>();
/** Writes a variable of the page only when it changes. */
function set(name: string, value: string): void {
  if (applied.get(name) === value) return;
  applied.set(name, value);
  document.documentElement.style.setProperty(name, value);
}

function applyLayout(): void {
  // Read before anything is written, or the browser would have to lay out the page in between.
  const {innerWidth, innerHeight, visualViewport: view} = window;
  const visibleBottom = view?.scale === 1 ? `${view.offsetTop + view.height}px` : '100dvh';
  layout.value = readLayout();
  isCompact.value = layout.value === 'landscape' && innerHeight < compactBelow;
  const {stageWidth, stageHeight, bar, margin, maxScale, handColumns} = profile.value;
  const root = document.documentElement;
  if (root.dataset.layout !== layout.value) root.dataset.layout = layout.value;
  root.toggleAttribute('data-compact', isCompact.value);
  set('--stage-width', `${stageWidth}px`);
  set('--stage-height', `${stageHeight}px`);
  set('--hand-columns', String(handColumns));
  set('--bar', `${bar}px`);
  set('--margin', `${margin}px`);
  // On desktop the bars are part of the picture, so the whole frame scales.
  const frame = layout.value === 'desktop' ? Math.min(maxScale, (innerWidth - 2 * margin) / stageWidth, (innerHeight - 2 * margin) / (stageHeight + 2 * bar)) : 1;
  set('--frame-scale', String(frame));
  // Chat messages are as large as the page behind them; the people sheet shrinks on narrow phones.
  set('--chat-scale', String(layout.value === 'portrait' ? innerWidth / stageWidth : 1));
  set('--sheet-scale', String(Math.min(1, innerWidth / 466)));
  // Only the chat composer follows the on-screen keyboard.
  set('--visible-bottom', visibleBottom);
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
