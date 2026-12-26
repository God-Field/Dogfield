# Architecture

## Runtime

- `src/engine/` and `src/domain/` contain shared headless game rules and data models.
- `modern/` contains the browser client, described in [its own README](../modern/README.md). `src/` has what it shares with the server and tools, and its local-server adapter.
- `server/` owns accounts, rooms, matchmaking, bots, persistence, HTTP/SSE, and authoritative battle transitions.
- `server/flash/` hosts the separate 2013 and 2010 Flash game protocols and rules.
- `public/` contains browser assets and the patched Flash movies.
- `mods/` contains [mods](MODDING.md), and is not part of this repository. The server checks and loads their `data.json` and `server.ts` files at startup and serves the added content as `/mods.json`. A room without mods runs the original `Battle` class.

The server imports the shared engine through `server/engine-entry.ts`. The build bundles the browser client as `dist/main.js` and `dist/main.css`.

## Local service

The browser client sends actions to `POST /api/functions/<action>` with a local bearer token. It reads documents through `GET /api/doc` and subscribes to updates through `GET /api/watch` (SSE). The routes retain the document paths and wire fields the client expects.

Unlike the official service, both only send players their own cards ([`hidden-hands.ts`](../server/http/hidden-hands.ts)). Still readable are the real cards behind the own Dream, and the values of players hidden by Fog.

The server saves accounts, rooms, chat, bans, and Duel records to `.local-server/state.json`. This JSON store and local bearer accounts replace Firestore and Firebase Auth. They do not share production accounts or data.

`SERVER_PLUGIN` names a module whose default export may have `openBattle`, another engine with the same rules for the rooms, and `botPlayer`, which moves the computer players of the games it wants (`BotPlayer` in `server/rooms/service.ts`). When the bot player fails or chooses an illegal move, the built-in bot moves. Rooms with [mods](MODDING.md) use neither, because both know only the original cards and rules.

Static files under `/images/` and `/audio/` use `Cache-Control: max-age=2592000`; other static files use `max-age=3600`, matching godfield.net. API responses remain `no-store`.

| Route | Purpose |
| --- | --- |
| `POST /api/auth` | Create a local account |
| `DELETE /api/auth` | Delete the caller's local account |
| `POST /api/functions/<action>` | Run a room or game action |
| `GET /api/doc?path=...` | Read an authorized document |
| `GET /api/watch?path=...` | Subscribe to document snapshots. Whoever watches a room counts as present in it. After 15 seconds it gets a `reopen` event, and has 15 more to replace the connection with a new one before it is closed |

## Checks

```sh
npm run typecheck
npm test
```

`npm test` runs local client, engine, and server tests without contacting production services or reading live logs. `npm run test:browser` uses the Chromium executable of `CHROMIUM_PATH` and also plays with the sample mods in `server/tests/mods/`. `npm run mods:check` and `npm run mods:check:browser` test what is in `mods/`; run them after changes to battles or the interface. Flash checks are separate: `npm run test:flash:browser` and `npm run test:flash:parity`.

The oracle verifier compares local replay against JSONL recordings supplied through `--logs=...`; `--oracle` writes a parity report. Bot verification accepts the same external corpus through its options and `REFACTOR_ROOT`. No official-service logs are bundled here.
