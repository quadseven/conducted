// Chiptune synthesizer and sequencer on Web Audio. No audio files: every song is
// note text in a small MML dialect (see compile()), rendered through pulse, triangle
// and noise voices built here. Sound effects are short procedural gestures.
//
// MML dialect, per channel string:
//   c d e f g a b   notes; + or # sharp, - flat; optional length (1,2,4,8,16,32) and dots
//   r               rest            o4  set octave     > <  octave up / down
//   l8              default length  v10 volume 0..15   q6  gate (6/8 of the note sounds)
//   @1              pulse duty: 0=12.5% 1=25% 2=50%, 3=triangle
//   [ ... ]3        repeat three times      |   loop point (playback returns here)
//   ^4              tie: extend the previous note by a length
//   Noise channel:  k kick, s snare, h hat, H open hat, x crash, t tom (lengths as notes)
(function (CD) {
  'use strict';
  let ctx = null, master = null, musicBus = null, sfxBus = null;
  const MUTE_KEY = 'conducted.audio.muted';
  let unlocked = false, muted = readMutedPreference();
  let musicVolume = 10, sfxVolume = 10;
  const waves = {};
  let noiseBuf = null;

  function readMutedPreference() {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === 'true';
    } catch (error) {
      console.warn('Audio preference could not be loaded:', error);
      return false;
    }
  }

  const NOTE = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  function freq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  // Compile one channel string to events measured in beats (quarter note = 1 beat)
  function compile(src) {
    const ev = [];
    let i = 0, oct = 4, len = 8, vol = 10, gate = 7, duty = 1, t = 0, loopAt = 0;
    const stack = [];
    const s = src.replace(/\s+/g, ' ');
    function num() { let n = ''; while (i < s.length && /[0-9]/.test(s[i])) n += s[i++]; return n === '' ? null : +n; }
    function length() {
      const n = num();
      let beats = 4 / (n || len);
      let add = beats;
      while (s[i] === '.') { add /= 2; beats += add; i++; }
      return beats;
    }
    while (i < s.length) {
      const c = s[i++];
      if (c === ' ') continue;
      if (c === 'o') { oct = num(); continue; }
      if (c === '>') { oct++; continue; }
      if (c === '<') { oct--; continue; }
      if (c === 'l') { len = num(); continue; }
      if (c === 'v') { vol = num(); continue; }
      if (c === 'q') { gate = num(); continue; }
      if (c === '@') { duty = num(); continue; }
      if (c === '|') { loopAt = t; continue; }
      if (c === '[') { stack.push({ at: i, count: null }); continue; }
      if (c === ']') {
        const top = stack[stack.length - 1];
        const n = num() || 2;
        if (top.count === null) top.count = n - 1;
        if (top.count > 0) { top.count--; i = top.at; } else stack.pop();
        continue;
      }
      if (c === '^') { const b = length(); if (ev.length) { ev[ev.length - 1].dur += b; } t += b; continue; }
      if (c === 'r') { t += length(); continue; }
      if (NOTE[c] !== undefined) {
        let n = NOTE[c];
        while (s[i] === '+' || s[i] === '#') { n++; i++; }
        while (s[i] === '-') { n--; i++; }
        const b = length();
        ev.push({ t, dur: b, midi: 12 * (oct + 1) + n, vol, gate, duty });
        t += b; continue;
      }
      if ('kshHxt'.includes(c)) { const b = length(); ev.push({ t, dur: b, drum: c, vol }); t += b; continue; }
    }
    return { ev, len: t, loopAt };
  }

  const songs = {};      // id -> {bpm, chans:[{ev,len,loopAt,inst,vol}]}
  function define(id, def) {
    const chBuilder = typeof def.ch === 'function' ? def.ch : null;
    const sources = !chBuilder && Array.isArray(def.ch) ? def.ch.slice() : null;
    let compiled = null;
    songs[id] = {
      id, bpm: def.bpm, loop: def.loop !== false,
      get chans() {
        if (!compiled) {
          const list = chBuilder ? chBuilder() : sources;
          compiled = Array.isArray(list) ? list.map(src => compile(src)) : [];
        }
        return compiled;
      },
    };
  }

  function ensure() {
    if (ctx || typeof window === 'undefined') return !!ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.6; master.connect(ctx.destination);
    // a gentle low-pass keeps the square waves warm rather than harsh
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 7200; tone.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.55 * musicVolume / 10; musicBus.connect(tone);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.8 * sfxVolume / 10; sfxBus.connect(tone);
    for (const [k, d] of [[0, 0.125], [1, 0.25], [2, 0.5]]) {
      const N = 48, re = new Float32Array(N), im = new Float32Array(N);
      for (let n = 1; n < N; n++) im[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * d) * Math.pow(0.97, n);
      // cosine form of a pulse wave: a_n = 2/(n pi) sin(n pi d)
      for (let n = 1; n < N; n++) { re[n] = im[n]; im[n] = 0; }
      waves[k] = ctx.createPeriodicWave(re, im);
    }
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let lfsr = 0x7fff;
    for (let i = 0; i < d.length; i++) { // 15-bit LFSR noise, the classic handheld hiss
      const bit = (lfsr ^ (lfsr >> 1)) & 1; lfsr = (lfsr >> 1) | (bit << 14);
      d[i] = (lfsr & 1) ? 0.9 : -0.9;
    }
    setInterval(pump, 30);
    return true;
  }
  function unlock() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume();
    if (!unlocked) { unlocked = true; if (want) startSong(want, true); }
  }

  // ---- voices ----
  function tone(bus, when, dur, f, vol, duty, opts) {
    if (muted) return;
    opts = opts || {};
    const o = ctx.createOscillator();
    if (duty === 3) o.type = 'triangle'; else o.setPeriodicWave(waves[duty] || waves[1]);
    o.frequency.setValueAtTime(f, when);
    if (opts.slideTo) o.frequency.exponentialRampToValueAtTime(opts.slideTo, when + dur);
    if (opts.vibrato && dur > 0.25) {
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 5.5; lg.gain.setValueAtTime(0, when); lg.gain.linearRampToValueAtTime(f * 0.012, when + Math.min(0.4, dur));
      lfo.connect(lg); lg.connect(o.frequency); lfo.start(when); lfo.stop(when + dur + 0.05);
    }
    const g = ctx.createGain();
    const peak = vol * (duty === 3 ? 0.34 : 0.12);
    const rel = opts.release || 0.03;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + Math.min(0.006, dur));
    if (dur > 0.02) g.gain.setTargetAtTime(peak * (opts.sustain === undefined ? 0.7 : opts.sustain), when + 0.02, opts.decay || 0.12);
    g.gain.setTargetAtTime(0, when + dur, rel);
    o.connect(g); g.connect(bus);
    o.start(when); o.stop(when + dur + rel * 6);
  }
  function noise(bus, when, dur, vol, type, fr) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type || 'highpass'; f.frequency.value = fr || 2000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, when); g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    src.connect(f); f.connect(g); g.connect(bus);
    src.start(when, Math.random() * 0.5); src.stop(when + dur + 0.02);
  }
  function drum(bus, when, kind, vol) {
    if (muted) return;
    const v = vol / 15;
    if (kind === 'k') {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(140, when); o.frequency.exponentialRampToValueAtTime(42, when + 0.12);
      g.gain.setValueAtTime(0.55 * v, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.16);
      o.connect(g); g.connect(bus); o.start(when); o.stop(when + 0.18);
      noise(bus, when, 0.02, 0.08 * v, 'lowpass', 1200);
    } else if (kind === 's') {
      noise(bus, when, 0.14, 0.3 * v, 'bandpass', 1800);
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle';
      o.frequency.setValueAtTime(220, when); o.frequency.exponentialRampToValueAtTime(120, when + 0.08);
      g.gain.setValueAtTime(0.25 * v, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.09);
      o.connect(g); g.connect(bus); o.start(when); o.stop(when + 0.1);
    } else if (kind === 'h') noise(bus, when, 0.035, 0.12 * v, 'highpass', 7000);
    else if (kind === 'H') noise(bus, when, 0.16, 0.1 * v, 'highpass', 6000);
    else if (kind === 'x') noise(bus, when, 0.7, 0.16 * v, 'highpass', 4000);
    else if (kind === 't') {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle';
      o.frequency.setValueAtTime(180, when); o.frequency.exponentialRampToValueAtTime(90, when + 0.15);
      g.gain.setValueAtTime(0.4 * v, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.18);
      o.connect(g); g.connect(bus); o.start(when); o.stop(when + 0.2);
    }
  }

  // ---- sequencer ----
  let cur = null;       // {song, start, cursors:[{i, base}], gain, onEnd}
  let want = null;      // id of the song that should be playing (kept even while locked/headless)
  let resumeAfterJingle = null;
  const LOOKAHEAD = 0.22;
  const SWITCH_FADE = 0.08;
  const RESUME_FADE = 0.14;

  function rampGain(param, from, to, startTime, endTime) {
    if (
      ctx &&
      typeof ctx.currentTime === 'number' &&
      param &&
      typeof param.setValueAtTime === 'function' &&
      typeof param.linearRampToValueAtTime === 'function'
    ) {
      if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(startTime);
      param.setValueAtTime(from, startTime);
      param.linearRampToValueAtTime(to, endTime);
    } else if (param) {
      param.value = to;
    }
  }

  function startSong(id, opts) {
    if (!ctx || !unlocked) return;
    const song = songs[id]; if (!song) return;
    const fromUnlock = typeof opts === 'boolean' ? opts : !!(opts && opts.fromUnlock);
    const fadeIn = (opts && typeof opts === 'object' && opts.fadeIn > 0) ? opts.fadeIn : 0;
    const fadeOut = cur ? stopCur(SWITCH_FADE) : 0;
    const gain = ctx.createGain();
    gain.connect(musicBus);
    const now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;
    const leadIn = fromUnlock ? 0.05 : 0.06;
    const startAt = now + (fadeOut > 0 ? fadeOut + 0.01 : leadIn);
    if (fadeIn > 0) {
      gain.gain.value = 0;
      rampGain(gain.gain, 0, 1, startAt, startAt + fadeIn);
    } else {
      gain.gain.value = 1;
    }
    cur = { song, gain, start: startAt, cursors: song.chans.map(() => ({ i: 0, base: 0 })), ended: false };
  }
  function stopCur(fade) {
    if (!cur) return 0;
    const g = cur.gain;
    const dur = Math.max(0, fade === undefined ? 0.05 : fade);
    const now = ctx && typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;
    const startVal = g && g.gain && typeof g.gain.value === 'number' ? g.gain.value : 1;
    if (g && g.gain) rampGain(g.gain, startVal, 0, now, now + dur);
    setTimeout(() => { if (g && typeof g.disconnect === 'function') g.disconnect(); }, Math.max(800, Math.ceil(dur * 1000) + 40));
    cur = null;
    return dur;
  }
  function pump() {
    if (!ctx || !cur) return;
    const spb = 60 / cur.song.bpm;
    const horizon = ctx.currentTime + LOOKAHEAD;
    let allDone = true;
    cur.song.chans.forEach((ch, ci) => {
      const cu = cur.cursors[ci];
      if (!ch.ev.length) return;
      for (let guard = 0; guard < 256; guard++) {
        if (cu.i >= ch.ev.length) {
          if (!cur.song.loop) break;
          cu.base += ch.len - ch.loopAt;
          cu.i = ch.ev.findIndex(e => e.t >= ch.loopAt);
          if (cu.i < 0) break;
        }
        const e = ch.ev[cu.i];
        const when = cur.start + (cu.base + e.t) * spb;
        if (when > horizon) { allDone = false; break; }
        cu.i++;
        if (muted || when < ctx.currentTime - 0.05) continue;
        const dur = e.dur * spb;
        if (e.drum) drum(cur.gain, when, e.drum, e.vol);
        else tone(cur.gain, when, dur * (e.gate / 8), freq(e.midi), e.vol / 15, e.duty, { vibrato: e.duty !== 3 && dur > 0.3, decay: e.duty === 3 ? 0.5 : 0.18, sustain: e.duty === 3 ? 0.9 : 0.62 });
      }
      if (cu.i < ch.ev.length) allDone = false;
    });
    if (!cur.song.loop && allDone && !cur.ended) {
      cur.ended = true;
      const endAt = cur.start + Math.max(...cur.song.chans.map(c => c.len)) * spb;
      const me = cur;
      setTimeout(() => { if (cur === me) { stopCur(0.05); if (resumeAfterJingle) { const r = resumeAfterJingle; resumeAfterJingle = null; want = r; startSong(r, { fadeIn: RESUME_FADE }); } } }, Math.max(0, (endAt - ctx.currentTime) * 1000));
    }
  }

  function music(id) {
    if (want === id && (cur || !unlocked)) return;
    want = id; resumeAfterJingle = null;
    if (!id) { if (cur) stopCur(0.2); return; }
    if (ctx && unlocked) startSong(id);
  }
  function playMusic(id) { music(id); }
  function stopMusic() { music(null); }
  // A short fanfare that interrupts the current song and then restarts it
  function jingle(id, resume) {
    const back = resume === undefined ? want : resume;
    want = id;
    if (ctx && unlocked) { startSong(id); resumeAfterJingle = back; }
    else want = back;
  }
  function jingleSeconds(id) {
    const s = songs[id]; if (!s) return 0;
    return Math.max(...s.chans.map(c => c.len)) * 60 / s.bpm;
  }

  // ---- sound effects ----
  function sfx(name, arg) {
    if (!ctx || !unlocked || muted) return;
    const t = ctx.currentTime + 0.01, B = sfxBus;
    const P = (dt, d, f, v, duty, o) => tone(B, t + dt, d, f, v, duty === undefined ? 1 : duty, o);
    switch (name) {
      case 'cursor': P(0, 0.035, 1760, 0.5, 2); break;
      case 'select': P(0, 0.04, 1318, 0.55, 1); P(0.045, 0.06, 1976, 0.55, 1); break;
      case 'cancel': P(0, 0.05, 880, 0.5, 1); P(0.05, 0.06, 660, 0.45, 1); break;
      case 'bump': P(0, 0.09, 98, 0.9, 2, { slideTo: 70 }); break;
      case 'text': P(0, 0.02, 2349, 0.18, 0); break;
      case 'footGrass': noise(B, t, 0.08, 0.14, 'lowpass', 950 + Math.random() * 250); break;
      case 'footPath': P(0, 0.06, 520 + Math.random() * 60, 0.22, 1, { sustain: 0.1, decay: 0.02, release: 0.015 }); break;
      case 'footIndoor': P(0, 0.05, 340 + Math.random() * 40, 0.16, 2, { sustain: 0.05, decay: 0.015, release: 0.012 }); break;
      case 'door':
      case 'doorOpen':
        noise(B, t, 0.14, 0.22, 'bandpass', 700);
        P(0.06, 0.08, 1047, 0.35, 1, { sustain: 0.3, decay: 0.05, release: 0.03 });
        P(0.14, 0.14, 1568, 0.4, 1, { sustain: 0.25, decay: 0.08, release: 0.04 });
        break;
      case 'doorClose':
        noise(B, t, 0.09, 0.2, 'bandpass', 550);
        P(0.06, 0.12, 160, 0.55, 2, { slideTo: 75, sustain: 0.2, decay: 0.05, release: 0.03 });
        break;
      case 'stairs': [523, 659, 784, 1047].forEach((f, i) => P(i * 0.05, 0.05, f, 0.4, 1)); break;
      case 'ledge': P(0, 0.14, 400, 0.5, 2, { slideTo: 160 }); break;
      case 'save': [784, 988, 1175, 1568].forEach((f, i) => P(i * 0.08, 0.1, f, 0.5, 1)); break;
      case 'hit': noise(B, t, 0.16, 0.5, 'lowpass', 1600); P(0, 0.08, 180, 0.6, 2, { slideTo: 60 }); break;
      case 'hitweak': noise(B, t, 0.1, 0.3, 'lowpass', 900); break;
      case 'hitsuper': noise(B, t, 0.24, 0.6, 'lowpass', 2600); P(0, 0.12, 300, 0.7, 2, { slideTo: 50 }); P(0.1, 0.1, 150, 0.6, 2, { slideTo: 40 }); break;
      case 'hitcrit':
        noise(B, t, 0.25, 0.72, 'bandpass', 3600);
        noise(B, t + 0.04, 0.2, 0.45, 'highpass', 5200);
        P(0, 0.1, 440, 0.85, 2, { slideTo: 70 });
        P(0.03, 0.06, 1760, 0.6, 0, { slideTo: 880 });
        P(0.08, 0.08, 2349, 0.5, 0, { slideTo: 1175 });
        P(0.13, 0.1, 1568, 0.45, 0, { slideTo: 523 });
        break;
      case 'miss': {
        const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
        const f = ctx.createBiquadFilter(); f.type = 'bandpass';
        f.frequency.setValueAtTime(2800, t); f.frequency.exponentialRampToValueAtTime(420, t + 0.1);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.32, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        src.connect(f); f.connect(g); g.connect(B);
        src.start(t, Math.random() * 0.5); src.stop(t + 0.12);
        P(0, 0.09, 640, 0.22, 3, { slideTo: 220 });
        break;
      }
      case 'hptick': P(0, 0.025, 1200 + (arg || 0) * 6, 0.25, 0, { release: 0.01 }); break;
      case 'faint': P(0, 0.6, 700, 0.6, 1, { slideTo: 90, sustain: 1 }); break;
      case 'throw': P(0, 0.25, 300, 0.4, 2, { slideTo: 900 }); break;
      case 'shake': P(0, 0.05, 220, 0.5, 2); P(0.07, 0.05, 180, 0.5, 2); break;
      case 'poof': noise(B, t, 0.3, 0.3, 'bandpass', 1400); break;
      case 'run': [660, 520, 400, 300].forEach((f, i) => P(i * 0.05, 0.05, f, 0.4, 2)); break;
      case 'statup': [0, 1, 2, 3, 4, 5].forEach(i => P(i * 0.04, 0.05, 600 + i * 150, 0.35, 0)); break;
      case 'statdown': [0, 1, 2, 3, 4, 5].forEach(i => P(i * 0.04, 0.05, 1350 - i * 150, 0.35, 0)); break;
      case 'heal': P(0, 0.5, 440, 0.3, 0, { slideTo: 880 }); break;
      case 'expfill': P(0, 0.03, 1200 + (arg || 0) * 8, 0.18, 0); break;
      case 'encounter': noise(B, t, 0.5, 0.2, 'bandpass', 3000); [0, 1, 2, 3].forEach(i => P(i * 0.07, 0.06, 1400 - i * 200, 0.4, 0)); break;
      case 'exclaim': P(0, 0.06, 1568, 0.5, 1); P(0.07, 0.14, 2093, 0.5, 1); break;
      case 'item': [0, 4, 7, 12].forEach((n, i) => P(i * 0.09, 0.09, 523 * Math.pow(2, n / 12), 0.5, 1)); break;
      case 'lowhp': P(0, 0.08, 1568, 0.2, 2); P(0.2, 0.08, 1568, 0.2, 2); break;
      case 'steam': noise(B, t, 0.5, 0.2, 'bandpass', 5200); break;
      case 'whistle': cry(arg || 1); break;
      case 'buzz': noise(B, t, 0.12, 0.2, 'bandpass', 300); break;
      case 'statusBrn':
        noise(B, t, 0.18, 0.26, 'bandpass', 2400);
        P(0, 0.14, 420, 0.35, 1, { slideTo: 210 });
        P(0.06, 0.12, 660, 0.25, 0, { slideTo: 320 });
        break;
      case 'statusPsn':
        P(0, 0.08, 320, 0.35, 3, { slideTo: 480 });
        P(0.09, 0.08, 260, 0.35, 3, { slideTo: 390 });
        P(0.18, 0.1, 220, 0.3, 3, { slideTo: 160 });
        break;
      case 'statusPar':
        noise(B, t, 0.12, 0.28, 'highpass', 3800);
        [0, 1, 2, 3].forEach(i => P(i * 0.035, 0.03, i % 2 ? 1760 : 1240, 0.32, 0));
        break;
      case 'statusSlp':
        [587, 494, 392].forEach((f, i) => P(i * 0.09, 0.14, f, 0.32, 3, { release: 0.05 }));
        break;
      case 'statusConf':
        [0, 1, 2, 3].forEach(i => P(i * 0.055, 0.05, i % 2 ? 988 : 698, 0.3, 1, { slideTo: i % 2 ? 784 : 880 }));
        break;
      case 'castWhoosh':
        noise(B, t, 0.14, 0.22, 'bandpass', 1400);
        P(0, 0.11, 520, 0.32, 3, { slideTo: 220, release: 0.02 });
        break;
      case 'castBlast':
        noise(B, t, 0.22, 0.38, 'lowpass', 1200);
        P(0, 0.16, 200, 0.55, 2, { slideTo: 65, release: 0.03 });
        P(0.05, 0.1, 120, 0.4, 2, { slideTo: 48, release: 0.02 });
        break;
      case 'castZap':
        noise(B, t, 0.11, 0.26, 'highpass', 3600);
        P(0, 0.05, 1320, 0.4, 0, { slideTo: 1980, release: 0.015 });
        P(0.045, 0.07, 1760, 0.35, 0, { slideTo: 880, release: 0.02 });
        break;
      case 'castSteam':
        noise(B, t, 0.24, 0.26, 'bandpass', 4200);
        P(0, 0.12, 740, 0.28, 1, { slideTo: 480, release: 0.025 });
        break;
      case 'castSlash':
        noise(B, t, 0.09, 0.3, 'highpass', 4400);
        P(0, 0.08, 1480, 0.42, 0, { slideTo: 360, release: 0.015 });
        break;
      case 'castPulse':
        P(0, 0.08, 440, 0.38, 1, { slideTo: 880, release: 0.02 });
        P(0.07, 0.12, 660, 0.35, 3, { slideTo: 330, release: 0.03 });
        break;
      case 'castBuff':
        [523, 659, 784].forEach((f, i) => P(i * 0.05, i === 2 ? 0.09 : 0.05, f, 0.34 + i * 0.02, 1, { release: 0.02 }));
        break;
      case 'castDebuff':
        P(0, 0.06, 620, 0.34, 2, { slideTo: 460, release: 0.02 });
        P(0.06, 0.09, 440, 0.34, 2, { slideTo: 290, release: 0.025 });
        break;
      default: break;
    }
  }
  function playSfx(name, arg) { sfx(name, arg); }
  // A train's cry: a whistle, horn or buzz chord shaped by its species id and type
  function cry(id, type) {
    if (!ctx || !unlocked || muted) return;
    const t = ctx.currentTime + 0.01;
    const r = n => { const x = Math.sin(id * 97.13 + n * 13.7) * 43758.5453; return x - Math.floor(x); };
    const base = 330 + r(1) * 380;
    const chord = type === 'DIESEL' || type === 'FREIGHT' ? [1, 1.26, 1.5] : type === 'ELECTRIC' ? [1, 1.5, 2.01] : type === 'MAGLEV' ? [1, 1.335, 2] : [1, 1.19, 1.5];
    const dur = 0.35 + r(2) * 0.35;
    const duty = type === 'ELECTRIC' ? 0 : type === 'DIESEL' || type === 'FREIGHT' ? 2 : 1;
    chord.forEach((k, i) => tone(sfxBus, t + i * 0.012, dur, base * k * (type === 'DIESEL' || type === 'FREIGHT' ? 0.5 : 1), 0.45, duty, { slideTo: base * k * (0.92 + r(3) * 0.2), vibrato: true, sustain: 0.9 }));
    if (type === 'STEAM' || !type) noise(sfxBus, t, dur + 0.2, 0.12, 'bandpass', 4500);
    if (type === 'ELECTRIC') noise(sfxBus, t, 0.2, 0.15, 'bandpass', 250);
  }

  function setMusicVolume(level) {
    musicVolume = Math.max(0, Math.min(10, Math.round(level)));
    if (musicBus) musicBus.gain.value = 0.55 * musicVolume / 10;
  }
  function setSfxVolume(level) {
    sfxVolume = Math.max(0, Math.min(10, Math.round(level)));
    if (sfxBus) sfxBus.gain.value = 0.8 * sfxVolume / 10;
  }

  function setMuted(m) {
    muted = !!m;
    if (master) {
      const target = muted ? 0 : 0.6;
      const g = master.gain;
      if (
        ctx &&
        typeof ctx.currentTime === 'number' &&
        typeof g.cancelScheduledValues === 'function' &&
        typeof g.setValueAtTime === 'function' &&
        typeof g.linearRampToValueAtTime === 'function'
      ) {
        const now = ctx.currentTime;
        const start = typeof g.value === 'number' ? g.value : (muted ? 0.6 : 0);
        g.cancelScheduledValues(now);
        g.setValueAtTime(start, now);
        g.linearRampToValueAtTime(target, now + 0.015);
      } else {
        g.value = target;
      }
    }
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(MUTE_KEY, String(muted));
    } catch (error) {
      console.warn('Audio preference could not be saved:', error);
    }
  }

  CD.audio = { define, compile, music, playMusic, stopMusic, jingle, jingleSeconds, sfx, playSfx, cry, unlock, setMuted, setMusicVolume, setSfxVolume, get muted() { return muted; }, get current() { return want; }, songs };
})(window.CD);
