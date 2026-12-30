import {effect, signal, untracked} from '@preact/signals';
import {
  AbandonedRequestError, callCloudFunction, decodeLobbyState, enterRoomSetup, firestoreDocument, GameModeDuel, GameModePrivate, getFirebaseUserId, getSettings,
  playSound, roomAction, sounds, subscribeToFirestoreDocument, Timestamp, toInteropObject,
  type GameMode, type RoomSetup, type RoomState, type RoomUser,
} from '../platform';
import {isTouch} from '../design/layout';
import {closeDialog, handleBack, leaveRoom, openMode} from '../app/navigation';
import {dialog, isRestoringRoom, page, userName} from '../app/store';
import {Battle} from '../battle/battle';
import {Chat} from '../chat/chat';

const keepAliveCheckMs = 10_000;
/** A private room nobody touched for this long tells the server that it is still in use. */
const keepAliveAfterMs = 200_000;
/** How long to wait for opponents where the mode does not say otherwise. */
const queueTimeoutMs = 10_000;

const now = () => new Timestamp(Date.now(), 0, false);

/** Everything the player knows about the room they are in. It draws nothing. */
export class Room {
  private readonly isPrivate: boolean;
  readonly users = signal<RoomUser[]>([]);
  /** The room while it is waiting for a battle. Null before the first answer and during a battle. */
  readonly lobby = signal<RoomState | null>(null);
  /** The battle, once it has begun. */
  readonly battle = signal<Battle | null>(null);
  readonly isLocked = signal(false);
  /** What mods on the server keep in `room.mods`. */
  readonly mods = signal<Record<string, any>>({});
  readonly chat: Chat | null;
  private readonly unsubscribe: () => void;
  private readonly timers: number[] = [];
  private readonly removeBack = handleBack(() => { void this.leave(); return true; });
  private lastActivity = Date.now();
  private isClosed = false;
  private isJoining = false;
  private isLeaving = false;

  constructor(readonly mode: GameMode, readonly id: string) {
    this.isPrivate = mode.index === GameModePrivate.index;
    this.chat = this.isPrivate ? new Chat(this) : null;
    this.unsubscribe = subscribeToFirestoreDocument(firestoreDocument.room(mode.key, id), data => this.receive(data));
    if (this.isPrivate) this.timers.push(window.setInterval(() => {
      if (Date.now() - this.lastActivity > keepAliveAfterMs) void this.send(roomAction.keepAlive, {}, true);
    }, keepAliveCheckMs));
  }

  get isOwner(): boolean { return this.users.value[0]?.userId === getFirebaseUserId(); }
  canKick(user: RoomUser): boolean { return this.isOwner && user !== this.users.value[0]; }
  isAway(userId: string): boolean { return this.users.value.some(user => user.userId === userId && user.isAway); }
  nameOf(userId: string | null): string | null {
    return this.users.value.find(user => user.userId === userId)?.displayName ?? null;
  }

  async send(action: string, payload: Record<string, unknown> = {}, isActivity = false): Promise<void> {
    if (isActivity) this.lastActivity = Date.now();
    try {
      await callCloudFunction(action, new Map(Object.entries({...payload, mode: this.mode.key, roomId: this.id})));
    } catch (error) {
      // A reload would take the player back from wherever they are going.
      if (error instanceof AbandonedRequestError) return;
      // Whatever went wrong, the server's view of the room is the right one.
      window.location.reload();
    }
  }

  private receive(data: Map<string, unknown> & {documentState?: unknown}): void {
    if (this.isClosed) return;
    if (data.documentState === 0) return window.location.reload();
    // The mods, rules and cards that the owner chose. The rest of the document needs them.
    enterRoomSetup(this.mode.key, this.id, toInteropObject(data.get('setup')) as RoomSetup | undefined ?? null);
    this.mods.value = toInteropObject(data.get('mods')) as Record<string, any> | null ?? {};
    const room = decodeLobbyState(data);
    const userId = getFirebaseUserId();
    if (!room.users.some(user => user.userId === userId)) {
      const dropped = toInteropObject(data.get('droppedUserIds')) as string[] | null;
      return this.handleAbsence(userId, dropped?.includes(userId!) ?? false);
    }
    this.isJoining = false;
    this.users.value = room.users;
    if (room.game) {
      this.lobby.value = null;
      // What people choose or look up in a lobby would cover the battle.
      if (!this.battle.value && dialog.value?.keepUnderBible) closeDialog();
      if (!this.battle.value || this.battle.value.hasMissed(room.game)) {
        // Without the events in between, the battle is shown as it stands now.
        this.battle.value?.close();
        this.battle.value = new Battle(this, room.game);
      }
      this.battle.value.receive(room.game);
    } else {
      this.battle.value?.close();
      this.battle.value = null;
      if (this.isPrivate && this.lobby.peek()) playLobbyChange(this.lobby.peek()!, room);
      const isFirst = this.lobby.peek() === null;
      this.lobby.value = room;
      if (this.mode.isQueue) {
        const {waitSeconds} = this.mode;
        if (isFirst) this.timers.push(window.setTimeout(() => this.giveUpWaiting(), waitSeconds === null ? queueTimeoutMs : waitSeconds * 1000));
        return;
      }
    }
    isRestoringRoom.value = false;
    this.rememberBattle();
    this.isLocked.value = room.isLocked;
    this.chat?.refreshAudience();
  }

  /** `wasDropped` is only true on servers of this repository, for players who were away. The others are out for a reason. */
  private handleAbsence(userId: string | null, wasDropped: boolean): void {
    const wasMember = this.nameOf(userId) !== null;
    const isReturning = wasDropped && !this.isLeaving;
    if ((wasMember || isRestoringRoom.value) && !isReturning) {
      isRestoringRoom.value = false;
      return openMode(this.isLeaving ? this.mode : null);
    }
    if (this.isJoining) return;
    this.isJoining = true;
    void this.send(roomAction.joinRoom, {userName: userName.value}, true);
  }

  private giveUpWaiting(): void {
    if (this.isClosed || this.battle.value) return;
    if (this.canLeaveQueue) void this.leave();
    else openMode(this.mode);
  }

  /** An unfinished battle is offered again after a reload. */
  private rememberBattle(): void {
    const settings = getSettings();
    const battle = this.battle.value;
    if (battle?.self && !battle.isOver.value) {
      settings.lastMode = this.mode;
      settings.lastRoomId = this.id;
      settings.lastGameUpdatedAt = now();
      settings.saveSettings();
    } else if (settings.lastRoomId !== null) {
      settings.clearRoomHistorySettings();
      settings.saveSettings();
    }
  }

  /** The desktop original has no way out of the queue of Royal Duel. */
  private get canLeaveQueue(): boolean { return isTouch.value || this.mode !== GameModeDuel; }

  async leave(): Promise<void> {
    if (!this.battle.value && !this.canLeaveQueue) return;
    const settings = getSettings();
    settings.clearRoomHistorySettings();
    settings.saveSettings();
    if (this.isPrivate) {
      this.isLeaving = true;
      return this.send(roomAction.leaveRoom);
    }
    if (!this.mode.isQueue) {
      openMode(this.mode);
      return leaveRoom(this.mode, this.id);
    }
    const battle = this.battle.value;
    if (!battle) {
      if (this.isLeaving) return;
      this.isLeaving = true;
      await this.send(roomAction.leaveRoom);
      if (!this.isClosed) openMode(this.mode);
      return;
    }
    const isGivingUp = battle.canAbandon;
    openMode(this.mode);
    if (isGivingUp) await this.send(roomAction.leaveRoom);
  }
  /** Out of time: the server gives this player's place to a bot. */
  async forfeit(): Promise<void> {
    this.isLeaving = true;
    await this.send(roomAction.leaveRoom);
    if (!this.isClosed) openMode(null);
  }

  close(): void {
    this.isClosed = true;
    this.unsubscribe();
    this.removeBack();
    this.battle.value?.close();
    this.timers.forEach(timer => { window.clearInterval(timer); window.clearTimeout(timer); });
    this.chat?.close();
  }
}

function playLobbyChange(before: RoomState, after: RoomState): void {
  const teamBefore = (userId: string) => before.entries.find(entry => entry.userId === userId)?.team;
  const changed = after.entries.filter(entry => teamBefore(entry.userId) && teamBefore(entry.userId) !== entry.team);
  const added = after.entries.some(entry => !teamBefore(entry.userId));
  if (after.teamsShuffled === true || changed.length >= 2) playSound(sounds.shuffleTeams);
  else if (after.tiebreakGF !== before.tiebreakGF) playSound(sounds.increase);
  else if (added || changed.length) playSound(sounds.makeEntry);
  else if (after.entries.length < before.entries.length) playSound(sounds.cancelEntry);
}

/** The room on screen. It opens and closes with the page. */
export const room = signal<Room | null>(null);
effect(() => {
  const {value} = page;
  const current = room.peek();
  if (value.name === 'room' && current?.id === value.roomId) return;
  current?.close();
  untracked(() => enterRoomSetup(('mode' in value && value.mode?.key) || null, value.name === 'room' ? value.roomId : null));
  room.value = value.name === 'room' ? new Room(value.mode, value.roomId) : null;
});
