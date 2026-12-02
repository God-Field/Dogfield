import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { FlashBattle } from '../../server/flash/battle.ts';
import { itemAt } from '../../server/flash/catalog.ts';
import { createServer } from '../../server/http/server.ts';
import { Random } from '../../server/random.ts';

const hoverSeconds = Number(process.env.FLASH_HOVER_SECONDS ?? 120);
const rounds = Number(process.env.FLASH_TRAINING_ROUNDS ?? 10);
const lobbyVisits = Number(process.env.FLASH_LOBBY_VISITS ?? 10);
assert.ok([hoverSeconds, rounds, lobbyVisits].every(n => Number.isSafeInteger(n) && n >= 0));
const playerName = 'FlashTester';
const { server, flash } = await createServer({ botInterval: 0, flashRuffle: process.env.FLASH_RUFFLE_DIR });
const startBattle = FlashBattle.prototype.start;
const gift = FlashBattle.prototype.gift;

// Shorten 2013 Training while exercising the real SWF's attack, defense, results and exit.
FlashBattle.prototype.gift = function () {
  return { item: itemAt(5, '2013'), costMP: 0 };
};
FlashBattle.prototype.start = function () {
  const shuffle = this.random.shuffle.bind(this.random);
  this.random.shuffle = (label, values) => label === 'flashPlayerOrder' ? [...values] : shuffle(label, values);
  for (const player of this.players) player.hp = 1;
  return startBattle.call(this);
};
flash.random = new Random(7);
let commands = 0;
const receive = flash.receive.bind(flash);
flash.receive = (session, source) => {
  const result = receive(session, source);
  if (/^\s*<COMMAND\b/.test(source)) commands++;
  return result;
};

let browser;
try {
  await server.listen({ host: '127.0.0.1', port: 0 });
  const origin = `http://127.0.0.1:${server.server.address().port}`;
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 950 } });
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('console', message => {
    if (/Error #|Error running AVM2|Error dispatching event|Error during movie loading/.test(message.text())) {
      failures.push(message.text());
    }
  });
  await page.addInitScript(() => {
    // WeakRefs let the measurements observe an instance without keeping it alive.
    window.wasmMemory = [];
    for (const method of ['instantiate', 'instantiateStreaming']) {
      const instantiate = WebAssembly[method];
      WebAssembly[method] = async function (...args) {
        const result = await Reflect.apply(instantiate, this, args);
        for (const value of Object.values((result.instance ?? result).exports)) {
          if (value instanceof WebAssembly.Memory) window.wasmMemory.push(new WeakRef(value));
        }
        return result;
      };
    }
  });
  const cdp = await page.context().newCDPSession(page);
  const browserCdp = process.platform === 'linux' ? await browser.newBrowserCDPSession() : null;
  let rendererPid;
  async function sample(phase, cycle) {
    const wasm = await page.evaluate(() => window.wasmMemory.reduce(
      (size, ref) => size + (ref.deref()?.buffer.byteLength ?? 0), 0,
    ));
    assert.ok(wasm > 0, 'Ruffle must have a live WebAssembly instance');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    let rendererMiB;
    if (browserCdp) {
      if (rendererPid === undefined) {
        const { processInfo } = await browserCdp.send('SystemInfo.getProcessInfo');
        // The isolated browser has one active tab. Its renderer has the most CPU time.
        rendererPid = processInfo.filter(process => process.type === 'renderer')
          .sort((a, b) => b.cpuTime - a.cpuTime)[0]?.id;
      }
      if (rendererPid !== undefined) {
        const smaps = await readFile(`/proc/${rendererPid}/smaps_rollup`, 'utf8');
        rendererMiB = Number(smaps.match(/^Pss:\s+(\d+)/m)?.[1]) / 1024;
      }
    }
    const memory = { wasmMiB: wasm / 2 ** 20, jsHeapMiB: usedSize / 2 ** 20, rendererMiB };
    console.log(JSON.stringify({ phase, cycle, ...memory }));
    assert.deepEqual(failures, []);
    return memory;
  }

  function checkGrowth(phase, memory, warmup, wasmBudget, rendererBudget) {
    assert.ok(memory.wasmMiB <= warmup.wasmMiB + wasmBudget,
      `WebAssembly memory kept growing during ${phase}`);
    if (Number.isFinite(memory.rendererMiB) && Number.isFinite(warmup.rendererMiB)) {
      assert.ok(memory.rendererMiB <= warmup.rendererMiB + rendererBudget,
        `Renderer memory kept growing during ${phase}`);
    }
  }

  await page.goto(`${origin}/flash/`);
  await page.getByText('Flash client loaded.', { exact: true }).waitFor();
  await page.waitForTimeout(6000);
  await page.mouse.click(590, 495);
  await page.waitForTimeout(500);
  await page.mouse.click(590, 495);
  await page.keyboard.type(playerName);
  const entered = page.waitForResponse(response => new URL(response.url()).pathname === '/flash/api/getUserCount');
  await page.mouse.click(550, 620);
  await entered;
  await page.waitForTimeout(1500);

  if (hoverSeconds) {
    let moves = 0;
    let warmup;
    const start = Date.now();
    const deadline = start + hoverSeconds * 1000;
    while (Date.now() < deadline) {
      for (const y of [185, 280, 375, 470, 565, 690]) {
        await page.mouse.move(500, y);
        await page.waitForTimeout(70);
        moves++;
      }
      if (moves % 120 === 0) {
        const memory = await sample('menu hover', moves);
        // Initial hover skins and the rollover sound are loaded on first use.
        if (Date.now() - start >= 30000) warmup ??= memory;
      }
    }
    const memory = await sample('menu hover', moves);
    if (warmup) checkGrowth('menu hover', memory, warmup, 16, 64);
  }

  let lobbyWarmup;
  for (let visit = 1; visit <= lobbyVisits; visit++) {
    await page.mouse.click(500, 280);
    await page.waitForTimeout(1500);
    const session = [...flash.sessions].find(session => session.name === playerName);
    assert.equal(session?.mode, 'FREE_FIGHT', 'The SWF must enter the Free Fight lobby');
    await page.mouse.click(960, 810);
    await page.waitForTimeout(1000);
    assert.ok(!flash.sessions.has(session), 'The SWF must disconnect when leaving the lobby');
    const memory = await sample('lobby exit', visit);
    if (visit === 3) lobbyWarmup = memory;
    if (lobbyWarmup) checkGrowth('lobby exits', memory, lobbyWarmup, 32, 96);
  }

  let trainingWarmup;
  for (let round = 1; round <= rounds; round++) {
    await page.mouse.click(500, 185);
    await page.waitForTimeout(9500);
    const room = [...flash.rooms.values()].find(room => room.mode === 'TRAINING');
    assert.ok(room?.battle, 'The SWF must enter a Training room');
    const initialCommands = commands;
    for (let attempt = 0; attempt < 15 && commands === initialCommands; attempt++) {
      await page.mouse.click(80, 580);
      await page.mouse.click(850, 300);
      await page.mouse.click(150, 490);
      await page.waitForTimeout(500);
      if (commands === initialCommands) await page.mouse.click(475, 526);
      await page.waitForTimeout(1000);
    }
    assert.ok(commands > initialCommands, 'The SWF must submit an attack');
    for (let turn = 0; turn < 35 && !room.battle.over; turn++) {
      if (room.battle.expected.name === playerName) {
        assert.ok(room.battle.pending, 'The next human action must be a defense');
        await page.mouse.click(610, 490);
      } else {
        room.battle.stepBot();
        flash.flush(room);
      }
      await page.waitForTimeout(3200);
    }
    assert.ok(room.battle.over, 'Training must reach the results');
    await page.waitForTimeout(7000);
    for (let attempt = 0; attempt < 25 && flash.rooms.has(room.id); attempt++) {
      await page.mouse.click(550, 526);
      await page.mouse.click(620, 810);
      await page.waitForTimeout(1000);
    }
    assert.ok(!flash.rooms.has(room.id), 'The SWF must exit the finished Training room');
    const memory = await sample('Training exit', round);
    if (round === 5) trainingWarmup = memory;
    if (trainingWarmup) checkGrowth('Training games', memory, trainingWarmup, 48, 96);
  }
} finally {
  FlashBattle.prototype.start = startBattle;
  FlashBattle.prototype.gift = gift;
  await browser?.close();
  await server.close();
}
