import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ModRegistry } from '../mods.ts';
import { playerDataPath } from '../rooms/duel.ts';
import type { Presence } from '../rooms/presence.ts';
import type { Store } from '../store.ts';
import type { Room, StoredDocument } from '../types.ts';
import { requireValue } from '../errors.ts';
import { roomFor } from './hidden-hands.ts';

const originalModes = new ModRegistry();
const roomDocument = /^modes\/[^/]+\/rooms\/[^/]+$/;

export function canReadDocument(
  store: Store,
  path: string,
  userId: string,
  mods = originalModes,
): boolean {
  if (
    path === 'status/user_count' ||
    path === `records/${userId}`
  ) {
    return true;
  }
  if (mods.content.mods.some(({ id }) => path === playerDataPath(id, userId))) {
    return true;
  }
  const [collection, rankedMode, ...rest] = path.split('/');
  if (collection === 'rankings' && rest.length === 0) {
    return mods.isRated(rankedMode);
  }
  const documentMatch =
    /^modes\/([^/]+)\/rooms\/([^/]+)(?:\/messages\/(all|team[1-8]))?$/.exec(
      path,
    );
  if (!documentMatch) {
    return false;
  }
  const [, mode, roomId, channel] = documentMatch;
  if (!mods.hasMode(mode)) {
    return false;
  }
  // The official client subscribes before joining. Actions and chat require membership.
  if (!channel) {
    return true;
  }
  const room = store.get<Room>(
    `modes/${mode}/rooms/${roomId}`,
  );
  if (!room) {
    return true;
  }
  if (!room.users.some((user) => user.id === userId)) {
    return false;
  }
  if (channel.startsWith('team')) {
    return (
      room.game?.players.some(
        (player) =>
          player.userId === userId &&
          `team${player.team}` === channel,
      ) ?? false
    );
  }
  return true;
}

export function registerDocumentRoutes(
  server: FastifyInstance,
  store: Store,
  authenticateRequest: (request: FastifyRequest) => string,
  mods: ModRegistry,
  presence: Presence,
  reopenInterval: number,
): void {
  const documentFor = (userId: string, path: string, value: StoredDocument | null) =>
    value && roomDocument.test(path) ? roomFor(userId, value as Room, path.split('/')[1], mods) : value;

  function getAuthorizedDocument(request: FastifyRequest): {
    path: string;
    userId: string;
  } {
    const userId = authenticateRequest(request);
    const path = new URL(request.url, 'http://localhost').searchParams.get(
      'path',
    );
    requireValue(path && canReadDocument(store, path, userId, mods), 403);
    return {
      path,
      userId,
    };
  }

  /** Counts whoever watches a room as present. Their page has to replace its connection regularly, or it ends. */
  function followVisit(path: string, userId: string, reply: FastifyReply): () => void {
    const disconnect = presence.connect(path, userId);
    let isAsked = false;
    const timer = setInterval(() => {
      if (isAsked) {
        // Closing can take long when nobody is there, and their absence begins now.
        disconnect();
        reply.sse.close();
      } else {
        isAsked = true;
        void reply.sse.send({ event: 'reopen', data: null }).catch(() => {});
      }
    }, reopenInterval);
    timer.unref();
    return () => {
      clearInterval(timer);
      disconnect();
    };
  }

  server.get('/api/doc', async (request, reply) => {
    const { path, userId } = getAuthorizedDocument(request);
    return reply.send(documentFor(userId, path, store.get(path)));
  });
  server.get(
    '/api/watch',
    {
      sse: 'manual',
    },
    async (request, reply) => {
      const { path, userId } = getAuthorizedDocument(request);
      reply.sse.keepAlive();
      const sendSnapshot = (value: StoredDocument | null) => {
        if (!canReadDocument(store, path, userId, mods)) {
          reply.sse.close();
          return;
        }
        void reply.sse
          .send({
            data: documentFor(userId, path, value),
          })
          .catch(() => reply.sse.close());
      };
      const roomPath = path.includes('/messages/')
        ? path.split('/messages/')[0]
        : null;
      const closeIfAccessRevoked = () => {
        if (!canReadDocument(store, path, userId, mods)) {
          reply.sse.close();
        }
      };
      store.on(path, sendSnapshot);
      if (roomPath) {
        store.on(roomPath, closeIfAccessRevoked);
      }
      const endVisit = roomDocument.test(path) ? followVisit(path, userId, reply) : null;
      reply.sse.onClose(() => {
        endVisit?.();
        store.off(path, sendSnapshot);
        if (roomPath) {
          store.off(roomPath, closeIfAccessRevoked);
        }
      });
      sendSnapshot(store.get(path));
    },
  );
}
