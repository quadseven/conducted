// Unit tests for Copper WCAG 2.2 motion safety:
// - SC 2.3.1 / G19 / G176: safe default flash & flicker limits (< 3 Hz at 60 fps)
// - SC 2.3.3: ConductedMotionSafety.prefersReducedMotion() renderer gates
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');

const H = require(path.join(__dirname, '..', 'copper', 'tests', 'harness.js'));

function countPeaks(values, threshold) {
  let peaks = 0;
  let high = false;
  for (let i = 0; i < values.length; i++) {
    if (!high && values[i] > threshold) {
      high = true;
      peaks++;
    } else if (high && values[i] <= threshold) {
      high = false;
    }
  }
  return peaks;
}

function makeBattleScene(h) {
  const CD = h.CD;
  CD.newState();
  const player = CD.train.make(1, 20, { moves: ['Steam Jet', 'Ram', 'Charge Beam'] });
  const enemy = CD.train.make(7, 20, { moves: ['Ram'] });
  CD.state.party.push(player);
  const sc = new CD.battleScene.Scene({ kind: 'wild', enemy: [enemy], terrain: 'grass' });
  sc.shown[0] = { t: player, hp: player.stats.hp, exp: 0, level: player.level };
  sc.shown[1] = { t: enemy, hp: enemy.stats.hp, exp: 0, level: enemy.level };
  sc.spr[0].vis = true;
  sc.spr[1].vis = true;
  sc.hudOn[0] = true;
  sc.hudOn[1] = true;
  sc.trainerSpr[0].vis = false;
  sc.trainerSpr[1].vis = false;
  return { sc, player, enemy };
}

function runGen(gen, onFrame) {
  let frames = 0;
  for (;;) {
    const r = gen.next();
    if (r.done) break;
    frames++;
    if (onFrame) onFrame(frames);
    if (frames > 800) throw new Error('generator did not terminate');
  }
  return frames;
}

// 1. CD.ui.prefersReducedMotion() integrates ConductedMotionSafety with safe fallbacks
{
  const h = H.load({ seed: 101 });
  const { CD, ctx } = h;
  CD.newState();

  assert.equal(typeof CD.ui.prefersReducedMotion, 'function', 'prefersReducedMotion is exported');
  assert.equal(CD.ui.prefersReducedMotion(), false, 'defaults to false when auto + no matchMedia');

  // Explicit ConductedMotionSafety modes override OS matchMedia
  ctx.matchMedia = q => ({ matches: false, media: q });
  ctx.ConductedMotionSafety.setMode('reduce');
  assert.equal(CD.ui.prefersReducedMotion(), true, 'ConductedMotionSafety reduce mode enables reduced motion');

  ctx.matchMedia = q => ({ matches: true, media: q });
  ctx.ConductedMotionSafety.setMode('full');
  assert.equal(CD.ui.prefersReducedMotion(), false, 'ConductedMotionSafety full mode overrides OS reduce');

  ctx.ConductedMotionSafety.setMode('auto');
  assert.equal(CD.ui.prefersReducedMotion(), true, 'auto mode respects live matchMedia reduce');

  // Fallback when ConductedMotionSafety is absent or throws
  ctx.ConductedMotionSafety = { getMode() { throw new Error('boom'); }, prefersReducedMotion() { throw new Error('boom'); } };
  assert.equal(CD.ui.prefersReducedMotion(), true, 'falls back to matchMedia if ConductedMotionSafety throws');

  ctx.ConductedMotionSafety = null;
  ctx.matchMedia = () => { throw new Error('blocked'); };
  assert.equal(CD.ui.prefersReducedMotion(), false, 'returns false safely when both controller and matchMedia fail');

  CD.state.options.reducedMotion = true;
  assert.equal(CD.ui.prefersReducedMotion(), true, 'falls back to CD.state.options.reducedMotion');
}

// 2. ui.js flash() and encounter battle transition use a single smooth fade (never > 3 Hz)
{
  const h = H.load({ seed: 102 });
  const { CD, ctx } = h;
  CD.newState();
  CD.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
  CD.engine.push(CD.overworld.scene);
  h.step(2);

  // Default motion: ui.flash(3, '#ffffff') produces exactly 1 smooth pulse, never oscillating
  ctx.ConductedMotionSafety.setMode('full');
  const samples = [];
  const task = CD.engine.spawn(CD.ui.flash(3, '#ffffff'), 'flash-default');
  assert.ok(h.until(() => {
    samples.push(CD.fx.flash);
    return task.done;
  }, 60), 'ui.flash completes promptly');
  assert.equal(CD.fx.flash, 0, 'ui.flash resets CD.fx.flash to 0 on exit');
  assert.equal(countPeaks(samples, 0.05), 1, 'ui.flash emits a single smooth fade pulse (no > 3 Hz flashing)');
  const maxVal = Math.max(...samples);
  assert.ok(maxVal > 0 && maxVal <= 0.5, `ui.flash peak is gentle (${maxVal})`);

  // Reduced motion: ui.flash keeps CD.fx.flash strictly at 0
  ctx.ConductedMotionSafety.setMode('reduce');
  const redSamples = [];
  const redTask = CD.engine.spawn(CD.ui.flash(3, '#ffffff'), 'flash-reduced');
  assert.ok(h.until(() => {
    redSamples.push(CD.fx.flash);
    return redTask.done;
  }, 60), 'reduced-motion ui.flash completes');
  assert.equal(Math.max(...redSamples), 0, 'reduced-motion ui.flash never raises CD.fx.flash');

  // Encounter battle transition under default motion has <= 1 smooth fade pulse (never 7.5 Hz)
  ctx.ConductedMotionSafety.setMode('full');
  const lead = CD.train.make(1, 10);
  const wild = CD.train.make(7, 5);
  CD.state.party = [lead];
  const encounterFlashes = [];
  const battleTask = CD.engine.spawn(CD.battleScene.battle({ kind: 'wild', enemy: [wild], terrain: 'grass' }), 'encounter-fade');
  assert.ok(h.until(() => {
    encounterFlashes.push(CD.fx.flash);
    return CD.engine.top() instanceof CD.battleScene.Scene;
  }, 120), 'battle scene entered after encounter transition');
  assert.ok(countPeaks(encounterFlashes, 0.05) <= 1, 'encounter transition never flashes more than once');
  battleTask.done = true;
}

// 3. evolution.js caps silhouette swaps at >= 20 frames (<= 1.5 Hz), removes CD.fx.flash peak, and is calm under reduced motion
{
  // 3a. Default motion
  const h = H.load({ seed: 103 });
  const { CD, ctx } = h;
  CD.newState();
  CD.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
  CD.engine.push(CD.overworld.scene);
  h.step(2);
  ctx.ConductedMotionSafety.setMode('full');

  const train = CD.train.make(1, 16);
  CD.state.party = [train];
  CD.fx.a = 1;
  const task = CD.engine.spawn(CD.evolution.run(train, 2, false), 'evo-default');
  assert.ok(h.until(() => CD.audio.current === 'evolve', 200, 'a'), 'entered evolution animation');

  const sc = CD.engine.top();
  let lastSprite = sc.spriteId;
  const swapFrames = [];
  let maxFlash = 0;
  assert.ok(h.until(() => {
    maxFlash = Math.max(maxFlash, CD.fx.flash);
    if (sc.spriteId !== lastSprite) {
      swapFrames.push(CD.frame);
      lastSprite = sc.spriteId;
    }
    return sc.spark > 0;
  }, 400), 'evolution reached spark reveal');

  assert.equal(maxFlash, 0, 'evolution removes abrupt full-screen CD.fx.flash = 1 white strobe');
  assert.ok(swapFrames.length >= 2, 'evolution swaps silhouettes during default motion');
  for (let i = 1; i < swapFrames.length; i++) {
    const gap = swapFrames[i] - swapFrames[i - 1];
    assert.ok(gap >= 20, `evolution silhouette swap gap must be >= 20 frames (<= 1.5 Hz), got ${gap}`);
  }
  assert.ok(h.until(() => task.done, 400, 'a'), 'default evolution completes');
  assert.equal(train.id, 2, 'train evolved into target species');

  // 3b. Reduced motion: calm single-step reveal, no oscillating swaps, zero flash, B-cancel still works
  const hr = H.load({ seed: 104 });
  hr.CD.newState();
  hr.CD.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
  hr.CD.engine.push(hr.CD.overworld.scene);
  hr.step(2);
  hr.ctx.ConductedMotionSafety.setMode('reduce');

  const rt = hr.CD.train.make(1, 16);
  hr.CD.state.party = [rt];
  hr.CD.fx.a = 1;
  const rTask = hr.CD.engine.spawn(hr.CD.evolution.run(rt, 2, false), 'evo-reduced');
  assert.ok(hr.until(() => hr.CD.audio.current === 'evolve', 200, 'a'), 'entered reduced-motion evolution');
  const rSc = hr.CD.engine.top();
  let rLast = rSc.spriteId;
  let rSwaps = 0;
  let rMaxFlash = 0;
  assert.ok(hr.until(() => {
    rMaxFlash = Math.max(rMaxFlash, hr.CD.fx.flash);
    if (rSc.spriteId !== rLast) {
      rSwaps++;
      rLast = rSc.spriteId;
    }
    return rTask.done;
  }, 600, 'a'), 'reduced-motion evolution finishes cleanly');
  assert.equal(rMaxFlash, 0, 'reduced-motion evolution keeps CD.fx.flash at 0');
  assert.equal(rSwaps, 1, 'reduced-motion evolution transitions cleanly in a single step without oscillating');
  assert.equal(rt.id, 2, 'reduced-motion evolution evolves the train');

  // B-cancel under reduced motion
  const rc = hr.CD.train.make(1, 16);
  hr.CD.state.party = [rc];
  hr.CD.fx.a = 1;
  const cTask = hr.CD.engine.spawn(hr.CD.evolution.run(rc, 2, false), 'evo-reduced-cancel');
  assert.ok(hr.until(() => hr.CD.audio.current === 'evolve', 200, 'a'), 'entered reduced-motion evolution for cancel');
  hr.step(25);
  hr.press('b', 1);
  assert.ok(hr.until(() => cTask.done, 300, 'a'), 'reduced-motion B-cancel completes');
  assert.equal(rc.id, 1, 'reduced-motion B-cancel preserves original species');
}

// 4. vfx.js bolt has no 10 Hz flicker, battle VFX omit full-screen strobes, and playHit crit is low-opacity
{
  const h = H.load({ seed: 105 });
  const { CD, ctx } = h;
  const { Surface, W, H: SH } = CD.gfx;
  const { sc } = makeBattleScene(h);
  ctx.ConductedMotionSafety.setMode('full');

  // Bolt VFX: verify every frame 0..21 draws lightning pixels in the upper bolt corridor (no 10 Hz on/off gaps)
  const c = { a: sc.pos(0), b: sc.pos(1), dir: 1, col: '#f8e060' };
  const surf = new Surface(W, SH);
  for (let f = 0; f < 22; f++) {
    surf.data.fill(0);
    CD.vfx.FX.bolt.draw(surf, f, c);
    let topBoltPixels = 0;
    for (let y = 0; y < 24; y++) {
      for (let x = c.b.x - 24; x <= c.b.x + 24; x++) {
        if (surf.get(x, y) !== 0) topBoltPixels++;
      }
    }
    assert.ok(topBoltPixels > 0, `FX.bolt frame ${f} must stay continuously lit (no 10 Hz f%6 flicker)`);
  }

  // Reduced motion bolt uses steady seed across frames 0..8 (no frame-to-frame lightning jitter)
  ctx.ConductedMotionSafety.setMode('reduce');
  const b0 = new Surface(W, SH);
  const b5 = new Surface(W, SH);
  CD.vfx.FX.bolt.draw(b0, 0, c);
  CD.vfx.FX.bolt.draw(b5, 5, c);
  assert.deepEqual(b0.data, b5.data, 'reduced-motion FX.bolt renders steadily without jitter');

  // Battle VFX in playFx never trigger full-screen CD.fx.flash strobes even under full motion
  ctx.ConductedMotionSafety.setMode('full');
  for (const name of ['slash', 'burst', 'bolt', 'beam', 'frost', 'flash']) {
    let maxFxFlash = 0;
    runGen(CD.battleScene.playFx(sc, name, 0, 'ELECTRIC', true), () => {
      maxFxFlash = Math.max(maxFxFlash, CD.fx.flash);
    });
    assert.equal(maxFxFlash, 0, `playFx(${name}) must not emit full-screen CD.fx.flash strobes`);
  }

  // Critical hit caps full-screen pulse to a single low-opacity pulse (<= 0.3) under full motion
  const critFlashes = [];
  runGen(CD.battleScene.playHit(sc, { t: 'hit', side: 1, eff: 2, crit: true }), () => {
    critFlashes.push(CD.fx.flash);
  });
  const critMax = Math.max(...critFlashes);
  assert.ok(critMax > 0 && critMax <= 0.3, `crit screen flash is capped to low opacity (${critMax})`);
  assert.equal(countPeaks(critFlashes, 0.01), 1, 'crit hit emits at most one low-opacity pulse');
}

// 5. battlescene.js suppresses low-HP pulsing, screen shake, and flashes under reduced motion while keeping readable static cues
{
  const h = H.load({ seed: 106 });
  const { CD, ctx } = h;
  const { Surface } = CD.gfx;
  const { sc } = makeBattleScene(h);
  ctx.ConductedMotionSafety.setMode('reduce');

  const renderBar = (frac, tick) => {
    const s = new Surface(100, 12);
    CD.battleScene.hpBar(s, 4, 4, 80, frac, tick);
    return s;
  };

  // Low-HP bars (< 25% and < 10%) do NOT pulse across frames under reduced motion
  const low0 = renderBar(0.2, 0);
  const low30 = renderBar(0.2, 30);
  assert.deepEqual(low0.data, low30.data, 'reduced-motion low-HP (<25%) bar does not pulse');

  const crit0 = renderBar(0.08, 0);
  const crit15 = renderBar(0.08, 15);
  assert.deepEqual(crit0.data, crit15.data, 'reduced-motion critical-HP (<10%) bar does not pulse');

  // Steady high-contrast border is distinct from normal-HP border (gameplay clarity intact)
  const normalBar = renderBar(0.6, 0);
  assert.notEqual(
    low0.get(3, 3),
    normalBar.get(3, 3),
    'reduced-motion low-HP bar shows a distinct steady high-contrast border'
  );
  assert.notEqual(
    crit0.get(3, 3),
    normalBar.get(3, 3),
    'reduced-motion critical-HP bar shows a distinct steady high-contrast border'
  );

  // Screen shake and hit flashes stay 0 under reduced motion
  let maxShake = 0, maxScreenFlash = 0, maxSpriteFlash = 0;
  runGen(CD.battleScene.playHit(sc, { t: 'hit', side: 1, eff: 2, crit: true }), () => {
    maxShake = Math.max(maxShake, sc.shake);
    maxScreenFlash = Math.max(maxScreenFlash, CD.fx.flash);
    maxSpriteFlash = Math.max(maxSpriteFlash, sc.spr[1].flash);
  });
  assert.equal(maxShake, 0, 'reduced-motion playHit suppresses screen shake');
  assert.equal(maxScreenFlash, 0, 'reduced-motion playHit suppresses screen flash');
  assert.equal(maxSpriteFlash, 0, 'reduced-motion playHit suppresses sprite flash');

  runGen(CD.battleScene.playFx(sc, 'beam', 0, 'ELECTRIC', true), () => {
    maxShake = Math.max(maxShake, sc.shake);
    maxScreenFlash = Math.max(maxScreenFlash, CD.fx.flash);
  });
  assert.equal(maxShake, 0, 'reduced-motion playFx suppresses screen shake');
  assert.equal(maxScreenFlash, 0, 'reduced-motion playFx suppresses screen flash');

  runGen(CD.battleScene.play(sc, null, [{ t: 'shake' }]), () => {
    maxShake = Math.max(maxShake, sc.shake);
  });
  assert.equal(maxShake, 0, 'reduced-motion shake event suppresses screen shake');
}

console.log('copper-motion-safety.test: ok');
