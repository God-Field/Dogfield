import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PLAYERS } from '../src/domain/constants.ts';
import { CategorySundries, allTeams } from '../src/domain/enums.ts';
import { lobbyChoices } from '../modern/src/rooms/lobby-rules.ts';
import { groupBreak } from '../src/reference/catalog.ts';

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

test('Hidden Melee allows switching teams at capacity and enforces Solo and team start rules', () => {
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
