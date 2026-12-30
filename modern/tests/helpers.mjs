import {after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from '../../server/http/server.ts';

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
after(() => browser.close());

export const phone = {width: 412, height: 732, touch: true}, desktop = {width: 1200, height: 760};
export const slot = (id, modelId) => ({id, modelId, fakeModelId: 0, used: false});
export const person = (id, name, more = {}) => ({
  id, userId: null, name, alias: null, team: 0, isBot: true, hp: 40, mp: 10, cp: 20, curses: [], confusionCount: 0, items: [], rating: 0, ratingGain: 0, ...more,
});

/** Opens the menu in a server of its own. `speed` makes battles faster, whose waits are all animations. */
export async function open(t, {width, height, touch = false}, {mods, query = '', speed = 1, store} = {}) {
  const local = await createServer({botInterval: 0, mods, store});
  await local.server.listen({port: 0, host: '127.0.0.1'});
  t.after(() => local.server.close());
  return {...local, ...await visit(t, {width, height, touch}, local, {query, speed})};
}
/** Opens the menu for one more player of a server. */
export async function visit(t, {width, height, touch = false}, local, {name = 'Prophet', query = '', speed = 1} = {}) {
  const context = await browser.newContext({viewport: {width, height}, hasTouch: touch, isMobile: touch, locale: 'en-US'});
  t.after(() => context.close());
  await context.addInitScript(userName => {
    if (!localStorage.getItem('godfield')) localStorage.setItem('godfield', JSON.stringify({userName, roomPassword: 'secret room'}));
  }, name);
  // The game fetches all its pictures ahead. In many pages at once that starves the tests, which run into timeouts.
  // Only those that are shown are loaded here.
  await context.addInitScript(() => { window.Image = function () { return {}; }; });
  if (speed !== 1) await context.addInitScript(speed => {
    const {animate} = Element.prototype;
    Element.prototype.animate = function (...args) { return Object.assign(animate.apply(this, args), {playbackRate: speed}); };
  }, speed);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [], logs = [];
  page.on('pageerror', error => errors.push(error.stack));
  page.on('console', message => { if (message.type() === 'error') logs.push(message.text()); });
  await page.goto(`http://127.0.0.1:${local.server.server.address().port}/${query}`);
  await page.locator('input:visible').first().press('Enter');
  await page.getByRole('button', {name: /^Training/}).waitFor();
  return {page, errors, logs};
}
export const press = (page, name) => page.getByRole('button', {name}).filter({visible: true}).first().click();
export const enterRoom = async (app, mode) => {
  await press(app.page, mode === 'training' ? /^Training/ : /Hidden Melee/);
  if (mode === 'private') await press(app.page, 'Chant');
  await app.page.getByRole('button', {name: 'Start Battle'}).waitFor();
  return [...app.store.roomDocuments()].find(([path]) => path.split('/')[1] === mode)[0];
};
/** Replaces the battle of a room with one written by hand. */
export const put = ({store}, path, change) => {
  const room = structuredClone(store.get(path));
  const updateCount = (room.game?.updateCount ?? 0) + 1;
  room.game = {gf: 5, tiebreakGF: 100, attackTurnPlayerId: 1, attacks: [], events: [], ...room.game, ...change, updateCount};
  for (const player of room.game.players) if (player.id === 1) player.userId = room.users[0].id;
  delete room.entries;
  store.set(path, room);
};
/** Plays the battle of a room to its end. The built-in bot decides for the people in it. */
export function finish({store, rooms}, path) {
  const [, mode, , roomId] = path.split('/');
  for (let step = 0; step < 2000; step++) {
    const {game} = store.get(path);
    if (game.isOver) return game;
    rooms.advanceBotTurns();
    const room = store.getRoomForUpdate(path);
    if (room.game.isOver || room.game.updateCount !== game.updateCount) continue;
    const {userId} = room.game.players.find(({id}) => id === rooms.openRoomBattle(room, mode).expectedCommandPlayerId);
    for (const player of room.game.players) player.isBot = true;
    rooms.invoke('submit-command', userId, {mode, roomId, command: rooms.openRoomBattle(room, mode).botCommand().command});
  }
  throw new Error('The battle does not end');
}
/** Waits until nothing moves. The clock of a turn is an animation too, but a long one. */
export const rest = async page => {
  for (let still = 0; still < 4; await page.waitForTimeout(80)) {
    still = await page.evaluate(() => document.getAnimations().some(animation => animation.playState === 'running'
      && !animation.effect?.target?.closest('.gauge, .ink') && animation.effect.getTiming().duration < 10_000)) ? 0 : still + 1;
  }
};
export const boxes = (page, selector) => page.locator(selector).evaluateAll(elements => elements.map(element => {
  const {x, y, right, bottom} = element.getBoundingClientRect();
  return {x, y, right, bottom};
}));
export const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.x, b.x) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 1;

export const both = Object.entries({desktop, phone});
export const choose = (page, mode) => page.locator('.mode-card', {hasText: mode}).click();
export const openBible = async (page, name) => {
  await page.locator('.to-bible').click();
  await page.locator('.bible-category', {hasText: name}).click();
};
export const userId = ({store}, path) => store.get(path).users[0].id;

/** Asks until the answer is the expected one, because a page needs a moment to follow the server. */
export async function becomes(ask, expected, message) {
  for (let attempt = 0; attempt < 200; attempt++, await new Promise(resolve => setTimeout(resolve, 100))) {
    if (JSON.stringify(await ask()) === JSON.stringify(expected)) return;
  }
  assert.deepEqual(await ask(), expected, message);
}
/** What the roster and the hand show, and what the server knows. */
export const seen = page => page.evaluate(() => {
  const picture = element => element.getAttribute('src').split('/').at(-1).split('.')[0];
  return {
    players: [...document.querySelectorAll('.fighter')].filter(row => row.dataset.dead !== 'true').map(row => ({
      stats: [...row.querySelectorAll('.fighter-stat b')].map(value => Number(value.textContent)),
      curses: [...row.querySelectorAll('.fighter-curse')].map(picture).sort(),
      guardian: [...row.querySelectorAll('.fighter-guardian')].map(picture),
    })),
    hand: [...document.querySelectorAll('.hand .hand-card[data-filled] button')].map(card => card.getAttribute('aria-label')).sort(),
  };
});
export function real(game, catalog) {
  const self = game.players.find(({userId}) => userId), inFog = self.curses?.includes('fog') && !self.dead && !game.isOver;
  return {
    players: game.players.filter(({dead}) => !dead).map(player => inFog && player !== self ? {stats: [], curses: [], guardian: []}
      : {stats: [player.hp, player.mp, player.cp], curses: [...player.curses ?? []].sort(), guardian: player.guardian ? [player.guardian] : []}),
    hand: self.items.filter(({modelId}) => modelId > 0).map(({modelId}) => catalog.find(({id}) => id === modelId).name).sort(),
  };
}
