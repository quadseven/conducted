// Verifies Copper species stat/learnset derivation, mutation isolation, lazy
// audio channel builders, song compilation, and eager chord validation.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('./harness.js');

const h = H.load();
const CD = h.CD;
const plain = v => JSON.parse(JSON.stringify(v));

// ------------------------------------------------------------ CD.species API & st()
{
  assert.strictEqual(typeof CD.species.list, 'object', 'CD.species.list exists');
  assert.strictEqual(typeof CD.species.get, 'function', 'CD.species.get exists');
  assert.strictEqual(typeof CD.species.all, 'function', 'CD.species.all exists');
  assert.strictEqual(typeof CD.species.byName, 'function', 'CD.species.byName exists');
  assert.strictEqual(typeof CD.species.S, 'function', 'CD.species.S exists');
  assert.strictEqual(typeof CD.species.st, 'function', 'CD.species.st exists');
  assert.strictEqual(typeof CD.species.derive, 'function', 'CD.species.derive exists');
  assert.strictEqual(typeof CD.species.POOL, 'object', 'CD.species.POOL exists');

  const expectedRoles = {
    bal: [1, 1, 1, 1, 1],
    fast: [0.85, 1.05, 0.8, 1.5, 0.9],
    tank: [1.2, 0.95, 1.5, 0.55, 0.8],
    phys: [1, 1.45, 1, 0.95, 0.6],
    spec: [0.9, 0.65, 0.8, 1.1, 1.55],
    wall: [1.5, 0.7, 1.25, 0.5, 1.05],
    glass: [0.7, 1.3, 0.6, 1.45, 1.05],
    swift: [0.8, 0.8, 0.8, 1.6, 1.1],
    bruiser: [1.25, 1.35, 1.1, 0.65, 0.65],
  };

  for (const [role, weights] of Object.entries(expectedRoles)) {
    const sum = weights.reduce((a, b) => a + b, 0);
    for (const total of [30, 215, 395, 505, 640]) {
      const expected = weights.map(w => Math.max(10, Math.round(total * w / sum)));
      assert.deepStrictEqual(
        plain(CD.species.st(role, total)),
        expected,
        `st(${role}, ${total}) matches exact rounded weight distribution`
      );
    }
  }
}

// ------------------------------------------------------------ CD.species.derive()
{
  const P_LV = [1, 6, 11, 16, 22, 28, 35, 42, 50];
  const S_LV = [9, 19, 31, 45];
  const POOL = CD.species.POOL;

  function referenceDerive(types) {
    const raw = [{ level: 1, move: 'Ram' }];
    POOL[types[0]].forEach((move, i) => {
      if (i < P_LV.length) raw.push({ level: P_LV[i], move });
    });
    const secondary = types[1] ? POOL[types[1]] : POOL.PASSENGER.slice(1);
    secondary.forEach((move, i) => {
      if (i < S_LV.length) raw.push({ level: S_LV[i], move });
    });
    const deduped = [];
    for (const entry of raw) {
      if (!deduped.some(e => e.move === entry.move)) deduped.push(entry);
    }
    return deduped.sort((a, b) => a.level - b.level);
  }

  const cases = [
    ['PASSENGER'],
    ['STEAM'],
    ['ELECTRIC'],
    ['MONORAIL'],
    ['NUCLEAR'],
    ['STEAM', 'FREIGHT'],
    ['FREIGHT', 'PASSENGER'],
    ['ELECTRIC', 'MAGLEV'],
    ['NUCLEAR', 'DIESEL'],
  ];

  for (const types of cases) {
    const actual = CD.species.derive(types);
    const expected = referenceDerive(types);
    assert.deepStrictEqual(plain(actual), expected, `derive(${types.join('/')}) matches reference`);

    // Deduplication and ascending level order
    const moves = actual.map(e => e.move);
    assert.strictEqual(new Set(moves).size, moves.length, `derive(${types.join('/')}) has unique moves`);
    for (let i = 1; i < actual.length; i++) {
      assert(actual[i].level >= actual[i - 1].level, `derive(${types.join('/')}) sorted by level`);
    }
  }

  // Mutation isolation: mutating returned array and entries must not corrupt cache
  const first = CD.species.derive(['STEAM', 'FREIGHT']);
  const snapshot = first.map(e => ({ level: e.level, move: e.move }));
  first[0].level = 999;
  first[0].move = 'CORRUPTED';
  first.push({ level: 100, move: 'INJECTED' });
  first.splice(1, 2);

  const second = CD.species.derive(['STEAM', 'FREIGHT']);
  assert.notStrictEqual(second, first, 'derive() returns a fresh array');
  assert.deepStrictEqual(plain(second), snapshot, 'mutating one derive() result does not affect subsequent calls');
}

// ------------------------------------------------------------ All 151 species integrity
{
  const all = CD.species.all();
  assert.strictEqual(all.length, 151, 'exactly 151 species defined');
  for (let id = 1; id <= 151; id++) {
    const sp = CD.species.get(id);
    assert(sp, `species ${id} exists`);
    assert.strictEqual(sp.id, id, `species ${id} id matches`);
    assert.strictEqual(CD.species.byName(sp.name), sp, `byName resolves ${sp.name}`);
    assert(Array.isArray(sp.types) && sp.types.length >= 1 && sp.types.length <= 2, `species ${id} has 1-2 types`);
    for (const stat of ['hp', 'atk', 'def', 'spd', 'spc']) {
      assert(Number.isInteger(sp.base[stat]) && sp.base[stat] >= 10, `species ${id} base.${stat} is valid`);
    }
    assert(Array.isArray(sp.learnset) && sp.learnset.length > 0, `species ${id} has non-empty learnset`);
    for (const entry of sp.learnset) {
      assert(Number.isInteger(entry.level) && entry.level >= 1, `species ${id} learnset level valid`);
      assert(typeof entry.move === 'string' && entry.move.length > 0, `species ${id} learnset move valid`);
    }
    assert(sp.dex && typeof sp.dex.cls === 'string' && typeof sp.dex.text === 'string', `species ${id} has valid dex`);
    assert(typeof sp.dex.ht === 'number' && typeof sp.dex.wt === 'number', `species ${id} has numeric dex dimensions`);
  }
}

// ------------------------------------------------------------ CD.audio.define() lazy ch builder
{
  const mml = [
    'v10 @1 q7 o5 l8 c d e f | g a b >c',
    'v12 @3 q7 o3 l4 c g | c g',
  ];
  CD.audio.define('parity_eager', { bpm: 120, loop: true, ch: mml });

  let buildCalls = 0;
  CD.audio.define('parity_lazy', {
    bpm: 120,
    loop: true,
    ch: () => {
      buildCalls++;
      return mml.slice();
    },
  });

  const lazySong = CD.audio.songs.parity_lazy;
  assert.strictEqual(buildCalls, 0, 'lazy ch builder is not invoked during define()');
  assert.strictEqual(lazySong.id, 'parity_lazy', 'lazy song id preserved');
  assert.strictEqual(lazySong.bpm, 120, 'lazy song bpm preserved');
  assert.strictEqual(lazySong.loop, true, 'lazy song loop preserved');
  assert.strictEqual(buildCalls, 0, 'reading metadata does not invoke lazy ch builder');

  const lazyChans1 = lazySong.chans;
  assert.strictEqual(buildCalls, 1, 'first .chans access invokes lazy ch builder once');
  const lazyChans2 = lazySong.chans;
  assert.strictEqual(buildCalls, 1, 'repeated .chans access does not re-invoke lazy ch builder');
  assert.strictEqual(lazyChans2, lazyChans1, 'repeated .chans access returns cached array');
  assert.deepStrictEqual(lazyChans1, CD.audio.songs.parity_eager.chans, 'lazy builder compiles identically to eager array');

  // Non-array / non-function fallbacks
  CD.audio.define('parity_null_ch', { bpm: 100, loop: false, ch: null });
  assert.deepStrictEqual(plain(CD.audio.songs.parity_null_ch.chans), [], 'null ch falls back to []');

  CD.audio.define('parity_str_ch', { bpm: 100, loop: false, ch: 'o4 c' });
  assert.deepStrictEqual(plain(CD.audio.songs.parity_str_ch.chans), [], 'non-array ch falls back to []');

  let badBuilderCalls = 0;
  CD.audio.define('parity_bad_builder', {
    bpm: 100,
    loop: false,
    ch: () => {
      badBuilderCalls++;
      return null;
    },
  });
  assert.deepStrictEqual(plain(CD.audio.songs.parity_bad_builder.chans), [], 'builder returning non-array falls back to []');
  assert.deepStrictEqual(plain(CD.audio.songs.parity_bad_builder.chans), [], 'cached fallback [] returned on second read');
  assert.strictEqual(badBuilderCalls, 1, 'builder returning non-array is only invoked once');
}

// ------------------------------------------------------------ All built-in songs compile cleanly
{
  const fresh = H.load();
  const ids = Object.keys(fresh.CD.audio.songs);
  const assetMap = fs.readFileSync(path.join(__dirname, '..', 'AUDIO_ASSET_MAP.md'), 'utf8');
  const documentedIds = assetMap
    .split(/\r?\n/)
    .map(line => line.match(/^\|\s*`([^`]+)`\s*\|[^|]+\|\s*`src\/data\/music\.js`\s*\|$/))
    .filter(Boolean)
    .map(m => m[1]);
  assert(documentedIds.length > 0, 'AUDIO_ASSET_MAP.md documents built-in music.js tracks and cues');
  assert.deepStrictEqual(
    ids.slice().sort(),
    documentedIds.slice().sort(),
    'registered built-in songs match the documented song table in copper/AUDIO_ASSET_MAP.md'
  );
  for (const id of ids) {
    const s = fresh.CD.audio.songs[id];
    const chans = s.chans;
    assert(chans.length >= 2, `${id} compiles at least 2 channels`);
    assert.strictEqual(s.chans, chans, `${id} caches compiled channels`);
    for (const c of chans) {
      assert(c.ev.length > 0, `${id} channel has events`);
    }
    if (s.loop) {
      const loopLens = chans.map(c => +(c.len - c.loopAt).toFixed(4));
      const loopPoints = chans.map(c => +c.loopAt.toFixed(4));
      assert(loopLens.every(v => v === loopLens[0]), `${id} loop lengths match across channels`);
      assert(loopPoints.every(v => v === loopPoints[0]), `${id} loop points match across channels`);
    }
  }
}

// ------------------------------------------------------------ Eager chord validation in music.js
{
  const audioSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'audio.js'), 'utf8');
  const musicSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'music.js'), 'utf8');

  function runMusicInIsolatedVm(transformedMusicSrc) {
    const ctx = { console, Math, Object, Array, String, Number, Error, RegExp, CD: {} };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(audioSrc, ctx, { filename: 'audio.js' });
    vm.runInContext(transformedMusicSrc, ctx, { filename: 'music.js' });
    return ctx.CD;
  }

  // Invalid chord in chart must throw synchronously at load time
  const badChartSrc = musicSrc.replace(
    "chart: ['Am', 'E'],",
    "chart: ['Am', 'H99'],"
  );
  assert.notStrictEqual(badChartSrc, musicSrc, 'test patch replaced chart chord');
  assert.throws(
    () => runMusicInIsolatedVm(badChartSrc),
    /unknown chord H99/,
    'invalid chord in chart throws synchronously at load time'
  );

  // Invalid chord in intro must throw synchronously at load time
  const badIntroSrc = musicSrc.replace(
    "intro: ['G', 'D'],",
    "intro: ['G', 'Zbad'],"
  );
  assert.notStrictEqual(badIntroSrc, musicSrc, 'test patch replaced intro chord');
  assert.throws(
    () => runMusicInIsolatedVm(badIntroSrc),
    /unknown chord Zbad/,
    'invalid chord in intro throws synchronously at load time'
  );

  // Rest bar '-' in intro/chart must be accepted at load time and compile cleanly
  const restBarSrc = musicSrc.replace(
    "chart: ['Am', 'E'],",
    "chart: ['Am', '-'],"
  );
  assert.notStrictEqual(restBarSrc, musicSrc, 'test patch replaced chart with rest bar');
  const restCD = runMusicInIsolatedVm(restBarSrc);
  const restChans = restCD.audio.songs.spotted.chans;
  assert.strictEqual(restChans.length, 4, 'song with rest bar compiles all 4 channels');
  assert(restChans[1].len === restChans[0].len, 'rest bar preserves bar length');
}

console.log('data-startup-parity.test: ok');
