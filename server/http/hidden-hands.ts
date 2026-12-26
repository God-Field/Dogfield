import type { ModRegistry } from '../mods.ts';
import type { GameEvent, Player, Room, Slot } from '../types.ts';

const HIDDEN_CARD = -1;

/** Without the order of the cards, which would say something about them. Everybody sees used miracles. */
const hide = (items: Slot[]): Slot[] => items
  .map((slot) => slot.used || !slot.modelId ? slot : { id: slot.id, modelId: HIDDEN_CARD })
  .sort((one, other) => one.id - other.id);

/** The room without the cards that this account cannot see. Mods decide with `canSeeHand`. */
export function roomFor(userId: string, room: Room, mode: string, mods: ModRegistry): Room {
  if (!room.game) {
    return room;
  }
  const battle = new (mods.variant(mode, room.setup).BattleClass)(structuredClone(room.game));
  const { players } = battle.game, viewer = players.find((player) => player.userId === userId);
  // Anybody can ask for a room, also without entering it.
  const isInside = room.users.some(({ id }) => id === userId);
  const seen = new Set(players
    .filter((owner) => owner === viewer || (isInside && battle.canSeeHand(viewer, owner)))
    .map(({ id }) => id));
  const playerFor = (player: Player): Player =>
    seen.has(player.id) || !player.items ? player : { ...player, items: hide(player.items) };
  const eventFor = (event: GameEvent): GameEvent => {
    const { action, secretOf, playerId, player, item, items } = event as GameEvent & Partial<{ playerId: number; player: Player; item: Slot; items: Slot[] }>;
    if (secretOf !== undefined && !seen.has(secretOf)) {
      return { action: 'hidden' };
    }
    if (player) {
      return { ...event, player: playerFor(player) };
    }
    if (!['gift', 'replaceItems'].includes(action) || seen.has(playerId!)) {
      return event;
    }
    return { ...event, ...(item && { item: hide([item])[0] }), ...(items && { items: hide(items) }) };
  };
  return { ...room, game: { ...room.game, players: room.game.players.map(playerFor), events: room.game.events.map(eventFor) } };
}
