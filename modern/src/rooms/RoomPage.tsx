import {GameModePrivate} from '../platform';
import {isTouch} from '../design/layout';
import {screenImage} from '../design/artwork';
import {ChatLog, FloatingMessages} from '../chat/ChatViews';
import {bibleOpen} from '../app/store';
import {BattleBackdrops, BattlePage, DoomCounter} from '../battle/BattlePage';
import {Lobby} from './Lobby';
import {Matching} from './Duel';
import {PrivateBar, PrivateToolbar, UserList} from './PrivateControls';
import {room} from './room';
import {Training} from './Training';
import {roomView} from './views';

/** The part of a room that changes with its state: a lobby, a wait or a battle. */
export function RoomPage() {
  const current = room.value;
  const lobby = current?.lobby.value;
  const battle = current?.battle.value;
  const isPrivate = current?.mode.index === GameModePrivate.index;
  return <>
    <div class="backdrop" style={{backgroundImage: `url(${screenImage('room')})`}}/>
    {battle && <BattleBackdrops battle={battle}/>}
    {current && battle && <BattlePage room={current} battle={battle}/>}
    {current && lobby && (isPrivate ? <Lobby room={current} lobby={lobby}/>
      : current.mode.isQueue ? <Matching mode={current.mode}/> : <Training room={current}/>)}
    {isPrivate && !isTouch.value && <UserList room={current}/>}
  </>;
}

/** Drawn over the page and under dialogs. */
export function RoomOverlay() {
  const chat = room.value?.chat;
  if (!chat) return null;
  return <>
    <FloatingMessages chat={chat}/>
    {roomView.value === 'log' && !bibleOpen.value && <ChatLog chat={chat}/>}
  </>;
}

/** The counter of a battle, in the top bar. */
export function RoomBadge() {
  const battle = room.value?.battle.value;
  return battle ? <DoomCounter battle={battle}/> : null;
}

export function RoomFooter() {
  const current = room.value;
  if (!current?.chat || !current.users.value.length) return null;
  return isTouch.value ? <PrivateToolbar room={current}/> : <PrivateBar room={current}/>;
}

export function roomViewName(): string {
  const current = room.value;
  if (!current) return 'room';
  const isPrivate = current.mode.index === GameModePrivate.index;
  if (current.battle.value) return isPrivate ? 'private-battle' : 'battle';
  return isPrivate ? 'private' : current.mode.isQueue ? 'matching' : 'training';
}
