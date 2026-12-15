// Headless verification for the event-driven battle feedback pipeline:
// - canAct statusfx emissions for slp and par before turn-block text
// - useItem heal emissions for active-train HP recovery and status cures
// - playFaint coroutine (hit-stop, flash, shake, eased sink, alpha fade, particles,
//   clipY boundaries, reduced motion, battleAnims === false, transient field reset)
// - throwBall upgrade (absorb flash + enemy scale-down, gravity drop + damped bounce + bump,
//   catchSparkle on success, FX.burst + scale-in + cry on break-free)
// - status & statusfx playback with condition-specific procedural SFX (headless/muted/mock)
// - positive hpTo heal SFX with zero hptick and { t: 'heal' } FX.heal playback
'use strict';
const assert = require('assert');
const H = require('./harness.js');

function makeBattleScene(h) {
  const CD = h.CD;
  CD.newState();
  const player = CD.train.make(1, 20, { moves: ['Steam Jet', 'Ram'] });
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
  sc.trainerSpr[0].vis = false;
  sc.trainerSpr[1].vis = false;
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

function assertCleanTransientState(sc, CD, side, label) {
  const spr = sc.spr[side];
  assert.strictEqual(spr.x, 0, `${label}: spr.x resets to 0`);
  assert.strictEqual(spr.flash, 0, `${label}: spr.flash resets to 0`);
  assert.strictEqual(spr.sink, 0, `${label}: spr.sink resets to 0`);
  assert.strictEqual(spr.alpha, 1, `${label}: spr.alpha resets to 1`);
  assert.strictEqual(spr.scale, 1, `${label}: spr.scale resets to 1`);
  assert.strictEqual(sc.shake, 0, `${label}: sc.shake resets to 0`);
  assert.strictEqual(sc.fx, null, `${label}: sc.fx resets to null`);
  assert.strictEqual(CD.fx.flash, 0, `${label}: CD.fx.flash resets to 0`);
}

// ---- 1. canAct emits statusfx for slp and par before turn-block text ----
{
  const h = H.load({ seed: 101 });
  const CD = h.CD;
  const p = CD.train.make(1, 20, { moves: ['Ram'] });
  const e = CD.train.make(7, 20, { moves: ['Ram'] });
  p.status = 'slp';
  const b = CD.battle.create([p], [e]);
  b.sides[0].vol.sleep = 2; // decrements to 1 -> stays asleep
  const evSleep = CD.battle.runTurn(b, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  const slpFxIdx = evSleep.findIndex(x => x.t === 'statusfx' && x.side === 0 && x.st === 'slp');
  const slpTxtIdx = evSleep.findIndex(x => x.t === 'text' && x.s.includes('idling on the siding'));
  assert(slpFxIdx >= 0 && slpTxtIdx > slpFxIdx, 'statusfx slp precedes sleep turn-block text');

  // Next turn: sleep counter hits 0 -> wakes up, emits status:null, NO statusfx
  const evWake = CD.battle.runTurn(b, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  assert(!evWake.some(x => x.t === 'statusfx' && x.side === 0 && x.st === 'slp'), 'waking up does not emit statusfx slp');
  assert(evWake.some(x => x.t === 'status' && x.side === 0 && x.st === null), 'waking up emits status null');

  // Paralysis block: force rng() < 0.25
  const p2 = CD.train.make(1, 20, { moves: ['Ram'] });
  const e2 = CD.train.make(7, 20, { moves: ['Ram'] });
  p2.status = 'par';
  const b2 = CD.battle.create([p2], [e2]);
  CD.rng = () => 0.1;
  const evPar = CD.battle.runTurn(b2, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  const parFxIdx = evPar.findIndex(x => x.t === 'statusfx' && x.side === 0 && x.st === 'par');
  const parTxtIdx = evPar.findIndex(x => x.t === 'text' && x.s.includes('shorted out'));
  assert(parFxIdx >= 0 && parTxtIdx > parFxIdx, 'statusfx par precedes paralysis turn-block text');
}

// ---- 2. useItem emits heal for active-train HP recovery, status cure, and enemy trainer heal ----
{
  const h = H.load({ seed: 102 });
  const CD = h.CD;
  const active = CD.train.make(1, 20, { moves: ['Ram'] });
  const bench = CD.train.make(4, 20, { moves: ['Ram'] });
  const enemy = CD.train.make(7, 20, { moves: ['Ram'] });
  active.hp = Math.max(1, active.stats.hp - 15);
  bench.hp = Math.max(1, bench.stats.hp - 15);
  const b = CD.battle.create([active, bench], [enemy], { kind: 'trainer', trainer: { name: 'RIVAL' } });

  // Active train HP potion -> emits heal before hp
  const evPotion = CD.battle.runTurn(b, { kind: 'item', id: 'potion', target: 0 }, { kind: 'move', i: 0 });
  const healIdx = evPotion.findIndex(x => x.t === 'heal' && x.side === 0);
  const hpIdx = evPotion.findIndex(x => x.t === 'hp' && x.side === 0 && x.to > x.from);
  assert(healIdx >= 0, 'active-train potion emits { t: "heal", side: 0 }');
  assert(hpIdx > healIdx, 'heal event precedes positive hp event');

  // Active train status cure -> emits heal before status:null
  active.status = 'psn';
  const evCure = CD.battle.runTurn(b, { kind: 'item', id: 'antidote', target: 0 }, { kind: 'move', i: 0 });
  const cureHealIdx = evCure.findIndex(x => x.t === 'heal' && x.side === 0);
  const cureStatusIdx = evCure.findIndex(x => x.t === 'status' && x.side === 0 && x.st === null);
  assert(cureHealIdx >= 0, 'active-train status cure emits { t: "heal", side: 0 }');
  assert(cureStatusIdx > cureHealIdx, 'heal event precedes status clear event');

  // Active train fulloverhaul (both HP + status) -> emits heal exactly once
  active.hp = Math.max(1, active.stats.hp - 10);
  active.status = 'brn';
  const evFull = CD.battle.runTurn(b, { kind: 'item', id: 'fulloverhaul', target: 0 }, { kind: 'move', i: 0 });
  assert.strictEqual(evFull.filter(x => x.t === 'heal' && x.side === 0).length, 1, 'fulloverhaul emits a single heal event for active train');

  // Bench train potion -> NO heal event
  const evBench = CD.battle.runTurn(b, { kind: 'item', id: 'potion', target: 1 }, { kind: 'move', i: 0 });
  assert.strictEqual(evBench.filter(x => x.t === 'heal').length, 0, 'bench-train item does not emit battlefield heal event');

  // Enemy trainer heal -> emits { t: 'heal', side: 1 } before hp
  enemy.hp = Math.max(1, enemy.stats.hp - 20);
  const evEnemyHeal = CD.battle.runTurn(b, { kind: 'move', i: 0 }, { kind: 'item', id: 'potion' });
  const eHealIdx = evEnemyHeal.findIndex(x => x.t === 'heal' && x.side === 1);
  const eHpIdx = evEnemyHeal.findIndex(x => x.t === 'hp' && x.side === 1 && x.to > x.from);
  assert(eHealIdx >= 0, 'enemy trainer heal emits { t: "heal", side: 1 }');
  assert(eHpIdx > eHealIdx, 'enemy heal event precedes enemy hp event');
}

// ---- 3. playFaint coroutine + Scene.draw clipping + battleAnims=false + reduced motion ----
{
  const h = H.load({ seed: 103 });
  const CD = h.CD;
  const { Surface, W, H: SH } = CD.gfx;
  const { sc, b } = makeBattleScene(h);
  const sfxCalls = [];
  CD.audio.sfx = name => { sfxCalls.push(name); };

  // Normal mode (battleAnims === true)
  let maxFlash = 0, maxShake = 0, maxJitter = 0, sawPuff = false, minAlpha = 1;
  const sinks = [];
  const normalFrames = runGen(CD.battleScene.play(sc, b, [{ t: 'faint', side: 1 }]), () => {
    maxFlash = Math.max(maxFlash, sc.spr[1].flash);
    maxShake = Math.max(maxShake, sc.shake);
    maxJitter = Math.max(maxJitter, Math.abs(sc.spr[1].x));
    minAlpha = Math.min(minAlpha, sc.spr[1].alpha);
    if (sc.fx && sc.fx.anim === CD.vfx.FX.faintPuff) sawPuff = true;
    if (sc.spr[1].sink > 0) sinks.push(sc.spr[1].sink);
  });
  assert(sfxCalls.includes('faint'), 'playFaint triggers sfx("faint")');
  assert(maxFlash > 0, 'playFaint flashes fainting sprite');
  assert(maxShake > 0, 'playFaint shakes arena during hit-stop');
  assert(maxJitter > 0, 'playFaint jitters sprite during hit-stop');
  assert(minAlpha < 0.2, 'playFaint fades sprite alpha toward 0');
  assert(sawPuff, 'playFaint renders FX.faintPuff dissipation particles');
  assert(sinks.length > 5 && sinks[Math.floor(sinks.length / 2)] < 32, 'playFaint sinks with ease-in curve');
  assert.strictEqual(sc.spr[1].vis, false, 'playFaint hides fainted sprite');
  assert.strictEqual(sc.hudOn[1], false, 'playFaint hides fainted HUD');
  assertCleanTransientState(sc, CD, 1, 'playFaint normal');

  // Reduced motion suppresses shake and flash while still completing sink
  h.ctx.matchMedia = q => ({ matches: q === '(prefers-reduced-motion: reduce)', media: q });
  sc.spr[0].vis = true; sc.hudOn[0] = true;
  let redShake = 0, redFlash = 0;
  runGen(CD.battleScene.playFaint(sc, 0), () => {
    redShake = Math.max(redShake, sc.shake);
    redFlash = Math.max(redFlash, sc.spr[0].flash);
  });
  assert.strictEqual(redShake, 0, 'playFaint suppresses shake under reduced motion');
  assert.strictEqual(redFlash, 0, 'playFaint suppresses flash under reduced motion');
  assertCleanTransientState(sc, CD, 0, 'playFaint reduced motion');
  delete h.ctx.matchMedia;

  // battleAnims === false shortens faint cleanly
  CD.state.options.battleAnims = false;
  sfxCalls.length = 0;
  sc.spr[1].vis = true; sc.hudOn[1] = true;
  let fastShake = 0;
  const fastFrames = runGen(CD.battleScene.playFaint(sc, 1), () => {
    fastShake = Math.max(fastShake, sc.shake);
  });
  assert(fastFrames > 0 && fastFrames < normalFrames, `battleAnims=false shortens faint (${fastFrames} < ${normalFrames})`);
  assert.strictEqual(fastShake, 0, 'battleAnims=false skips shake');
  assert(sfxCalls.includes('faint'), 'battleAnims=false preserves sfx("faint")');
  assertCleanTransientState(sc, CD, 1, 'playFaint battleAnims=false');
  CD.state.options.battleAnims = true;

  // Scene.draw clipping: player back sprite clips at y=112, enemy sprite clips at y=70
  const baseNoSprites = new Surface(W, SH);
  sc.spr[0].vis = false; sc.spr[1].vis = false; sc.hudOn[0] = false; sc.hudOn[1] = false;
  sc.draw(baseNoSprites);

  const playerSunk = new Surface(W, SH);
  sc.spr[0].vis = true; sc.spr[0].sink = 28;
  sc.draw(playerSunk);
  let playerBleed = 0;
  for (let y = 112; y < SH; y++) for (let x = 0; x < W; x++) if (playerSunk.get(x, y) !== baseNoSprites.get(x, y)) playerBleed++;
  assert.strictEqual(playerBleed, 0, 'player back sprite is clipped cleanly at clipY=112');
  sc.spr[0].vis = false; sc.spr[0].sink = 0;

  // Enemy sprite scaled down (scale=0.5) draws a strictly smaller footprint than scale=1 and clips at y=70
  const enemyFull = new Surface(W, SH);
  sc.spr[1].vis = true; sc.spr[1].scale = 1; sc.spr[1].sink = 0;
  sc.draw(enemyFull);
  const enemyHalf = new Surface(W, SH);
  sc.spr[1].scale = 0.5;
  sc.draw(enemyHalf);
  let fullPx = 0, halfPx = 0;
  for (let y = 0; y < 70; y++) {
    for (let x = 140; x < 224; x++) {
      if (enemyFull.get(x, y) !== baseNoSprites.get(x, y)) fullPx++;
      if (enemyHalf.get(x, y) !== baseNoSprites.get(x, y)) halfPx++;
    }
  }
  assert(halfPx > 0 && halfPx < fullPx, `enemy blitScaled shrinks sprite footprint (${halfPx} vs ${fullPx})`);

  const enemySunkScaled = new Surface(W, SH);
  sc.spr[1].scale = 0.8; sc.spr[1].sink = 30;
  sc.draw(enemySunkScaled);
  let enemyBleed = 0;
  for (let y = 70; y < 112; y++) for (let x = 140; x < 224; x++) if (enemySunkScaled.get(x, y) !== baseNoSprites.get(x, y)) enemyBleed++;
  assert.strictEqual(enemyBleed, 0, 'scaled enemy sprite is clipped cleanly at clipY=70');
}

// ---- 4. throwBall: absorb flash+scale, bounce+bump, catchSparkle on catch, burst+scale+cry on break-free ----
{
  // 4a. Catch success
  const h = H.load({ seed: 104 });
  const CD = h.CD;
  const { sc, b } = makeBattleScene(h);
  const sfxCalls = [];
  const jingles = [];
  CD.audio.sfx = name => { sfxCalls.push(name); };
  CD.audio.jingle = name => { jingles.push(name); };
  CD.engine.run = function* () { return undefined; }; // skip TextBox wait

  let minScale = 1, maxAbsorbFlash = 0, sawSparkle = false;
  const ballYs = [];
  runGen(CD.battleScene.throwBall(sc, b, { caught: true, shakes: 2 }), () => {
    if (sc.spr[1].vis) {
      minScale = Math.min(minScale, sc.spr[1].scale);
      maxAbsorbFlash = Math.max(maxAbsorbFlash, sc.spr[1].flash);
    }
    if (sc.ball) ballYs.push(sc.ball.y);
    if (sc.fx && sc.fx.anim === CD.vfx.FX.catchSparkle) sawSparkle = true;
  });
  assert(minScale < 0.25, `throwBall shrinks enemy sprite during absorb (minScale=${minScale})`);
  assert(maxAbsorbFlash > 0.5, 'throwBall flashes enemy sprite during absorb');
  assert(sfxCalls.filter(n => n === 'bump').length >= 2, 'throwBall plays bump SFX on drop bounces');
  assert(sfxCalls.filter(n => n === 'shake').length === 2, 'throwBall plays shake SFX for each shake');
  assert(jingles.includes('caught'), 'caught ball triggers caught jingle');
  assert(sawSparkle, 'caught ball plays FX.catchSparkle');
  // Verify ball bounced upward after first reaching groundY (sc.pos(1).y + 20 = 64)
  const groundY = sc.pos(1).y + 20;
  const firstGround = ballYs.findIndex(y => y >= groundY - 0.5);
  assert(firstGround >= 0 && ballYs.slice(firstGround + 1).some(y => y < groundY - 4), 'ball bounces upward after landing');
  assertCleanTransientState(sc, CD, 1, 'throwBall caught');

  // 4b. Break-free
  const h2 = H.load({ seed: 105 });
  const CD2 = h2.CD;
  const { sc: sc2, b: b2, enemy: enemy2 } = makeBattleScene(h2);
  const sfx2 = [];
  const cries = [];
  CD2.audio.sfx = name => { sfx2.push(name); };
  CD2.audio.cry = (id, type) => { cries.push({ id, type }); };
  CD2.engine.run = function* () { return undefined; };

  let sawBurst = false;
  let sawScaleIn = false;
  let pastHide = false;
  runGen(CD2.battleScene.throwBall(sc2, b2, { caught: false, shakes: 1 }), () => {
    if (!sc2.spr[1].vis) pastHide = true;
    if (pastHide && sc2.spr[1].vis && sc2.spr[1].scale > 0.3 && sc2.spr[1].scale < 0.99) sawScaleIn = true;
    if (pastHide && sc2.fx && sc2.fx.anim === CD2.vfx.FX.burst) sawBurst = true;
  });
  assert(sawBurst, 'break-free plays FX.burst');
  assert(sawScaleIn, 'break-free scales enemy sprite back in');
  assert.strictEqual(cries.length, 1, 'break-free plays enemy cry');
  assert.strictEqual(cries[0].id, enemy2.id, 'break-free cry matches enemy species id');
  assert.strictEqual(sc2.spr[1].vis, true, 'enemy sprite is visible after break-free');
  assert.strictEqual(sc2.ball, null, 'ball is cleared after break-free');
  assertCleanTransientState(sc2, CD2, 1, 'throwBall break-free');

  // 4c. Missing result guard ({ t: 'ball' } without result)
  const h3 = H.load({ seed: 106 });
  const CD3 = h3.CD;
  const { sc: sc3, b: b3 } = makeBattleScene(h3);
  CD3.audio.sfx = () => {};
  CD3.audio.cry = () => {};
  CD3.engine.run = function* () { return undefined; };
  assert.doesNotThrow(() => {
    runGen(CD3.battleScene.play(sc3, b3, [{ t: 'ball' }]));
  }, 'malformed { t: "ball" } without result completes without throwing');
  assert.strictEqual(sc3.spr[1].vis, true, 'enemy sprite is visible after missing-result break-free');
  assert.strictEqual(sc3.ball, null, 'ball is cleared after missing-result break-free');
  assertCleanTransientState(sc3, CD3, 1, 'throwBall missing result');
}

// ---- 5. status & statusfx playback + condition-specific procedural status SFX ----
{
  const h = H.load({ seed: 106 });
  const CD = h.CD;
  const { sc, b } = makeBattleScene(h);
  const sfxCalls = [];
  CD.audio.sfx = name => { sfxCalls.push(name); };

  const expectedMap = {
    brn: 'statusBrn',
    psn: 'statusPsn',
    par: 'statusPar',
    slp: 'statusSlp',
    conf: 'statusConf',
  };

  for (const [st, sfxName] of Object.entries(expectedMap)) {
    for (const evType of ['status', 'statusfx']) {
      sfxCalls.length = 0;
      let sawAnim = false;
      const frames = runGen(CD.battleScene.play(sc, b, [{ t: evType, side: 1, st }]), () => {
        if (sc.fx && sc.fx.anim === CD.vfx.STATUS_FX[st]) sawAnim = true;
      });
      assert.strictEqual(frames, CD.vfx.STATUS_FX[st].len, `${evType} ${st} runs STATUS_FX.${st} length`);
      assert(sawAnim, `${evType} ${st} displays STATUS_FX.${st}`);
      assert.strictEqual(sfxCalls.length, 1, `${evType} ${st} triggers one status SFX`);
      assert.strictEqual(sfxCalls[0], sfxName, `${evType} ${st} triggers ${sfxName}`);
      assert.strictEqual(sc.fx, null, `${evType} ${st} clears sc.fx`);
    }
  }

  // status: null (cure / wake-up) is a silent no-op
  sfxCalls.length = 0;
  const nullFrames = runGen(CD.battleScene.play(sc, b, [{ t: 'status', side: 0, st: null }]));
  assert.strictEqual(nullFrames, 0, 'status: null runs 0 frames');
  assert.strictEqual(sfxCalls.length, 0, 'status: null plays 0 SFX');

  // battleAnims === false skips STATUS_FX frames while preserving status SFX
  CD.state.options.battleAnims = false;
  sfxCalls.length = 0;
  const offFrames = runGen(CD.battleScene.play(sc, b, [{ t: 'status', side: 1, st: 'par' }]));
  assert.strictEqual(offFrames, 0, 'battleAnims=false skips STATUS_FX visual wait');
  assert.strictEqual(sfxCalls.length, 1, 'battleAnims=false preserves status SFX');
  assert.strictEqual(sfxCalls[0], 'statusPar', 'battleAnims=false plays statusPar');
  CD.state.options.battleAnims = true;

  // Headless / muted / mock AudioContext safety for all 5 status SFX
  const headless = H.load({ seed: 107 });
  assert.doesNotThrow(() => {
    for (const sfxName of Object.values(expectedMap)) headless.CD.audio.sfx(sfxName);
    headless.CD.audio.setMuted(true);
    for (const sfxName of Object.values(expectedMap)) headless.CD.audio.sfx(sfxName);
  }, 'status SFX are safe when headless or muted');

  const mock = H.load({ seed: 108 });
  mock.ctx.setInterval = () => 0;
  mock.ctx.setTimeout = () => 0;
  const makeParam = v => ({
    value: v,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
  });
  let oscCount = 0, bufCount = 0;
  mock.ctx.AudioContext = class {
    constructor() { this.currentTime = 1; this.destination = {}; this.sampleRate = 32; this.state = 'running'; }
    createGain() { return { gain: makeParam(1), connect() {}, disconnect() {} }; }
    createBiquadFilter() { return { type: '', frequency: makeParam(350), connect() {} }; }
    createPeriodicWave() { return {}; }
    createBuffer(c, l) { return { getChannelData: () => new Float32Array(l) }; }
    createBufferSource() { bufCount++; return { buffer: null, loop: false, connect() {}, start() {}, stop() {} }; }
    createOscillator() { oscCount++; return { type: '', frequency: makeParam(440), setPeriodicWave() {}, connect() {}, start() {}, stop() {} }; }
  };
  mock.CD.audio.unlock();
  for (const sfxName of Object.values(expectedMap)) {
    const o0 = oscCount, b0 = bufCount;
    mock.CD.audio.sfx(sfxName);
    assert(oscCount > o0 || bufCount > b0, `${sfxName} synthesizes Web Audio nodes`);
  }
  mock.CD.audio.setMuted(true);
  const oMuted = oscCount, bMuted = bufCount;
  for (const sfxName of Object.values(expectedMap)) mock.CD.audio.sfx(sfxName);
  assert.strictEqual(oscCount, oMuted, 'muted status SFX create no oscillators');
  assert.strictEqual(bufCount, bMuted, 'muted status SFX create no noise buffers');
}

// ---- 6. Positive hpTo plays sfx('heal') once with zero hptick, and { t: 'heal' } plays FX.heal ----
{
  const h = H.load({ seed: 109 });
  const CD = h.CD;
  const { sc, b } = makeBattleScene(h);
  const calls = [];
  CD.audio.sfx = name => { calls.push(name); };

  const maxHp = sc.shown[0].t.stats.hp;
  sc.shown[0].hp = Math.floor(maxHp * 0.4);
  runGen(CD.battleScene.hpTo(sc, 0, maxHp));
  assert.strictEqual(sc.shown[0].hp, maxHp, 'positive hpTo reaches exact target HP');
  assert.strictEqual(calls.filter(n => n === 'heal').length, 1, 'positive hpTo plays sfx("heal") once');
  assert.strictEqual(calls.filter(n => n === 'hptick').length, 0, 'positive hpTo plays zero hptick');

  // { t: 'heal', side } event triggers FX.heal
  let sawHealFx = false;
  const healFrames = runGen(CD.battleScene.play(sc, b, [{ t: 'heal', side: 0 }]), () => {
    if (sc.fx && sc.fx.anim === CD.vfx.FX.heal) sawHealFx = true;
  });
  assert.strictEqual(healFrames, CD.vfx.FX.heal.len, '{ t: "heal" } runs FX.heal length');
  assert(sawHealFx, '{ t: "heal" } renders FX.heal');
  assert.strictEqual(sc.fx, null, '{ t: "heal" } clears sc.fx');
}

// ---- 7. New VFX entries are pure functions of (s, f, c) ----
{
  const h = H.load({ seed: 110 });
  const CD = h.CD;
  const { Surface, W, H: SH } = CD.gfx;
  const pos = { x: 182, y: 44 };
  const c = { a: pos, b: pos, dir: 1, col: '#f8e060' };
  for (const fx of [CD.vfx.FX.catchSparkle, CD.vfx.FX.faintPuff, CD.vfx.STATUS_FX.conf]) {
    const mid = Math.floor(fx.len / 2);
    const s1 = new Surface(W, SH);
    const s2 = new Surface(W, SH);
    fx.draw(s1, mid, c);
    fx.draw(s2, mid, c);
    assert.strictEqual(s1.data.length, s2.data.length, 'pure VFX surfaces match length');
    for (let i = 0; i < s1.data.length; i++) {
      assert.strictEqual(s1.data[i], s2.data[i], `pure VFX pixel mismatch at ${i}`);
    }
  }
}

console.log('battle-feedback.test: ok');
