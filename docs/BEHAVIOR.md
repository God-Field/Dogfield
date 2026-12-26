# Behavior accuracy

This page summarizes how closely Dogfield follows the HTML5 client and server. The Flash clients use separate versioned rules and protocols; see [Flash documentation](FLASH.md).

## Matches official client and published rules

- The TypeScript browser client ports the official HTML5 client flow, rendering, command UI, and protocol fields.
- The item catalog, translations, and published rules follow the in-game reference data.
- Battle validation, card effects, combinations, curses, guardians, phenomena, and event ordering are implemented in the shared engine and server, with local regression coverage for many interactions.

## Creator-confirmed rules

- Earth and Moon use uniform card draws; their Drop and Full Moon Blade rates follow from the eligible pools.
- Full-hand overflow selects uniformly from all occupied slots, including performed miracles.
- Bot purchase acceptance is fixed by card. Official attack targeting uses opposite strength groups; its exact scoring remains private.

[Creator clarification and recorded-game audit](CREATOR-RULES.md) documents the implementation, distributions, supporting logs, and remaining limits.

## Strongly supported

- When the Earth guardian plays Buy, its owner is asked, unless the owner is an official bot (21 of 21 recorded cases); a Sun Amulet used up by the disease after Discard earns its card (6 of 6).
- Training bot names follow the official generator across supported locales.
- Duel rating updates follow the observed zero-sum formula; the local rating tests include observed official game results.
- Royal Duel matchmaking follows about 4,900 streamed official duels. Ratings are shown as 1500 plus the stored value. Below a displayed 2000, players are paired only within ±200 of each other. This band still applies when the other player is above 2000. In the streams, no pair below 2000 was more than 199 apart, and players at 2300 or more never met anyone below 2000. When both players are at 2000 or more, any gap is allowed and closer ratings are not preferred. An ~11k player met the same ~2.3k opponents as everyone else. The server joins the first eligible waiting room, and rematches are allowed. Two points are still open: whether a gap of exactly 200 is allowed (the server allows it), and whether the band widens after a long wait. Observed waits were 0.5–1 s, so the server does not widen it.
- Captured common battle transitions and wire fields are replayed by the oracle verifier when the corresponding logs are supplied.

## Approximate

- Bot card selection and defense choices approximate observed decisions. Targeting adds a measured status/group preference to the empirical distribution; the private official strength formula and exact probabilities remain unknown.
- Undocumented random choices and timing boundaries use the current local model; they are not established by Bible text or client code alone.
- Player-count expiry follows observed windows.

## Unknown

- The purpose and any side effects of the official `update-account` action.
- Official rating, auto-play, and abandonment outcomes when a player leaves a ranked match.
- Rare combinations and end-of-game edge cases that are not represented by the available tests or recordings.

## Intentional differences

- Local JSON persistence and bearer accounts replace Firestore and Firebase Auth.
- The browser client watches player-count updates, so counts refresh while the page is open.
- Players who close the game or lose the connection are dropped, and can come back:

  | Where | What happens |
  | --- | --- |
  | Anywhere in a room | Shown as away after 3 seconds. A battle that begins leaves them out |
  | Lobby, or watching | Dropped after 60 seconds. The next player owns the room |
  | Queue | Nobody is matched with them. Dropped after 5 seconds |
  | Battle | A bot takes over after 30 seconds, or once their turn is over |
  | Room without players | Deleted after 10 minutes, with its password, chat and bans |
  | Training | Deleted after 30 minutes |

  The page joins again by itself when it is back, also in a locked room, and takes the seat back from the bot. It only does so when the server lists the player in `droppedUserIds`, which the official server never does. The times are in `server/rooms/presence.ts`.
- The server ends turns that no page reports, 30 seconds late or at once for players who are away.
- Player lists update immediately when room snapshots change instead of waiting for a later turn.

`npm test` verifies local implementation behavior. Official parity claims require the relevant recorded transition; the log corpus is not included in this repository. Implementation entry points are in `src/engine/`, `server/battle/`, and `server/rooms/`.
