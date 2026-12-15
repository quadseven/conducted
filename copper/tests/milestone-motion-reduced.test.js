// Headless tests for:
// 1. prefers-reduced-motion: reduce helper and flash/shake guards (ui.js, battlescene.js, evolution.js)
// 2. Evolution polish (rising-pitch swap ticks, B-cancel SFX, reveal spark burst)
// 3. Gym badgeShow WindowMotion open/close and reveal shimmer
// 4. Town & title menu WindowMotion + CursorTrack adoption (BoxList, ShopList, Qty, NameEntry)
'use strict';
const assert = require('assert');
const H = require('./harness.js');

function render(CD) {
  const s = new CD.gfx.Surface(CD.gfx.W, CD.gfx.H);
  CD.engine.draw(s);
  return s;
}
const at = (s, x, y) => s.data[y * s.w + x];

function frontEdge(s, col, bg) {
  for (let y = 0; y < s.h; y++) if (at(s, col, y) !== bg) return y;
  return -1;
}

function cursorRow(s, CD, col) {
  const ink = CD.gfx.hex(CD.pal.ink);
  for (let y = 0; y < s.h; y++) if (at(s, col, y) === ink && at(s, col + 1, y) !== ink) return y;
  return -1;
}

function findCursor(s, CD, x0, y0, x1, y1) {
  const ink = CD.gfx.hex(CD.pal.ink);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (at(s, x, y) === ink && at(s, x + 1, y) !== ink
        && at(s, x, y + 1) === ink && at(s, x + 1, y + 1) === ink && at(s, x + 2, y + 1) !== ink
        && at(s, x, y + 2) === ink && at(s, x + 2, y + 2) === ink && at(s, x + 3, y + 2) !== ink
        && at(s, x, y + 3) === ink && at(s, x + 3, y + 3) === ink
        && at(s, x, y + 6) === ink && at(s, x + 1, y + 6) !== ink) {
        return { x, y };
      }
    }
  }
  return null;
}

function setReducedMotion(h, enabled) {
  h.ctx.matchMedia = query => ({
    matches: !!enabled && query === '(prefers-reduced-motion: reduce)',
    media: query,
  });
}

// ---- 1. prefersReducedMotion() helper safety and matchMedia behavior ----
(function testPrefersReducedMotionHelper() {
  const h = H.load({ seed: 31 });
  const CD = h.CD;

  assert.strictEqual(typeof CD.ui.prefersReducedMotion, 'function', 'prefersReducedMotion exported on CD.ui');
  delete h.ctx.matchMedia;
  assert.strictEqual(CD.ui.prefersReducedMotion(), false, 'returns false when matchMedia is absent');

  setReducedMotion(h, false);
  assert.strictEqual(CD.ui.prefersReducedMotion(), false, 'returns false when reduce query does not match');

  setReducedMotion(h, true);
  assert.strictEqual(CD.ui.prefersReducedMotion(), true, 'returns true when reduce query matches');

  h.ctx.matchMedia = () => { throw new Error('blocked'); };
  assert.strictEqual(CD.ui.prefersReducedMotion(), false, 'returns false safely if matchMedia throws');
})();

// ---- 2. Reduced motion suppresses CD.fx.flash and sc.shake across ui.js, battlescene.js, evolution.js ----
(function testReducedMotionGuards() {
  const h = H.load({ seed: 32 });
  const CD = h.CD;
  CD.newState();
  CD.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
  CD.engine.push(CD.overworld.scene);
  h.step(2);

  // 2a. ui.flash baseline vs reduced motion
  setReducedMotion(h, false);
  let maxFlashNormal = 0;
  const f1 = CD.engine.spawn(CD.ui.flash(2, '#ffffff'), 'flash-normal');
  assert(h.until(() => {
    maxFlashNormal = Math.max(maxFlashNormal, CD.fx.flash);
    return f1.done;
  }, 40), 'normal flash finishes');
  assert(maxFlashNormal > 0, 'normal flash raises CD.fx.flash');

  setReducedMotion(h, true);
  let maxFlashReduced = 0;
  const f2 = CD.engine.spawn(CD.ui.flash(2, '#ffffff'), 'flash-reduced');
  assert(h.until(() => {
    maxFlashReduced = Math.max(maxFlashReduced, CD.fx.flash);
    return f2.done;
  }, 40), 'reduced-motion flash still completes on schedule');
  assert.strictEqual(maxFlashReduced, 0, 'reduced-motion ui.flash keeps CD.fx.flash at 0');

  // 2b. battlescene playFx, playHit (crit), and play('shake') under reduced motion
  const sc = new CD.battleScene.Scene({ terrain: 'grass' });
  sc.shown[0].t = CD.train.make(1, 15);
  sc.shown[1].t = CD.train.make(4, 15);
  sc.spr[0].vis = true;
  sc.spr[1].vis = true;

  const sfxLog = [];
  const origSfx = CD.audio.sfx;
  CD.audio.sfx = (name, arg) => { sfxLog.push(name); return origSfx(name, arg); };

  try {
    // Baseline crit hit without reduced motion triggers shake and flash
    setReducedMotion(h, false);
    let hitMaxShake = 0, hitMaxFlash = 0;
    const hitNormal = CD.engine.spawn(CD.battleScene.playHit(sc, { side: 1, eff: 2, crit: true }), 'hit-normal');
    assert(h.until(() => {
      hitMaxShake = Math.max(hitMaxShake, sc.shake);
      hitMaxFlash = Math.max(hitMaxFlash, CD.fx.flash);
      return hitNormal.done;
    }, 60), 'normal crit hit completes');
    assert(hitMaxShake > 0, 'normal crit hit shakes screen');
    assert(hitMaxFlash > 0, 'normal crit hit flashes screen');

    // Reduced motion: playHit, playFx (flash+shake anim), and play shake event keep flash=0 and shake=0
    setReducedMotion(h, true);
    sfxLog.length = 0;
    let maxShakeRed = 0, maxFlashRed = 0;
    const hitRed = CD.engine.spawn(CD.battleScene.playHit(sc, { side: 1, eff: 2, crit: true }), 'hit-reduced');
    assert(h.until(() => {
      maxShakeRed = Math.max(maxShakeRed, sc.shake);
      maxFlashRed = Math.max(maxFlashRed, CD.fx.flash);
      return hitRed.done;
    }, 60), 'reduced-motion crit hit completes');
    assert.strictEqual(maxShakeRed, 0, 'reduced-motion playHit keeps sc.shake at 0');
    assert.strictEqual(maxFlashRed, 0, 'reduced-motion playHit keeps CD.fx.flash at 0');
    assert(sfxLog.includes('hitcrit'), 'reduced-motion playHit preserves hitcrit SFX');

    // Find a VFX with shake/flash (e.g. 'bolt' or 'boom')
    const fxName = Object.keys(CD.vfx.FX).find(k => CD.vfx.FX[k].shake && CD.vfx.FX[k].flash) || 'boom';
    const fxRed = CD.engine.spawn(CD.battleScene.playFx(sc, fxName, 0, 'ELECTRIC', true), 'fx-reduced');
    assert(h.until(() => {
      maxShakeRed = Math.max(maxShakeRed, sc.shake);
      maxFlashRed = Math.max(maxFlashRed, CD.fx.flash);
      return fxRed.done;
    }, 80), 'reduced-motion playFx completes');
    assert.strictEqual(maxShakeRed, 0, 'reduced-motion playFx keeps sc.shake at 0');
    assert.strictEqual(maxFlashRed, 0, 'reduced-motion playFx keeps CD.fx.flash at 0');

    const shakeRed = CD.engine.spawn(CD.battleScene.play(sc, null, [{ t: 'shake' }]), 'shake-reduced');
    assert(h.until(() => {
      maxShakeRed = Math.max(maxShakeRed, sc.shake);
      return shakeRed.done;
    }, 40), 'reduced-motion shake event completes');
    assert.strictEqual(maxShakeRed, 0, 'reduced-motion shake event keeps sc.shake at 0');

    // 2c. evolution under reduced motion keeps CD.fx.flash at 0 while still evolving
    const evoTrain = CD.train.make(1, 16);
    CD.state.party = [evoTrain];
    CD.fx.a = 1;
    let maxEvoFlashRed = 0;
    const evoTask = CD.engine.spawn(CD.evolution.run(evoTrain, 2, false), 'evo-reduced');
    assert(h.until(() => {
      maxEvoFlashRed = Math.max(maxEvoFlashRed, CD.fx.flash);
      return evoTask.done;
    }, 800, 'a'), 'reduced-motion evolution completes');
    assert.strictEqual(maxEvoFlashRed, 0, 'reduced-motion evolution keeps CD.fx.flash at 0');
    assert.strictEqual(evoTrain.id, 2, 'reduced-motion evolution still evolves the train');
  } finally {
    CD.audio.sfx = origSfx;
  }
})();

// ---- 3. Evolution polish: rising-pitch swap ticks, B-cancel SFX, and reveal spark burst ----
(function testEvolutionPolish() {
  const h = H.load({ seed: 33 });
  const CD = h.CD;
  CD.newState();
  CD.overworld.enterMap('PistonTown', 4, 5, 'down', { quiet: true });
  CD.engine.push(CD.overworld.scene);
  h.step(2);

  const sfxCalls = [];
  const origSfx = CD.audio.sfx;
  CD.audio.sfx = (name, arg) => { sfxCalls.push({ name, arg }); return origSfx(name, arg); };

  try {
    // 3a. Complete evolution: rising-pitch swap ticks + radiating sparks around (120, 58)
    const t1 = CD.train.make(1, 16);
    CD.state.party = [t1];
    CD.fx.a = 1;
    const task = CD.engine.spawn(CD.evolution.run(t1, 2, false), 'evo-polish');

    // Wait for flicker phase to begin
    assert(h.until(() => CD.audio.current === 'evolve', 200, 'a'), 'entered evolution flicker phase');
    const sc = CD.engine.top();

    // Advance until reveal spark phase is mid-burst (sc.spark around 0.45..0.65)
    let sparkFrame = null;
    assert(h.until(() => {
      if (sc.spark >= 0.45 && sc.spark <= 0.65 && !sparkFrame) {
        sparkFrame = render(CD);
      }
      return sc.spark === 0 && sparkFrame !== null;
    }, 500), 'captured mid-burst reveal sparks and saw spark reset to 0');

    // Render settled post-burst frame right after sc.spark resets to 0
    const settledFrame = render(CD);

    // Rising-pitch swap ticks emitted during flicker
    const tickArgs = sfxCalls.filter(c => c.name === 'expfill').map(c => c.arg);
    assert(tickArgs.length >= 10, `expected at least 10 swap ticks, got ${tickArgs.length}`);
    for (let i = 1; i < tickArgs.length; i++) {
      assert(tickArgs[i] > tickArgs[i - 1], `swap tick pitch must rise strictly (${tickArgs[i - 1]} -> ${tickArgs[i]})`);
    }

    // Radiating spark pixels around (120, 58) brighten the ring outside the sprite compared to settled frame
    const cx = 120, cy = 58;
    let brightenedRingPixels = 0;
    for (let y = 10; y < 110; y++) {
      for (let x = 60; x < 180; x++) {
        const dist = Math.hypot(x - cx, y - cy);
        if (dist < 24 || dist > 56) continue;
        const pSpark = at(sparkFrame, x, y);
        const pSettled = at(settledFrame, x, y);
        const lumSpark = CD.gfx.R(pSpark) + CD.gfx.G(pSpark) + CD.gfx.B(pSpark);
        const lumSettled = CD.gfx.R(pSettled) + CD.gfx.G(pSettled) + CD.gfx.B(pSettled);
        if (lumSpark - lumSettled > 40) brightenedRingPixels++;
      }
    }
    assert(brightenedRingPixels >= 16, `expected radiating spark burst around (120,58), found ${brightenedRingPixels} bright ring pixels`);

    assert(h.until(() => task.done, 400, 'a'), 'evolution finished cleanly');
    assert.strictEqual(t1.id, 2, 'train evolved into species 2');

    // 3b. Cancel evolution with B: plays 'cancel' SFX and preserves original species
    sfxCalls.length = 0;
    const t2 = CD.train.make(1, 16);
    CD.state.party = [t2];
    CD.fx.a = 1;
    const cancelTask = CD.engine.spawn(CD.evolution.run(t2, 2, false), 'evo-cancel-sfx');
    assert(h.until(() => CD.audio.current === 'evolve', 200, 'a'), 'entered flicker phase for cancel');
    h.step(30);
    h.press('b', 1);
    assert(h.until(() => h.topText() && h.topText().includes('stopped evolving'), 100), 'cancel text displayed');
    assert(sfxCalls.some(c => c.name === 'cancel'), 'aborting evolution with B plays cancel SFX');
    assert(h.until(() => cancelTask.done, 200, 'a'), 'cancel flow completed');
    assert.strictEqual(t2.id, 1, 'cancelled evolution keeps original species');
  } finally {
    CD.audio.sfx = origSfx;
  }
})();

// ---- 4. Gym badgeShow() uses WindowMotion open/close and brief reveal shimmer ----
(function testBadgeShowMotionAndShimmer() {
  const h = H.load({ seed: 34 });
  const CD = h.CD;
  const ANIM = CD.ui.MENU_ANIM;
  const sky = '#204080';
  const bg = CD.gfx.hex(sky);
  const backdrop = { draw(s) { s.fill(0, 0, s.w, s.h, sky); } };
  CD.engine.push(backdrop);

  const task = CD.engine.spawn(CD.badges.badgeShow('harbor'), 'badge-show');
  h.step(2); // frame 1 of open transition
  const sc = CD.engine.top();
  assert(sc && sc.motion instanceof CD.ui.WindowMotion, 'badgeShow scene exposes WindowMotion');

  // Open transition starts below resting y=12 and blends over backdrop
  const openMid = render(CD);
  const lead = frontEdge(openMid, 120, bg);
  assert(lead > 12, `badgeShow slides in from below y=12, got ${lead}`);
  assert.strictEqual(at(openMid, 76, lead), bg, 'badgeShow corner stays transparent during fade');

  // Wait until settled (right as reveal shimmer begins)
  h.step(ANIM.openFrames);
  assert.strictEqual(frontEdge(render(CD), 120, bg), 12, 'badgeShow lands at resting y=12');

  // Capture mid-shimmer frame (around age=10) vs post-shimmer frame (age >= 24)
  h.step(9);
  const shimmerSurf = render(CD);
  h.step(18);
  const steadySurf = render(CD);

  // Measure brightness across the badge face centered at (120, 50)
  let shimmerBrighter = 0;
  for (let y = 32; y <= 68; y++) {
    for (let x = 102; x <= 138; x++) {
      const a = at(shimmerSurf, x, y), b = at(steadySurf, x, y);
      const la = CD.gfx.R(a) + CD.gfx.G(a) + CD.gfx.B(a);
      const lb = CD.gfx.R(b) + CD.gfx.G(b) + CD.gfx.B(b);
      if (la - lb > 25) shimmerBrighter++;
    }
  }
  assert(shimmerBrighter >= 12, `expected reveal shimmer across badge face, found ${shimmerBrighter} brightened pixels`);

  // Wait until close transition begins, verify close animates and completes cleanly
  assert(h.until(() => sc.motion.closing, 400), 'badgeShow enters WindowMotion close transition');
  assert(!task.done, 'badgeShow stays alive while closing');
  assert(h.until(() => task.done, ANIM.closeFrames + 6), 'badgeShow completes after close animation');
  assert.strictEqual(CD.engine.top(), backdrop, 'badgeShow removes itself after closing');
  CD.engine.remove(backdrop);
})();

// ---- 5. Town menus: BoxList, ShopList, Qty adopt WindowMotion & CursorTrack, ShopList stays settled under Qty ----
(function testTownMenusMotionAndCursor() {
  const h = H.load({ seed: 35 });
  const CD = h.CD;
  const ANIM = CD.ui.MENU_ANIM;
  CD.newState();
  CD.state.money = 2000;
  CD.state.party = [CD.train.make(1, 10)];
  CD.state.box = [CD.train.make(4, 8), CD.train.make(7, 9), CD.train.make(10, 6)];

  const sky = '#204080';
  const bg = CD.gfx.hex(sky);
  const backdrop = { draw(s) { s.fill(0, 0, s.w, s.h, sky); } };
  CD.engine.push(backdrop);

  // 5a. BoxList: WindowMotion fadeSlide open/close, dynamic opaque, CursorTrack easing + wrap snap
  const bl = new CD.town.BoxList('WITHDRAW');
  CD.engine.push(bl);
  assert(bl.motion instanceof CD.ui.WindowMotion, 'BoxList uses WindowMotion');
  assert(bl.cursor instanceof CD.ui.CursorTrack, 'BoxList uses CursorTrack');
  h.step(1);
  assert.strictEqual(bl.opaque, false, 'BoxList is non-opaque while fading in');
  h.step(ANIM.openFrames);
  assert.strictEqual(bl.opaque, true, 'BoxList becomes opaque once settled');
  assert.strictEqual(cursorRow(render(CD), CD, 14), 24, 'BoxList cursor rests on row 0');

  CD.input.script('down', true); h.step(1); CD.input.script('down', false);
  const bRows = [];
  for (let f = 0; f < ANIM.cursorFrames + 1; f++) { h.step(1); bRows.push(cursorRow(render(CD), CD, 14)); }
  assert(bRows.some(r => r > 24 && r < 36), `BoxList cursor eases between rows: ${JSON.stringify(bRows)}`);
  assert.strictEqual(bRows[bRows.length - 1], 36, 'BoxList cursor lands on row 1');

  // Wrap from row 0 up to CANCEL (index 3) snaps immediately
  CD.input.script('up', true); h.step(1); CD.input.script('up', false);
  h.step(ANIM.cursorFrames + 1);
  CD.input.script('up', true); h.step(1); CD.input.script('up', false);
  assert.strictEqual(bl.i, 3, 'BoxList wraps to CANCEL');
  assert.strictEqual(bl.cursor.t, 1, 'BoxList wrap snaps cursor immediately');

  CD.input.script('b', true); h.step(1); CD.input.script('b', false);
  assert(!bl.done && bl.motion.closing, 'BoxList animates close on B');
  assert.strictEqual(bl.opaque, false, 'BoxList becomes non-opaque during close');
  h.step(ANIM.closeFrames);
  assert.strictEqual(bl.done, true, 'BoxList finishes close on schedule');
  CD.engine.remove(bl);

  // 5b. ShopList + Qty in mart(): ShopList fades in once, eases cursor, stays settled under Qty
  const sl = new CD.town.ShopList(['trainball', 'potion', 'antidote'], 'buy');
  CD.engine.push(sl);
  assert(sl.motion instanceof CD.ui.WindowMotion, 'ShopList uses WindowMotion');
  assert(sl.cursor instanceof CD.ui.CursorTrack, 'ShopList uses CursorTrack');
  h.step(1);
  assert(frontEdge(render(CD), 120, bg) > 26, 'ShopList slides in from below resting y=26');
  h.step(ANIM.openFrames);
  assert.strictEqual(frontEdge(render(CD), 120, bg), 26, 'ShopList lands at y=26');
  assert.strictEqual(cursorRow(render(CD), CD, 70), 34, 'ShopList cursor rests on row 0');

  CD.input.script('down', true); h.step(1); CD.input.script('down', false);
  const sRows = [];
  for (let f = 0; f < ANIM.cursorFrames + 1; f++) { h.step(1); sRows.push(cursorRow(render(CD), CD, 70)); }
  assert(sRows.some(r => r > 34 && r < 46), `ShopList cursor eases between rows: ${JSON.stringify(sRows)}`);
  assert.strictEqual(sRows[sRows.length - 1], 46, 'ShopList cursor lands on row 1');

  // Selecting an item hands off immediately without close fade, and re-pushing beneath Qty stays settled
  CD.input.script('a', true); h.step(1); CD.input.script('a', false);
  assert.strictEqual(sl.done, true, 'ShopList hands off immediately on item select');
  assert.strictEqual(sl.result, 'potion', 'ShopList returns selected item id');
  CD.engine.remove(sl);

  // Re-push ShopList beneath Qty (mirroring mart())
  const q = new CD.town.Qty(5, 300);
  CD.engine.push(sl);
  CD.engine.push(q);
  assert(q.motion instanceof CD.ui.WindowMotion, 'Qty uses WindowMotion');
  assert(q.cursor instanceof CD.ui.CursorTrack, 'Qty uses CursorTrack');
  assert.strictEqual(sl.motion.settled(sl.bornAt), true, 're-pushed ShopList is immediately settled beneath Qty');
  assert.strictEqual(sl.motion.arrived(sl.bornAt), 1, 're-pushed ShopList does not replay open fade');

  h.step(1);
  // ShopList top edge at col 120 is already at resting y=26 on frame 1 beneath Qty
  assert.strictEqual(frontEdge(render(CD), 120, bg), 26, 'ShopList stays anchored at y=26 with zero slide replay under Qty');
  assert(q.motion.arrived(q.bornAt) < 1, 'Qty itself animates open with WindowMotion');
  h.step(ANIM.openFrames);
  assert.strictEqual(q.motion.arrived(q.bornAt), 1, 'Qty settles at full opacity');

  // Qty cursor track nudges on up press and returns to rest
  CD.input.script('up', true); h.step(1); CD.input.script('up', false);
  assert.strictEqual(q.n, 2, 'Qty incremented to 2');
  assert(q.cursor.t < 1, 'Qty CursorTrack starts easing on quantity change');
  h.step(ANIM.cursorFrames + 1);
  assert.strictEqual(q.cursor.t, 1, 'Qty CursorTrack settles back to rest');

  // Qty closes with WindowMotion
  CD.input.script('b', true); h.step(1); CD.input.script('b', false);
  assert(!q.done && q.motion.closing, 'Qty animates close on B');
  h.step(ANIM.closeFrames);
  assert.strictEqual(q.done, true, 'Qty finishes close on schedule');
  CD.engine.remove(q);
  CD.engine.remove(sl);

  // ShopList B-cancel animates close
  const sl2 = new CD.town.ShopList(['trainball', 'potion'], 'buy');
  CD.engine.push(sl2);
  h.step(ANIM.openFrames + 1);
  CD.input.script('b', true); h.step(1); CD.input.script('b', false);
  assert(!sl2.done && sl2.motion.closing, 'ShopList animates close on B');
  h.step(ANIM.closeFrames);
  assert.strictEqual(sl2.done, true, 'ShopList finishes close on schedule');
  CD.engine.remove(sl2);

  CD.engine.remove(backdrop);
})();

// ---- 6. Title NameEntry adopts WindowMotion and 2D CursorTrack with wrap & END snapping ----
(function testNameEntryMotionAnd2DCursor() {
  const h = H.load({ seed: 36 });
  const CD = h.CD;
  const ANIM = CD.ui.MENU_ANIM;

  const ne = new CD.title.NameEntry('YOUR NAME?', 'ALEX');
  CD.engine.push(ne);
  assert(ne.motion instanceof CD.ui.WindowMotion, 'NameEntry uses WindowMotion');
  assert(ne.cursor instanceof CD.ui.CursorTrack, 'NameEntry uses 2D CursorTrack');

  h.step(1);
  assert.strictEqual(ne.opaque, false, 'NameEntry is non-opaque while fading in');
  h.step(ANIM.openFrames);
  assert.strictEqual(ne.opaque, true, 'NameEntry becomes opaque once settled');

  const c0 = findCursor(render(CD), CD, 18, 50, 224, 150);
  assert.strictEqual(c0.x, 22, 'NameEntry cursor starts at col 0 (x=22)');
  assert.strictEqual(c0.y, 54, 'NameEntry cursor starts at row 0 (y=54)');

  // Adjacent horizontal move eases smoothly
  CD.input.script('right', true); h.step(1); CD.input.script('right', false);
  assert.strictEqual(ne.cx, 1, 'moved right to col 1');
  const xs = [];
  for (let f = 0; f < ANIM.cursorFrames + 1; f++) {
    h.step(1);
    const hit = findCursor(render(CD), CD, 18, 50, 224, 150);
    xs.push(hit ? hit.x : Math.round(22 + ne.cursor.x * 22));
  }
  assert(xs.some(x => x > 22 && x < 44), `NameEntry cursor eases horizontally: ${JSON.stringify(xs)}`);
  assert.strictEqual(findCursor(render(CD), CD, 18, 50, 224, 150).x, 44, 'cursor lands on col 1 (x=44)');

  // Adjacent vertical move eases smoothly
  CD.input.script('down', true); h.step(1); CD.input.script('down', false);
  assert.strictEqual(ne.cy, 1, 'moved down to row 1');
  const ys = [];
  for (let f = 0; f < ANIM.cursorFrames + 1; f++) {
    h.step(1);
    const hit = findCursor(render(CD), CD, 18, 50, 224, 150);
    ys.push(hit ? hit.y : Math.round(54 + ne.cursor.y * 14));
  }
  assert(ys.some(y => y > 54 && y < 68), `NameEntry cursor eases vertically: ${JSON.stringify(ys)}`);
  assert.strictEqual(findCursor(render(CD), CD, 18, 50, 224, 150).y, 68, 'cursor lands on row 1 (y=68)');

  // Horizontal wrap-around (col 0 -> col 8) snaps immediately
  CD.input.script('left', true); h.step(1); CD.input.script('left', false);
  h.step(ANIM.cursorFrames + 1);
  assert.strictEqual(ne.cx, 0, 'back at col 0');
  CD.input.script('left', true); h.step(1); CD.input.script('left', false);
  assert.strictEqual(ne.cx, 8, 'wrapped left to col 8');
  assert.strictEqual(ne.cursor.t, 1, 'horizontal wrap snaps immediately');
  assert.strictEqual(ne.cursor.x, 8, 'cursor x snapped to col 8');

  // Move to row 5 (stuvwxyz.) and down to END row -> snaps to (0, 6)
  for (let i = 0; i < 4; i++) {
    CD.input.script('down', true); h.step(1); CD.input.script('down', false);
    h.step(ANIM.cursorFrames + 1);
  }
  assert.strictEqual(ne.cy, 5, 'at last character row (row 5)');
  CD.input.script('down', true); h.step(1); CD.input.script('down', false);
  assert.strictEqual(ne.cy, 6, 'moved to END row');
  assert.strictEqual(ne.cursor.t, 1, 'jump to END row snaps immediately');
  assert.strictEqual(ne.cursor.x, 0, 'END row snaps cursor x to 0');
  assert.strictEqual(ne.cursor.y, 6, 'END row snaps cursor y to 6');
  const endHit = findCursor(render(CD), CD, 18, 50, 224, 150);
  assert.strictEqual(endHit.x, 22, 'END cursor renders at x=22');
  assert.strictEqual(endHit.y, 54 + 6 * 14, 'END cursor renders on END row');

  // Moving back up from END row snaps back to (cx=8, cy=5)
  CD.input.script('up', true); h.step(1); CD.input.script('up', false);
  assert.strictEqual(ne.cy, 5, 'returned to row 5');
  assert.strictEqual(ne.cursor.t, 1, 'leaving END row snaps immediately');
  assert.strictEqual(ne.cursor.x, 8, 'cursor x snapped back to col 8');
  assert.strictEqual(ne.cursor.y, 5, 'cursor y snapped back to row 5');

  // Auto-jump to END when typing the 8th character snaps cursor to (0, 6)
  for (let i = 0; i < 8; i++) {
    CD.input.script('a', true); h.step(1); CD.input.script('a', false);
    h.step(1);
  }
  assert.strictEqual(ne.name.length, 8, 'typed max 8 characters');
  assert.strictEqual(ne.cy, 6, 'auto-jumped to END row on max length');
  assert.strictEqual(ne.cursor.t, 1, 'max-length END jump snaps immediately');
  assert.strictEqual(ne.cursor.x, 0, 'max-length END jump snaps x to 0');
  assert.strictEqual(ne.cursor.y, 6, 'max-length END jump snaps y to 6');

  CD.engine.remove(ne);
})();

console.log('milestone-motion-reduced.test: ok');
