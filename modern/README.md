# The browser client

It adapts to any window and is easy to change. It took the place of an earlier port of the original client, and
looks, sounds and behaves the same apart from the [differences](#differences-from-the-original) below.

## Decisions

- **Preact and TypeScript.** Screens are functions of the game state, so nothing has to be moved or redrawn by
  hand. Preact is a few kilobytes and works with the esbuild step the project already has. Solid would have needed
  Babel as well. `@preact/signals` holds the shared state. There are no other dependencies.
- **Normal CSS in design pixels.** Everything inside a stage is laid out with grid and flex, using the original's
  own pixel sizes. The stage is then zoomed to fit the window. This is what makes it match at the original's sizes
  and scale everywhere else.
- **One set of screens.** `design/layout.ts` chooses between `desktop`, `portrait` and `landscape` and puts the name on
  `<html data-layout>`. A component is written once; its CSS says how it is arranged in each layout.
- **A battle plays without knowing how it looks.** `battle/director.ts` plays the server's events in order, with
  every wait from `battle/timing.ts` and every sound, and only changes plain state: fighters, board, hand, effects,
  command. The `*View.tsx` files draw that state. New looks need no change to the order of events, and the reverse.
- **Rules stay where they were.** Game rules, data, translations, sounds, saved settings and server calls come from the
  shared code in the repository's `src/` through `src/platform.ts`, the only file that reaches for them (types aside).

## Changing things

| To change | Edit |
| --- | --- |
| Stage size, bar height, largest desktop zoom, cards in a row of the hand, when the phone layout is used | `src/design/layout.ts` |
| How large each page is on a sideways phone, and from which height on | `profiles.compact`, `compactBelow` in `src/design/layout.ts` |
| How arena, hand and roster share a sideways phone | `src/battle/compact.ts` |
| How a page is arranged on a sideways phone | the `[data-compact]` rules at the end of the CSS file beside it |
| How long anything in a battle takes | `src/battle/timing.ts` |
| Where the parts of a battle stand | `src/battle/battle.css` |
| Colours, corner radii, fonts | `src/design/tokens.css` |
| How one screen is arranged | the CSS file beside that screen |

Some things need no change at all, because nothing assumes the usual numbers:

- **Players:** rows of the roster share the height, so 16 players fit. On an upright phone the list scrolls.
- **Teams:** team colours are `--team-N-ground` and `--team-N-line` in `tokens.css`. Shapes repeat after the fourth team.
  Colours for eight teams are there. Mods can allow more than four with the rule `maxTeams`.
- **Cards:** a hand of more than 18 cards gets smaller cards, or more rows to scroll through on an upright phone.
- **Cards, curses, elements, modes and their texts** are read from the game's data by name.
- **Rules**, such as the size of a hand or the largest HP, come from `state.rules`, which follow the mods of a room.

## Mods

What the mods of the server add or change shows up by itself, and private rooms have a screen to choose them. Mods can also
change the client with `client.tsx` and `style.css`; [docs/MODDING.md](../docs/MODDING.md) explains how. `src/mods/` holds
the code for that:

- `registry.tsx` swaps the components that mods change, plays their events, and falls back to the original if they fail.
- `ModScreen.tsx` shows the screens that mods add.
- `api.ts` is what mods import. Components in `.tsx` files are exported, so that mods can change them too.
- `loaded.ts` is empty on disk. The server fills it when it builds the UI with mods.

## Tests

```sh
CHROMIUM_PATH=/path/to/chrome npm run test:browser
```

Opens the UI in ten window sizes from 320 x 568 to 3440 x 1440, plays with 16 players and 30 cards, and checks
reloading, turning the phone and leaving. `behavior.mjs` covers what the player does: the Back button, scrolling, typing,
chat, volume, matchmaking and the like. `mods.mjs` does the same with mods: what they add, effects in a whole battle, and
changes to the UI, also ones that fail. `npm run mods:check:browser` runs the browser tests of the mods in `mods/`.

## Differences from the original

- A dialog stays open and rearranges itself when the window changes between the desktop and phone layouts. In the
  original it closed or stayed at the wrong size.
- If an event cannot be shown, the page loads again and continues from what the server knows. The original stood still.
- **Battles go on in a hidden tab**, with their sounds. The original stood still there and had to catch up afterwards.
- A card that slides through the hand lies over the cards that stay. In the original it can pass under them.
- When a battle ends during the player's own turn, for example because the opponent left, the hand lights up again.
  In the original its cards stayed dark, and on desktop the Discard card stayed as well.
- Cards do not react while events are being shown. In the original a card pressed at that moment could mix up the board.
- Turning a phone during the player's own turn is silent. The original played the sound of choosing a target again.
- **Phones held sideways have their own arrangement.** The original draws its desktop stage small between two thick bars.
  Here one strip of buttons on the left replaces the bars, and every page fills the rest. In a battle the hand always has
  its two rows of nine under the arena, so a card never changes its size. The arena is a little smaller for that, with the
  Discard card in the corner beside it, and the roster has the full height on the right. On 16:9 phones its
  rows show the values under the name, so that the cards can fill the height there too. It applies below 500 pixels of
  height. Tablets keep the original's arrangement.
- **The desktop looks like the website, phones and tablets like the Android app.** On the desktop, texts have the font, sizes
  and places of godfield.net: Meiryo on Windows, elsewhere the font of the system. Phones and tablets have the font
  (`public/fonts`), sizes, fields and buttons of the app, held upright or sideways.
- A card's text shrinks when a part of it would be hidden. In the original, the end of a few texts lies behind the price or
  past the edge of the card, for example <Harmonie> in French.

## Flaws of the original that were kept

- A player name that is too long even in the smallest size loses its last words.
