import {useEffect, useState} from 'preact/hooks';
import {closeDialog, handleBack, openDialog} from '../app/navigation';
import {bibleOpen} from '../app/store';
import {Button} from '../components/controls';
import {Fit} from '../components/Fit';
import {Stage} from '../components/Stage';
import {screenImage} from '../design/artwork';
import {isCompact, isTouch} from '../design/layout';
import {roomAction, state} from '../platform';
import type {Room} from '../rooms/room';
import type {Battle} from './battle';
import {BoardView} from './BoardView';
import {CommandView} from './CommandViews';
import {compactVars} from './compact';
import {EffectsView} from './EffectsView';
import {HandView, TradeCard} from './HandView';
import {preview} from './preview';
import {rosterTable, RosterView, toggleTable} from './RosterView';
import {isHidden, paced} from './timing';
import type {Gauge as TurnGauge} from './turn-timer';
import './battle.css';

function openAbandonDialog(room: Room): void {
  const label = state.translations.getGameText('abandon');
  openDialog({label, content: () => <section class="abandon-dialog" role="dialog" aria-label={label}>
    <Button class="framed" action={() => {
      closeDialog();
      return room.leave();
    }}><Fit>{label}</Fit></Button>
  </section>});
}

function GaugeBar({gauge: {startedAt, total, isAlarming}}: {gauge: TurnGauge}) {
  const [spent] = useState(() => Date.now() - startedAt);
  return <i data-alarm={isAlarming && total !== null} style={total === null ? undefined : {animation: `drain ${total}ms linear ${-spent}ms forwards`}}/>;
}
/** The bar of a hidden tab only begins to move when it is seen, so it is drawn again at that moment. */
export function Gauge({battle}: {battle: Battle}) {
  const gauge = battle.timer.gauge.value;
  return <div class="gauge">{gauge && <GaugeBar key={`${gauge.key} ${isHidden.value}`} gauge={gauge}/>}</div>;
}

/** What comes after the battle: the new ratings, or another round. */
export function ResultAction({room, battle}: {room: Room; battle: Battle}) {
  if (!battle.isOver.value) return null;
  if (room.mode.isQueue) return room.mode.rated && <Button class="rating-button" aria-pressed={rosterTable.value === 'rating'} action={() => toggleTable('rating')}>
    <Fit>{state.translations.getDuelText('rating')}</Fit>
  </Button>;
  if (!room.isOwner) return null;
  return <Button class="main-action reset-button" action={() => room.send(roomAction.resetGame)}><Fit>{state.translations.getGameText('resetGame')}</Fit></Button>;
}

/** Pictures behind the whole page: darkness at the end of time, and fog above it. */
export function BattleBackdrops({battle}: {battle: Battle}) {
  const darkness = battle.darkness.value, fog = battle.fog.value;
  return <>
    {darkness.state !== 'off' && <div class="backdrop" data-darkness={darkness.state}
      style={{backgroundImage: `url(${screenImage('tiebreak')})`, animationDuration: `${paced(darkness.duration)}ms`}}/>}
    {fog !== 'off' && <div class="backdrop" data-fog={fog} style={{backgroundImage: `url(${screenImage('fog')})`}}/>}
  </>;
}

/** Turns until everybody dies, in the top bar. */
export function DoomCounter({battle}: {battle: Battle}) {
  if (!battle.hasStarted.value || bibleOpen.value) return null;
  const {doomLimit: limit, doomCount: {value: count}} = battle;
  return <div class="doom-counter" data-limited={limit !== null} data-dark={battle.isDoomed.value}>
    G.F.<span>{count}{limit !== null && <small>{` /${limit}`}</small>}</span>
  </div>;
}

export function BattlePage({room, battle}: {room: Room; battle: Battle}) {
  useEffect(() => {
    rosterTable.value = 'stats';
    preview.value = null;
    return handleBack(() => {
      if (battle.canAbandon) openAbandonDialog(room);
      else void room.leave();
      return true;
    });
  }, [battle]);
  const isOver = battle.isOver.value;
  useEffect(() => { if (isOver && isTouch.value) preview.value = null; }, [isOver]);
  return <Stage class="battle" page="battle" vars={isCompact.value ? compactVars(battle.fighters.all.length) : undefined}>
    <div class="battle-arena">
      <BoardView battle={battle}/>
      <EffectsView battle={battle}/>
      <Gauge battle={battle}/>
      <CommandView battle={battle}/>
      <ResultAction room={room} battle={battle}/>
    </div>
    {battle.hasStarted.value && <div class="battle-lower">
      <HandView battle={battle}/>
      <RosterView battle={battle}/>
    </div>}
    <TradeCard battle={battle}/>
    {preview.value && <div class="battle-preview">{preview.value}</div>}
  </Stage>;
}
