import type { Command, Room, RoomPayload, Game, DuelRecord, StartUser } from '../types.ts';
import { Store } from '../store.ts';
import { isDeepStrictEqual } from 'node:util';
import { openBattle, startBattle, type Battle, type BattleOpener } from '../battle/battle.ts';
import { ModRegistry, type Variant } from '../mods.ts';
import {
  defaultTiebreak,
  makeEntry,
  selectGameUsers,
  setTiebreak,
  shuffleTeams,
} from './lobby.ts';
import { Random } from '../random.ts';
import { requireValue, HttpError } from '../errors.ts';
import { createRandomId } from '../ids.ts';
import {
  ownerOnlyActions,
  parseRoomPayload,
  requireModeAction,
} from './requests.ts';
import { findQueueRoom, queuedPlayers, playerDataPath, recordDuel, recordPath, winningPlayers } from './duel.ts';
import { ABSENCE_LIMITS, Presence } from './presence.ts';
import { createTrainingBots } from './training-bots.ts';
import { allLanguages } from '../../src/domain/enums.ts';
import type { Rules } from '../../src/domain/rules.ts';

/** The official user-count document is refreshed by a minute-level aggregate. */
export const USER_COUNT_REFRESH_INTERVAL_MS = 60 * 1000;
/** Fits the live 48–52 second bracket; see tools/live-games/PLAYER_COUNTS.md. */
export const TRAINING_COUNT_ACTIVITY_WINDOW_MS = 50 * 1000;
/** Best fit for the Royal Duel probe; see tools/live-games/PLAYER_COUNTS.md. */
export const DUEL_COUNT_ACTIVITY_WINDOW_MS = 50 * 1000;
/** Fits the live 198–203 second private room activity bracket. */
export const PRIVATE_COUNT_ACTIVITY_WINDOW_MS = 200 * 1000;
const COUNT_ACTIVITY_WINDOWS_MS: Record<string, number> = {
  training: TRAINING_COUNT_ACTIVITY_WINDOW_MS,
  private: PRIVATE_COUNT_ACTIVITY_WINDOW_MS,
  duel: DUEL_COUNT_ACTIVITY_WINDOW_MS,
};
export const TURN_TIMEOUT_GRACE_MS = 2 * 1000;
/**
 * The page of whoever is out of time gives up by itself, and otherwise other players report them. The
 * server only steps in much later, because pages start to count after the animations of the last turn.
 */
export const UNREPORTED_TURN_TIMEOUT_GRACE_MS = 30 * 1000;
const CHAT_MESSAGE_EDGE_WHITESPACE = /^[\s\u0085]|[\s\u0085]$/u;

function touchMember(
  member: Room['users'][number],
  mode: string = 'private',
): void {
  if (mode === 'private') {
    member.updatedAt = new Date().toISOString();
  } else {
    delete member.updatedAt;
  }
}

function isRoomActive(room: Room, now: number, windowMs: number): boolean {
  const updatedAt = Date.parse(room.updatedAt ?? '');
  return Number.isFinite(updatedAt) && updatedAt > now - windowMs;
}

function sameUserCounts(
  previous: Record<string, number> | null,
  next: Record<string, number>,
): boolean {
  if (previous === null) {
    return false;
  }
  const previousKeys = Object.keys(previous);
  const nextKeys = Object.keys(next);
  return (
    previousKeys.length === nextKeys.length &&
    nextKeys.every((modeName) => previous[modeName] === next[modeName])
  );
}

function roomActivityState(room: Room) {
  const activityState = structuredClone(room);
  delete activityState.updatedAt;
  delete activityState.userCount;
  for (const user of activityState.users) {
    delete user.updatedAt;
    delete user.away;
  }
  return activityState;
}

function roomActivityChanged(previousRoom: Room, nextRoom: Room): boolean {
  return !isDeepStrictEqual(
    roomActivityState(previousRoom),
    roomActivityState(nextRoom),
  );
}

/** Plays the computer players of some games in place of the built-in bot. */
export interface BotPlayer {
  /** Whether it plays at a table with these players. The answer must stay the same during a game. */
  plays(players: readonly { isBot?: boolean }[]): boolean;
  /** The move of `playerId`. `path` names the room. If it fails, the built-in bot moves. */
  decide(path: string, game: Game, playerId: number): Promise<Command>;
  /** Shows it every state of its games, also between its own moves. */
  see?(path: string, game: Game): void;
  close?(): Promise<void>;
}

/** The answer of a mod, which must be ready before anything is saved. */
function requireSync<Answer>(action: string, answer: Answer): Answer {
  if (answer instanceof Promise) {
    answer.catch(() => {});
    throw new Error(`Action "${action}" must not be async`);
  }
  return answer;
}

export class RoomService {
  constructor(
    readonly store: Store,
    {
      random = new Random(),
      mods = new ModRegistry(),
      openBattle: open = openBattle,
      botPlayer,
    }: {
      random?: Random;
      mods?: ModRegistry;
      openBattle?: BattleOpener;
      botPlayer?: BotPlayer;
    } = {},
  ) {
    this.random = random;
    this.mods = mods;
    this.openBattle = open;
    this.botPlayer = botPlayer;
    this.refreshSetups();
    this.publishUserCounts();
  }

  /** Who has which room open. */
  readonly presence = new Presence();
  readonly random: Random;
  readonly mods: ModRegistry;
  private readonly openBattle: BattleOpener;
  private readonly botPlayer?: BotPlayer;
  /** Rooms where the bot player is thinking. */
  private readonly thinking = new Set<string>();
  lastUserCountPublishAt = 0;

  path(mode: string, roomId: string) {
    return `modes/${mode}/rooms/${roomId}`;
  }

  protected variant(mode: string, room: Room): Variant {
    return this.mods.variant(mode, room.setup);
  }

  /** Brings the rooms saved by an earlier start in line with the mods that are loaded now. */
  protected refreshSetups(): void {
    for (const [path, storedRoom] of this.store.roomDocuments()) {
      const mode = path.split('/')[1];
      if (!storedRoom.setup || !this.mods.hasMode(mode)) {
        continue;
      }
      const room = this.store.getRoomForUpdate(path)!;
      try {
        room.setup = this.variant(mode, room).setup;
      } catch (error) {
        // The mods changed, and the settings of this room no longer work with them.
        console.error(`${path} goes back to the usual mods:`, error);
        delete room.setup;
      }
      this.store.set(path, room);
    }
  }

  /** What a mod keeps about a player apart from any room, for example wins. `change` is added to it. */
  playerData(mod: string, userId: string, change?: Record<string, unknown>): Record<string, any> {
    const path = playerDataPath(mod, userId);
    const data = { ...this.pendingPlayerData?.get(path) ?? this.store.get(path), ...change };
    // A bot may still finish a game for a player whose account is gone.
    if (change && !this.store.deletedUsers.has(userId)) {
      if (this.pendingPlayerData) {
        this.pendingPlayerData.set(path, data);
      } else {
        this.store.set(path, data);
        this.store.save();
      }
    }
    return data;
  }

  /** What `playerData` wrote during an action, which is only saved if the action goes through. */
  private pendingPlayerData?: Map<string, Record<string, any>>;

  protected holdPlayerData<Result>(run: () => Result): Result {
    if (this.pendingPlayerData) {
      return run();
    }
    const pending = this.pendingPlayerData = new Map();
    let result: Result;
    try {
      result = run();
    } finally {
      this.pendingPlayerData = undefined;
    }
    pending.forEach((data, path) => this.store.set(path, data));
    if (pending.size > 0) {
      this.store.save();
    }
    return result;
  }

  publish(
    mode: string,
    roomId: string,
    room: Room,
    refreshRoomActivity = true,
  ) {
    const path = this.path(mode, roomId);
    room.userCount = room.users.length;
    if (refreshRoomActivity) {
      room.updatedAt = new Date().toISOString();
    }
    const deniedUserIds = this.store.rooms.get(path)?.banned ?? [];
    if (deniedUserIds.length) {
      room.deniedUserIds = [...deniedUserIds];
    } else {
      delete room.deniedUserIds;
    }
    this.store.set(path, room);
    this.store.save();
    if (room.game) {
      this.botPlayerOf(room, mode)?.see?.(path, structuredClone(room.game));
    }
  }

  publishUserCounts(now = Date.now()) {
    const counts = Object.fromEntries(Object.keys(this.mods.modes).map((mode) => [mode, 0]));
    const queueUsers = new Map<string, Set<string>>();
    for (const [path, storedRoom] of this.store.roomDocuments()) {
      const mode = path.split('/')[1];
      if (!this.mods.hasMode(mode)) {
        continue;
      }
      const base = this.mods.modes[mode].base;
      if (!isRoomActive(storedRoom, now, COUNT_ACTIVITY_WINDOWS_MS[base])) {
        continue;
      }
      if (base === 'duel') {
        const users = queueUsers.get(mode) ?? new Set();
        storedRoom.users.forEach((user) => users.add(user.id));
        queueUsers.set(mode, users);
      } else {
        counts[mode] += storedRoom.users.length;
      }
    }
    for (const [mode, users] of queueUsers) {
      counts[mode] = users.size;
    }
    this.lastUserCountPublishAt = now;
    const previous = this.store.get<Record<string, number>>(
      'status/user_count',
    );
    if (sameUserCounts(previous, counts)) {
      return false;
    }
    this.store.set('status/user_count', counts);
    this.store.save();
    return true;
  }

  refreshUserCounts(now = Date.now()) {
    if (
      now - this.lastUserCountPublishAt <
      USER_COUNT_REFRESH_INTERVAL_MS
    ) {
      return false;
    }
    this.publishUserCounts(now);
    return true;
  }

  invoke(action: string, userId: string, input: unknown = {}): object | null {
    return this.holdPlayerData(() => this.runAction(action, userId, input));
  }

  private runAction(action: string, userId: string, input: unknown): object | null {
    const query = this.mods.query(action);
    if (query) {
      return requireSync(action, query({ rooms: this, userId, data: (input as RoomPayload | null)?.data })) ?? null;
    }
    const payload = parseRoomPayload(action, input, this.mods);
    if (action === 'update-account') {
      return null;
    }
    if (action === 'get-record') {
      return this.getRecord(payload.mode!, userId);
    }
    if (action === 'create-room') {
      return this.createRoom(userId, payload);
    }
    const { mode, roomId } = payload;
    requireValue(typeof mode === 'string');
    requireValue(typeof roomId === 'string');
    const path = this.path(mode, roomId);
    const room = this.store.getRoomForUpdate(path);
    requireValue(room, 404);
    const previousRoom = structuredClone(room);
    const roomMetadata = structuredClone(this.store.rooms.get(path));
    requireValue(roomMetadata, 404);
    const base = this.mods.modes[mode].base;
    if (!this.mods.action(action)) {
      requireModeAction(base, action);
    }
    const { setup } = this.variant(mode, room);
    const { rules } = setup;
    let result: object | null = null;
    if (action === 'leave-room') {
      const isRoomMember = room.users.some((user) => user.id === userId);
      if (!isRoomMember) {
        return null;
      }
    }
    if (action === 'join-room') {
      this.joinRoom(room, base, userId, payload, roomMetadata.banned);
    } else {
      const member = room.users.find((user) => user.id === userId);
      requireValue(member, 403);
      if (ownerOnlyActions.has(action)) {
        requireValue(roomMetadata.owner === userId, 403);
      }
      if (action === 'kick-user' && this.hasExplicitKickTarget(payload)) {
        requireValue(roomMetadata.owner === userId, 403);
      }
      switch (action) {
        case 'leave-room':
          // Nobody else is in a training.
          if (base === 'training') {
            this.deleteRoom(path);
            return null;
          }
          this.removeMember(room, mode, userId);
          break;
        case 'keep-alive':
          touchMember(member, base);
          break;
        case 'kick-user': {
          if (this.hasExplicitKickTarget(payload)) {
            const kickedUserId = payload.userId as string;
            this.removeMember(room, mode, kickedUserId);
            roomMetadata.banned.push(kickedUserId);
            break;
          }
          if (!this.kickTimedOutPlayer(room, mode, userId)) {
            return null;
          }
          break;
        }
        case 'make-entry':
          makeEntry(room, userId, payload.team ?? 0, rules);
          touchMember(member);
          break;
        case 'cancel-entry':
          if (!room.game) {
            room.entries = (room.entries ?? []).filter(
              (entry) => entry.userId !== userId,
            );
          }
          touchMember(member);
          break;
        case 'shuffle-teams':
          shuffleTeams(room, this.random, rules);
          break;
        case 'set-tiebreak':
          setTiebreak(room, payload.gf ?? 0, rules);
          break;
        case 'set-mods':
          this.setMods(room, mode, payload);
          break;
        case 'set-room-locked':
          if (payload.isLocked === true) {
            room.isLocked = true;
          } else {
            delete room.isLocked;
          }
          break;
        case 'reset-game':
          // Players who left a finished game stay in the room, so a queue would start again with them.
          requireValue(room.game?.isOver && !this.isAddedQueue(mode), 403);
          delete room.game;
          break;
        case 'start-game':
          if (base === 'training' && room.game) {
            return null;
          }
          this.startGame(room, mode, member, payload);
          break;
        case 'submit-command': {
          requireValue(room.game, 403);
          if (payload.updateCount !== undefined) {
            requireValue(payload.updateCount === room.game.updateCount);
          }
          this.openRoomBattle(room, mode).submit(userId, payload.command, !this.botPlayerOf(room, mode));
          touchMember(member, base);
          this.resetRoomSettingsAfterGame(room, mode);
          this.finishGame(room, mode);
          break;
        }
        case 'post-message':
          this.postMessage(path, room, userId, payload, rules);
          break;
        default: {
          const modAction = this.mods.action(action);
          requireValue(modAction);
          requireValue(setup.mods.includes(action.split(':')[0]), 403);
          const wasOver = room.game?.isOver;
          const answer = requireSync(action, modAction({
            rooms: this,
            room,
            member,
            isOwner: roomMetadata.owner === userId,
            mode,
            setup,
            data: payload.data,
            battle: (change) => this.changeBattle(room, mode, change),
          }));
          // Ratings and player data are saved apart from the room, so only once nothing can be refused.
          if (!wasOver) {
            this.finishGame(room, mode);
          }
          result = answer ?? null;
          touchMember(member, base);
        }
      }
    }
    this.passOwnership(room, roomMetadata);
    this.store.rooms.set(path, roomMetadata);
    this.publish(
      mode,
      roomId,
      room,
      roomActivityChanged(previousRoom, room),
    );
    return result;
  }

  /** The next member owns a room whose owner is gone. Nobody could unlock it without members. */
  private passOwnership(room: Room, metadata: { owner: string }): void {
    if (room.users.length === 0 && !room.game) {
      delete room.isLocked;
    }
    if (room.users.length > 0 && !room.users.some((user) => user.id === metadata.owner)) {
      metadata.owner = room.users[0].id;
    }
  }

  /** Shows who is away, drops them after a while, and deletes rooms that nobody uses anymore. */
  checkPresence(now = Date.now()): void {
    for (const [path, room] of this.store.readRooms()) {
      try {
        this.holdPlayerData(() => this.checkRoomPresence(path, room, now));
      } catch (error) {
        console.error(`Error checking who is in ${path}:`, error);
      }
    }
  }

  private checkRoomPresence(path: string, storedRoom: Readonly<Room>, now: number): void {
    const [, mode, , roomId] = path.split('/');
    if (!this.mods.hasMode(mode)) {
      return;
    }
    const { game, users } = storedRoom;
    const absences = new Map(users.map(({ id }) => [id, this.presence.absence(path, id, now)]));
    const emptiness = this.presence.emptiness(path, [...absences.keys()], now);
    if (this.mods.modes[mode].base === 'training') {
      const isAbandoned = [...absences.values()].every((absence) => absence >= ABSENCE_LIMITS.training);
      if (users.length > 0 ? isAbandoned : emptiness >= ABSENCE_LIMITS.emptyRoom) {
        this.deleteRoom(path);
      }
      return;
    }
    if (emptiness >= ABSENCE_LIMITS.emptyRoom && (!game || game.isOver)) {
      this.deleteRoom(path);
      return;
    }
    const isAway = (userId: string) => absences.get(userId)! >= ABSENCE_LIMITS.shown;
    const dropped = users.filter(({ id }) => absences.get(id)! >= this.absenceLimit(storedRoom, mode, id));
    if (dropped.length === 0 && users.every(({ id, away = false }) => away === isAway(id))) {
      return;
    }
    const room = this.store.getRoomForUpdate(path)!;
    for (const user of room.users) {
      if (isAway(user.id)) {
        user.away = true;
      } else {
        delete user.away;
      }
    }
    for (const { id } of dropped) {
      this.dropMember(room, mode, id);
    }
    const metadata = structuredClone(this.store.rooms.get(path));
    if (metadata) {
      this.passOwnership(room, metadata);
      this.store.rooms.set(path, metadata);
    }
    this.publish(mode, roomId, room, false);
  }

  protected deleteRoom(path: string): void {
    this.presence.forgetRoom(path);
    this.store.deleteRoom(path);
    this.store.save();
  }

  /** How long a member can be gone before `dropMember`, in milliseconds. */
  protected absenceLimit({ game }: Readonly<Room>, mode: string, userId: string): number {
    if (!game) {
      return this.mods.modes[mode].base === 'duel' ? ABSENCE_LIMITS.queue : ABSENCE_LIMITS.room;
    }
    const player = game.players.find((candidate) => candidate.userId === userId);
    return player && !player.dead && !player.isBot && !game.isOver ? ABSENCE_LIMITS.battle : ABSENCE_LIMITS.room;
  }

  /** Removes somebody who was away for too long. Their page joins again once it is back. */
  protected dropMember(room: Room, mode: string, userId: string): void {
    // Queues move on without them.
    if (room.game || this.mods.modes[mode].base !== 'duel') {
      room.droppedUserIds = [...(room.droppedUserIds ?? []).filter((id) => id !== userId), userId];
    }
    this.removeMember(room, mode, userId);
  }

  getRecord(mode: string, userId: string): { rating: number; gameCount: number } {
    const record = this.store.get<DuelRecord>(recordPath(mode, userId));
    return {
      rating: typeof record?.rating === 'number' ? record.rating : 0,
      gameCount: typeof record?.gameCount === 'number' ? record.gameCount : 0,
    };
  }

  /** Every member receives the resulting mods, rules and cards with the room. */
  protected setMods(room: Room, mode: string, { mods, settings }: RoomPayload): void {
    requireValue(mods && !room.game);
    try {
      room.setup = this.mods.variant(mode, { mods, settings }).setup;
    } catch (error) {
      console.error(`Mods ${mods.join(', ')} do not work together:`, error);
      throw new HttpError(400);
    }
    const { maxPlayers, maxTeams, tiebreakValues } = room.setup.rules;
    room.entries = room.entries?.filter(({ team }) => team <= maxTeams).slice(0, maxPlayers);
    if (room.tiebreakGF != null && !tiebreakValues.includes(room.tiebreakGF)) {
      this.resetTiebreak(room, mode);
    }
  }

  protected resetTiebreak(room: Room, mode: string): void {
    const gf = defaultTiebreak(this.variant(mode, room).setup.rules);
    if (gf === null) {
      delete room.tiebreakGF;
    } else {
      room.tiebreakGF = gf;
    }
  }

  protected joinRoom(
    room: Room,
    mode: string,
    userId: string,
    payload: RoomPayload,
    bannedUserIds: readonly string[],
  ): void {
    const isReturningPlayer = room.game?.players.some(
      (player) => player.userId === userId,
    ) ?? false;
    requireValue(
      typeof payload.userName === 'string' && payload.userName.length > 0,
    );
    requireValue(
      !bannedUserIds.includes(userId) &&
        (!room.isLocked || isReturningPlayer || room.droppedUserIds?.includes(userId)) &&
        !room.users.some(
          (user) => user.id !== userId && user.name === payload.userName,
        ),
      403,
    );
    let joinedMember = room.users.find((user) => user.id === userId);
    if (!joinedMember) {
      joinedMember = { id: userId, name: payload.userName };
      room.users.push(joinedMember);
    }
    touchMember(joinedMember, mode);
    delete joinedMember.away;
    if (room.droppedUserIds?.includes(userId)) {
      room.droppedUserIds = room.droppedUserIds.filter((id) => id !== userId);
      if (room.droppedUserIds.length === 0) {
        delete room.droppedUserIds;
      }
    }
    const player = room.game?.players.find(
      (candidatePlayer) => candidatePlayer.userId === userId,
    );
    if (player && !room.game?.isOver) {
      delete player.isBot;
    }
  }

  protected removeMember(room: Room, mode: string, userId: string): void {
    room.users = room.users.filter((user) => user.id !== userId);
    room.entries = room.entries?.filter((entry) => entry.userId !== userId);
    const player = room.game?.players.find(
      (candidatePlayer) => candidatePlayer.userId === userId,
    );
    if (!player) {
      return;
    }
    player.isBot = true;
    if (!room.game || room.game.isOver) {
      return;
    }
    const battle = this.openRoomBattle(room, mode);
    if (battle.expectedCommandPlayerId === player.id) {
      this.stepRoomBots(battle);
      this.finishGame(room, mode);
      this.resetRoomSettingsAfterGame(room, mode);
    }
  }

  protected hasExplicitKickTarget(payload: RoomPayload): boolean {
    return typeof payload.userId === 'string' && payload.userId.length > 0;
  }

  /** Without `requestingUserId`, the server itself noticed. */
  protected kickTimedOutPlayer(
    room: Room,
    mode: string,
    requestingUserId?: string,
  ): boolean {
    const game = room.game;
    const base = this.mods.modes[mode].base;
    if (!game || game.isOver || base === 'training') {
      return false;
    }
    const turnTimeoutMs = this.variant(mode, room).setup.rules.turnSeconds * 1000;
    const turnStartedAt = Date.parse(game.updatedAt ?? '');
    const elapsedTurnMs = Date.now() - turnStartedAt;
    if (
      !Number.isFinite(turnStartedAt) ||
      elapsedTurnMs < turnTimeoutMs + TURN_TIMEOUT_GRACE_MS
    ) {
      return false;
    }
    const battle = this.openRoomBattle(room, mode);
    const expectedPlayer = battle.findPlayer(battle.expectedCommandPlayerId);
    if (
      !expectedPlayer?.userId ||
      expectedPlayer.isBot ||
      expectedPlayer.userId === requestingUserId
    ) {
      return false;
    }
    const member = room.users.find((user) => user.id === expectedPlayer.userId);
    if (!member) {
      return false;
    }
    if (member.away) {
      this.dropMember(room, mode, member.id);
      return true;
    }
    if (requestingUserId === undefined && elapsedTurnMs < turnTimeoutMs + UNREPORTED_TURN_TIMEOUT_GRACE_MS) {
      return false;
    }
    this.removeMember(room, mode, member.id);
    return true;
  }

  /** Mods bring their own engine. The other rooms have that of the server. */
  protected engineOf(room: Room, mode: string): BattleOpener {
    const { BattleClass, setup } = this.variant(mode, room);
    return setup.mods.length === 0 ? this.openBattle : (game, random) => new BattleClass(game, random);
  }

  /** The bot player when it plays in this room. It knows only the original cards and rules, but mods can bring their own. */
  protected botPlayerOf(room: Room, mode: string, players: readonly { isBot?: boolean }[] = room.game!.players): BotPlayer | null {
    return this.botPlayer && this.variant(mode, room).setup.mods.length === 0 && this.botPlayer.plays(players) ? this.botPlayer : null;
  }

  protected openRoomBattle(room: Room, mode: string): Battle {
    return this.engineOf(room, mode)(room.game!, this.random);
  }

  protected resetRoomSettingsAfterGame(room: Room, mode: string): void {
    if (this.mods.modes[mode].base === 'private' && room.game?.isOver) {
      this.resetTiebreak(room, mode);
      delete room.isLocked;
    }
  }

  protected stepRoomBots(battle: Battle): void {
    this.publishBattleEvents(battle, () => battle.stepBots());
  }

  protected changeBattle(room: Room, mode: string, change: (battle: Battle) => void): void {
    requireValue(room.game && !room.game.isOver, 403);
    const battle = this.openRoomBattle(room, mode);
    this.publishBattleEvents(battle, () => {
      change(battle);
      battle.pruneEmptyWireFields();
    });
    this.resetRoomSettingsAfterGame(room, mode);
  }

  /** Clients play `events` once per `updateCount`, so a change without events keeps the last ones. */
  protected publishBattleEvents(battle: Battle, change: () => void): void {
    const game = battle.game;
    const previousEvents = game.events;
    game.events = [];
    change();
    if (game.events.length > 0) {
      game.updateCount++;
      game.updatedAt = new Date().toISOString();
    } else {
      game.events = previousEvents;
    }
  }

  protected startGame(
    room: Room,
    mode: string,
    member: Room['users'][number],
    payload: RoomPayload,
  ): void {
    const base = this.mods.modes[mode].base;
    if (room.game) {
      requireValue(base === 'training');
      return;
    }
    const users = this.lineup(room, mode, member, payload);
    if (users === null) {
      return;
    }
    room.tiebreakGF =
      base === 'training'
        ? (payload.gf ?? null)
        : (room.tiebreakGF ?? null);
    room.game = startBattle(users, {
      random: this.random,
      tiebreakGF: room.tiebreakGF,
      stepBots: !this.botPlayerOf(room, mode, users),
      BattleClass: this.variant(mode, room).BattleClass,
      open: this.engineOf(room, mode),
    });
    // The time of the first turn counts too.
    room.game.updatedAt = new Date().toISOString();
    delete room.entries;
  }

  /** Chooses who plays, or returns null when the game cannot start. The `payload` is what `member` sent. */
  lineup(
    room: Room,
    mode: string,
    member: Room['users'][number],
    payload: RoomPayload,
  ): StartUser[] | null {
    const { rules } = this.variant(mode, room).setup;
    return selectGameUsers(room, this.mods.modes[mode].base, member, payload, this.random, rules);
  }

  protected postMessage(
    path: string,
    room: Room,
    userId: string,
    payload: RoomPayload,
    { maxChatLength, maxTeams }: Readonly<Rules>,
  ): void {
    requireValue(typeof payload.text === 'string');
    const text = payload.text;
    const textCodePointCount = Array.from(text).length;
    const hasEdgeWhitespace = CHAT_MESSAGE_EDGE_WHITESPACE.test(text);
    requireValue(
      text.length > 0 &&
        textCodePointCount <= maxChatLength &&
        !hasEdgeWhitespace,
    );
    const team = payload.team ?? 0;
    const player = room.game?.players.find(
      (candidatePlayer) => candidatePlayer.userId === userId,
    );
    // Mods can set teams that nobody chooses in the lobby.
    requireValue(
      Number.isInteger(team) &&
        team >= 0 &&
        (team <= maxTeams || team === player?.team),
    );
    if (team !== 0) {
      if (!player || player.team !== team) {
        return;
      }
    }
    const channel = team === 0 ? 'all' : `team${team}`;
    this.store.set(`${path}/messages/${channel}`, {
      userId,
      text,
      updatedAt: new Date().toISOString(),
    });
  }

  createRoom(userId: string, { mode, userName, password, lang, mods, settings }: RoomPayload) {
    requireValue(typeof mode === 'string');
    requireValue(
      typeof userName === 'string' &&
        userName.length > 0 &&
        userName.length <= 100,
    );
    const base = this.mods.modes[mode].base;
    if (base === 'private') {
      requireValue(typeof password === 'string' && password.length > 0);
      for (const [path, room] of this.store.roomDocuments()) {
        if (
          path.startsWith(`modes/${mode}/rooms/`) &&
          !path.includes('/messages/') &&
          room.password === password
        ) {
          return {
            roomId: path.split('/')[3],
          };
        }
      }
    }
    const language = allLanguages.find((language) => language.key === lang)?.key ?? 'en';
    if (base === 'duel') {
      if (this.isAddedQueue(mode)) {
        this.leaveQueue(mode, userId);
      }
      const { room, roomId } = findQueueRoom(
        this.store, mode, userId, userName, this.mods.modes[mode].matchmaking,
        (path, waitingUserId) => this.presence.isWaiting(path, waitingUserId),
      ) ?? {};
      if (room && roomId) {
        room.users.push({ id: userId, name: userName });
        Object.assign(this.store.rooms.get(this.path(mode, roomId))?.queueLanguages ?? {}, { [userId]: language });
        if (room.users.length >= (this.mods.modes[mode].matchmaking.players ?? 2)) {
          this.startQueuedGame(room, mode, roomId);
        }
        this.publish(mode, roomId, room);
        return { roomId };
      }
    }
    const roomId = createRandomId(20);
    const path = this.path(mode, roomId);
    const creator: Room['users'][number] = {
      id: userId,
      name: userName,
    };
    touchMember(creator, base);
    const room: Room = {
      users: [creator],
    };
    if (base === 'private') {
      Object.assign(room, {
        password,
        entries: [],
      });
      this.resetTiebreak(room, mode);
    }
    if (base === 'training' && mods) {
      try {
        this.setMods(room, mode, { mods, settings });
      } catch {
        // The player chose them on another day. Without them there is still a room to choose again.
      }
    }
    this.store.rooms.set(path, {
      owner: userId,
      banned: [],
      ...(base === 'duel' ? { queueLanguages: { [userId]: language }, queuedSince: Date.now() } : {}),
    });
    this.publish(mode, roomId, room);
    return {
      roomId: roomId,
    };
  }

  protected startQueuedGame(room: Room, mode: string, roomId: string): void {
    const users = this.queueLineup(room, mode, roomId);
    if (users === null) {
      return;
    }
    const { tiebreakGF = 150 } = this.mods.modes[mode].matchmaking;
    room.game = startBattle(users, {
      random: this.random,
      tiebreakGF,
      BattleClass: this.variant(mode, room).BattleClass,
    });
    room.game.updatedAt = new Date().toISOString();
  }

  /** Like `lineup`, for the players who waited together. Bots take the places that are still free. */
  queueLineup(room: Room, mode: string, roomId: string): StartUser[] | null {
    const { players = 2, rated = true } = this.mods.modes[mode].matchmaking;
    const languages = this.store.rooms.get(this.path(mode, roomId))?.queueLanguages ?? {};
    const users = queuedPlayers(this.store, mode, room, languages, rated, this.random);
    if (users.length >= players) {
      return users;
    }
    const names = users.flatMap(({ name, alias }) => [name, alias ?? name]);
    const language = languages[room.users.at(-1)!.id] ?? 'en';
    return [...users, ...createTrainingBots(players - users.length, names, this.random, language)];
  }

  /** Royal Duel keeps the behavior of the official server where added queues are stricter. */
  protected isAddedQueue(mode: string): boolean {
    return mode !== 'duel' && this.mods.modes[mode].base === 'duel';
  }

  /** Gives up the places of a player who queues again, for example after a reload. */
  protected leaveQueue(mode: string, userId: string): void {
    for (const [path, { game, users }] of this.store.roomDocuments()) {
      if (path.startsWith(`modes/${mode}/rooms/`) && !game && users.some((user) => user.id === userId)) {
        const room = this.store.getRoomForUpdate(path)!;
        room.users = room.users.filter((user) => user.id !== userId);
        this.publish(mode, path.split('/')[3], room, false);
      }
    }
  }

  /**
   * Gives the free places of a waiting room to bots. The time runs from the first player,
   * whose client leaves soon after, and not from the latest one.
   */
  protected fillQueueRoom(storedRoom: Room, path: string): void {
    const [, mode, , roomId] = path.split('/');
    const { botsAfterSeconds } = this.mods.modes[mode].matchmaking;
    const queuedSince = this.store.rooms.get(path)?.queuedSince;
    if (botsAfterSeconds === undefined || queuedSince === undefined || storedRoom.users.length === 0
      || Date.now() - queuedSince < botsAfterSeconds * 1000) {
      return;
    }
    const room = this.store.getRoomForUpdate(path)!;
    this.startQueuedGame(room, mode, roomId);
    if (room.game) {
      this.publish(mode, roomId, room);
    }
  }

  /** Runs after every change that can end a game. A finished game accepts no more changes. */
  protected finishGame(room: Room, mode: string): void {
    const { game } = room;
    if (!game?.isOver) {
      return;
    }
    if (this.mods.isRated(mode)) {
      this.recordDuel(game, mode);
    }
    const { setup } = this.variant(mode, room);
    for (const id of setup.mods) {
      try {
        this.mods.mods.get(id)?.onGameOver?.({ rooms: this, room, mode, game, setup, winners: winningPlayers(game) });
      } catch (error) {
        console.error(`Mod "${id}" failed after a game:`, error);
      }
    }
  }

  recordDuel(game: Game, mode = 'duel') {
    recordDuel(this.store, game, mode);
  }

  advanceBotTurns() {
    for (const [path, storedRoom] of this.store.roomDocuments()) {
      try {
        if (!storedRoom.game) {
          this.fillQueueRoom(storedRoom, path);
          continue;
        }
        if (storedRoom.game.isOver) {
          continue;
        }
        const [, mode] = path.split('/');
        const botPlayer = this.botPlayerOf(storedRoom, mode);
        if (botPlayer) {
          void this.askBotPlayer(botPlayer, path, storedRoom);
        } else {
          this.playBotTurn(path);
        }
      } catch (error) {
        console.error(`Error advancing bot turns for room ${path}:`, error);
      }
    }
  }

  private async askBotPlayer(botPlayer: BotPlayer, path: string, storedRoom: Room): Promise<void> {
    if (this.thinking.has(path)) {
      return;
    }
    this.thinking.add(path);
    try {
      const seen = structuredClone(storedRoom.game!);
      const battle = this.openRoomBattle({ ...storedRoom, game: seen }, path.split('/')[1]);
      const player = battle.findPlayer(battle.expectedCommandPlayerId);
      if (!player?.isBot) {
        const [, mode, , roomId] = path.split('/');
        const room = this.store.getRoomForUpdate(path)!;
        if (this.kickTimedOutPlayer(room, mode)) {
          this.publish(mode, roomId, room);
        }
        return;
      }
      // Nobody decides for a confused player.
      if ((player.confusionCount ?? 0) > 0 && !battle.attack) {
        this.playBotTurn(path);
        return;
      }
      let command: Command | undefined;
      try {
        command = await botPlayer.decide(path, seen, player.id);
      } catch (error) {
        console.error(`Bot player failed in ${path}:`, error);
      }
      this.playBotTurn(path, { playerId: player.id, updateCount: seen.updateCount, command });
    } catch (error) {
      console.error(`Error advancing bot turns for room ${path}:`, error);
    } finally {
      this.thinking.delete(path);
    }
  }

  /** Plays `chosen`, which was decided on an earlier look at the game, or the move of the built-in bot. */
  private playBotTurn(
    path: string,
    chosen?: { playerId: number; updateCount: number; command?: Command },
  ): void {
    try {
      const room = this.store.getRoomForUpdate(path);
      if (!room?.game || room.game.isOver) {
        return;
      }
      const game = room.game;
      if (chosen && chosen.updateCount !== game.updateCount) {
        return;
      }
      const [, mode, , roomId] = path.split('/');
      const battle = this.openRoomBattle(room, mode);
      const botChoice = chosen?.command
        ? { player: battle.requirePlayer(chosen.playerId), command: chosen.command }
        : battle.botCommand();
      if (!botChoice) {
        if (this.kickTimedOutPlayer(room, mode)) {
          this.publish(mode, roomId, room);
        }
        return;
      }
      try {
        battle.submitPlayerCommand(botChoice.player.id, botChoice.command);
      } catch (error) {
        if (!(error instanceof HttpError)) {
          console.error(`Error executing bot command in ${path}:`, error);
        } else if (chosen?.command) {
          console.error(`Bot player chose an illegal move in ${path}`);
          this.playBotTurn(path);
        }
        return;
      }
      this.finishGame(room, mode);
      this.resetRoomSettingsAfterGame(room, mode);
      this.publish(mode, roomId, room);
    } catch (error) {
      console.error(`Error advancing bot turns for room ${path}:`, error);
    }
  }
}
