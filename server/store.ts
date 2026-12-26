import { readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { EventEmitter } from 'node:events';
import type { StoredDocument, Room, DuelRecord, Game } from './types.ts';
interface RoomMetadata {
  owner: string;
  banned: string[];
  /** Languages of players who wait for a match, by user ID. */
  queueLanguages?: Record<string, string>;
  /** When the first of them came, in milliseconds. */
  queuedSince?: number;
}

interface SavedState {
  docs: [string, StoredDocument][];
  accounts: [
    string,
    {
      uid: string;
    },
  ][];
  rooms: [string, RoomMetadata][];
  gameStates?: [string, Game['serverTurn']][];
  gameSecrets?: [string, Game['secrets']][];
  contentKey?: string;
}

const isRoomPath = (path: string) =>
  /^modes\/[^/]+\/rooms\/[^/]+$/.test(path);
export class Store extends EventEmitter {
  private docs = new Map<string, StoredDocument>();
  accounts = new Map<
    string,
    {
      uid: string;
    }
  >();
  /** Since the server started. Their seats in rooms can outlive them. */
  readonly deletedUsers = new Set<string>();
  rooms = new Map<string, RoomMetadata>();
  private gameStates = new Map<string, Game['serverTurn']>();
  private gameSecrets = new Map<string, Game['secrets']>();
  private contentKey = '';
  constructor(readonly file: string | null = null) {
    super();
    if (file) {
      try {
        const data: SavedState = JSON.parse(readFileSync(file, 'utf8'));
        this.docs = new Map(data.docs);
        this.accounts = new Map(data.accounts);
        this.rooms = new Map(data.rooms);
        this.gameStates = new Map(data.gameStates ?? []);
        this.gameSecrets = new Map(data.gameSecrets ?? []);
        this.contentKey = data.contentKey ?? '';
      } catch (error) {
        if (!(
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        )) {
          throw error;
        }
      }
    }
  }

  get<Document extends StoredDocument = StoredDocument>(
    path: string,
  ): Document | null {
    const document = this.docs.get(path);
    return document === undefined ? null : structuredClone(document) as Document;
  }

  /** Store and publish a snapshot without mutating the supplied document. */
  set(path: string, value: StoredDocument) {
    const snapshot = structuredClone(value);
    if (isRoomPath(path)) {
      const room = snapshot as Room;
      if (room.game?.serverTurn === undefined) {
        this.gameStates.delete(path);
      } else {
        this.gameStates.set(path, structuredClone(room.game.serverTurn));
        delete room.game.serverTurn;
      }
      if (room.game?.secrets === undefined) {
        this.gameSecrets.delete(path);
      } else {
        this.gameSecrets.set(path, room.game.secrets);
        delete room.game.secrets;
      }
      if (room.game?.attacks) {
        for (const attack of room.game.attacks) {
          delete (attack as { serverTurn?: unknown }).serverTurn;
        }
      }
    }
    this.docs.set(path, snapshot);
    this.emit(path, structuredClone(snapshot));
  }

  /** Returns an isolated room snapshot with its private battle scheduler restored. */
  getRoomForUpdate(path: string): Room | null {
    const room = this.get<Room>(path);
    if (!room) {
      return null;
    }
    const gameState = this.getGameState(path);
    if (room.game && gameState !== undefined) {
      room.game.serverTurn = gameState;
    }
    const secrets = this.gameSecrets.get(path);
    if (room.game && secrets !== undefined) {
      room.game.secrets = structuredClone(secrets);
    }
    return room;
  }

  getGameState(path: string): Game['serverTurn'] | undefined {
    const gameState = this.gameStates.get(path);
    return gameState === undefined ? undefined : structuredClone(gameState);
  }

  delete(path: string) {
    this.gameSecrets.delete(path);
    this.gameStates.delete(path);
    this.docs.delete(path);
    this.emit(path, null);
  }

  /** Closes rooms saved under other mod content, because their card IDs no longer match. */
  useContent(contentKey: string) {
    if (this.contentKey === contentKey) {
      return;
    }
    this.contentKey = contentKey;
    this.rooms.clear();
    for (const path of [...this.docs.keys()]) {
      if (path.startsWith('modes/')) {
        this.delete(path);
      }
    }
    this.save();
  }

  /** Removes a room with its chat. */
  deleteRoom(path: string) {
    this.rooms.delete(path);
    for (const document of [...this.docs.keys()]) {
      if (document.startsWith(`${path}/`)) {
        this.delete(document);
      }
    }
    this.delete(path);
  }

  /** The stored rooms themselves, for frequent checks that change nothing. */
  *readRooms(): Generator<[string, Readonly<Room>]> {
    for (const [path, value] of this.docs) {
      if (isRoomPath(path)) {
        yield [path, value as Room];
      }
    }
  }

  *roomDocuments(): Generator<[string, Room]> {
    for (const [path, value] of this.docs) {
      if (isRoomPath(path)) {
        yield [path, structuredClone(value) as Room];
      }
    }
  }

  *recordDocuments(prefix = 'records/'): Generator<[string, DuelRecord]> {
    for (const [path, value] of this.docs) {
      if (path.startsWith(prefix)) {
        yield [path, structuredClone(value) as DuelRecord];
      }
    }
  }

  save() {
    if (!this.file) {
      return;
    }
    mkdirSync(dirname(this.file), {
      recursive: true,
    });
    writeFileSync(
      this.file + '.tmp',
      JSON.stringify({
        docs: [...this.docs],
        accounts: [...this.accounts],
        rooms: [...this.rooms],
        gameStates: [...this.gameStates],
        ...(this.gameSecrets.size > 0 ? { gameSecrets: [...this.gameSecrets] } : {}),
        ...(this.contentKey ? { contentKey: this.contentKey } : {}),
      }),
      {
        mode: 0o600,
      },
    );
    renameSync(this.file + '.tmp', this.file);
  }
}
