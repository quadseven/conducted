// Headless verification for the event-driven battle impact playback layer:
// intensity-scaled hit-stop/recoil/flash/shake/audio, white tint flash without
// hiding sprites, default forward lunge, additive miss event & dodge, procedural
// battle SFX safety/envelopes, ease-out HP drain with hptick, low-HP red pulse,
// battleAnims === false behavior, and CD.fx cleanup.
'use strict';
const assert = require('assert');
const H = require('./harness.js');

const shared = H.load();

function reset(seed) {
  const h = shared;
  const CD = h.CD;
  while (CD.engine.top()) CD.engine.remove(CD.engine.top());
  CD.engine.tasks.length = 0;
  h.store.clear();
  h.errors.length = 0;
  CD.fx.a = 0;
  CD.fx.color = '#000000';
  CD.fx.flash = 0;
  CD.fx.flashColor = '#ffffff';
  CD.audio.setMuted(false);
  h.reseed(seed);
  return h;
}

function makeBattleScene(h) {
  const CD = h.CD;
  CD.newState();
  const player = CD.train.make(1, 20, { moves: ['Steam Jet', 'Ram', 'Smoke Screen'] });
  const enemy = CD.train.make(7, 20, { moves: ['Ram'] });
  CD.state.party.push(player);
  const sc = new CD.battleScene.Scene({ kind: 'wild', enemy: [enemy], terrain: 'grass' });
  sc.shown[0] = { t: player, hp: player.stats.hp, exp: 0, level: player.level };
  sc.shown[1] = { t: enemy, hp: enemy.stats.hp, exp: 0, level: enemy.level };
  sc.spr[0].vis = true;
  sc.spr[1].vis = true;
  sc.hudOn[0] = true;
  sc.hudOn[1] = true;
  sc.trainerSpr[0].vis = false;
  sc.trainerSpr[1].vis = false;
  return { sc, player, enemy };
}

function runGen(gen, onFrame) {
  let frames = 0;
  for (;;) {
    const r = gen.next();
    if (r.done) break;
    frames++;
    if (onFrame) onFrame(frames);
    if (frames > 600) throw new Error('generator did not terminate');
  }
  return frames;
}

// ---- 1. CD.fx cleanup: unused shake property removed ----
{
  const h = reset(1);
  assert.strictEqual('shake' in h.CD.fx, false, 'CD.fx should not own an unused shake property');
}

// ---- 2. Intensity-scaled hit feedback (weak, normal, super, critical) ----
{
  const h = reset(2);
  const CD = h.CD;
  const { sc } = makeBattleScene(h);
  const calls = [];
  const origSfx = CD.audio.sfx;
  CD.audio.sfx = (name, arg) => { calls.push({ name, arg }); origSfx(name, arg); };
  try {
    const measureHit = ev => {
      calls.length = 0;
      let maxShake = 0, maxRecoil = 0, maxFlash = 0, maxScreenFlash = 0;
      const frames = runGen(CD.battleScene.playHit(sc, ev), () => {
        maxShake = Math.max(maxShake, sc.shake);
        maxRecoil = Math.max(maxRecoil, Math.abs(sc.spr[ev.side].x));
        maxFlash = Math.max(maxFlash, sc.spr[ev.side].flash);
        maxScreenFlash = Math.max(maxScreenFlash, CD.fx.flash);
      });
      assert.strictEqual(sc.spr[ev.side].x, 0, 'recoil resets spr.x to 0');
      assert.strictEqual(sc.spr[ev.side].flash, 0, 'flash resets spr.flash to 0');
      assert.strictEqual(sc.shake, 0, 'shake resets sc.shake to 0');
      assert.strictEqual(CD.fx.flash, 0, 'screen flash resets CD.fx.flash to 0');
      return { sfx: calls.map(c => c.name), frames, maxShake, maxRecoil, maxFlash, maxScreenFlash };
    };

    const weak = measureHit({ t: 'hit', side: 1, eff: 0.5, crit: false });
    const norm = measureHit({ t: 'hit', side: 1, eff: 1, crit: false });
    const sup = measureHit({ t: 'hit', side: 1, eff: 2, crit: false });
    const crit = measureHit({ t: 'hit', side: 1, eff: 1, crit: true });

    assert.deepStrictEqual(weak.sfx, ['hitweak'], 'weak hit plays hitweak');
    assert.deepStrictEqual(norm.sfx, ['hit'], 'normal hit plays hit');
    assert.deepStrictEqual(sup.sfx, ['hitsuper'], 'super-effective hit plays hitsuper');
    assert.deepStrictEqual(crit.sfx, ['hitcrit'], 'critical hit plays hitcrit');

    assert.strictEqual(weak.maxShake, 0, 'weak hit skips heavy screen shake');
    assert(norm.maxShake > 0, 'normal hit applies moderate screen shake');
    assert(sup.maxShake > norm.maxShake, 'super-effective hit shakes harder than normal');
    assert(crit.maxShake > sup.maxShake, 'critical hit applies maximum screen shake');

    assert(weak.maxRecoil > 0 && norm.maxRecoil > weak.maxRecoil, 'recoil scales from weak to normal');
    assert(sup.maxRecoil > norm.maxRecoil && crit.maxRecoil > sup.maxRecoil, 'recoil scales up to super and crit');

    assert(weak.maxFlash > 0 && norm.maxFlash > weak.maxFlash, 'white flash scales with intensity');
    assert(crit.maxScreenFlash > 0, 'critical hit triggers CD.fx.flash');
    assert.strictEqual(norm.maxScreenFlash, 0, 'normal hit does not trigger full-screen flash');
    assert.strictEqual(sup.maxScreenFlash, 0, 'super hit does not trigger full-screen flash');

    // Hit-stop scaling: weak 0, normal 2 (+9=11), super 4 (+9=13), crit 5 (+9=14)
    assert.strictEqual(norm.frames - weak.frames, 5, 'normal hit has 2 hit-stop + 9 recoil vs weak 6 recoil');
    assert.strictEqual(sup.frames - norm.frames, 2, 'super hit adds 2 more hit-stop frames than normal (4 vs 2)');
    assert.strictEqual(crit.frames - sup.frames, 1, 'critical hit adds 1 more hit-stop frame than super (5 vs 4)');
  } finally {
    CD.audio.sfx = origSfx;
  }
}

// ---- 3. White tint flash renders visible tinted sprite (never hides it) & HUD stays unshaken ----
{
  const h = reset(3);
  const CD = h.CD;
  const { Surface, W, H: SH, R, G, B } = CD.gfx;
  const { sc } = makeBattleScene(h);

  // Draw baseline enemy sprite vs flashed enemy sprite
  const base = new Surface(W, SH);
  sc.t = 0; sc.shake = 0; sc.spr[1].flash = 0;
  sc.draw(base);

  const flashed = new Surface(W, SH);
  sc.t = 0; sc.shake = 0; sc.spr[1].flash = 1;
  sc.draw(flashed);

  // Enemy sprite region around (150..214, 7..70): flashed should be brighter/whiter, not hidden
  let whitePixels = 0, changedPixels = 0;
  for (let y = 10; y < 68; y++) {
    for (let x = 152; x < 212; x++) {
      const a = base.get(x, y), b = flashed.get(x, y);
      if (a !== b) {
        changedPixels++;
        if (R(b) >= 250 && G(b) >= 250 && B(b) >= 250) whitePixels++;
      }
    }
  }
  assert(changedPixels > 100, 'enemy sprite pixels change during white tint flash');
  assert(whitePixels > 100, 'enemy sprite flashes white instead of disappearing');

  // Same check for player back sprite (scaled blit)
  sc.spr[1].flash = 0;
  const pBase = new Surface(W, SH);
  sc.t = 0; sc.spr[0].flash = 0;
  sc.draw(pBase);

  const pFlashed = new Surface(W, SH);
  sc.t = 0; sc.spr[0].flash = 1;
  sc.draw(pFlashed);

  let pWhite = 0;
  for (let y = 40; y < 110; y++) {
    for (let x = 24; x < 104; x++) {
      const a = pBase.get(x, y), b = pFlashed.get(x, y);
      if (a !== b && R(b) >= 250 && G(b) >= 250 && B(b) >= 250) pWhite++;
    }
  }
  assert(pWhite > 100, 'player sprite flashes white via blitScaled tint instead of disappearing');

  // Arena shake must NOT shake HUD boxes (enemy HUD: x=6..116, y=6..32; player HUD: x=124..234, y=74..108)
  sc.spr[0].flash = 0; sc.spr[1].flash = 0;
  const still = new Surface(W, SH);
  sc.t = 1; sc.shake = 0;
  sc.draw(still);

  const shaken = new Surface(W, SH);
  sc.t = 1; sc.shake = 4; // sin(2 * 1.7) * 4 != 0
  sc.draw(shaken);

  let enemyHudDiff = 0;
  for (let y = 7; y < 31; y++) for (let x = 7; x < 115; x++) if (still.get(x, y) !== shaken.get(x, y)) enemyHudDiff++;
  let playerHudDiff = 0;
  for (let y = 75; y < 107; y++) for (let x = 125; x < 233; x++) if (still.get(x, y) !== shaken.get(x, y)) playerHudDiff++;
  assert.strictEqual(enemyHudDiff, 0, 'enemy HUD frame does not shake during arena shake');
  assert.strictEqual(playerHudDiff, 0, 'player HUD frame does not shake during arena shake');
}

// ---- 4. battleAnims === false keeps audio, short white flash, recoil, and eased HP drain ----
{
  const h = reset(4);
  const CD = h.CD;
  const { sc } = makeBattleScene(h);
  CD.state.options.battleAnims = false;
  const calls = [];
  const origSfx = CD.audio.sfx;
  CD.audio.sfx = name => { calls.push(name); };
  try {
    // playFx returns immediately when battleAnims is off
    const fxFrames = runGen(CD.battleScene.playFx(sc, 'steam', 0, 'STEAM', true));
    assert.strictEqual(fxFrames, 0, 'playFx skips move animation when battleAnims is false');

    // playHit still plays audio, white tint flash, and recoil cleanly
    let maxFlash = 0, maxRecoil = 0;
    const hitFrames = runGen(CD.battleScene.playHit(sc, { t: 'hit', side: 1, eff: 2, crit: true }), () => {
      maxFlash = Math.max(maxFlash, sc.spr[1].flash);
      maxRecoil = Math.max(maxRecoil, Math.abs(sc.spr[1].x));
      assert.strictEqual(sc.shake, 0, 'screen shake stays off when battleAnims is false');
      assert.strictEqual(CD.fx.flash, 0, 'screen flash stays off when battleAnims is false');
    });
    assert(hitFrames > 0 && hitFrames <= 6, 'battleAnims === false runs short hit feedback');
    assert(maxFlash > 0 && maxRecoil > 0, 'battleAnims === false preserves white flash and recoil');
    assert(calls.includes('hitcrit'), 'battleAnims === false preserves hit audio');

    // hpTo still eases HP and emits hptick
    calls.length = 0;
    const startHp = sc.shown[1].hp;
    const targetHp = Math.max(1, Math.floor(startHp / 2));
    const hpFrames = runGen(CD.battleScene.hpTo(sc, 1, targetHp));
    assert(hpFrames > 1, 'hpTo still animates smoothly when battleAnims is false');
    assert.strictEqual(sc.shown[1].hp, targetHp, 'hpTo lands on exact target HP');
    assert(calls.includes('hptick'), 'hpTo still plays hptick when battleAnims is false');
  } finally {
    CD.audio.sfx = origSfx;
  }
}

// ---- 5. Default forward lunge for damaging moves vs explicit anim.lunge vs status moves ----
{
  const h = reset(5);
  const CD = h.CD;
  const { sc } = makeBattleScene(h);

  const trackMaxX = (animName, damaging) => {
    let maxX = 0;
    runGen(CD.battleScene.playFx(sc, animName, 0, 'STEAM', damaging), () => {
      maxX = Math.max(maxX, sc.spr[0].x);
    });
    assert.strictEqual(sc.spr[0].x, 0, 'playFx resets attacker spr.x to 0');
    return maxX;
  };

  // 'steam' has no explicit lunge -> damaging move gets default lunge (~8px), status move gets 0
  const defaultLunge = trackMaxX('steam', true);
  const statusNoLunge = trackMaxX('smoke', false);
  const tackleLunge = trackMaxX('bump', true);
  const dashLunge = trackMaxX('dash', true);

  assert(defaultLunge > 0 && defaultLunge < tackleLunge, 'damaging move without anim.lunge gets default forward lunge');
  assert.strictEqual(statusNoLunge, 0, 'status move without anim.lunge does not lunge');
  assert.strictEqual(tackleLunge, 10, 'explicit tackle lunge amplitude preserved');
  assert.strictEqual(dashLunge, 16, 'explicit dash lunge amplitude preserved');
}

// ---- 6. Additive miss event in battle.js and dodge/SFX playback in battlescene.js ----
{
  const h = reset(6);
  const CD = h.CD;
  const origSfx = CD.audio.sfx;
  try {
    // Force rnd() to return 0.999 so a 95%-accuracy move misses deterministically
    CD.rng = () => 0.999;
    const a = CD.train.make(1, 15, { moves: ['Coal Throw'] }); // acc 95
    const d = CD.train.make(7, 15, { moves: ['Coal Throw'] });
    const b = CD.battle.create([a], [d]);
    const events = CD.battle.runTurn(b, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });

    const missIdx = events.findIndex(e => e.t === 'miss');
    const missTextIdx = events.findIndex(e => e.t === 'text' && e.s.includes('attack missed!'));
    assert(missIdx >= 0, 'battle.js emits { t: "miss" } event on miss');
    assert.strictEqual(missTextIdx, missIdx + 1, 'miss event is emitted immediately before miss text');
    assert(events[missIdx].side === 0 || events[missIdx].side === 1, 'miss event carries defender side');

    // Verify battlescene.js playback handles miss with audio + dodge offset
    const { sc } = makeBattleScene(h);
    const sfxCalls = [];
    CD.audio.sfx = name => { sfxCalls.push(name); };
    let maxDodge = 0;
    runGen(CD.battleScene.play(sc, b, [{ t: 'miss', side: 1 }]), () => {
      maxDodge = Math.max(maxDodge, Math.abs(sc.spr[1].x));
    });
    assert.deepStrictEqual(sfxCalls, ['miss'], 'miss event plays miss audio');
    assert(maxDodge > 0, 'miss event nudges defender with a dodge offset');
    assert.strictEqual(sc.spr[1].x, 0, 'defender spr.x resets to 0 after dodge');
  } finally {
    CD.audio.sfx = origSfx;
  }
}

// ---- 7. Procedural battle SFX safety (headless, muted) and mock AudioContext synthesis ----
{
  // Headless (no AudioContext) & muted: must never throw
  const headless = reset(7);
  try {
    assert.doesNotThrow(() => {
      headless.CD.audio.sfx('hitcrit');
      headless.CD.audio.sfx('miss');
      headless.CD.audio.sfx('hptick');
      headless.CD.audio.setMuted(true);
      headless.CD.audio.sfx('hitcrit');
      headless.CD.audio.sfx('miss');
      headless.CD.audio.sfx('hptick');
    }, 'new battle SFX are safe when headless or muted');
  } finally {
    headless.CD.audio.setMuted(false);
  }

  // Mock AudioContext: verify oscillators & noise buffers are created cleanly
  const audio = H.load({ seed: 8 });
  audio.ctx.setInterval = () => 0;
  audio.ctx.setTimeout = () => 0;
  const makeParam = v => ({
    value: v,
    calls: [],
    setValueAtTime(val, t) { this.calls.push({ fn: 'setValueAtTime', val, t }); },
    linearRampToValueAtTime(val, t) { this.calls.push({ fn: 'linearRampToValueAtTime', val, t }); },
    exponentialRampToValueAtTime(val, t) { this.calls.push({ fn: 'exponentialRampToValueAtTime', val, t }); },
    setTargetAtTime(val, t, tc) { this.calls.push({ fn: 'setTargetAtTime', val, t, tc }); },
  });
  let oscCount = 0, bufCount = 0;
  audio.ctx.AudioContext = class {
    constructor() { this.currentTime = 1; this.destination = {}; this.sampleRate = 32; this.state = 'running'; }
    createGain() { return { gain: makeParam(1), connect() {}, disconnect() {} }; }
    createBiquadFilter() { return { type: '', frequency: makeParam(350), connect() {} }; }
    createPeriodicWave() { return {}; }
    createBuffer(c, l) { return { getChannelData: () => new Float32Array(l) }; }
    createBufferSource() { bufCount++; return { buffer: null, loop: false, connect() {}, start() {}, stop() {} }; }
    createOscillator() { oscCount++; return { type: '', frequency: makeParam(440), setPeriodicWave() {}, connect() {}, start() {}, stop() {} }; }
  };
  audio.CD.audio.unlock();

  const b0 = { osc: oscCount, buf: bufCount };
  audio.CD.audio.sfx('hitcrit');
  assert(oscCount > b0.osc && bufCount > b0.buf, 'hitcrit synthesizes both pulse tones and noise shatter');

  const b1 = { osc: oscCount, buf: bufCount };
  audio.CD.audio.sfx('miss');
  assert(oscCount > b1.osc && bufCount > b1.buf, 'miss synthesizes swept noise whoosh and tone');

  const b2 = { osc: oscCount, buf: bufCount };
  audio.CD.audio.sfx('hptick');
  assert(oscCount > b2.osc, 'hptick synthesizes a short pulse tick');

  // Muted should produce zero nodes
  audio.CD.audio.setMuted(true);
  const b3 = { osc: oscCount, buf: bufCount };
  audio.CD.audio.sfx('hitcrit');
  audio.CD.audio.sfx('miss');
  audio.CD.audio.sfx('hptick');
  assert.strictEqual(oscCount, b3.osc, 'muted sfx creates no oscillators');
  assert.strictEqual(bufCount, b3.buf, 'muted sfx creates no noise sources');
}

// ---- 8. Ease-out HP drain curve, damage-scaled hptick cadence, and low-HP red pulse ----
{
  const h = reset(9);
  const CD = h.CD;
  const { sc } = makeBattleScene(h);
  const maxHp = sc.shown[1].t.stats.hp;
  const ticks = [];
  const origSfx = CD.audio.sfx;
  CD.audio.sfx = name => { if (name === 'hptick') ticks.push(1); };
  try {
    // Heavy damage (80% of max HP): verify ease-out curve and high tick count
    sc.shown[1].hp = maxHp;
    const targetHeavy = Math.floor(maxHp * 0.2);
    const samples = [];
    const framesHeavy = runGen(CD.battleScene.hpTo(sc, 1, targetHeavy), () => { samples.push(sc.shown[1].hp); });
    const heavyTicks = ticks.length;
    assert.strictEqual(framesHeavy, 30, 'hpTo drains over ~0.5s (30 frames)');
    assert.strictEqual(sc.shown[1].hp, targetHeavy, 'hpTo reaches exact target HP');
    const midDrop = maxHp - samples[14];
    const totalDrop = maxHp - targetHeavy;
    assert(midDrop > totalDrop * 0.75, 'ease-out curve completes most of the drain in the first half');

    // Low damage (15% of max HP): fewer hptick ticks than heavy damage
    ticks.length = 0;
    sc.shown[1].hp = maxHp;
    runGen(CD.battleScene.hpTo(sc, 1, Math.floor(maxHp * 0.85)));
    const lowTicks = ticks.length;
    assert(lowTicks > 0 && heavyTicks > lowTicks, `hptick cadence scales with damage (${heavyTicks} > ${lowTicks})`);

    // Healing: should NOT play hptick
    ticks.length = 0;
    sc.shown[1].hp = Math.floor(maxHp * 0.5);
    runGen(CD.battleScene.hpTo(sc, 1, maxHp));
    assert.strictEqual(ticks.length, 0, 'healing HP does not play hptick');
    assert.strictEqual(sc.shown[1].hp, maxHp, 'healing reaches exact target HP');

    // Low-HP pulse in hpBar: static above 25%, 60-frame pulse below 25%, 30-frame rapid pulse below 10%
    const { Surface } = CD.gfx;
    const renderBar = (frac, tick) => {
      const s = new Surface(100, 12);
      CD.battleScene.hpBar(s, 4, 4, 80, frac, tick);
      return s;
    };

    // Above 25%: no pulse (tick 0 === tick 30)
    assert.deepStrictEqual(renderBar(0.5, 0).data, renderBar(0.5, 30).data, 'HP bar above 25% does not pulse');

    // Below 25% (e.g. 20%): 60-frame cycle -> trough at 0, peak at 30, back to trough at 60
    const low0 = renderBar(0.2, 0);
    const low30 = renderBar(0.2, 30);
    const low60 = renderBar(0.2, 60);
    assert.notDeepStrictEqual(low0.data, low30.data, 'HP bar below 25% pulses red at half-cycle (frame 30)');
    assert.deepStrictEqual(low0.data, low60.data, 'HP bar below 25% completes pulse cycle in 60 frames');

    // Below 10% (e.g. 8%): 30-frame cycle -> trough at 0, peak at 15, back to trough at 30
    const crit0 = renderBar(0.08, 0);
    const crit15 = renderBar(0.08, 15);
    const crit30 = renderBar(0.08, 30);
    assert.notDeepStrictEqual(crit0.data, crit15.data, 'HP bar below 10% pulses rapidly at frame 15');
    assert.deepStrictEqual(crit0.data, crit30.data, 'HP bar below 10% completes rapid pulse cycle in 30 frames');
  } finally {
    CD.audio.sfx = origSfx;
  }
}

console.log('battle-impact.test: ok');
