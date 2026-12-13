import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CategorySundries } from '../src/domain/enums.ts';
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
