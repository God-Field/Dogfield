import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../store.ts';
import {
  DUEL_MATCHMAKING_RATING_BAND,
  DUEL_OPEN_MATCHMAKING_STORED_RATING,
  applyDuelRatingGains,
  canMatchDuel,
} from '../rooms/duel.ts';
import { RoomService } from '../rooms/service.ts';
import { Random } from '../random.ts';

const createDuelGame = ({
  winnerRating,
  loserRating,
  winnerIsBot = false,
  loserIsBot = false,
}) => ({
  players: [
    {
      id: 1,
      userId: 'winner',
      name: 'Winner',
      rating: winnerRating,
      dead: false,
      isBot: winnerIsBot,
    },
    {
      id: 2,
      userId: 'loser',
      name: 'Loser',
      rating: loserRating,
      dead: true,
      isBot: loserIsBot,
    },
  ],
});

const recordDuel = (game, records = {}) => {
  const store = new Store();
  for (const [userId, rating] of Object.entries(records)) {
    store.set(`records/${userId}`, { rating, gameCount: 1 });
  }
  const roomService = new RoomService(store, {
    random: new Random(1),
  });
  roomService.recordDuel(game);
  return roomService;
};

const observedRatingRows = [
  { winnerRating: -173, loserRating: 0, winnerGain: 18 },
  { winnerRating: -160, loserRating: -18, winnerGain: 18 },
  { winnerRating: -125, loserRating: 0, winnerGain: 17 },
  { winnerRating: -115, loserRating: 0, winnerGain: 17 },
  { winnerRating: -148, loserRating: -34, winnerGain: 17 },
  { winnerRating: -155, loserRating: -46, winnerGain: 17 },
  { winnerRating: -99, loserRating: 0, winnerGain: 17 },
  { winnerRating: -104, loserRating: -17, winnerGain: 17 },
  { winnerRating: 0, loserRating: 78, winnerGain: 17 },
  { winnerRating: -75, loserRating: 0, winnerGain: 17 },
  { winnerRating: -16, loserRating: 58, winnerGain: 17 },
  { winnerRating: -57, loserRating: 0, winnerGain: 17 },
  { winnerRating: -27, loserRating: 17, winnerGain: 17 },
  { winnerRating: -53, loserRating: -14, winnerGain: 16 },
  { winnerRating: -38, loserRating: 0, winnerGain: 16 },
  { winnerRating: -64, loserRating: -31, winnerGain: 16 },
  { winnerRating: -5, loserRating: 16, winnerGain: 16 },
  { winnerRating: -33, loserRating: -15, winnerGain: 16 },
  { winnerRating: -32, loserRating: -29, winnerGain: 16 },
  { winnerRating: 0, loserRating: 0, winnerGain: 16 },
  { winnerRating: 18, loserRating: 0, winnerGain: 16 },
  { winnerRating: 27, loserRating: 0, winnerGain: 16 },
  { winnerRating: 19, loserRating: -16, winnerGain: 16 },
  { winnerRating: 22, loserRating: -17, winnerGain: 16 },
  { winnerRating: 5, loserRating: -48, winnerGain: 15 },
  { winnerRating: 21, loserRating: -33, winnerGain: 15 },
  { winnerRating: 40, loserRating: -14, winnerGain: 15 },
  { winnerRating: 62, loserRating: 0, winnerGain: 15 },
  { winnerRating: 62, loserRating: -14, winnerGain: 15 },
  { winnerRating: 98, loserRating: 0, winnerGain: 15 },
  { winnerRating: 123, loserRating: 0, winnerGain: 15 },
  { winnerRating: 98, loserRating: -29, winnerGain: 15 },
  { winnerRating: 141, loserRating: 0, winnerGain: 14 },
  { winnerRating: 144, loserRating: 1, winnerGain: 14 },
  { winnerRating: 144, loserRating: 0, winnerGain: 14 },
  { winnerRating: 121, loserRating: -29, winnerGain: 14 },
  { winnerRating: 132, loserRating: -32, winnerGain: 14 },
  { winnerRating: 151, loserRating: -15, winnerGain: 14 },
  { winnerRating: 167, loserRating: 0, winnerGain: 14 },
  { winnerRating: 168, loserRating: -14, winnerGain: 14 },
  { winnerRating: 187, loserRating: 0, winnerGain: 14 },
];

test('duel rating reproduces every observed official game', () => {
  for (const row of observedRatingRows) {
    const game = createDuelGame(row);
    recordDuel(game);
    assert.equal(
      game.players[0].ratingGain,
      row.winnerGain,
      `winner ${row.winnerRating} vs loser ${row.loserRating}`,
    );
    assert.equal(
      game.players[1].ratingGain,
      -row.winnerGain,
      `loser ${row.loserRating} vs winner ${row.winnerRating}`,
    );
  }
});

test('duel rating uses the linear formula at every band boundary', () => {
  const boundaryCases = [
    { difference: -200, winnerGain: 14 },
    { difference: -132, winnerGain: 14 },
    { difference: -131, winnerGain: 15 },
    { difference: -44, winnerGain: 15 },
    { difference: -43, winnerGain: 16 },
    { difference: 43, winnerGain: 16 },
    { difference: 44, winnerGain: 17 },
    { difference: 131, winnerGain: 17 },
    { difference: 132, winnerGain: 18 },
    { difference: 200, winnerGain: 18 },
  ];
  for (const boundaryCase of boundaryCases) {
    const game = createDuelGame({
      winnerRating: 0,
      loserRating: boundaryCase.difference,
    });
    applyDuelRatingGains(game);
    assert.equal(
      game.players[0].ratingGain,
      boundaryCase.winnerGain,
      `difference ${boundaryCase.difference}`,
    );
    assert.equal(
      game.players[1].ratingGain,
      -boundaryCase.winnerGain,
      `loser difference ${boundaryCase.difference}`,
    );
  }
});

test('duel rating clamps differences beyond 200 rating points', () => {
  for (const ratingDifference of [-1000, 1000]) {
    const game = createDuelGame({
      winnerRating: 0,
      loserRating: ratingDifference,
    });
    applyDuelRatingGains(game);
    const expectedGain = ratingDifference < 0 ? 14 : 18;
    assert.equal(game.players[0].ratingGain, expectedGain);
    assert.equal(game.players[1].ratingGain, -expectedGain);
  }
});

// Queues each user for a duel in order, after storing the given ratings, and
// returns the room id each one was placed in.
const queueDuels = (ratings) => {
  const store = new Store();
  for (const [userId, rating] of Object.entries(ratings)) {
    store.set(`records/${userId}`, { rating, gameCount: 1 });
  }
  const roomService = new RoomService(store, {
    random: new Random(1),
  });
  return Object.fromEntries(
    Object.keys(ratings).map((userId) => [
      userId,
      roomService.invoke('create-room', userId, {
        mode: 'duel',
        userName: userId,
      }).roomId,
    ]),
  );
};

test('the open-matchmaking threshold is a displayed 2000', () => {
  assert.equal(DUEL_MATCHMAKING_RATING_BAND, 200);
  assert.equal(1500 + DUEL_OPEN_MATCHMAKING_STORED_RATING, 2000);
});

test('duel pairing keeps a +/-200 band below a displayed 2000', () => {
  for (const [waitingRating, joiningRating] of [
    [0, 0],
    [0, 200],
    [-200, 0],
    [299, 499],
    [499, 299],
    [-650, -451],
  ]) {
    assert.equal(
      canMatchDuel(waitingRating, joiningRating),
      true,
      `${waitingRating} vs ${joiningRating}`,
    );
  }
  for (const [waitingRating, joiningRating] of [
    [0, 201],
    [-201, 0],
    [298, 499],
    [499, 298],
    [-1000, 1000],
  ]) {
    assert.equal(
      canMatchDuel(waitingRating, joiningRating),
      false,
      `${waitingRating} vs ${joiningRating}`,
    );
  }
});

test('duel pairing keeps the band across the displayed 2000 line', () => {
  // Displayed 1999 against displayed 2500.
  assert.equal(canMatchDuel(499, 1000), false);
  assert.equal(canMatchDuel(1000, 499), false);
  // Displayed 1999 against displayed 2199 is still inside the band.
  assert.equal(canMatchDuel(499, 699), true);
  assert.equal(canMatchDuel(499, 700), false);
});

test('duel pairing has no band when both players are at a displayed 2000+', () => {
  for (const [waitingRating, joiningRating] of [
    [500, 500],
    [500, 701],
    [9500, 800],
    [800, 9500],
    [500, 100000],
  ]) {
    assert.equal(
      canMatchDuel(waitingRating, joiningRating),
      true,
      `${waitingRating} vs ${joiningRating}`,
    );
  }
});

test('duel matchmaking allows pairs at the band edges', () => {
  for (const [firstRating, secondRating] of [
    [0, DUEL_MATCHMAKING_RATING_BAND],
    [-DUEL_MATCHMAKING_RATING_BAND, 0],
    [200, 400],
    [299, 499],
  ]) {
    const rooms = queueDuels({ first: firstRating, second: secondRating });
    assert.equal(rooms.first, rooms.second, `${firstRating} vs ${secondRating}`);
  }
});

test('duel matchmaking rejects pairs outside the band', () => {
  for (const [firstRating, secondRating] of [
    [0, DUEL_MATCHMAKING_RATING_BAND + 1],
    [-(DUEL_MATCHMAKING_RATING_BAND + 1), 0],
    [298, 499],
    [499, 1000],
    [1000, 499],
  ]) {
    const rooms = queueDuels({ first: firstRating, second: secondRating });
    assert.notEqual(
      rooms.first,
      rooms.second,
      `${firstRating} vs ${secondRating}`,
    );
  }
});

test('duel matchmaking pairs any two players at a displayed 2000+', () => {
  for (const [firstRating, secondRating] of [
    [500, 500],
    [9500, 800],
    [800, 9500],
    [500, 2000],
  ]) {
    const rooms = queueDuels({ first: firstRating, second: secondRating });
    assert.equal(rooms.first, rooms.second, `${firstRating} vs ${secondRating}`);
  }
});

test('duel matchmaking joins the first eligible room, not the closest', () => {
  // The two waiting players are 399 apart, so they cannot meet each other.
  // The joining player is 199 from one and 200 from the other.
  const inCreationOrder = queueDuels({ low: 0, high: 399, joining: 199 });
  assert.notEqual(inCreationOrder.low, inCreationOrder.high);
  assert.equal(inCreationOrder.joining, inCreationOrder.low);
  const reversed = queueDuels({ high: 399, low: 0, joining: 199 });
  assert.notEqual(reversed.low, reversed.high);
  assert.equal(reversed.joining, reversed.high);
  // A joining player at 550 (displayed 2050) can meet a waiting 400 through
  // the band and a waiting 9500 through open matchmaking; the two waiting
  // players cannot meet each other. The first room wins either way, even when
  // it holds the far stronger player.
  const bandFirst = queueDuels({ near: 400, top: 9500, joining: 550 });
  assert.notEqual(bandFirst.near, bandFirst.top);
  assert.equal(bandFirst.joining, bandFirst.near);
  const openFirst = queueDuels({ top: 9500, near: 400, joining: 550 });
  assert.notEqual(openFirst.near, openFirst.top);
  assert.equal(openFirst.joining, openFirst.top);
});

test('duel records store the relative rating without the display offset', () => {
  const game = createDuelGame({
    winnerRating: 0,
    loserRating: 78,
  });
  const roomService = recordDuel(game);
  assert.equal(
    roomService.store.get('records/loser').rating,
    -17,
    'a first-game loss stores the relative value, not 1483',
  );
  assert.equal(roomService.store.get('records/winner').rating, 17);
  assert.equal(roomService.store.get('records/loser').gameCount, 1);
});

test('an auto-played winning seat leaves both ratings unchanged', () => {
  const game = createDuelGame({
    winnerRating: -198,
    loserRating: -63,
    winnerIsBot: true,
  });
  const roomService = recordDuel(game, {
    winner: -198,
    loser: -63,
  });
  assert.equal(game.players[0].ratingGain, 0);
  assert.equal(game.players[1].ratingGain, 0);
  assert.equal(roomService.store.get('records/winner').rating, -198);
  assert.equal(roomService.store.get('records/loser').rating, -63);
  assert.equal(
    roomService.store.get('records/loser').gameCount,
    2,
    'the void game is still counted',
  );
});

test('an auto-played losing seat still applies the normal formula', () => {
  const game = createDuelGame({
    winnerRating: 0,
    loserRating: 0,
    loserIsBot: true,
  });
  recordDuel(game);
  assert.equal(game.players[0].ratingGain, 16);
  assert.equal(game.players[1].ratingGain, -16);
});
