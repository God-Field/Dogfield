import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModeSelectionMenu } from '../src/ui/mode-selection.ts';
import { state } from '../src/app/state.ts';
import { firestoreDocument } from '../src/services/protocol.ts';

test('the menu tracks user counts until it is disposed', () => {
  const listeners = [];
  const originalWindow = globalThis.window;
  const originalDatabase = state.database;
  const originalTranslations = state.translations;
  let unsubscribeCount = 0;
  globalThis.window = {
    firebase: {
      doc: (_database, path) => path,
      onSnapshot: (path, callback) => {
        listeners.push({ path, callback });
        return () => {
          unsubscribeCount++;
        };
      },
    },
  };
  state.database = {};
  state.translations = {
    getMenuText: key => (key === 'userCount' ? '{{count}} prophets' : ''),
  };

  try {
    const modeCards = ['training', 'private', 'duel'].map(key => ({
      mode: { key },
      mobileCount: { textContent: '' },
      countLabel: { domElement: { textContent: '' } },
    }));
    const menu = new ModeSelectionMenu(modeCards, {
      getAnimations: () => [],
      remove: () => {},
    });

    menu.renderUserCount();

    assert.equal(listeners.length, 1);
    assert.equal(listeners[0].path, firestoreDocument.userCount);

    for (const count of [3, 5, 2]) {
      listeners[0].callback({
        data: () => ({ training: count, private: 7, duel: 1 }),
      });
      assert.deepEqual(modeCards.map(card => card.mobileCount.textContent), [`${count} prophets`, '7 prophets', '1 prophets']);
      assert.equal(
        modeCards[0].countLabel.domElement.textContent,
        `${count} prophets`,
      );
    }
    assert.equal(modeCards[1].countLabel.domElement.textContent, '7 prophets');
    assert.equal(modeCards[2].countLabel.domElement.textContent, '1 prophets');

    menu.dispose();
    assert.equal(unsubscribeCount, 1);
  } finally {
    globalThis.window = originalWindow;
    state.database = originalDatabase;
    state.translations = originalTranslations;
  }
});
