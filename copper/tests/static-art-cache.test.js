// Pixel-equivalence and zero-allocation checks for cached static art surfaces
// (battle platforms in battlescene.js and the title logo in title.js).
'use strict';
const assert = require('assert');
const H = require('./harness.js');

const h = H.load({ seed: 11 });
const CD = h.CD;
const { Surface, mix, shade, hash2, W: SW, H: SH } = CD.gfx;
const F = CD.font;
const P = CD.pal;

const TERRAINS = ['grass', 'yard', 'gym', 'town'];

// Reference uncached platform rasterizer (original algorithm)
function refPlatform(s, cx, cy, rx, ry, kind) {
  const top = kind === 'gym' ? '#b88a5a' : kind === 'yard' ? P.ballastL : kind === 'town' ? P.cobbleL : '#98c878';
  s.ellipse(cx, cy + 2, rx, ry, shade(top, -0.35));
  s.ellipse(cx, cy, rx, ry, top);
  s.ellipse(cx, cy - 1, rx - 4, ry - 3, shade(top, 0.08));
  for (let x = -rx + 8; x < rx - 8; x += 5) s.fill(cx + x, cy - 3, 2, 6, P.sleeper);
  s.hline(cx - rx + 6, cy - 2, rx * 2 - 12, P.steelL);
  s.hline(cx - rx + 6, cy + 2, rx * 2 - 12, P.steelL);
}

// Reference uncached title logo rasterizer (original algorithm)
function refLogo(s, x, y) {
  const text = 'CONDUCTED';
  const k = 3;
  const w = F.measure(text) * k + (text.length - 1);
  const x0 = Math.round(x - w / 2);
  for (const [dx, dy, c] of [[2, 3, '#1a1030'], [-1, 0, P.ink], [1, 0, P.ink], [0, -1, P.ink], [0, 1, P.ink], [1, 1, P.ink]]) {
    F.drawBig(s, text, x0 + dx, y + dy, k, c);
  }
  const tmp = new Surface(w + 4, 7 * k + 2);
  F.drawBig(tmp, text, 0, 0, k, '#ffffff');
  for (let yy = 0; yy < tmp.h; yy++) for (let xx = 0; xx < tmp.w; xx++) {
    if (!(tmp.data[yy * tmp.w + xx] >>> 24)) continue;
    const t = yy / (7 * k);
    let c = t < 0.35 ? mix('#fff0c8', '#f0a860', t / 0.35) : mix('#e08848', '#9a4a2a', (t - 0.35) / 0.65);
    if ((yy % k) === 0 && t < 0.5) c = shade(c, 0.15);
    s.px(x0 + xx, y + yy, c);
  }
}

function assertSurfacesEqual(actual, expected, label, maxY) {
  assert.strictEqual(actual.w, expected.w, `${label}: width mismatch`);
  assert.strictEqual(actual.h, expected.h, `${label}: height mismatch`);
  const rows = maxY === undefined ? actual.h : maxY;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < actual.w; x++) {
      const i = y * actual.w + x;
      if (actual.data[i] !== expected.data[i]) {
        assert.fail(
          `${label}: pixel mismatch at (${x},${y}) — got 0x${actual.data[i].toString(16)}, expected 0x${expected.data[i].toString(16)}`
        );
      }
    }
  }
}

// ---- 1. Battle platforms: pixel-identical across all 4 terrains and shake offsets ----
for (const kind of TERRAINS) {
  const bg = CD.battleScene.backdrop(kind);
  assert.strictEqual(bg.w, SW, `backdrop(${kind}) width remains ${SW}`);
  assert.strictEqual(bg.h, 112, `backdrop(${kind}) height remains 112`);

  const sc = new CD.battleScene.Scene({ terrain: kind });
  sc.trainerSpr[0].vis = false;
  sc.trainerSpr[1].vis = false;

  // Test zero shake (warmup + cached frame) and non-zero shake (positive & negative sx)
  const cases = [
    { shake: 0, tBefore: 0, label: `${kind} shake=0 warmup` },
    { shake: 0, tBefore: 1, label: `${kind} shake=0 cached` },
    { shake: 5, tBefore: 0, label: `${kind} shake=5 t=1 (sx>0)` },
    { shake: 5, tBefore: 1, label: `${kind} shake=5 t=2 (sx<0)` },
    { shake: 5, tBefore: 3, label: `${kind} shake=5 t=4` },
  ];

  for (const tc of cases) {
    sc.shake = tc.shake;
    sc.t = tc.tBefore;
    const actual = new Surface(SW, SH);
    sc.draw(actual);

    const tAfter = tc.tBefore + 1;
    const sx = tc.shake ? Math.round(Math.sin(tAfter * 1.7) * tc.shake) : 0;
    const expected = new Surface(SW, SH);
    expected.blit(bg, sx, 0);
    expected.fill(0, 112, SW, 48, P.ink);
    refPlatform(expected, 182 + sx, 66, 40, 9, kind);
    refPlatform(expected, 64 + sx, 106, 48, 10, kind);

    assertSurfacesEqual(actual, expected, tc.label);
  }

  // Confirm lower platform still overhangs rows y = 112..117 below the 112px backdrop
  sc.shake = 0;
  sc.t = 0;
  const overhang = new Surface(SW, SH);
  sc.draw(overhang);
  const ink = CD.gfx.hex(P.ink);
  let overhangPixels = 0;
  for (let y = 112; y <= 117; y++) {
    for (let x = 16; x <= 112; x++) {
      if (overhang.data[y * SW + x] !== ink) overhangPixels++;
    }
  }
  assert(overhangPixels > 0, `${kind}: lower platform overhangs below y=112`);
}

// ---- 2. Title logo: pixel-identical on warmup and cached frames, no edge clipping ----
{
  const expected = new Surface(SW, SH);
  // Rows y = 0..43 at t = 0 and t = 1 (off = 0) contain only the dusk sky + stars + logo
  for (let y = 0; y < 44; y++) {
    const t = y / 110;
    const c = mix('#2a2a5a', '#c8607a', t / 0.55);
    for (let x = 0; x < SW; x++) {
      expected.px(x, y, hash2(x, y, 5) > 0.994 ? '#fff8e0' : c);
    }
  }
  refLogo(expected, SW / 2, 16);

  // Frame t = 0 (warmup builds logoCache) and t = 1 (cached blit)
  for (const frameT of [0, 1]) {
    const actual = new Surface(SW, SH);
    CD.title.scene.t = frameT;
    CD.title.scene.draw(actual);
    assertSurfacesEqual(actual, expected, `title logo t=${frameT}`, 44);
  }
}

// ---- 3. Zero steady-state Surface allocations after warmup ----
{
  // Use a fresh VM instance so warmup allocations can also be observed
  const h2 = H.load({ seed: 19 });
  const CD2 = h2.CD;
  const screen = new CD2.gfx.Surface(CD2.gfx.W, CD2.gfx.H);

  let surfaceAllocs = 0;
  const OrigUint32Array = h2.ctx.Uint32Array;
  h2.ctx.Uint32Array = function CountingUint32Array(...args) {
    surfaceAllocs++;
    return new OrigUint32Array(...args);
  };

  try {
    // Warmup title.draw (allocates backdrop, steamini, logoCache + tmp)
    surfaceAllocs = 0;
    CD2.title.scene.t = 0;
    CD2.title.scene.draw(screen);
    assert(surfaceAllocs > 0, 'title warmup allocates cached surfaces (instrumentation active)');

    // Steady-state title.draw: 4 representative frames covering both blink branches must allocate 0 Surfaces
    surfaceAllocs = 0;
    for (const t of [1, 2, 32, 33]) {
      CD2.title.scene.t = t;
      CD2.title.scene.draw(screen);
    }
    assert.strictEqual(surfaceAllocs, 0, 'title.draw allocates zero Surfaces in steady state');

    // Battle scene across all 4 terrain kinds (with trains visible)
    for (const kind of TERRAINS) {
      const sc = new CD2.battleScene.Scene({ terrain: kind });
      sc.shown[0] = { t: CD2.train.make(1, 5), hp: 20, exp: 0.5 };
      sc.shown[1] = { t: CD2.train.make(4, 5), hp: 20, exp: 0 };
      sc.spr[0].vis = true;
      sc.spr[1].vis = true;
      sc.hudOn = [true, true];

      // Warmup frame populates bgCache, platformCache, sprites
      surfaceAllocs = 0;
      sc.draw(screen);
      assert(surfaceAllocs > 0, `battleScene(${kind}) warmup allocates cached surfaces`);

      // Steady-state battleScene.draw: 4 representative frames (shake=0 and shake=4 with negative/positive sin offsets) must allocate 0 Surfaces
      surfaceAllocs = 0;
      for (let i = 0; i < 4; i++) {
        sc.shake = i % 2 === 0 ? 0 : 4;
        sc.draw(screen);
      }
      assert.strictEqual(surfaceAllocs, 0, `battleScene(${kind}).draw allocates zero Surfaces in steady state`);
    }
  } finally {
    h2.ctx.Uint32Array = OrigUint32Array;
  }
}

console.log('static-art-cache: OK');
