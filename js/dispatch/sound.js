// Runaway Junction: procedural chiptune and sound effects (Web Audio).
//
// No audio files. The music is composed at run time from a seed: a chord
// progression, a two-bar motif developed over eight bars, a walking bass, an
// arpeggio layer and a "chuff-a-chuff" noise rhythm that sounds like wheels
// on rail joints. Tempo and key follow the game: faster and minor while the
// runaway is loose and quick.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.DispatchSound = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // ------------------------------------------------------------------
    // Composition (pure, testable)

    const MAJOR = [0, 2, 4, 5, 7, 9, 11];
    const MINOR = [0, 2, 3, 5, 7, 8, 10];
    // Progressions as scale degrees (0 = I). Two 4-bar phrases.
    const PROGRESSIONS = {
        major: [[0, 4, 5, 3], [0, 3, 4, 4]],
        minor: [[0, 5, 2, 6], [0, 3, 6, 4]]
    };
    const RHYTHMS = [
        [0, 4, 6, 8, 12],
        [0, 2, 4, 8, 10, 12, 14],
        [0, 3, 6, 8, 12, 14],
        [0, 4, 8, 10, 11, 12],
        [0, 6, 8, 10, 12]
    ];

    function rng(seed) {
        let a = seed >>> 0;
        return () => {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = Math.imul(a ^ (a >>> 15), a | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // Returns { bars: [{ chord, lead: [{step, deg, len}], ... }], scale }.
    // Degrees are scale steps above the key's tonic; the player turns them
    // into pitches, so one composition can play in any key and mode.
    function compose(seed, mode) {
        const r = rng(seed);
        const prog = PROGRESSIONS[mode] || PROGRESSIONS.major;
        const chords = prog[0].concat(prog[1]);
        const motifRhythm = [RHYTHMS[Math.floor(r() * RHYTHMS.length)], RHYTHMS[Math.floor(r() * RHYTHMS.length)]];
        const bars = [];
        let deg = 7 + chords[0] + (r() < 0.5 ? 2 : 0);
        let motif = null;
        for (let b = 0; b < 8; b++) {
            const chord = chords[b];
            const tones = [chord, chord + 2, chord + 4].map(d => d + 7);
            const rhythm = motifRhythm[b % 2];
            let lead;
            if (b === 2 || b === 6) {
                // answer phrase: the opening motif moved to the new chord
                const shift = chord - chords[0];
                lead = motif[0].map(n => ({ step: n.step, deg: Math.max(4, Math.min(16, n.deg + shift)), len: n.len }));
            } else {
                lead = [];
                for (let i = 0; i < rhythm.length; i++) {
                    const step = rhythm[i];
                    const len = (rhythm[i + 1] || 16) - step;
                    const strong = step % 8 === 0;
                    if (strong) {
                        // land on the nearest chord tone
                        let best = tones[0];
                        for (const t of tones) for (const o of [-7, 0, 7]) if (Math.abs(t + o - deg) < Math.abs(best - deg)) best = t + o;
                        deg = best;
                    } else {
                        deg += [-2, -1, -1, 1, 1, 2][Math.floor(r() * 6)];
                    }
                    deg = Math.max(4, Math.min(14, deg));
                    lead.push({ step, deg, len: Math.max(1, Math.min(len, 6)) });
                }
                if (b === 7) { lead = lead.filter(n => n.step < 12); lead.push({ step: 12, deg: 7, len: 4 }); }
            }
            if (b < 2) motif = motif || [];
            if (b < 2) motif[b] = lead;
            bars.push({ chord, lead });
        }
        return { bars, mode };
    }

    function degToMidi(tonic, scale, deg) {
        const oct = Math.floor(deg / 7);
        const i = ((deg % 7) + 7) % 7;
        return tonic + oct * 12 + scale[i];
    }
    const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);

    // ------------------------------------------------------------------
    // Playback

    const EPS = 0.0001;

    function resolveAudioContextCtor() {
        const scope = typeof window !== 'undefined'
            ? window
            : (typeof globalThis !== 'undefined' ? globalThis : null);
        return (scope && (scope.AudioContext || scope.webkitAudioContext)) || null;
    }

    function finiteOr(val, fallback) {
        return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
    }

    function Sound() {
        this.ctx = null;
        this.muted = false;
        this.song = null;
        this.intensity = 0;
        this.timer = null;
    }

    Sound.prototype.unlock = function () {
        const AC = resolveAudioContextCtor();
        if (!AC) return;
        if (this.ctx && this.ctx.state === 'closed') return;
        if (!this.ctx) {
            try {
                const ctx = new AC();
                const master = ctx.createGain();
                master.gain.value = this.muted ? 0 : 0.5;
                master.connect(ctx.destination);
                const musicBus = ctx.createGain();
                musicBus.gain.value = 0.3;
                musicBus.connect(master);
                const sfxBus = ctx.createGain();
                sfxBus.gain.value = 0.9;
                sfxBus.connect(master);
                // Pulse waves with a chosen duty cycle, from their Fourier series.
                const pulse = {};
                for (const duty of [0.125, 0.25, 0.5]) {
                    const n = 40, re = new Float32Array(n), im = new Float32Array(n);
                    for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
                    pulse[duty] = ctx.createPeriodicWave(re, im);
                }
                const sampleRate = Math.max(1, Math.floor(finiteOr(ctx.sampleRate, 44100)));
                const noiseBuf = ctx.createBuffer(1, sampleRate, sampleRate);
                const ch = noiseBuf.getChannelData(0);
                let seed = 12345;
                for (let i = 0; i < sampleRate; i++) {
                    seed = (seed * 1103515245 + 12345) >>> 0;
                    ch[i] = (seed / 4294967296) * 2 - 1;
                }
                this.ctx = ctx;
                this.master = master;
                this.musicBus = musicBus;
                this.sfxBus = sfxBus;
                this.pulse = pulse;
                this.noiseBuf = noiseBuf;
            } catch (e) {
                this.ctx = null;
                this.master = null;
                this.musicBus = null;
                this.sfxBus = null;
                this.pulse = null;
                this.noiseBuf = null;
                return;
            }
        }
        if (this.ctx && this.ctx.state !== 'running' && typeof this.ctx.resume === 'function') {
            try {
                const pr = this.ctx.resume();
                if (pr && typeof pr.catch === 'function') pr.catch(() => {});
            } catch (e) {
                // Ignore resume failures (e.g. autoplay policy or closed context).
            }
        }
    };

    Sound.prototype.setMuted = function (m) {
        this.muted = Boolean(m);
        if (!this.master || !this.ctx || this.ctx.state === 'closed') return;
        const target = this.muted ? 0 : 0.5;
        try {
            const now = Math.max(0, finiteOr(this.ctx.currentTime, 0));
            if (typeof this.master.gain.setTargetAtTime === 'function') {
                this.master.gain.setTargetAtTime(target, now, 0.02);
            } else if (typeof this.master.gain.setValueAtTime === 'function') {
                this.master.gain.setValueAtTime(target, now);
            } else {
                this.master.gain.value = target;
            }
        } catch (e) {
            // Keep mute state updated even if the AudioContext rejects scheduling.
        }
    };

    Sound.prototype.ready = function () {
        return Boolean(this.ctx && this.ctx.state === 'running');
    };

    Sound.prototype.voice = function (t, hz, dur, o) {
        if (!this.ready()) return;
        const opts = o || {};
        const vol = finiteOr(opts.vol, 0.25);
        if (vol <= 0) return;
        const ctx = this.ctx;
        const startTime = Math.max(0, finiteOr(t, finiteOr(ctx.currentTime, 0)));
        const length = Math.max(0.005, finiteOr(dur, 0.05));
        const freq = Math.max(20, finiteOr(hz, 440));
        const peak = Math.max(EPS, vol);
        const attack = Math.min(length, Math.max(0.002, finiteOr(opts.attack, 0.004)));
        const decay = Math.max(0.004, finiteOr(opts.decay, 0.045));
        const sustainRatio = Math.max(0.001, Math.min(1, finiteOr(opts.sustain, 0.7)));
        const sustainVal = Math.max(EPS, peak * sustainRatio);
        const release = Math.max(0.005, finiteOr(opts.release, 0.03));

        const attackEnd = startTime + attack;
        const noteEnd = startTime + length;
        const decayEnd = Math.min(noteEnd, attackEnd + decay);
        const releaseEnd = noteEnd + release;
        const stopTime = releaseEnd + 0.02;

        try {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            if (opts.wave === 'tri') osc.type = 'triangle';
            else if (opts.wave === 'saw') osc.type = 'sawtooth';
            else if (opts.wave === 'sine') osc.type = 'sine';
            else if (this.pulse && typeof osc.setPeriodicWave === 'function') {
                osc.setPeriodicWave(this.pulse[opts.duty || 0.5] || this.pulse[0.5]);
            } else {
                osc.type = 'square';
            }

            osc.frequency.setValueAtTime(freq, startTime);
            if (typeof opts.slide === 'number' && Number.isFinite(opts.slide) && opts.slide > 0) {
                osc.frequency.exponentialRampToValueAtTime(Math.max(25, freq * opts.slide), noteEnd);
            }
            if (typeof opts.detune === 'number' && Number.isFinite(opts.detune) && osc.detune && typeof osc.detune.setValueAtTime === 'function') {
                osc.detune.setValueAtTime(opts.detune, startTime);
            }

            // Click-free ADSR envelope: smooth attack, smooth decay, level hold, smooth release.
            g.gain.setValueAtTime(EPS, startTime);
            g.gain.linearRampToValueAtTime(peak, attackEnd);
            let holdVal = peak;
            if (sustainRatio < 1 && decayEnd > attackEnd + 1e-6) {
                g.gain.linearRampToValueAtTime(sustainVal, decayEnd);
                holdVal = sustainVal;
                if (noteEnd > decayEnd + 1e-6) g.gain.setValueAtTime(holdVal, noteEnd);
            } else if (noteEnd > attackEnd + 1e-6) {
                g.gain.setValueAtTime(holdVal, noteEnd);
            }
            g.gain.exponentialRampToValueAtTime(EPS, releaseEnd);

            const dest = opts.bus || this.musicBus;
            if (opts.filter && typeof ctx.createBiquadFilter === 'function') {
                const f = ctx.createBiquadFilter();
                f.type = opts.filter.type || 'lowpass';
                const fStart = Math.max(20, finiteOr(opts.filter.freq, 2400));
                f.frequency.setValueAtTime(fStart, startTime);
                if (typeof opts.filter.sweep === 'number' && Number.isFinite(opts.filter.sweep) && opts.filter.sweep > 0) {
                    f.frequency.exponentialRampToValueAtTime(Math.max(20, opts.filter.sweep), noteEnd);
                }
                if (typeof opts.filter.q === 'number' && Number.isFinite(opts.filter.q) && f.Q && typeof f.Q.setValueAtTime === 'function') {
                    f.Q.setValueAtTime(Math.max(0.1, opts.filter.q), startTime);
                }
                osc.connect(f);
                f.connect(g);
            } else {
                osc.connect(g);
            }
            g.connect(dest);
            osc.start(startTime);
            osc.stop(stopTime);
        } catch (e) {
            if (typeof console !== 'undefined' && typeof console.warn === 'function') {
                console.warn('[DispatchSound] voice failed:', e);
            }
        }
    };

    Sound.prototype.hiss = function (t, dur, o) {
        if (!this.ready() || !this.noiseBuf) return;
        const opts = o || {};
        const vol = finiteOr(opts.vol, 0.2);
        if (vol <= 0) return;
        const ctx = this.ctx;
        const startTime = Math.max(0, finiteOr(t, finiteOr(ctx.currentTime, 0)));
        const length = Math.max(0.005, finiteOr(dur, 0.05));
        const peak = Math.max(EPS, vol);
        const attack = Math.min(length * 0.3, Math.max(0.002, finiteOr(opts.attack, 0.003)));
        const attackEnd = startTime + attack;
        const endTime = startTime + length;
        const stopTime = endTime + 0.02;

        try {
            const src = ctx.createBufferSource();
            src.buffer = this.noiseBuf;
            src.loop = true;

            const f = ctx.createBiquadFilter();
            f.type = opts.type || 'highpass';
            const freq = Math.max(20, finiteOr(opts.freq, 5000));
            f.frequency.setValueAtTime(freq, startTime);
            if (typeof opts.sweep === 'number' && Number.isFinite(opts.sweep) && opts.sweep > 0) {
                f.frequency.exponentialRampToValueAtTime(Math.max(20, opts.sweep), endTime);
            }
            if (typeof opts.q === 'number' && Number.isFinite(opts.q) && f.Q && typeof f.Q.setValueAtTime === 'function') {
                f.Q.setValueAtTime(Math.max(0.1, opts.q), startTime);
            }

            const g = ctx.createGain();
            g.gain.setValueAtTime(EPS, startTime);
            g.gain.linearRampToValueAtTime(peak, attackEnd);
            g.gain.exponentialRampToValueAtTime(EPS, endTime);

            src.connect(f);
            f.connect(g);
            g.connect(opts.bus || this.musicBus);
            const offset = ((startTime * 7.31) % 0.8 + 0.8) % 0.8;
            src.start(startTime, offset);
            src.stop(stopTime);
        } catch (e) {
            if (typeof console !== 'undefined' && typeof console.warn === 'function') {
                console.warn('[DispatchSound] hiss failed:', e);
            }
        }
    };

    // ------------------------------------------------------------------
    // Music

    Sound.prototype.play = function (seed, tonic) {
        this.stop();
        if (!this.ctx || this.ctx.state === 'closed') return;
        const s = finiteOr(seed, 1);
        this.songs = { major: compose(s, 'major'), minor: compose(s + 1, 'minor') };
        this.tonic = finiteOr(tonic, 57);
        this.step = 0;
        this.next = Math.max(0, finiteOr(this.ctx.currentTime, 0)) + 0.08;
        this.timer = setInterval(() => this.pump(), 30);
    };

    Sound.prototype.stop = function () {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    };

    Sound.prototype.setIntensity = function (x) {
        const v = finiteOr(x, 0);
        this.intensity = Math.max(0, Math.min(1, v));
    };

    Sound.prototype.pump = function () {
        if (!this.songs) return;
        if (!this.ready()) {
            this.next = this.ctx ? Math.max(0, finiteOr(this.ctx.currentTime, 0)) + 0.08 : 0;
            return;
        }
        const now = Math.max(0, finiteOr(this.ctx.currentTime, 0));
        while (this.next < now + 0.15) {
            const bpm = 116 + this.intensity * 44;
            const dur = 60 / bpm / 4;
            this.playStep(this.step, this.next, dur);
            this.step++;
            this.next += dur;
        }
    };

    Sound.prototype.playStep = function (n, t, dur) {
        if (!this.songs || !this.ready()) return;
        const tense = this.intensity > 0.55;
        const song = tense ? this.songs.minor : this.songs.major;
        const scale = tense ? MINOR : MAJOR;
        const barIdx = Math.floor(n / 16) % 8, step = n % 16;
        const bar = song.bars[barIdx];
        const tonic = this.tonic;
        // lead
        for (const note of bar.lead) {
            if (note.step !== step) continue;
            this.voice(t, midiHz(degToMidi(tonic + 12, scale, note.deg)), note.len * dur * 0.9, { duty: 0.25, vol: 0.2, sustain: 0.6 });
        }
        // bass: root on the beat, fifth on the "and", a pickup at the bar end
        const root = degToMidi(tonic - 12, scale, bar.chord);
        if (step === 0 || step === 8) this.voice(t, midiHz(root), dur * 3, { wave: 'tri', vol: 0.4, sustain: 0.8 });
        if (step === 4 || step === 12) this.voice(t, midiHz(root + 7), dur * 2, { wave: 'tri', vol: 0.32 });
        if (step === 14) this.voice(t, midiHz(root + 12), dur * 1.5, { wave: 'tri', vol: 0.28 });
        // arpeggio, louder as the chase heats up
        if (this.intensity > 0.2 && step % 2 === 0) {
            const tones = [0, 2, 4, 7];
            const d = bar.chord + tones[(step / 2) % 4];
            this.voice(t, midiHz(degToMidi(tonic + 12, scale, d)), dur * 0.8, { duty: 0.125, vol: 0.05 + this.intensity * 0.08 });
        }
        // wheels on rail joints: chuff-a-chuff
        const accent = step % 4 === 0 ? 0.16 : step % 4 === 2 ? 0.09 : step % 4 === 3 ? 0.04 : 0;
        if (accent) this.hiss(t, dur * 0.9, { freq: step % 4 === 0 ? 2500 : 6000, vol: accent });
        if (step === 0 || step === 8 || (tense && step === 10)) this.voice(t, 110, 0.09, { wave: 'sine', slide: 0.4, vol: 0.5 });
        if (step === 4 || step === 12) this.hiss(t, 0.12, { type: 'bandpass', freq: 1800, vol: 0.2 });
    };

    // ------------------------------------------------------------------
    // Effects

    function parseArriveArg(arg) {
        if (arg && typeof arg === 'object') {
            const good = arg.onTime != null ? Boolean(arg.onTime) : (arg.good != null ? Boolean(arg.good) : true);
            const rawStreak = arg.streak != null ? arg.streak : (arg.combo != null ? arg.combo : 0);
            const streak = Math.max(0, Math.min(8, Math.floor(finiteOr(rawStreak, 0))));
            return { good, streak };
        }
        if (typeof arg === 'number' && Number.isFinite(arg)) {
            if (arg <= 0) return { good: false, streak: 0 };
            return { good: true, streak: Math.max(0, Math.min(8, Math.floor(arg) - 1)) };
        }
        return { good: Boolean(arg), streak: 0 };
    }

    const FX = {
        // Metallic mechanical rail-switch clack: lever release transient, heavy
        // iron blade throw, locking clack, and subtle resonant steel ping.
        points(s, t) {
            const bus = s.sfxBus;
            s.hiss(t, 0.03, { type: 'bandpass', freq: 3400, sweep: 2200, q: 2.2, vol: 0.42, attack: 0.002, bus });
            s.voice(t + 0.025, 210, 0.045, { wave: 'tri', vol: 0.28, slide: 0.55, attack: 0.002, release: 0.02, bus });
            s.hiss(t + 0.055, 0.045, { type: 'bandpass', freq: 1950, sweep: 1150, q: 3.0, vol: 0.46, attack: 0.002, bus });
            s.voice(t + 0.058, 1480, 0.055, { wave: 'sine', vol: 0.12, attack: 0.002, decay: 0.025, sustain: 0.25, release: 0.05, bus });
            s.voice(t + 0.058, 2220, 0.035, { wave: 'sine', vol: 0.06, attack: 0.002, decay: 0.018, sustain: 0.2, release: 0.035, bus });
        },
        // Tactile double deadbolt refusal thud when points are occupied.
        locked(s, t) {
            const bus = s.sfxBus;
            s.hiss(t, 0.03, { type: 'bandpass', freq: 900, q: 2.0, vol: 0.22, bus });
            s.voice(t, 145, 0.14, { duty: 0.5, vol: 0.22, slide: 0.85, attack: 0.004, release: 0.04, bus });
            s.voice(t + 0.17, 110, 0.18, { duty: 0.5, vol: 0.24, slide: 0.82, attack: 0.004, release: 0.05, bus });
        },
        // Crisp 3-pulse railway crossing warning bell.
        gateRed(s, t) {
            const bus = s.sfxBus;
            for (let i = 0; i < 3; i++) {
                const at = t + i * 0.15;
                s.hiss(at, 0.018, { type: 'bandpass', freq: 4200, q: 3.0, vol: 0.14, attack: 0.002, bus });
                s.voice(at, 1318.5, 0.085, { wave: 'sine', vol: 0.2, attack: 0.002, decay: 0.035, sustain: 0.4, release: 0.055, bus });
                s.voice(at, 1975.5, 0.065, { wave: 'sine', vol: 0.1, attack: 0.002, decay: 0.025, sustain: 0.3, release: 0.045, bus });
                s.voice(at, 2637, 0.04, { wave: 'tri', vol: 0.05, attack: 0.002, decay: 0.018, sustain: 0.2, release: 0.03, bus });
            }
        },
        // Warm ascending two-tone clear confirmation chime.
        gateGreen(s, t) {
            const bus = s.sfxBus;
            s.voice(t, 880, 0.09, { wave: 'sine', vol: 0.19, attack: 0.004, sustain: 0.6, release: 0.05, bus });
            s.voice(t, 1760, 0.055, { wave: 'sine', vol: 0.05, attack: 0.004, sustain: 0.35, release: 0.04, bus });
            s.voice(t + 0.095, 1174.7, 0.13, { wave: 'sine', vol: 0.21, attack: 0.004, sustain: 0.65, release: 0.075, bus });
            s.voice(t + 0.095, 2349.3, 0.08, { wave: 'sine', vol: 0.06, attack: 0.004, sustain: 0.35, release: 0.06, bus });
        },
        // Rich locomotive horn triad with smooth brassy envelope and air breath.
        horn(s, t) {
            const bus = s.sfxBus;
            s.hiss(t, 0.42, { type: 'bandpass', freq: 1400, sweep: 1000, q: 1.5, vol: 0.05, attack: 0.04, bus });
            for (const [hz, detune] of [[311.1, -4], [370, 0], [466.2, 5]]) {
                s.voice(t, hz, 0.48, { duty: 0.5, vol: 0.11, detune, attack: 0.038, sustain: 0.88, release: 0.14, filter: { type: 'lowpass', freq: 2200 }, bus });
            }
        },
        // Classic two-tone steam whistle with gentle air shimmer.
        whistle(s, t) {
            const bus = s.sfxBus;
            s.voice(t, 1046.5, 0.22, { wave: 'sine', vol: 0.17, attack: 0.02, sustain: 0.85, release: 0.06, bus });
            s.voice(t, 1568, 0.2, { wave: 'sine', vol: 0.05, attack: 0.025, sustain: 0.6, release: 0.05, bus });
            s.voice(t + 0.25, 1318.5, 0.44, { wave: 'sine', vol: 0.18, attack: 0.02, sustain: 0.85, release: 0.11, bus });
            s.voice(t + 0.25, 1975.5, 0.4, { wave: 'sine', vol: 0.055, attack: 0.025, sustain: 0.6, release: 0.1, bus });
            s.hiss(t, 0.68, { type: 'bandpass', freq: 3100, sweep: 2400, q: 2.0, vol: 0.055, attack: 0.03, bus });
        },
        // Heavy iron coupler latch + locking pin ping.
        couple(s, t) {
            const bus = s.sfxBus;
            s.hiss(t, 0.16, { type: 'bandpass', freq: 2200, sweep: 950, q: 2.2, vol: 0.62, attack: 0.002, bus });
            s.voice(t, 220, 0.22, { duty: 0.25, vol: 0.28, slide: 0.44, attack: 0.003, release: 0.06, bus });
            s.voice(t, 95, 0.14, { wave: 'sine', vol: 0.34, slide: 0.5, attack: 0.002, release: 0.05, bus });
            s.hiss(t + 0.11, 0.09, { type: 'bandpass', freq: 3100, q: 3.0, vol: 0.34, attack: 0.002, bus });
            s.voice(t + 0.115, 1380, 0.07, { wave: 'sine', vol: 0.1, attack: 0.002, sustain: 0.25, release: 0.06, bus });
        },
        // Impactful derailment crunch: sub-bass thud, sweeping rumble, gritty
        // descending grind, and staggered metallic debris clatters.
        crash(s, t) {
            const bus = s.sfxBus;
            s.voice(t, 135, 0.55, { wave: 'sine', vol: 0.52, slide: 0.25, attack: 0.003, decay: 0.18, sustain: 0.35, release: 0.16, bus });
            s.hiss(t, 1.5, { type: 'lowpass', freq: 4800, sweep: 110, vol: 0.85, attack: 0.004, bus });
            s.voice(t, 175, 0.85, { wave: 'saw', vol: 0.26, slide: 0.22, attack: 0.004, sustain: 0.55, release: 0.14, filter: { type: 'lowpass', freq: 1800, sweep: 220 }, bus });
            for (let i = 0; i < 6; i++) {
                const at = t + 0.08 + i * 0.125;
                s.hiss(at, 0.085, { type: 'bandpass', freq: 1400 + i * 380, sweep: 800 + i * 180, q: 2.5, vol: 0.36 - i * 0.03, attack: 0.002, bus });
            }
        },
        // Warm three-note station chime with delicate upper shimmer.
        station(s, t) {
            const bus = s.sfxBus;
            [659.25, 523.25, 783.99].forEach((hz, i) => {
                const at = t + i * 0.135;
                s.voice(at, hz, 0.2, { wave: 'sine', vol: 0.15, attack: 0.006, sustain: 0.55, release: 0.09, bus });
                s.voice(at, hz * 2, 0.11, { wave: 'tri', vol: 0.04, attack: 0.006, sustain: 0.3, release: 0.06, bus });
            });
        },
        // Warmer multi-tone arrival/delivery chime with subtle harmonic sparkle
        // and optional escalating pitch/sparkle for streaks/combos.
        arrive(s, t, arg) {
            const bus = s.sfxBus;
            const { good, streak } = parseArriveArg(arg);
            if (!good) {
                s.voice(t, 440, 0.09, { wave: 'tri', vol: 0.15, attack: 0.005, sustain: 0.55, release: 0.04, bus });
                s.voice(t + 0.095, 392, 0.12, { wave: 'tri', vol: 0.13, attack: 0.005, sustain: 0.5, release: 0.055, bus });
                return;
            }
            const shift = Math.pow(2, streak / 12);
            const n1 = 987.77 * shift;
            const n2 = 1318.51 * shift;
            s.voice(t, n1, 0.08, { wave: 'tri', vol: 0.16, attack: 0.003, sustain: 0.6, release: 0.05, bus });
            s.voice(t, n1 * 2, 0.05, { wave: 'sine', vol: 0.045, attack: 0.003, sustain: 0.3, release: 0.04, bus });
            s.voice(t + 0.078, n2, 0.125, { wave: 'tri', vol: 0.18, attack: 0.003, sustain: 0.65, release: 0.08, bus });
            s.voice(t + 0.078, n2 * 2, 0.09, { wave: 'sine', vol: 0.06, attack: 0.003, sustain: 0.35, release: 0.07, bus });
            if (streak > 0) {
                const n3 = 1567.98 * shift;
                s.voice(t + 0.15, n3, 0.11, { wave: 'sine', vol: 0.11 + Math.min(0.05, streak * 0.008), attack: 0.003, sustain: 0.45, release: 0.08, bus });
            }
        },
        // Celebratory level-complete fanfare resolving into a warm tonic chord.
        clear(s, t) {
            const bus = s.sfxBus;
            [0, 4, 7, 12, 16, 19, 24].forEach((st, i) => {
                const at = t + i * 0.085;
                const hz = midiHz(60 + st);
                s.voice(at, hz, 0.15, { duty: 0.25, vol: 0.18, attack: 0.004, sustain: 0.65, release: 0.06, bus });
                s.voice(at, hz * 2, 0.09, { wave: 'sine', vol: 0.04, attack: 0.004, sustain: 0.35, release: 0.05, bus });
            });
            const chordAt = t + 0.64;
            for (const [m, vol] of [[60, 0.14], [72, 0.14], [76, 0.12], [79, 0.12], [84, 0.16]]) {
                s.voice(chordAt, midiHz(m), 0.56, { wave: m === 60 ? 'tri' : 'sine', vol, attack: 0.012, sustain: 0.78, release: 0.18, bus });
            }
        },
        // Somber descending minor game-over cadence.
        over(s, t) {
            const bus = s.sfxBus;
            [12, 7, 3, 0, -5].forEach((st, i) => {
                const at = t + i * 0.195;
                const hz = midiHz(57 + st);
                s.voice(at, hz, 0.26, { duty: 0.5, vol: 0.17, attack: 0.008, sustain: 0.65, release: 0.09, bus });
                s.voice(at, hz * 0.5, 0.26, { wave: 'tri', vol: 0.11, attack: 0.01, sustain: 0.6, release: 0.09, bus });
            });
        },
        // Steam valve vent sweep + subtle mechanical reverse-gear clunk.
        reverse(s, t) {
            const bus = s.sfxBus;
            s.voice(t, 165, 0.05, { wave: 'tri', vol: 0.18, slide: 0.7, attack: 0.003, release: 0.025, bus });
            s.hiss(t + 0.015, 0.24, { type: 'bandpass', freq: 3800, sweep: 1400, q: 1.8, vol: 0.2, attack: 0.006, bus });
        },
        // Speed-modulated driving-wheel steam chuff.
        chuff(s, t, v) {
            const speed = Math.max(0, Math.min(2, finiteOr(v, 0.5)));
            s.hiss(t, 0.085, { type: 'bandpass', freq: 900 + speed * 250, sweep: 650 + speed * 150, q: 1.4, vol: 0.12 + speed * 0.03, attack: 0.004, bus: s.sfxBus });
        },
        // Crisp ascending start triad with light shimmer.
        start(s, t) {
            const bus = s.sfxBus;
            [0, 7, 12].forEach((st, i) => {
                const at = t + i * 0.08;
                const hz = midiHz(69 + st);
                s.voice(at, hz, 0.11, { duty: 0.25, vol: 0.17, attack: 0.004, sustain: 0.6, release: 0.05, bus });
                s.voice(at, hz * 2, 0.07, { wave: 'sine', vol: 0.04, attack: 0.004, sustain: 0.3, release: 0.04, bus });
            });
        },
        // Crisp descending two-tone gameplay pause cue.
        pause(s, t) {
            const bus = s.sfxBus;
            s.voice(t, 659.25, 0.07, { wave: 'sine', vol: 0.15, attack: 0.004, sustain: 0.55, release: 0.045, bus });
            s.voice(t + 0.075, 440, 0.09, { wave: 'tri', vol: 0.14, attack: 0.004, sustain: 0.5, release: 0.05, bus });
        },
        // Crisp ascending two-tone gameplay resume cue.
        resume(s, t) {
            const bus = s.sfxBus;
            s.voice(t, 440, 0.07, { wave: 'tri', vol: 0.14, attack: 0.004, sustain: 0.55, release: 0.045, bus });
            s.voice(t + 0.075, 659.25, 0.095, { wave: 'sine', vol: 0.16, attack: 0.004, sustain: 0.6, release: 0.055, bus });
        },
        // Metallic emergency brake screech with filtered friction hiss and wheel squeal.
        brake(s, t) {
            const bus = s.sfxBus;
            s.hiss(t, 0.22, { type: 'bandpass', freq: 2900, sweep: 1700, q: 4.5, vol: 0.28, attack: 0.008, bus });
            s.voice(t, 2350, 0.19, { wave: 'tri', vol: 0.1, slide: 0.86, attack: 0.01, sustain: 0.65, release: 0.06, bus });
            s.voice(t + 0.01, 3120, 0.16, { wave: 'sine', vol: 0.06, slide: 0.88, attack: 0.012, sustain: 0.5, release: 0.05, bus });
        }
    };

    Sound.prototype.fx = function (name, arg) {
        if (!this.ready() || this.muted || !FX[name]) return;
        try {
            const t = Math.max(0, finiteOr(this.ctx.currentTime, 0)) + 0.01;
            FX[name](this, t, arg);
        } catch (e) {
            if (typeof console !== 'undefined' && typeof console.warn === 'function') {
                console.warn('[DispatchSound] fx failed:', e);
            }
        }
    };

    return { Sound, compose, degToMidi, midiHz, MAJOR, MINOR, FX_NAMES: Object.keys(FX) };
});
