// Headless verification for battle VFX: status condition effects (brn, psn, par, slp),
// full FX catalog rendering without errors, pure deterministic frame output, and
// heavy move impact cues (shake/flash metadata).
'use strict';
const assert = require('assert');
const H = require('./harness.js');

const { CD } = H.load({ seed: 7 });
const { Surface, W, H: SH } = CD.gfx;
const { FX, STATUS_FX } = CD.vfx;

function countNonZero(surf) {
  let n = 0;
  for (let i = 0; i < surf.data.length; i++) if (surf.data[i] !== 0) n++;
  return n;
}

const PLAYER_POS = { x: 60, y: 80 };
const ENEMY_POS = { x: 182, y: 44 };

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
        const s = new Surface(W, SH);
        fx.draw(s, f, c);
        assert(countNonZero(s) > 0, `STATUS_FX.${st} frame ${f} at (${pos.x},${pos.y}) must paint pixels`);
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
      let totalPainted = 0;
      for (let f = 0; f < fx.len; f++) {
        const s = new Surface(W, SH);
        fx.draw(s, f, c);
        totalPainted += countNonZero(s);
      }
      assert(totalPainted > 0, `FX.${name} (dir=${dir}) must paint pixels across its frame range`);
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

console.log('vfx-juice.test: ok');
