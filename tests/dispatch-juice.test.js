// Runaway Junction: headless unit tests for tactile juice (hitstop,
// decaying screen-shake, speed-scaled sparks, junction switch recoil/flash,
// reduced-motion compliance, and delivery streak audio wiring).
// Run with: node --test tests/dispatch-juice.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const L = require('../js/dispatch/logic.js');
const A = require('../js/dispatch/art.js');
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
    // 1. Speed-scaled hard braking: compare per-window spark spawns across independent speeds
    // (creeping at 0.5 tiles/s vs moderate 1.5 tiles/s vs full engine speed).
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

    const tooSlow = measureBrakeSparks(0.5, 10);
    const lowSpeed = measureBrakeSparks(1.5, 10);
    const highSpeed = measureBrakeSparks(L.TUNING.playerMax, 10);
    assert.equal(tooSlow, 0, 'braking at creeping speed emits no sparks');
    assert.ok(lowSpeed > 0, 'braking at moderate speed emits wheel sparks');
    assert.ok(highSpeed > lowSpeed, `high-speed braking (${highSpeed}) emits more sparks than moderate speed (${lowSpeed})`);

    // 2. Speed-scaled junction crossings: train entering P1 (9,1) at creeping (0.75),
    // moderate (1.8), and full speed.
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

    assert.equal(measureJunctionSparks(0.75), 0, 'creeping junction crossing emits no sparks');
    const medJunction = measureJunctionSparks(1.8);
    const fastJunction = measureJunctionSparks(L.TUNING.playerMax);
    assert.ok(medJunction > 0, 'moderate-speed junction crossing emits sparks');
    assert.ok(fastJunction > medJunction, `fast junction crossing (${fastJunction}) emits more sparks than moderate (${medJunction})`);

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

    // Pulse advances over a brief window (~0.1s mid-flight) and expires within 0.5s.
    stepJuice(juice, 0.1);
    const mid = juice.getRenderState().switchPulses;
    assert.equal(mid.length, 1);
    assert.ok(mid[0].t > 0 && mid[0].t < 1);

    stepJuice(juice, 0.4);
    assert.equal(juice.getRenderState().switchPulses.length, 0, 'switch pulse expires after brief duration');

    // Locked switch triggers a locked recoil pulse.
    juice.onEvent({ type: 'locked', x: 9, y: 1 }, { world: w, sound });
    const lockedPulses = juice.getRenderState().switchPulses;
    assert.equal(lockedPulses.length, 1);
    assert.equal(lockedPulses[0].locked, true);

    // Malformed pulse, spark, and flash inputs are safely ignored without mutating pixels or throwing.
    const invalidFrame = renderer.draw({
        time: 0,
        trains: [],
        switchPulses: [null, { x: 9, y: 1 }, { x: 9, y: 1, t: NaN }, { x: NaN, y: 1, t: 0.2 }],
        sparks: [null, { x: 20, y: 20 }, { x: 24, y: 24, age: 0.05, life: Infinity }, { x: 24, y: 24, age: 0.05, life: 0 }],
        flash: { color: A.P.gold, alpha: Infinity }
    }).data;
    assert.deepEqual(Array.from(invalidFrame), Array.from(plain), 'malformed pulse/spark/flash entries paint no pixels');

    assert.doesNotThrow(() => {
        renderer.draw({
            time: 0,
            trains: [],
            switchPulses: [{ x: 9, y: 1, t: 0.2, diverge: true }],
            sparks: { length: 1 },
            flash: { color: A.P.gold, alpha: '0.5' }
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

test('delivery streak propagates to sound.fx("arrive", { onTime, streak }) and resets cleanly', () => {
    const juice = M.createJuice({ rng: makeRng(60) });
    const spy = makeSoundSpy();

    juice.onEvent({ type: 'arrive', line: 'east', onTime: true }, { sound: spy });
    juice.onEvent({ type: 'arrive', line: 'west', onTime: true }, { sound: spy });
    juice.onEvent({ type: 'arrive', line: 'east', onTime: true }, { sound: spy });
    juice.onEvent({ type: 'arrive', line: 'west', onTime: false }, { sound: spy });
    juice.onEvent({ type: 'arrive', line: 'east', onTime: true }, { sound: spy });

    // Hand-worked delivery sequence: 3 consecutive on-time deliveries count 1, 2, 3;
    // a late delivery resets the streak to 0; the following on-time delivery restarts at 1.
    assert.deepEqual(spy.calls, [
        { name: 'arrive', arg: { onTime: true, streak: 1 } },
        { name: 'arrive', arg: { onTime: true, streak: 2 } },
        { name: 'arrive', arg: { onTime: true, streak: 3 } },
        { name: 'arrive', arg: { onTime: false, streak: 0 } },
        { name: 'arrive', arg: { onTime: true, streak: 1 } }
    ]);

    // Round transition with keepStreak preserves streak for the next on-time arrival.
    juice.reset({ keepStreak: true });
    assert.equal(juice.streak, 1);
    juice.onEvent({ type: 'arrive', line: 'west', onTime: true }, { sound: spy });
    assert.deepEqual(spy.calls[spy.calls.length - 1], { name: 'arrive', arg: { onTime: true, streak: 2 } });

    // Crash resets streak to zero so the next on-time arrival restarts at 1.
    juice.onEvent({ type: 'crash', x: 5, y: 5, why: 'collision' }, { sound: spy });
    assert.equal(juice.streak, 0);
    juice.onEvent({ type: 'arrive', line: 'east', onTime: true }, { sound: spy });
    assert.deepEqual(spy.calls[spy.calls.length - 1], { name: 'arrive', arg: { onTime: true, streak: 1 } });

    // Full reset clears streak as well.
    juice.reset();
    assert.equal(juice.streak, 0);
    juice.onEvent({ type: 'arrive', line: 'west', onTime: true }, { sound: spy });
    assert.deepEqual(spy.calls[spy.calls.length - 1], { name: 'arrive', arg: { onTime: true, streak: 1 } });
});
