import {effect, signal} from '@preact/signals';
import {handleBack} from '../app/navigation';
import {room} from './room';

/** What is open beside the page itself. On touch these belong to the bottom bar. */
export type RoomView = 'chat' | 'log' | 'users' | 'ranking';
export const roomView = signal<RoomView | null>(null);

export function closeRoomView(): boolean {
  if (roomView.value === null) return false;
  roomView.value = null;
  return true;
}
/** Registered after each room, so that Back closes what is open before it leaves the room. */
effect(() => { void room.value; roomView.value = null; return handleBack(closeRoomView); });
