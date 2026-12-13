import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ItemCommandOverlay, createTurnControls } from '../src/battle/item-commands.ts';
import { RoomController } from '../src/rooms/room-controller.ts';
import { getApplication, registerApplication, state } from '../src/app/runtime.ts';
import { GameModeTraining, GameModePrivate, GameModeDuel } from '../src/domain/enums.ts';

for (const [mode, warningMs, finalMs, hideAfter] of [
  [GameModeTraining, 0, 0],
  [GameModePrivate, 40000, 20000],
  [GameModeDuel, 10000, 5000],
  [GameModePrivate, 40000, 20000, 1],
  [GameModePrivate, 40000, 20000, 2],
]) {
  const description = hideAfter
    ? `hiding the timer as phase ${hideAfter} finishes prevents stale callbacks`
    : `${mode.key} leaves only after its visible turn timer finishes`;
  test(description, async () => {
    const originalDocument = globalThis.document;
    const originalMuted = state.isMuted;
    let originalApplication;
    try {
      originalApplication = getApplication();
    } catch {
      originalApplication = undefined;
    }
    const animations = [];
    const menuCalls = [];
    const roomActions = [];
    state.isMuted = true;
    globalThis.document = {
      createElement() {
        return {
          style: { left: '', top: '', width: '', height: '' },
          getAnimations() { return []; },
          remove() {},
          animate(_frames, options) {
            let finish;
            const finished = new Promise((resolve) => { finish = resolve; });
            animations.push({ duration: options.duration, finish });
            return { finished };
          },
        };
      },
    };
    const room = Object.create(RoomController.prototype);
    room.sendRoomAction = async (action) => { roomActions.push(action); };
    const application = {
      mode,
      dialog: room,
      openHomePage(selectedMode) { menuCalls.push(selectedMode); },
    };
    registerApplication(application);
    const overlay = new ItemCommandOverlay(new Set(), {
      style: {height: '20px', width: '660px'},
      append() {},
    });

    try {
      overlay.initializeItemCommandOverlay();
      assert.equal(overlay.turnDurationSeconds * 1000, warningMs + finalMs);
      const playback = createTurnControls(overlay)();
      if (mode !== GameModeTraining) {
        assert.equal(animations[0].duration, warningMs);
        assert.deepEqual(roomActions, []);
        animations[0].finish();
        // The animation has finished, but its await continuation has not run yet.
        if (hideAfter === 1) overlay.hideItemCommandOverlay();
        else {
          await new Promise(resolve => setImmediate(resolve));
          assert.equal(animations[1].duration, finalMs);
          assert.deepEqual(roomActions, []);
          animations[1].finish();
          if (hideAfter === 2) overlay.hideItemCommandOverlay();
        }
      }
      await playback;
      if (mode === GameModeTraining || hideAfter) {
        assert.equal(animations.length, hideAfter ?? 0);
        assert.deepEqual(roomActions, []);
        assert.deepEqual(menuCalls, []);
      } else {
        assert.deepEqual(roomActions, ['leave-room']);
        assert.deepEqual(menuCalls, [null]);
        assert.equal(room.isLeaving, true);
      }
    } finally {
      globalThis.document = originalDocument;
      state.isMuted = originalMuted;
      registerApplication(originalApplication);
    }
  });
}
