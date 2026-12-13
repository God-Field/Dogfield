import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateItemSlotOffset, calculateItemSlotPosition } from '../src/battle/board.ts';
import { SideLeft, SideRight } from '../src/domain/enums.ts';
import { GamePageController } from '../src/battle/game-page.ts';
import { mobileResultActionPosition } from '../src/ui/mobile-layout.ts';

test('battle cards share side anchors and preserve fractional mobile stack spacing', () => {
  for (const [portrait, left, right] of [[true, 10, 350], [false, 20, 360]]) {
    assert.equal(calculateItemSlotPosition(SideLeft, portrait), left);
    assert.equal(calculateItemSlotPosition(SideRight, portrait), right);
  }
  assert.equal(calculateItemSlotOffset(4, 1, true), 200 / 3);
  assert.equal(calculateItemSlotOffset(4, 1), 66);
  assert.equal(calculateItemSlotOffset(4, 3, true), 200);
});

test('mobile result actions include the board offset in landscape', () => {
  assert.deepEqual(mobileResultActionPosition(true), {left: 80, top: 330});
  assert.deepEqual(mobileResultActionPosition(false), {left: 90, top: 330});
});

test('same-update snapshots refresh player bot decorations', () => {
  const gamePage = Object.create(GamePageController.prototype);
  gamePage.updateCount = 7;
  let updatedPlayers = null;
  gamePage.playerRoster = {
    updatePlayerStats(players) {
      updatedPlayers = players;
    },
  };
  const players = [{id: 1, isBot: true}];

  gamePage.applyUpdate({
    updateCount: 7,
    players,
  });

  assert.equal(updatedPlayers, players);
});
