import {signal} from '@preact/signals';
import {
  ChatMessage, firestoreDocument, getFirebaseUserId, MAX_CHAT_MESSAGES_PER_USER, playSound, roomAction, sounds,
  subscribeToFirestoreDocument, TeamSolo, trimText,
} from '../platform';
import type {Team} from '../../../src/domain/enums';
import type {Room} from '../rooms/room';

/** One message appears every two seconds and takes twelve to cross the screen. */
const spacingMs = 2_000;
export const crossingMs = 12_000;
/** The server repeats the last message to a new listener, so the first moments are ignored. */
const historyWindowMs = 2_000;
/** More lines than fit on any screen. */
const logLength = 40;

export interface ShownMessage {id: number; message: ChatMessage}

interface Channel {startedAt: number; stop: () => void}

/** The people to whom a mod lets a player talk like to a team, also in other rooms. */
export interface ChatGroup {label: string; send: (text: string) => unknown}

/** The messages of a private room: who may read them, when they appear and for how long. */
export class Chat {
  readonly log = signal<ShownMessage[]>([]);
  readonly crossing = signal<ShownMessage[]>([]);
  readonly draft = signal('');
  readonly toTeam = signal(false);
  /** The player's team during a team battle. */
  readonly team = signal<Team | null>(null);
  /** What a mod offers where there are no teams. It hands in the answers with `receive`. */
  readonly group = signal<ChatGroup | null>(null);
  /** Turned off by the player; messages are still received and logged. */
  readonly isHidden = signal(false);
  private readonly waiting: ShownMessage[] = [];
  private readonly timers = new Set<number>();
  private all: Channel | null = null;
  private own: Channel | null = null;
  private isShowing = false;
  private count = 0;

  constructor(private readonly room: Room) {}

  refreshAudience(): void {
    this.all ??= this.listen(null);
    const team = this.room.battle.value?.self?.team ?? null;
    this.team.value = team === TeamSolo ? null : team;
    if (this.team.value) {
      this.own ??= this.listen(this.team.value);
      return;
    }
    this.own?.stop();
    this.own = null;
    if (this.toTeam.value && !this.group.value) {
      // Never carry an unsent team message into the public channel after a battle.
      this.draft.value = '';
      this.toTeam.value = false;
    }
  }

  private listen(team: Team | null): Channel {
    const audience = team === null ? 'all' : `team${team.key}`;
    const channel: Channel = {startedAt: Date.now(), stop: () => {}};
    channel.stop = subscribeToFirestoreDocument(firestoreDocument.roomMessages(this.room.mode.key, this.room.id, audience), data => {
      if (data.size === 0 || this.isStarting(channel)) return;
      const userId = data.get('userId'), text = data.get('text');
      const message = new ChatMessage(typeof userId === 'string' ? userId : '', typeof text === 'string' ? text : '');
      // Messages from another room have the name of whoever wrote them.
      const name = data.get('name');
      message.sender = this.room.nameOf(message.userId) ?? (typeof name === 'string' ? name : null);
      message.isTeamMessage = team !== null;
      if (message.sender !== null) this.receive(message);
    });
    return channel;
  }

  receive(message: ChatMessage): void {
    if (this.countFrom(message.userId) < MAX_CHAT_MESSAGES_PER_USER) this.enqueue({id: ++this.count, message});
  }

  private isStarting = (channel: Channel | null): boolean => channel === null || Date.now() < channel.startedAt + historyWindowMs;
  private countFrom = (userId: string | null): number =>
    [...this.waiting, ...this.crossing.value].filter(({message}) => message.userId === userId).length;

  private after(ms: number, action: () => void): void {
    const timer = window.setTimeout(() => { this.timers.delete(timer); action(); }, ms);
    this.timers.add(timer);
  }

  private enqueue(entry: ShownMessage): void {
    if (this.isShowing) {
      this.waiting.push(entry);
      return;
    }
    this.isShowing = true;
    this.log.value = [...this.log.value, entry].slice(-logLength);
    this.crossing.value = [...this.crossing.value, entry];
    this.after(crossingMs, () => { this.crossing.value = this.crossing.value.filter(shown => shown !== entry); });
    this.after(spacingMs, () => {
      this.isShowing = false;
      const next = this.waiting.shift();
      if (next) this.enqueue(next);
    });
  }

  toggleAudience(): void {
    playSound(sounds.click);
    this.toTeam.value = !this.toTeam.value && (this.team.value ?? this.group.value) !== null;
  }

  /** False when nothing was sent, so that the text stays in the field. */
  send(): boolean {
    const group = this.toTeam.value && !this.team.value ? this.group.value : null;
    if (this.isStarting(this.toTeam.value && !group ? this.own : this.all)) return false;
    if (this.countFrom(getFirebaseUserId()) >= MAX_CHAT_MESSAGES_PER_USER) return false;
    const text = trimText(this.draft.value);
    if (!text) return false;
    this.draft.value = '';
    if (group) void group.send(text);
    else void this.room.send(roomAction.postMessage, {text, team: this.toTeam.value ? this.team.value!.key : null});
    return true;
  }

  close(): void {
    this.all?.stop();
    this.own?.stop();
    this.timers.forEach(timer => window.clearTimeout(timer));
  }
}
