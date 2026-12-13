import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_RATING, MAX_PLAYERS } from '../src/domain/constants.ts';
import { duelRankingRows } from '../src/rooms/duel-menu.ts';
import { lobbyChoices } from '../src/rooms/matchmaking-page.ts';
import { CategorySundries, allTeams } from '../src/domain/enums.ts';
import { groupBreak } from '../src/reference/catalog.ts';
import { whileDisabled } from '../src/ui/mobile-controls.ts';
import { mobileStageScale } from '../src/ui/mobile-layout.ts';

test('portrait fills the width while landscape fits both dimensions and respects its scale cap', () => {
  for (const width of [599, 600, 610, 620]) {
    assert.equal(mobileStageScale(width, 700, false), width / 660);
  }
  assert.equal(mobileStageScale(810, 600, true), 0.75);
  assert.equal(mobileStageScale(800, 330, true), 0.5);
  assert.equal(mobileStageScale(2160, 1320, true, 1), 1);
});

test('mobile actions ignore duplicate submissions and unlock after failure', async () => {
  const button = {disabled: false};
  let calls = 0;
  const submit = () => whileDisabled(button, async () => {
    calls++;
    throw new Error('rejected');
  });
  const first = submit();
  assert.equal(button.disabled, true);
  const duplicate = submit();
  await assert.rejects(first, /rejected/);
  await duplicate;
  assert.equal(calls, 1);
  assert.equal(button.disabled, false);
  await whileDisabled(button, async () => { calls++; });
  assert.equal(calls, 2);
  assert.equal(button.disabled, false);
});

test('Bible sundries retain separate mobile and desktop row breaks', () => {
  const item = {category: CategorySundries, abilityValue: 20};
  assert.equal(groupBreak(item, 'mobile'), 'regular');
  assert.equal(groupBreak(item, 'desktop'), 'section');
  for (const [view, ability] of [['mobile', 'causePhenomenon'], ['desktop', 'callPhenomenon']]) {
    const phenomenon = {category: CategorySundries, ability};
    assert.equal(groupBreak(phenomenon, view), 'section');
    assert.equal(groupBreak(phenomenon, view === 'mobile' ? 'desktop' : 'mobile'), undefined);
  }
});

test('both Duel layouts use competition ranks and preserve incomplete records', () => {
  const player = (userName, rating) => new Map([['userName', userName], ['rating', rating]]);
  assert.deepEqual(duelRankingRows([player('A', 50), player('B', 50), player('C', 20), null, player(1, 0.1)]), [
    {rank: '1', userName: 'A', score: String(BASE_RATING + 50)},
    {rank: '1', userName: 'B', score: String(BASE_RATING + 50)},
    {rank: '3', userName: 'C', score: String(BASE_RATING + 20)},
    {rank: '4', userName: '', score: String(BASE_RATING)},
    {rank: '4', userName: '', score: String(BASE_RATING)},
  ]);
  assert.deepEqual(duelRankingRows(undefined), []);
});

test('both Hidden Melee views allow switching teams at capacity and enforce Solo and team start rules', () => {
  const [solo, red, blue] = allTeams;
  const choices = (teams, userId = '0') => lobbyChoices(teams.map((team, i) => ({team, userId: String(i)})), userId);
  assert.ok(allTeams.every(choices([]).canSelect));
  assert.equal(choices([solo]).canStart, false);
  assert.equal(choices([solo, solo]).canStart, true);
  assert.equal(choices([solo]).canSelect(red), false);
  assert.equal(choices([red]).canSelect(solo), false);
  assert.equal(choices([red, red]).canStart, false);
  assert.equal(choices([red, blue]).canStart, false);
  assert.equal(choices([red, blue]).canShuffle, false);
  assert.equal(choices([red, red, blue]).canStart, true);
  assert.equal(choices([red, red, blue]).canShuffle, true);
  const full = Array(MAX_PLAYERS).fill(red);
  assert.equal(choices(full).selected, red);
  assert.equal(choices(full).canSelect(blue), true);
  assert.equal(choices(full, 'spectator').canSelect(blue), false);
});
