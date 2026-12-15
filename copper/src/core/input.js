// Input: eight buttons (up, down, left, right, a, b, start, select) fed by the
// keyboard, the on-screen touch controller, gamepads, or a test script.
// Scenes read `pressed` (edge this frame), `held`, and `repeat` (menu auto-repeat).
(function (CD) {
  'use strict';
  const BTNS = ['up', 'down', 'left', 'right', 'a', 'b', 'start', 'select'];
  const KEYMAP = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
    KeyZ: 'a', KeyJ: 'a', Space: 'a',
    KeyX: 'b', KeyK: 'b', Backspace: 'b', Escape: 'b',
    Enter: 'start', ShiftLeft: 'select', ShiftRight: 'select', KeyC: 'select',
  };
  const sources = { key: {}, touch: {}, pad: {}, script: {} };
  const latched = {};   // presses that began and maybe ended between two frames
  const held = {}, pressed = {}, released = {}, heldFor = {}, repeat = {};
  let prev = {};
  let lastDir = null;

  function rawDown(b) { return !!(sources.key[b] || sources.touch[b] || sources.pad[b] || sources.script[b]); }
  function set(src, b, v) {
    if (!b) return;
    if (v && !sources[src][b]) latched[b] = true;
    sources[src][b] = v;
  }

  function pollGamepad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    const gp = pads && [...pads].find(p => p && p.connected);
    if (!gp) {
      for (const b of BTNS) sources.pad[b] = false;
      return;
    }
    const bt = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const ax = gp.axes || [];
    set('pad', 'a', bt(0)); set('pad', 'b', bt(1));
    set('pad', 'start', bt(9)); set('pad', 'select', bt(8));
    set('pad', 'up', bt(12) || ax[1] < -0.5); set('pad', 'down', bt(13) || ax[1] > 0.5);
    set('pad', 'left', bt(14) || ax[0] < -0.5); set('pad', 'right', bt(15) || ax[0] > 0.5);
  }

  function update() {
    pollGamepad();
    for (const b of BTNS) {
      const d = rawDown(b) || !!latched[b];
      held[b] = d;
      pressed[b] = d && !prev[b];
      released[b] = !d && !!prev[b];
      heldFor[b] = d ? (heldFor[b] || 0) + 1 : 0;
      // menu auto-repeat: first frame, then after 16 frames every 5
      const h = heldFor[b];
      repeat[b] = h === 1 || (h > 16 && (h - 16) % 5 === 0);
      latched[b] = false;
    }
    prev = Object.assign({}, held);
    for (const b of ['up', 'down', 'left', 'right']) if (pressed[b]) lastDir = b;
  }
  // The direction currently held; if several are held, the most recently pressed wins.
  function dir() {
    if (lastDir && held[lastDir]) return lastDir;
    for (const b of ['up', 'down', 'left', 'right']) if (held[b]) return b;
    return null;
  }
  function clear() {
    for (const b of BTNS) { pressed[b] = false; repeat[b] = false; latched[b] = false; }
  }
  // Eat currently held input until released (used on scene changes)
  function swallow() { clear(); for (const b of BTNS) prev[b] = rawDown(b); }

  function shouldCaptureKey(e) {
    const guard = typeof window !== 'undefined' && window.ConductedInputGuard;
    if (guard && typeof guard.shouldCaptureKey === 'function') {
      return guard.shouldCaptureKey(e);
    }
    if (e && (e.ctrlKey || e.metaKey || e.altKey)) return false;
    const a11y = typeof window !== 'undefined' && window.ConductedA11y;
    if (a11y && typeof a11y.shouldCaptureGameKey === 'function') {
      return a11y.shouldCaptureGameKey(e);
    }
    const target = e && e.target;
    if (target && target.tagName && /^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/i.test(target.tagName)) return false;
    if (target && target.isContentEditable) return false;
    if (target && typeof target.closest === 'function') {
      try {
        if (target.closest('input, textarea, select, button, a[href], summary, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="switch"], [role="dialog"]:not(.hidden), [aria-modal="true"]:not(.hidden), .modal:not(.hidden), dialog[open]')) {
          return false;
        }
      } catch (_) { /* ignore selector errors */ }
    }
    return true;
  }

  function releaseKeys() {
    for (const b of BTNS) {
      sources.key[b] = false;
      latched[b] = false;
      if (!rawDown(b)) { held[b] = false; heldFor[b] = 0; repeat[b] = false; }
    }
  }

  function bindKeyboard(target, doc) {
    target.addEventListener('keydown', e => {
      if (!shouldCaptureKey(e)) return;
      if (e.code === 'KeyM' && !e.repeat && CD.state && CD.audio) {   // M toggles sound
        CD.state.options.sound = !CD.state.options.sound; CD.audio.setMuted(!CD.state.options.sound); return;
      }
      const b = KEYMAP[e.code] || KEYMAP[e.key];
      if (!b) return;
      e.preventDefault();
      set('key', b, true);
      if (CD.audio) CD.audio.unlock();
    });
    target.addEventListener('keyup', e => { const b = KEYMAP[e.code] || KEYMAP[e.key]; if (b) set('key', b, false); });
    const d = doc || (target && target.document) || (typeof document !== 'undefined' ? document : null);
    const guard = typeof window !== 'undefined' && window.ConductedInputGuard;
    if (guard && typeof guard.bindReleaseOnFocusLoss === 'function') {
      guard.bindReleaseOnFocusLoss(releaseKeys, { window: target, document: d });
    } else {
      target.addEventListener('blur', releaseKeys);
      target.addEventListener('pagehide', releaseKeys);
      if (d && typeof d.addEventListener === 'function') {
        d.addEventListener('visibilitychange', () => {
          if (d.hidden || d.visibilityState === 'hidden') releaseKeys();
        });
      }
    }
  }

  let resetTouch = null;
  function clearTouch() {
    if (resetTouch) { resetTouch(); return; }
    for (const b of BTNS) {
      sources.touch[b] = false;
      latched[b] = false;
      if (!rawDown(b)) { held[b] = false; heldFor[b] = 0; repeat[b] = false; }
    }
  }

  // On-screen controller: any element with data-btn is a button; #dpad supports
  // both discrete focusable directional buttons and pointer slide-to-steer.
  function bindTouch(doc, win) {
    const pointers = new Map(); // pointerId -> {el, dpad, btns}
    const kbBtns = new Map();   // element -> btn name (keyboard activation on #pad buttons)
    function release(id) {
      const p = pointers.get(id); if (!p) return;
      pointers.delete(id);
      recompute();
    }
    function recompute() {
      const t = {};
      for (const p of pointers.values()) for (const b of p.btns) t[b] = true;
      for (const b of kbBtns.values()) t[b] = true;
      for (const b of BTNS) set('touch', b, !!t[b]);
      const dp = doc.getElementById('dpad');
      if (dp) for (const d of ['up', 'down', 'left', 'right']) dp.classList.toggle(d, !!t[d]);
      doc.querySelectorAll('[data-btn]').forEach(el => el.classList.toggle('on', !!t[el.dataset.btn]));
    }
    function clearAll() {
      pointers.clear();
      kbBtns.clear();
      for (const b of BTNS) {
        sources.touch[b] = false;
        latched[b] = false;
        if (!rawDown(b)) { held[b] = false; heldFor[b] = 0; repeat[b] = false; }
      }
      recompute();
    }
    resetTouch = clearAll;
    function dpadDirs(el, e, currentDir) {
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      if (Math.hypot(dx, dy) < r.width * 0.12) return [];
      // four-way only: the grid game moves in cardinal steps, with hysteresis near 45 degrees
      const ax = Math.abs(dx), ay = Math.abs(dy);
      if (currentDir === 'left' || currentDir === 'right') {
        return ay > ax * 1.2 ? [dy < 0 ? 'up' : 'down'] : [dx < 0 ? 'left' : 'right'];
      }
      if (currentDir === 'up' || currentDir === 'down') {
        return ax > ay * 1.2 ? [dx < 0 ? 'left' : 'right'] : [dy < 0 ? 'up' : 'down'];
      }
      return ax > ay ? [dx < 0 ? 'left' : 'right'] : [dy < 0 ? 'up' : 'down'];
    }
    const a11y = typeof window !== 'undefined' && window.ConductedA11y;
    const bindControl = a11y && typeof a11y.bindAccessibleControl === 'function'
      ? a11y.bindAccessibleControl
      : null;
    const dpadEl = doc.getElementById ? doc.getElementById('dpad') : null;
    const btnEls = doc.querySelectorAll ? doc.querySelectorAll('[data-btn]') : [];
    if (bindControl && btnEls) {
      for (const btnEl of btnEls) {
        if (!btnEl || typeof btnEl.addEventListener !== 'function') continue;
        const btnName = btnEl.dataset && btnEl.dataset.btn;
        if (!btnName) continue;
        const isDpadBtn = !!(dpadEl && ((btnEl.closest && btnEl.closest('#dpad') === dpadEl) || btnEl.parentNode === dpadEl));
        bindControl(btnEl, {
          onPress(e, meta) {
            if (CD.audio) CD.audio.unlock();
            if (meta && meta.source === 'keyboard') {
              if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
              kbBtns.set(btnEl, btnName);
              recompute();
              return;
            }
            const pid = e && e.pointerId !== undefined ? e.pointerId : 'mouse';
            pointers.set(pid, { el: btnEl, dpad: isDpadBtn ? dpadEl : null, btns: [btnName] });
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
              try { navigator.vibrate(8); } catch (_) { /* haptics optional */ }
            }
            recompute();
          },
          onRelease(e, meta) {
            if (meta && (meta.source === 'keyboard' || meta.source === 'blur')) {
              kbBtns.delete(btnEl);
            }
            if (meta && meta.source === 'blur') {
              for (const [pid, p] of pointers.entries()) {
                if (p.el === btnEl) pointers.delete(pid);
              }
            } else if (meta && meta.source === 'pointer') {
              const pid = e && e.pointerId !== undefined ? e.pointerId : 'mouse';
              pointers.delete(pid);
            }
            recompute();
          },
        });
      }
    }
    function down(e) {
      if (e && e.pointerId !== undefined && pointers.has(e.pointerId)) return;
      // a tap on the game screen itself acts as A: handy for reading text on a phone
      if (e.target && e.target.id === 'screen') {
        const touchPointer = e.pointerType === 'touch' || e.pointerType === 'pen';
        const touchMode = !!(doc.documentElement && doc.documentElement.classList && doc.documentElement.classList.contains('touch'));
        if (!touchPointer || !touchMode) return;
        e.preventDefault(); if (CD.audio) CD.audio.unlock(); pointers.set(e.pointerId, { el: e.target, dpad: null, btns: ['a'] }); recompute(); return;
      }
      const el = e.target && e.target.closest ? e.target.closest('[data-btn], #dpad') : null;
      if (!el) return;
      e.preventDefault();
      if (CD.audio) CD.audio.unlock();
      if (el.setPointerCapture) try { el.setPointerCapture(e.pointerId); } catch (_) { /* capture is best-effort */ }
      const dpad = el.id === 'dpad' ? el : (el.closest ? el.closest('#dpad') : null);
      const btns = el.id === 'dpad' ? dpadDirs(el, e) : [el.dataset.btn];
      pointers.set(e.pointerId, { el, dpad, btns });
      if (typeof navigator !== 'undefined' && navigator.vibrate && btns.length) try { navigator.vibrate(8); } catch (_) { /* haptics optional */ }
      recompute();
    }
    function move(e) {
      const p = pointers.get(e.pointerId);
      if (!p || !p.dpad) return;
      p.btns = dpadDirs(p.dpad, e, p.btns[0]);
      recompute();
    }
    doc.addEventListener('pointerdown', down, { passive: false });
    doc.addEventListener('pointermove', move);
    doc.addEventListener('pointerup', e => release(e.pointerId));
    doc.addEventListener('pointercancel', e => release(e.pointerId));
    doc.addEventListener('contextmenu', e => { if (e.target && e.target.closest && e.target.closest('#pad')) e.preventDefault(); });
    doc.addEventListener('visibilitychange', () => { if (doc.hidden || doc.visibilityState === 'hidden') clearAll(); });
    const w = win || doc.defaultView || (typeof window !== 'undefined' ? window : null);
    if (w && w.addEventListener) {
      w.addEventListener('blur', clearAll);
      w.addEventListener('pagehide', clearAll);
    }
  }

  // Test / demo hook: press(btn) for n frames
  function script(b, v) { set('script', b, v); }

  CD.input = { BTNS, held, pressed, released, repeat, heldFor, update, dir, clear, clearTouch, swallow, bindKeyboard, bindTouch, script };
})(window.CD);
