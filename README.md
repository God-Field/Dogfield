# Dogfield


Dogfield is a complete TypeScript port of the official God Field client, with a local game server.

It's playable in the browser (even on phones), or with a patched Android app. It mirrors the latest version of the game. We also have full support for the old Flash versions.

## Quick start

```sh
npm ci
npm run server
```

Open <http://127.0.0.1:8787>.

To install it on a phone, serve it over HTTPS, open the home page, and use **Add to Home screen** (Chrome on Android) or **Share > Add to Home Screen** (Safari on iOS).

## Other clients

| Client | How to play |
| --- | --- |
| Flash 2013 | <http://127.0.0.1:8787/flash/> |
| Flash May 2010 | <http://127.0.0.1:8787/flash/?version=201005> |
| Flash Aug 2010 | <http://127.0.0.1:8787/flash/?version=201008> |
| Android | `npm run apk:setup && npm run apk:patch`, install `public/apk/God-Field-1.5.32-modded.apk`, then set the server address in the app |

Flash runs on the bundled Ruffle build. See [Flash](docs/FLASH.md) and [Android](docs/APK.md) for details.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST`, `PORT` | `0.0.0.0`, `8787` | Listen address |
| `DATA_DIR` | `.local-server` | Saved state |
| `ALLOWED_ORIGINS` | - | Extra allowed web origins |
| `SERVER_PLUGIN` | - | Module with another battle engine or bot player for the rooms, see [architecture](docs/ARCHITECTURE.md) |
| `FLASH_PORT` | `58001` | Flash Projector TCP port (`0` disables) |
| `MODS` | - | [Mods](docs/MODDING.md) from `mods/` to load, comma-separated |

## Development

```sh
npm run typecheck
npm test
```

Browser, Flash, APK and log-replay checks are described in [Architecture](docs/ARCHITECTURE.md#checks).

| Path | Contents |
| --- | --- |
| `modern/` | [Browser client](modern/README.md) |
| `src/` | Shared game rules, data and services |
| `server/` | Server, persistence, rooms, bots, Flash protocols |
| `public/` | Client assets and patched Flash movies |
| `mods/` | [Mods](docs/MODDING.md), which are not part of this repository. [Dogfield-mods](https://github.com/God-Field/Dogfield-mods) has ready ones |
| `tools/` | Client patchers and verification tools |

## Docs

- [Architecture and server API](docs/ARCHITECTURE.md)
- [Mods](docs/MODDING.md)
- [Behavior accuracy and known gaps](docs/BEHAVIOR.md)
- [Flash clients](docs/FLASH.md) · [Flash assets](docs/FLASH-ASSETS.md)
- [Android app](docs/APK.md)
- [Live-service research tools](tools/live-games/README.md)
