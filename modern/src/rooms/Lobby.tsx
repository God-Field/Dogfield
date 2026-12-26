import {getFirebaseUserId, roomAction, state, TeamSolo, type RoomState} from '../platform';
import type {Team} from '../../../src/domain/enums';
import {isTouch} from '../design/layout';
import {teamColors, TeamIcon} from '../design/teams';
import {Button} from '../components/controls';
import {Fit} from '../components/Fit';
import {Stage} from '../components/Stage';
import {lobbyChoices, lobbyTeams} from './lobby-rules';
import {RoomButtons} from './RoomButtons';
import type {Room} from './room';
import {TiebreakButton} from './Tiebreak';
import {roomView} from './views';
import './lobby.css';

export function TeamButton({room, team, lobby}: {room: Room; team: Team; lobby: RoomState}) {
  const choices = lobbyChoices(lobby.entries, getFirebaseUserId());
  const label = team === TeamSolo ? state.translations.getPrivateText('solo') : team.name;
  return <Button class="team-button shaded" aria-label={label} aria-pressed={choices.selected === team} disabled={!choices.canSelect(team)}
    style={teamColors(team)}
    action={() => choices.selected === team ? room.send(roomAction.cancelEntry, {}, true)
      : room.send(roomAction.makeEntry, {team: team.key}, true)}>
    <TeamIcon team={team} class="large"/>
  </Button>;
}

export function Entries({room, lobby}: {room: Room; lobby: RoomState}) {
  const places = Array.from({length: Math.max(state.rules.maxPlayers, lobby.entries.length)}, (_, index) => lobby.entries[index]);
  return <div class="lobby-entries">
    {places.map((entry, index) => entry
      ? <span key={index} class="lobby-entry" data-away={room.isAway(entry.userId)} style={teamColors(entry.team)}><TeamIcon team={entry.team}/><Fit>{room.nameOf(entry.userId) ?? ''}</Fit></span>
      : <span key={index} class="lobby-entry empty"/>)}
  </div>;
}

/** Hidden Melee before a battle: sides on the left and right, the people who joined in the middle. */
export function Lobby({room, lobby}: {room: Room; lobby: RoomState}) {
  const texts = state.translations;
  const choices = lobbyChoices(lobby.entries, getFirebaseUserId(), entry => room.isAway(entry.userId));
  const owner = room.isOwner;
  const touch = isTouch.value;
  const teams = lobbyTeams(), hasTeams = teams.length > 0;
  return <Stage page="lobby">
    <section class="lobby" hidden={touch && roomView.value === 'log'}>
      <div class="lobby-teams">
        <div class="lobby-side">
          <strong><Fit>{texts.getPrivateText('solo')}</Fit></strong>
          <TeamButton room={room} team={TeamSolo} lobby={lobby}/>
        </div>
        <Entries room={room} lobby={lobby}/>
        {hasTeams && <div class="lobby-side">
          <strong><Fit>{texts.getPrivateText('teams')}</Fit></strong>
          {teams.map(team => <TeamButton key={team.key} room={room} team={team} lobby={lobby}/>)}
        </div>}
      </div>
      {hasTeams && (owner || touch) && <Button class="main-action lobby-shuffle shaded" disabled={!owner || !choices.canShuffle}
        action={() => room.send(roomAction.shuffleTeams)}><Fit>{texts.getPrivateText('shuffleTeams')}</Fit></Button>}
      <RoomButtons room={room}>
        <TiebreakButton value={lobby.tiebreakGF} disabled={!owner} onOpen={() => { roomView.value = null; }}
          select={gf => { void room.send(roomAction.setTiebreak, {gf}); }}/>
      </RoomButtons>
      {(owner || touch) && <Button class="main-action lobby-start shaded" disabled={!owner || !choices.canStart}
        action={() => room.send(roomAction.startGame)}><Fit>{texts.getPrivateText('startGame')}</Fit></Button>}
    </section>
  </Stage>;
}
