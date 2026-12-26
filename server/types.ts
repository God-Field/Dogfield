
import type { RoomSetup, SettingValues } from '../src/domain/mod-content.ts';

export type Stat = 'hp' | 'mp' | 'cp';

export interface Slot {
  id: number;
  modelId: number;
  fakeModelId?: number;
  used?: boolean;
}
export interface StartUser {
  name: string;
  userId?: string;
  team?: number;
  isBot?: boolean;
  alias?: string;
  rating?: number;
}
export interface Player extends StartUser {
  id: number;
  hp: number;
  mp: number;
  cp: number;
  items: Slot[];
  curses?: string[];
  guardian?: string;
  dead?: boolean;
  confusionCount?: number;
  ratingGain?: number;
}
export interface AttackItemSummary {
  modelId: number;
  name?: string;
  category?: string;
  commandType?: string;
}

export interface Attack {
  playerId: number;
  itemModelIds: number[];
  items?: AttackItemSummary[];
  targetPlayerId?: number;
  guardian?: string;
  atk?: number;
  hitRate?: number;
  mp?: number;
  cp?: number;
  buyingItemModelId?: number;
  buyingItemId?: number;
  reversed?: boolean;
}
export interface GameEvent {
  action: string;
  /** Only whoever can see the hand of this player gets the event. */
  secretOf?: number;
  [field: string]: unknown;
}
export interface DyingAttack {
  playerId: number;
  itemId: number;
  modelId: number;
}
export interface Game {
  /** State that mods keep for this game, by mod ID. Every client can read it. */
  mods?: Record<string, unknown>;
  /** The same, but no client can read it. */
  secrets?: Record<string, unknown>;
  players: Player[];
  gf: number;
  attackTurnPlayerId: number;
  events: GameEvent[];
  updateCount: number;
  attacks?: Attack[];
  tiebreakGF?: number;
  isOver?: boolean;
  /** The highest ID so far, once somebody joined after the start. */
  lastPlayerId?: number;
  updatedAt?: string;
  diseasePlayerId?: number;
  guardianPlayerIds?: number[];
  dyingPlayerIds?: number[];
  serverTurn?: {
    diseaseDone?: boolean;
    guardians?: number[];
    dyingAttacks?: DyingAttack[];
    turnDeaths?: number[];
    buyingItemId?: number;
    sellingItemId?: number;
  };
}
export interface Command {
  itemIds?: number[];
  targetPlayerId?: number;
  bought?: boolean;
  mp?: number;
  cp?: number;
}
export interface Room {
  /** The mods, settings and rules that the owner chose. Rooms without it use those of their mode. */
  setup?: RoomSetup;
  /** State that mods keep across games, by mod ID. Every client can read it. */
  mods?: Record<string, unknown>;
  users: {
    id: string;
    name: string;
    updatedAt?: string;
    /** They closed the game or lost the connection, and are dropped soon. */
    away?: boolean;
  }[];
  /** Dropped because they were away for too long. Unlike whoever left or was kicked, they can come back. */
  droppedUserIds?: string[];
  entries?: {
    userId: string;
    team: number;
  }[];
  game?: Game;
  password?: string;
  tiebreakGF?: number | null;
  isLocked?: boolean;
  deniedUserIds?: string[];
  userCount?: number;
  updatedAt?: string;
}
export interface RoomPayload {
  mode?: string;
  roomId?: string;
  lang?: string;
  userName?: string;
  password?: string;
  userId?: string;
  team?: number;
  gf?: number | null;
  isLocked?: boolean;
  playerCount?: number;
  updateCount?: number;
  text?: string;
  command?: Command;
  mods?: string[];
  settings?: SettingValues;
  /** Argument of a mod action. */
  data?: unknown;
}
export interface DuelRecord {
  userName: string;
  rating: number;
  gameCount: number;
  matchedUserIds: (string | undefined)[];
  updatedAt: string;
  rankingExpireAt: string;
}
export type StoredDocument =
  | Room
  | DuelRecord
  | {
      [field: string]: unknown;
    };
