
export const cloudFunction = {
  updateAccount: 'update-account',
  createRoom: 'create-room',
  getRecord: 'get-record',
} as const;

export const roomAction = {
  joinRoom: 'join-room',
  leaveRoom: 'leave-room',
  kickUser: 'kick-user',
  keepAlive: 'keep-alive',
  resetGame: 'reset-game',
  startGame: 'start-game',
  shuffleTeams: 'shuffle-teams',
  makeEntry: 'make-entry',
  cancelEntry: 'cancel-entry',
  setTiebreak: 'set-tiebreak',
  setRoomLocked: 'set-room-locked',
  submitCommand: 'submit-command',
  postMessage: 'post-message',
  setMods: 'set-mods',
} as const;

export const firestoreDocument = {
  userCount: 'status/user_count',
  rankings: (mode: string): string => `rankings/${mode}`,
  records: (userId: string): string => `records/${userId}`,
  room: (mode: string, roomId: string): string => `modes/${mode}/rooms/${roomId}`,
  roomMessages: (mode: string, roomId: string, audience: string): string => `modes/${mode}/rooms/${roomId}/messages/${audience}`,
} as const;
