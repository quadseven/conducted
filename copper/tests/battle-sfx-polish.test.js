// Headless verification for metadata-driven cast SFX, power-scaled shake,
// sprite-local flash accents, pitch-scaled HP ticks, and confusion self-hit feedback.
'use strict';
const assert = require('assert');
const H = require('./harness.js');

const CAST_SFX = [
  'castWhoosh', 'castBlast', 'castZap', 'castSteam',
  'castSlash', 'castPulse', 'castBuff', 'castDebuff',
];

function makeBattleScene(h) {
  const CD = h.CD;
  CD.newState();
  const player = CD.train.make(1, 20, { moves: ['Ram'] });
  const enemy = CD.train.make(7, 20, { moves: ['Ram'] });
  CD.state.party.push(player);
  const b = CD.battle.create([player], [enemy], { kind: 'wild' });
  const sc = new CD.battleScene.Scene({ kind: 'wild', enemy: [enemy], terrain: 'grass' });
  sc.shown[0] = { t: player, hp: player.stats.hp, exp: 0, level: player.level };
  sc.shown[1] = { t: enemy, hp: enemy.stats.hp, exp: 0, level: enemy.level };
  sc.spr[0].vis = true;
  sc.spr[1].vis = true;
  sc.hudOn[0] = true;
  sc.hudOn[1] = true;
  return { sc, b, player, enemy };
}

function runGen(gen, onFrame) {
  let frames = 0;
  for (;;) {
    const r = gen.next();
    if (r.done) break;
    frames++;
    if (onFrame) onFrame(frames);
    if (frames > 800) throw new Error('generator did not terminate');
  }
  return frames;
}

function setReducedMotion(h, reduced) {
  h.ctx.ConductedMotionSafety.setMode(reduced ? 'reduce' : 'full');
}

// ---- 1. Eight cast SFX families: mock AudioContext synthesis + headless/muted safety ----
{
  const headless = H.load({ seed: 201 });
  assert.doesNotThrow(() => {
    for (const name of CAST_SFX) headless.CD.audio.sfx(name);
    headless.CD.audio.setMuted(true);
    for (const name of CAST_SFX) headless.CD.audio.sfx(name);
  }, 'cast SFX are safe when headless or muted');

  const h = H.load({ seed: 202 });
  h.ctx.setInterval = () => 0;
  h.ctx.setTimeout = () => 0;
  const makeParam = v => {
    const calls = [];
    return {
      value: v,
      calls,
      setValueAtTime(val, time) { calls.push({ fn: 'setValueAtTime', val, time }); },
      linearRampToValueAtTime(val, time) { calls.push({ fn: 'linearRampToValueAtTime', val, time }); },
      exponentialRampToValueAtTime(val, time) { calls.push({ fn: 'exponentialRampToValueAtTime', val, time }); },
      setTargetAtTime(val, time, tc) { calls.push({ fn: 'setTargetAtTime', val, time, tc }); },
    };
  };
  let oscCount = 0, bufCount = 0;
  const oscGains = [];
  h.ctx.AudioContext = class {
    constructor() { this.currentTime = 5; this.destination = {}; this.sampleRate = 32; this.state = 'running'; }
    createGain() { return { gain: makeParam(1), connect() {}, disconnect() {} }; }
    createBiquadFilter() { return { type: '', frequency: makeParam(350), connect() {} }; }
    createPeriodicWave() { return {}; }
    createBuffer(c, l) { return { getChannelData: () => new Float32Array(l) }; }
    createBufferSource() { bufCount++; return { buffer: null, loop: false, connect() {}, start() {}, stop() {} }; }
    createOscillator() {
      oscCount++;
      return {
        type: '', frequency: makeParam(440), setPeriodicWave() {},
        connect(dest) { if (dest && dest.gain) oscGains.push(dest.gain.calls); },
        start() {}, stop() {},
      };
    }
  };
  h.CD.audio.unlock();
  for (const name of CAST_SFX) {
    const o0 = oscCount, b0 = bufCount, g0 = oscGains.length;
    h.CD.audio.sfx(name);
    assert(oscCount > o0 || bufCount > b0, `${name} creates Web Audio nodes`);
    for (let i = g0; i < oscGains.length; i++) {
      const calls = oscGains[i];
      assert.strictEqual(calls[0].fn, 'setValueAtTime', `${name} envelope starts cleanly`);
      assert.strictEqual(calls[0].val, 0, `${name} envelope starts from 0`);
      assert.strictEqual(calls[calls.length - 1].fn, 'setTargetAtTime', `${name} envelope releases cleanly`);
      assert.strictEqual(calls[calls.length - 1].val, 0, `${name} envelope releases to 0`);
    }
  }
  h.CD.audio.setMuted(true);
  const oMuted = oscCount, bMuted = bufCount;
  for (const name of CAST_SFX) h.CD.audio.sfx(name);
  assert.strictEqual(oscCount, oMuted, 'muted cast SFX create no oscillators');
  assert.strictEqual(bufCount, bMuted, 'muted cast SFX create no noise buffers');
}

// ---- 2. All 70 moves trigger cast SFX (full & battleAnims=false) and power-scaled shake ----
{
  const h = H.load({ seed: 203 });
  const CD = h.CD;
  const { sc, b } = makeBattleScene(h);
  const moves = CD.moves.list();
  assert.strictEqual(moves.length, 70, 'catalog has all 70 moves');
  const sfxCalls = [];
  CD.audio.sfx = (name, arg) => { sfxCalls.push({ name, arg }); };

  setReducedMotion(h, false);
  let heavyCount = 0;
  for (const mv of moves) {
    sfxCalls.length = 0;
    let maxShake = 0, maxScreenFlash = 0;
    const ev = { t: 'move', side: 0, move: mv.name, anim: mv.anim, type: mv.type };
    runGen(CD.battleScene.play(sc, b, [ev]), () => {
      maxShake = Math.max(maxShake, sc.shake);
      maxScreenFlash = Math.max(maxScreenFlash, CD.fx.flash);
    });
    assert.strictEqual(maxScreenFlash, 0, `${mv.name}: CD.fx.flash stays 0`);
    assert(sfxCalls.some(c => CAST_SFX.includes(c.name)), `${mv.name} (${mv.anim}) plays a defined cast SFX`);
    if (mv.pow >= 80) {
      heavyCount++;
      assert(maxShake > 0, `${mv.name} (pow ${mv.pow}) shakes under full motion`);
    }
    if (mv.name === 'Express Shunt' || mv.name === 'High Beams') {
      assert.strictEqual(maxShake, 0, `${mv.name} does not shake`);
    }
  }
  assert.strictEqual(heavyCount, 21, 'all 21 moves with pow >= 80 verified');

  // battleAnims === false returns in 0 frames while still triggering cast SFX for all 70 moves
  CD.state.options.battleAnims = false;
  for (const mv of moves) {
    sfxCalls.length = 0;
    const frames = runGen(CD.battleScene.playFx(sc, mv.anim, 0, mv.type, mv.cat !== 'status', mv.pow));
    assert.strictEqual(frames, 0, `${mv.name}: battleAnims=false returns in 0 frames`);
    assert(sfxCalls.some(c => CAST_SFX.includes(c.name)), `${mv.name}: battleAnims=false still plays cast SFX`);
  }
  CD.state.options.battleAnims = true;

  // Reduced motion suppresses shake and sprite flash across all moves
  setReducedMotion(h, true);
  for (const mv of moves) {
    let maxShake = 0, maxTgtFlash = 0, maxScreenFlash = 0;
    runGen(CD.battleScene.playFx(sc, mv.anim, 0, mv.type, mv.cat !== 'status', mv.pow), () => {
      maxShake = Math.max(maxShake, sc.shake);
      maxTgtFlash = Math.max(maxTgtFlash, sc.spr[1].flash);
      maxScreenFlash = Math.max(maxScreenFlash, CD.fx.flash);
    });
    assert.strictEqual(maxShake, 0, `${mv.name}: reduced motion suppresses sc.shake`);
    assert.strictEqual(maxTgtFlash, 0, `${mv.name}: reduced motion suppresses target spr.flash`);
    assert.strictEqual(maxScreenFlash, 0, `${mv.name}: reduced motion keeps CD.fx.flash at 0`);
  }
}

// ---- 3. Sprite-local decaying tint pulse on slash, beam, frost (CD.fx.flash === 0) ----
{
  const h = H.load({ seed: 204 });
  const CD = h.CD;
  const { sc } = makeBattleScene(h);
  setReducedMotion(h, false);
  for (const animName of ['slash', 'beam', 'frost']) {
    const samples = [];
    let maxScreenFlash = 0;
    runGen(CD.battleScene.playFx(sc, animName, 0, 'ELECTRIC', true, 90), () => {
      samples.push(sc.spr[1].flash);
      maxScreenFlash = Math.max(maxScreenFlash, CD.fx.flash);
    });
    assert.strictEqual(maxScreenFlash, 0, `${animName}: CD.fx.flash remains 0`);
    const positive = samples.filter(v => v > 0);
    assert(positive.length >= 2, `${animName}: emits decaying target spr.flash pulse`);
    assert(Math.max(...positive) <= 0.45, `${animName}: target spr.flash capped at <= 0.45`);
    for (let i = 1; i < positive.length; i++) {
      assert(positive[i] < positive[i - 1], `${animName}: target spr.flash decays monotonically`);
    }
    assert.strictEqual(sc.spr[1].flash, 0, `${animName}: target spr.flash resets to 0`);
  }
}

// ---- 4. hpTo passes monotonically descending pitch args on drain and stays silent on heal ----
{
  const h = H.load({ seed: 205 });
  const CD = h.CD;
  const { sc } = makeBattleScene(h);
  const ticks = [];
  CD.audio.sfx = (name, arg) => { if (name === 'hptick') ticks.push(arg); };
  const maxHp = sc.shown[1].t.stats.hp;
  runGen(CD.battleScene.hpTo(sc, 1, Math.max(1, Math.floor(maxHp * 0.2))));
  assert(ticks.length >= 4, 'hpTo damage drain emits multiple hptick calls');
  for (let i = 0; i < ticks.length; i++) {
    assert.strictEqual(typeof ticks[i], 'number', 'hptick pitch arg is numeric');
    if (i > 0) assert(ticks[i] < ticks[i - 1], 'hptick pitch arg descends monotonically');
  }
  ticks.length = 0;
  runGen(CD.battleScene.hpTo(sc, 1, maxHp));
  assert.strictEqual(ticks.length, 0, 'hpTo healing emits zero hptick calls');
}

// ---- 5. Confusion self-hit emits hit event and plays hit SFX, recoil, and flash ----
{
  const h = H.load({ seed: 206 });
  const CD = h.CD;
  const { sc, b } = makeBattleScene(h);
  b.sides[0].vol.conf = 3;
  CD.rng = () => 0.1;
  const evs = CD.battle.runTurn(b, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  const hitEv = evs.find(e => e.t === 'hit' && e.side === 0);
  assert(hitEv, 'confusion self-hit emits { t: "hit", side: 0 }');
  assert.strictEqual(hitEv.eff, 1, 'confusion self-hit uses eff: 1');
  assert.strictEqual(hitEv.crit, false, 'confusion self-hit uses crit: false');

  const sfxCalls = [];
  CD.audio.sfx = name => { sfxCalls.push(name); };
  setReducedMotion(h, false);
  let maxRecoil = 0, maxFlash = 0, maxShake = 0;
  runGen(CD.battleScene.play(sc, b, [hitEv]), () => {
    maxRecoil = Math.max(maxRecoil, Math.abs(sc.spr[0].x));
    maxFlash = Math.max(maxFlash, sc.spr[0].flash);
    maxShake = Math.max(maxShake, sc.shake);
  });
  assert(sfxCalls.includes('hit'), 'confusion self-hit plays hit SFX');
  assert(maxRecoil > 0 && maxFlash > 0 && maxShake > 0, 'confusion self-hit plays recoil, flash, and shake');

  setReducedMotion(h, true);
  sfxCalls.length = 0;
  let redFlash = 0, redShake = 0;
  runGen(CD.battleScene.play(sc, b, [hitEv]), () => {
    redFlash = Math.max(redFlash, sc.spr[0].flash);
    redShake = Math.max(redShake, sc.shake);
  });
  assert(sfxCalls.includes('hit'), 'reduced-motion confusion self-hit preserves hit SFX');
  assert.strictEqual(redFlash, 0, 'reduced-motion confusion self-hit suppresses flash');
  assert.strictEqual(redShake, 0, 'reduced-motion confusion self-hit suppresses shake');
}

console.log('battle-sfx-polish.test: ok');
