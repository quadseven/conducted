class AudioManager {
    constructor() {
        this.context = null;
        this.master = null;
        this.currentMusic = null;
        this.pendingMusic = null;
        this.lastMusic = null;
        this.musicTimer = null;
        this.unlockPromise = null;
        this.muted = false;
    }

    load() {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        this.context = new AudioContextClass();
        this.master = this.context.createGain();
        this.master.gain.value = 0.16;
        this.master.connect(this.context.destination);
    }

    unlock() {
        if (!this.context || this.context.state === "running") return Promise.resolve();
        if (!this.unlockPromise) {
            this.unlockPromise = this.context.resume().then(() => {
                this.unlockPromise = null;
                const pending = this.pendingMusic;
                this.pendingMusic = null;
                if (pending && !this.muted) this.playMusic(pending);
            }).catch(() => { this.unlockPromise = null; });
        }
        return this.unlockPromise;
    }

    tone(frequency, duration, wave = "square", volume = 0.25, delay = 0) {
        if (!this.context || this.muted) return;
        if (this.context.state !== "running") {
            this.unlock().then(() => this.tone(frequency, duration, wave, volume, delay));
            return;
        }
        const start = this.context.currentTime + delay;
        const oscillator = this.context.createOscillator();
        const gain = this.context.createGain();
        oscillator.type = wave;
        oscillator.frequency.setValueAtTime(frequency, start);
        gain.gain.setValueAtTime(volume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
        oscillator.connect(gain);
        gain.connect(this.master);
        oscillator.start(start);
        oscillator.stop(start + duration);
    }

    noise(duration = 0.08, volume = 0.2) {
        if (!this.context || this.muted) return;
        if (this.context.state !== "running") {
            this.unlock().then(() => this.noise(duration, volume));
            return;
        }
        const frames = Math.ceil(this.context.sampleRate * duration);
        const buffer = this.context.createBuffer(1, frames, this.context.sampleRate);
        const channel = buffer.getChannelData(0);
        for (let i = 0; i < frames; i++) channel[i] = Math.random() * 2 - 1;
        const source = this.context.createBufferSource();
        const gain = this.context.createGain();
        source.buffer = buffer;
        gain.gain.setValueAtTime(volume, this.context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.context.currentTime + duration);
        source.connect(gain);
        gain.connect(this.master);
        source.start();
    }

    getSoundMap() {
        return {
            select: () => { this.tone(659, 0.05); this.tone(988, 0.06, "square", 0.2, 0.05); },
            cancel: () => this.tone(196, 0.12, "square", 0.2),
            cursor: () => this.tone(523, 0.035, "square", 0.14),
            blip: () => this.tone(440, 0.025, "triangle", 0.09),
            warp: () => { this.tone(330, 0.06, "triangle", 0.16, 0); this.tone(494, 0.08, "triangle", 0.14, 0.05); this.noise(0.06, 0.08); },
            encounter: () => [392, 523, 659, 784].forEach((note, i) => this.tone(note, 0.07, "square", 0.18, i * 0.055)),
            step: () => this.noise(0.025, 0.08),
            hit: () => { this.noise(0.12, 0.25); this.tone(110, 0.12, "sawtooth", 0.18); },
            hit_super: () => {
                this.noise(0.14, 0.28);
                this.tone(220, 0.07, "sawtooth", 0.2, 0);
                this.tone(392, 0.08, "square", 0.2, 0.05);
                this.tone(587, 0.12, "square", 0.22, 0.1);
            },
            hit_resist: () => {
                this.noise(0.06, 0.12);
                this.tone(147, 0.07, "triangle", 0.15, 0);
                this.tone(110, 0.09, "triangle", 0.12, 0.05);
            },
            hit_crit: () => {
                this.noise(0.16, 0.3);
                this.tone(185, 0.08, "sawtooth", 0.24, 0);
                this.tone(659, 0.07, "square", 0.22, 0.04);
                this.tone(988, 0.13, "square", 0.22, 0.09);
            },
            miss: () => {
                this.noise(0.1, 0.13);
                this.tone(440, 0.06, "triangle", 0.13, 0);
                this.tone(277, 0.09, "triangle", 0.1, 0.05);
            },
            recoil: () => {
                this.noise(0.11, 0.22);
                this.tone(98, 0.09, "sawtooth", 0.19, 0);
                this.tone(73, 0.11, "sawtooth", 0.16, 0.06);
            },
            faint: () => {
                [392, 330, 262, 165].forEach((note, i) => this.tone(note, 0.11, "sawtooth", 0.18, i * 0.085));
            },
            status_inflict: () => {
                [311, 277, 233].forEach((note, i) => this.tone(note, 0.09, "sawtooth", 0.15, i * 0.07));
            },
            status_tick: () => {
                this.noise(0.06, 0.12);
                this.tone(196, 0.06, "sawtooth", 0.15, 0);
                this.tone(147, 0.08, "sawtooth", 0.14, 0.055);
            },
            stat_up: () => {
                [392, 523, 659].forEach((note, i) => this.tone(note, 0.08, "triangle", 0.18, i * 0.065));
            },
            stat_down: () => {
                [494, 370, 277].forEach((note, i) => this.tone(note, 0.08, "triangle", 0.18, i * 0.065));
            },
            item_cure: () => {
                [523, 659, 784, 988].forEach((note, i) => this.tone(note, 0.09, "triangle", 0.18, i * 0.075));
            },
            pp_restore: () => {
                [440, 554, 659, 880].forEach((note, i) => this.tone(note, 0.1, "sine", 0.18, i * 0.07));
            },
            switch_in: () => {
                this.noise(0.06, 0.14);
                this.tone(165, 0.07, "square", 0.15, 0);
                this.tone(587, 0.08, "triangle", 0.16, 0.06);
                this.tone(784, 0.11, "triangle", 0.16, 0.13);
            },
            flee: () => {
                this.noise(0.09, 0.14);
                [330, 440, 587].forEach((note, i) => this.tone(note, 0.06, "triangle", 0.15, i * 0.045));
            },
            ball_throw: () => {
                this.noise(0.08, 0.12);
                [294, 440, 587].forEach((note, i) => this.tone(note, 0.06, "sine", 0.15, i * 0.045));
            },
            ball_wobble: () => {
                this.noise(0.03, 0.12);
                this.tone(330, 0.05, "square", 0.14, 0);
                this.tone(247, 0.06, "triangle", 0.12, 0.045);
            },
            ball_breakout: () => {
                this.noise(0.14, 0.24);
                [523, 311, 196].forEach((note, i) => this.tone(note, 0.07, "sawtooth", 0.18, i * 0.045));
            },
            whistle: () => { this.tone(880, 0.2, "square", 0.18); this.tone(1175, 0.35, "square", 0.16, 0.18); },
            catch: () => [523, 659, 784, 1047].forEach((note, i) => this.tone(note, 0.12, "square", 0.16, i * 0.1)),
            levelup: () => [523, 659, 784, 1047, 1319].forEach((note, i) => this.tone(note, 0.14, "square", 0.18, i * 0.09)),
            heal: () => [392, 494, 587, 784].forEach((note, i) => this.tone(note, 0.18, "triangle", 0.2, i * 0.12)),
            chug: () => { this.noise(0.05, 0.16); this.tone(82, 0.06, "square", 0.14); }
        };
    }

    hasSound(name) {
        return Object.prototype.hasOwnProperty.call(this.getSoundMap(), name);
    }

    playSound(name) {
        const sounds = this.getSoundMap();
        (sounds[name] || sounds.select)();
    }

    playMusic(name) {
        if (name) this.lastMusic = name;
        if (!this.context || this.muted) return;
        if (this.context.state !== "running") {
            this.pendingMusic = name;
            return;
        }
        if (this.currentMusic === name) return;
        this.stopMusic();
        this.currentMusic = name;
        this.lastMusic = name;
        const songs = {
            title: [262, 330, 392, 523, 392, 330],
            overworld: [262, 294, 330, 392, 330, 294, 247, 294],
            battle: [220, 220, 262, 220, 330, 294, 262, 196],
            victory: [392, 523, 659, 784, 659, 784]
        };
        const notes = songs[name] || songs.overworld;
        let index = 0;
        const tick = () => {
            if (this.currentMusic !== name) return;
            this.tone(notes[index % notes.length], 0.14, "square", 0.1);
            if (index % 2 === 0) this.tone(notes[index % notes.length] / 2, 0.18, "triangle", 0.06);
            index++;
        };
        tick();
        this.musicTimer = setInterval(tick, 180);
    }

    stopMusic() {
        if (this.musicTimer) clearInterval(this.musicTimer);
        this.musicTimer = null;
        this.currentMusic = null;
        this.pendingMusic = null;
    }

    toggleMute() {
        this.muted = !this.muted;
        if (this.muted) {
            const track = this.currentMusic || this.pendingMusic || this.lastMusic;
            this.stopMusic();
            this.lastMusic = track;
        } else if (this.lastMusic) {
            this.playMusic(this.lastMusic);
            if (this.context && this.context.state !== "running") {
                this.unlock();
            }
        }
        return this.muted;
    }
}

if (typeof module !== "undefined" && module.exports) module.exports = AudioManager;
