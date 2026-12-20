import type { Random } from '../random.ts';
import type { DuelRecord, Game, Room } from '../types.ts';
import type { Store } from '../store.ts';
import { startBattle } from '../battle/battle.ts';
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

/**
 * Official duel updates are exactly zero-sum: one gain is computed for the
 * winner and the loser receives its negation. A win by an auto-played seat
 * leaves both gains at zero, while the games are still counted.
 */
export function applyDuelRatingGains(game: Game): void {
  const winner = game.players.find((player) => !player.dead);
  const loser =
    winner === undefined
      ? undefined
      : game.players.find((player) => player.id !== winner.id);
  const gains = new Map<number, number>();
  if (winner !== undefined && loser !== undefined && !winner.isBot) {
    const winnerGain = duelWinnerGain(
      winner.rating ?? 0,
      loser.rating ?? 0,
    );
    gains.set(winner.id, winnerGain);
    gains.set(loser.id, -winnerGain);
  }
  for (const player of game.players) {
    player.ratingGain = gains.get(player.id) ?? 0;
  }
}

export function recordDuel(store: Store, game: Game): void {
  applyDuelRatingGains(game);
  for (const player of game.players) {
    const opponent = game.players.find(
      (candidateOpponent) => candidateOpponent.id !== player.id,
    )!;
    const previousRecord: Partial<DuelRecord> =
      store.get<DuelRecord>(`records/${player.userId}`) ?? {};
    store.set(`records/${player.userId}`, {
      userName: player.name,
      rating: (previousRecord.rating ?? 0) + (player.ratingGain ?? 0),
      gameCount: (previousRecord.gameCount ?? 0) + 1,
      matchedUserIds: [opponent.userId],
      updatedAt: new Date().toISOString(),
      rankingExpireAt: new Date(Date.now() + 86400000).toISOString(),
    });
  }
  const rankedUsers = [...store.recordDocuments()]
    .map(([path, duelRecord]) => ({
      userId: path.slice(8),
      ...duelRecord,
    }))
    .sort(
      (firstRecord, secondRecord) => secondRecord.rating - firstRecord.rating,
    );
  store.set('rankings/duel', {
    records: rankedUsers,
  });
}

/**
 * Joins the first waiting duel room, in store order, whose player can be
 * paired with the joining user under canMatchDuel. Eligible rooms are not
 * ranked by rating closeness.
 */
export function matchDuel(
  store: Store,
  userId: string,
  userName: string,
  language: string,
  random: Random,
): { roomId: string; room: Room } | null {
  const joiningRating =
    store.get<DuelRecord>(`records/${userId}`)?.rating ?? 0;
  for (const [path, room] of store.roomDocuments()) {
    if (
      !path.startsWith('modes/duel/rooms/') ||
      room.game ||
      room.users.length !== 1 ||
      room.users[0].id === userId
    ) {
      continue;
    }
    const waitingRating =
      store.get<DuelRecord>(
        `records/${room.users[0].id}`,
      )?.rating ?? 0;
    if (!canMatchDuel(waitingRating, joiningRating)) {
      continue;
    }
    const roomId = path.split('/')[3];
    const matchedUser: Room['users'][number] = {
      id: userId,
      name: userName,
    };
    room.users.push(matchedUser);
    // The room is shared by both clients. Each seat's alias uses its opponent's
    // queue language and stays fixed on the game player for the whole match.
    const waitingLanguage = store.rooms.get(path)?.duelQueueLanguage ?? 'en';
    const reservedNames = room.users.map((user) => user.name);
    const [waitingAlias] = generateAiNames(1, reservedNames, language, random);
    const [joiningAlias] = generateAiNames(
      1, [...reservedNames, waitingAlias], waitingLanguage, random,
    );
    room.game = startBattle(
      room.users.map((user) => ({
        userId: user.id,
        name: user.name,
        alias: user.id === userId ? joiningAlias : waitingAlias,
        rating:
          store.get<DuelRecord>(`records/${user.id}`)?.rating ?? 0,
      })),
      {
        random,
        tiebreakGF: 150,
      },
    );
    return {
      roomId,
      room,
    };
  }
  return null;
}
