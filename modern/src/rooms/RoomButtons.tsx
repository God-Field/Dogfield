import type {ComponentChildren} from 'preact';
import {Button} from '../components/controls';
import {Fit} from '../components/Fit';
import {addedRoomButtons} from '../mods/registry';
import {ModsButton} from './Mods';
import type {Room} from './room';
import './room-buttons.css';

/** What can be set before a battle: the Apocalypse, then the mods and what they add. They share the space, however many there are. */
export function RoomButtons({room, children}: {room: Room; children: ComponentChildren}) {
  return <div class="room-buttons">
    {children}
    <ModsButton room={room}/>
    {addedRoomButtons()}
  </div>;
}

export function RoomButton({action, class: name = '', disabled, children}: {
  action: () => unknown; class?: string; disabled?: boolean; children: ComponentChildren;
}) {
  return <Button class={`room-button framed ${name}`} disabled={disabled} action={action}><Fit>{children}</Fit></Button>;
}
