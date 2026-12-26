const SECOND = 1000, MINUTE = 60 * SECOND;

/** How long somebody can be gone, in milliseconds. */
export const ABSENCE_LIMITS = {
  /** Reloads are over by then, so others are not shown that somebody is away for nothing. */
  shown: 3 * SECOND,
  /** Waiting for opponents. */
  queue: 5 * SECOND,
  /** Alive in a battle that is still going on. A bot takes over. */
  battle: 30 * SECOND,
  /** Anywhere else in a room, for example to send its password to friends in another app. */
  room: 60 * SECOND,
  /** Rooms where nobody is left. */
  emptyRoom: 10 * MINUTE,
  /** Training, which nobody else waits for. */
  training: 30 * MINUTE,
} as const;

/** The first subscription comes a moment after joining. */
const CONNECTING_MS = 5 * SECOND;

interface Visit {
  connections: number;
  wasConnected: boolean;
  /** When the last connection ended, or when the server first looked for one. */
  goneSince: number;
}

/**
 * Knows who has a room open. Everybody who does watches its document, so an open connection is
 * enough. Nothing is saved: after a start of the server, everybody has the usual time to come back.
 */
export class Presence {
  private readonly visits = new Map<string, Map<string, Visit>>();
  private readonly emptySince = new Map<string, number>();

  private visit(path: string, userId: string, now: number): Visit {
    const room = this.visits.get(path) ?? new Map<string, Visit>();
    this.visits.set(path, room);
    const visit = room.get(userId) ?? { connections: 0, wasConnected: false, goneSince: now };
    room.set(userId, visit);
    return visit;
  }

  /** Somebody can have a room open more than once. Returns what ends this connection. */
  connect(path: string, userId: string): () => void {
    const visit = this.visit(path, userId, Date.now());
    visit.connections++;
    visit.wasConnected = true;
    let isOpen = true;
    return () => {
      if (!isOpen) {
        return;
      }
      isOpen = false;
      visit.connections--;
      visit.goneSince = Date.now();
    };
  }

  /** For how many milliseconds a member has been gone, or 0. */
  absence(path: string, userId: string, now = Date.now()): number {
    const { connections, goneSince } = this.visit(path, userId, now);
    return connections > 0 ? 0 : now - goneSince;
  }

  /** Whether somebody who waits for opponents would notice that the game begins. */
  isWaiting(path: string, userId: string, now = Date.now()): boolean {
    const visit = this.visits.get(path)?.get(userId);
    return !visit || visit.connections > 0 || (!visit.wasConnected && now - visit.goneSince < CONNECTING_MS);
  }

  /** For how many milliseconds a room has had neither members nor connections, or 0. */
  emptiness(path: string, memberIds: readonly string[], now = Date.now()): number {
    const room = this.visits.get(path);
    // Whoever left and comes back later starts anew.
    for (const [userId, { connections }] of room ?? []) {
      if (connections === 0 && !memberIds.includes(userId)) {
        room!.delete(userId);
      }
    }
    if (memberIds.length > 0 || room?.size) {
      this.emptySince.delete(path);
      return 0;
    }
    const since = this.emptySince.get(path) ?? now;
    this.emptySince.set(path, since);
    return now - since;
  }

  forgetRoom(path: string): void {
    this.visits.delete(path);
    this.emptySince.delete(path);
  }
}
