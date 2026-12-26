import {compactStage} from '../design/layout';
import {ITEM_SLOTS_PER_ROW} from '../platform';

/** The arena in its own size, in design pixels: both sides of the board and the gauge under them. */
const arena = {left: 10, width: 670, height: 424};
/** The way from one card to the next. */
const cell = {width: 83, height: 107};
const card = 80, rows = 2, margin = 10, gap = 8;
/** The least width of the roster, with everything of a prophet in one line, and with the values under the name. */
const leastRoster = {line: 350, stacked: 250};
/** The most, for cards of 80 pixels. Wider rows would be giants beside the cards, so what is left becomes space around the parts. */
const mostRoster = {line: 490, stacked: 340};
/** With more prophets the rows get too low for two lines. */
const mostStacked = 9;

/**
 * A battle on a sideways phone. The hand always has two rows of nine cards. The arena above it is
 * as wide as eight of them, and the Discard card lies in the corner that stays free. The roster has
 * the full height beside them. All of it follows from the size of the cards, which are as large as
 * the screen allows. Where the width would keep them from filling the height, the rows of the roster
 * become narrow and high. Positions are in design pixels of the stage.
 */
export function compactBattle(prophets: number) {
  const {width, height} = compactStage();
  // How large the arena is when the cards are zoomed by `scale`.
  const zoomFor = (scale: number) => ((ITEM_SLOTS_PER_ROW - 1) * cell.width * scale - gap) / arena.width;
  const heightOf = (scale: number) => arena.height * zoomFor(scale) + gap + rows * cell.height * scale;
  // The height grows evenly with the scale, so two values tell where it reaches the edge.
  const byHeight = (height - heightOf(0)) / (heightOf(1) - heightOf(0));
  const besides = (roster: number) => (width - 2 * margin - roster) / (ITEM_SLOTS_PER_ROW * cell.width);
  const isStacked = besides(leastRoster.line) < byHeight && prophets <= mostStacked;
  const scale = Math.min(byHeight, besides(isStacked ? leastRoster.stacked : leastRoster.line)), zoom = zoomFor(scale), arenaBottom = arena.height * zoom;
  const handWidth = ITEM_SLOTS_PER_ROW * cell.width * scale, room = width - 2 * margin - handWidth;
  const rosterWidth = Math.min(room, (isStacked ? mostRoster.stacked : mostRoster.line) * scale), space = (room - rosterWidth) / 3, handLeft = margin + space;
  return {
    cardZoom: scale,
    arenaZoom: zoom,
    arenaLeft: handLeft - arena.left * zoom,
    handLeft,
    handTop: arenaBottom + gap,
    discardLeft: handLeft + (ITEM_SLOTS_PER_ROW - 1) * cell.width * scale,
    discardTop: arenaBottom - card * scale,
    rosterLeft: handLeft + handWidth + space + margin,
    rosterWidth,
    height,
    isStacked,
  };
}

/** The same for the styles. */
export function compactVars(prophets: number): Record<string, string | number> {
  const {cardZoom, arenaZoom, arenaLeft, handLeft, handTop, discardLeft, discardTop, rosterLeft, rosterWidth} = compactBattle(prophets);
  return {
    '--card-zoom': cardZoom, '--arena-zoom': arenaZoom, '--arena-left': `${arenaLeft}px`, '--hand-left': `${handLeft}px`, '--hand-top': `${handTop}px`,
    '--discard-left': `${discardLeft}px`, '--discard-top': `${discardTop}px`, '--roster-left': `${rosterLeft}px`, '--roster-width': `${rosterWidth}px`,
  };
}
