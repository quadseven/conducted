'use strict';
const assert = require('assert');
const H = require('./harness.js');

const h = H.load({ seed: 7 });
const CD = h.CD;
const I = CD.input;
const P = CD.pal;
const W = CD.world;

function boot(map, x, y, dir) {
  CD.newState();
  CD.state.flags.runningShoes = true;
  CD.overworld.enterMap(map, x, y, dir || 'down', { quiet: true });
  if (CD.engine.top() !== CD.overworld.scene) CD.engine.push(CD.overworld.scene);
  h.step(2);
}

// 1. Running dust vs normal walking, particle lifecycle, and 32-particle cap
(function testRunningDustAndCap() {
  boot('PistonTown', 4, 5, 'down');
  const p = CD.ow.player;
  assert.strictEqual(CD.ow.particles.length, 0, 'starts with no particles');

  // Normal walk (speed = 1) should not emit running dust
  I.script('down', true);
  h.step(1);
  I.script('down', false);
  assert(p.moving, 'player started walking');
  h.step(2);
  assert.strictEqual(CD.ow.particles.length, 0, 'normal walking emits no running dust');
  h.until(() => !p.moving, 40);

  // Running step (hold B -> speed > 1) emits heel dust behind the player
  I.script('b', true);
  I.script('down', true);
  h.step(1);
  I.script('down', false);
  assert(p.moving, 'player started running');
  h.step(1);
  assert(p.speed > 1, 'running speed is > 1');
  assert(CD.ow.particles.length >= 1, 'running emits heel dust particles');

  const pt = CD.ow.particles[0];
  for (const k of ['x', 'y', 'vx', 'vy', 'life', 'maxLife', 'color', 'size']) {
    assert(pt[k] !== undefined, `particle has ${k}`);
  }
  const startX = pt.x, startY = pt.y, startLife = pt.life;
  h.step(1);
  assert(pt.life < startLife, 'particle life decrements each frame');
  assert(pt.x !== startX || pt.y !== startY, 'particle position updates each frame');

  // Draw with active particles should succeed cleanly
  h.draw();

  // Wait for running step and particles to expire
  I.script('b', false);
  h.step(30);
  assert.strictEqual(CD.ow.particles.length, 0, 'particles expire cleanly');

  // Cap check: particle list never exceeds 32 even under sustained emission
  boot('Route1', 4, 5, 'down');
  for (let i = 0; i < 32; i++) {
    CD.ow.particles.push({ x: i, y: i, vx: 0, vy: 0, life: 50, maxLife: 50, color: P.pathL, size: 1 });
  }
  const capMapWidthPx = W.size(CD.overworld.map()).w * 16;
  const capTrainX = Math.floor(capMapWidthPx / 2);
  assert(capTrainX >= 0 && capTrainX < capMapWidthPx, 'train start x is within map bounds');
  CD.ow.trainState.x = capTrainX;
  I.script('b', true);
  I.script('right', true);
  for (let i = 0; i < 20; i++) {
    h.step(1);
    assert(CD.ow.particles.length <= 32, 'particle count never exceeds cap of 32');
  }
  I.script('right', false);
  I.script('b', false);
})();

// 2. Tall grass leaf rustle
(function testTallGrassRustle() {
  boot('Route1', 2, 2, 'right');
  const p = CD.ow.player;
  const leafCols = new Set([P.tallL, P.tallLL, P.leafL]);
  assert.strictEqual(W.cellAt(CD.overworld.map(), 3, 2).cell.g, 'tall', 'Route1 (3, 2) is tall grass');

  // Step right onto tall grass cell (3, 2)
  I.script('right', true);
  h.step(1);
  I.script('right', false);
  assert(p.moving, 'started step onto tall grass');
  h.until(() => !p.moving, 40);
  assert.strictEqual(p.x, 3, 'arrived on tall grass tile x=3');
  assert.strictEqual(p.y, 2, 'arrived on tall grass tile y=2');

  const leaves = CD.ow.particles.filter(pt => leafCols.has(pt.color));
  assert(leaves.length >= 2 && leaves.length <= 3, `expected 2-3 green leaf pixels, got ${leaves.length}`);
  assert(leaves.every(pt => pt.vy < 0), 'leaf pixels initially flutter upward');

  // Step frames and verify leaves settle (vy increases toward positive) then expire
  const initialVy = leaves[0].vy;
  h.step(6);
  assert(leaves[0].vy > initialVy, 'leaf pixels settle under gravity');
  h.draw();
  h.step(30);
  assert.strictEqual(CD.ow.particles.length, 0, 'leaf particles expire cleanly');
})();

// 3. Ledge landing dust burst
(function testLedgeLandingPuffs() {
  // Route1 (4, 5) is grass above ledge row y=6 ('L'), landing on grass (4, 7)
  boot('Route1', 4, 5, 'down');
  const p = CD.ow.player;
  assert.strictEqual(W.cellAt(CD.overworld.map(), 4, 6).cell.ledge, 'down', 'Route1 (4, 6) is a south ledge');
  assert(!W.cellAt(CD.overworld.map(), 4, 7).cell.solid, 'Route1 (4, 7) is a walkable landing tile');

  I.script('down', true);
  h.step(1);
  I.script('down', false);
  assert(p.moving && p.jump, 'started ledge jump');
  assert.strictEqual(CD.ow.particles.length, 0, 'no dust before landing');

  h.until(() => !p.moving, 40);
  assert.strictEqual(p.x, 4, 'landed at x=4');
  assert.strictEqual(p.y, 7, 'landed at y=7 after ledge jump');
  assert.strictEqual(p.jump, 0, 'jump flag cleared on landing');
  assert.strictEqual(CD.ow.particles.length, 4, 'ledge landing emits 4-particle dust burst');

  h.draw();
  h.step(30);
  assert.strictEqual(CD.ow.particles.length, 0, 'landing dust particles expire cleanly');
})();

// 4. Directional wall-bump recoil creation, decay, and coordinate/camera invariance
(function testWallBumpRecoil() {
  // Route1 (2, 2) has a solid tree at (1, 2)
  boot('Route1', 2, 2, 'left');
  const p = CD.ow.player;
  assert(W.cellAt(CD.overworld.map(), 1, 2).cell.solid, 'Route1 (1, 2) is solid');

  // Baseline render before bump
  h.draw();
  const baseCam = { x: CD.ow.cam.x, y: CD.ow.cam.y };
  const basePixel = CD.overworld.pixel(p);
  const baseFrame = new Uint32Array(CD.gfx.screen.data);

  // Push left into the tree
  I.script('left', true);
  h.step(1);
  I.script('left', false);

  assert.strictEqual(p.x, 2, 'logical p.x unchanged on bump');
  assert.strictEqual(p.y, 2, 'logical p.y unchanged on bump');
  assert.strictEqual(p.moving, false, 'player is not moving on blocked bump');
  assert(p.bumpX < 0, 'bumpX points in blocked direction (left < 0)');
  assert.strictEqual(p.bumpY, 0, 'bumpY is 0 for horizontal bump');
  assert.strictEqual(p.bumpT, 6, 'bumpT starts at 6 frames');

  // pixel(p) and camera must not be affected by bump recoil
  const bumpPixel = CD.overworld.pixel(p);
  assert.strictEqual(bumpPixel.px, basePixel.px, 'pixel(p).px is unaffected by bump recoil');
  assert.strictEqual(bumpPixel.py, basePixel.py, 'pixel(p).py is unaffected by bump recoil');
  assert.strictEqual(bumpPixel.lift, basePixel.lift, 'pixel(p).lift is unaffected by bump recoil');
  h.draw();
  assert.strictEqual(CD.ow.cam.x, baseCam.x, 'camera x tracking is unaffected by bump recoil');
  assert.strictEqual(CD.ow.cam.y, baseCam.y, 'camera y tracking is unaffected by bump recoil');

  // Rendered framebuffer should differ while bump recoil offsets the player sprite
  let diffPixels = 0;
  for (let i = 0; i < baseFrame.length; i++) {
    if (baseFrame[i] !== CD.gfx.screen.data[i]) diffPixels++;
  }
  assert(diffPixels > 0, 'drawWalker applies visual recoil offset to player sprite');

  // Verify bumpT decays frame-by-frame over 6 frames back to 0
  for (let f = 5; f >= 0; f--) {
    h.step(1);
    assert.strictEqual(p.bumpT, f, `bumpT decays to ${f}`);
  }
  assert.strictEqual(p.bumpX, 0, 'bumpX resets to 0 after decay');
  assert.strictEqual(p.bumpY, 0, 'bumpY resets to 0 after decay');
})();

// 5. Ambient train wheel sparks
(function testAmbientTrainSparks() {
  boot('Route1', 8, 12, 'down');
  const sparkCols = new Set([P.brassL, P.cream, P.copperL]);
  const at = CD.overworld.map().ambientTrain;
  assert(at, 'Route1 has an ambient train');

  // Place ambient train on the tracks within map pixel bounds
  const mapWidthPx = W.size(CD.overworld.map()).w * 16;
  const startX = Math.floor(mapWidthPx / 2);
  assert(startX >= 0 && startX < mapWidthPx, `train start x (${startX}) is within map width (${mapWidthPx})`);
  CD.ow.trainState.x = startX;
  CD.ow.particles = [];

  let sawSpark = false;
  const trace = [];
  for (let i = 0; i < 20; i++) {
    h.step(1);
    const sparks = CD.ow.particles.filter(pt => sparkCols.has(pt.color));
    trace.push(`f${i}:x=${CD.ow.trainState.x},sparks=${sparks.length}`);
    if (sparks.length > 0) {
      const sp = sparks[0];
      assert(Math.abs(sp.y - (at.row * 16 + 11)) < 8, 'spark spawns near locomotive wheels/rail row');
      sawSpark = true;
      break;
    }
  }
  assert(sawSpark, `passing ambient train emits warm wheel sparks (trace: ${trace.join('; ')})`);
  h.draw();
})();

// 6. Cleanup on enterMap
(function testCleanupOnEnterMap() {
  boot('Route1', 2, 2, 'left');
  const p = CD.ow.player;

  // Create active bump recoil and active particles
  I.script('left', true);
  h.step(1);
  I.script('left', false);
  CD.ow.particles.push({ x: 32, y: 32, vx: 0, vy: 0, life: 20, maxLife: 20, color: P.pathL, size: 2 });
  assert(CD.ow.particles.length > 0, 'has active particles before enterMap');
  assert(p.bumpT > 0, 'has active bump recoil before enterMap');

  CD.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
  assert.strictEqual(CD.ow.particles.length, 0, 'enterMap clears ow.particles');
  assert.strictEqual(p.bumpT, 0, 'enterMap clears bumpT');
  assert.strictEqual(p.bumpX, 0, 'enterMap clears bumpX');
  assert.strictEqual(p.bumpY, 0, 'enterMap clears bumpY');
})();

console.log('overworld-juice.test: ok');
