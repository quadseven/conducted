// Sprite atlas rendering pipeline (#154): overworld tiles, characters and
// battle trains are baked once into shared atlas pages, then blitted at whole
// pixel positions with integer scaling so nothing jitters or blurs.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Recording 2D context: every call lands in `ops` so a test can compare what
// two paint passes produced, or inspect where a blit landed.
const OP_SEP = Symbol('op');

function sameOps(actual, expected) {
    if (actual.length !== expected.length) return false;
    for (let i = 0; i < actual.length; i++) {
        const a = actual[i];
        const b = expected[i];
        if (a !== b && !(Number.isNaN(a) && Number.isNaN(b))) return false;
    }
    return true;
}

class RecordingContext {
    constructor(canvas, options = {}) {
        this.canvas = canvas;
        this.ops = [];
        this.flat = Boolean(options.flat);
        this.reset();
    }

    reset() {
        this.ops.length = 0;
        this.imageSmoothingEnabled = true;
        this.fillStyle = '#000';
        this.strokeStyle = '#000';
        this.lineWidth = 1;
        this.font = '';
        this.textAlign = 'left';
        this.textBaseline = 'alphabetic';
        this.lineCap = 'butt';
        this.lineJoin = 'miter';
        this.shadowColor = '';
        this.shadowBlur = 0;
        this.globalAlpha = 1;
    }

    measureText(text) {
        return { width: String(text).length * 8 };
    }

    getImageData(x, y, w, h) {
        return { data: new Uint8ClampedArray(w * h * 4).fill(100) };
    }

    putImageData(image, x, y) {
        const sample = Array.from(image.data.slice(0, 8));
        if (this.flat) {
            this.ops.push(OP_SEP, 'putImageData', ...sample, x, y);
        } else {
            this.ops.push(['putImageData', sample, x, y]);
        }
    }

    _push0(name) {
        if (this.flat) {
            this.ops.push(OP_SEP, name, this.fillStyle, this.strokeStyle);
        } else {
            this.ops.push([name, this.fillStyle, this.strokeStyle]);
        }
    }

    _push1(name, a) {
        if (this.flat) {
            this.ops.push(OP_SEP, name, this.fillStyle, this.strokeStyle, a);
        } else {
            this.ops.push([name, this.fillStyle, this.strokeStyle, a]);
        }
    }

    _push2(name, a, b) {
        if (this.flat) {
            this.ops.push(OP_SEP, name, this.fillStyle, this.strokeStyle, a, b);
        } else {
            this.ops.push([name, this.fillStyle, this.strokeStyle, a, b]);
        }
    }

    _push4(name, a, b, c, d) {
        if (this.flat) {
            this.ops.push(OP_SEP, name, this.fillStyle, this.strokeStyle, a, b, c, d);
        } else {
            this.ops.push([name, this.fillStyle, this.strokeStyle, a, b, c, d]);
        }
    }

    _pushMany(name, args) {
        const n = args.length;
        if (this.flat) {
            const ops = this.ops;
            ops.push(OP_SEP, name, this.fillStyle, this.strokeStyle);
            for (let i = 0; i < n; i++) {
                const a = args[i];
                ops.push(a && a.ops ? 'canvas' : a);
            }
        } else {
            const entry = new Array(n + 3);
            entry[0] = name;
            entry[1] = this.fillStyle;
            entry[2] = this.strokeStyle;
            for (let i = 0; i < n; i++) {
                const a = args[i];
                entry[i + 3] = a && a.ops ? 'canvas' : a;
            }
            this.ops.push(entry);
        }
    }

    save() { this._push0('save'); }
    restore() { this._push0('restore'); }
    beginPath() { this._push0('beginPath'); }
    closePath() { this._push0('closePath'); }
    clip(a) { arguments.length === 0 ? this._push0('clip') : this._push1('clip', a); }
    fill(a) { arguments.length === 0 ? this._push0('fill') : this._push1('fill', a); }
    stroke(a) { arguments.length === 0 ? this._push0('stroke') : this._push1('stroke', a); }
    translate(x, y) { this._push2('translate', x, y); }
    scale(x, y) { this._push2('scale', x, y); }
    moveTo(x, y) { this._push2('moveTo', x, y); }
    lineTo(x, y) { this._push2('lineTo', x, y); }
    rect(x, y, w, h) { this._push4('rect', x, y, w, h); }
    fillRect(x, y, w, h) { this._push4('fillRect', x, y, w, h); }
    strokeRect(x, y, w, h) { this._push4('strokeRect', x, y, w, h); }
    clearRect(x, y, w, h) { this._push4('clearRect', x, y, w, h); }
    fillText() { this._pushMany('fillText', arguments); }
    arc() { this._pushMany('arc', arguments); }
    arcTo() { this._pushMany('arcTo', arguments); }
    ellipse() { this._pushMany('ellipse', arguments); }
    drawImage() { this._pushMany('drawImage', arguments); }
}

function recordingContext(canvas, options) {
    return new RecordingContext(canvas, options);
}

function fakeCanvas(width = 300, height = 150, options) {
    const canvas = { width, height };
    canvas.ctx = recordingContext(canvas, options);
    canvas.getContext = () => canvas.ctx;
    canvas.ops = canvas.ctx.ops;
    return canvas;
}

const sandbox = {
    console, Math, Date, Object, Array, String, Number, Boolean, Set, Map, JSON, Uint8ClampedArray,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, clear() {} },
    window: { addEventListener() {}, removeEventListener() {}, innerWidth: 1024, innerHeight: 768 },
    document: { getElementById: () => null, querySelectorAll: () => [], createElement: () => fakeCanvas() },
    navigator: { userAgent: 'Node' },
    Image: class { constructor() { this.src = ''; } },
    module: { exports: {} }
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

for (const file of ['js/constants.js', 'js/utils.js', 'js/types.js', 'js/train-data.js', 'js/trainData.js',
    'js/npcData.js', 'js/maps.js', 'js/story.js', 'js/items.js', 'js/sprite-atlas.js', 'js/moves.js',
    'js/train.js', 'js/battle.js', 'js/map.js', 'js/ui.js', 'js/world-maps.js', 'js/graphics.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), sandbox, { filename: file });
}

const SpriteAtlas = vm.runInContext('SpriteAtlas', sandbox);
const spriteAtlas = vm.runInContext('spriteAtlas', sandbox);
const WorldArt = vm.runInContext('WorldArt', sandbox);
const WORLD_MAPS = vm.runInContext('WORLD_MAPS', sandbox);
const Battle = vm.runInContext('Battle', sandbox);
const Train = vm.runInContext('Train', sandbox);
const UI = vm.runInContext('UI', sandbox);

const blits = ctx => ctx.ops.filter(op => op[0] === 'drawImage');
const TILE = 48;

function test(name, fn) {
    fn();
    console.log(`ok - ${name}`);
}

test('atlas bakes a frame once and reuses it', () => {
    const atlas = new SpriteAtlas({ createCanvas: (w, h) => fakeCanvas(w, h), pageSize: 64 });
    let paints = 0;
    const paint = (ctx, ox, oy) => { paints++; ctx.fillRect(ox, oy, 4, 4); };
    const screen = fakeCanvas();
    atlas.draw(screen.ctx, 'dot', 4, 4, paint, 10, 10);
    atlas.draw(screen.ctx, 'dot', 4, 4, paint, 20, 10);
    assert.equal(paints, 1, 'second draw reuses the baked frame');
    assert.equal(atlas.size, 1);
    assert.equal(blits(screen.ctx).length, 2);
});

test('atlas packs frames into non-overlapping slots across pages', () => {
    const atlas = new SpriteAtlas({ createCanvas: (w, h) => fakeCanvas(w, h), pageSize: 64 });
    const frames = [];
    for (let i = 0; i < 12; i++) frames.push(atlas.frame(`f${i}`, 20, 20, () => {}));
    for (let a = 0; a < frames.length; a++) {
        const fa = frames[a];
        assert.ok(fa.x + fa.w <= 64 && fa.y + fa.h <= 64, 'frame fits inside its page');
        for (let b = a + 1; b < frames.length; b++) {
            const fb = frames[b];
            const overlap = fa.canvas === fb.canvas && fa.x < fb.x + fb.w && fb.x < fa.x + fa.w &&
                fa.y < fb.y + fb.h && fb.y < fa.y + fa.h;
            assert.ok(!overlap, `frames ${a} and ${b} do not overlap`);
        }
    }
    assert.ok(atlas.pages.length > 1, 'a full page spills onto a new one');
    assert.throws(() => atlas.frame('huge', 65, 8, () => {}), /larger than an atlas page/);
});

test('atlas blits at whole pixels with integer nearest-neighbour scaling', () => {
    const atlas = new SpriteAtlas({ createCanvas: (w, h) => fakeCanvas(w, h) });
    const screen = fakeCanvas();
    atlas.draw(screen.ctx, 'sprite', 10, 8, () => {}, 12.6, 7.4, { scale: 3 });
    const [op] = blits(screen.ctx);
    const [dx, dy, dw, dh] = op.slice(-4);
    assert.deepEqual([dx, dy, dw, dh], [13, 7, 30, 24]);
    assert.equal(screen.ctx.imageSmoothingEnabled, true, 'caller smoothing state is restored');
});

test('crisp frames quantize alpha to fully opaque or fully clear', () => {
    const page = fakeCanvas(64, 64);
    const atlas = new SpriteAtlas({ createCanvas: () => page, pageSize: 64 });
    atlas.frame('crisp', 2, 1, () => {}, { crisp: true });
    const put = page.ops.find(op => op[0] === 'putImageData');
    assert.ok(put, 'crisp frame rewrites its pixels');
    assert.deepEqual(put[1], [100, 100, 100, 0, 100, 100, 100, 0], 'alpha below half becomes clear');
});

test('overworld materials each get distinct atlas art', () => {
    const map = WORLD_MAPS.Route1;
    const keys = new Set([1, 2, 3, 4, 6, 7, 12].map(tile => WorldArt.tileKey(tile, 5, 5, TILE, { map: WORLD_MAPS.City2 })));
    assert.equal(keys.size, 7, 'grass, tall grass, path, water, rail, tree and door are distinct');
    assert.ok(WorldArt.tileKey(0, 5, 5, TILE, { map: WORLD_MAPS.City2 }), 'buildings resolve to a key');
    assert.ok(map, 'Route1 exists');
});

test('RecordingContext.reset clears mutable style state and detects synthetic mismatches', () => {
    const canvas = fakeCanvas(300, 150, { flat: true });
    const ctx = canvas.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#123456';
    ctx.strokeStyle = '#abcdef';
    ctx.lineWidth = 4;
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'bevel';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 5;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(1, 2, 3, 4);
    assert.ok(canvas.ops.length > 0, 'draw call recorded before reset');

    ctx.reset();
    assert.equal(canvas.ops.length, 0, 'ops cleared on reset');
    assert.equal(ctx.imageSmoothingEnabled, true);
    assert.equal(ctx.fillStyle, '#000');
    assert.equal(ctx.strokeStyle, '#000');
    assert.equal(ctx.lineWidth, 1);
    assert.equal(ctx.font, '');
    assert.equal(ctx.textAlign, 'left');
    assert.equal(ctx.textBaseline, 'alphabetic');
    assert.equal(ctx.lineCap, 'butt');
    assert.equal(ctx.lineJoin, 'miter');
    assert.equal(ctx.shadowColor, '');
    assert.equal(ctx.shadowBlur, 0);
    assert.equal(ctx.globalAlpha, 1);

    ctx.fillStyle = '#336699';
    ctx.fillRect(0, 0, 16, 16);
    const baseline = canvas.ops.slice();

    ctx.reset();
    ctx.fillStyle = '#336699';
    ctx.fillRect(0, 0, 16, 16);
    assert.ok(sameOps(canvas.ops, baseline), 'identical draw sequence matches');

    ctx.reset();
    ctx.fillStyle = '#996633';
    ctx.fillRect(0, 0, 16, 16);
    assert.equal(sameOps(canvas.ops, baseline), false, 'style mismatch is detected');

    ctx.reset();
    ctx.fillStyle = '#336699';
    ctx.fillRect(0, 0, 16, 15);
    assert.equal(sameOps(canvas.ops, baseline), false, 'argument mismatch is detected');
});

test('every overworld cell sharing an atlas key paints identically', () => {
    const canvas = fakeCanvas(300, 150, { flat: true });
    for (const [id, map] of Object.entries(WORLD_MAPS)) {
        const seen = new Map();
        const waterCells = [];
        const sampleByTile = new Map();
        const verifyCell = (tile, x, y, clock) => {
            const options = { map, clock };
            const key = WorldArt.tileKey(tile, x, y, TILE, options);
            canvas.ctx.reset();
            WorldArt.paintWorldTile(canvas.ctx, tile, 0, 0, TILE, x, y, options);
            const expected = seen.get(key);
            if (expected !== undefined) {
                assert.ok(sameOps(canvas.ops, expected), `${id} (${x},${y}) matches its key ${key}`);
            } else {
                seen.set(key, canvas.ops.slice());
            }
            return key;
        };
        for (let y = 0; y < map.height; y++) {
            for (let x = 0; x < map.width; x++) {
                const tile = map.getTile ? map.getTile(x, y) : map.tiles[y][x];
                const key = verifyCell(tile, x, y, 0);
                if (key.includes(':drawWater:')) waterCells.push([tile, x, y]);
                else if (!sampleByTile.has(tile)) sampleByTile.set(tile, [tile, x, y]);
            }
        }
        for (const [tile, x, y] of waterCells) verifyCell(tile, x, y, 0.3);
        for (const [tile, x, y] of sampleByTile.values()) verifyCell(tile, x, y, 0.3);
        assert.ok(seen.size < map.width * map.height * 2, `${id} reuses atlas frames`);
    }
});

test('overworld tiles render through the shared atlas', () => {
    const screen = fakeCanvas();
    const before = spriteAtlas.size;
    WorldArt.drawWorldTile(screen.ctx, 1, 96, 48, TILE, 3, 4, { map: WORLD_MAPS.Route1, clock: 0 });
    assert.equal(blits(screen.ctx).length, 1, 'one blit per tile');
    assert.equal(screen.ops.filter(op => op[0] === 'fillRect').length, 0, 'no per-frame primitive painting');
    assert.ok(spriteAtlas.size >= before);
});

test('characters blit whole-pixel sprites so movement does not jitter', () => {
    const screen = fakeCanvas();
    const npc = { type: 'trainer', direction: 'left' };
    for (const sx of [100.2, 100.5, 100.8]) {
        WorldArt.drawWorldCharacter(screen.ctx, npc, sx, 50.4, TILE, { map: WORLD_MAPS.Route1, clock: 0 });
    }
    const shots = blits(screen.ctx);
    assert.equal(shots.length, 3);
    for (const op of shots) {
        const [dx, dy, dw, dh] = op.slice(-4);
        assert.ok(Number.isInteger(dx) && Number.isInteger(dy), 'blit lands on whole pixels');
        assert.deepEqual([dw, dh], [TILE, TILE]);
    }
    const walking = fakeCanvas();
    WorldArt.drawWorldCharacter(walking.ctx, { type: 'player', isPlayer: true }, 0, 0, TILE, { moving: true, clock: 0.2 });
    const standing = fakeCanvas();
    WorldArt.drawWorldCharacter(standing.ctx, { type: 'player', isPlayer: true }, 0, 0, TILE, { moving: false, clock: 0.2 });
    assert.notDeepEqual(blits(walking.ctx)[0].slice(4, 6), blits(standing.ctx)[0].slice(4, 6), 'walk frame is its own sprite');
});

test('battle trains blit crisp sprites at integer positions and scales', () => {
    const player = new Train(1, 10);
    const enemy = new Train(4, 8);
    const battle = new Battle(null, [player], [enemy], true);
    for (const t of [0.13, 0.71, 1.37]) {
        battle.animationTimer = t;
        const screen = fakeCanvas(768, 672);
        battle.drawEnemyTrain(screen.ctx, 464.37, 114);
        battle.drawPlayerTrain(screen.ctx, 67.81, 282);
        const shots = blits(screen.ctx);
        assert.equal(shots.length, 2, 'one sprite blit per train');
        for (const op of shots) {
            const [sw, sh, dx, dy, dw, dh] = op.slice(-6);
            assert.ok(Number.isInteger(dx) && Number.isInteger(dy), 'train lands on whole pixels');
            assert.ok(Number.isInteger(dw / sw) && dw / sw === dh / sh && dw / sw >= 2, 'integer upscale');
        }
    }
});

test('UI panels draw a pixel frame in the art-direction palette', () => {
    const screen = fakeCanvas();
    UI.drawPanel(screen.ctx, 10.5, 20, 200, 80);
    const rects = screen.ops.filter(op => op[0] === 'fillRect');
    assert.ok(rects.length >= 4, 'frame is built from pixel rects');
    for (const op of rects) assert.ok(op.slice(3).every(Number.isInteger), 'panel rects snap to whole pixels');
    const fills = new Set(rects.map(op => op[1].toUpperCase()));
    assert.ok(fills.has('#2C2416'), 'dark brown border from the spec');
    assert.ok(fills.has('#F8F4E8'), 'parchment fill from the spec');
    assert.equal(screen.ops.filter(op => op[0] === 'strokeRect').length, 0, 'no anti-aliased stroke outline');
});

test('WorldArt.palette returns frozen cached palettes for all 8 districts and default fallback', () => {
    const baseExpected = {
        ink: '#172e2b', deepInk: '#0c1d1c', grass: '#76ad54', grassLight: '#9acb65',
        grassDark: '#467b43', turf: '#5b984b', leaf: '#2f6b48', leafLight: '#57934d',
        leafDark: '#1d4c3d', trunk: '#6f4329', path: '#d5c08c', pathLight: '#ead7a4',
        pathDark: '#a68c60', stone: '#8f9586', stoneLight: '#c2c6ae', stoneDark: '#5e675f',
        water: '#2e83a0', waterLight: '#72c6c3', waterDark: '#1c596f', wood: '#7d4b2a',
        woodLight: '#b47b42', iron: '#4a5961', steel: '#b9c4bd', brass: '#d4a63a',
        roof: '#2e6661', roofLight: '#4d8b7b', brick: '#9b6348', plaster: '#ead8ac',
        window: '#59aeb8', flowerA: '#f4c857', flowerB: '#e96d74', shadow: 'rgba(16,30,28,.28)'
    };
    const districtOverrides = {
        1: { roof: '#334f58', roofLight: '#5f7b7d', brick: '#735747', grass: '#6f9c52' },
        2: { roof: '#356e66', roofLight: '#58a08a', brick: '#a56242', brass: '#d49a3b' },
        3: { roof: '#4b5158', roofLight: '#747b7a', brick: '#8b4f3d', path: '#b9a37d' },
        4: { roof: '#376956', roofLight: '#5d9e72', grass: '#73aa58', flowerA: '#f2d35e' },
        5: { roof: '#4c6585', roofLight: '#7795b5', grass: '#86b66a', path: '#d8cbab' },
        6: { roof: '#48664a', roofLight: '#78945d', grass: '#798f4d', brass: '#b9d65a' },
        7: { roof: '#3d6476', roofLight: '#69a3aa', path: '#b9c4be', steel: '#d2e0dd' },
        8: { roof: '#594c72', roofLight: '#8778a2', brick: '#9a6b55', brass: '#edc859' }
    };

    for (let d = 1; d <= 8; d++) {
        const expected = Object.assign({}, baseExpected, districtOverrides[d]);
        const cityPal = WorldArt.palette(`City${d}`);
        assert.ok(Object.isFrozen(cityPal), `district ${d} palette is frozen`);
        assert.deepEqual(Object.assign({}, cityPal), expected, `district ${d} palette has exact color keys`);
        assert.strictEqual(WorldArt.palette(`Route${d}`), cityPal, `Route${d} shares district ${d} palette reference`);
        assert.strictEqual(WorldArt.palette(`Gym${d}`), cityPal, `Gym${d} shares district ${d} palette reference`);
        assert.strictEqual(WorldArt.palette({ id: `City${d}` }), cityPal, `object map shares district ${d} palette reference`);
    }

    assert.strictEqual(WorldArt.palette('CoalHarbor'), WorldArt.palette('City1'), 'CoalHarbor maps to district 1');
    assert.strictEqual(WorldArt.palette('CoalHarborGym'), WorldArt.palette('City1'), 'CoalHarborGym maps to district 1');
    assert.strictEqual(WorldArt.palette('PistonTown'), WorldArt.palette('City2'), 'PistonTown maps to district 2');
    assert.strictEqual(WorldArt.palette('Terminus'), WorldArt.palette('City8'), 'Terminus maps to district 8');
    assert.strictEqual(WorldArt.palette('City0'), WorldArt.palette('City1'), 'district clamps low to 1');
    assert.strictEqual(WorldArt.palette('City99'), WorldArt.palette('City8'), 'district clamps high to 8');

    const fallback = WorldArt.palette('City4');
    for (const input of ['UnknownMap', '', null, undefined, {}, { name: '' }, 42]) {
        const pal = WorldArt.palette(input);
        assert.ok(Object.isFrozen(pal), `fallback palette is frozen for ${String(input)}`);
        assert.strictEqual(pal, fallback, `fallback maps to district 4 for ${String(input)}`);
    }
});

test('WorldArt.tileKey and paintWorldTile stay consistent across representative maps and cache eviction', () => {
    const makeGridMap = (id, fillTile = 1) => ({
        id,
        width: 8,
        height: 8,
        tiles: Array.from({ length: 8 }, () => Array(8).fill(fillTile))
    });

    const cases = [
        { label: 'PistonTown', map: WORLD_MAPS.PistonTown || makeGridMap('PistonTown', 139), tiles: [139, 140, 163, 226, 227, 132] },
        { label: 'CoalHarbor', map: WORLD_MAPS.CoalHarbor || makeGridMap('CoalHarbor', 5), tiles: [0, 1, 3, 5] },
        { label: 'CoalHarborGym', map: WORLD_MAPS.CoalHarborGym || makeGridMap('CoalHarborGym', 5), tiles: [0, 1, 3, 5, 12] },
        { label: 'Route1', map: WORLD_MAPS.Route1, tiles: [1, 2, 3, 4, 6, 7] },
        { label: 'Terminus', map: makeGridMap('Terminus', 1), tiles: [0, 1, 3, 12] },
        { label: 'UnknownString', map: 'UnknownMapName', tiles: [0, 1, 3, 5] },
        { label: 'NullMap', map: null, tiles: [0, 1, 3, 5] },
        { label: 'EmptyObject', map: {}, tiles: [0, 1, 3, 5] },
        { label: 'NameOnlyObject', map: { name: 'CoalHarbor' }, tiles: [0, 1, 5] }
    ];
    for (let d = 1; d <= 8; d++) {
        cases.push({ label: `City${d}`, map: WORLD_MAPS[`City${d}`] || makeGridMap(`City${d}`, 0), tiles: [0, 1, 3, 6, 12] });
    }

    const canvas = fakeCanvas(300, 150, { flat: true });
    const snapshot = [];
    for (const c of cases) {
        for (const tile of c.tiles) {
            const options = { map: c.map, clock: 0.25 };
            const key = WorldArt.tileKey(tile, 3, 3, TILE, options);
            canvas.ctx.reset();
            WorldArt.paintWorldTile(canvas.ctx, tile, 0, 0, TILE, 3, 3, options);
            snapshot.push({ label: c.label, map: c.map, tile, key, ops: canvas.ops.slice() });
        }
    }

    // Verify specific map classifications reflected in keys
    assert.ok(WorldArt.tileKey(139, 3, 3, TILE, { map: 'PistonTown' }).includes(':drawPath:2c:'), 'PistonTown tile 139 uses drawPath and class 2c');
    assert.ok(WorldArt.tileKey(5, 3, 3, TILE, { map: 'CoalHarbor' }).includes(':buildingCell:1c:'), 'CoalHarbor tile 5 uses buildingCell and class 1c');
    assert.ok(WorldArt.tileKey(5, 3, 3, TILE, { map: 'CoalHarborGym' }).includes(':interiorWall:1icg:'), 'CoalHarborGym tile 5 uses interiorWall and class 1icg');
    assert.ok(WorldArt.tileKey(1, 3, 3, TILE, { map: 'Terminus' }).includes(':drawInteriorFloor:8ig:'), 'Terminus tile 1 uses drawInteriorFloor and class 8ig');
    assert.ok(WorldArt.tileKey(1, 3, 3, TILE, { map: null }).includes(':drawGrass:4:'), 'null map uses default district 4');

    // Fill and overflow the 256-entry mapMeta cache to exercise eviction
    for (let i = 0; i < 300; i++) {
        WorldArt.palette(`SyntheticMap_${i}`);
    }

    // Re-check all cases after cache eviction to confirm identical keys and paint ops
    for (const item of snapshot) {
        const options = { map: item.map, clock: 0.25 };
        const keyAfter = WorldArt.tileKey(item.tile, 3, 3, TILE, options);
        assert.equal(keyAfter, item.key, `${item.label} tile ${item.tile} key unchanged after cache eviction`);
        canvas.ctx.reset();
        WorldArt.paintWorldTile(canvas.ctx, item.tile, 0, 0, TILE, 3, 3, options);
        assert.ok(sameOps(canvas.ops, item.ops), `${item.label} tile ${item.tile} paint ops unchanged after cache eviction`);
    }
});

console.log('All sprite atlas tests passed');
