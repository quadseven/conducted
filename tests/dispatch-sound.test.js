// Runaway Junction: headless unit tests for procedural WebAudio synthesis,
// envelopes, context guards, and SFX scheduling.
// Run with: node --test tests/dispatch-sound.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const S = require('../js/dispatch/sound.js');

// Strict mock AudioParam that mirrors WebAudio validation rules and records calls.
function makeParam(defaultValue) {
    const calls = [];
    const checkTime = (t, fn) => {
        if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
            throw new RangeError(`${fn}: invalid time ${t}`);
        }
    };
    const checkVal = (v, fn) => {
        if (typeof v !== 'number' || !Number.isFinite(v)) {
            throw new RangeError(`${fn}: invalid value ${v}`);
        }
    };
    return {
        value: defaultValue,
        calls,
        setValueAtTime(value, time) {
            checkVal(value, 'setValueAtTime');
            checkTime(time, 'setValueAtTime');
            calls.push({ fn: 'setValueAtTime', value, time });
        },
        linearRampToValueAtTime(value, time) {
            checkVal(value, 'linearRampToValueAtTime');
            checkTime(time, 'linearRampToValueAtTime');
            calls.push({ fn: 'linearRampToValueAtTime', value, time });
        },
        exponentialRampToValueAtTime(value, time) {
            checkVal(value, 'exponentialRampToValueAtTime');
            if (value <= 0) {
                throw new RangeError(`exponentialRampToValueAtTime: value must be positive, got ${value}`);
            }
            checkTime(time, 'exponentialRampToValueAtTime');
            calls.push({ fn: 'exponentialRampToValueAtTime', value, time });
        },
        setTargetAtTime(value, time, timeConstant) {
            checkVal(value, 'setTargetAtTime');
            checkTime(time, 'setTargetAtTime');
            if (typeof timeConstant !== 'number' || !Number.isFinite(timeConstant) || timeConstant < 0) {
                throw new RangeError(`setTargetAtTime: invalid timeConstant ${timeConstant}`);
            }
            calls.push({ fn: 'setTargetAtTime', value, time, timeConstant });
        },
    };
}

function createMockAudioContextClass(options = {}) {
    const instances = [];

    class MockAudioContext {
        constructor() {
            if (options.throwOnConstruct) {
                throw new Error('AudioContext construction blocked');
            }
            this.state = options.initialState || 'running';
            this.currentTime = options.initialTime != null ? options.initialTime : 1.0;
            this.sampleRate = options.sampleRate || 44100;
            this.destination = { kind: 'destination' };
            this.oscillators = [];
            this.bufferSources = [];
            this.gains = [];
            this.filters = [];
            this.resumeCalls = 0;
            instances.push(this);
        }

        resume() {
            this.resumeCalls++;
            if (options.throwOnResume) {
                throw new Error('resume threw synchronously');
            }
            if (options.rejectResume) {
                return Promise.reject(new Error('resume rejected'));
            }
            if (this.state === 'suspended') {
                this.state = 'running';
            }
            return Promise.resolve();
        }

        createGain() {
            if (options.throwOnNode) throw new Error('createGain failed');
            const node = {
                kind: 'gain',
                gain: makeParam(1.0),
                connectedTo: [],
                connect(dest) {
                    this.connectedTo.push(dest);
                    return dest;
                },
                disconnect() {},
            };
            this.gains.push(node);
            return node;
        }

        createBiquadFilter() {
            if (options.throwOnNode) throw new Error('createBiquadFilter failed');
            const node = {
                kind: 'filter',
                type: 'lowpass',
                frequency: makeParam(350),
                Q: makeParam(1),
                connectedTo: [],
                connect(dest) {
                    this.connectedTo.push(dest);
                    return dest;
                },
                disconnect() {},
            };
            this.filters.push(node);
            return node;
        }

        createPeriodicWave(re, im) {
            return { kind: 'periodicWave', length: re.length, imLength: im.length };
        }

        createBuffer(channels, length, sampleRate) {
            const data = new Float32Array(length);
            return {
                numberOfChannels: channels,
                length,
                sampleRate,
                duration: length / sampleRate,
                getChannelData() { return data; },
            };
        }

        createOscillator() {
            if (options.throwOnOscillator || options.throwOnNode) {
                throw new Error('createOscillator failed');
            }
            const osc = {
                kind: 'oscillator',
                type: 'sine',
                periodicWave: null,
                frequency: makeParam(440),
                detune: makeParam(0),
                connectedTo: [],
                startTime: null,
                stopTime: null,
                setPeriodicWave(w) { this.periodicWave = w; },
                connect(dest) {
                    this.connectedTo.push(dest);
                    return dest;
                },
                start(t = 0) {
                    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
                        throw new RangeError(`osc.start: invalid time ${t}`);
                    }
                    this.startTime = t;
                },
                stop(t = 0) {
                    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
                        throw new RangeError(`osc.stop: invalid time ${t}`);
                    }
                    this.stopTime = t;
                },
            };
            this.oscillators.push(osc);
            return osc;
        }

        createBufferSource() {
            if (options.throwOnBufferSource || options.throwOnNode) {
                throw new Error('createBufferSource failed');
            }
            const src = {
                kind: 'bufferSource',
                buffer: null,
                loop: false,
                connectedTo: [],
                startTime: null,
                startOffset: null,
                stopTime: null,
                connect(dest) {
                    this.connectedTo.push(dest);
                    return dest;
                },
                start(t = 0, offset = 0) {
                    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
                        throw new RangeError(`bufferSource.start: invalid time ${t}`);
                    }
                    if (typeof offset !== 'number' || !Number.isFinite(offset) || offset < 0) {
                        throw new RangeError(`bufferSource.start: invalid offset ${offset}`);
                    }
                    this.startTime = t;
                    this.startOffset = offset;
                },
                stop(t = 0) {
                    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
                        throw new RangeError(`bufferSource.stop: invalid time ${t}`);
                    }
                    this.stopTime = t;
                },
            };
            this.bufferSources.push(src);
            return src;
        }
    }

    return { MockAudioContext, instances };
}

function withAudioGlobals(overrides, fn) {
    const saved = {
        hasWindow: Object.prototype.hasOwnProperty.call(globalThis, 'window'),
        window: globalThis.window,
        hasAC: Object.prototype.hasOwnProperty.call(globalThis, 'AudioContext'),
        AC: globalThis.AudioContext,
        hasWebkit: Object.prototype.hasOwnProperty.call(globalThis, 'webkitAudioContext'),
        webkit: globalThis.webkitAudioContext,
    };
    try {
        if ('window' in overrides) {
            if (overrides.window === undefined) delete globalThis.window;
            else globalThis.window = overrides.window;
        } else {
            delete globalThis.window;
        }
        if ('AudioContext' in overrides) {
            if (overrides.AudioContext === undefined) delete globalThis.AudioContext;
            else globalThis.AudioContext = overrides.AudioContext;
        } else {
            delete globalThis.AudioContext;
        }
        if ('webkitAudioContext' in overrides) {
            if (overrides.webkitAudioContext === undefined) delete globalThis.webkitAudioContext;
            else globalThis.webkitAudioContext = overrides.webkitAudioContext;
        } else {
            delete globalThis.webkitAudioContext;
        }
        return fn();
    } finally {
        if (saved.hasWindow) globalThis.window = saved.window;
        else delete globalThis.window;
        if (saved.hasAC) globalThis.AudioContext = saved.AC;
        else delete globalThis.AudioContext;
        if (saved.hasWebkit) globalThis.webkitAudioContext = saved.webkit;
        else delete globalThis.webkitAudioContext;
    }
}

function findConnectedGain(source) {
    let cur = source;
    const seen = new Set();
    while (cur && !seen.has(cur)) {
        seen.add(cur);
        const next = cur.connectedTo && cur.connectedTo[0];
        if (!next) return null;
        if (next.kind === 'gain') return next;
        cur = next;
    }
    return null;
}

function findConnectedFilter(source) {
    let cur = source;
    const seen = new Set();
    while (cur && !seen.has(cur)) {
        seen.add(cur);
        const next = cur.connectedTo && cur.connectedTo[0];
        if (!next) return null;
        if (next.kind === 'filter') return next;
        cur = next;
    }
    return null;
}

function assertCleanEnvelope(source, label) {
    assert.ok(source.startTime != null && source.startTime >= 0, `${label}: started with non-negative time`);
    assert.ok(source.stopTime != null && source.stopTime > source.startTime, `${label}: stopped strictly after start (${source.startTime} -> ${source.stopTime})`);

    const gainNode = findConnectedGain(source);
    assert.ok(gainNode, `${label}: routed through a gain node`);
    const calls = gainNode.gain.calls;
    assert.ok(calls.length >= 3, `${label}: envelope has attack and release (${calls.length} calls)`);

    // Starts near silence at startTime to prevent onset clicks.
    assert.equal(calls[0].fn, 'setValueAtTime', `${label}: envelope anchors at start`);
    assert.ok(calls[0].value <= 0.001 && calls[0].value >= 0, `${label}: starts near silence (${calls[0].value})`);
    assert.ok(Math.abs(calls[0].time - source.startTime) <= 1e-9, `${label}: envelope starts at source startTime`);

    // Smooth ramp attack to positive peak.
    assert.equal(calls[1].fn, 'linearRampToValueAtTime', `${label}: smooth attack ramp`);
    assert.ok(calls[1].value > calls[0].value, `${label}: attack rises above silence`);
    assert.ok(calls[1].time > calls[0].time, `${label}: attack has non-zero duration`);

    // Monotonic timestamps, non-negative gain, and no abrupt mid-envelope step jumps.
    for (let i = 1; i < calls.length; i++) {
        assert.ok(calls[i].time >= calls[i - 1].time, `${label}: monotonic timestamps at call ${i} (${calls[i - 1].time} -> ${calls[i].time})`);
        assert.ok(calls[i].value >= 0, `${label}: non-negative gain at call ${i}`);
        if (calls[i].fn === 'setValueAtTime') {
            assert.ok(
                Math.abs(calls[i].value - calls[i - 1].value) <= 1e-9,
                `${label}: no abrupt setValueAtTime jump at call ${i} (${calls[i - 1].value} -> ${calls[i].value})`
            );
        }
    }

    // Ends near silence at or before stopTime.
    const last = calls[calls.length - 1];
    assert.ok(
        last.fn === 'exponentialRampToValueAtTime' || last.fn === 'linearRampToValueAtTime',
        `${label}: smooth release ramp (got ${last.fn})`
    );
    assert.ok(last.value <= 0.001, `${label}: releases to near silence (${last.value})`);
    assert.ok(last.time <= source.stopTime + 1e-9, `${label}: release completes before stopTime (${last.time} <= ${source.stopTime})`);

    // If routed through a filter with a sweep, verify frequency anchor and monotonicity.
    const filter = findConnectedFilter(source);
    if (filter && filter.frequency.calls.length > 0) {
        const fCalls = filter.frequency.calls;
        assert.equal(fCalls[0].fn, 'setValueAtTime', `${label}: filter frequency anchored before sweep`);
        for (let i = 1; i < fCalls.length; i++) {
            assert.ok(fCalls[i].time >= fCalls[i - 1].time, `${label}: filter timestamps monotonic`);
            assert.ok(fCalls[i].value > 0, `${label}: filter frequency positive`);
        }
    }

    // Any buffer source playing longer than its buffer duration must loop.
    if (source.kind === 'bufferSource' && source.buffer && (source.stopTime - source.startTime) > source.buffer.duration) {
        assert.equal(source.loop, true, `${label}: long noise buffer enables looping`);
    }
}

test('headless Node import works without browser DOM or AudioContext', () => {
    assert.equal(typeof S.Sound, 'function');
    assert.equal(typeof S.compose, 'function');
    assert.equal(typeof S.degToMidi, 'function');
    assert.equal(typeof S.midiHz, 'function');
    assert.ok(Array.isArray(S.MAJOR) && S.MAJOR.length === 7);
    assert.ok(Array.isArray(S.MINOR) && S.MINOR.length === 7);
    assert.ok(Array.isArray(S.FX_NAMES) && S.FX_NAMES.length >= 10);

    withAudioGlobals({}, () => {
        const sound = new S.Sound();
        assert.equal(sound.ready(), false);
        assert.doesNotThrow(() => {
            sound.unlock();
            sound.setMuted(true);
            sound.setMuted(false);
            sound.play(42, 57);
            sound.pump();
            sound.fx('points');
            sound.voice(0, 440, 0.1);
            sound.hiss(0, 0.1);
            sound.stop();
        });
        assert.equal(sound.ready(), false);
    });
});

test('handles webkitAudioContext fallback, suspended, closed, and throwing contexts safely', () => {
    // webkitAudioContext fallback
    const webkitMock = createMockAudioContextClass({ initialState: 'running' });
    withAudioGlobals({ window: { webkitAudioContext: webkitMock.MockAudioContext } }, () => {
        const sound = new S.Sound();
        sound.unlock();
        assert.equal(sound.ready(), true);
        assert.equal(webkitMock.instances.length, 1);
    });

    // Suspended context with rejected resume
    const suspendedMock = createMockAudioContextClass({ initialState: 'suspended', rejectResume: true });
    withAudioGlobals({ AudioContext: suspendedMock.MockAudioContext }, () => {
        const sound = new S.Sound();
        assert.doesNotThrow(() => sound.unlock());
        assert.equal(sound.ready(), false);
        assert.equal(suspendedMock.instances[0].resumeCalls, 1);
        sound.fx('points');
        assert.equal(suspendedMock.instances[0].oscillators.length, 0);
        assert.equal(suspendedMock.instances[0].bufferSources.length, 0);
    });

    // Suspended context with synchronous throw on resume
    const syncThrowResume = createMockAudioContextClass({ initialState: 'suspended', throwOnResume: true });
    withAudioGlobals({ AudioContext: syncThrowResume.MockAudioContext }, () => {
        const sound = new S.Sound();
        assert.doesNotThrow(() => sound.unlock());
        assert.equal(sound.ready(), false);
    });

    // Closed context
    const closedMock = createMockAudioContextClass({ initialState: 'closed' });
    withAudioGlobals({ AudioContext: closedMock.MockAudioContext }, () => {
        const sound = new S.Sound();
        sound.unlock();
        assert.equal(sound.ready(), false);
        assert.doesNotThrow(() => {
            sound.unlock();
            sound.setMuted(true);
            sound.play(1, 57);
            sound.fx('crash');
        });
    });

    // Throwing constructor
    const throwingCtor = createMockAudioContextClass({ throwOnConstruct: true });
    withAudioGlobals({ AudioContext: throwingCtor.MockAudioContext }, () => {
        const sound = new S.Sound();
        assert.doesNotThrow(() => {
            sound.unlock();
            sound.setMuted(true);
            sound.play(1, 57);
            sound.fx('horn');
        });
        assert.equal(sound.ctx, null);
        assert.equal(sound.ready(), false);
    });

    // Throwing node creation mid-playback
    const throwingNodes = createMockAudioContextClass({ throwOnOscillator: true, throwOnBufferSource: true });
    withAudioGlobals({ AudioContext: throwingNodes.MockAudioContext }, () => {
        const sound = new S.Sound();
        sound.unlock();
        assert.equal(sound.ready(), true);
        const warnings = [];
        const origWarn = console.warn;
        console.warn = (...args) => warnings.push(args);
        try {
            assert.doesNotThrow(() => {
                sound.fx('points');
                sound.fx('crash');
                sound.voice(1, 440, 0.1, { wave: 'sine' });
                sound.hiss(1, 0.1, { freq: 2000 });
            });
        } finally {
            console.warn = origWarn;
        }
        assert.ok(
            warnings.some(args => String(args[0]).includes('voice failed')),
            'logs warning when voice fails'
        );
        assert.ok(
            warnings.some(args => String(args[0]).includes('hiss failed')),
            'logs warning when hiss fails'
        );
    });
});

test('mute and unmute control master gain and suppress SFX scheduling', () => {
    const mock = createMockAudioContextClass({ initialState: 'running', initialTime: 2.0 });
    withAudioGlobals({ AudioContext: mock.MockAudioContext }, () => {
        const sound = new S.Sound();
        // Muting before unlock initializes master gain to silence.
        sound.setMuted(true);
        assert.equal(sound.muted, true);
        sound.unlock();
        const ctx = mock.instances[0];
        assert.equal(sound.master.gain.value, 0);

        // Muted SFX calls schedule no sources.
        sound.fx('points');
        sound.fx('crash');
        assert.equal(ctx.oscillators.length, 0);
        assert.equal(ctx.bufferSources.length, 0);

        // Unmuting restores master gain and enables SFX.
        sound.setMuted(false);
        assert.equal(sound.muted, false);
        const masterCalls = sound.master.gain.calls;
        assert.ok(masterCalls.length >= 1);
        assert.ok(masterCalls[masterCalls.length - 1].value > 0);

        sound.fx('points');
        assert.ok(ctx.oscillators.length + ctx.bufferSources.length > 0);
    });
});

test('every public SFX schedules valid, click-free envelopes and stops all sources', () => {
    const mock = createMockAudioContextClass({ initialState: 'running', initialTime: 5.0 });
    withAudioGlobals({ AudioContext: mock.MockAudioContext }, () => {
        const sound = new S.Sound();
        sound.unlock();
        const ctx = mock.instances[0];

        const invocations = S.FX_NAMES.map(name => ({ name, arg: name === 'arrive' ? true : name === 'chuff' ? 0.6 : undefined }));
        invocations.push(
            { name: 'arrive', arg: false },
            { name: 'arrive', arg: { onTime: true, streak: 3 } },
            { name: 'arrive', arg: 4 },
            { name: 'chuff', arg: undefined },
            { name: 'chuff', arg: -10 },
            { name: 'chuff', arg: 50 }
        );

        for (const { name, arg } of invocations) {
            const oscBefore = ctx.oscillators.length;
            const bufBefore = ctx.bufferSources.length;
            sound.fx(name, arg);
            const newOscs = ctx.oscillators.slice(oscBefore);
            const newBufs = ctx.bufferSources.slice(bufBefore);
            const allSources = newOscs.concat(newBufs);

            const label = `${name}(${arg === undefined ? '' : JSON.stringify(arg)})`;
            assert.ok(allSources.length > 0, `${label}: schedules at least one audio source`);
            for (let i = 0; i < allSources.length; i++) {
                assertCleanEnvelope(allSources[i], `${label} source[${i}]`);
            }
        }

        // Unknown SFX names are silently ignored.
        const totalBefore = ctx.oscillators.length + ctx.bufferSources.length;
        sound.fx('nonexistent_effect');
        assert.equal(ctx.oscillators.length + ctx.bufferSources.length, totalBefore);
    });
});

test('gameplay SFX have distinct, expressive behavioral characteristics', () => {
    const mock = createMockAudioContextClass({ initialState: 'running', initialTime: 3.0 });
    withAudioGlobals({ AudioContext: mock.MockAudioContext }, () => {
        const sound = new S.Sound();
        sound.unlock();
        const ctx = mock.instances[0];

        const capture = (name, arg) => {
            const o0 = ctx.oscillators.length;
            const b0 = ctx.bufferSources.length;
            sound.fx(name, arg);
            return {
                oscs: ctx.oscillators.slice(o0),
                bufs: ctx.bufferSources.slice(b0),
            };
        };

        // Rail-switch points combine filtered noise transients with resonant tonal ping.
        const pts = capture('points');
        assert.ok(pts.bufs.length >= 2, 'points uses filtered noise transients');
        assert.ok(pts.oscs.length >= 2, 'points uses tonal mechanical thud and resonant ping');

        // Arrival: on-time is brighter than late, and streaks escalate pitch upward.
        const late = capture('arrive', false);
        const onTime = capture('arrive', true);
        const streak = capture('arrive', { onTime: true, streak: 3 });
        const maxFreq = res => Math.max(...res.oscs.map(o => o.frequency.calls[0].value));
        assert.ok(maxFreq(onTime) > maxFreq(late), 'on-time arrival chime is brighter than late');
        assert.ok(onTime.oscs.length > late.oscs.length, 'on-time arrival adds harmonic sparkle');
        assert.ok(maxFreq(streak) > maxFreq(onTime), 'combo/streak arrival shifts pitch upward');

        // Crash combines low thud oscillator and multi-layered noise crunch.
        const crash = capture('crash');
        const minCrashFreq = Math.min(...crash.oscs.map(o => o.frequency.calls[0].value));
        assert.ok(minCrashFreq <= 180, 'crash includes low-frequency impact thud');
        assert.ok(crash.bufs.length >= 4, 'crash includes rumble and metallic debris bursts');

        // Level-clear fanfare schedules a multi-voice celebratory sequence.
        const clear = capture('clear');
        assert.ok(clear.oscs.length >= 10, 'clear plays a multi-voice fanfare');

        // Pause descends in pitch while resume ascends symmetrically.
        const pauseFx = capture('pause');
        const resumeFx = capture('resume');
        assert.ok(pauseFx.oscs.length >= 2, 'pause schedules a two-tone cue');
        assert.ok(resumeFx.oscs.length >= 2, 'resume schedules a two-tone cue');
        assert.ok(
            pauseFx.oscs[0].frequency.calls[0].value > pauseFx.oscs[1].frequency.calls[0].value,
            'pause cue descends in frequency'
        );
        assert.ok(
            resumeFx.oscs[0].frequency.calls[0].value < resumeFx.oscs[1].frequency.calls[0].value,
            'resume cue ascends in frequency'
        );

        // Emergency brake combines filtered friction noise with a pitch-sweeping wheel squeal.
        const brakeFx = capture('brake');
        assert.ok(brakeFx.bufs.length >= 1, 'brake schedules filtered friction noise');
        assert.ok(brakeFx.oscs.length >= 1, 'brake schedules tonal wheel squeal');
        assert.ok(
            brakeFx.oscs.some(o => o.frequency.calls.length >= 2 &&
                o.frequency.calls[1].value < o.frequency.calls[0].value),
            'brake squeal sweeps pitch downward during deceleration'
        );
    });
});

test('music playback schedules clean voices across intensity levels and cleans up on stop', () => {
    const mock = createMockAudioContextClass({ initialState: 'running', initialTime: 0.0 });
    withAudioGlobals({ AudioContext: mock.MockAudioContext }, () => {
        const measureWindow = (intensity) => {
            const sound = new S.Sound();
            sound.unlock();
            const ctx = mock.instances[mock.instances.length - 1];
            sound.setIntensity(intensity);
            sound.play(7, 57);
            assert.ok(sound.timer != null, `play starts scheduler timer (intensity=${intensity})`);

            try {
                sound.pump();
                const beforeWindow = ctx.oscillators.length + ctx.bufferSources.length;
                ctx.currentTime += 0.5;
                sound.pump();
                const afterWindow = ctx.oscillators.length + ctx.bufferSources.length;
                const sources = ctx.oscillators.concat(ctx.bufferSources);
                for (const src of sources) {
                    assertCleanEnvelope(src, `music source (intensity=${intensity})`);
                }
                return { total: afterWindow, windowDelta: afterWindow - beforeWindow };
            } finally {
                sound.stop();
                assert.equal(sound.timer, null, `stop clears scheduler timer (intensity=${intensity})`);
            }
        };

        // Compare identical-length windows on fresh Sound instances (same seed, tonic, start time).
        const low = measureWindow(0.1);
        const high = measureWindow(0.9);
        assert.ok(low.windowDelta > 0, 'pump schedules music sources at low intensity');
        assert.ok(high.windowDelta > low.windowDelta, 'high intensity schedules more sources per equal time window');
        assert.ok(high.total > low.total, 'high intensity schedules more total sources over identical playback window');
    });
});
