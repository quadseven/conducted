// Headless tests for Copper master mute ramping, muted sequencer jingle timing,
// zero-node muted playback, and wired SFX callers (railswitch, partyui, town).
'use strict';
const assert = require('assert');
const H = require('./harness.js');

// ---- 1. Smooth 15 ms master mute ramp on full AudioParam ----
{
  const audio = H.load();
  audio.ctx.setInterval = () => 0;
  audio.ctx.setTimeout = () => 0;

  let mockCtx = null;
  const gains = [];
  const makeFullParam = initial => {
    const calls = [];
    const param = {
      value: initial,
      calls,
      cancelScheduledValues(time) { calls.push({ fn: 'cancelScheduledValues', time }); },
      setValueAtTime(value, time) { this.value = value; calls.push({ fn: 'setValueAtTime', value, time }); },
      linearRampToValueAtTime(value, time) { this.value = value; calls.push({ fn: 'linearRampToValueAtTime', value, time }); },
      setTargetAtTime(value, time, tc) { calls.push({ fn: 'setTargetAtTime', value, time, tc }); },
    };
    return param;
  };

  audio.ctx.AudioContext = class {
    constructor() {
      mockCtx = this;
      this.currentTime = 2.5;
      this.destination = {};
      this.sampleRate = 32;
      this.state = 'running';
    }
    createGain() {
      const node = { gain: makeFullParam(1), connect() {}, disconnect() {} };
      gains.push(node);
      return node;
    }
    createBiquadFilter() { return { frequency: makeFullParam(350), connect() {} }; }
    createPeriodicWave() { return {}; }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  };

  audio.CD.audio.unlock();
  const master = gains[0];
  assert.strictEqual(master.gain.value, 0.6, 'master gain initializes to 0.6 when unmuted');

  audio.CD.audio.setMuted(true);
  assert.strictEqual(audio.CD.audio.muted, true, 'setMuted(true) sets muted flag');
  assert.strictEqual(master.gain.calls.length, 3, 'setMuted(true) schedules 3 AudioParam calls');
  assert.deepStrictEqual(master.gain.calls[0], { fn: 'cancelScheduledValues', time: 2.5 });
  assert.deepStrictEqual(master.gain.calls[1], { fn: 'setValueAtTime', value: 0.6, time: 2.5 });
  assert.strictEqual(master.gain.calls[2].fn, 'linearRampToValueAtTime');
  assert.strictEqual(master.gain.calls[2].value, 0);
  assert(Math.abs(master.gain.calls[2].time - 2.515) <= 1e-12, 'mute ramp finishes after 15 ms');

  mockCtx.currentTime = 4.0;
  master.gain.calls.length = 0;
  audio.CD.audio.setMuted(false);
  assert.strictEqual(audio.CD.audio.muted, false, 'setMuted(false) clears muted flag');
  assert.strictEqual(master.gain.calls.length, 3, 'setMuted(false) schedules 3 AudioParam calls');
  assert.deepStrictEqual(master.gain.calls[0], { fn: 'cancelScheduledValues', time: 4.0 });
  assert.deepStrictEqual(master.gain.calls[1], { fn: 'setValueAtTime', value: 0, time: 4.0 });
  assert.strictEqual(master.gain.calls[2].fn, 'linearRampToValueAtTime');
  assert.strictEqual(master.gain.calls[2].value, 0.6);
  assert(Math.abs(master.gain.calls[2].time - 4.015) <= 1e-12, 'unmute ramp finishes after 15 ms');
}

// ---- 2. Minimal mock AudioParam fallback (no scheduling methods) ----
{
  const audio = H.load();
  audio.ctx.setInterval = () => 0;
  const gains = [];
  audio.ctx.AudioContext = class {
    constructor() { this.destination = {}; this.sampleRate = 32; this.state = 'running'; }
    createGain() { const node = { gain: { value: 0 }, connect() {} }; gains.push(node); return node; }
    createBiquadFilter() { return { frequency: {}, connect() {} }; }
    createPeriodicWave() { return {}; }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  };

  audio.CD.audio.unlock();
  assert.strictEqual(gains[0].gain.value, 0.6, 'minimal mock initializes master gain to 0.6');
  audio.CD.audio.setMuted(true);
  assert.strictEqual(gains[0].gain.value, 0, 'minimal mock falls back to master.gain.value = 0');
  audio.CD.audio.setMuted(false);
  assert.strictEqual(gains[0].gain.value, 0.6, 'minimal mock falls back to master.gain.value = 0.6');
}

// ---- 3. Muted sequencer timing: jingle completes, resumes song, allocates zero nodes ----
{
  const audio = H.load();
  let pumpFn = null;
  const timeouts = [];
  audio.ctx.setInterval = fn => { pumpFn = fn; return 0; };
  audio.ctx.setTimeout = (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; };

  let mockCtx = null;
  let oscCount = 0;
  let bufCount = 0;
  const makeParam = initial => ({
    value: initial,
    cancelScheduledValues() {},
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    setTargetAtTime() {},
  });

  audio.ctx.AudioContext = class {
    constructor() {
      mockCtx = this;
      this.currentTime = 1.0;
      this.destination = {};
      this.sampleRate = 32;
      this.state = 'running';
    }
    createGain() { return { gain: makeParam(1), connect() {}, disconnect() {} }; }
    createBiquadFilter() { return { type: '', frequency: makeParam(350), connect() {} }; }
    createPeriodicWave() { return {}; }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
    createOscillator() {
      oscCount++;
      return {
        type: '',
        frequency: makeParam(440),
        setPeriodicWave() {},
        connect() {},
        start() {},
        stop() {},
      };
    }
    createBufferSource() {
      bufCount++;
      return { buffer: null, loop: false, connect() {}, start() {}, stop() {} };
    }
  };

  audio.CD.audio.define('short_muted_jingle', {
    bpm: 240,
    loop: false,
    ch: ['o5 l8 c e g', 'l8 k s h'],
  });

  audio.CD.audio.unlock();
  assert.strictEqual(typeof pumpFn, 'function', 'ensure() registers pump interval');

  audio.CD.audio.music('piston');
  audio.CD.audio.setMuted(true);
  oscCount = 0;
  bufCount = 0;
  timeouts.length = 0;

  audio.CD.audio.jingle('short_muted_jingle');
  assert.strictEqual(audio.CD.audio.current, 'short_muted_jingle', 'jingle becomes active song while muted');

  // Advance clock across the jingle duration (1.5 beats at 240 bpm = 0.375s)
  for (let step = 0; step < 6; step++) {
    mockCtx.currentTime += 0.1;
    pumpFn();
  }
  assert.strictEqual(oscCount, 0, 'muted jingle allocates zero oscillator nodes');
  assert.strictEqual(bufCount, 0, 'muted jingle allocates zero buffer source nodes');

  // Find and fire the jingle completion timeout (not the 800ms disconnect timeout)
  const resumeTimer = timeouts.find(t => t.ms !== 800);
  assert(resumeTimer, 'muted non-looping jingle schedules resumeAfterJingle timeout');
  resumeTimer.fn();
  assert.strictEqual(audio.CD.audio.current, 'piston', 'jingle completion resumes queued area music while muted');

  // Pumping resumed area music while still muted still allocates zero nodes
  mockCtx.currentTime += 0.2;
  pumpFn();
  assert.strictEqual(oscCount, 0, 'resumed song allocates zero oscillator nodes while muted');
  assert.strictEqual(bufCount, 0, 'resumed song allocates zero buffer source nodes while muted');

  // Unmuting resumes normal voice node allocation on the next pump
  audio.CD.audio.setMuted(false);
  mockCtx.currentTime += 0.25;
  pumpFn();
  assert(oscCount > 0, 'unmuting resumes oscillator node allocation for area music');

  // Verify active SFX cases synthesize nodes and removed dead case 'water' does not
  oscCount = 0; bufCount = 0;
  audio.CD.audio.sfx('item');
  assert(oscCount >= 4, 'sfx("item") synthesizes chime tones');

  oscCount = 0; bufCount = 0;
  audio.CD.audio.sfx('steam');
  assert.strictEqual(bufCount, 1, 'sfx("steam") synthesizes steam noise');

  oscCount = 0; bufCount = 0;
  audio.CD.audio.sfx('buzz');
  assert.strictEqual(bufCount, 1, 'sfx("buzz") synthesizes switch buzz noise');

  oscCount = 0; bufCount = 0;
  audio.CD.audio.sfx('water');
  assert.strictEqual(oscCount, 0, 'removed sfx("water") allocates zero oscillators');
  assert.strictEqual(bufCount, 0, 'removed sfx("water") allocates zero buffer sources');
}

// ---- 4. Gameplay SFX callers: railswitch.js, partyui.js, town.js ----
{
  const h = H.load({ seed: 11 });
  const C = h.CD;
  const heard = [];
  const origSfx = C.audio.sfx;
  C.audio.sfx = (name, arg) => {
    heard.push(name);
    return origSfx(name, arg);
  };

  // 4a. railswitch.js emits 'buzz' on switch flip
  {
    C.newState();
    const g = C.gyms.byBadge('harbor');
    const sw = g.puzzle.switches[0];
    heard.length = 0;
    const flipped = C.railSwitch.onArrive(C.state, g.map, sw.x, sw.y);
    assert.strictEqual(flipped, true, 'railSwitch.onArrive flips switch');
    assert.deepStrictEqual(heard, ['buzz'], 'railSwitch.onArrive emits buzz SFX');
  }

  // 4b. partyui.js emits 'item' for field repel and escape items
  {
    C.newState();
    C.state.flags.gotStarter = true;
    C.state.party.push(C.train.make(1, 10));
    C.state.bag = { repel: 1, escape: 1 };
    C.state.lastHeal = { map: 'HarborDepot', x: 5, y: 4 };
    C.overworld.enterMap('Route1', 9, 20, 'up', { quiet: true });
    if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
    h.step(2);

    // Use TRACK HORN (repel) from fieldBag
    heard.length = 0;
    C.engine.spawn(C.bagScreen.fieldBag(), 'test-bag-repel');
    assert(h.until(() => h.top() instanceof C.bagScreen.BagList, 300), 'BagList opens for repel');
    h.press('a', 4); // pick repel (index 0)
    assert(h.until(() => h.top() instanceof C.ui.Choice, 300), 'USE/TOSS/CANCEL opens for repel');
    heard.length = 0;
    h.press('a', 4); // USE
    assert(h.until(() => C.state.repel > 0, 300), 'repel activates');
    assert(heard.includes('item'), `field repel emits item SFX (heard: ${heard.join(', ')})`);

    // Dismiss repel message and use ESCAPE TICKET (escape, now index 0)
    assert(h.until(() => h.top() instanceof C.bagScreen.BagList, 500, 'a'), 'BagList re-opens after repel');
    h.press('a', 4); // pick escape
    assert(h.until(() => h.top() instanceof C.ui.Choice, 300), 'USE/TOSS/CANCEL opens for escape');
    heard.length = 0;
    h.press('a', 4); // USE
    assert(h.until(() => C.state.map === 'HarborDepot', 600, 'a'), 'escape ticket warps to lastHeal');
    assert(heard.includes('item'), `field escape emits item SFX (heard: ${heard.join(', ')})`);
    assert(h.settle(500), 'bag screen settles after escape warp');
  }

  // 4c. town.js emits 'steam' during Depot train servicing
  {
    while (C.engine.top() && C.engine.top() !== C.overworld.scene) C.engine.remove(C.engine.top());
    C.newState();
    C.state.flags.gotStarter = true;
    const t1 = C.train.make(1, 10);
    const t2 = C.train.make(4, 10);
    t1.hp = 2;
    t2.hp = 3;
    C.state.party.push(t1, t2);
    C.overworld.enterMap('HarborDepot', 5, 3, 'up', { quiet: true });
    if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
    h.step(2);

    h.press('a', 4);
    assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'HarborDepot nurse prompts YES/NO');
    heard.length = 0;
    h.press('a', 4); // YES
    assert(h.until(() => C.ow.locked === 0 && h.top() === C.overworld.scene, 1500, 'a'), 'HarborDepot nurse finishes servicing');
    const steamCount = heard.filter(name => name === 'steam').length;
    assert.strictEqual(steamCount, 2, `Depot nurse emits steam SFX once per party train (got ${steamCount})`);
  }
}

console.log('audio-mute-sfx.test: ok');
