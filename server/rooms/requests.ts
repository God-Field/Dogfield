import type { RoomPayload } from '../types.ts';
import { engine } from '../engine.ts';
import { requireValue } from '../errors.ts';
import type { ModRegistry } from '../mods.ts';

export const ownerOnlyActions = new Set([
  'reset-game',
  'start-game',
  'shuffle-teams',
  'set-tiebreak',
  'set-room-locked',
  'set-mods',
]);
const knownActions = new Set<string>([
  ...Object.values(engine.cloudFunction),
  ...Object.values(engine.roomAction),
]);
const wireStringFields = [
  'mode',
  'roomId',
  'userName',
  'password',
  'userId',
  'text',
];
const wireIntegerFields = ['team', 'gf', 'playerCount'];
const wireBooleanFields = ['isLocked'];

function requireFieldType(
  payload: Record<string, unknown>,
  fieldName: string,
  isExpectedValue: (value: unknown) => boolean,
): void {
  const value = payload[fieldName];
  if (value === null || value === undefined) {
    return;
  }
  requireValue(isExpectedValue(value));
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value);

function requireFieldTypes(payload: Record<string, unknown>): void {
  for (const fieldName of wireStringFields) {
    requireFieldType(
      payload,
      fieldName,
      (value) => typeof value === 'string',
    );
  }
  for (const fieldName of wireIntegerFields) {
    requireFieldType(
      payload,
      fieldName,
      (value) => typeof value === 'number' && Number.isInteger(value),
    );
  }
  for (const fieldName of wireBooleanFields) {
    requireFieldType(
      payload,
      fieldName,
      (value) => typeof value === 'boolean',
    );
  }
  requireFieldType(
    payload,
    'command',
    isRecord,
  );
  requireFieldType(
    payload,
    'mods',
    (value) => Array.isArray(value) && value.every((id) => typeof id === 'string'),
  );
  requireFieldType(
    payload,
    'settings',
    (value) => isRecord(value) && Object.values(value).every(isRecord),
  );
}

export function parseRoomPayload(
  action: string,
  input: unknown,
  mods: ModRegistry,
): RoomPayload {
  requireValue(knownActions.has(action) || mods.action(action), 404);
  // Account updates accept an empty or legacy payload and perform no room action.
  if (action === 'update-account') {
    return {};
  }
  requireValue(input && typeof input === 'object' && !Array.isArray(input));
  requireFieldTypes(input as Record<string, unknown>);
  const payload = input as RoomPayload;
  requireValue(
    typeof payload.mode === 'string' && mods.hasMode(payload.mode),
  );
  if (action === 'get-record') {
    requireValue(mods.isRated(payload.mode));
    return payload;
  }
  return payload;
}

export function requireModeAction(mode: string, action: string): void {
  if (action === 'set-mods') {
    requireValue(mode !== 'duel');
  }
  if (mode === 'training') {
    requireValue(
      // The official server knows no `leave-room` here, and keeps the games that players abandon.
      ['start-game', 'submit-command', 'reset-game', 'set-mods', 'leave-room'].includes(action),
    );
  }
  if (mode === 'duel') {
    requireValue(
      [
        'join-room',
        'submit-command',
        'leave-room',
        'reset-game',
        'kick-user',
      ].includes(action),
    );
  }
}
