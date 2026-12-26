import type { Room, RoomPayload, StartUser } from '../types.ts';
import type { Random } from '../random.ts';
import { defaultRules, type Rules } from '../../src/domain/rules.ts';
import { engine } from '../engine.ts';
import { requireValue } from '../errors.ts';
import { createTrainingBots } from './training-bots.ts';

const DEFAULT_TIEBREAK_GF = 100;

/** New rooms and rooms after a game use this Apocalypse, or the latest one the rules have. */
export const defaultTiebreak = ({ tiebreakValues }: Readonly<Rules>): number | null =>
  tiebreakValues.includes(DEFAULT_TIEBREAK_GF)
    ? DEFAULT_TIEBREAK_GF
    : [...tiebreakValues].sort((first, second) => second - first)[0] ?? null;

export function makeEntry(
  room: Room,
  userId: string,
  team = 0,
  rules: Readonly<Rules> = defaultRules,
): void {
  requireValue(
    Number.isInteger(team) &&
      team >= 0 &&
      team <= rules.maxTeams,
  );
  if (room.game) {
    return;
  }
  room.entries ??= [];
  const existingEntry = room.entries.find((entry) => entry.userId === userId);
  if (existingEntry) {
    if (existingEntry.team > 0 && team > 0) {
      existingEntry.team = team;
    }
    return;
  }
  requireValue(room.entries.length < rules.maxPlayers);
  room.entries.push({ userId, team });
}

export function shuffleTeams(
  room: Room,
  random: Random,
  rules: Readonly<Rules> = defaultRules,
): void {
  requireValue(!room.game && rules.maxTeams >= engine.MIN_TEAMS);
  const entryCount = (room.entries ?? []).length;
  const teamCount = Math.min(
    rules.maxTeams,
    Math.max(
      engine.MIN_TEAMS,
      Math.floor(entryCount / 2),
    ),
  );
  const shuffledEntries = random.shuffle(
    'teams',
    room.entries ?? [],
  );
  for (const [entryIndex, entry] of shuffledEntries.entries()) {
    entry.team = (entryIndex % teamCount) + 1;
  }
}

export function setTiebreak(
  room: Room,
  tiebreakGF: number,
  { tiebreakValues }: Readonly<Rules> = defaultRules,
): void {
  requireValue(
    !room.game &&
      (tiebreakGF === 0 || tiebreakValues.includes(tiebreakGF)),
  );
  if (tiebreakGF === 0) {
    delete room.tiebreakGF;
  } else {
    room.tiebreakGF = tiebreakGF;
  }
}

export function selectGameUsers(
  room: Room,
  mode: string,
  member: Room['users'][number],
  payload: RoomPayload,
  random: Random,
  rules: Readonly<Rules> = defaultRules,
): StartUser[] | null {
  const userId = member.id;
  if (mode === 'training') {
    requireValue(
      typeof payload.playerCount === 'number' &&
        Number.isInteger(payload.playerCount) &&
        payload.playerCount >= rules.minPlayers &&
        payload.playerCount <= rules.maxPlayers &&
        (payload.gf == null || rules.tiebreakValues.includes(payload.gf)),
    );
    const existingUsers: StartUser[] = [
      {
        userId: userId,
        name: member.name,
      },
    ];
    const language =
      typeof payload.lang === 'string' ? payload.lang : 'en';
    return [
      ...existingUsers,
      ...createTrainingBots(
        payload.playerCount - 1,
        existingUsers.map((user) => user.name),
        random,
        language,
      ),
    ];
  }

  // Whoever is away would only make the others wait.
  const entries = (room.entries ?? []).filter(({ userId }) => !room.users.find(({ id }) => id === userId)?.away);
  if (entries.length < rules.minPlayers) {
    return null;
  }
  const teams = new Set(entries.map((entry) => entry.team));
  const isAllSolo = teams.size === 1 && teams.has(0);
  const isValidTeamMatch =
    !teams.has(0) &&
    teams.size >= engine.MIN_TEAMS &&
    teams.size < entries.length;
  if (!isAllSolo && !isValidTeamMatch) {
    return null;
  }
  return entries.map((entry) => ({
    userId: entry.userId,
    name: room.users.find((user) => user.id === entry.userId)!.name,
    ...(entry.team
      ? {
          team: entry.team,
        }
      : {}),
  }));
}
