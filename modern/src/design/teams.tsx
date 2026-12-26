import type {Team} from '../../../src/domain/enums';
import {icons} from '../platform';
import {Icon} from '../components/controls';

/** Each team has a shape and a pair of colours. The original has the first four. */
const shapes = [
  {svg: icons.TRIANGLE_ICON, turn: 0},
  {svg: icons.TRIANGLE_ICON, turn: 180},
  {svg: icons.SQUARE_ICON, turn: 45},
  {svg: icons.SQUARE_ICON, turn: 0},
  {svg: icons.PENTAGON_ICON, turn: 0},
  {svg: icons.HEXAGON_ICON, turn: 0},
  {svg: icons.STAR_ICON, turn: 0},
  {svg: icons.CROSS_ICON, turn: 0},
];

/** Custom properties for a team's background and line colour. The colours are in tokens.css. */
export const teamColors = (team: Team) => ({
  '--team-ground': `var(--team-${team.index}-ground)`,
  '--team-line': `var(--team-${team.index}-line)`,
});

export function TeamIcon({team, class: name = ''}: {team: Team; class?: string}) {
  const shape = team.index === 0 ? {svg: icons.CIRCLE_ICON, turn: 0} : shapes[(team.index - 1) % shapes.length];
  return <span class={`team-icon ${name}`} data-turn={shape.turn} style={{'--turn': `${shape.turn}deg`, ...teamColors(team)}}>
    <Icon svg={shape.svg}/>
  </span>;
}
