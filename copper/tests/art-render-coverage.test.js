// Headless rendering coverage for Copper art/VFX painters:
// - Every FX and STATUS_FX renderer in copper/src/art/vfx.js across start/mid/end frames
// - Every prop painter in copper/src/art/props.js (including variants and clipping)
// - Every tile painter in copper/src/art/tiles.js (including neighbor masks, animations, and clipping)
'use strict';
const assert = require('assert');
const H = require('./harness.js');

const h = H.load({ seed: 17 });
const CD = h.CD;
const { Surface, W, H: SH } = CD.gfx;

function countOpaque(surf) {
  const data = surf.data;
  let n = 0;
  for (let i = 0; i < data.length; i++) if ((data[i] >>> 24) !== 0) n++;
  return n;
}

function countOpaqueRect(surf, x0, y0, w, h) {
  let n = 0;
  for (let y = y0; y < y0 + h; y++) {
    const row = y * surf.w;
    for (let x = x0; x < x0 + w; x++) {
      if ((surf.data[row + x] >>> 24) !== 0) n++;
    }
  }
  return n;
}

function sampleFrames(len) {
  const raw = [
    0,
    Math.floor(len * 0.25),
    Math.floor(len * 0.5),
    Math.floor(len * 0.75),
    Math.max(0, len - 1),
  ];
  return Array.from(new Set(raw)).filter(f => f >= 0 && f < len);
}

const screen = new Surface(W, SH);
const PLAYER_POS = { x: 60, y: 80 };
const ENEMY_POS = { x: 182, y: 44 };

// ---- 1. Battle VFX (copper/src/art/vfx.js): FX and STATUS_FX ----
{
  const { FX, STATUS_FX, get, ring, sparkle, puff } = CD.vfx;
  const fxNames = Object.keys(FX);
  assert(fxNames.length >= 34, `expected at least 34 FX entries, got ${fxNames.length}`);

  for (const name of fxNames) {
    const fx = FX[name];
    assert(fx && typeof fx.draw === 'function', `FX.${name} must define draw()`);
    assert(typeof fx.len === 'number' && fx.len > 0, `FX.${name} must have positive len`);
    assert.strictEqual(get(name), fx, `CD.vfx.get('${name}') resolves FX.${name}`);

    const frames = sampleFrames(fx.len);
    for (const [a, b, dir] of [[PLAYER_POS, ENEMY_POS, 1], [ENEMY_POS, PLAYER_POS, -1]]) {
      const ctx = { a, b, dir, col: '#e87848' };
      let painted = false;
      for (const f of frames) {
        screen.clear();
        fx.draw(screen, f, ctx);
        if (countOpaque(screen) > 0) painted = true;
      }
      assert(painted, `FX.${name} (dir=${dir}) must draw non-empty pixels across representative frames`);
    }
  }

  // Fallback resolution for unknown effect name
  assert.strictEqual(get('__unknown_fx__'), FX.bump, 'CD.vfx.get() falls back to FX.bump');

  // All STATUS_FX renderers across start, mid, and end frames
  const statusNames = Object.keys(STATUS_FX);
  assert(statusNames.length >= 4, `expected at least 4 STATUS_FX entries, got ${statusNames.length}`);
  for (const st of statusNames) {
    const fx = STATUS_FX[st];
    assert(fx && typeof fx.draw === 'function', `STATUS_FX.${st} must define draw()`);
    assert(typeof fx.len === 'number' && fx.len > 0, `STATUS_FX.${st} must have positive len`);
    const frames = [0, Math.floor(fx.len / 2), fx.len - 1];
    for (const pos of [PLAYER_POS, ENEMY_POS]) {
      const ctx = { a: pos, b: pos, dir: 1 };
      for (const f of frames) {
        screen.clear();
        fx.draw(screen, f, ctx);
        assert(countOpaque(screen) > 0, `STATUS_FX.${st} frame ${f} at (${pos.x},${pos.y}) must draw pixels`);
      }
    }
  }

  // Primitive edge cases: off-screen and zero-alpha calls must not throw
  screen.clear();
  ring(screen, -10, -10, 12, '#ffffff', 0.8, 1.5);
  ring(screen, 120, 80, 10, '#ffffff', 0, 1.5);
  sparkle(screen, -5, -5, 3, '#fff0c0');
  puff(screen, W + 10, SH + 10, 6, '#f4f0ea', 0.5);
}

// ---- 2. Prop painters (copper/src/art/props.js) ----
{
  const propKinds = Object.keys(CD.props.MAKERS);
  assert(propKinds.length >= 30, `expected at least 30 prop makers, got ${propKinds.length}`);

  for (const kind of propKinds) {
    const variants = (kind === 'tree' || kind === 'pine') ? [0, 1, 2, 3] : [0];
    for (const v of variants) {
      const sprite = CD.props.get(kind, v);
      assert(sprite && sprite.w > 0 && sprite.h > 0, `prop '${kind}' (v=${v}) must return a positive-sized Surface`);
      assert.strictEqual(sprite.data.length, sprite.w * sprite.h, `prop '${kind}' (v=${v}) buffer length matches w*h`);
      assert(countOpaque(sprite) > 0, `prop '${kind}' (v=${v}) must paint opaque pixels`);

      // In-bounds draw to shared framebuffer
      screen.clear();
      CD.props.draw(screen, kind, 5, 5, 0, 0, v);
      assert(countOpaque(screen) > 0, `CD.props.draw('${kind}', v=${v}) must blit pixels in-bounds`);
    }
  }

  // Out-of-bounds / clipped prop blits must not throw
  screen.clear();
  CD.props.draw(screen, 'statue', 0, 0, 0, 0, 0);
  CD.props.draw(screen, 'signal', -3, -3, 0, 0, 0);
  CD.props.draw(screen, 'tree', 25, 25, 0, 0, 0);

  // Unknown prop kind falls back cleanly to crate
  const fallback = CD.props.get('__unknown_prop__', 0);
  const crate = CD.props.get('crate', 0);
  assert.strictEqual(fallback.w, crate.w, 'unknown prop fallback width matches crate');
  assert.strictEqual(fallback.h, crate.h, 'unknown prop fallback height matches crate');
  assert(countOpaque(fallback) > 0, 'unknown prop fallback draws opaque pixels');
}

// ---- 3. Tile painters (copper/src/art/tiles.js) ----
{
  const TS = CD.tiles.TS;
  assert.strictEqual(TS, 16, 'tile size is 16px');
  const tileLabels = Object.keys(CD.tiles.PAINT);
  assert(tileLabels.length >= 25, `expected at least 25 tile painters, got ${tileLabels.length}`);

  const makeNb = (entries, fallback) => (dx, dy) => {
    const k = dx + ',' + dy;
    return Object.prototype.hasOwnProperty.call(entries, k) ? entries[k] : fallback;
  };
  const allGrass = () => 'grass';

  // Exercise every registered tile painter and verify full 16x16 opaque coverage
  for (const label of tileLabels) {
    screen.clear();
    CD.tiles.drawCell(screen, label, 3, 4, 32, 32, allGrass, 0);
    assert.strictEqual(
      countOpaqueRect(screen, 32, 32, TS, TS),
      TS * TS,
      `tile '${label}' must fill all ${TS * TS} pixels of its 16x16 cell`
    );
  }

  // Exercise animated tiles across animation frames and tallFront overlay
  for (const label of ['water', 'tall', 'flowers', 'yard']) {
    for (const frame of [0, 16, 24, 48, 72]) {
      screen.clear();
      CD.tiles.drawCell(screen, label, 2, 3, 16, 16, allGrass, frame);
      assert.strictEqual(countOpaqueRect(screen, 16, 16, TS, TS), TS * TS, `animated tile '${label}' frame ${frame} fills 16x16`);
    }
  }
  for (const fr of [0, 1]) {
    const front = CD.tiles.tallFront(fr);
    assert.strictEqual(front.w, TS, 'tallFront width is 16');
    assert.strictEqual(front.h, 8, 'tallFront height is 8');
    assert(countOpaque(front) > 0, `tallFront(${fr}) paints opaque grass blades`);
  }

  // Exercise all 6 railShape orientations across rail, railgrass, crossing, and buffer
  const railCases = [
    ['h', { '-1,0': 'rail', '1,0': 'rail' }],
    ['v', { '0,-1': 'rail', '0,1': 'rail' }],
    ['ne', { '0,-1': 'rail', '1,0': 'rail' }],
    ['nw', { '0,-1': 'rail', '-1,0': 'rail' }],
    ['se', { '0,1': 'rail', '1,0': 'rail' }],
    ['sw', { '0,1': 'rail', '-1,0': 'rail' }],
  ];
  for (const [expectedShape, neighbors] of railCases) {
    const nb = makeNb(neighbors, 'grass');
    assert.strictEqual(CD.tiles.railShape({ nb }), expectedShape, `railShape resolves '${expectedShape}'`);
    for (const label of ['rail', 'railgrass', 'crossing', 'buffer']) {
      screen.clear();
      CD.tiles.drawCell(screen, label, 4, 5, 48, 48, nb, 0);
      assert.strictEqual(countOpaqueRect(screen, 48, 48, TS, TS), TS * TS, `${label} (${expectedShape}) fills 16x16`);
    }
  }

  // Exercise neighbor/variant/tint branches: path fray, water shore, fence, ledge, quay, carpet, wall, doormat, sand, grass
  const specialCases = [
    ['grass', 0, 0, allGrass, 0, null],
    ['grass', 1, 2, allGrass, 0, null],
    ['grass', 5, 7, allGrass, 0, null],
    ['sand', 2, 2, allGrass, 0, null],
    ['path', 3, 3, makeNb({ '0,-1': 'path', '1,0': 'path' }, 'grass'), 0, null],
    ['water', 2, 2, makeNb({ '0,-1': 'grass', '-1,0': 'grass', '1,1': 'grass' }, 'water'), 16, null],
    ['fence', 2, 2, makeNb({ '0,-1': 'fence', '0,1': 'fence' }, 'grass'), 0, null],
    ['fence', 2, 2, makeNb({ '-1,0': 'fence', '1,0': 'fence' }, 'grass'), 0, null],
    ['ledge', 2, 2, makeNb({ '-1,0': 'ledge', '1,0': 'ledge' }, 'grass'), 0, null],
    ['quay', 2, 2, makeNb({ '0,-1': 'quay' }, 'water'), 0, null],
    ['carpet', 2, 2, makeNb({ '0,-1': 'carpet' }, 'wood'), 0, { tint: '#4f78b8' }],
    ['wall', 2, 2, allGrass, 0, { tint: '#d8e4f0' }],
    ['doormat', 2, 2, allGrass, 0, { floor: 'tile' }],
    ['doormat', 2, 2, allGrass, 0, { floor: 'wood' }],
  ];
  for (const [label, x, y, nb, frame, opts] of specialCases) {
    screen.clear();
    CD.tiles.drawCell(screen, label, x, y, 64, 64, nb, frame, opts);
    assert.strictEqual(countOpaqueRect(screen, 64, 64, TS, TS), TS * TS, `special tile '${label}' fills 16x16`);
  }

  // Out-of-bounds clipping and cache reset must not throw
  screen.clear();
  CD.tiles.drawCell(screen, 'grass', 0, 0, -8, -8, allGrass, 0);
  CD.tiles.drawCell(screen, 'water', 0, 0, W - 4, SH - 4, allGrass, 0);
  CD.tiles.drawCell(screen, 'rail', 0, 0, W + 16, SH + 16, allGrass, 0);
  CD.tiles.clearCache();
  screen.clear();
  CD.tiles.drawCell(screen, 'grass', 0, 0, 0, 0, allGrass, 0);
  assert.strictEqual(countOpaqueRect(screen, 0, 0, TS, TS), TS * TS, 'tile redraws cleanly after clearCache()');
}

assert.strictEqual(h.errors.length, 0, `unexpected runtime errors: ${h.errors.join('; ')}`);
console.log('art-render-coverage.test: ok');
