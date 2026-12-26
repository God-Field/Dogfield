/** What the client.tsx of a mod usually needs. It can import everything else that the files of the interface export. */
import {loadFirestoreDocument, callCloudFunction, getFirebaseUserId, isModOn, modSettings, modText, state, toInteropObject} from '../platform';
import {room} from '../rooms/room';
import {bibleOpen, mode, page} from '../app/store';
import {show} from '../app/navigation';

export {after, before, wrap, type ClientMod} from './registry';
export {effect, signal, computed, untracked, useSignal} from '@preact/signals';
export {closeDialog, createRoom, openDialog, openMode} from '../app/navigation';
export {mode, page, userName} from '../app/store';
export {Button, Icon} from '../components/controls';
export {Fit} from '../components/Fit';
export {RoomButton} from '../rooms/RoomButtons';
export {BarButton} from '../app/Shell';
export {Stage} from '../components/Stage';
export {TextForm} from '../components/TextForm';
export {ms, paced} from '../battle/timing';
export {playSound, sounds, state} from '../platform';
export {room};
export type {Battle} from '../battle/battle';
export type {BattleEvent} from '../platform';

/** What a mod can ask and do. `id` is the name of its folder. */
export const modTools = (id: string) => ({
  /** Whether the mod is on in the current room, or in the menu when there is none. */
  get isOn(): boolean { return isModOn(id); },
  /** What the owner of the room chose, or the player for a mod that only changes the interface. */
  get settings(): Record<string, any> { return modSettings(id); },
  /** A text under `strings` in the i18n files, with `{{name}}` replaced by the values. */
  text(key: string, values: Record<string, unknown> = {}): string {
    void state.translations;
    return (modText(id, key) ?? key).replace(/{{(\w+)}}/g, (found, name: string) => String(values[name] ?? found));
  },
  /** Opens one of the `screens`, which gets the `props`. Back returns to where the player was. */
  open(screen: string, props?: object): void {
    bibleOpen.value = false;
    show({name: 'mod', mod: id, screen, props, mode: mode.peek(), from: page.peek()});
  },
  /** Calls one of the `actions` in server.ts for the current room. Fails when the server refuses. */
  async action(name: string, data: unknown = null): Promise<unknown> {
    const current = room.peek();
    if (!current) throw new Error('Actions need a room');
    return toInteropObject(await callCloudFunction(`${id}:${name}`, {mode: current.mode.key, roomId: current.id, data}));
  },
  /** Asks one of the `queries` in server.ts, which need no room. */
  async query<Answer = any>(name: string, data: unknown = null): Promise<Answer> {
    return toInteropObject(await callCloudFunction(`${id}:${name}`, {data})) as Answer;
  },
  /** What server.ts keeps for this player with `rooms.playerData`. */
  async playerData(): Promise<Record<string, any>> {
    return toInteropObject(await loadFirestoreDocument(`playerData/${id}/${getFirebaseUserId()}`)) as Record<string, any>;
  },
});
