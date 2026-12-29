import {signal} from '@preact/signals';
import {getSettings, roomAction, state} from '../platform';
import {Button} from '../components/controls';
import {Fit} from '../components/Fit';
import {Stage} from '../components/Stage';
import {closeDialog, openDialog} from '../app/navigation';
import {RoomButtons} from './RoomButtons';
import type {Room} from './room';
import {TiebreakButton} from './Tiebreak';
import './training.css';

/** Choices live in the saved settings; this makes the page follow them. */
const revision = signal(0);
function change(update: (settings: ReturnType<typeof getSettings>) => void): void {
  const settings = getSettings();
  update(settings);
  settings.saveSettings();
  revision.value++;
}

export function CountPicker() {
  const {minPlayers, maxPlayers} = state.rules;
  const counts = Array.from({length: maxPlayers - minPlayers + 1}, (_, index) => minPlayers + index);
  const texts = state.translations;
  const title = texts.getTrainingText('players');
  return <section class="count-picker" role="dialog" aria-label={title}>
    <strong><Fit>{title}</Fit></strong>
    <div class="count-options">
      {/* Every number has its place, so the original leaves the one of a single player empty. */}
      {counts.map((count, index) => <Button key={count} class="count-option" style={index ? undefined : {gridColumn: (count - 1) % 3 + 1}} action={() => {
        closeDialog();
        change(settings => { settings.trainingPlayerCount = count === minPlayers ? null : count; });
      }}><Fit>{texts.getTrainingText('countOption').replace('{{count}}', String(count))}</Fit></Button>)}
    </div>
  </section>;
}

export function Training({room}: {room: Room}) {
  void revision.value;
  void room.lobby.value;
  const texts = state.translations;
  const settings = getSettings();
  // Saved choices may not fit the rules of this mode.
  const {minPlayers, maxPlayers, tiebreakValues} = state.rules;
  const count = Math.min(maxPlayers, Math.max(minPlayers, settings.trainingPlayerCount ?? 0));
  const tiebreak = tiebreakValues.find(value => value === settings.trainingTiebreakGF) ?? null;
  return <Stage>
    <section class="training">
      <Button class="training-count" action={() => openDialog({
        label: texts.getTrainingText('players'), keepUnderBible: true, content: () => <CountPicker/>,
      })}><span class="steady">{texts.getTrainingText('playerCount').replace('{{count}}', String(count))}</span></Button>
      <RoomButtons room={room}>
        <TiebreakButton value={tiebreak} select={value => change(next => { next.trainingTiebreakGF = value; })}/>
      </RoomButtons>
      <Button class="main-action" action={() => room.send(roomAction.startGame, {lang: state.language.key, playerCount: count, gf: tiebreak})}>
        <Fit>{texts.getPrivateText('startGame')}</Fit>
      </Button>
    </section>
  </Stage>;
}
