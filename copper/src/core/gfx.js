// Framebuffer graphics. Every pixel the game shows is written into a Uint32Array
// here; the browser runner copies the finished frame to a canvas once per frame.
// Pixel format is little-endian RGBA packed as 0xAABBGGRR, which matches the byte
// order of ImageData so the copy is a single typed-array set.
(function (CD) {
  'use strict';

  const W = 240, H = 160;

  function rgb(r, g, b, a) {
    if (a === undefined) a = 255;
    return ((a & 255) << 24 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
  }
  const hexCache = new Map();
  function hex(s) {
    if (typeof s === 'number') return s;
    let v = hexCache.get(s);
    if (v === undefined) {
      let h = s.replace('#', '');
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      v = rgb(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16));
      hexCache.set(s, v);
    }
    return v;
  }
  const R = c => c & 255, Gc = c => (c >>> 8) & 255, B = c => (c >>> 16) & 255, A = c => c >>> 24;
  function mix(c1, c2, t) {
    c1 = hex(c1); c2 = hex(c2);
    return rgb(R(c1) + (R(c2) - R(c1)) * t, Gc(c1) + (Gc(c2) - Gc(c1)) * t, B(c1) + (B(c2) - B(c1)) * t, 255);
  }
  // Lighten (k > 0) toward a warm white or darken (k < 0) toward a cool deep shadow.
  // Shifting hue with value, rather than scaling toward black, keeps shading painterly.
  function shade(c, k) {
    c = hex(c);
    if (k >= 0) return mix(c, rgb(255, 250, 232), Math.min(1, k));
    return mix(c, rgb(22, 16, 38), Math.min(1, -k));
  }
  // 4x4 ordered dither threshold in [0,1)
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function bayer(x, y) { return BAYER[(y & 3) * 4 + (x & 3)] / 16; }

  // Integer hash noise: stable per coordinate, used by every procedural painter.
  function hash2(x, y, seed) {
    let h = (x * 374761393 + y * 668265263 + (seed | 0) * 982451653) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  let blitXMap = new Uint32Array(256);

  class Surface {
    constructor(w, h) { this.w = w; this.h = h; this.data = new Uint32Array(w * h); this.clipR = null; }
    clear(c) { this.data.fill(c === undefined ? 0 : hex(c)); return this; }
    px(x, y, c) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      this.data[y * this.w + x] = hex(c);
    }
    get(x, y) { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0; return this.data[y * this.w + x]; }
    // Alpha blend a colour over the existing pixel, a in [0,1]
    blend(x, y, c, a) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
      const i = y * this.w + x;
      if (a >= 1) { this.data[i] = hex(c); return; }
      this.data[i] = mix(this.data[i], c, a);
    }
    fill(x, y, w, h, c) {
      c = hex(c);
      let x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0);
      const x1 = Math.min(this.w, (x + w) | 0), y1 = Math.min(this.h, (y + h) | 0);
      for (let yy = y0; yy < y1; yy++) this.data.fill(c, yy * this.w + x0, yy * this.w + x1);
    }
    fillA(x, y, w, h, c, a) {
      if (!(a > 0) || this.w <= 0 || this.h <= 0) return;
      const dstW = this.w, dstH = this.h, data = this.data;
      const col = hex(c);
      if ((x | 0) === x && (y | 0) === y) {
        const px0 = x < 0 ? 0 : x;
        const py0 = y < 0 ? 0 : y;
        const px1 = Math.min(dstW, Math.ceil(x + w));
        const py1 = Math.min(dstH, Math.ceil(y + h));
        if (!(px0 < px1) || !(py0 < py1)) return;
        if (a >= 1) {
          for (let yy = py0; yy < py1; yy++) data.fill(col, yy * dstW + px0, yy * dstW + px1);
          return;
        }
        const cr = col & 255, cg = (col >>> 8) & 255, cb = (col >>> 16) & 255;
        for (let yy = py0; yy < py1; yy++) {
          const row = yy * dstW;
          for (let xx = px0; xx < px1; xx++) {
            const i = row + xx;
            const dc = data[i];
            const dr = dc & 255, dg = (dc >>> 8) & 255, db = (dc >>> 16) & 255;
            data[i] = (0xff000000 | (((db + (cb - db) * a) & 255) << 16) | (((dg + (cg - dg) * a) & 255) << 8) | ((dr + (cr - dr) * a) & 255)) >>> 0;
          }
        }
        return;
      }
      const x0 = x < 0 ? x + Math.floor(-x) : x;
      const y0 = y < 0 ? y + Math.floor(-y) : y;
      const xLim = Math.min(x + w, dstW);
      const yLim = Math.min(y + h, dstH);
      if (!(x0 < xLim) || !(y0 < yLim)) return;
      if (a >= 1) {
        for (let yy = y0; yy < yLim; yy++) {
          const row = (yy | 0) * dstW;
          for (let xx = x0; xx < xLim; xx++) data[row + (xx | 0)] = col;
        }
        return;
      }
      const cr = col & 255, cg = (col >>> 8) & 255, cb = (col >>> 16) & 255;
      for (let yy = y0; yy < yLim; yy++) {
        const row = (yy | 0) * dstW;
        for (let xx = x0; xx < xLim; xx++) {
          const i = row + (xx | 0);
          const dc = data[i];
          const dr = dc & 255, dg = (dc >>> 8) & 255, db = (dc >>> 16) & 255;
          data[i] = (0xff000000 | (((db + (cb - db) * a) & 255) << 16) | (((dg + (cg - dg) * a) & 255) << 8) | ((dr + (cr - dr) * a) & 255)) >>> 0;
        }
      }
    }
    rect(x, y, w, h, c) {
      this.fill(x, y, w, 1, c); this.fill(x, y + h - 1, w, 1, c);
      this.fill(x, y, 1, h, c); this.fill(x + w - 1, y, 1, h, c);
    }
    hline(x, y, w, c) { this.fill(x, y, w, 1, c); }
    vline(x, y, h, c) { this.fill(x, y, 1, h, c); }
    line(x0, y0, x1, y1, c) {
      x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
      const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (;;) {
        this.px(x0, y0, c);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }
    ellipse(cx, cy, rx, ry, c) {
      if (!(rx > 0) || !(ry > 0)) return;
      const y0 = Math.max(0, Math.floor(cy - ry));
      const y1 = Math.min(this.h - 1, Math.ceil(cy + ry));
      const minBx = Math.max(0, Math.floor(cx - rx));
      const maxBx = Math.min(this.w - 1, Math.ceil(cx + rx));
      if (!(y0 <= y1) || !(minBx <= maxBx)) return;
      const col = hex(c);
      const data = this.data, w = this.w;
      for (let y = y0; y <= y1; y++) {
        const ny = (y + 0.5 - cy) / ry;
        const ny2 = ny * ny;
        if (ny2 > 1) continue;
        const dx = rx * Math.sqrt(1 - ny2);
        const x0 = Math.max(minBx, Math.floor(cx - 0.5 - dx));
        const x1 = Math.min(maxBx, Math.ceil(cx - 0.5 + dx));
        const row = y * w;
        for (let x = x0; x <= x1; x++) {
          const nx = (x + 0.5 - cx) / rx;
          if (nx * nx + ny2 <= 1) data[row + x] = col;
        }
      }
    }
    ellipseA(cx, cy, rx, ry, c, a) {
      if (!(a > 0) || !(rx > 0) || !(ry > 0)) return;
      if (a >= 1) { this.ellipse(cx, cy, rx, ry, c); return; }
      const y0 = Math.max(0, Math.floor(cy - ry));
      const y1 = Math.min(this.h - 1, Math.ceil(cy + ry));
      const minBx = Math.max(0, Math.floor(cx - rx));
      const maxBx = Math.min(this.w - 1, Math.ceil(cx + rx));
      if (!(y0 <= y1) || !(minBx <= maxBx)) return;
      const col = hex(c);
      const cr = col & 255, cg = (col >>> 8) & 255, cb = (col >>> 16) & 255;
      const data = this.data, w = this.w;
      for (let y = y0; y <= y1; y++) {
        const ny = (y + 0.5 - cy) / ry;
        const ny2 = ny * ny;
        if (ny2 > 1) continue;
        const dx = rx * Math.sqrt(1 - ny2);
        const x0 = Math.max(minBx, Math.floor(cx - 0.5 - dx));
        const x1 = Math.min(maxBx, Math.ceil(cx - 0.5 + dx));
        const row = y * w;
        for (let x = x0; x <= x1; x++) {
          const nx = (x + 0.5 - cx) / rx;
          if (nx * nx + ny2 <= 1) {
            const i = row + x;
            const dc = data[i];
            const dr = dc & 255, dg = (dc >>> 8) & 255, db = (dc >>> 16) & 255;
            data[i] = (0xff000000 | (((db + (cb - db) * a) & 255) << 16) | (((dg + (cg - dg) * a) & 255) << 8) | ((dr + (cr - dr) * a) & 255)) >>> 0;
          }
        }
      }
    }
    // Copy src onto this surface. Transparent source pixels (alpha 0) are skipped.
    // opts: flip (mirror x), sx, sy, sw, sh (source rect), alpha (0..1), tint (colour), tintA, silhouette (colour)
    blit(src, dx, dy, opts) {
      const sx0 = opts ? (opts.sx | 0) : 0;
      const sy0 = opts ? (opts.sy | 0) : 0;
      const sw = opts && opts.sw !== undefined ? opts.sw : src.w - sx0;
      const sh = opts && opts.sh !== undefined ? opts.sh : src.h - sy0;
      dx = Math.round(dx); dy = Math.round(dy);
      const yLimit = opts && opts.clipY !== undefined && opts.clipY < this.h ? opts.clipY : this.h;
      const yStart = dy < 0 ? -dy : 0;
      const yEnd = Math.min(sh, yLimit - dy);
      const xStart = dx < 0 ? -dx : 0;
      const xEnd = Math.min(sw, this.w - dx);
      if (!(xStart < xEnd) || !(yStart < yEnd)) return;
      const alpha = opts && opts.alpha !== undefined ? opts.alpha : 1;
      const tintA = (opts && opts.tintA) || 0;
      const sil = opts && opts.silhouette !== undefined ? hex(opts.silhouette) : 0;
      const flip = !!(opts && opts.flip);
      const srcData = src.data, dstData = this.data;
      const srcW = src.w, dstW = this.w;
      if (!flip && !sil && !tintA && alpha >= 1) {
        for (let y = yStart; y < yEnd; y++) {
          const srcRow = (sy0 + y) * srcW + sx0;
          const dstRow = (dy + y) * dstW + dx;
          for (let x = xStart; x < xEnd; x++) {
            const c = srcData[srcRow + x];
            if ((c >>> 24) !== 0) dstData[dstRow + x] = c;
          }
        }
        return;
      }
      const tint = opts && opts.tint !== undefined ? hex(opts.tint) : 0;
      const tr = tint & 255, tg = (tint >>> 8) & 255, tb = (tint >>> 16) & 255;
      const flipBase = sx0 + sw - 1;
      const opaque = alpha >= 1;
      for (let y = yStart; y < yEnd; y++) {
        const srcRow = (sy0 + y) * srcW;
        const dstRow = (dy + y) * dstW + dx;
        for (let x = xStart; x < xEnd; x++) {
          let c = srcData[srcRow + (flip ? flipBase - x : sx0 + x)];
          if ((c >>> 24) === 0) continue;
          if (sil) {
            c = sil;
          } else if (tintA) {
            const cr = c & 255, cg = (c >>> 8) & 255, cb = (c >>> 16) & 255;
            c = (0xff000000 | (((cb + (tb - cb) * tintA) & 255) << 16) | (((cg + (tg - cg) * tintA) & 255) << 8) | ((cr + (tr - cr) * tintA) & 255)) >>> 0;
          }
          const i = dstRow + x;
          if (opaque) {
            dstData[i] = c;
          } else {
            const dc = dstData[i];
            const dr = dc & 255, dg = (dc >>> 8) & 255, db = (dc >>> 16) & 255;
            const cr = c & 255, cg = (c >>> 8) & 255, cb = (c >>> 16) & 255;
            dstData[i] = (0xff000000 | (((db + (cb - db) * alpha) & 255) << 16) | (((dg + (cg - dg) * alpha) & 255) << 8) | ((dr + (cr - dr) * alpha) & 255)) >>> 0;
          }
        }
      }
    }
    // Nearest-neighbour scaled blit (used by battle intros, evolution and the title logo)
    blitScaled(src, dx, dy, scale, opts) {
      if (!(scale > 0) || src.w <= 0 || src.h <= 0) return;
      const w = Math.round(src.w * scale), h = Math.round(src.h * scale);
      if (w <= 0 || h <= 0) return;
      dx = Math.round(dx); dy = Math.round(dy);
      const yStart = dy < 0 ? -dy : 0;
      const yEnd = Math.min(h, this.h - dy);
      const xStart = dx < 0 ? -dx : 0;
      const xEnd = Math.min(w, this.w - dx);
      if (!(xStart < xEnd) || !(yStart < yEnd)) return;
      const spanW = xEnd - xStart;
      if (spanW > blitXMap.length) blitXMap = new Uint32Array(spanW);
      const xMap = blitXMap;
      const srcW = src.w, maxSx = srcW - 1, maxSy = src.h - 1;
      const flip = !!(opts && opts.flip);
      for (let i = 0; i < spanW; i++) {
        let sx = ((xStart + i) / scale) | 0;
        if (sx > maxSx) sx = maxSx;
        xMap[i] = flip ? maxSx - sx : sx;
      }
      const srcData = src.data, dstData = this.data, dstW = this.w;
      const hasSil = !!(opts && opts.silhouette !== undefined);
      if (hasSil) {
        const sil = hex(opts.silhouette);
        for (let y = yStart; y < yEnd; y++) {
          let sy = (y / scale) | 0;
          if (sy > maxSy) sy = maxSy;
          const srcRow = sy * srcW;
          const dstRow = (dy + y) * dstW + dx + xStart;
          for (let i = 0; i < spanW; i++) {
            if ((srcData[srcRow + xMap[i]] >>> 24) !== 0) dstData[dstRow + i] = sil;
          }
        }
        return;
      }
      const tintA = (opts && opts.tintA) || 0;
      if (tintA) {
        const tint = opts.tint !== undefined ? hex(opts.tint) : 0;
        const tr = tint & 255, tg = (tint >>> 8) & 255, tb = (tint >>> 16) & 255;
        for (let y = yStart; y < yEnd; y++) {
          let sy = (y / scale) | 0;
          if (sy > maxSy) sy = maxSy;
          const srcRow = sy * srcW;
          const dstRow = (dy + y) * dstW + dx + xStart;
          for (let i = 0; i < spanW; i++) {
            const c = srcData[srcRow + xMap[i]];
            if ((c >>> 24) === 0) continue;
            const cr = c & 255, cg = (c >>> 8) & 255, cb = (c >>> 16) & 255;
            dstData[dstRow + i] = (0xff000000 | (((cb + (tb - cb) * tintA) & 255) << 16) | (((cg + (tg - cg) * tintA) & 255) << 8) | ((cr + (tr - cr) * tintA) & 255)) >>> 0;
          }
        }
        return;
      }
      for (let y = yStart; y < yEnd; y++) {
        let sy = (y / scale) | 0;
        if (sy > maxSy) sy = maxSy;
        const srcRow = sy * srcW;
        const dstRow = (dy + y) * dstW + dx + xStart;
        for (let i = 0; i < spanW; i++) {
          const c = srcData[srcRow + xMap[i]];
          if ((c >>> 24) !== 0) dstData[dstRow + i] = c;
        }
      }
    }
    copy() { const s = new Surface(this.w, this.h); s.data.set(this.data); return s; }
  }

  // Outline every opaque region of a sprite with colour c (1px, 4-connected)
  function outline(s, c) {
    c = hex(c);
    const out = s.copy();
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      if (s.data[y * s.w + x] >>> 24) continue;
      if ((s.get(x + 1, y) >>> 24) || (s.get(x - 1, y) >>> 24) || (s.get(x, y + 1) >>> 24) || (s.get(x, y - 1) >>> 24)) out.data[y * s.w + x] = c;
    }
    return out;
  }

  // A soft, flattened drop shadow ellipse (for characters and props)
  function shadow(surf, cx, cy, rx, ry, a) {
    surf.ellipseA(cx, cy, rx, ry, '#1a1430', a === undefined ? 0.28 : a);
  }

  CD.gfx = { W, H, rgb, hex, mix, shade, bayer, hash2, Surface, outline, shadow, R, G: Gc, B, A };
  CD.gfx.screen = new Surface(W, H);
})(typeof window !== 'undefined' ? (window.CD = window.CD || {}) : (globalThis.CD = globalThis.CD || {}));
