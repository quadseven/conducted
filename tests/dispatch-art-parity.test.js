// Runaway Junction: parity and determinism tests for js/dispatch/art.js
// buildBackground (grass, track, tree, pond, and edge cases).
// Run with: node tests/dispatch-art-parity.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

const L = require('../js/dispatch/logic.js');
const A = require('../js/dispatch/art.js');

const { T, P, buildBackground, tone } = A;

// Independent reference implementations of the procedural noise, dithering,
// and track-distance formulas used to verify rendered pixels directly.
function refHash(x, y, s) {
    let h = (x * 374761393 + y * 668265263 + (s || 0) * 2246822519) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function refVnoise(x, y, cell, s) {
    const gx = Math.floor(x / cell);
    const gy = Math.floor(y / cell);
    const fx = x / cell - gx;
    const fy = y / cell - gy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = refHash(gx, gy, s);
    const b = refHash(gx + 1, gy, s);
    const c = refHash(gx, gy + 1, s);
    const d = refHash(gx + 1, gy + 1, s);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

const REF_BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function refDither(x, y) {
    return (REF_BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
}

function refPick(pal, v, x, y) {
    const f = Math.max(0, Math.min(0.999, v)) * (pal.length - 1);
    const i = Math.floor(f);
    return pal[Math.min(pal.length - 1, i + (f - i > refDither(x, y) ? 1 : 0))];
}

function refRouteMetric(a, b, fx, fy) {
    if (b < 0 || b === L.opp(a)) {
        const vertical = a === 0 || a === 2;
        const across = vertical ? Math.abs(fx - 8) : Math.abs(fy - 8);
        const along = vertical ? fy : fx;
        if (b < 0) {
            const fromSide = a === 0 ? fy : a === 2 ? 16 - fy : a === 3 ? fx : 16 - fx;
            if (fromSide > 10) return null;
        }
        return { across, along };
    }
    const kx = 8 + 8 * (L.DX[a] + L.DX[b]);
    const ky = 8 + 8 * (L.DY[a] + L.DY[b]);
    const r = Math.hypot(fx - kx, fy - ky);
    if (r > 16) return null;
    const ang = Math.atan2(fy - ky, fx - kx);
    return { across: Math.abs(r - 8), along: ang * 8 };
}

function blockTiles(width, height, except) {
    const signals = [];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (except && except(x, y)) continue;
            signals.push({ x, y, faces: L.E });
        }
    }
    return [{ id: 'BLK', tiles: [], signals }];
}

test('buildBackground is deterministic, properly sized, and has expected terrain coverage and pond integrity', () => {
    const layout = L.buildLayout(L.YARD);
    const bg1 = buildBackground(layout, 5);
    const bg2 = buildBackground(layout, 5);

    assert.equal(bg1.surface.w, layout.width * T);
    assert.equal(bg1.surface.h, layout.height * T);
    assert.equal(bg1.surface.data.length, layout.width * T * layout.height * T);
    assert.deepEqual(bg1.surface.data, bg2.surface.data);
    assert.deepEqual(bg1.deco, bg2.deco);

    // Verify non-zero coverage of grass, track (rails & sleepers), and tree canopy/outline pixels.
    const grassSet = new Set([...P.grass, P.tuft, ...P.flowers]);
    const railSet = new Set([P.railHi, P.rail, P.railDark, P.railDimHi, P.railDim]);
    const sleeperSet = new Set(P.sleeper);
    const leafInteriorSet = new Set(P.leaf.slice(1));
    let grassCount = 0, railCount = 0, sleeperCount = 0, leafOutlineCount = 0, leafInteriorCount = 0;
    for (let i = 0; i < bg1.surface.data.length; i++) {
        const c = bg1.surface.data[i];
        if (grassSet.has(c)) grassCount++;
        if (railSet.has(c)) railCount++;
        if (sleeperSet.has(c)) sleeperCount++;
        if (c === P.leaf[0]) leafOutlineCount++;
        if (leafInteriorSet.has(c)) leafInteriorCount++;
    }
    assert.ok(grassCount > 10000, `expected substantial grass coverage, got ${grassCount}`);
    assert.ok(railCount > 1000, `expected non-zero rail coverage, got ${railCount}`);
    assert.ok(sleeperCount > 1000, `expected non-zero sleeper coverage, got ${sleeperCount}`);
    assert.ok(leafOutlineCount > 200, `expected non-zero tree outline coverage, got ${leafOutlineCount}`);
    assert.ok(leafInteriorCount > 1000, `expected non-zero tree canopy coverage, got ${leafInteriorCount}`);

    // Verify deco.pond integrity.
    assert.ok(Array.isArray(bg1.deco.pond) && bg1.deco.pond.length > 200);
    for (const cell of bg1.deco.pond) {
        assert.ok(Number.isInteger(cell.x) && cell.x >= 0 && cell.x < bg1.surface.w);
        assert.ok(Number.isInteger(cell.y) && cell.y >= 0 && cell.y < bg1.surface.h);
        assert.ok(Number.isFinite(cell.depth) && cell.depth >= 0 && cell.depth <= 1.5);
    }
});

test('grass dithering matches independently derived vnoise, Bayer dither, tuft, and flower formulas', () => {
    // 3x3 layout (48x48 pixels) with all tiles blocked from scenery so only grass is painted.
    const layout = L.buildLayout({
        name: 'Grass Only',
        width: 3,
        height: 3,
        lines: [],
        gates: blockTiles(3, 3)
    });
    const { surface } = buildBackground(layout, 5);
    assert.equal(surface.w, 48);
    assert.equal(surface.h, 48);

    let tuftCount = 0, highlightCount = 0;
    for (let y = 0; y < 48; y++) {
        for (let x = 0; x < 48; x++) {
            const v = refVnoise(x, y, 11, 1) * 0.65 + refVnoise(x, y, 4, 2) * 0.35;
            let expected = refPick(P.grass, v * 1.1 - 0.05, x, y);
            const n = refHash(x, y, 3);
            if (n > 0.965) {
                expected = P.tuft;
                tuftCount++;
            } else if (n > 0.93 && refHash(x, y - 1, 3) < 0.5) {
                expected = tone(expected, 0.12);
                highlightCount++;
            }
            if (n < 0.004) expected = P.flowers[Math.floor(refHash(x, y, 9) * 4)];
            assert.equal(surface.get(x, y), expected, `grass pixel mismatch at (${x}, ${y})`);
        }
    }
    assert.ok(tuftCount > 0, 'expected tuft pixels in 48x48 grass sample');
    assert.ok(highlightCount > 0, 'expected highlighted grass pixels in 48x48 grass sample');
});

test('straight track, curved track, and buffer-stop stub pixels match independently derived routeMetric formulas', () => {
    // 3x3 layout with a stub at (0,1), straight horizontal track at (1,1),
    // curve W->S at (2,1), and stub at (2,2). Block all other tiles from scenery.
    const layout = L.buildLayout({
        name: 'Track Shapes',
        width: 3,
        height: 3,
        lines: [[[0, 1], [2, 1], [2, 2]]],
        gates: blockTiles(3, 3)
    });
    assert.equal(layout.tiles.get('0,1').kind, 'end');
    assert.equal(layout.tiles.get('1,1').kind, 'track');
    assert.equal(layout.tiles.get('2,1').kind, 'curve');
    assert.equal(layout.tiles.get('2,2').kind, 'end');

    const { surface } = buildBackground(layout, 5);

    // 1. Straight horizontal track at tile (1, 1), pixel origin (16, 16).
    // Route is a=1 (E), b=3 (W) -> across = |fy - 8|, along = fx.
    for (let py = 0; py < T; py++) {
        for (let px = 0; px < T; px++) {
            const m = refRouteMetric(1, 3, px + 0.5, py + 0.5);
            const X = 16 + px, Y = 16 + py;
            if (m.across >= 2.4 && m.across < 4.1) {
                const expectedRail = m.across < 3.1 ? P.railHi : m.across > 3.7 ? P.railDark : P.rail;
                assert.equal(surface.get(X, Y), expectedRail, `straight rail mismatch at (${X}, ${Y})`);
            } else if (m.across < 2.4) {
                const ph = ((m.along % 4) + 4) % 4;
                if (ph > 0.6 && ph < 2.6) {
                    const edge = ph < 1.2 ? 2 : ph > 2.1 ? 0 : 1;
                    assert.equal(surface.get(X, Y), P.sleeper[edge], `straight sleeper mismatch at (${X}, ${Y})`);
                } else {
                    const n = refHash(X, Y, 7);
                    assert.equal(surface.get(X, Y), refPick(P.gravel, 0.25 + n * 0.7 - m.across * 0.05, X, Y), `straight gravel mismatch at (${X}, ${Y})`);
                }
            }
        }
    }

    // 2. Curved track at tile (2, 1), pixel origin (32, 16), connecting S (2) and W (3).
    let curveRailPixels = 0, curveSleeperPixels = 0;
    for (let py = 0; py < T; py++) {
        for (let px = 0; px < T; px++) {
            const m = refRouteMetric(2, 3, px + 0.5, py + 0.5);
            if (!m) continue;
            const X = 32 + px, Y = 16 + py;
            if (m.across >= 2.4 && m.across < 4.1) {
                const expectedRail = m.across < 3.1 ? P.railHi : m.across > 3.7 ? P.railDark : P.rail;
                assert.equal(surface.get(X, Y), expectedRail, `curve rail mismatch at (${X}, ${Y})`);
                curveRailPixels++;
            } else if (m.across < 2.4) {
                const ph = ((m.along % 4) + 4) % 4;
                if (ph > 0.6 && ph < 2.6) {
                    const edge = ph < 1.2 ? 2 : ph > 2.1 ? 0 : 1;
                    assert.equal(surface.get(X, Y), P.sleeper[edge], `curve sleeper mismatch at (${X}, ${Y})`);
                    curveSleeperPixels++;
                }
            }
        }
    }
    assert.ok(curveRailPixels > 20, `expected curved rail pixels, got ${curveRailPixels}`);
    assert.ok(curveSleeperPixels > 10, `expected curved sleeper pixels, got ${curveSleeperPixels}`);

    // 3. Buffer-stop stub at tile (0, 1), pixel origin (0, 16), connecting E (1), b = -1.
    // Buffer beam sits at cx = 8, cy = 24 (horizontal track -> vertical beam at x in [7..9], y in [19..29]).
    for (let i = -5; i <= 5; i++) {
        const stripe = ((i + 6) >> 1) & 1;
        const expectedFront = stripe ? P.red : P.cream;
        assert.equal(surface.get(7, 24 + i), expectedFront, `buffer front stripe mismatch at i=${i}`);
        assert.equal(surface.get(8, 24 + i), expectedFront, `buffer center stripe mismatch at i=${i}`);
        assert.equal(surface.get(9, 24 + i), P.outline, `buffer outline mismatch at i=${i}`);
    }
    // Pixels past the stub cutoff (fromSide = 16 - fx > 10 => px <= 5) remain unpainted grass.
    const gx = 2, gy = 24;
    const gv = refVnoise(gx, gy, 11, 1) * 0.65 + refVnoise(gx, gy, 4, 2) * 0.35;
    let expectedGrass = refPick(P.grass, gv * 1.1 - 0.05, gx, gy);
    const gn = refHash(gx, gy, 3);
    if (gn > 0.965) expectedGrass = P.tuft;
    else if (gn > 0.93 && refHash(gx, gy - 1, 3) < 0.5) expectedGrass = tone(expectedGrass, 0.12);
    if (gn < 0.004) expectedGrass = P.flowers[Math.floor(refHash(gx, gy, 9) * 4)];
    assert.equal(surface.get(gx, gy), expectedGrass, 'pixel past buffer stub cutoff should remain grass');
});

test('tree canopy shading and outline pixels match independently derived blob geometry', () => {
    // 3x3 layout where only center tile (1, 1) is unblocked so a single tree spawns there.
    const layout = L.buildLayout({
        name: 'Single Tree',
        width: 3,
        height: 3,
        lines: [],
        gates: blockTiles(3, 3, (x, y) => x === 1 && y === 1)
    });

    // Find a seed whose first roll falls in [0.14, 0.62) to spawn a full-size tree at (1, 1).
    let treeSeed = 1;
    for (let s = 1; s < 100; s++) {
        const roll = L.rng(s)();
        if (roll >= 0.14 && roll < 0.62) { treeSeed = s; break; }
    }
    const { surface } = buildBackground(layout, treeSeed);

    // Independently reconstruct the tree parameters from L.rng(treeSeed).
    const r = L.rng(treeSeed);
    r(); // roll
    const cx = 1 * T + 8 + (r() - 0.5) * 4;
    const cy = 1 * T + 8 + (r() - 0.5) * 4;
    const size = 5 + r() * 2;
    const pseed = 1 * 97 + 1 * 13;

    const blobs = [{ x: cx, y: cy, r: size }];
    const k = 2 + Math.floor(refHash(pseed, 1, 11) * 3);
    for (let i = 0; i < k; i++) {
        const a = refHash(pseed, i, 12) * Math.PI * 2;
        blobs.push({
            x: cx + Math.cos(a) * size * 0.55,
            y: cy + Math.sin(a) * size * 0.5,
            r: size * (0.5 + refHash(pseed, i, 13) * 0.25)
        });
    }
    const inside = (x, y) => {
        let best = null, bd = 1e9;
        for (const b of blobs) {
            const d = Math.hypot(x + 0.5 - b.x, y + 0.5 - b.y) / b.r;
            if (d <= 1 && d - (b.r / size) * 0.2 < bd) {
                bd = d - (b.r / size) * 0.2;
                best = b;
            }
        }
        return best;
    };

    const x0 = Math.floor(cx - size * 1.7), x1 = Math.ceil(cx + size * 1.7);
    const y0 = Math.floor(cy - size * 1.7), y1 = Math.ceil(cy + size * 1.7);
    let outlineCount = 0, interiorCount = 0;
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const b = inside(x, y);
            if (!b) continue;
            const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
            if (edge) {
                assert.equal(surface.get(x, y), P.leaf[0], `tree outline mismatch at (${x}, ${y})`);
                outlineCount++;
            } else {
                const nx = (x + 0.5 - b.x) / b.r;
                const ny = (y + 0.5 - b.y) / b.r;
                const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
                let light = 0.5 + 0.45 * (-0.55 * nx - 0.65 * ny + 0.5 * nz) - 0.1;
                light += (refHash(x, y, pseed) - 0.5) * 0.25;
                assert.equal(surface.get(x, y), refPick(P.leaf, light, x, y), `tree canopy mismatch at (${x}, ${y})`);
                interiorCount++;
            }
        }
    }
    assert.ok(outlineCount > 15, `expected tree outline pixels, got ${outlineCount}`);
    assert.ok(interiorCount > 40, `expected tree interior pixels, got ${interiorCount}`);
});

test('edge cases: empty layout, tiny clipped border tree, and multiple seeds', () => {
    // 1. Empty 0x0 layout does not throw and returns an empty surface.
    const emptyLayout = L.buildLayout({ name: 'Empty', width: 0, height: 0, lines: [] });
    const emptyBg = buildBackground(emptyLayout, 5);
    assert.equal(emptyBg.surface.w, 0);
    assert.equal(emptyBg.surface.h, 0);
    assert.equal(emptyBg.surface.data.length, 0);

    // 2. Tiny 1x1 layout where a tree at (0, 0) clips past surface edges (negative x/y and >= 16).
    let borderTreeSeed = 1;
    for (let s = 1; s < 100; s++) {
        const roll = L.rng(s)();
        if (roll >= 0.14 && roll < 0.62) { borderTreeSeed = s; break; }
    }
    const tinyLayout = L.buildLayout({ name: 'Tiny', width: 1, height: 1, lines: [] });
    const tinyBg = buildBackground(tinyLayout, borderTreeSeed);
    assert.equal(tinyBg.surface.w, 16);
    assert.equal(tinyBg.surface.h, 16);
    assert.ok(tinyBg.surface.data.includes(P.leaf[0]), 'clipped border tree should still paint in-bounds outline pixels');

    // 3. Multiple seeds produce distinct scenery while preserving determinism and identical deco.pond.
    const yard = L.buildLayout(L.YARD);
    const bg1 = buildBackground(yard, 1);
    const bg5 = buildBackground(yard, 5);
    const bg42 = buildBackground(yard, 42);
    assert.deepEqual(bg1.deco.pond, bg5.deco.pond);
    assert.deepEqual(bg5.deco.pond, bg42.deco.pond);
    assert.notDeepEqual(bg1.surface.data, bg5.surface.data);
    assert.notDeepEqual(bg5.surface.data, bg42.surface.data);
    assert.deepEqual(bg42.surface.data, buildBackground(yard, 42).surface.data);
});
