// Every song compiles; in looping songs all channels share one loop length and
// loop point, so parts never drift apart after the first repeat.
'use strict';
const assert = require('assert');
const H = require('./harness.js');
const h = H.load();
const songs = h.CD.audio.songs;
assert.strictEqual(typeof h.CD.audio.playMusic, 'function', 'manager exposes playMusic');
assert.strictEqual(typeof h.CD.audio.stopMusic, 'function', 'manager exposes stopMusic');
assert.strictEqual(typeof h.CD.audio.playSfx, 'function', 'manager exposes playSfx');
h.CD.audio.setMuted(true);
assert.strictEqual(h.store.get('conducted.audio.muted'), 'true', 'mute preference is persisted');
const reloaded = H.load({ store: h.store });
assert.strictEqual(reloaded.CD.audio.muted, true, 'mute preference is restored on startup');
reloaded.CD.audio.setMuted(false);
assert.strictEqual(reloaded.store.get('conducted.audio.muted'), 'false', 'unmute preference is persisted');
reloaded.CD.audio.playMusic('piston');
assert.strictEqual(reloaded.CD.audio.current, 'piston', 'playMusic queues music before a user gesture');
reloaded.CD.audio.stopMusic();
assert.strictEqual(reloaded.CD.audio.current, null, 'stopMusic clears queued music');
reloaded.CD.overworld.enterMap('Route1', 10, 10, 'down', { quiet: true });
assert.strictEqual(reloaded.CD.audio.current, 'route1', 'map transitions select the destination music');
const ids = Object.keys(songs);
assert(ids.length >= 9, 'songs defined');
const maps = Object.values(h.CD.world.maps);
for (const map of maps) {
  assert(map.music, `${map.id} has location music`);
  assert(songs[map.music], `${map.id} references a defined song: ${map.music}`);
}
for (const id of ['title', 'lab', 'piston', 'route1', 'harbor', 'depot', 'gym', 'wild', 'trainer', 'leader', 'victoryWild', 'victoryTrainer', 'heal', 'levelup', 'caught', 'champion']) {
  assert(songs[id], `required music or event cue exists: ${id}`);
}
assert.strictEqual(songs.champion.loop, false, 'champion fanfare is non-looping');
const fs = require('fs');
const path = require('path');
const assetMap = fs.readFileSync(path.join(__dirname, '..', 'AUDIO_ASSET_MAP.md'), 'utf8');
for (const id of ids) assert(assetMap.includes(`\`${id}\``), `asset map documents ${id}`);
for (const id of ids) {
  const s = songs[id];
  assert(s.chans.length >= 2, id + ' has parts');
  for (const c of s.chans) assert(c.ev.length > 0, id + ' channel has notes');
  if (!s.loop) continue;
  const L = s.chans.map(c => +(c.len - c.loopAt).toFixed(4));
  const A = s.chans.map(c => +c.loopAt.toFixed(4));
  assert(L.every(x => x === L[0]), `${id} loop lengths match: ${L.join(', ')}`);
  assert(A.every(x => x === A[0]), `${id} loop points match: ${A.join(', ')}`);
}
// the MML reader
const c = h.CD.audio.compile('o4 l8 c d e4. [f g]2 | r2 c+ d-');
assert.strictEqual(c.ev[0].midi, 60, 'c4 is middle C');
assert.strictEqual(c.ev[2].dur, 1.5, 'dotted quarter');
assert.strictEqual(c.ev.filter(e => e.midi === 65).length, 2, 'repeat plays twice');
assert.strictEqual(c.loopAt, 4.5, 'loop point after the repeat (0.5+0.5+1.5+4x0.5 beats)');
assert.strictEqual(c.ev[c.ev.length - 1].midi, 61, 'd- is c#');

// Headless tone() envelope regression tests: no release gain spike to default 1.0,
// monotonic timestamps for short notes, and release setTargetAtTime(0, when + dur, rel) last.
{
  const audio = H.load();
  let pumpFn = null;
  audio.ctx.setInterval = fn => { pumpFn = fn; return 0; };
  audio.ctx.setTimeout = () => 0;

  const makeParam = defaultValue => {
    const calls = [];
    return {
      value: defaultValue,
      calls,
      setValueAtTime(value, time) { calls.push({ fn: 'setValueAtTime', value, time }); },
      linearRampToValueAtTime(value, time) { calls.push({ fn: 'linearRampToValueAtTime', value, time }); },
      exponentialRampToValueAtTime(value, time) { calls.push({ fn: 'exponentialRampToValueAtTime', value, time }); },
      setTargetAtTime(value, time, timeConstant) { calls.push({ fn: 'setTargetAtTime', value, time, timeConstant }); },
    };
  };

  let mockCtx = null;
  const oscillators = [];
  audio.ctx.AudioContext = class {
    constructor() {
      mockCtx = this;
      this.currentTime = 10;
      this.destination = { kind: 'destination' };
      this.sampleRate = 32;
      this.state = 'running';
    }
    createGain() {
      return {
        kind: 'gain',
        gain: makeParam(1.0),
        connectedTo: [],
        connect(dest) { this.connectedTo.push(dest); },
        disconnect() {},
      };
    }
    createBiquadFilter() { return { kind: 'filter', type: '', frequency: makeParam(350), connect() {} }; }
    createPeriodicWave() { return {}; }
    createBuffer(channels, length) { return { getChannelData: () => new Float32Array(length) }; }
    createBufferSource() { return { kind: 'buffer', buffer: null, loop: false, connect() {}, start() {}, stop() {} }; }
    createOscillator() {
      const osc = {
        kind: 'oscillator',
        type: '',
        frequency: makeParam(440),
        connectedTo: [],
        startTime: null,
        stopTime: null,
        setPeriodicWave() {},
        connect(dest) { this.connectedTo.push(dest); },
        start(t) { this.startTime = t; },
        stop(t) { this.stopTime = t; },
      };
      oscillators.push(osc);
      return osc;
    }
  };

  const toneVoicesSince = startIdx => oscillators
    .slice(startIdx)
    .filter(osc => {
      if (osc.connectedTo.length !== 1) return false;
      const g = osc.connectedTo[0];
      if (g.kind !== 'gain' || !g.connectedTo.every(d => d.kind === 'gain')) return false;
      // Exclude drum() oscillators, which shape gain with exponentialRampToValueAtTime.
      return !g.gain.calls.some(call => call.fn === 'exponentialRampToValueAtTime');
    })
    .map(osc => ({ osc, gain: osc.connectedTo[0], calls: osc.connectedTo[0].gain.calls }));

  const assertToneEnvelope = (voice, expectedPeak, label) => {
    const calls = voice.calls;
    assert(calls.length >= 3, `${label}: expected at least 3 gain calls, got ${calls.length}`);
    assert.strictEqual(calls[0].fn, 'setValueAtTime', `${label}: starts with setValueAtTime`);
    assert.strictEqual(calls[0].value, 0, `${label}: starts from silence`);
    assert.strictEqual(calls[1].fn, 'linearRampToValueAtTime', `${label}: attacks with linearRampToValueAtTime`);
    const peak = expectedPeak !== null ? expectedPeak : calls[1].value;
    assert(Math.abs(calls[1].value - peak) <= 1e-12, `${label}: attack reaches peak (${calls[1].value} vs ${peak})`);
    for (let i = 0; i < calls.length; i++) {
      assert(calls[i].value <= peak + 1e-12, `${label}: call ${i} (${calls[i].fn}) gain ${calls[i].value} exceeds peak ${peak}`);
      if (i > 0) assert(calls[i].time >= calls[i - 1].time, `${label}: timestamps must be monotonically ordered (${calls[i - 1].time} -> ${calls[i].time})`);
    }
    const last = calls[calls.length - 1];
    assert.strictEqual(last.fn, 'setTargetAtTime', `${label}: release runs last via setTargetAtTime`);
    assert.strictEqual(last.value, 0, `${label}: release targets silence`);
    assert(Math.abs((last.time + last.timeConstant * 6) - voice.osc.stopTime) <= 1e-9, `${label}: release starts at when + dur matching stop time`);
  };

  audio.CD.audio.unlock();
  assert.strictEqual(typeof pumpFn, 'function', 'ensure() schedules pump interval');

  // 1. Short SFX: sfx('text') has dur === 0.02, peak === 0.18 * 0.12
  {
    const before = oscillators.length;
    audio.CD.audio.sfx('text');
    const voices = toneVoicesSince(before);
    assert.strictEqual(voices.length, 1, 'sfx("text") creates one tone voice');
    const peak = 0.18 * 0.12;
    const when = mockCtx.currentTime + 0.01;
    assertToneEnvelope(voices[0], peak, 'sfx("text")');
    assert.strictEqual(voices[0].calls.length, 3, 'sfx("text") skips sustain decay when dur <= 0.02');
    assert(Math.abs(voices[0].calls[1].time - (when + 0.006)) <= 1e-12, 'sfx("text") attack finishes at when + 0.006');
    assert(Math.abs(voices[0].calls[2].time - (when + 0.02)) <= 1e-12, 'sfx("text") release starts at when + dur');
    assert.strictEqual(voices[0].calls[2].timeConstant, 0.03, 'sfx("text") uses default release time constant');
  }

  // 2. Multi-voice cry(): 3 chord voices with vibrato
  {
    const before = oscillators.length;
    audio.CD.audio.cry(1, 'STEAM');
    const voices = toneVoicesSince(before);
    assert.strictEqual(voices.length, 3, 'cry() creates three tone chord voices');
    const peak = 0.45 * 0.12;
    voices.forEach((voice, idx) => {
      assertToneEnvelope(voice, peak, `cry() voice ${idx}`);
      assert.strictEqual(voice.calls.length, 4, `cry() voice ${idx} includes sustain decay`);
    });
  }

  // 3. Music notes scheduled by pump() (production song + ultra-short note clamping)
  {
    const before = oscillators.length;
    audio.CD.audio.music('piston');
    pumpFn();
    const voices = toneVoicesSince(before);
    assert(voices.length > 0, 'pump() schedules tone voices for music');
    voices.forEach((voice, idx) => assertToneEnvelope(voice, null, `pump("piston") voice ${idx}`));
  }
  {
    audio.CD.audio.define('short_note_regression', { bpm: 600, loop: false, ch: ['o5 v10 q1 l32 c c', 'o4 v8 q4 l16 g'] });
    const before = oscillators.length;
    audio.CD.audio.music('short_note_regression');
    pumpFn();
    const voices = toneVoicesSince(before);
    assert(voices.length >= 2, 'pump() schedules short-note test song');
    voices.forEach((voice, idx) => {
      assertToneEnvelope(voice, null, `pump("short_note_regression") voice ${idx}`);
      const dur = voice.calls[voice.calls.length - 1].time - voice.calls[0].time;
      if (dur < 0.006) {
        assert(Math.abs(voice.calls[1].time - (voice.calls[0].time + dur)) <= 1e-12, 'attack end time clamps to when + dur for dur < 0.006');
        assert.strictEqual(voice.calls.length, 3, 'sustain decay skipped when dur < 0.006');
      }
    });
  }
}

// Lazy MML channel compilation, memoization, defensive snapshotting, and jingleSeconds.
{
  const lazy = H.load();
  const lazySongs = lazy.CD.audio.songs;

  // 1. Custom MML input is not compiled during define(), compiles once on first .chans access, and memoizes.
  let compileReads = 0;
  const instrumentedMml = {
    replace(...args) {
      compileReads++;
      return 'o4 l4 c d e f'.replace(...args);
    },
  };
  lazy.CD.audio.define('lazy_probe', { bpm: 120, loop: false, ch: [instrumentedMml] });
  assert.strictEqual(compileReads, 0, 'define() does not eagerly compile MML channels');
  assert.strictEqual(lazySongs.lazy_probe.id, 'lazy_probe', 'song id is preserved');
  assert.strictEqual(lazySongs.lazy_probe.bpm, 120, 'song bpm is preserved');
  assert.strictEqual(lazySongs.lazy_probe.loop, false, 'song loop flag is preserved');
  assert.strictEqual(compileReads, 0, 'reading song metadata does not trigger channel compilation');
  const firstChans = lazySongs.lazy_probe.chans;
  assert.strictEqual(compileReads, 1, 'first .chans access compiles each channel once');
  assert.strictEqual(firstChans.length, 1, 'compiled channel count matches input');
  assert.strictEqual(firstChans[0].ev.length, 4, 'compiled channel contains expected notes');
  const secondChans = lazySongs.lazy_probe.chans;
  assert.strictEqual(secondChans, firstChans, 'subsequent .chans access returns the memoized array reference');
  assert.strictEqual(compileReads, 1, 'subsequent .chans access does not recompile');
  assert.strictEqual(lazySongs.piston.chans, lazySongs.piston.chans, 'production song .chans is memoized');

  // 2. Defensive snapshot: mutating def.ch after define() does not change compiled channels.
  const mutableCh = ['o4 l4 c e g', 'o3 l2 c g'];
  lazy.CD.audio.define('snapshot_probe', { bpm: 120, loop: true, ch: mutableCh });
  mutableCh[0] = 'o5 l1 a';
  mutableCh.push('o5 l8 c d e f');
  const snapChans = lazySongs.snapshot_probe.chans;
  assert.strictEqual(snapChans.length, 2, 'mutating def.ch length after define() does not affect compiled chans');
  assert.strictEqual(snapChans[0].ev.length, 3, 'mutating def.ch elements after define() does not affect compiled chans');
  assert.strictEqual(snapChans[0].ev[0].midi, 60, 'compiled chans matches original def.ch snapshot');

  // 3. jingleSeconds(id) works accurately on songs whose chans have not been accessed yet.
  lazy.CD.audio.define('lazy_jingle', { bpm: 120, loop: false, ch: ['o4 l4 c d e f', 'o3 l2 c g'] });
  assert.strictEqual(lazy.CD.audio.jingleSeconds('lazy_jingle'), 2, 'jingleSeconds computes duration for lazy custom song');
  assert.strictEqual(lazy.CD.audio.jingleSeconds('unknown_song_id'), 0, 'jingleSeconds returns 0 for unknown song');
  const healDuration = lazy.CD.audio.jingleSeconds('heal');
  const expectedHealDuration = Math.max(...lazySongs.heal.chans.map(ch => ch.len)) * 60 / lazySongs.heal.bpm;
  assert(healDuration > 0 && Math.abs(healDuration - expectedHealDuration) <= 1e-12, 'jingleSeconds matches compiled length for built-in jingle');
}

// Sequencer transition envelopes: outgoing fades linearly to 0 before incoming starts,
// outgoing gain disconnects after fade, resumeAfterJingle ramps linearly 0 -> 1, and minimal mocks stay safe.
{
  const makeSequencerHarness = minimalParam => {
    const audio = H.load();
    let pumpFn = null;
    const timeouts = [];
    audio.ctx.setInterval = fn => { pumpFn = fn; return 0; };
    audio.ctx.setTimeout = (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; };

    const makeParam = val => {
      if (minimalParam) return { value: val };
      const calls = [];
      return {
        value: val,
        calls,
        cancelScheduledValues(t) { calls.push({ fn: 'cancelScheduledValues', time: t }); },
        setValueAtTime(value, time) { calls.push({ fn: 'setValueAtTime', value, time }); },
        linearRampToValueAtTime(value, time) { calls.push({ fn: 'linearRampToValueAtTime', value, time }); },
        exponentialRampToValueAtTime(value, time) { calls.push({ fn: 'exponentialRampToValueAtTime', value, time }); },
        setTargetAtTime(value, time, tc) { calls.push({ fn: 'setTargetAtTime', value, time, timeConstant: tc }); },
      };
    };

    let mockCtx = null;
    const gains = [];
    const oscillators = [];
    audio.ctx.AudioContext = class {
      constructor() {
        mockCtx = this;
        this.currentTime = 5;
        this.destination = { kind: 'destination' };
        this.sampleRate = 32;
        this.state = 'running';
      }
      createGain() {
        const g = {
          kind: 'gain',
          gain: makeParam(1.0),
          connectedTo: [],
          disconnected: false,
          connect(dest) { this.connectedTo.push(dest); },
          disconnect() { this.disconnected = true; },
        };
        gains.push(g);
        return g;
      }
      createBiquadFilter() { return { kind: 'filter', type: '', frequency: makeParam(350), connect() {} }; }
      createPeriodicWave() { return {}; }
      createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
      createBufferSource() { return { kind: 'buffer', buffer: null, loop: false, connect() {}, start() {}, stop() {} }; }
      createOscillator() {
        const osc = {
          kind: 'oscillator',
          type: '',
          frequency: makeParam(440),
          connectedTo: [],
          startTime: null,
          stopTime: null,
          setPeriodicWave() {},
          connect(dest) { this.connectedTo.push(dest); },
          start(t) { this.startTime = t; },
          stop(t) { this.stopTime = t; },
        };
        oscillators.push(osc);
        return osc;
      }
    };

    audio.CD.audio.unlock();
    return { audio, mockCtx, gains, oscillators, timeouts, pump: () => pumpFn() };
  };

  // 1. Switching songs: outgoing ramps linearly to 0 before incoming starts, then disconnects.
  {
    const env = makeSequencerHarness(false);
    // gains[0]=master, gains[1]=musicBus, gains[2]=sfxBus
    const musicBus = env.gains[1];
    const songGains = () => env.gains.filter(g => g.connectedTo.includes(musicBus));

    env.audio.CD.audio.music('piston');
    env.pump();
    const outGain = songGains()[0];
    assert(outGain, 'first song allocates a song gain node');

    const oscBeforeSwitch = env.oscillators.length;
    env.timeouts.length = 0;
    env.audio.CD.audio.music('route1');
    env.pump();

    const rampOut = outGain.gain.calls.find(c => c.fn === 'linearRampToValueAtTime' && c.value === 0);
    assert(rampOut, 'outgoing song gain schedules linearRampToValueAtTime to 0');
    assert(rampOut.time > env.mockCtx.currentTime, `outgoing fade finishes (${rampOut.time}) strictly after switch time (${env.mockCtx.currentTime})`);
    assert(!outGain.gain.calls.some(c => c.fn === 'setTargetAtTime'), 'outgoing song gain does not use exponential setTargetAtTime');
    const incomingOscs = env.oscillators.slice(oscBeforeSwitch);
    assert(incomingOscs.length > 0, 'incoming song schedules notes on pump');
    const earliestIncoming = Math.min(...incomingOscs.map(o => o.startTime));
    assert(earliestIncoming >= rampOut.time, `incoming song starts (${earliestIncoming}) after outgoing reaches 0 (${rampOut.time})`);

    const fadeMs = Math.ceil((rampOut.time - env.mockCtx.currentTime) * 1000);
    const disconnectTimer = env.timeouts.find(t => t.ms >= fadeMs);
    assert(disconnectTimer, 'outgoing gain disconnect timeout is scheduled at or after fade completion');
    assert.strictEqual(outGain.disconnected, false, 'outgoing gain stays connected until disconnect timer fires');
    disconnectTimer.fn();
    assert.strictEqual(outGain.disconnected, true, 'outgoing gain disconnects after fade finishes');
  }

  // 2. resumeAfterJingle schedules a linear fade-in ramp 0 -> 1 on the resumed song gain node.
  {
    const env = makeSequencerHarness(false);
    const musicBus = env.gains[1];
    const songGains = () => env.gains.filter(g => g.connectedTo.includes(musicBus));

    env.audio.CD.audio.define('short_resume_jingle', { bpm: 240, loop: false, ch: ['o5 l8 c e g', 'o4 l8 g b >d'] });
    env.audio.CD.audio.music('depot');
    env.timeouts.length = 0;
    env.audio.CD.audio.jingle('short_resume_jingle', 'depot');

    for (let step = 0; step < 6; step++) {
      env.mockCtx.currentTime += 0.1;
      env.pump();
    }
    const resumeTimer = env.timeouts.find(t => t.ms !== 800);
    assert(resumeTimer, 'non-looping jingle schedules resumeAfterJingle timeout');
    const beforeCount = songGains().length;
    resumeTimer.fn();
    assert.strictEqual(env.audio.CD.audio.current, 'depot', 'resumeAfterJingle restores previous song');
    const resumedGain = songGains()[beforeCount];
    assert(resumedGain, 'resumed song creates a fresh gain node');
    const setZero = resumedGain.gain.calls.find(c => c.fn === 'setValueAtTime' && c.value === 0);
    const rampOne = resumedGain.gain.calls.find(c => c.fn === 'linearRampToValueAtTime' && c.value === 1);
    assert(setZero && rampOne, 'resumed song schedules linear fade-in from 0 to 1');
    assert(rampOne.time > setZero.time, `fade-in end (${rampOne.time}) is strictly after start (${setZero.time})`);
  }

  // 3. Minimal headless mock without ramp methods stays compatible and falls back to .value.
  {
    const env = makeSequencerHarness(true);
    const musicBus = env.gains[1];
    const songGains = () => env.gains.filter(g => g.connectedTo.includes(musicBus));

    assert.doesNotThrow(() => {
      env.audio.CD.audio.music('piston');
      env.audio.CD.audio.music('route1');
      env.audio.CD.audio.stopMusic();
    }, 'song switching and stopping work on minimal AudioParam mocks');
    assert.strictEqual(songGains()[0].gain.value, 0, 'minimal mock falls back to setting gain.value = 0 on fade-out');
  }
}

console.log('audio.test: ok (' + ids.length + ' songs)');
