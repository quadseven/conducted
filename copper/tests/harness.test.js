// Harness caching and isolation: scripts() and compiled vm.Script objects are
// cached at module scope without leaking state or stack trace filenames across
// repeated H.load() calls.
'use strict';
const assert = require('assert');
const fs = require('fs');
const H = require('./harness.js');

// 1. H.scripts() returns a shallow copy; mutating it does not affect future calls.
const firstList = H.scripts();
assert(Array.isArray(firstList) && firstList.length > 0, 'scripts() returns a non-empty array');
const expectedFirst = firstList[0];
const expectedLen = firstList.length;
firstList.push('src/not-real.js');
firstList[0] = 'src/mutated.js';

const secondList = H.scripts();
assert.strictEqual(secondList.length, expectedLen, 'mutating scripts() result does not change cached length');
assert.strictEqual(secondList[0], expectedFirst, 'mutating scripts() result does not change cached entries');
assert(!secondList.includes('src/not-real.js'), 'pushed entry does not leak into subsequent scripts() calls');

// 2. Calling H.load() twice produces isolated CD instances, stores, and closure state,
//    while preserving script filenames in stack traces and avoiding repeat disk reads.
const a = H.load({ seed: 1 });

let diskReads = 0;
const origReadFileSync = fs.readFileSync;
fs.readFileSync = function patchedReadFileSync(...args) {
  diskReads++;
  return origReadFileSync.apply(this, args);
};
let b;
try {
  const thirdList = H.scripts();
  assert.strictEqual(thirdList.length, expectedLen, 'cached scripts() still returns full list');
  b = H.load({ seed: 2 });
} finally {
  fs.readFileSync = origReadFileSync;
}
assert.strictEqual(diskReads, 0, 'repeat scripts() and load() calls do not re-read files from disk');

assert.notStrictEqual(a.CD, b.CD, 'each load() returns a distinct CD instance');
assert.notStrictEqual(a.ctx, b.ctx, 'each load() creates a fresh VM context');
assert.notStrictEqual(a.store, b.store, 'each load() creates a fresh store Map');

// Mutate state, store, and module-closure state in `a`, then confirm `b` is unaffected.
a.CD.newState();
a.CD.state.money = 12345;
a.CD.customHarnessFlag = true;
a.store.set('copper_test_key', 'from_a');
a.CD.engine.push(a.CD.overworld.scene);
a.CD.input.script('a', true);
a.step(1);

assert.strictEqual(b.CD.customHarnessFlag, undefined, 'CD properties do not leak across loads');
assert.notStrictEqual(b.CD.state, a.CD.state, 'game state objects are distinct across loads');
assert.notStrictEqual(b.CD.state.money, 12345, 'game state mutations do not leak across loads');
assert.strictEqual(b.store.has('copper_test_key'), false, 'store entries do not leak across loads');
assert.strictEqual(a.CD.engine.top(), a.CD.overworld.scene, 'first load has pushed scene');
assert.strictEqual(Boolean(a.CD.input.held.a), true, 'first load has scripted button held');
assert.strictEqual(b.CD.engine.top(), undefined, 'engine scene stack closure state is isolated');
assert.strictEqual(Boolean(b.CD.input.held.a), false, 'input closure state is isolated');

// 3. Stack traces preserve exact { filename: src } script filenames on both loads.
function captureEngineStack(h) {
  h.CD.engine.spawn(function* () { throw new Error('stack-check'); }(), 'trace');
  try {
    h.step(1);
  } catch (err) {
    return String(err && err.message || '');
  }
  assert.fail('expected h.step(1) to throw');
}

const stackA = captureEngineStack(a);
const stackB = captureEngineStack(b);
assert(stackA.includes('src/core/engine.js'), 'first load stack trace keeps src/core/engine.js filename');
assert(stackB.includes('src/core/engine.js'), 'second load stack trace keeps src/core/engine.js filename');

// 4. h.reseed(seed) installs a deterministic Mulberry32 PRNG on CD.rng and ctx.Math.random,
//    and restores default Math.random when called with no argument.
const freshSeeded = H.load({ seed: 42 });
const expectedSeq = [freshSeeded.CD.rng(), freshSeeded.CD.rng(), freshSeeded.CD.rng()];

const reused = H.load();
assert.strictEqual(reused.CD.rng, undefined, 'unseeded load leaves CD.rng undefined');
assert.strictEqual(reused.ctx.Math.random, Math.random, 'unseeded load keeps default Math.random');

reused.reseed(42);
assert.strictEqual(typeof reused.CD.rng, 'function', 'reseed(seed) installs CD.rng');
assert.strictEqual(reused.ctx.Math.random, reused.CD.rng, 'reseed(seed) wires ctx.Math.random to CD.rng');
assert.deepStrictEqual(
  [reused.CD.rng(), reused.ctx.Math.random(), reused.CD.rng()],
  expectedSeq,
  'reseed(42) matches fresh H.load({ seed: 42 }) sequence'
);

reused.reseed(42);
assert.deepStrictEqual(
  [reused.CD.rng(), reused.CD.rng(), reused.CD.rng()],
  expectedSeq,
  'calling reseed(42) again replays the exact sequence'
);

reused.reseed(99);
assert.notDeepStrictEqual(
  [reused.CD.rng(), reused.CD.rng(), reused.CD.rng()],
  expectedSeq,
  'different seed produces a different sequence'
);

reused.reseed();
assert.strictEqual(reused.CD.rng, undefined, 'reseed() removes CD.rng');
assert.strictEqual(reused.ctx.Math.random, Math.random, 'reseed() restores default Math.random');

console.log('harness.test: ok (' + expectedLen + ' scripts cached)');
