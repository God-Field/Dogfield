import {closeDialog, openDialog} from '../app/navigation';
import {userName} from '../app/store';
import {icons, roomAction, state, type RoomUser} from '../platform';
import {Button, Icon} from '../components/controls';
import {Fit} from '../components/Fit';
import {ChatBar, ChatComposer} from '../chat/ChatViews';
import type {Room} from './room';
import {closeRoomView, roomView, type RoomView} from './views';
import './private-controls.css';

function openKickDialog(room: Room, user: RoomUser): void {
  const label = state.translations.getPrivateText('kick');
  openDialog({label, content: () => <section class="room-dialog" role="dialog" aria-label={label}>
    <strong><Fit>{user.displayName}</Fit></strong>
    <Button class="room-dialog-action framed" action={() => {
      closeDialog();
      return room.send(roomAction.kickUser, {userId: user.userId});
    }}><Fit>{label}</Fit></Button>
  </section>});
}

export function LockDialog({room}: {room: Room}) {
  const label = state.translations.getPrivateText('roomLocked');
  const locked = room.isLocked.value;
  return <section class="room-dialog lock" role="dialog" aria-label={label} data-locked={locked}>
    <Button class="room-lock" aria-pressed={locked} action={() => {
      room.isLocked.value = !locked;
      void room.send(roomAction.setRoomLocked, {isLocked: !locked});
    }}><Icon svg={icons.LOCK_ICON}/><Fit>{label}</Fit></Button>
  </section>;
}

/** The switch stays open after a press and shows the room's state. */
const openLockDialog = (room: Room) =>
  openDialog({label: state.translations.getPrivateText('roomLocked'), content: () => <LockDialog room={room}/>});

/** Desktop: everyone in the room, in columns that grow from the bottom right corner. */
export function UserList({room}: {room: Room}) {
  const perColumn = 6;
  const users = room.users.value;
  const columns = Array.from({length: Math.ceil(users.length / perColumn)}, (_, index) => users.slice(index * perColumn, (index + 1) * perColumn));
  return <div class="room-users">
    {columns.map((column, index) => <div key={index}>
      {column.map(user => room.canKick(user)
        ? <Button key={user.userId} class="room-user" data-away={user.isAway} action={() => openKickDialog(room, user)}><Fit>{user.displayName}</Fit></Button>
        : <span key={user.userId} class="room-user" data-away={user.isAway}><Fit>{user.displayName}</Fit></span>)}
    </div>)}
  </div>;
}

export function PrivateBar({room}: {room: Room}) {
  const locked = room.isLocked.value;
  return <>
    <ChatBar chat={room.chat!}/>
    <Button class="bar-icon" data-on={locked} aria-label={state.translations.getPrivateText('roomLocked')} aria-pressed={locked}
      disabled={!room.isOwner} action={() => openLockDialog(room)}><Icon svg={icons.LOCK_ICON}/></Button>
  </>;
}

/** Touch: three buttons that open a composer, the log or a sheet with the people. */
export function PrivateToolbar({room}: {room: Room}) {
  const texts = state.translations;
  const view = roomView.value;
  if (view === 'chat') return <ChatComposer chat={room.chat!}/>;
  const toggle = (next: RoomView) => () => {
    closeDialog();
    const reopen = roomView.value !== next;
    closeRoomView();
    if (reopen) roomView.value = next;
  };
  const buttons = [
    {icon: icons.ALL_CHAT_ICON, label: texts.getPrivateText('chat'), view: 'chat'},
    {icon: icons.HISTORY_ICON, label: texts.getPrivateText('chatLog'), view: 'log'},
    {icon: icons.ROOM_USERS_ICON, label: texts.getPrivateText('userCount').replace('{{count}}', String(room.users.value.length)), view: 'users'},
  ] as const;
  return <>
    <div class="room-toolbar">
      <Fit class="room-toolbar-name">{userName.value ?? ''}</Fit>
      {buttons.map(button => <Button key={button.view} class="room-toolbar-button" action={toggle(button.view)}><Icon svg={button.icon}/><Fit>{button.label}</Fit></Button>)}
    </div>
    {view === 'users' && <UserSheet room={room}/>}
  </>;
}

export function UserSheet({room}: {room: Room}) {
  const texts = state.translations;
  const chat = room.chat!;
  const locked = room.isLocked.value;
  return <section class="user-sheet">
    {room.users.value.map(user => <Button key={user.userId} class="user-sheet-name" data-away={user.isAway} disabled={!room.canKick(user)}
      action={() => openKickDialog(room, user)}><Fit>{user.displayName}</Fit></Button>)}
    <div class="user-sheet-actions">
      <Button aria-label={texts.getPrivateText('chat')} aria-pressed={chat.isHidden.value}
        action={() => { chat.isHidden.value = !chat.isHidden.value; }}><Icon svg={icons.HIDDEN_CHAT_ICON}/></Button>
      <Button aria-label={texts.getPrivateText('roomLocked')} aria-pressed={locked} disabled={!room.isOwner}
        action={() => openLockDialog(room)}><Icon svg={icons.LOCK_ICON}/></Button>
    </div>
  </section>;
}
