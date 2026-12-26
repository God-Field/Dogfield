import type { Random } from '../random.ts';
import type { DuelRecord, Game, Room, StartUser } from '../types.ts';
import type { Store } from '../store.ts';
import { generateAiNames } from './bot-names.ts';

/**
 * Largest stored-rating gap the gain formula takes into account. Differences
 * beyond it (only possible between two open-matchmaking players, or in direct
 * record updates and tests) gain the same as a 200-point gap. Recorded
 * official games confirm this clamp at large gaps: thousands of streamed
 * pairings at a displayed 2000+ with gaps up to ~10,000 (e.g. 11273 vs 6276)
 * show exactly 14/18. On the result-screen panels the clamped formula matches
 * 99.3% of 5,788 games, against only 726 without the clamp.
 */
export const DUEL_RATING_DIFFERENCE_LIMIT = 200;
/**
 * Matchmaking band: when either player is below the open-matchmaking
 * threshold, the two stored ratings must be at most this far apart
 * (inclusive). Streamed official duels never paired players more than 199
 * apart below a displayed 2000; whether exactly 200 is allowed is unknown.
 */
export const DUEL_MATCHMAKING_RATING_BAND = 200;
/**
 * Stored rating (displayed 2000, since the client shows 1500 + stored) at or
 * above which the band no longer applies. When both players have reached it
 * they can be paired whatever their gap: in streamed official duels, players
 * of a displayed 2300 or more never met anyone below 2000, yet their opponents
 * were drawn from the same distribution at every rating (an ~11k player still
 * met ~2.3k opponents), with no preference for closer ratings.
 */
export const DUEL_OPEN_MATCHMAKING_STORED_RATING = 500;
const DUEL_RATING_CENTER = 16;
const DUEL_RATING_SLOPE = 0.0114;

/**
 * Official Royal Duel pairing rule on stored ratings. Below a displayed 2000
 * the live service keeps a hard +/-200 band, and the band also applies across
 * the 2000 line, so a player below 2000 only meets players within 200 of
 * them. Two players at a displayed 2000 or more can always meet. No widening
 * with waiting time was observed (official waits were about 0.5-1 s), and
 * repeat opponents are allowed.
 */
export function canMatchDuel(
  waitingRating: number,
  joiningRating: number,
): boolean {
  return (
    Math.abs(waitingRating - joiningRating) <= DUEL_MATCHMAKING_RATING_BAND ||
    Math.min(waitingRating, joiningRating) >=
      DUEL_OPEN_MATCHMAKING_STORED_RATING
  );
}

/**
 * Official Royal Duel gain: a linear approximation of the ELO curve. Below a
 * displayed 2000 matchmaking keeps opponents within +/-200, so the observed
 * gains stay in the 14-18 range. Players at a displayed 2000 or more can be
 * paired at any gap; clamping the difference keeps those games, direct record
 * updates, and test games in the same 14-18 range.
 */
export function duelWinnerGain(
  winnerRating: number,
  loserRating: number,
): number {
  const ratingDifference = Math.max(
    -DUEL_RATING_DIFFERENCE_LIMIT,
    Math.min(
      DUEL_RATING_DIFFERENCE_LIMIT,
      loserRating - winnerRating,
    ),
  );
  return Math.round(
    DUEL_RATING_CENTER + DUEL_RATING_SLOPE * ratingDifference,
  );
}

export interface QueuedUser {
  userId: string;
  name: string;
  /** Stored rating in this mode. The client shows 1500 more. */
  rating: number;
}

/** How a mode with the `duel` base matches players. The defaults are those of Royal Duel. */
export interface Matchmaking {
  /** The game starts once this many players wait together. 2 by default. */
  players?: number;
  /** False removes ratings, records and the ranking. */
  rated?: boolean;
  /** Decides whether a player can join others who wait. Ratings decide by default. */
  canMatch?(joining: QueuedUser, waiting: readonly QueuedUser[]): boolean;
  /** Fills the empty places with bots this long after the first player came. */
  botsAfterSeconds?: number;
  /** How long clients wait before they leave the queue. 10 by default, or 5 more than `botsAfterSeconds`. */
  waitSeconds?: number;
  /** The Apocalypse. 150 by default. */
  tiebreakGF?: number | null;
}

export const recordPath = (mode: string, userId: string): string =>
  mode === 'duel' ? `records/${userId}` : `modeRecords/${mode}/${userId}`;

export const playerDataPath = (mod: string, userId: string): string => `playerData/${mod}/${userId}`;

/** The last player of a finished game, or the whole team of the last ones. */
export function winningPlayers(game: Game): Game['players'] {
  const survivor = game.players.find((player) => !player.dead);
  return survivor === undefined ? [] : game.players.filter((player) =>
    player.id === survivor.id || Boolean(player.team && player.team === survivor.team));
}

/**
 * Official duel updates are exactly zero-sum: one gain is computed for the
 * winner and the loser receives its negation. A win by an auto-played seat
 * leaves both gains at zero, while the games are still counted.
 *
 * Modes with more players use the average rating of each side. Losing to a bot
 * that never was a player costs rating too, or it could only go up.
 */
export function applyDuelRatingGains(game: Game): void {
  const winners = winningPlayers(game);
  const losers = game.players.filter((player) => !winners.includes(player));
  const averageRating = (players: Game['players']) =>
    players.reduce((sum, player) => sum + (player.rating ?? 0), 0) / players.length;
  const isCounted = losers.length > 0 && winners.some((player) => !player.isBot || !player.userId);
  const gain = isCounted
    ? duelWinnerGain(averageRating(winners), averageRating(losers))
    : 0;
  for (const player of game.players) {
    player.ratingGain = winners.includes(player) ? gain : -gain || 0;
  }
}

export function recordDuel(store: Store, game: Game, mode = 'duel'): void {
  applyDuelRatingGains(game);
  for (const player of game.players) {
    if (!player.userId) {
      continue;
    }
    const path = recordPath(mode, player.userId);
    const previousRecord: Partial<DuelRecord> = store.get<DuelRecord>(path) ?? {};
    store.set(path, {
      userName: player.name,
      rating: (previousRecord.rating ?? 0) + (player.ratingGain ?? 0),
      gameCount: (previousRecord.gameCount ?? 0) + 1,
      matchedUserIds: game.players
        .filter((opponent) => opponent.id !== player.id && opponent.userId)
        .map((opponent) => opponent.userId!),
      updatedAt: new Date().toISOString(),
      rankingExpireAt: new Date(Date.now() + 86400000).toISOString(),
    });
  }
  const prefix = recordPath(mode, '');
  const rankedUsers = [...store.recordDocuments(prefix)]
    .map(([path, duelRecord]) => ({
      userId: path.slice(prefix.length),
      ...duelRecord,
    }))
    .sort(
      (firstRecord, secondRecord) => secondRecord.rating - firstRecord.rating,
    );
  store.set(`rankings/${mode}`, {
    records: rankedUsers,
  });
}

/**
 * Finds the first waiting room, in store order, whose players accept the
 * joining one. Eligible rooms are not ranked by rating closeness.
 */
export function findQueueRoom(
  store: Store,
  mode: string,
  userId: string,
  name: string,
  { players = 2, rated = true, canMatch, waitSeconds }: Matchmaking = {},
  isWaiting: (path: string, userId: string) => boolean = () => true,
): { roomId: string; room: Room } | null {
  const queued = (id: string, userName: string): QueuedUser => ({
    userId: id,
    name: userName,
    rating: store.get<DuelRecord>(recordPath(mode, id))?.rating ?? 0,
  });
  const joining = queued(userId, name);
  const accepts = canMatch ?? ((joiningUser, waiting) =>
    !rated || waiting.every((user) => canMatchDuel(user.rating, joiningUser.rating)));
  // Added modes also skip rooms that clients would have left.
  const oldest = waitSeconds === undefined ? -Infinity : Date.now() - (waitSeconds + 5) * 1000;
  for (const [path, room] of store.roomDocuments()) {
    if (
      !path.startsWith(`modes/${mode}/rooms/`) ||
      room.game ||
      room.users.length === 0 ||
      room.users.length >= players ||
      Date.parse(room.updatedAt ?? '') < oldest ||
      room.users.some((user) => user.id === userId || !isWaiting(path, user.id))
    ) {
      continue;
    }
    if (accepts(joining, room.users.map((user) => queued(user.id, user.name)))) {
      return { roomId: path.split('/')[3], room };
    }
  }
  return null;
}

/**
 * Lists the players of a full queue room. The room is shared by all clients, so
 * each seat's alias uses the queue language of the next player and stays fixed
 * on the game player for the whole match.
 */
export function queuedPlayers(
  store: Store,
  mode: string,
  { users }: Room,
  languages: Readonly<Record<string, string>>,
  rated: boolean,
  random: Random,
): StartUser[] {
  const names = users.map((user) => user.name);
  return users.map((user, index) => {
    const reader = users[(index + 1) % users.length];
    const [alias] = generateAiNames(1, names, languages[reader.id] ?? 'en', random);
    names.push(alias);
    return {
      userId: user.id,
      name: user.name,
      alias,
      ...(rated
        ? { rating: store.get<DuelRecord>(recordPath(mode, user.id))?.rating ?? 0 }
        : {}),
    };
  });
}
