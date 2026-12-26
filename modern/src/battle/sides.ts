/** The two halves of the board. The attack starts on the left and may turn around. */
export type Side = 0 | 1;
export const LEFT: Side = 0;
export const RIGHT: Side = 1;
export const otherSide = (side: Side): Side => side === LEFT ? RIGHT : LEFT;
