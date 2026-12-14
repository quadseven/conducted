// Runaway Junction: headless unit tests for tactile juice (hitstop,
// decaying screen-shake, speed-scaled sparks, junction switch recoil/flash,
// reduced-motion compliance, and delivery streak audio wiring).
// Run with: node --test tests/dispatch-juice.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const L = require('../js/dispatch/logic.js');
const A = require('../js/dispatch/art.js');
const S = require('../js/dispatch/sound.js');
const M = require('../js/dispatch/main.js');

const STEP = 1 / 60;

function makeRng(seed) {
    return L.rng(seed || 101);
}

function makeSoundSpy() {
    const calls = [];
    return {
        calls,
        fx(name, arg) {
            calls.push({ name, arg });
        }
    };
}

function stepJuice(juice, seconds) {
    const steps = Math.ceil(seconds / STEP);
    for (let i = 0; i < steps; i++) juice.update(STEP);
}

test('headless Node import of js/dispatch/main.js works without browser DOM', () => {
    assert.equal(typeof M.createJuice, 'function');
    assert.equal(typeof M.detectReducedMotion, 'function');
    assert.equal(typeof M.JUICE_CONFIG, 'object');
    assert.equal(M.mounted, null, 'browser shell does not mount when DOM is absent');
});

test('hitstop triggers on high-impact events, decays to zero, and resets cleanly', () => {
    const juice = M.createJuice({ rng: makeRng(1) });
    const sound = makeSoundSpy();

    // Crash triggers a brief perceptual freeze (> 1 frame, < 0.2s) and decays to zero.
    juice.onEvent({ type: 'crash', x: 9.5, y: 5.5, why: 'collision' }, { sound });
    const crashFreeze = juice.hitstop;
    assert.equal(juice.isHitstopActive(), true);
    assert.ok(crashFreeze >= STEP && crashFreeze <= 0.2, `crash hitstop (${crashFreeze}s) is brief and perceptible`);
    // Still active after 1 frame, then decays to zero within 0.2s.
    juice.update(STEP);
    assert.equal(juice.isHitstopActive(), true);
    stepJuice(juice, 0.2);
    assert.equal(juice.isHitstopActive(), false);
    assert.equal(juice.hitstop, 0);

    // Couple and on-time arrival trigger shorter hitstops than a crash; late arrival does not.
    juice.onEvent({ type: 'couple', x: 10, y: 1 }, { sound });
    const coupleFreeze = juice.hitstop;
    assert.ok(coupleFreeze > 0 && coupleFreeze < crashFreeze, 'couple hitstop is positive and shorter than crash');
    juice.reset();
    assert.equal(juice.isHitstopActive(), false);

    juice.onEvent({ type: 'arrive', line: 'east', onTime: false }, { sound });
    assert.equal(juice.isHitstopActive(), false, 'late arrival does not trigger hitstop');

    juice.onEvent({ type: 'arrive', line: 'east', onTime: true }, { sound });
    assert.ok(juice.hitstop > 0 && juice.hitstop < crashFreeze, 'on-time arrival hitstop is positive and shorter than crash');
    juice.reset();
    assert.equal(juice.hitstop, 0);

    // Emergency braking onset from high speed triggers brief hitstop with cooldown.
    const world = L.createWorld({ autoServices: false, runaway: false });
    world.player.speed = 3.0;
    world.player.throttle = -1;
    juice.onStepTrains(world);
    assert.ok(juice.hitstop > 0 && juice.hitstop <= 0.1, 'hard braking onset triggers brief hitstop');
    // Clearing hitstop while still holding brake does not re-trigger immediately.
    stepJuice(juice, 0.1);
    assert.equal(juice.isHitstopActive(), false);
    juice.onStepTrains(world);
    assert.equal(juice.isHitstopActive(), false, 'holding brake respects onset/cooldown guard');
});

test('screen-shake decays smoothly across equal time windows and resets cleanly', () => {
    const juice = M.createJuice({ rng: makeRng(2) });
    // Trigger a 0.5s, 8px crash-scale shake and compare early vs late 8-frame windows.
    juice.triggerShake(0.5, 8);

    const sampleWindowPeak = (frames) => {
        let peak = 0;
        for (let i = 0; i < frames; i++) {
            const off = juice.getShakeOffset();
            peak = Math.max(peak, Math.hypot(off.x, off.y));
            juice.update(STEP);
        }
        return peak;
    };

    const earlyPeak = sampleWindowPeak(8);
    stepJuice(juice, 0.25);
    const latePeak = sampleWindowPeak(8);

    assert.ok(earlyPeak > 0, 'early window has non-zero screen shake');
    assert.ok(earlyPeak <= 8 * Math.SQRT2 + 1e-6, 'shake stays within requested 8px per-axis bound');
    assert.ok(latePeak > 0 && latePeak < earlyPeak, `late window (${latePeak.toFixed(2)}) decays below early window (${earlyPeak.toFixed(2)})`);

    // After the 0.5s duration elapses, shake returns to exact zero.
    stepJuice(juice, 0.3);
    assert.deepEqual(juice.getShakeOffset(), { x: 0, y: 0 });

    // Reset clears an active shake immediately.
    juice.triggerShake(0.5, 8);
    assert.ok(juice.shakeTime > 0);
    juice.reset();
    assert.equal(juice.shakeTime, 0);
    assert.deepEqual(juice.getShakeOffset(), { x: 0, y: 0 });
});

test('sparks scale with train speed on braking and junction crossings, respect cap, and decay', () => {
    const sparkCfg = M.JUICE_CONFIG.SPARK;

    // 1. Speed-scaled hard braking: compare per-window spark spawns at low vs high speed.
    const measureBrakeSparks = (speed, seed) => {
        const j = M.createJuice({ rng: makeRng(seed) });
        const w = L.createWorld({ autoServices: false, runaway: false });
        let spawned = 0;
        for (let i = 0; i < 15; i++) {
            w.player.speed = speed;
            w.player.throttle = -1;
            const before = j.sparks.length;
            j.onStepTrains(w);
            spawned += j.sparks.length - before;
        }
        return spawned;
    };

    const tooSlow = measureBrakeSparks(sparkCfg.brakeMinSpeed * 0.5, 10);
    const lowSpeed = measureBrakeSparks(sparkCfg.brakeMinSpeed + 0.3, 10);
    const highSpeed = measureBrakeSparks(L.TUNING.playerMax, 10);
    assert.equal(tooSlow, 0, 'braking below minimum speed emits no sparks');
    assert.ok(lowSpeed > 0, 'braking above minimum speed emits wheel sparks');
    assert.ok(highSpeed > lowSpeed, `high-speed braking (${highSpeed}) emits more sparks than low-speed (${lowSpeed})`);

    // 2. Speed-scaled junction crossings: train entering P1 (9,1) at different speeds.
    const measureJunctionSparks = (speed) => {
        const j = M.createJuice({ rng: makeRng(20) });
        const w = L.createWorld({ autoServices: false, player: false, runaway: false });
        const tr = L.addTrain(w, { kind: 'runaway', x: 8, y: 1, dir: L.E, cars: 1, speed, maxSpeed: 6 });
        j.onStepTrains(w); // register initial tile (8,1)
        const before = j.sparks.length;
        // Advance train into switch tile (9,1).
        for (let i = 0; i < 60; i++) {
            tr.speed = speed;
            L.step(w, STEP);
            j.onStepTrains(w);
            const h = tr.path[tr.path.length - 1];
            if (h.x === 9 && h.y === 1) break;
        }
        return j.sparks.length - before;
    };

    assert.equal(measureJunctionSparks(sparkCfg.junctionMinSpeed * 0.5), 0, 'slow junction crossing emits no sparks');
    const medJunction = measureJunctionSparks(sparkCfg.junctionMinSpeed + 0.3);
    const fastJunction = measureJunctionSparks(L.TUNING.playerMax);
    assert.ok(medJunction > 0, 'junction crossing above threshold emits sparks');
    assert.ok(fastJunction > medJunction, `fast junction crossing (${fastJunction}) emits more sparks than medium (${medJunction})`);

    // 3. Collision burst, bounded pool cap under heavy load, decay, and reset.
    const j = M.createJuice({ rng: makeRng(30) });
    j.onEvent({ type: 'crash', x: 9.5, y: 5.5, why: 'collision' }, {});
    assert.ok(j.sparks.length >= 12, 'collision emits a substantial spark burst');

    for (let i = 0; i < 10; i++) j.emitSparks(100, 100, 30, 1.5);
    assert.ok(j.sparks.length > 0 && j.sparks.length <= 128, 'spark pool stays strictly bounded under heavy emission');

    stepJuice(j, 0.6);
    assert.equal(j.sparks.length, 0, 'all sparks decay and expire within 0.6s');

    j.emitSparks(50, 50, 12, 1);
    assert.equal(j.sparks.length, 12);
    j.reset();
    assert.equal(j.sparks.length, 0, 'reset clears all active sparks');
});

test('junction switch toggle triggers decaying recoil/flash pulse and renders visibly', () => {
    const juice = M.createJuice({ rng: makeRng(40) });
    const sound = makeSoundSpy();
    const w = L.createWorld({ autoServices: false, player: false, runaway: false });

    assert.equal(L.toggleSwitch(w, 9, 1), true);
    for (const ev of L.takeEvents(w)) juice.onEvent(ev, { world: w, sound });

    const fx0 = juice.getRenderState();
    assert.equal(fx0.switchPulses.length, 1);
    assert.equal(fx0.switchPulses[0].x, 9);
    assert.equal(fx0.switchPulses[0].y, 1);
    assert.equal(fx0.switchPulses[0].diverge, true);
    assert.equal(fx0.switchPulses[0].locked, false);
    assert.equal(fx0.switchPulses[0].t, 0);

    // Visual check in art.js Renderer: pulse alters pixels around the switch tile.
    const renderer = new A.Renderer(w.layout, 5);
    const plain = renderer.draw({ time: 0, trains: [] }).data.slice();
    const pulsed = renderer.draw({ time: 0, trains: [], switchPulses: fx0.switchPulses }).data;
    let changed = 0;
    for (let y = 1 * A.T - 4; y < 2 * A.T + 4; y++) {
        for (let x = 9 * A.T - 4; x < 10 * A.T + 4; x++) {
            if (x < 0 || y < 0 || x >= renderer.W || y >= renderer.H) continue;
            const idx = y * renderer.W + x;
            if (plain[idx] !== pulsed[idx]) changed++;
        }
    }
    assert.ok(changed >= 10, `switch pulse paints visible pixels around junction (changed=${changed})`);

    // Pulse advances and expires cleanly.
    stepJuice(juice, M.JUICE_CONFIG.SWITCH_PULSE_DURATION * 0.5);
    const mid = juice.getRenderState().switchPulses;
    assert.equal(mid.length, 1);
    assert.ok(mid[0].t > 0.3 && mid[0].t < 0.8);

    stepJuice(juice, M.JUICE_CONFIG.SWITCH_PULSE_DURATION);
    assert.equal(juice.getRenderState().switchPulses.length, 0, 'switch pulse expires after duration');

    // Locked switch triggers a locked recoil pulse.
    juice.onEvent({ type: 'locked', x: 9, y: 1 }, { world: w, sound });
    assert.equal(juice.getRenderState().switchPulses[0].locked, true);

    // Malformed spark/pulse entries do not throw during draw().
    assert.doesNotThrow(() => {
        renderer.draw({
            time: 0,
            trains: [],
            switchPulses: [null, { x: NaN, y: 1 }, { x: 9, y: 1, t: 0.2, diverge: true }],
            sparks: [null, { x: 20, y: 20 }, { x: 24, y: 24, age: 0.05, life: 0.2 }, { x: 30, y: 30, vx: 40, vy: -10, age: 0.05, life: 0.2 }],
            flash: { color: A.P.gold, alpha: 0.2 }
        });
    });
});

test('reduced-motion detection is guarded and suppresses shake, flashes, pulses, and sparks', () => {
    assert.equal(M.detectReducedMotion(null), false);
    assert.equal(M.detectReducedMotion({}), false);
    assert.equal(M.detectReducedMotion({ matchMedia: () => ({ matches: false }) }), false);
    assert.equal(M.detectReducedMotion({ matchMedia: () => ({ matches: true }) }), true);

    // Throwing matchMedia logs via console.warn and falls back to false.
    const warnings = [];
    const origWarn = console.warn;
    console.warn = (...args) => warnings.push(args);
    try {
        const res = M.detectReducedMotion({
            matchMedia() { throw new Error('matchMedia unavailable'); }
        });
        assert.equal(res, false);
    } finally {
        console.warn = origWarn;
    }
    assert.ok(warnings.some(args => String(args[0]).includes('prefers-reduced-motion')), 'logs warning on matchMedia error');

    // With reducedMotion enabled, visual bursts/shake/flashes are suppressed while audio and streak work.
    const juice = M.createJuice({ reducedMotion: true, rng: makeRng(50) });
    const sound = makeSoundSpy();
    const w = L.createWorld({ autoServices: false });

    juice.onEvent({ type: 'points', x: 9, y: 1, diverge: true }, { world: w, sound });
    juice.onEvent({ type: 'arrive', line: 'east', onTime: true }, { world: w, sound });
    juice.onEvent({ type: 'crash', x: 9.5, y: 5.5, why: 'collision' }, { world: w, sound });
    w.player.speed = L.TUNING.playerMax;
    w.player.throttle = -1;
    juice.onStepTrains(w);

    assert.deepEqual(juice.getShakeOffset(), { x: 0, y: 0 }, 'screen shake suppressed under reduced motion');
    const fx = juice.getRenderState();
    assert.equal(fx.flash, null, 'flash overlay suppressed under reduced motion');
    assert.equal(fx.switchPulses.length, 0, 'switch flash/recoil suppressed under reduced motion');
    assert.equal(fx.sparks.length, 0, 'spark bursts suppressed under reduced motion');
    assert.ok(sound.calls.some(c => c.name === 'points'), 'audio still fires for points under reduced motion');
    assert.ok(sound.calls.some(c => c.name === 'arrive' && c.arg.onTime === true && c.arg.streak === 1), 'arrival streak audio still fires under reduced motion');

    // Turning reducedMotion on mid-effect immediately clears active visual juice.
    const live = M.createJuice({ reducedMotion: false, rng: makeRng(51) });
    live.onEvent({ type: 'crash', x: 5, y: 5, why: 'collision' }, { sound });
    live.triggerSwitchPulse(9, 1, true, false);
    assert.ok(live.sparks.length > 0 && live.shakeTime > 0 && live.flash != null && live.switchPulses.length > 0);
    live.setReducedMotion(true);
    assert.deepEqual(live.getShakeOffset(), { x: 0, y: 0 });
    assert.equal(live.sparks.length, 0);
    assert.equal(live.flash, null);
    assert.equal(live.switchPulses.length, 0);
});

test('delivery streak propagates to sound.fx("arrive", { onTime, streak }) and escalates pitch', () => {
    const juice = M.createJuice({ rng: makeRng(60) });
    const spy = makeSoundSpy();

    juice.onEvent({ type: 'arrive', line: 'east', onTime: true }, { sound: spy });
    juice.onEvent({ type: 'arrive', line: 'west', onTime: true }, { sound: spy });
    juice.onEvent({ type: 'arrive', line: 'east', onTime: true }, { sound: spy });
    juice.onEvent({ type: 'arrive', line: 'west', onTime: false }, { sound: spy });
    juice.onEvent({ type: 'arrive', line: 'east', onTime: true }, { sound: spy });

    assert.deepEqual(spy.calls, [
        { name: 'arrive', arg: { onTime: true, streak: 1 } },
        { name: 'arrive', arg: { onTime: true, streak: 2 } },
        { name: 'arrive', arg: { onTime: true, streak: 3 } },
        { name: 'arrive', arg: { onTime: false, streak: 0 } },
        { name: 'arrive', arg: { onTime: true, streak: 1 } }
    ]);

    // Round transition can preserve streak, while crash or full reset clears it.
    juice.reset({ keepStreak: true });
    assert.equal(juice.streak, 1);
    juice.onEvent({ type: 'crash', x: 5, y: 5, why: 'collision' }, { sound: spy });
    assert.equal(juice.streak, 0);

    // End-to-end check with DispatchSound.Sound verifying escalating oscillator frequencies.
    const freqs = [];
    const mockCtx = {
        state: 'running',
        currentTime: 1.0,
        sampleRate: 44100,
        destination: {},
        createGain: () => ({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} }, connect() {} }),
        createPeriodicWave: () => ({}),
        createBuffer: (c, len) => ({ getChannelData: () => new Float32Array(len) }),
        createOscillator: () => {
            const osc = {
                type: 'sine',
                frequency: {
                    setValueAtTime(v) { osc.hz = v; },
                    exponentialRampToValueAtTime() {}
                },
                detune: { setValueAtTime() {} },
                setPeriodicWave() {},
                connect() {},
                start() { freqs.push(osc.hz); },
                stop() {}
            };
            return osc;
        },
        createBiquadFilter: () => ({ type: 'lowpass', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, Q: { setValueAtTime() {} }, connect() {} }),
        createBufferSource: () => ({ connect() {}, start() {}, stop() {} })
    };
    const prevAC = globalThis.AudioContext;
    globalThis.AudioContext = function () { return mockCtx; };
    try {
        const sound = new S.Sound();
        sound.unlock();
        const j2 = M.createJuice({ rng: makeRng(61) });
        const maxFreqForArrive = (onTime) => {
            const start = freqs.length;
            j2.onEvent({ type: 'arrive', line: 'east', onTime }, { sound });
            return Math.max(...freqs.slice(start));
        };
        const f1 = maxFreqForArrive(true);
        const f2 = maxFreqForArrive(true);
        const f3 = maxFreqForArrive(true);
        const fLate = maxFreqForArrive(false);
        assert.ok(f2 > f1 && f3 > f2, `consecutive on-time arrivals escalate pitch (${f1.toFixed(1)} < ${f2.toFixed(1)} < ${f3.toFixed(1)})`);
        assert.ok(fLate < f1, `late arrival drops below on-time pitch (${fLate.toFixed(1)} < ${f1.toFixed(1)})`);
    } finally {
        if (prevAC === undefined) delete globalThis.AudioContext;
        else globalThis.AudioContext = prevAC;
    }
});
