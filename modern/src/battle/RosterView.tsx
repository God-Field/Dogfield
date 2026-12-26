import {signal} from '@preact/signals';
import type {ComponentChildren} from 'preact';
import {Button, Icon} from '../components/controls';
import {Fit} from '../components/Fit';
import {curseImage, guardianImage, itemImage} from '../design/artwork';
import {isCompact, layout} from '../design/layout';
import {TeamIcon, teamColors} from '../design/teams';
import {
  BASE_RATING, CurseDarkcloud, CurseDream, CurseFlash, CurseFog, icons, state, type Curse,
} from '../platform';
import type {Battle} from './battle';
import {compactBattle} from './compact';
import type {Fighter} from './fighters';
import {digits, explainCurse, explainGuardian, explainItem, nameKind} from './parts';
import {explains} from './preview';
import './roster.css';

/** What the rows show. Two buttons switch between them. */
export type RosterTable = 'stats' | 'miracles' | 'rating';
export const rosterTable = signal<RosterTable>('stats');
export const toggleTable = (table: RosterTable) => { rosterTable.value = rosterTable.value === table ? 'stats' : table; };

/** Every curse has its own place under the values. The stages of the disease share the first, and curses of mods lie before it. */
const cursePlaces: readonly Curse[] = [CurseFog, CurseFlash, CurseDream, CurseDarkcloud];
function placeOf(curse: Curse, {disease, curses}: Fighter): number {
  if (curse === disease) return 0;
  const added = curses.value.filter(other => other !== disease && !cursePlaces.includes(other)).sort((a, b) => a.index - b.index);
  return cursePlaces.indexOf(curse) + 1 || -1 - added.indexOf(curse);
}

export function NameRow({fighter, class: name = '', hasRealName = false, children}: {
  fighter: Fighter; class?: string; hasRealName?: boolean; children?: ComponentChildren;
}) {
  const isReplaced = fighter.isBot.value && !fighter.dead.value && fighter.userId !== null;
  return <div class={`fighter-name ${name}`}>
    <TeamIcon team={fighter.team}/>
    <Fit class={hasRealName ? 'fighter-name-text real' : 'fighter-name-text'} data-kind={hasRealName ? 'person' : nameKind(fighter)} data-replaced={isReplaced}>
      {hasRealName ? fighter.name : fighter.shownName}
    </Fit>
    {children}
  </div>;
}

export function StatRow({fighter}: {fighter: Fighter}) {
  const stats = fighter.stats.value, guardian = fighter.guardian.value;
  return <div class="fighter-status" data-fog={fighter.fog.value}>
    <NameRow fighter={fighter} class="wide">
      {(['hp', 'mp', 'cp'] as const).map(stat => <span key={stat} class="fighter-stat" data-stat={stat}>
        <small>{state.translations.getGameText(stat)}</small><b style={digits(stats[stat])}>{stats[stat]}</b>
      </span>)}
    </NameRow>
    {fighter.curses.value.map(curse => <img key={curse.key} class="fighter-curse" src={curseImage(curse, 'small')} alt=""
      style={{'--place': placeOf(curse, fighter)}} {...explains(explainCurse(curse))}/>)}
    {guardian && <img class="fighter-guardian" src={guardianImage(guardian, 'small')} alt="" {...explains(explainGuardian(guardian))}/>}
    {fighter.confusion.value > 0 && <i class="fighter-confused"/>}
  </div>;
}

export function MiracleRow({fighter}: {fighter: Fighter}) {
  const miracles = fighter.usedMiracles.value;
  return <>
    <NameRow fighter={fighter}/>
    <div class="fighter-miracles">
      {miracles.map((item, index) => <img key={index} src={itemImage(item)} alt="" {...explains(explainItem(item))}
        style={{'--share': miracles.length > 1 ? index / (miracles.length - 1) : 0, '--index': index}}/>)}
    </div>
  </>;
}

export function RatingRow({fighter}: {fighter: Fighter}) {
  const {rating, gain} = fighter.rating.value!;
  // The end of a duel tells who the other prophet really was.
  return <NameRow fighter={fighter} class="wide" hasRealName>
    <span class="fighter-rating">{BASE_RATING + rating}</span>
    <span class="fighter-gain" data-gain={Math.sign(gain)}>{gain > 0 ? `+${gain}` : gain === 0 ? `±${gain}` : gain}</span>
  </NameRow>;
}

export function FighterRow({battle, fighter}: {battle: Battle; fighter: Fighter}) {
  const table = rosterTable.value === 'rating' && !fighter.rating.value ? 'stats' : rosterTable.value;
  const canAim = table === 'stats' && battle.command.phase.value === 'attack' && !fighter.dead.value;
  return <div class="fighter" data-dead={fighter.dead.value} data-joining={fighter.isJoining.value} style={teamColors(fighter.team)}>
    {table === 'miracles' ? <MiracleRow fighter={fighter}/> : table === 'rating' ? <RatingRow fighter={fighter}/> : <>
      {fighter.isHidden && <i class="fighter-fog"/>}
      {fighter.fog.value !== 'closed' && <StatRow fighter={fighter}/>}
      {canAim && <Button class="fighter-aim" aria-label={fighter.shownName} sound={null} action={() => battle.command.aimAt(fighter)}/>}
    </>}
  </div>;
}

export function MiraclesButton() {
  return <Button class="miracles-button" aria-pressed={rosterTable.value === 'miracles'} action={() => toggleTable('miracles')}>
    <Icon svg={icons.MIRACLES_ICON}/><Fit>{state.translations.getGameText('usedMiracles')}</Fit>
  </Button>;
}

/** The rows of the wide layouts, in their own units, and the height they share. */
const line = {width: 390, height: 40}, stacked = {width: 270, height: 74}, listHeight = 360;
/** What the button under the rows needs on a sideways phone. */
const buttonRoom = 56;

/** How large the rows are, and the space around each. Up to nine keep their size, and more share the same height. On a sideways phone they follow the width. */
function rowsFor(count: number): {unit: number; gap: number; isStacked: boolean} {
  const {rosterWidth, height, isStacked} = isCompact.value ? compactBattle(count) : {rosterWidth: line.width, height: listHeight + buttonRoom, isStacked: false};
  const row = isStacked ? stacked : line, room = height - buttonRoom;
  const unit = Math.min(rosterWidth / row.width, room / (row.height * count));
  return {unit, gap: Math.max(0, Math.trunc((room - row.height * unit * count) / (count + 1))), isStacked};
}

export function RosterView({battle}: {battle: Battle}) {
  const {all} = battle.fighters;
  const isPortrait = layout.value === 'portrait';
  const {unit, gap, isStacked} = rowsFor(all.length);
  const row = (fighter: Fighter) => <FighterRow key={fighter.id} battle={battle} fighter={fighter}/>;
  const isDead = (fighter: Fighter) => fighter.dead.value;
  return <section class="roster" data-stacked={isStacked} style={isPortrait ? undefined : {'--shrink': unit, '--row-gap': `${gap}px`}}>
    {isPortrait ? <>
      <div class="fighters">{all.filter(fighter => !isDead(fighter)).map(row)}</div>
      <MiraclesButton/>
      <div class="fighters">{all.filter(isDead).map(row)}</div>
    </> : <>
      <div class="fighters">{all.map(row)}</div>
      <MiraclesButton/>
    </>}
  </section>;
}
