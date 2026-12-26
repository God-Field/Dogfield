import {allTeams, state, TeamSolo, type RoomPlayer} from '../platform';
import type {Team} from '../../../src/domain/enums';

/** The teams that a room can have. */
export const lobbyTeams = (): Team[] => allTeams.filter(team => team !== TeamSolo).slice(0, state.rules.maxTeams);

/** What the server will accept, so that nothing else is offered. */
export function lobbyChoices(entries: readonly RoomPlayer[], userId: string | null, isAway: (entry: RoomPlayer) => boolean = () => false) {
  const selected = entries.find(entry => entry.userId === userId)?.team;
  const solo = entries[0]?.team === TeamSolo;
  // Battles begin without those who are away.
  const present = entries.filter(entry => !isAway(entry));
  const teamCount = new Set(present.map(entry => entry.team)).size;
  return {
    selected,
    canSelect(team: Team): boolean {
      if (!entries.length) return true;
      return (team === TeamSolo) === solo && (selected !== undefined || entries.length < state.rules.maxPlayers);
    },
    canShuffle: entries.length >= 3,
    canStart: present.length >= state.rules.minPlayers && (solo || (teamCount >= 2 && teamCount < present.length)),
  };
}
