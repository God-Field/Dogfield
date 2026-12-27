import {effect} from '@preact/signals';
import {
  callCloudFunction, cloudFunction, deleteFirebaseUser, getFirebaseUserId, getSettings, preloadAllSounds,
  reloadIfModsChanged, roomAction, signInAnonymously, playSound, preloadSound, sounds, type GameMode, type Language,
} from '../platform';
import {isTouch} from '../design/layout';
import {preloadGameArtwork} from '../design/artwork';
import {modWithScreen} from '../mods/registry';
import {rememberedMods} from '../rooms/training-mods';
import {bibleOpen, dialog, isRestoringRoom, page, userName, type Dialog, type Page} from './store';

/** Pages and overlays that can step back by themselves register here; the newest is asked first. */
const backHandlers: (() => boolean)[] = [];
export function handleBack(handler: () => boolean): () => void {
  backHandlers.push(handler);
  return () => { backHandlers.splice(backHandlers.indexOf(handler), 1); };
}

let hasUpdatedAccount = false;
let hasPreloaded = false;

export async function ensureUser(): Promise<void> {
  if (getFirebaseUserId() === null) await signInAnonymously();
}

export async function deleteAccount(): Promise<void> {
  await deleteFirebaseUser();
  hasUpdatedAccount = false;
  isRestoringRoom.value = false;
  userName.value = null;
  const settings = getSettings();
  settings.clearRoomHistorySettings();
  settings.saveSettings();
}

export function enterAs(name: string): void {
  userName.value = name;
  if (!hasUpdatedAccount) {
    hasUpdatedAccount = true;
    void callCloudFunction(cloudFunction.updateAccount, new Map());
  }
  if (!hasPreloaded) {
    hasPreloaded = true;
    preloadGameArtwork();
    preloadAllSounds();
  }
}

export function show(next: Page): void {
  dialog.value = null;
  page.value = next;
}

export function openMode(mode: GameMode | null, roomId: string | null = null): void {
  if (mode !== null && roomId !== null) return show({name: 'room', mode, roomId});
  const mod = mode && modWithScreen(mode.key);
  if (mod) return show({name: 'mod', mod, screen: mode.key, mode});
  if (mode?.isQueue) return show({name: 'duel', mode});
  openStart();
}

/** Name entry, or the mode menu once there is a name. */
export function openStart(): void {
  if (userName.value === null) return show({name: 'home'});
  void reloadIfModsChanged();
  show({name: 'menu'});
}

/** Tells the server and goes on. The official one refuses this in Training. */
export function leaveRoom(mode: GameMode, roomId: string): void {
  callCloudFunction(roomAction.leaveRoom, new Map([['mode', mode.key], ['roomId', roomId]])).catch(() => {});
}

export async function createRoom(mode: GameMode, password?: string, language?: Language): Promise<void> {
  const payload = new Map<string, unknown>([['mode', mode.key], ['userName', userName.value]]);
  if (password !== undefined) payload.set('password', password);
  if (language !== undefined) payload.set('lang', language.key);
  Object.entries(rememberedMods(mode) ?? {}).forEach(([key, value]) => payload.set(key, value));
  const from = page.value, roomId = (await callCloudFunction(cloudFunction.createRoom, payload)).get('roomId');
  if (typeof roomId !== 'string') return;
  // Whoever went somewhere else in the meantime does not want it any more.
  if (page.value === from) openMode(mode, roomId);
  else leaveRoom(mode, roomId);
}

export function openDialog(next: Dialog): void { dialog.value = next; }
export function closeDialog(): void { dialog.value = null; }

export function toggleSettings(): void {
  playSound(sounds.click);
  const wasBible = bibleOpen.value;
  bibleOpen.value = false;
  if (wasBible || page.value.name !== 'settings') show({name: 'settings'});
  else openStart();
}

export function toggleBible(): void {
  preloadSound(sounds.reference);
  playSound(sounds.click);
  if (!dialog.value?.keepUnderBible) dialog.value = null;
  bibleOpen.value = !bibleOpen.value;
}

export function canGoBack(): boolean {
  return userName.value !== null || dialog.value !== null || bibleOpen.value || ['settings', 'credits', 'mod'].includes(page.value.name);
}

export function goBack(): void {
  playSound(sounds.click);
  if (bibleOpen.value) {
    bibleOpen.value = false;
    return;
  }
  if (dialog.value) return closeDialog();
  for (const handler of [...backHandlers].reverse()) if (handler()) return;
  if (page.value.name === 'credits') return show({name: 'settings'});
  if (page.value.name === 'mod' && page.value.from) return show(page.value.from);
  if (page.value.name === 'menu' || page.value.name === 'home') userName.value = null;
  openStart();
}

/** Android's Back works while there is somewhere to go back to. */
export function watchSystemBack(): void {
  type Watcher = EventTarget & {destroy(): void};
  const {CloseWatcher} = window as Window & {CloseWatcher?: new () => Watcher};
  if (!CloseWatcher) return;
  let watcher: Watcher | null = null;
  const refresh = () => {
    if (!canGoBack() || !isTouch.value) {
      watcher?.destroy();
      watcher = null;
    } else if (!watcher) {
      watcher = new CloseWatcher();
      watcher.addEventListener('close', () => {
        watcher = null;
        goBack();
        // Watchers are single-use, even when only a picker was closed.
        refresh();
      }, {once: true});
    }
  };
  effect(refresh);
}
