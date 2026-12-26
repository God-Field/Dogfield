import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalBridge } from '../src/services/local.ts';

test('local document watchers consume snapshots, and replace their connection when asked', async () => {
  const originalEventSource = globalThis.EventSource;
  const originalStorage = globalThis.localStorage;
  const originalFetch = globalThis.fetch;
  let reconnects = 0;
  const requests = [];
  const subscriptions = [];
  const snapshots = [];
  globalThis.localStorage = {
    getItem: () => JSON.stringify({ uid: 'owner', token: 'owner-token' }),
  };
  globalThis.EventSource = class {
    constructor(url) {
      this.url = url;
      this.listeners = new Map();
      this.isClosed = false;
      subscriptions.push(this);
    }

    addEventListener(name, handler) {
      this.listeners.set(name, handler);
    }

    close() {
      this.isClosed = true;
    }
  };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: true };
  };

  try {
    const bridge = createLocalBridge(() => { reconnects++; });
    const unsubscribe = bridge.onSnapshot('modes/training/rooms/test', (snapshot) => {
      snapshots.push(snapshot.data());
    });
    const subscription = subscriptions[0];
    subscription.onmessage({ data: JSON.stringify({ users: [{ id: 'owner' }] }) });
    assert.deepEqual(snapshots, [{ users: [{ id: 'owner' }] }]);
    assert.equal(requests.length, 0);
    subscription.onopen();
    subscription.listeners.get('reopen')();
    assert.equal(subscription.isClosed, false, 'the old connection stays until the new one is open');
    subscriptions[1].onopen();
    assert.equal(subscription.isClosed, true);
    subscriptions[1].onmessage({ data: JSON.stringify({ users: [{ id: 'owner' }] }) });
    assert.equal(snapshots.length, 1, 'the same document is not news');
    assert.equal(reconnects, 0);
    subscriptions[1].onerror();
    subscriptions[1].onopen();
    assert.equal(reconnects, 1);
    subscriptions[1].listeners.get('reopen')();
    unsubscribe();
    assert.ok(subscriptions.length === 3 && subscriptions.every(({ isClosed }) => isClosed));
  } finally {
    globalThis.EventSource = originalEventSource;
    globalThis.localStorage = originalStorage;
    globalThis.fetch = originalFetch;
  }
});
