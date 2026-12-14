// Headless verification for battle VFX: status condition effects (brn, psn, par, slp),
// full FX catalog rendering without errors, pure deterministic frame output, and
// heavy move impact cues (shake/flash metadata).
'use strict';
const assert = require('assert');
const H = require('./harness.js');

const { CD } = H.load({ seed: 7 });
const { Surface, W, H: SH } = CD.gfx;
const { FX, STATUS_FX } = CD.vfx;

function hasNonZero(surf) {
  const data = surf.data;
  for (let i = 0; i < data.length; i++) if (data[i] !== 0) return true;
  return false;
}

const PLAYER_POS = { x: 60, y: 80 };
const ENEMY_POS = { x: 182, y: 44 };
const sharedSurface = new Surface(W, SH);

// ---- 1. All four STATUS_FX entries exist and paint non-zero pixels ----
{
  const expected = { brn: 24, psn: 24, par: 24, slp: 28 };
  for (const [st, len] of Object.entries(expected)) {
    const fx = STATUS_FX[st];
    assert(fx && typeof fx.draw === 'function', `STATUS_FX.${st} must exist with a draw function`);
    assert.strictEqual(fx.len, len, `STATUS_FX.${st} should have length ${len}`);

    // battlescene.js invokes STATUS_FX with { a: pos, b: pos, dir: 1 } and no c.col
    for (const pos of [PLAYER_POS, ENEMY_POS]) {
      const c = { a: pos, b: pos, dir: 1 };
      for (let f = 0; f < fx.len; f++) {
        sharedSurface.data.fill(0);
        fx.draw(sharedSurface, f, c);
        assert(hasNonZero(sharedSurface), `STATUS_FX.${st} frame ${f} at (${pos.x},${pos.y}) must paint pixels`);
      }
    }
  }
}

// ---- 2. Every entry in CD.vfx.FX renders cleanly across its frame range and paints pixels ----
{
  const names = Object.keys(FX);
  assert(names.length > 0, 'CD.vfx.FX must not be empty');
  for (const name of names) {
    const fx = FX[name];
    assert(fx && typeof fx.draw === 'function' && fx.len > 0, `FX.${name} must have positive len and draw()`);

    for (const [a, b, dir] of [[PLAYER_POS, ENEMY_POS, 1], [ENEMY_POS, PLAYER_POS, -1]]) {
      const c = { a, b, dir, col: '#f08040' };
      let anyPainted = false;
      for (let f = 0; f < fx.len; f++) {
        sharedSurface.data.fill(0);
        fx.draw(sharedSurface, f, c);
        if (!anyPainted && hasNonZero(sharedSurface)) anyPainted = true;
      }
      assert(anyPainted, `FX.${name} (dir=${dir}) must paint pixels across its frame range`);
    }
  }
}

// ---- 3. Pure function check: rendering the same frame twice produces identical pixels ----
{
  const c = { a: PLAYER_POS, b: ENEMY_POS, dir: 1, col: '#60c0ff' };
  for (const name of ['crunch', 'slash', 'coal', 'beam', 'wave', 'frost']) {
    const fx = FX[name];
    const mid = Math.floor(fx.len / 2);
    const s1 = new Surface(W, SH);
    const s2 = new Surface(W, SH);
    fx.draw(s1, mid, c);
    fx.draw(s2, mid, c);
    assert.deepStrictEqual(s1.data, s2.data, `FX.${name} must be a pure function of (s, f, c)`);
  }
  for (const st of ['brn', 'psn', 'par', 'slp']) {
    const fx = STATUS_FX[st];
    const mid = Math.floor(fx.len / 2);
    const sc = { a: PLAYER_POS, b: PLAYER_POS, dir: 1 };
    const s1 = new Surface(W, SH);
    const s2 = new Surface(W, SH);
    fx.draw(s1, mid, sc);
    fx.draw(s2, mid, sc);
    assert.deepStrictEqual(s1.data, s2.data, `STATUS_FX.${st} must be a pure function of (s, f, c)`);
  }
}

// ---- 4. Heavy moves expose expected impact metadata (shake / flash) ----
{
  const heavy = {
    crunch: { shake: true },
    slash: { shake: true, flash: true },
    coal: { shake: true },
    beam: { shake: true, flash: true },
    wave: { shake: true },
    frost: { shake: true, flash: true },
  };
  for (const [name, expect] of Object.entries(heavy)) {
    const fx = FX[name];
    assert(fx, `FX.${name} must exist`);
    if (expect.shake) assert(typeof fx.shake === 'number' && fx.shake > 0, `FX.${name} should expose positive shake`);
    if (expect.flash) assert(typeof fx.flash === 'number' && fx.flash > 0, `FX.${name} should expose positive flash`);
  }
}

// ---- 5. ring() optimization matches reference full-bbox output pixel-for-pixel ----
{
  function refRing(s, cx, cy, r, col, a, thick) {
    thick = thick || 1.2;
    for (let y = Math.floor(cy - r - 2); y <= cy + r + 2; y++) {
      for (let x = Math.floor(cx - r - 2); x <= cx + r + 2; x++) {
        const d = Math.abs(Math.hypot(x - cx, (y - cy) * 1.15) - r);
        if (d < thick) s.blend(x, y, col, a * (1 - d / thick));
      }
    }
  }

  const actual = new Surface(W, SH);
  const expected = new Surface(W, SH);
  const c = { a: PLAYER_POS, b: ENEMY_POS, dir: 1, col: '#f08040' };

  // Representative frames of FX.burst, FX.pulse, and FX.shield
  for (const f of [0, 6, 15, 28]) {
    actual.data.fill(0); expected.data.fill(0);
    FX.burst.draw(actual, f, c);
    const t = f / 32;
    for (let k = 0; k < 3; k++) refRing(expected, c.b.x, c.b.y, 4 + (f - k * 4) * 2.2, k ? c.col : '#fff8d0', Math.max(0, 1 - t - k * 0.2), 2);
    if (f < 14) expected.ellipseA(c.b.x, c.b.y, 4 + f * 1.4, 3 + f, '#fff8e0', 0.8 - f / 18);
    assert.deepStrictEqual(actual.data, expected.data, `FX.burst frame ${f} must match reference ring() pixel-for-pixel`);
  }

  for (const f of [1, 10, 20, 29]) {
    actual.data.fill(0); expected.data.fill(0);
    FX.pulse.draw(actual, f, c);
    for (let k = 0; k < 4; k++) {
      const r = (f - k * 5) * 2;
      if (r > 0) refRing(expected, c.b.x, c.b.y, r, c.col, Math.max(0, 1 - r / 44), 1.6);
    }
    assert.deepStrictEqual(actual.data, expected.data, `FX.pulse frame ${f} must match reference ring() pixel-for-pixel`);
  }

  for (const f of [0, 7, 14, 27]) {
    actual.data.fill(0); expected.data.fill(0);
    FX.shield.draw(actual, f, c);
    for (let k = 0; k < 2; k++) refRing(expected, c.a.x, c.a.y, 18 + k * 5, c.col, 0.6 + 0.3 * Math.sin(f * 0.5), 1.5);
    assert.deepStrictEqual(actual.data, expected.data, `FX.shield frame ${f} must match reference ring() pixel-for-pixel`);
  }

  // Edge cases: non-positive alpha, negative/zero radius, clipped off-screen, fractional center, large radius
  const cases = [
    [60, 80, 15, '#ffffff', 0, 1.5],
    [60, 80, 15, '#ffffff', -0.4, 1.5],
    [60, 80, -4, '#fff8d0', 0.8, 2],
    [60, 80, -0.5, '#fff8d0', 0.8, 1.2],
    [4, 4, 28, '#60c0ff', 0.9, 1.8],
    [W - 2, SH - 2, 35, '#f08040', 0.7, 2],
    [60.35, 80.7, 19.5, '#f8e060', 0.85, 1.2],
    [120, 80, 68, '#ffffff', 0.6, 2],
  ];
  for (const [cx, cy, r, col, a, thick] of cases) {
    actual.data.fill(0); expected.data.fill(0);
    CD.vfx.ring(actual, cx, cy, r, col, a, thick);
    refRing(expected, cx, cy, r, col, a, thick);
    assert.deepStrictEqual(actual.data, expected.data, `ring(${cx},${cy},${r},a=${a},thick=${thick}) must match reference pixel-for-pixel`);
  }

  // Partly-offscreen rings near left/right edges on a non-zero background match refRing pixel-for-pixel
  const offscreenCases = [
    [-2, 80, 20, '#60c0ff', 0.75, 2],
    [0, 60, 18, '#fff8d0', 0.85, 1.6],
    [W - 1, 80, 20, '#f08040', 0.75, 2],
    [W + 2, 60, 18, '#ffffff', 0.85, 1.6],
  ];
  for (const [cx, cy, r, col, a, thick] of offscreenCases) {
    actual.clear('#223344'); expected.clear('#223344');
    CD.vfx.ring(actual, cx, cy, r, col, a, thick);
    refRing(expected, cx, cy, r, col, a, thick);
    assert.deepStrictEqual(actual.data, expected.data, `partly-offscreen ring(${cx},${cy},${r}) must match reference pixel-for-pixel`);
  }

  // NaN alpha and NaN geometry inputs are safe no-ops (matching fillA / ellipseA)
  const nanCases = [
    [60, 80, 15, '#ffffff', NaN, 1.5],
    [NaN, 80, 15, '#ffffff', 0.8, 1.5],
    [60, NaN, 15, '#ffffff', 0.8, 1.5],
    [60, 80, NaN, '#ffffff', 0.8, 1.5],
  ];
  for (const [cx, cy, r, col, a, thick] of nanCases) {
    actual.clear('#223344'); expected.clear('#223344');
    CD.vfx.ring(actual, cx, cy, r, col, a, thick);
    assert.deepStrictEqual(actual.data, expected.data, `ring(${cx},${cy},${r},a=${a}) must be a safe no-op`);
  }

  // Independently derived hand-worked pixel assertions for ring():
  // Background '#223344' = (34, 51, 68) -> packed 0xff443322.
  // Ring cx=10, cy=10, r=5, col='#a2b3c4' = (162, 179, 196), a=0.5, thick=2.
  // On horizontal axis y=10 (dy=0):
  // - x=15, x=5: d=|5-5|=0 -> pa=0.5 -> (34+64, 51+64, 68+64) = (98, 115, 132) -> 0xff847362
  // - x=14, x=16, x=4, x=6: d=1 -> pa=0.25 -> (34+32, 51+32, 68+32) = (66, 83, 100) -> 0xff645342
  // - center (10,10), boundaries (13,10),(17,10),(7,10),(3,10), corners: d>=2 -> untouched 0xff443322
  {
    const bg = 0xff443322;
    const onRing = 0xff847362;
    const halfFalloff = 0xff645342;
    const s = new Surface(21, 21).clear('#223344');
    CD.vfx.ring(s, 10, 10, 5, '#a2b3c4', 0.5, 2);

    assert.strictEqual(s.get(15, 10), onRing, 'ring right on-ring pixel (15,10) matches full-alpha blend');
    assert.strictEqual(s.get(5, 10), onRing, 'ring left on-ring pixel (5,10) matches full-alpha blend');
    for (const x of [14, 16, 4, 6]) {
      assert.strictEqual(s.get(x, 10), halfFalloff, `ring half-falloff pixel (${x},10) matches quarter-alpha blend`);
    }
    for (const [x, y] of [[10, 10], [13, 10], [17, 10], [7, 10], [3, 10], [0, 0], [20, 0], [0, 20], [20, 20]]) {
      assert.strictEqual(s.get(x, y), bg, `ring untouched pixel (${x},${y}) remains background`);
    }
  }
}

console.log('vfx-juice.test: ok');
