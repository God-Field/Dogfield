# Mods

A mod is a folder in `mods/`. It can add cards, curses, elements, guardians, categories, modes and abilities, change the original cards and rules, give room owners settings, and change the interface.

| Path | Purpose |
| --- | --- |
| `mod.json` | Required, may be `{}`. Fields: `name`, `description`, `category` (`cards`, `rules` or `players`, its heading on the Mods screen of rooms), `listed`, `requires` (mod IDs that load first), `onlyInOwnModes` |
| `data.json` | Content without code |
| `server.ts` | The same content in TypeScript, plus code for what data cannot do |
| `style.css` | Colors and layout of the [interface](../modern/README.md) |
| `client.tsx` | Changes to the interface: buttons, screens, what battles show, pages of the Bible |
| `i18n/<language>.json` | Translations |
| `public/` | Files laid over the game's `public/`, to add or replace images and sounds |

The folder name is the mod's ID (`a-z`, `0-9`, `-`). Every file but `mod.json` is optional. Start with data, and add code only for what is missing. Added content shows up everywhere in the game, without `client.tsx` or `style.css`.

## Try it

[Dogfield-mods](https://github.com/God-Field/Dogfield-mods) has ready mods, from a single line of CSS to a tournament. Its README says what each of them shows. It becomes the folder `mods/`, which this repository leaves out:

```sh
git clone https://github.com/God-Field/Dogfield-mods mods
npm run server
```

Then open http://localhost:8787. Most of them start [off](#where-a-mod-is-on): turn them on with the Mods button of a room, or in Settings. Your own mods go into the same folder, also without Dogfield-mods.

Every folder is loaded. `MODS=a,b` loads exactly those mods and the ones they require, and `MODS=` loads none. Restart the server after a change.

Mistakes stop the server at startup and name the mod, the file and the problem:

```
mods/poison/data.json: cards.antidote.effects.use[0].removeCurse: unknown curse "poisn" (did you mean "poison"?)
```

For suggestions and warnings while you type, begin `data.json` with `"$schema": "../../dist/schemas/data.schema.json"` and `mod.json` with `"$schema": "../../dist/schemas/mod.schema.json"`. `npm run build` writes these files. In `server.ts` and `client.tsx`, `satisfies ServerMod` and `satisfies ClientMod` do the same, and [`npm run mods:check`](#testing-a-mod) checks them.

`server.ts` is code with full access to the server, and `client.tsx` runs in the browser of every player. Only install mods you trust.

## A data mod

```json
{
  "$schema": "../../dist/schemas/data.schema.json",
  "settings": { "strength": { "name": "Poison damage", "default": 3, "min": 1, "max": 20 } },
  "curses": {
    "poison": {
      "name": "Poison", "text": "Lose HP each turn", "color": "#558800", "mild": true,
      "effects": { "turnEnd": [{ "damage": "settings.strength" }, { "if": "chance(20)", "removeCurse": "poison" }] }
    }
  },
  "cards": {
    "poison-dagger": {
      "name": "Poison Dagger", "text": "Poison on damage",
      "category": "weapons", "atk": 4, "price": 12, "giftRate": 4,
      "effects": { "hit": { "addCurse": "poison" } }
    }
  },
  "patches": { "weapons/saver-rod": { "atk": 20 } },
  "rules": { "startingHp": 60 }
}
```

| Entry | Purpose |
| --- | --- |
| `cards` | Adds cards. Elsewhere their key is `<mod>/<id>` |
| `patches` | Changes cards by key. Original keys are `<category>/<imageName>`, and `weapons/*`, `my-mod/*` or `*` are several cards |
| `rules` | Changes numbers such as the highest HP, players and turn time |
| `settings` | What room owners can choose on the Mods screen |
| `curses`, `elements`, `guardians`, `categories` | Adds those, for cards to use |
| `abilities` | Adds abilities that several cards share |
| `modes` | Adds modes built on `training`, `private` or `duel` |
| `effects` | What happens to everybody where the mod is on |

The keys inside an entry are IDs. `name` and `text` are the English texts. [`schema.ts`](../server/mods/schema.ts) describes every field.

## Effects

Effects say what happens at which moment. Cards, `abilities`, curses, guardians and the mod itself can have `effects`.

| Moment | When | Works for |
| --- | --- | --- |
| `use` | The card takes effect on `target` | Cards that are not attacks or armor |
| `hit` | An attack by `self` took HP from `target` | All |
| `hurt` | An attack by `target` took HP from `self` | Curses, guardians, mods |
| `defend` | `self` defended against `target`; `damage` got through | All, cards when they defended |
| `turnEnd` | The turn of `self` ends | All, cards while they are in the hand |
| `dying` | The HP of `self` is 0. Whoever has HP afterwards lives | All, cards in the hand, which are used up |
| `start` | The battle starts, for each player | Mods |

A moment has one step or a list of steps. A step is one operation, with fields that say for whom and when:

| Operation | Effect |
| --- | --- |
| `damage`, `addHp`, `addMp`, `addCp` | Takes HP; adds HP, MP or money, or takes it when negative |
| `setHp`, `setMp`, `setCp` | Sets it |
| `addCurse`, `setCurse`, `removeCurse` | A curse. `setCurse` does not make an illness worse. `removeCurse` can be `"mild"` or `"all"` |
| `confuse` | Loses control for this many turns |
| `setGuardian`, `removeGuardian` | Summons one, or a `"random"` one; `true` sends it away |
| `giveCard`, `removeCards`, `redraw` | A card or a `"random"` one; takes this many, where `cards` can be `"performed"` or `"all"`; `true` replaces the hand |
| `addBots` | This many bots join the battle, on the team of `target`, or alone if it has none. Nobody joins once `maxPlayers` are alive, and the card shows as safe |
| `attackWith` | Attacks with this card, with `atk` as its strength if given. The target can defend |
| `do`, `oneOf` | Several steps; one of several at random |

| Field | Effect |
| --- | --- |
| `to` | `self`, `target` (default), `everybody`, `others`, `allies` (with `self`), `enemies` or `otherEnemies` (without `target`) |
| `where`, `pick` | Only those for whom the formula is true; only this many of them, at random |
| `if`, `else` | Whether it happens; the steps that happen instead |
| `times` | How often |

For example, 8 damage and then half of it to another enemy:

```json
{ "use": [{ "damage": "value" }, { "damage": "value / 2", "to": "otherEnemies", "pick": 1 }] }
```

Two effects are not steps but formulas that change a number: `atk` is the strength of attacks by `self`, as in `"atk + 2"`, and `damageTaken` the HP that `self` loses, as in `"damage * 2"`. Cards can only have `atk`.

**Formulas.** Every number in effects, cards and rules can be a formula:

- Numbers, `'texts'`, `+ - * / %`, `== != < <= > >=`, `and`, `or`, `not`, `a ? b : c` and brackets
- `min(a, b)`, `max(a, b)`, `floor(a)`, `ceil(a)`; in effects also `random(1, 6)`, `chance(25)` and `has(self, 'fog')`
- `settings.<id>` and `rules.<name>` everywhere. In effects also `mode`, `gf` (the year), `players` (alive), `value` (the card's `abilityValue`), `damage` at moments that have some, and `hp`, `mp`, `cp`, `items`, `curses` (how many), `confusion`, `guardian` and `team` of `self` and `target`

Results are cut to whole numbers. `target` is whoever the step affects, so with `"to": "self"` it is `self`.

**Abilities.** `ability` names an original ability or an added one, and `""` takes it away. A card with `effects` keeps its original ability next to them. Effects that several cards share go under `abilities`, where `base` can name an original ability to build on:

```json
"abilities": { "stormShock": { "text": "Static on damage", "effects": { "hit": { "addCurse": "static" } } } }
```

In texts, `{{value}}` is the `abilityValue` of the card.

## What data cannot do

32 of the 60 original abilities can be written as data and are tested against the originals. The others can only be named, because they need something data does not have:

- new kinds of commands, such as trades, doubled attacks or changed elements
- answers to an attack: blocking, reflecting or bouncing it
- adding up or shuffling what all players have

Data also cannot remember anything between moments, other than through curses and stats, change which card is dealt next, choose who joins a battle beyond ordinary bots, or change how rooms, chat and queues work. All of that needs `server.ts`.

## More about content

**Cards.** `category` is required. `giftRate` is how often a card is dealt compared with others, and it is never dealt without one. `targeted` lets the player pick a target. `modes` lists the only modes that have the card.

**Cards that go together.** In the original only + cards join a weapon. `combinesWith` lists more cards that a card can be played together with, and "!" in front keeps it apart from them. This lets Meteors stack, and miracles with other miracles:

```json
"patches": {
  "miracles/meteor": { "combinesWith": ["miracles/meteor"] },
  "miracles/*": { "combinesWith": ["miracles/*"] }
}
```

The first card decides the kind of the command. Attacks only go with attacks, and add their ATK, element and `hit` effects. Other cards only go with ones for the same target, and take effect one after another. Trades, and cards that call a phenomenon, stay alone. All miracles cost their MP. `"combinesWith": ["trade/discard"]` lets players discard a card that they normally cannot, such as a weapon.

**What a card defends against.** `defendsAgainst` lists the only attacks that a card can be played against, by their first card and whatever their element. That can also be a card that takes no HP, such as `"trade/sell"`, `"trade/buy"` or `"miracles/wind"`. Its `defend` effects run after the sale, or before the offer of a Buy. `["*", "!trade/*"]` is every attack but trades.

**Patches and rules** can be a list of parts with a condition:

```json
"rules": [
  { "maxHp": "settings.maxHp" },
  { "if": "settings.hard", "startingHp": 20, "devilPercent": 50 }
]
```

| Rule | Original | Allowed |
| --- | --- | --- |
| `startingHp`, `startingMp`, `startingCp` | 40, 10, 20 | up to 9999, HP from 1 |
| `maxHp`, `maxMp`, `maxCp` | 99 | 1 to 9999 |
| `initialItems`, `maxItems` | 9, 18 | up to 99 |
| `minPlayers`, `maxPlayers` | 2, 9 | 2 to 16. `minPlayers` can be 1 if the mod adds opponents |
| `maxTeams` | 4 | 2 to 8, or 0 so that the lobby has no teams |
| `turnSeconds` | 60, or 15 in modes based on `duel` | 5 to 3600. Training has no limit |
| `maxChatLength` | 50 | 1 to 200 |
| `animationPercent` | 100 | 10 to 200. How long battles take to show what happens. The clock of a turn stays the same |
| `diseases` | Cold, Fever, Hell, Heaven | See below |
| `tiebreakValues` | 1, 50, 75, 100, 150 | Up to 12 choices for the Apocalypse, or `[]` for none |
| `guardianLeavePercent`, `guardianActionPercent`, `diseaseWorsenPercent`, `devilPercent`, `tearHealPercent`, `dyingHitRate` | 10, 25, 5, 25, 50, 75 | Percentages |
| `confusionTurns`, `broomItems`, `soapMiracles`, `tricksterItems`, `mpAttackMultiplier`, `doubleAttackStrikes`, `counterMultiplier`, `dyingAttack` | | See [`rules.ts`](../src/domain/rules.ts) |

Rules reach the server, bots, clients and the Bible. A mode's own `rules` apply after those of mods. Original texts such as "2xMP" are fixed, so replace them under `abilities` in `i18n/` if a rule makes them wrong.

**Settings.** The default decides the kind: a whole number, a switch, or one of `options`. Numbers go from 0 to 99 unless `min` and `max` say otherwise. In a Royal Duel, settings keep their defaults. Whoever runs the server can [change those](#where-a-mod-is-on).

**Curses.** `mild` ones are removed by whatever removes Cold, Fever, Fog and Flash. To make a curse an illness that gets worse, list it in the rule `diseases`, from mild to severe. A player has one of these at most, past the last one they die, and negative `damage` heals. Cards that give an original illness do nothing when it is not in the list.

**Elements.** `defendedBy` lists the elements that stop attacks of the new one: any card when left out, and none when empty. Light is no exception, so list `light` where it should work. `defends` lists other elements whose attacks its cards stop.

**Guardians** act with the cards of the category `guardians` that name them, and `guardianAttackRate` is a card's weight among those. Cards that summon a random guardian can bring them.

**Categories** are groups of cards with a Bible page. They follow the rules of `base`, any original category except `guardians`.

**Modes.** `cards` limits which cards exist: `["weapons/*", "my-mod/*"]` are the only ones, and `["!weapons/saver-rod"]` leaves some out. Discard, Sacrifice and the cards of guardians always exist. A mode with the base `duel` has a queue, 15-second turns and a ranking of its own, which `matchmaking` can change:

| Field | Purpose | Default |
| --- | --- | --- |
| `players` | Players who start a game together, 2 to 16 | 2 |
| `canMatch(joining, waiting)` | Whether a player may join those who wait. They have `userId`, `name` and `rating` | Royal Duel's rating rule, or anyone if unrated |
| `rated` | `false` removes ratings, records and the ranking | `true` |
| `botsAfterSeconds` | Bots take the free places this long after the first player came. Rated games count them as opponents | No bots |
| `waitSeconds` | How long a client waits before it leaves the queue | 10, or 5 more than `botsAfterSeconds` |
| `tiebreakGF` | The Apocalypse | 150 |

Ratings never mix with those of Royal Duel. With more than two players the winning side gains what each loser loses.

## Where a mod is on

Whoever runs the server decides which mods are on by default, by the folder they are in. The mod itself has no say:

| Folder | Effect |
| --- | --- |
| `mods/<id>` | Off, until a player turns it on. Its modes are not in the menu |
| `mods/_default/<id>` | On, until a player turns it off. Its modes are in the menu of everybody |

Move the folder, or link it: `ln -s ../storm mods/_default/storm`. If a mod is in both places, the one in `_default` counts. With `MODS`, those that it names are loaded, and the folder still decides whether they are on.

**Mods without a switch.** With `"listed": false` in `mod.json`, no menu has the mod or its modes, and players cannot change it: in `mods/_default/` it is always on, and in `mods/` only where another mod requires it.

**Settings of the server.** `mods/settings.json` changes what settings start with, also in Royal Duel. Players can still change those that they see in a menu:

```json
{ "house-rules": { "startingHp": 50 } }
```

**Modes in Settings.** Players add the other modes to their own menu there, and hide those they do not want. The browser remembers it. It only changes the menu: a room of a hidden mode still works. The three original modes always stay, unless a mod sets `originalModes.canHide`, as `hide-original-modes` in Dogfield-mods does.

A mod is always on in the modes it adds. Turning a mod on also turns on the ones it requires. What a mod has decides who turns it on:

| Mod | Who | Where |
| --- | --- | --- |
| Cards, rules, `extendBattle` and everything else that changes battles | The owner of the room, for everybody in it | Mods button in Training and Hidden Melee |
| Only `style.css`, `client.tsx`, `i18n/`, `settings`, `queries` and `onServer` | Each player, for the own interface | Settings |
| `"onlyInOwnModes": true` in `mod.json`, for one that does nothing outside the modes it adds | The owner of the room, only its settings | Mods button in those modes, if it has settings. Other rooms do not list it and stay as they are without the mod |
| Only `modes` and `extendRooms`, also with an interface, or a new language | Nobody: it is on wherever it is loaded. Players only choose whether its modes are in their menu | |

**The Mods screen of rooms.** Training, the lobby of a Hidden Melee, and modes with one of them as `base` have a Mods button. The owner turns mods on and off there, changes their settings and presses Update; the others see the same screen without being able to change it. The button is hidden when no loaded mod changes battles. Training remembers the choice in the browser.

**Mods in Settings.** Interface mods have the same switches and settings there. A choice counts at once and stays in the browser. If the mod requires one that changes battles, it only counts in rooms that have that one.

**Syncing.** The server works out the cards, rules and mods of a room from the owner's choice and stores them with the room. All clients in it switch at once: cards, texts, rules and the Bible follow the room, and go back to the defaults when the player leaves. Nothing can change during a battle. The server checks every value, so a changed client cannot set anything a setting does not allow.

Pages notice when the server starts again with other mods, and reload.

Files in `public/`, `extendRooms` and `onServer` cannot differ between rooms and count whenever a mod is loaded. A room without mods runs the original `Battle` class; in code, `variant(mode, room).isVanilla` tells.

## Code

`server.ts` exports the same entries as `data.json`, with these additions:

```ts
import type { ServerMod } from '#server/mods.ts';

export default {
  cards: { 'big-stick': { category: 'weapons', atk: 9, price: 12, giftRate: 5, ability: 'steal' } },
  abilities: { steal: { text: 'Steals money' } },
  extendBattle: (Base) => class extends Base {
    override onDamageDealt(...args: Parameters<InstanceType<typeof Base>['onDamageDealt']>) {
      super.onDamageDealt(...args);
      const [attacker, defender, cards] = args;
      if (cards.some(({ ability }) => ability === 'steal')) {
        this.forPlayer(attacker, () => this.applyStatBoost(attacker, 'cp', defender.cp));
        this.forPlayer(defender, () => this.applyStatChange(defender, 'cp', -defender.cp));
        this.syncPlayer(defender);
      }
    }
  },
} satisfies ServerMod;
```

| Entry | Purpose |
| --- | --- |
| `rules`, `patches` | Can be functions: `({ settings, mods }, rules) => ({…})`. Here `settings` has those of all mods, by mod ID |
| `cards` of a mode, `canMatch` in `matchmaking` | Can be functions that return whether a card or a player fits |
| `extendBattle` | Overrides any method of [`Battle`](../server/battle/battle.ts), where the mod is on |
| `extendRooms` | Overrides any method of [`RoomService`](../server/rooms/service.ts): joining, starting, who plays, chat |
| `onGameOver({rooms, room, mode, game, setup, winners})` | Runs once when a game ends |
| `actions: {name: handler}` | Actions that the interface calls with `mod.action(name, data)` |
| `queries: {name: handler}` | Questions that the interface asks with `mod.query(name, data)`, in a room or not |
| `onServer(server, rooms)` | Gets the Fastify server before it listens, for routes |

If both files exist, code applies after data, and neither can add what the other has. Declare every new ability under `abilities`, also those that only code gives a meaning; others count as typos.

**Battles.** Made for overriding are `onStart`, `onTurnEnd`, `onDamageDealt`, `onDefended`, `onSideWon`, `applyItemEffect` and `pickGift`. Call `super` to keep the rest. `this.mode` is the mode, `this.rules` its numbers and `this.setup.settings` the settings by mod.

- Change players through methods such as `applyDamage`, `applyStatBoost` and `addCurse`, whose events clients animate. After other changes call `syncPlayer(player)`, so clients see them.
- Outside an attack, or for anyone but its target, wrap changes in `forPlayer(player, () => …)`, so clients show them on the right player.
- Use `this.random` instead of `Math.random`, so tests can control it.
- Keep what a mod remembers in `game.mods` or `room.mods` under its ID. It is saved with the room, and every player in the room can read it. `game.secrets` is the same for what nobody may read, such as cards to come. `room.mods.value` in `client.tsx` has what is in `room.mods`.
- [`RepeatableLuck`](../server/mods/repeatable-luck.ts) gives the same numbers again for the same seed, for example to play a battle twice.

**Cards of others.** The server only sends players their own cards, and used miracles. To show more, override `canSeeHand`. An event with `secretOf` only reaches whoever can see the hand of that player; everybody can read all other events of mods.

```ts
/** Team mates see each other's cards. `viewer` is undefined for people in the room who do not play. */
override canSeeHand(viewer: Player | undefined, owner: Player) {
  return super.canSeeHand(viewer, owner) || (!!viewer?.team && viewer.team === owner.team);
}

/** Whoever ends their turn learns a card of somebody else, and here their team does too. */
override onTurnEnd(player: Player) {
  super.onTurnEnd(player);
  const item = this.alive.find((other) => other !== player)?.items.find(({ modelId }) => modelId > 0);
  if (item) this.emit('my-mod:peek', { secretOf: player.id, item });
}
```

`Player` comes from `#server/types.ts`. [Changing the interface](#changing-the-interface) shows what to do with these cards.

**Joining a battle.** `addPlayer(player, cardCount)` lets somebody in at any moment, also in `onStart`. Everything about them is optional: without a `name` they get one like other bots, and without `hp` and so on the values of the rules. Their turn comes when the round gets to them. A person needs `userId` and `name`, for example those of the `member` in an action, and everybody else `isBot: true`.

```ts
override onSideWon() {
  super.onSideWon();
  const { game } = this, state = ((game.mods ??= {}).ambush ??= { count: 0 }) as { count: number };
  if (state.count++ < 3) this.addPlayer({ name: 'Ogre', isBot: true, team: 2, hp: 20 }, 5);
}
```

`onSideWon` runs when only one side is left, and the battle goes on if another one is there afterwards. Nobody may be left at all, so check `this.alive`. A battle has room for 16, the dead included. When it is full, dead bots leave to make room, and otherwise `addPlayer` returns null. `removePlayer(player)` takes a dead player off the list earlier.

**Actions** receive `{rooms, room, member, isOwner, mode, setup, data, battle}`. `data` comes from the client, so check it. The handler must not be async. Throw `HttpError` or use `requireValue(condition, 403)` to refuse; nothing is saved then. `battle(change)` runs changes on the current battle.

**Queries** receive `{rooms, userId, data}` and are for what does not belong to one room, such as a list of rooms or a shop. `userId` is the account that asks. Otherwise they are like actions: not async, and the answer is an object.

**Player data** is kept with the accounts, apart from any room. `rooms.playerData(mod, userId)` reads it, and a third argument is merged into it. During an action it is only saved if the action goes through. Players can read their own.

**Who plays.** Override `lineup`, or `queueLineup` for modes with a queue, to add bots or set teams. Both return null when the game cannot start:

```ts
extendRooms: (Base) => class extends Base {
  override lineup(...args: Parameters<InstanceType<typeof Base>['lineup']>) {
    const [, mode, member] = args;
    return mode === 'boss-fight'
      ? [{ userId: member.id, name: member.name }, { name: 'Boss', isBot: true }]
      : super.lineup(...args);
  }
},
```

**Other bots.** Override `botPlayerOf` to return a [`BotPlayer`](../server/rooms/service.ts) for the rooms where it should choose the moves of the computer players. If it fails or chooses an illegal move, the built-in bot moves.

`extendRooms` works in all rooms, so check the mode, or whether the mod is on with `this.variant(mode, room).setup.mods`.

## Changing the interface

`style.css` and `client.tsx` change the interface. They count where the mod is on: in rooms that use it, and in the menu if it is on by default. The style of a mod with a mode also counts in the menu, for the button of that mode. A mod with nothing else, such as a theme, is [turned on in Settings](#where-a-mod-is-on) and counts everywhere.

**Styles.** Colors, corners and fonts have names, listed in [`tokens.css`](../modern/src/design/tokens.css). Changing a name changes it everywhere:

```css
:root { --page: #223344; --team-1-ground: #aaddff; }
.hand-card { border-radius: 8px; }
.wave { padding: 5px 20px; background: var(--brand); color: var(--mint); font-size: 25px; }
```

**Options.** `settings` work for interface mods as they do for rooms, and appear below their switch. In `data.json`:

```json
{ "settings": { "corners": { "name": "Corners", "default": "round", "options": ["round", "square"] } } }
```

Styles read them from attributes, `data-<mod>-<setting>`, and `client.tsx` from `mod.settings.corners`:

```css
:root[data-my-mod-corners="square"] { --radius-m: 0; }
```

**Buttons.** Every `Button` shows by itself when it is pressed. To give one a look of your own, use `[data-held]`, not `:active`:

```css
.wave { background: url("/images/my-mod/wave-up.png"); }
.wave:hover { background-image: url("/images/my-mod/wave-over.png"); }
.wave[data-held] { background-image: url("/images/my-mod/wave-down.png"); }
```

The game sets `data-held` on a `Button` for as long as it counts as pressed: with every mouse button until the release or until the pointer leaves, and with a finger until it lifts or drags. `:active` is up to the browser. Chrome, for example, drops it as soon as the mouse moves with the right button down.

`<html data-layout>` is `desktop`, `portrait` or `landscape`. Sizes are in the pixels of the original's stage, which fits itself to the window.

**Code.** `client.tsx` exports up to seven things. The interface is made of [Preact](https://preactjs.com) components:

```tsx
import { MiraclesButton } from '#modern/battle/RosterView.tsx';
import { Button, Fit, after, modTools, ms, playSound, sounds, type ClientMod } from '#modern/mods/api.ts';

const mod = modTools('my-mod');
const Wave = () => <Button class="wave framed" action={() => mod.action('wave')}><Fit>{mod.text('wave')}</Fit></Button>;

export default {
  views: [after(MiraclesButton, Wave)],
  events: {
    'my-mod:wave': (event, { effects }) => effects.picture(<div class="wave-picture">👋</div>, ms.long),
  },
  bible: { waves: () => <div class="bible-note">{mod.text('about')}</div> },
} satisfies ClientMod;
```

| Entry | Purpose |
| --- | --- |
| `views` | `after(View, Mine)` and `before(View, Mine)` show something next to a component, with the same props. `wrap(View, (Original) => (props) => …)` replaces it; the new one can show `<Original {...props} />` |
| `roomButtons` | Buttons for what can be set before a battle, next to those of the Apocalypse and the mods. Use the `RoomButton` of `mods/api` and no place or size of your own: the game arranges the buttons of all mods |
| `barButtons` | The same in the top bar, beside the Bible, with the `BarButton` of `mods/api` |
| `events` | What a battle shows for an event. `server.ts` sends one with `this.emit('my-mod:wave')`. The handler gets `(event, battle, next)`, and the battle waits for it. For an original event such as `gift`, `next()` plays it as usual |
| `bible` | Pages of the Bible. Their names are texts of the mod |
| `screens` | Whole pages between the two bars |
| `sounds` | Other files for the sounds of the game, such as `{[sounds.click]: '/audio/my-click.mp3'}` |

Every component in a `.tsx` file of [`modern/src/`](../modern/src) can be changed. To find one, search there for the class that the browser's inspector shows. `mods/api` has what most mods need, and other files can be imported too.

**Cards of others** have the `modelId` -1 when this player cannot see them, and looking up such a card is an error. This shows those that `canSeeHand` allows, and the event with `secretOf`, both from [Cards of others](#code):

```tsx
import { FighterRow } from '#modern/battle/RosterView.tsx';
import type { Fighter } from '#modern/battle/fighters.ts';
import { after, ms, type Battle, type ClientMod } from '#modern/mods/api.ts';
import { slotModel } from '#modern/platform.ts';

function Cards({ battle, fighter }: { battle: Battle; fighter: Fighter }) {
  const items = battle.shown.value?.players.find(({ id }) => id === fighter.id)?.items ?? [];
  // Empty places have the `modelId` 0.
  const cards = items.filter(({ modelId }) => modelId > 0).map(slotModel);
  return fighter === battle.self ? null : <small class="known-cards">{cards.map(({ name }) => name).join(', ')}</small>;
}

export default {
  views: [after(FighterRow, Cards)],
  events: {
    'my-mod:peek': ({ item }, { effects }) => effects.picture(<b class="peek">{slotModel(item!).name}</b>, ms.long),
  },
} satisfies ClientMod;
```

| `modTools(id)` | |
| --- | --- |
| `text(key, values)` | A text under `strings` in `i18n/`, with `{{name}}` replaced |
| `action(name, data)` | Calls one of the `actions` in `server.ts`, in a room |
| `query(name, data)` | Asks one of the `queries` in `server.ts` |
| `open(screen, props)` | Opens one of the `screens` |
| `playerData()` | What `rooms.playerData` keeps for this player |
| `settings`, `isOn` | The settings of the room, or of the player for an interface mod, and whether the mod is on |

**Screens.** A screen with the name of a mode opens when a player chooses that mode, and again when they leave one of its rooms. That way `open-melee` in Dogfield-mods shows its list:

```tsx
export default { screens: { 'open-melee': Rooms } } satisfies ClientMod;
```

Others open with `mod.open('profile', { userId })`, where the second part becomes the props of the component. Back returns to where the player was, and the title is a text of the mod with the name of the screen. Screens have the background and size of the other pages: 660 pixels wide on an upright phone, otherwise 1080, zoomed to the window. `createRoom(mode, password)` and `openMode(mode, roomId)` lead into rooms. Opening a screen in a battle does not stop the clock; `openDialog` shows something over it instead.

`effects.picture(content, duration)` shows something over the board, and waits. Use `ms` for times, so that they fit the rest of the battle, and `var(--fast)` to `var(--death)` in styles. Both follow the rule `animationPercent`; `paced(time)` does the same for times in `style`. A mod can give the chat of a room a second audience: set `room.value.chat.group` to a `label` and a `send(text)`, and hand in the answers with `chat.receive(message)`, like `tournament` does for contestants and watchers. Values from `signal` redraw whatever shows them when they change. `shown` of a battle is the last state from the server whose events are over.

**Mistakes.** A wrong import or a typo in a style stops the server and names the file and line. If something fails while playing, the game shows the original part instead, or an empty screen with a Back button, and writes `[my-mod]` with the error to the browser's console. To see whether a problem comes from a mod, open `/?mods=off`, which leaves out all interface changes, and the modes of mods in the menu. Rooms keep their mods. Restart the server after a change; open pages reload when the mods differ.

## Texts

`name` and `text` in the content are the English texts. Files in `i18n/` translate them, and can replace any text of the game:

```json
{
  "strings": { "name": "Poison", "settings.strength": "PV perdus" },
  "cards": { "poison/poison-dagger": "Dague empoisonnée" },
  "curseNames": { "poison": "Poison" },
  "abilities": { "poison/poison-dagger": "Poison si dégâts" }
}
```

- `strings` has the `name` and `description` of the mod, `settings.<id>` and, for options, `settings.<id>.<option>`. Texts for `client.tsx` go here too, also in English, in `i18n/en.json`.
- `cards` names cards by key. `abilities` has texts by ability, or by the key of a card with its own.
- The others are the groups in `public/i18n/<language>.json`, such as `modeNames`, `curseDescriptions`, `elementNames`, `guardianNames`, and `reference` for categories. Descriptions of elements can use `{{fire}}` for the colored name of an element.

English fills in for languages the mod does not cover. To add a language, put `"langNames": {"de": "Deutsch"}` in `i18n/en.json` and add a full `public/i18n/de.json`.

## Images and sounds

| Content | Files under `public/images/` |
| --- | --- |
| Card | `items/<category>/<imageName>.webp` |
| Curse | `curses/small/<id>.webp` and `curses/medium/<id>.webp` |
| Element | `elements/<id>.webp`, 20 × 20 |
| Guardian | `guardians/small/<id>.webp` 50 × 40, `guardians/medium/<id>.webp` 80 × 64 and `guardians/large/<id>.webp` 300 × 300 |

A card's `imageName` defaults to its ID. It can also be an absolute path such as `/images/my-mod/card.png`.

A file with the same path as an original replaces it, and the last loaded mod wins. Browsers cache the originals for up to 30 days, so returning players may need a hard refresh to see a replacement.

## Limits

- The Bible covers added content and changed rules, but not what code does. Replace its texts under `reference` to explain that.
- Rooms keep the owner's choice when the server restarts, but follow the mods as they are then. Changed rules also apply to battles that were running. A room whose settings no longer work goes back to the usual mods.
- Changing which cards or modes exist closes open rooms at the next start. Accounts and Duel records are kept.
- The Flash games do not know mods.

## Testing a mod

A mod can have tests beside its files: `*.test.mjs` for the server and `*.browser.mjs` for the interface. [`server/tests/mod-fixtures.mjs`](../server/tests/mod-fixtures.mjs) and [`modern/tests/helpers.mjs`](../modern/tests/helpers.mjs) load mods, start battles and open pages.

```sh
npm run mods:check
npm run mods:check:browser
```

The first one also checks the types of everything in `mods/`, for which the folder needs a `tsconfig.json` like the one of Dogfield-mods. Run both after updating the game: mods can use any part of it, so an update can break them.

## Changing the mod system

[`server/mods.ts`](../server/mods.ts) loads mods and builds the `Battle` class of each room. In [`server/mods/`](../server/mods), `schema.ts` is the format, `effects.ts` the moments and operations, and `formula.ts` the formulas. For interfaces, [`src/domain/mod-content.ts`](../src/domain/mod-content.ts) and [`src/mods.ts`](../src/mods.ts) have what the client knows about mods, without interface code. [`modern/src/mods/`](../modern/src/mods) applies `client.tsx` and `style.css`, which [`server/client-bundle.ts`](../server/client-bundle.ts) builds into the page.
