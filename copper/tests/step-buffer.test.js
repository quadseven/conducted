'use strict';
const assert = require('assert');
const H = require('./harness.js');
const h = H.load({ seed: 5 });
const C = h.CD;
C.newState();
C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
C.engine.push(C.overworld.scene);
h.step(2);
const p = C.ow.player;
C.input.script('down', true);
h.step(1);
C.input.script('down', false);
assert(p.moving, 'started the first step');
const phases = new Set([p.animPhase]);
const walkFrames = new Map([[p.animPhase, C.chars.frameFor(p.anim * 2 + p.animPhase)]]);
const cameras = [];
let stepFrames = 0;
// A tap released before the first step ends must not be lost.
C.input.script('right', true);
h.step(1);
C.input.script('right', false);
while (p.moving && p.y === 5 && stepFrames++ < 30) {
  phases.add(p.animPhase);
  walkFrames.set(p.animPhase, C.chars.frameFor(p.anim * 2 + p.animPhase));
  h.draw();
  cameras.push(C.ow.cam.y);
  h.step(1);
}
assert(stepFrames >= 12 && stepFrames <= 18, 'normal step takes 200-300 ms at 60 fps');
assert.deepStrictEqual([...phases].sort(), [0, 1, 2, 3], 'all four walk phases appear');
assert.deepStrictEqual([0, 1, 2, 3].map(phase => walkFrames.get(phase)), [0, 1, 0, 2], 'walking uses stand, left, stand, right sprites');
assert(cameras.length > 1 && cameras[cameras.length - 1] > cameras[0], 'camera follows during the step');
assert(cameras.slice(1).every((y, i) => y >= cameras[i] && y - cameras[i] <= 2), 'camera advances smoothly');
assert(h.until(() => p.x === 5 && p.y === 6 && !p.moving, 80), 'queued turn runs after arrival');

// The pointer controller feeds the same buffering path as the keyboard.
const events = {};
const dpad = { id: 'dpad', dataset: {}, classList: { toggle() {} }, closest() { return this; },
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; } };
const doc = { addEventListener(name, fn) { events[name] = fn; },
  getElementById() { return dpad; }, querySelectorAll() { return []; } };
h.ctx.navigator = {};
C.input.bindTouch(doc);
const touch = (type, id, x, y) => events[type]({ pointerId: id, clientX: x, clientY: y,
  target: dpad, preventDefault() {} });
C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
touch('pointerdown', 1, 50, 90); h.step(1); touch('pointerup', 1, 50, 90);
touch('pointerdown', 2, 90, 50); h.step(1); touch('pointerup', 2, 90, 50);
assert(h.until(() => p.x === 5 && p.y === 6 && !p.moving, 80), 'a touch tap is buffered during a step');

C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
C.input.script('down', true); h.step(1);
C.input.script('right', true); h.step(1); C.input.script('right', false);
assert(h.until(() => p.x === 5 && p.y === 6, 80), 'the buffered turn takes precedence over an older held direction');
C.input.script('down', false);
h.step(20);

C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
C.input.script('down', true); h.step(1); C.input.script('down', false);
C.input.script('right', true); h.step(1); C.input.script('right', false);
C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
h.step(30);
assert.strictEqual(p.x, 4, 'map entry discards the old queued turn');
assert.strictEqual(p.y, 5, 'map entry does not replay the interrupted step');
C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
C.input.script('down', true); h.step(1); C.input.script('down', false);
C.input.script('right', true); h.step(1); C.input.script('right', false);
assert.strictEqual(C.ow.queuedDir, 'right', 'turn is queued before deactivation');
C.overworld.scene.update(false);
assert.strictEqual(C.ow.queuedDir, null, 'deactivation during a step discards the queued turn');
h.step(30);
assert.strictEqual(p.x, 4, 'reactivation does not replay the queued turn');

// Mid-step A tap buffers and runs interact() upon arrival (facing the PistonTown sign at 7,10).
C.overworld.enterMap('PistonTown', 7, 12, 'up', { quiet: true });
h.step(2);
C.input.script('up', true); h.step(1); C.input.script('up', false);
assert(p.moving, 'started stepping toward sign');
C.input.script('a', true); h.step(1); C.input.script('a', false);
assert.strictEqual(C.ow.queuedAction, 'a', 'mid-step A tap is buffered in queuedAction');
assert(h.until(() => !p.moving && p.x === 7 && p.y === 11, 40), 'arrived in front of sign');
assert.strictEqual(C.ow.queuedAction, null, 'buffered A is consumed on arrival');
assert(C.ow.locked > 0, 'buffered A triggers sign interaction script on arrival');
h.step(1);
assert(C.engine.scenes.length > 1, 'sign dialogue scene opens after buffered A');
// Dismiss sign dialogue cleanly.
assert(h.until(() => {
  if (C.ow.locked === 0) return true;
  C.input.script('a', true); h.step(1); C.input.script('a', false);
  return C.ow.locked === 0;
}, 120), 'sign dialogue closes cleanly');

// Mid-step START tap buffers and opens the menu upon arrival.
C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
h.step(2);
C.input.script('down', true); h.step(1); C.input.script('down', false);
assert(p.moving, 'started stepping before mid-step START');
C.input.script('start', true); h.step(1); C.input.script('start', false);
assert.strictEqual(C.ow.queuedAction, 'start', 'mid-step START tap is buffered in queuedAction');
assert(h.until(() => !p.moving && p.x === 4 && p.y === 6, 40), 'arrived after mid-step START');
assert.strictEqual(C.ow.queuedAction, null, 'buffered START is consumed on arrival');
assert(C.ow.locked > 0, 'buffered START starts menu script on arrival');
h.step(1);
assert(C.engine.scenes.length > 1, 'buffered START opens the menu scene on arrival');
// Close menu cleanly.
assert(h.until(() => {
  if (C.ow.locked === 0 && C.engine.scenes.length === 1) return true;
  C.input.script('b', true); h.step(1); C.input.script('b', false);
  return C.ow.locked === 0 && C.engine.scenes.length === 1;
}, 120), 'menu closes cleanly');

// Mutual exclusion: queueing an action clears queuedDir, and tapping a new direction clears queuedAction.
C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
h.step(2);
C.input.script('down', true); h.step(1); C.input.script('down', false);
C.input.script('right', true); h.step(1); C.input.script('right', false);
assert.strictEqual(C.ow.queuedDir, 'right', 'direction is queued');
C.input.script('a', true); h.step(1); C.input.script('a', false);
assert.strictEqual(C.ow.queuedAction, 'a', 'action is queued');
assert.strictEqual(C.ow.queuedDir, null, 'queueing an action clears queuedDir');
C.input.script('right', true); h.step(1); C.input.script('right', false);
assert.strictEqual(C.ow.queuedDir, 'right', 'new direction tap replaces queuedAction');
assert.strictEqual(C.ow.queuedAction, null, 'tapping a new direction clears queuedAction');
assert(h.until(() => p.x === 5 && p.y === 6 && !p.moving, 80), 'direction executes on arrival instead of cleared action');
assert.strictEqual(C.ow.locked, 0, 'cleared action did not fire');

// Cancellation: enterMap and scene deactivation discard queuedAction.
C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
h.step(2);
C.input.script('down', true); h.step(1); C.input.script('down', false);
C.input.script('start', true); h.step(1); C.input.script('start', false);
assert.strictEqual(C.ow.queuedAction, 'start', 'START queued before enterMap');
C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
assert.strictEqual(C.ow.queuedAction, null, 'enterMap clears queuedAction');
h.step(20);
assert.strictEqual(C.ow.locked, 0, 'cleared START does not open menu after enterMap');

C.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
h.step(2);
C.input.script('down', true); h.step(1); C.input.script('down', false);
C.input.script('start', true); h.step(1); C.input.script('start', false);
assert.strictEqual(C.ow.queuedAction, 'start', 'START queued before deactivation');
C.overworld.scene.update(false);
assert.strictEqual(C.ow.queuedAction, null, 'deactivation during a step discards queuedAction');
h.step(30);
assert.strictEqual(C.ow.locked, 0, 'reactivation does not open menu for discarded START');

// Cancellation on arrival warp/lock: stepping into PlayerHouse1F warp (4,4) with buffered START does not open menu on destination map.
C.overworld.enterMap('PistonTown', 4, 5, 'up', { quiet: true });
h.step(2);
C.input.script('up', true); h.step(1); C.input.script('up', false);
assert(p.moving, 'started stepping into door warp');
C.input.script('start', true); h.step(1); C.input.script('start', false);
assert.strictEqual(C.ow.queuedAction, 'start', 'START buffered during step into warp');
assert(h.until(() => C.state.map === 'PlayerHouse1F' && C.ow.locked === 0 && !p.moving, 120), 'warp completed to PlayerHouse1F');
h.step(10);
assert.strictEqual(C.ow.queuedAction, null, 'warp clears buffered action');
assert.strictEqual(C.ow.locked, 0, 'buffered START does not lock or open menu after warp');
assert.strictEqual(C.engine.scenes.length, 1, 'no menu scene opened on destination map');

console.log('step-buffer.test: ok');
