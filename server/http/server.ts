import Fastify, {
  LogController,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifySSE from '@fastify/sse';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { STATUS_CODES } from 'node:http';
import { Store } from '../store.ts';
import {
  RoomService,
  type BotPlayer,
  USER_COUNT_REFRESH_INTERVAL_MS,
} from '../rooms/service.ts';
import type { BattleOpener } from '../battle/battle.ts';
import { AccountService } from '../accounts.ts';
import { ModRegistry } from '../mods.ts';
import { HttpError, requireValue } from '../errors.ts';
import { bundleClient } from '../client-bundle.ts';
import { registerDocumentRoutes } from './documents.ts';
import { FlashAccounts } from '../flash/accounts.ts';
import { FlashService } from '../flash/service.ts';
import { attachFlashWebSocket } from '../flash/transport.ts';
import { registerFlashRoutes } from '../flash/http.ts';
const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
const require = createRequire(import.meta.url);
const defaultRuffleDirectory = resolve(require.resolve('@ruffle-rs/ruffle'), '..');
/** What the build writes into `dist`. */
const clientFiles = ['main.js', 'main.css'];
const defaultAllowedOrigins = [
  'https://godfield.net',
  'https://www.godfield.net',
];
// godfield.net serves media under these paths with a longer cache lifetime
// than the rest of the site.
const mediaAssetPath = /^\/(?:images|audio)\//;
const mediaCacheControl = 'max-age=2592000';
const otherCacheControl = 'max-age=3600';
const corsAllowHeaders = 'authorization, content-type';
const corsAllowMethods = 'GET, POST, DELETE, OPTIONS';
const extensionOriginProtocols = new Set([
  'chrome-extension:',
  'moz-extension:',
  'safari-web-extension:',
  'ms-browser-extension:',
]);
function isExtensionOrigin(origin: string) {
  try {
    return extensionOriginProtocols.has(new URL(origin).protocol);
  } catch {
    return false;
  }
}

function addOfficialAssetHeaders(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const path = new URL(request.url, 'http://localhost').pathname;
  reply.header(
    'Cache-Control',
    mediaAssetPath.test(path) ? mediaCacheControl : otherCacheControl,
  );
}

function addCrossOriginHeaders(
  request: FastifyRequest,
  reply: FastifyReply,
  origin: string,
) {
  reply.header('Access-Control-Allow-Origin', origin);
  reply.header('Vary', 'Origin');
  reply.header('Access-Control-Allow-Headers', corsAllowHeaders);
  reply.header('Access-Control-Allow-Methods', corsAllowMethods);
  reply.header('Access-Control-Max-Age', '600');
  if (request.headers['access-control-request-private-network'] === 'true') {
    reply.header('Access-Control-Allow-Private-Network', 'true');
  }
}

export interface ServerOptions {
  store?: Store;
  botInterval?: number;
  /** How often to look for players who are gone. Without bots it is off, unless this is set. */
  presenceInterval?: number;
  /** How often pages have to answer that they are still there. */
  pingInterval?: number;
  assets?: string;
  allowedOrigins?: Iterable<string>;
  flashAssets?: string;
  flashStartingCredits?: number;
  flashRuffle?: string;
  mods?: ModRegistry;
  /** Another engine for the rooms without mods, with the same rules as `Battle`. */
  openBattle?: BattleOpener;
  botPlayer?: BotPlayer;
}
export async function createServer({
  store = new Store(),
  botInterval = 500,
  presenceInterval = botInterval > 0 ? 1000 : 0,
  pingInterval = 15000,
  assets = resolve(repositoryRoot, 'public'),
  allowedOrigins = [],
  flashAssets = resolve(repositoryRoot, 'public/flash/assets'),
  flashStartingCredits = 1000,
  flashRuffle = defaultRuffleDirectory,
  openBattle,
  botPlayer,
  mods = new ModRegistry(),
}: ServerOptions = {}) {
  store.useContent(mods.contentKey);
  const loaded = [...mods.mods.values()];
  /** The client with the interfaces of mods, by path in `dist`. */
  const modded = mods.interfaces.length > 0 ? await bundleClient(mods.interfaces) : {};
  const rooms = new (loaded.reduce((Result, { extendRooms }) => extendRooms?.(Result) ?? Result, RoomService))(store, { mods, openBattle, botPlayer });
  const accounts = new AccountService(store);
  const flash = new FlashService(undefined, new FlashAccounts(store, flashStartingCredits));
  const crossOriginAllowlist = new Set([
    ...defaultAllowedOrigins,
    ...allowedOrigins,
  ]);
  const server = Fastify({
    bodyLimit: 65536,
    forceCloseConnections: true,
    logger: {
      level: 'error',
    },
    logController: new LogController({
      disableRequestLogging: true,
    }),
  });
  const authenticateRequest = (request: FastifyRequest) => {
    const requestUrl = new URL(request.url, 'http://localhost');
    return accounts.authenticate(
      request.headers.authorization?.replace(/^Bearer /, '') ??
        requestUrl.searchParams.get('token'),
    );
  };
  server.addHook('onRequest', async (request, reply) => {
    const requestOrigin = request.headers.origin;
    if (requestOrigin) {
      let originHost: string;
      try {
        originHost = new URL(requestOrigin).host;
      } catch {
        throw new HttpError(403);
      }
      const isCrossOrigin = originHost !== request.headers.host;
      if (isCrossOrigin) {
        const isAllowedOrigin =
          crossOriginAllowlist.has(requestOrigin) ||
          isExtensionOrigin(requestOrigin);
        requireValue(isAllowedOrigin, 403);
        addCrossOriginHeaders(request, reply, requestOrigin);
      }
    }
    if (request.method === 'OPTIONS') {
      return reply.code(204).send();
    }
    if (
      request.url.startsWith('/api/') &&
      !(request.method === 'POST' && request.url.split('?')[0] === '/api/auth')
    ) {
      authenticateRequest(request);
    }
  });
  server.setErrorHandler((error, request, reply) => {
    const status =
      error instanceof HttpError
        ? error.status
        : ((
            error as {
              statusCode?: number;
            }
          ).statusCode ?? 500);
    if (status >= 500) {
      request.log.error(error);
    }
    const message =
      error instanceof HttpError
        ? error.message
        : `${status} ${STATUS_CODES[status] ?? 'Error'}\n`;
    void reply.code(status).type('text/plain; charset=utf-8').send(message);
  });
  server.setNotFoundHandler((request, reply) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      /^\/(images|audio)\/[a-zA-Z0-9_./-]+$/.test(path)
    ) {
      return reply.redirect(`https://godfield.net${path}`);
    }
    return reply
      .code(404)
      .type('text/plain; charset=utf-8')
      .send('404 Not Found\n');
  });
  await server.register(fastifySSE, {
    heartbeatInterval: 15000,
  });
  server.addHook('onSend', async (request, reply, payload) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (
      reply.statusCode >= 200 &&
      reply.statusCode < 300 &&
      !path.startsWith('/api/') &&
      !path.startsWith('/flash/') &&
      path !== '/crossdomain.xml'
    ) {
      const modified = path === '/mods.json'
        || (clientFiles.includes(path.slice(1)) && loaded.length > 0)
        || mods.publicDirectories.some((directory) => existsSync(resolve(directory, `.${decodeURIComponent(path)}`)));
      if (modified) {
        reply.header('Cache-Control', 'no-cache');
      } else {
        addOfficialAssetHeaders(request, reply);
      }
    }
    return payload;
  });
  await server.register(fastifyStatic, {
    root: [...mods.publicDirectories, resolve(assets)],
    index: false,
  });
  registerFlashRoutes(server, flash, { assets: flashAssets, ruffle: flashRuffle });
  const closeFlashWebSocket = attachFlashWebSocket(server.server, flash);
  server.addHook('preClose', async () => {
    closeFlashWebSocket();
  });
  server.post('/api/auth', async () => accounts.create());
  server.get('/api/auth', async (request) => ({ uid: authenticateRequest(request) }));
  server.delete('/api/auth', async (request) => {
    accounts.delete(authenticateRequest(request));
    return {};
  });
  server.addHook('onSend', async (request, reply, payload) => {
    if (
      request.url.startsWith('/api/') &&
      !request.url.startsWith('/api/watch')
    ) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });
  registerDocumentRoutes(server, store, authenticateRequest, mods, rooms.presence, pingInterval);
  server.post<{
    Params: {
      action: string;
    };
  }>('/api/functions/:action', async (request, reply) => {
    const payload = request.body ?? {};
    const action = request.params.action;
    try {
      const result = rooms.invoke(
        action,
        authenticateRequest(request),
        payload,
      );
      const actionPayload =
        typeof payload === 'object' && payload !== null
          ? (payload as Record<string, unknown>)
          : {};
      request.log.info(
        {
          action,
          mode: actionPayload.mode,
          roomId:
            actionPayload.roomId ??
            (typeof result === 'object' && result !== null
              ? (result as Record<string, unknown>).roomId
              : undefined),
          requestId: request.id,
        },
        'Room action completed',
      );
      return result === null ? reply.code(200).send() : reply.send(result);
    } catch (error) {
      request.log.warn(
        {
          action,
          requestId: request.id,
          error: error instanceof Error ? error.message : String(error),
        },
        'Room action failed',
      );
      throw error;
    }
  });
  // Clients reload when the version is not the one they started with.
  const version = createHash('sha256').update(JSON.stringify(mods.content));
  for (const file of clientFiles) {
    const path = resolve(repositoryRoot, 'dist', file);
    version.update(modded[file] ?? (existsSync(path) ? readFileSync(path) : ''));
  }
  const etag = `"${version.digest('hex')}"`;
  server.get('/mods.json', async (_request, reply) => reply.header('ETag', etag).send(mods.content));
  server.get('/', (_request, reply) =>
    reply.sendFile('index.html', resolve(repositoryRoot, 'modern')),
  );
  for (const file of clientFiles) {
    const content = modded[file];
    server.get(`/${file}`, (_request, reply) => content === undefined
      ? reply.sendFile(file, resolve(repositoryRoot, 'dist'))
      : reply.type(file.endsWith('.js') ? 'text/javascript' : 'text/css').send(content),
    );
  }
  const botTimer =
    botInterval > 0
      ? setInterval(() => {
          try {
            rooms.advanceBotTurns();
            flash.tick();
          } catch (error) {
            server.log.error(error, 'Bot turn failed');
          }
        }, botInterval)
      : null;
  const presenceTimer = presenceInterval > 0 ? setInterval(() => rooms.checkPresence(), presenceInterval) : null;
  const userCountTimer = setInterval(() => {
    try {
      rooms.refreshUserCounts();
    } catch (error) {
      server.log.error(error, 'User count refresh failed');
    }
  }, USER_COUNT_REFRESH_INTERVAL_MS);
  userCountTimer.unref();
  server.addHook('onClose', async () => {
    if (botTimer) {
      clearInterval(botTimer);
    }
    if (presenceTimer) {
      clearInterval(presenceTimer);
    }
    clearInterval(userCountTimer);
    await botPlayer?.close?.();
  });
  if (!store.get('status/user_count')) {
    store.set('status/user_count', {
      training: 0,
      private: 0,
      duel: 0,
    });
  }
  if (!store.get('status/min_version')) {
    store.set('status/min_version', {
      android: '1.5.27',
      iOS: '1.5.27',
    });
  }
  for (const mod of loaded) {
    await mod.onServer?.(server, rooms);
  }
  return {
    server,
    store,
    rooms,
    flash,
  };
}
