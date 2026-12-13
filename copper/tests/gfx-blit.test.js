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

console.log('gfx-blit.test: ok');
