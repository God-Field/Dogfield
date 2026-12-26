import {Fit} from '../components/Fit';
import {TeamIcon, teamColors} from '../design/teams';
import {CurseBubble, GuardianBubble, ItemBubble} from '../cards/Bubble';
import {state, type Curse, type Guardian, type ItemDefinition, type StatValues, type Team} from '../platform';
import type {Fighter} from './fighters';

/** Whose name this is decides its colour. */
export const nameKind = (fighter: Fighter) => fighter.userId === null ? 'bot' : fighter.alias !== null ? 'alias' : 'person';

export function NameBadge({fighter}: {fighter: Fighter}) {
  return <div class="name-badge" style={teamColors(fighter.team)}>
    <TeamIcon team={fighter.team}/>
    <Fit data-kind={nameKind(fighter)}>{fighter.shownName}</Fit>
  </div>;
}

/** Numbers of more than two digits get smaller to keep their place. */
export const digits = (value: number) => ({'--digits': Math.min(1, 2.3 / String(value).length)});

/** HP, MP and CP in a team's colour, as used by Exchange. */
export function StatBar({team, values}: {team: Team; values: StatValues}) {
  return <div class="stat-bar" style={teamColors(team)}>
    {(['hp', 'mp', 'cp'] as const).map(stat => <span key={stat} class={`stat-bar-${stat}`}>
      <small>{state.translations.getGameText(stat)}</small><b style={digits(values[stat])}>{values[stat]}</b>
    </span>)}
  </div>;
}

export const explainItem = (item: ItemDefinition) => () => <ItemBubble item={item}/>;
export const explainCurse = (curse: Curse) => () => <CurseBubble curse={curse}/>;
export const explainGuardian = (guardian: Guardian) => () => <GuardianBubble guardian={guardian}/>;
