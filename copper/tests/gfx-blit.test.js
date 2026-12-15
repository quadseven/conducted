// Pixel-parity tests for Surface.blit and Surface.blitScaled against reference
// implementations across clipping, clipY, flip, alpha, tint, silhouette,
// sub-rects, fractional/negative coordinates, and edge-case scales.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const gfxPath = path.join(__dirname, '..', 'src', 'core', 'gfx.js');
const ctx = { Math, Map, Uint32Array };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(gfxPath, 'utf8'), ctx, { filename: 'gfx.js' });

const { Surface, rgb, hex, mix } = ctx.CD.gfx;

// Reference implementations matching the original unoptimized pixel loops.
function refBlit(dst, src, dx, dy, opts) {
  opts = opts || {};
  const sx0 = opts.sx | 0, sy0 = opts.sy | 0;
  const sw = opts.sw === undefined ? src.w - sx0 : opts.sw;
  const sh = opts.sh === undefined ? src.h - sy0 : opts.sh;
  dx = Math.round(dx); dy = Math.round(dy);
  const alpha = opts.alpha === undefined ? 1 : opts.alpha;
  const tint = opts.tint !== undefined ? hex(opts.tint) : 0;
  const tintA = opts.tintA || 0;
  const sil = opts.silhouette !== undefined ? hex(opts.silhouette) : 0;
  for (let y = 0; y < sh; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.h) continue;
    if (opts.clipY !== undefined && ty >= opts.clipY) continue;
    for (let x = 0; x < sw; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.w) continue;
      const sxx = opts.flip ? sx0 + sw - 1 - x : sx0 + x;
      let c = src.data[(sy0 + y) * src.w + sxx];
      if ((c >>> 24) === 0) continue;
      if (sil) c = sil;
      else if (tintA) c = mix(c, tint, tintA);
      const i = ty * dst.w + tx;
      dst.data[i] = alpha >= 1 ? c : mix(dst.data[i], c, alpha);
    }
  }
}

function refBlitScaled(dst, src, dx, dy, scale, opts) {
  opts = opts || {};
  const w = Math.round(src.w * scale), h = Math.round(src.h * scale);
  for (let y = 0; y < h; y++) {
    const ty = Math.round(dy) + y;
    if (ty < 0 || ty >= dst.h) continue;
    if (opts.clipY !== undefined && ty >= opts.clipY) continue;
    const sy = Math.min(src.h - 1, (y / scale) | 0);
    for (let x = 0; x < w; x++) {
      const tx = Math.round(dx) + x;
      if (tx < 0 || tx >= dst.w) continue;
      let sx = Math.min(src.w - 1, (x / scale) | 0);
      if (opts.flip) sx = src.w - 1 - sx;
      let c = src.data[sy * src.w + sx];
      if ((c >>> 24) === 0) continue;
      if (opts.silhouette !== undefined) c = hex(opts.silhouette);
      else if (opts.tintA) c = mix(c, opts.tint, opts.tintA);
      dst.data[ty * dst.w + tx] = c;
    }
  }
}

function makePattern(w, h, seed, transparentEvery) {
  const s = new Surface(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = (x * 31 + y * 17 + seed * 13) & 255;
      if (transparentEvery && (x + y + seed) % transparentEvery === 0) {
        // Transparent pixel with non-zero RGB channels to verify alpha === 0 check.
        s.data[y * w + x] = rgb(v, (v * 3) & 255, (v * 7) & 255, 0);
      } else {
        const a = ((x + y) % 5 === 0) ? 128 : 255;
        s.data[y * w + x] = rgb((x * 19 + seed) & 255, (y * 29 + seed * 3) & 255, ((x ^ y) * 11 + seed) & 255, a);
      }
    }
  }
  return s;
}

function assertBuffersEqual(actual, expected, label) {
  assert.strictEqual(actual.length, expected.length, label + ': buffer length mismatch');
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== expected[i]) {
      assert.fail(`${label}: pixel mismatch at index ${i} (actual=0x${actual[i].toString(16)}, expected=0x${expected[i].toString(16)})`);
    }
  }
}

function checkBlit(label, dstW, dstH, src, dx, dy, opts) {
  const base = makePattern(dstW, dstH, 7, 11);
  const actual = base.copy();
  const expected = base.copy();
  if (opts === undefined) {
    actual.blit(src, dx, dy);
    refBlit(expected, src, dx, dy);
  } else {
    actual.blit(src, dx, dy, opts);
    refBlit(expected, src, dx, dy, opts);
  }
  assertBuffersEqual(actual.data, expected.data, 'blit ' + label);
}

function checkBlitScaled(label, dstW, dstH, src, dx, dy, scale, opts) {
  const base = makePattern(dstW, dstH, 13, 9);
  const actual = base.copy();
  const expected = base.copy();
  if (opts === undefined) {
    actual.blitScaled(src, dx, dy, scale);
    refBlitScaled(expected, src, dx, dy, scale);
  } else {
    actual.blitScaled(src, dx, dy, scale, opts);
    refBlitScaled(expected, src, dx, dy, scale, opts);
  }
  assertBuffersEqual(actual.data, expected.data, 'blitScaled ' + label);
}

const sprite = makePattern(19, 15, 3, 4);
const wideBackdrop = makePattern(64, 24, 5, 0);

// --- Surface.blit parity cases ---
checkBlit('plain omitted opts', 40, 30, sprite, 5, 6);
checkBlit('plain empty opts', 40, 30, sprite, 5, 6, {});
checkBlit('clip left/top negative coords', 40, 30, sprite, -7, -5);
checkBlit('clip right/bottom overflow', 40, 30, sprite, 31, 22);
checkBlit('clip all 4 edges wide backdrop', 40, 30, wideBackdrop, -12, -3);
checkBlit('completely offscreen left', 40, 30, sprite, -30, 5);
checkBlit('completely offscreen right', 40, 30, sprite, 40, 5);
checkBlit('completely offscreen top', 40, 30, sprite, 5, -20);
checkBlit('completely offscreen bottom', 40, 30, sprite, 5, 30);
checkBlit('fractional positive coords', 40, 30, sprite, 4.4, 7.6);
checkBlit('fractional negative coords', 40, 30, sprite, -3.5, -2.6);
checkBlit('clipY mid-sprite', 40, 30, sprite, 6, 8, { clipY: 14 });
checkBlit('clipY fractional', 40, 30, sprite, 6, 8, { clipY: 14.5 });
checkBlit('clipY zero', 40, 30, sprite, 6, 0, { clipY: 0 });
checkBlit('clipY negative', 40, 30, sprite, 6, -4, { clipY: -2 });
checkBlit('clipY above surface height', 40, 30, sprite, 6, 20, { clipY: 100 });
checkBlit('flip plain', 40, 30, sprite, 8, 5, { flip: true });
checkBlit('flip clipped both edges', 14, 10, sprite, -3, -2, { flip: true });
checkBlit('alpha 0', 40, 30, sprite, 5, 6, { alpha: 0 });
checkBlit('alpha 0.25', 40, 30, sprite, 5, 6, { alpha: 0.25 });
checkBlit('alpha 0.5 with clipY and flip', 40, 30, sprite, -4, 10, { alpha: 0.5, clipY: 18, flip: true });
checkBlit('alpha > 1', 40, 30, sprite, 5, 6, { alpha: 1.5 });
checkBlit('tint hex string', 40, 30, sprite, 5, 6, { tint: '#ffffff', tintA: 0.45 });
checkBlit('tint 3-char hex', 40, 30, sprite, 5, 6, { tint: '#f80', tintA: 0.7 });
checkBlit('tint numeric with alpha', 40, 30, sprite, 5, 6, { tint: rgb(20, 180, 90), tintA: 0.6, alpha: 0.5 });
checkBlit('tint with tintA 0', 40, 30, sprite, 5, 6, { tint: '#ff0000', tintA: 0 });
checkBlit('silhouette hex', 40, 30, sprite, 5, 6, { silhouette: '#5a5068' });
checkBlit('silhouette black hex', 40, 30, sprite, 5, 6, { silhouette: '#000000' });
checkBlit('silhouette numeric 0 (falsy in blit, falls through to tint)', 40, 30, sprite, 5, 6, { silhouette: 0, tint: '#ffffff', tintA: 0.5 });
checkBlit('silhouette numeric 0 (falsy in blit, plain)', 40, 30, sprite, 5, 6, { silhouette: 0 });
checkBlit('silhouette overrides tint and combines with alpha', 40, 30, sprite, 5, 6, { silhouette: '#123456', tint: '#ffffff', tintA: 0.5, alpha: 0.4 });
checkBlit('sub-rect sx/sy/sw/sh', 40, 30, sprite, 10, 8, { sx: 3, sy: 2, sw: 10, sh: 9 });
checkBlit('sub-rect flipped', 40, 30, sprite, 10, 8, { sx: 3, sy: 2, sw: 10, sh: 9, flip: true });
checkBlit('sub-rect zero size', 40, 30, sprite, 10, 8, { sx: 3, sy: 2, sw: 0, sh: 9 });
checkBlit('sub-rect negative size', 40, 30, sprite, 10, 8, { sx: 3, sy: 2, sw: -4, sh: 9 });
checkBlit('sub-rect out-of-bounds positive', 40, 30, sprite, 4, 4, { sx: 14, sy: 10, sw: 12, sh: 10 });
checkBlit('sub-rect out-of-bounds negative', 40, 30, sprite, 4, 4, { sx: -3, sy: -2, sw: 12, sh: 10 });
checkBlit('NaN coordinates safe no-op', 40, 30, sprite, NaN, 5);
checkBlit('NaN dy safe no-op', 40, 30, sprite, 5, NaN);

// --- Surface.blitScaled parity cases ---
checkBlitScaled('plain omitted opts scale 2', 60, 50, sprite, 4, 5, 2);
checkBlitScaled('plain omitted opts scale 3.4', 80, 60, sprite, 10, 8, 3.4);
checkBlitScaled('fractional scale 0.5', 40, 30, sprite, 3, 4, 0.5);
checkBlitScaled('fractional scale 0.75', 40, 30, sprite, 3, 4, 0.75);
checkBlitScaled('fractional scale 1.3', 40, 30, sprite, 3, 4, 1.3);
checkBlitScaled('fractional scale 2.7 clipped all edges', 24, 20, sprite, -11.4, -7.6, 2.7);
checkBlitScaled('clip left/top negative fractional coords', 50, 40, sprite, -10.6, -8.4, 2.2);
checkBlitScaled('clip right/bottom overflow', 50, 40, sprite, 32.3, 25.7, 2.5);
checkBlitScaled('completely offscreen left', 50, 40, sprite, -100, 5, 2);
checkBlitScaled('completely offscreen right', 50, 40, sprite, 60, 5, 2);
checkBlitScaled('completely offscreen top', 50, 40, sprite, 5, -100, 2);
checkBlitScaled('completely offscreen bottom', 50, 40, sprite, 5, 50, 2);
checkBlitScaled('flip scale 2', 60, 50, sprite, 4, 5, 2, { flip: true });
checkBlitScaled('flip scale 1.7 clipped', 20, 18, sprite, -5, -4, 1.7, { flip: true });
checkBlitScaled('tint hex scale 2.3', 60, 50, sprite, 5, 6, 2.3, { tint: '#ffffff', tintA: 0.4 });
checkBlitScaled('tint numeric scale 1.5 flipped', 50, 40, sprite, -3, 4, 1.5, { tint: rgb(255, 64, 128), tintA: 0.65, flip: true });
checkBlitScaled('tintA 0 falls back to plain', 50, 40, sprite, 5, 6, 2, { tint: '#ff0000', tintA: 0 });
checkBlitScaled('silhouette hex scale 2.1', 60, 50, sprite, 5, 6, 2.1, { silhouette: '#5a5068' });
checkBlitScaled('silhouette numeric 0 writes 0 in blitScaled', 60, 50, sprite, 5, 6, 2, { silhouette: 0 });
checkBlitScaled('silhouette numeric 0 overrides tintA in blitScaled', 60, 50, sprite, 5, 6, 2, { silhouette: 0, tint: '#ffffff', tintA: 0.5 });
checkBlitScaled('silhouette flipped clipped', 25, 20, sprite, -6, -3, 1.8, { silhouette: '#112233', flip: true });
checkBlitScaled('zero scale safe no-op', 40, 30, sprite, 5, 5, 0);
checkBlitScaled('negative scale -1 safe no-op', 40, 30, sprite, 5, 5, -1);
checkBlitScaled('negative fractional scale -0.5 safe no-op', 40, 30, sprite, 5, 5, -0.5);
checkBlitScaled('tiny scale rounds to 0', 40, 30, sprite, 5, 5, 0.001);
checkBlitScaled('NaN scale safe no-op', 40, 30, sprite, 5, 5, NaN);
checkBlitScaled('NaN dx safe no-op', 40, 30, sprite, NaN, 5, 2);
checkBlitScaled('clipY mid-sprite scale 2', 60, 50, sprite, 4, 8, 2, { clipY: 20 });
checkBlitScaled('clipY fractional scale 1.5', 60, 50, sprite, 4, 8, 1.5, { clipY: 18.5 });
checkBlitScaled('clipY zero', 60, 50, sprite, 4, 0, 2, { clipY: 0 });
checkBlitScaled('clipY negative', 60, 50, sprite, 4, -6, 2, { clipY: -2 });
checkBlitScaled('clipY above surface height', 60, 50, sprite, 4, 25, 2, { clipY: 100 });
checkBlitScaled('clipY with flip and tint', 60, 50, sprite, 5, 6, 1.8, { clipY: 19, flip: true, tint: '#ffffff', tintA: 0.5 });
checkBlitScaled('clipY with silhouette', 60, 50, sprite, 5, 6, 2.1, { clipY: 21, silhouette: '#3a3448' });
checkBlitScaled('wide span grows x-index scratch buffer (>256px)', 320, 20, wideBackdrop, 2, 1, 5.2);

// Verify silhouette: 0 behavior difference between blit and blitScaled explicitly.
{
  const src1 = new Surface(2, 2).clear('#ff2244');
  const dBlit = new Surface(2, 2).clear('#112233');
  const dScaled = new Surface(2, 2).clear('#112233');
  dBlit.blit(src1, 0, 0, { silhouette: 0 });
  dScaled.blitScaled(src1, 0, 0, 1, { silhouette: 0 });
  assert.strictEqual(dBlit.data[0], hex('#ff2244'), 'Surface.blit treats silhouette: 0 as falsy');
  assert.strictEqual(dScaled.data[0], 0, 'Surface.blitScaled treats silhouette: 0 as defined silhouette value 0');
}

// --- Reference implementations for fillA, ellipse, and ellipseA ---
function refFillA(dst, x, y, w, h, c, a) {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      dst.blend(xx, yy, c, a);
    }
  }
}

function refEllipse(dst, cx, cy, rx, ry, c) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
      if (nx * nx + ny * ny <= 1) dst.px(x, y, c);
    }
  }
}

function refEllipseA(dst, cx, cy, rx, ry, c, a) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
      if (nx * nx + ny * ny <= 1) dst.blend(x, y, c, a);
    }
  }
}

function checkFillA(label, dstW, dstH, x, y, w, h, c, a) {
  const base = makePattern(dstW, dstH, 17, 7);
  const actual = base.copy();
  const expected = base.copy();
  actual.fillA(x, y, w, h, c, a);
  refFillA(expected, x, y, w, h, c, a);
  assertBuffersEqual(actual.data, expected.data, 'fillA ' + label);
}

function checkEllipse(label, dstW, dstH, cx, cy, rx, ry, c) {
  const base = makePattern(dstW, dstH, 23, 5);
  const actual = base.copy();
  const expected = base.copy();
  actual.ellipse(cx, cy, rx, ry, c);
  refEllipse(expected, cx, cy, rx, ry, c);
  assertBuffersEqual(actual.data, expected.data, 'ellipse ' + label);
}

function checkEllipseA(label, dstW, dstH, cx, cy, rx, ry, c, a) {
  const base = makePattern(dstW, dstH, 29, 6);
  const actual = base.copy();
  const expected = base.copy();
  actual.ellipseA(cx, cy, rx, ry, c, a);
  refEllipseA(expected, cx, cy, rx, ry, c, a);
  assertBuffersEqual(actual.data, expected.data, 'ellipseA ' + label);
}

// --- Surface.fillA parity cases ---
checkFillA('opaque a=1 hex6', 40, 30, 5, 6, 12, 9, '#ff8844', 1);
checkFillA('opaque a>1 hex3', 40, 30, 5, 6, 12, 9, '#f84', 1.5);
checkFillA('semi-transparent hex6', 40, 30, 4, 5, 15, 11, '#ff8844', 0.45);
checkFillA('semi-transparent hex3', 40, 30, 4, 5, 15, 11, '#f84', 0.25);
checkFillA('semi-transparent numeric color', 40, 30, 3, 7, 14, 8, rgb(40, 200, 120), 0.65);
checkFillA('opaque numeric color', 40, 30, 3, 7, 14, 8, rgb(40, 200, 120), 1.2);
checkFillA('alpha 0 no-op', 40, 30, 5, 6, 12, 9, '#ff8844', 0);
checkFillA('negative alpha no-op', 40, 30, 5, 6, 12, 9, '#ff8844', -0.4);
{
  const base = makePattern(40, 30, 17, 7);
  const actual = base.copy();
  actual.fillA(5, 6, 12, 9, '#ff8844', NaN);
  assertBuffersEqual(actual.data, base.data, 'fillA NaN alpha safe no-op');
}
checkFillA('clip left/top negative coords', 40, 30, -6, -4, 14, 10, '#ff8844', 0.5);
checkFillA('clip right/bottom overflow', 40, 30, 32, 24, 16, 12, '#ff8844', 0.5);
checkFillA('clip all 4 edges', 20, 16, -5, -3, 35, 25, '#f84', 0.7);
checkFillA('clip all 4 edges opaque', 20, 16, -5, -3, 35, 25, '#f84', 1);
checkFillA('completely offscreen left', 40, 30, -20, 5, 10, 8, '#ff8844', 0.5);
checkFillA('completely offscreen right', 40, 30, 40, 5, 10, 8, '#ff8844', 0.5);
checkFillA('completely offscreen top', 40, 30, 5, -15, 10, 8, '#ff8844', 0.5);
checkFillA('completely offscreen bottom', 40, 30, 5, 30, 10, 8, '#ff8844', 0.5);
checkFillA('zero width/height no-op', 40, 30, 5, 6, 0, 8, '#ff8844', 0.5);
checkFillA('negative width/height no-op', 40, 30, 5, 6, -4, 8, '#ff8844', 0.5);
checkFillA('fractional positive coords and size', 40, 30, 4.3, 5.7, 9.4, 7.2, '#ff8844', 0.5);
checkFillA('fractional float boundary x=0.2 w=3.0', 20, 16, 0.2, 1.2, 3.0, 4.0, '#ff8844', 0.6);
checkFillA('fractional negative coords crossing zero', 20, 16, -1.4, -0.6, 5.0, 4.5, '#ff8844', 0.5);
checkFillA('fractional negative coords crossing zero opaque', 20, 16, -1.4, -0.6, 5.0, 4.5, '#ff8844', 1);
checkFillA('fractional negative coords entirely negative', 20, 16, -2.4, -1.8, 0.5, 0.5, '#ff8844', 0.5);
checkFillA('fractional negative x in (-1,0) small w', 20, 16, -0.4, 2, 0.2, 3, '#ff8844', 0.5);
checkFillA('integer coords with fractional size', 40, 30, 5, 6, 7.3, 4.8, '#f84', 0.4);
checkFillA('NaN coords no-op', 40, 30, NaN, 5, 10, 10, '#ff8844', 0.5);

// --- Surface.ellipse parity cases ---
checkEllipse('centered circle hex6', 40, 30, 20, 15, 8, 8, '#ff8844');
checkEllipse('wide ellipse hex3', 40, 30, 20, 15, 12, 5, '#f84');
checkEllipse('tall ellipse numeric color', 40, 30, 20, 15, 4, 11, rgb(90, 160, 240));
checkEllipse('tiny fractional radii', 40, 30, 12.3, 14.7, 1.4, 1.8, '#ff8844');
checkEllipse('fractional center and radii', 40, 30, 19.65, 14.25, 9.3, 6.7, '#ff8844');
checkEllipse('clip left/top', 40, 30, 2, 1, 9, 7, '#ff8844');
checkEllipse('clip right/bottom', 40, 30, 38, 28, 10, 8, '#f84');
checkEllipse('clip all 4 edges', 16, 12, 8, 6, 20, 15, '#ff8844');
checkEllipse('completely offscreen left', 40, 30, -15, 15, 8, 8, '#ff8844');
checkEllipse('completely offscreen right', 40, 30, 55, 15, 8, 8, '#ff8844');
checkEllipse('completely offscreen top', 40, 30, 20, -15, 8, 8, '#ff8844');
checkEllipse('completely offscreen bottom', 40, 30, 20, 45, 8, 8, '#ff8844');
checkEllipse('rx=0 no-op', 40, 30, 20, 15, 0, 8, '#ff8844');
checkEllipse('ry=0 no-op', 40, 30, 20, 15, 8, 0, '#ff8844');
checkEllipse('negative rx no-op', 40, 30, 20, 15, -5, 8, '#ff8844');
checkEllipse('negative ry no-op', 40, 30, 20, 15, 8, -5, '#ff8844');
checkEllipse('NaN radius no-op', 40, 30, 20, 15, NaN, 8, '#ff8844');
checkEllipse('NaN center no-op', 40, 30, NaN, 15, 8, 8, '#ff8844');

// --- Surface.ellipseA parity cases ---
checkEllipseA('opaque a=1 hex6', 40, 30, 20, 15, 9, 6, '#ff8844', 1);
checkEllipseA('opaque a>1 hex3', 40, 30, 20, 15, 9, 6, '#f84', 1.4);
checkEllipseA('semi-transparent hex6', 40, 30, 20, 15, 10, 7, '#ff8844', 0.45);
checkEllipseA('semi-transparent hex3', 40, 30, 20, 15, 10, 7, '#f84', 0.28);
checkEllipseA('semi-transparent numeric color', 40, 30, 20, 15, 8, 11, rgb(220, 80, 160), 0.6);
checkEllipseA('alpha 0 no-op', 40, 30, 20, 15, 9, 6, '#ff8844', 0);
checkEllipseA('negative alpha no-op', 40, 30, 20, 15, 9, 6, '#ff8844', -0.2);
{
  const base = makePattern(40, 30, 29, 6);
  const actual = base.copy();
  actual.ellipseA(20, 15, 9, 6, '#ff8844', NaN);
  assertBuffersEqual(actual.data, base.data, 'ellipseA NaN alpha safe no-op');
}
checkEllipseA('fractional center and radii', 40, 30, 19.35, 14.8, 8.7, 5.9, '#ff8844', 0.55);
checkEllipseA('clip left/top', 40, 30, 1.5, 2.5, 9.5, 7.5, '#ff8844', 0.5);
checkEllipseA('clip right/bottom', 40, 30, 38.5, 27.5, 11, 8.5, '#f84', 0.5);
checkEllipseA('clip all 4 edges', 16, 12, 8, 6, 18, 14, '#ff8844', 0.35);
checkEllipseA('completely offscreen', 40, 30, -20, -20, 6, 6, '#ff8844', 0.5);
checkEllipseA('rx=0 no-op', 40, 30, 20, 15, 0, 8, '#ff8844', 0.5);
checkEllipseA('negative ry no-op', 40, 30, 20, 15, 8, -4, '#ff8844', 0.5);
checkEllipseA('NaN radius no-op', 40, 30, 20, 15, 8, NaN, '#ff8844', 0.5);

// --- Independently derived hand-worked pixel assertions ---
// Expected packed 0xAABBGGRR values are computed directly from geometry and
// linear alpha blending (dr + (cr - dr) * a), independent of ref* loops.
{
  // Surface.fillA: 6x6 background rgb(20, 40, 60) -> 0xff3c2814,
  // fill rect (1, 2, 3, 2) with rgb(120, 140, 160) at a=0.5 -> rgb(70, 90, 110) = 0xff6e5a46.
  const bg = 0xff3c2814;
  const blended = 0xff6e5a46;
  const surf = new Surface(6, 6).clear(rgb(20, 40, 60));
  surf.fillA(1, 2, 3, 2, rgb(120, 140, 160), 0.5);
  for (let y = 0; y < 6; y++) {
    for (let x = 0; x < 6; x++) {
      const inside = x >= 1 && x < 4 && y >= 2 && y < 4;
      const expectedPx = inside ? blended : bg;
      assert.strictEqual(
        surf.get(x, y),
        expectedPx,
        `hand-derived fillA pixel (${x},${y}) expected 0x${expectedPx.toString(16)}`,
      );
    }
  }
}

{
  // Surface.ellipse: 7x7 background rgb(20, 40, 60) -> 0xff3c2814,
  // centered circle cx=3.5, cy=3.5, rx=2, ry=2, fg=rgb(200, 100, 50) -> 0xff3264c8.
  // Pixel center is (x + 0.5, y + 0.5), so nx = (x - 3) / 2, ny = (y - 3) / 2.
  // Inside iff (x - 3)^2 + (y - 3)^2 <= 4 (center, 4 cardinal, 4 diagonal, 4 axis endpoints).
  const bg = 0xff3c2814;
  const fg = 0xff3264c8;
  const insideSet = new Set([
    '3,3',
    '2,3', '4,3', '3,2', '3,4',
    '2,2', '4,2', '2,4', '4,4',
    '1,3', '5,3', '3,1', '3,5',
  ]);
  const surf = new Surface(7, 7).clear(rgb(20, 40, 60));
  surf.ellipse(3.5, 3.5, 2, 2, rgb(200, 100, 50));
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 7; x++) {
      const expectedPx = insideSet.has(`${x},${y}`) ? fg : bg;
      assert.strictEqual(
        surf.get(x, y),
        expectedPx,
        `hand-derived ellipse pixel (${x},${y}) expected 0x${expectedPx.toString(16)}`,
      );
    }
  }
}

{
  // Surface.ellipseA: same 7x7 circle cx=3.5, cy=3.5, rx=2, ry=2 over rgb(20, 40, 60),
  // blended with rgb(120, 140, 160) at a=0.5 -> rgb(70, 90, 110) = 0xff6e5a46 inside,
  // untouched 0xff3c2814 outside/corners.
  const bg = 0xff3c2814;
  const blended = 0xff6e5a46;
  const insideSet = new Set([
    '3,3',
    '2,3', '4,3', '3,2', '3,4',
    '2,2', '4,2', '2,4', '4,4',
    '1,3', '5,3', '3,1', '3,5',
  ]);
  const surf = new Surface(7, 7).clear(rgb(20, 40, 60));
  surf.ellipseA(3.5, 3.5, 2, 2, rgb(120, 140, 160), 0.5);
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 7; x++) {
      const expectedPx = insideSet.has(`${x},${y}`) ? blended : bg;
      assert.strictEqual(
        surf.get(x, y),
        expectedPx,
        `hand-derived ellipseA pixel (${x},${y}) expected 0x${expectedPx.toString(16)}`,
      );
    }
  }
}

{
  // Surface.blitScaled with clipY: 2x2 source scaled 2x -> 4x4 destination at (1, 2).
  // Top row of src is rgb(200, 40, 20) = 0xff1428c8; bottom row is rgb(40, 180, 220) = 0xffdcb428.
  // Background is rgb(10, 20, 30) = 0xff1e140a.
  // With clipY = 5, rows y=2,3 receive top source row, row y=4 receives bottom source row,
  // and row y=5 (ty >= clipY) must stay untouched background.
  const bg = 0xff1e140a;
  const topCol = 0xff1428c8;
  const botCol = 0xffdcb428;
  const src = new Surface(2, 2);
  src.fill(0, 0, 2, 1, topCol);
  src.fill(0, 1, 2, 1, botCol);
  const surf = new Surface(6, 7).clear(bg);
  surf.blitScaled(src, 1, 2, 2, { clipY: 5 });
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 6; x++) {
      let expectedPx = bg;
      if (x >= 1 && x < 5) {
        if (y === 2 || y === 3) expectedPx = topCol;
        else if (y === 4) expectedPx = botCol;
      }
      assert.strictEqual(
        surf.get(x, y),
        expectedPx,
        `hand-derived blitScaled clipY=5 pixel (${x},${y}) expected 0x${expectedPx.toString(16)}`,
      );
    }
  }
}

console.log('gfx-blit.test: ok');
