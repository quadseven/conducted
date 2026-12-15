// Boot: title -> (continue | new game with intro) -> overworld. Also the page
// layout that sizes the canvas and the touch controller for any screen.
(function (CD) {
  'use strict';
  const E = CD.engine, U = CD.ui, O = CD.overworld;

  function* startNew() {
    CD.newState();
    CD.audio.setMusicVolume(CD.state.options.musicVolume);
    CD.audio.setSfxVolume(CD.state.options.sfxVolume);
    yield* CD.title.intro();
    O.enterMap('PlayerHouse2F', 3, 4, 'down', { quiet: true });
    E.push(O.scene);
    yield* U.fadeIn(24);
  }
  function* continueGame() {
    const r = CD.save.load(CD.main.selectedSlot || 1);
    if (!r.ok) { yield* U.say(r.error); return false; }
    CD.audio.setMusicVolume(CD.state.options.musicVolume);
    CD.audio.setSfxVolume(CD.state.options.sfxVolume);
    CD.audio.setMuted(!CD.state.options.sound);
    yield* U.fadeOut(12);
    O.enterMap(CD.state.map, CD.state.x, CD.state.y, CD.state.dir, { quiet: false });
    E.push(O.scene);
    yield* U.fadeIn(16);
    return true;
  }
  function* manageSaves() {
    for (;;) {
      const slots = CD.save.slots();
      const labels = slots.map(s => s.exists
        ? 'SLOT ' + s.slot + ': ' + s.summary.name + '  ' + s.summary.badges.length + ' BADGES'
        : 'SLOT ' + s.slot + ': EMPTY');
      labels.push('BACK');
      const pick = yield* U.choose(labels, { x: 36, y: 28, w: 168, cancel: labels.length - 1 });
      if (pick === undefined || pick < 0 || pick >= slots.length) return;
      const entry = slots[pick];
      if (!entry.exists) continue;
      const action = yield* U.choose(['LOAD', 'DELETE', 'BACK'], { x: 72, y: 48, w: 96, cancel: 2 });
      if (action === 0) {
        CD.main.selectedSlot = entry.slot;
        if (yield* continueGame()) return 'loaded';
      } else if (action === 1) {
        const confirm = yield* U.ask('Delete this save file?');
        if (confirm === 0) {
          const result = CD.save.remove(entry.slot);
          if (!result.ok) yield* U.say(result.error);
        }
      }
    }
  }
  function* flow() {
    for (;;) {
      const t = CD.title.scene;
      t.done = false;
      E.push(t);
      while (!t.done) yield;
      const has = CD.save.exists();
      const items = has ? ['CONTINUE', 'NEW GAME', 'SAVE FILES', 'OPTIONS'] : ['NEW GAME', 'SAVE FILES', 'OPTIONS'];
      let pick;
      for (;;) {
        const r = yield* U.choose(items, { x: 80, y: 88, w: 80, cancel: 'none' });
        pick = items[r];
        if (pick === 'OPTIONS') { yield* CD.menu.options(); continue; }
        if (pick === 'SAVE FILES') { if ((yield* manageSaves()) === 'loaded') return; continue; }
        if (pick === undefined) { pick = null; }
        break;
      }
      if (!pick) { E.remove(t); continue; }
      if (pick === 'CONTINUE') {
        CD.main.selectedSlot = 1;
        const s = CD.save.summary();
        const r = yield* U.ask(`Continue as ${s.name}? ${s.badges.length} badge(s), ${CD.menu.fmtTime(s.frames)} played.`);
        if (r !== 0) { E.remove(t); continue; }
        E.remove(t);
        if (yield* continueGame()) return;
        continue;
      }
      if (pick === 'NEW GAME' && has) {
        const r = yield* U.ask('Start a new journey? Your saved game stays until you save over it.');
        if (r !== 0) { E.remove(t); continue; }
      }
      yield* U.fadeOut(20);
      E.remove(t);
      yield* startNew();
      return;
    }
  }

  // ---------- page layout ----------
  const LANDSCAPE_GUTTER = 8;

  function readCssPx(prop) {
    if (typeof getComputedStyle !== 'function') return 0;
    const raw = getComputedStyle(document.documentElement).getPropertyValue(prop);
    const val = parseFloat(raw);
    return Number.isFinite(val) ? val : 0;
  }

  function clampVal(min, v, max) { return Math.max(min, Math.min(max, v)); }

  function measureLandscapeRails(pad, vw, vh) {
    const safeLeft = readCssPx('--safe-left');
    const safeRight = readCssPx('--safe-right');
    let leftRail = safeLeft;
    let rightRail = safeRight;
    let measuredLeft = false;
    let measuredRight = false;

    if (pad && pad.querySelectorAll) {
      for (const el of pad.querySelectorAll('#dpad, [data-btn="select"]')) {
        const r = el.getBoundingClientRect && el.getBoundingClientRect();
        if (r && r.width > 0) {
          leftRail = Math.max(leftRail, r.right);
          measuredLeft = true;
        }
      }
      for (const el of pad.querySelectorAll('[data-btn="a"], [data-btn="b"], [data-btn="start"]')) {
        const r = el.getBoundingClientRect && el.getBoundingClientRect();
        if (r && r.width > 0) {
          rightRail = Math.max(rightRail, vw - r.left);
          measuredRight = true;
        }
      }
    }

    if (!measuredLeft) {
      const dpadSize = clampVal(104, Math.min(vw * 0.16, vh * 0.35), 144);
      leftRail = Math.max(leftRail, Math.max(14, safeLeft) + dpadSize);
    }
    if (!measuredRight) {
      const abSize = clampVal(52, Math.min(vw * 0.076, vh * 0.17), 68);
      const abGap = clampVal(56, Math.min(vw * 0.085, vh * 0.19), 78);
      rightRail = Math.max(rightRail, Math.max(14, safeRight) + abGap + abSize);
    }

    return { left: leftRail + LANDSCAPE_GUTTER, right: rightRail + LANDSCAPE_GUTTER };
  }

  function layout() {
    const canvas = document.getElementById('screen');
    const pad = document.getElementById('pad');
    if (!canvas || !pad) return;
    const touch = document.documentElement.classList.contains('touch');
    const muteBtn = document.getElementById('mute-toggle');
    const W = CD.gfx.W, H = CD.gfx.H;
    const vw = window.innerWidth, vh = window.innerHeight;
    let scale, x, y;
    if (touch) {
      pad.hidden = false;
      const portrait = vh >= vw;
      document.body.classList.toggle('portrait', portrait);
      document.body.classList.toggle('landscape', !portrait);
      if (portrait) {
        scale = Math.min((vw - 16) / W, (vh * 0.56) / H);
        const s2 = Math.floor(scale);
        if (s2 >= 2 && s2 >= scale * 0.86) scale = s2;
        x = (vw - W * scale) / 2;
        y = muteBtn ? Math.max(46, Math.min(54, vh * 0.06)) : Math.max(8, Math.min(40, vh * 0.04));
      } else {
        const rails = measureLandscapeRails(pad, vw, vh);
        const availW = Math.max(0, vw - rails.left - rails.right);
        const availH = Math.max(0, vh - 16);
        scale = Math.max(0.5, Math.min(availW / W, availH / H));
        x = rails.left + (availW - W * scale) / 2;
        y = (vh - H * scale) / 2;
      }
    } else {
      pad.hidden = true;
      document.body.classList.remove('portrait', 'landscape');
      const vMargin = muteBtn ? 92 : 64;
      scale = Math.max(1, Math.floor(Math.min((vw - 24) / W, (vh - vMargin) / H)));
      x = (vw - W * scale) / 2;
      y = Math.max(muteBtn ? 46 : 12, (vh - 40 - H * scale) / 2);
    }
    canvas.style.width = Math.round(W * scale) + 'px';
    canvas.style.height = Math.round(H * scale) + 'px';
    canvas.style.left = Math.round(x) + 'px';
    canvas.style.top = Math.round(y) + 'px';
    document.documentElement.style.setProperty('--screen-bottom', Math.round(y + H * scale) + 'px');
  }

  function isTouchMode() {
    return document.documentElement.classList.contains('touch');
  }

  function setTouchMode(enabled) {
    const next = !!enabled;
    const changed = isTouchMode() !== next;
    document.documentElement.classList.toggle('touch', next);
    const toggle = document.getElementById('pad-toggle');
    if (toggle) toggle.setAttribute('aria-pressed', String(next));
    if (!next && CD.input && CD.input.clearTouch) CD.input.clearTouch();
    if (changed || document.getElementById('screen')) layout();
  }

  function detectInitialTouchMode() {
    return !!(window.matchMedia && window.matchMedia('(pointer: coarse) and (hover: none)').matches);
  }

  function bindInputMode() {
    const toggle = document.getElementById('pad-toggle');
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(isTouchMode()));
      toggle.addEventListener('click', (e) => {
        setTouchMode(!isTouchMode());
        // Preserve keyboard focus when activated via Enter/Space (detail === 0).
        if (toggle.blur && (!e || e.detail !== 0)) toggle.blur();
      });
    }
    window.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') return;
      if (e.target && e.target.closest && e.target.closest('#pad-toggle, #mute-toggle')) return;
      if (!isTouchMode()) setTouchMode(true);
    });
    window.addEventListener('keydown', e => {
      const guard = typeof window !== 'undefined' && window.ConductedInputGuard;
      if (guard && typeof guard.shouldCaptureKey === 'function') {
        if (!guard.shouldCaptureKey(e)) return;
      } else {
        if (e && (e.ctrlKey || e.metaKey || e.altKey)) return;
        if (e.target && /^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/i.test(e.target.tagName || '')) return;
        if (e.target && e.target.isContentEditable) return;
        if (e.target && e.target.closest && e.target.closest('#pad-toggle, #mute-toggle, #motion-toggle, button, a[href], [role="dialog"]:not(.hidden), [aria-modal="true"]:not(.hidden), .modal:not(.hidden)')) return;
      }
      if (isTouchMode()) setTouchMode(false);
    });
  }

  function syncMuteButton(muted, announce) {
    const btn = document.getElementById('mute-toggle');
    if (btn) {
      btn.setAttribute('aria-pressed', String(!!muted));
      const label = document.getElementById('mute-toggle-label');
      if (label) label.textContent = muted ? 'Audio muted' : 'Mute audio';
    }
    if (announce && typeof window !== 'undefined' && window.ConductedA11yAnnouncer &&
        typeof window.ConductedA11yAnnouncer.announcePolite === 'function') {
      window.ConductedA11yAnnouncer.announcePolite(muted ? 'Audio muted' : 'Audio unmuted', { force: true });
    }
  }

  function bindMuteControl() {
    if (!CD.audio) return;
    if (!CD.audio._muteWrapped) {
      const origSetMuted = CD.audio.setMuted;
      CD.audio.setMuted = function (m) {
        const prev = CD.audio.muted;
        origSetMuted(m);
        const next = CD.audio.muted;
        syncMuteButton(next, prev !== next);
      };
      CD.audio._muteWrapped = true;
    }
    syncMuteButton(CD.audio.muted, false);
    const btn = document.getElementById('mute-toggle');
    if (btn) {
      btn.addEventListener('click', (e) => {
        const nextMuted = !CD.audio.muted;
        if (CD.state && CD.state.options) CD.state.options.sound = !nextMuted;
        CD.audio.setMuted(nextMuted);
        // Preserve keyboard focus when activated via Enter/Space (detail === 0).
        if (btn.blur && (!e || e.detail !== 0)) btn.blur();
      });
    }
  }

  function boot() {
    const canvas = document.getElementById('screen');
    document.documentElement.classList.toggle('touch', detectInitialTouchMode());
    CD.input.bindKeyboard(window);
    CD.input.bindTouch(document);
    bindInputMode();
    bindMuteControl();
    CD.onError = (e, name) => { console.error('script error in', name, e); };
    E.spawn(flow(), 'flow');
    E.startBrowser(canvas, layout);
    // any first gesture unlocks audio
    const unlock = () => CD.audio.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
  }

  CD.main = { boot, flow, startNew, continueGame, manageSaves, selectedSlot: 1, layout, measureLandscapeRails, setTouchMode, detectInitialTouchMode, bindInputMode, bindMuteControl, syncMuteButton };
  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('screen')) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }
})(window.CD);
