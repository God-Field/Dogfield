import { screen } from './theme';

export const mobileBarHeight = 56;
export const mobileViewportQuery = '(pointer: coarse), (max-width: 620px)';

export function useMobileLayout(): boolean {
  return matchMedia(mobileViewportQuery).matches;
}

// iOS Safari can refresh even with overscroll-behavior-y: none on the root.
// Cancel only downward pulls that no scrollable panel can consume.
export function preventPullToRefreshOnIOS(): void {
  if (!CSS.supports('-webkit-touch-callout', 'none')) return;
  let start: Touch | undefined;
  document.addEventListener('touchstart', event => {
    start = event.touches.length === 1 ? event.touches[0] : undefined;
  }, {passive: true});
  document.addEventListener('touchmove', event => {
    if (!start || !event.cancelable || event.touches.length !== 1 || window.visualViewport?.scale !== 1) return;
    const touch = event.touches[0];
    if (touch.clientY - start.clientY <= Math.abs(touch.clientX - start.clientX)) return;
    for (const element of event.composedPath()) {
      if (element instanceof HTMLElement && element.scrollTop > 0 &&
          ['auto', 'scroll'].includes(getComputedStyle(element).overflowY)) return;
    }
    event.preventDefault();
  }, {passive: false});
}

export function usePortraitBattle(): boolean {
  return useMobileLayout() && matchMedia('(orientation: portrait)').matches;
}

// Fill the width in portrait and fit the entire stage in landscape.
export function mobileStageScale(width: number, height: number, landscape: boolean, maximum = Infinity) {
  return landscape ? Math.min(maximum, width / screen.width, height / screen.height) : width / screen.contentWidth;
}

// Both hand grids use the same 80 × 105 tile at different scales.
function handTile(scale: number) {
  return {
    itemWidth: 80 * scale, itemTileHeight: 105 * scale,
    itemLabelTop: 79 * scale, itemLabelHeight: 26 * scale,
  };
}

const gaugeTop = 420;
const gauge = {top: gaugeTop, width: screen.contentWidth};
const itemPanelInset = 10;
const itemPanelHeight = 278.5;
const itemPanelGap = 20;
export const portraitBattle = {
  ...handTile(1.25),
  itemColumns: 6, itemColumnGap: 8, itemRowGap: 8,
  boardHeight: 440, boardLeft: 0,
  gauge: {...gauge, left: 0, height: 10},
  tradeControl: {left: 551, top: 310},
  itemPanel: {left: itemPanelInset, top: 0, width: screen.contentWidth - 2 * itemPanelInset, height: itemPanelHeight},
  itemPanelGap,
  roster: {left: 0, top: itemPanelHeight + itemPanelGap, width: screen.contentWidth, height: null},
  rosterBottomGap: 100,
  rosterRowWidth: 510, rosterRowHeight: 60, rosterLeft: 50, rosterRowStep: 65,
  miraclesHeight: 60, miraclesLeft: 200,
} as const;

const wideRoster = {height: 400, left: screen.battleWidth, top: null, width: 390};

/** Landscape Battle layout and the shared hand-grid metrics. */
export const landscapeBattle = {
  ...handTile(1),
  itemColumnGap: 3, itemRowGap: 2,
  boardHeight: gaugeTop, boardLeft: 10,
  gauge: {...gauge, left: 10, height: 15},
  tradeControl: {left: 674, top: 363},
  itemPanel: {left: itemPanelInset, top: 445, width: 744, height: 215},
  roster: wideRoster,
} as const;

export const desktopBattle = {
  boardHeight: screen.battleHeight,
  gauge: {...gauge, left: null, height: 20},
  itemPanel: {height: 292, left: itemPanelInset, top: 367, width: 736},
  roster: wideRoster,
} as const;

export function mobileBattleLayout(portrait: boolean) {
  return portrait ? portraitBattle : landscapeBattle;
}

// Rating and Finish Battle share a position relative to the left edge of the board.
export function mobileResultActionPosition(portrait: boolean) {
  return {left: 80 + mobileBattleLayout(portrait).boardLeft, top: 330};
}
