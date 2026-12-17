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

// 6. title.js pauses backdrop/train/smoke, centers boot train, and steadies PRESS START and NameEntry cursor under reduced motion
{
  const h = H.load({ seed: 107 });
  const { CD, ctx } = h;
  const { Surface, W, H: SH, hex } = CD.gfx;
  CD.newState();

  const countColor = (s, x0, y0, x1, y1, color) => {
    const target = hex(color);
    let n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) if (s.get(x, y) === target) n++;
    }
    return n;
  };
  const drawTitle = () => { const s = new Surface(W, SH); CD.title.scene.draw(s); return s; };

  // Boot at t === 0 under reduced motion: static frame, visible centered train, steady PRESS START
  ctx.ConductedMotionSafety.setMode('reduce');
  CD.title.scene.enter();
  assert.equal(CD.title.scene.t, 0, 'title starts at t=0');
  const boot0 = drawTitle();
  CD.title.scene.update(true);
  CD.title.scene.tick();
  assert.equal(CD.title.scene.t, 0, 'reduced-motion title.update/tick keep t paused at 0');
  const boot1 = drawTitle();
  assert.deepEqual(boot0.data, boot1.data, 'reduced-motion title screen is pixel-static at boot');
  assert.ok(countColor(boot0, 70, 148, 170, 159, CD.pal.cream) > 20, 'PRESS START is visible at boot under reduced motion');

  // Compare center band against full-motion t=0 (where train is off-screen at tx=-70) to confirm boot train is centered
  ctx.ConductedMotionSafety.setMode('full');
  const fullBoot = drawTitle();
  let centerDiff = 0;
  for (let y = 83; y < 140; y++) {
    for (let x = 80; x < 160; x++) if (boot0.get(x, y) !== fullBoot.get(x, y)) centerDiff++;
  }
  assert.ok(centerDiff > 100, 'reduced-motion boot renders steamini on-screen in the center band');

  // Mid-animation pause and resume via ConductedMotionSafety.setMode(), including hidden PRESS START blink phase
  for (let i = 0; i < 40; i++) CD.title.scene.update(false);
  assert.equal(CD.title.scene.t, 40, 'full-motion title advances t');
  const hiddenPhaseFull = drawTitle();
  assert.equal(countColor(hiddenPhaseFull, 70, 148, 170, 159, CD.pal.cream), 0, 'full-motion PRESS START blinks off at t=40');

  ctx.ConductedMotionSafety.setMode('reduce');
  const paused0 = drawTitle();
  CD.title.scene.update(false);
  CD.title.scene.tick();
  assert.equal(CD.title.scene.t, 40, 'reduced-motion pauses title at current frame t=40');
  const paused1 = drawTitle();
  assert.deepEqual(paused0.data, paused1.data, 'paused title screen does not scroll, bob, or emit moving smoke');
  assert.ok(countColor(paused0, 70, 148, 170, 159, CD.pal.cream) > 20, 'PRESS START stays steadily visible when paused in hidden phase');

  ctx.ConductedMotionSafety.setMode('full');
  CD.title.scene.update(false);
  assert.equal(CD.title.scene.t, 41, 'toggling back to full motion resumes title from paused frame');

  // NameEntry underscore cursor: blinks under full motion, stays steady under reduced motion
  const ne = new CD.title.NameEntry('YOUR NAME?', 'ALEX', { animate: false });
  const drawNameBox = frame => {
    CD.frame = frame;
    const s = new Surface(W, SH);
    ne.draw(s);
    return countColor(s, 18, 25, 30, 34, CD.pal.copperD);
  };
  ctx.ConductedMotionSafety.setMode('full');
  assert.equal(drawNameBox(0), 0, 'full-motion NameEntry cursor hides on blink-off phase');
  assert.ok(drawNameBox(16) > 0, 'full-motion NameEntry cursor shows on blink-on phase');
  ctx.ConductedMotionSafety.setMode('reduce');
  assert.ok(drawNameBox(0) > 0 && drawNameBox(16) > 0, 'reduced-motion NameEntry underscore cursor stays steadily visible');
}

// 7. ui.js cursor(), TextBox, WindowMotion, and CursorTrack respect reduced motion including live toggles
{
  const h = H.load({ seed: 108 });
  const { CD, ctx } = h;
  const { Surface, W, H: SH, hex } = CD.gfx;
  CD.newState();

  // cursor(s, x, y, true): blinks under full motion, steady under reduced motion
  const drawCursorPx = frame => {
    CD.frame = frame;
    const s = new Surface(20, 20);
    CD.ui.cursor(s, 4, 4, true);
    let n = 0;
    const ink = hex(CD.pal.ink);
    for (let i = 0; i < s.data.length; i++) if (s.data[i] === ink) n++;
    return n;
  };
  ctx.ConductedMotionSafety.setMode('full');
  assert.ok(drawCursorPx(0) > 0, 'full-motion blinking cursor shows on even phase');
  assert.equal(drawCursorPx(16), 0, 'full-motion blinking cursor hides on odd phase');
  ctx.ConductedMotionSafety.setMode('reduce');
  assert.ok(drawCursorPx(0) > 0 && drawCursorPx(16) > 0, 'reduced-motion cursor stays steadily visible');

  // TextBox: instant offset=0, immediate opened completion, steady continue triangle under reduced motion
  const tb = new CD.ui.TextBox('Hello world.');
  assert.equal(tb.offset(), 0, 'reduced-motion TextBox has 0 slide offset immediately');
  assert.equal(new CD.ui.TextBox('Top box.', { top: true }).offset(), 0, 'reduced-motion top TextBox has 0 slide offset');
  tb.update(false);
  assert.equal(tb.opened, CD.ui.DIALOG.openFrames, 'reduced-motion TextBox completes opened immediately on update');
  assert.ok(tb.shown > 0, 'reduced-motion TextBox begins typing immediately without slide delay');
  for (let i = 0; i < 100 && !tb.typed(); i++) tb.update(false);
  assert.ok(tb.typed(), 'reduced-motion TextBox finishes typing');
  CD.frame = 0;
  const tb0 = new Surface(W, SH); tb.draw(tb0);
  CD.frame = 8;
  const tb8 = new Surface(W, SH); tb.draw(tb8);
  assert.deepEqual(tb0.data, tb8.data, 'reduced-motion TextBox continue indicator does not bob');

  ctx.ConductedMotionSafety.setMode('full');
  const fullTb = new CD.ui.TextBox('Hello.');
  assert.ok(fullTb.offset() > 0, 'full-motion TextBox still slides in');

  // WindowMotion: instant open/close under reduced motion and immediate settlement on mid-transition toggle
  CD.frame = 100;
  ctx.ConductedMotionSafety.setMode('reduce');
  const wmRed = new CD.ui.WindowMotion({ mode: 'fadeSlide' });
  assert.equal(wmRed.arrived(), 1, 'reduced-motion WindowMotion arrives immediately');
  assert.equal(wmRed.settled(), true, 'reduced-motion WindowMotion is settled immediately');
  wmRed.close();
  assert.equal(wmRed.done, true, 'reduced-motion WindowMotion close completes immediately');
  assert.equal(wmRed.closeProgress(), 1, 'reduced-motion WindowMotion closeProgress is 1');
  assert.equal(wmRed.stepClose(), true, 'reduced-motion WindowMotion stepClose returns true');

  ctx.ConductedMotionSafety.setMode('full');
  const wmLive = new CD.ui.WindowMotion({ mode: 'slideRight' });
  CD.frame = 102;
  assert.ok(wmLive.arrived() < 1, 'full-motion WindowMotion is mid-open at frame +2');
  ctx.ConductedMotionSafety.setMode('reduce');
  assert.equal(wmLive.arrived(), 1, 'toggling reduced motion mid-open settles WindowMotion immediately');
  ctx.ConductedMotionSafety.setMode('full');
  wmLive.close();
  CD.frame = 104;
  assert.ok(wmLive.closeProgress() < 1 && !wmLive.stepClose(), 'full-motion WindowMotion is mid-close');
  ctx.ConductedMotionSafety.setMode('reduce');
  assert.equal(wmLive.closeProgress(), 1, 'toggling reduced motion mid-close sets closeProgress to 1');
  assert.equal(wmLive.stepClose(), true, 'toggling reduced motion mid-close finishes stepClose immediately');
  assert.equal(wmLive.done, true, 'WindowMotion done is true after mid-close reduced-motion toggle');

  // CursorTrack: instant snap under reduced motion and mid-travel snap on live toggle
  const ctRed = new CD.ui.CursorTrack(0, 0);
  ctRed.aim(1, 0);
  assert.equal(ctRed.x, 1, 'reduced-motion CursorTrack.aim snaps x immediately');
  assert.equal(ctRed.t, 1, 'reduced-motion CursorTrack.aim sets t=1 immediately');

  ctx.ConductedMotionSafety.setMode('full');
  const ctLive = new CD.ui.CursorTrack(0, 0);
  ctLive.aim(1, 1);
  assert.equal(ctLive.t, 0, 'full-motion CursorTrack.aim starts easing');
  ctLive.update();
  assert.ok(ctLive.t > 0 && ctLive.t < 1, 'full-motion CursorTrack eases across frames');
  ctx.ConductedMotionSafety.setMode('reduce');
  ctLive.update();
  assert.equal(ctLive.x, 1, 'toggling reduced motion mid-travel snaps CursorTrack x');
  assert.equal(ctLive.y, 1, 'toggling reduced motion mid-travel snaps CursorTrack y');
  assert.equal(ctLive.t, 1, 'toggling reduced motion mid-travel finishes CursorTrack t=1');
}

// 8. overworld.js gates tile frames, tall grass, ambient train/sparks/smoke, and banners under reduced motion
{
  const h = H.load({ seed: 109 });
  const { CD, ctx } = h;
  const { Surface, W, H: SH } = CD.gfx;
  CD.newState();
  // Route1 has ambientTrain (row 13), tall grass, and flowers
  CD.overworld.enterMap('Route1', 3, 18, 'down', { quiet: true });
  CD.engine.push(CD.overworld.scene);

  // 8a. T.drawCell and T.tallFront receive frame 0 under reduced motion, live CD.frame under full motion
  const cellFrames = [];
  const tallFrames = [];
  const origDrawCell = CD.tiles.drawCell;
  const origTallFront = CD.tiles.tallFront;
  CD.tiles.drawCell = function (...args) {
    cellFrames.push(args[7]);
    return origDrawCell.apply(this, args);
  };
  CD.tiles.tallFront = function (fr) {
    tallFrames.push(fr);
    return origTallFront.call(this, fr);
  };
  try {
    // Place player on a tall-grass tile in Route1 (row 18 col 3 is '"')
    CD.ow.player.x = 3;
    CD.ow.player.y = 18;
    CD.frame = 72;

    ctx.ConductedMotionSafety.setMode('reduce');
    const redSurf = new Surface(W, SH);
    CD.overworld.drawWorld(redSurf);
    assert.ok(cellFrames.length > 0 && cellFrames.every(f => f === 0), 'reduced motion passes frame 0 to T.drawCell');
    assert.ok(tallFrames.length > 0 && tallFrames.every(f => f === 0), 'reduced motion passes frame 0 to T.tallFront');

    cellFrames.length = 0;
    tallFrames.length = 0;
    ctx.ConductedMotionSafety.setMode('full');
    const fullSurf = new Surface(W, SH);
    CD.overworld.drawWorld(fullSurf);
    assert.ok(cellFrames.length > 0 && cellFrames.every(f => f === 72), 'full motion passes CD.frame to T.drawCell');
    assert.ok(tallFrames.length > 0 && tallFrames.every(f => f === Math.floor(72 / 24)), 'full motion passes animated frame to T.tallFront');
  } finally {
    CD.tiles.drawCell = origDrawCell;
    CD.tiles.tallFront = origTallFront;
  }

  // 8b. Ambient train: suppressed under reduced motion, trainState.x stays null, no sparks, rails unblocked
  ctx.ConductedMotionSafety.setMode('reduce');
  CD.ow.particles.length = 0;
  CD.ow.trainState.t = 1;
  CD.ow.trainState.x = null;
  for (let i = 0; i < 30; i++) {
    CD.frame++;
    CD.overworld.scene.update(false);
  }
  assert.equal(CD.ow.trainState.x, null, 'reduced motion keeps ow.trainState.x === null');
  assert.equal(CD.ow.particles.length, 0, 'reduced motion emits no train spark particles');

  // Start train mid-pass in full motion, then toggle reduced motion live -> clears trainState.x and unblocks rails
  ctx.ConductedMotionSafety.setMode('full');
  CD.ow.player.x = 9;
  CD.ow.player.y = 12;
  CD.ow.trainState.x = 9 * 16;
  const blockedFull = CD.overworld.startStep(CD.ow.player, 'down', 'player');
  assert.equal(blockedFull.ok, false, 'full-motion passing train blocks player stepping onto rails');

  // Verify drawAmbientTrain omits chimney smoke when reduced motion is active before updateTrain runs
  ctx.ConductedMotionSafety.setMode('reduce');
  CD.frame = 0;
  const trainRed0 = new Surface(W, SH);
  CD.overworld.drawWorld(trainRed0);
  CD.frame = 24;
  const trainRed24 = new Surface(W, SH);
  CD.overworld.drawWorld(trainRed24);
  assert.deepEqual(trainRed0.data, trainRed24.data, 'reduced motion omits animated chimney smoke on ambient train');

  CD.overworld.scene.update(false);
  assert.equal(CD.ow.trainState.x, null, 'toggling reduced motion mid-pass resets ow.trainState.x to null');
  const unblockedReduced = CD.overworld.startStep(CD.ow.player, 'down', 'player');
  assert.equal(unblockedReduced.ok, true, 'reduced motion never blocks player on rails via blockedByTrain');

  // 8c. Area banner renders at resting position (slide = 1) under reduced motion without sliding
  CD.ow.player.moving = false;
  CD.ow.player.x = 5;
  CD.ow.player.y = 12;
  ctx.ConductedMotionSafety.setMode('reduce');
  CD.ow.banner = { text: 'ROUTE 1', t: 149 };
  const bRedStart = new Surface(W, SH);
  CD.overworld.drawWorld(bRedStart);
  CD.ow.banner = { text: 'ROUTE 1', t: 80 };
  const bRedRest = new Surface(W, SH);
  CD.overworld.drawWorld(bRedRest);
  assert.deepEqual(bRedStart.data, bRedRest.data, 'reduced motion draws area banner immediately at resting position');

  ctx.ConductedMotionSafety.setMode('full');
  CD.ow.banner = { text: 'ROUTE 1', t: 149 };
  const bFullStart = new Surface(W, SH);
  CD.overworld.drawWorld(bFullStart);
  CD.ow.banner = { text: 'ROUTE 1', t: 80 };
  const bFullRest = new Surface(W, SH);
  CD.overworld.drawWorld(bFullRest);
  let bannerDiff = 0;
  for (let i = 0; i < bFullStart.data.length; i++) if (bFullStart.data[i] !== bFullRest.data[i]) bannerDiff++;
  assert.ok(bannerDiff > 0, 'full motion still slides area banner in');
}

console.log('copper-motion-safety.test: ok');
