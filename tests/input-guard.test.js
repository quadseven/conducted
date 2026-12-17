// Unit and integration tests for js/input-guard.js and its integration across
// Copper Version (copper/src/core/input.js, copper/src/main.js), Runaway Junction
// (js/dispatch/main.js), Grand Transit (js/input.js, js/main.js), and all four
// HTML entry points (index.html, copper/index.html, runaway.html, grand-transit.html).
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const Guard = require(path.join(ROOT, 'js', 'input-guard.js'));
const H = require(path.join(ROOT, 'copper', 'tests', 'harness.js'));
const L = require(path.join(ROOT, 'js', 'dispatch', 'logic.js'));
const A = require(path.join(ROOT, 'js', 'dispatch', 'art.js'));
const S = require(path.join(ROOT, 'js', 'dispatch', 'sound.js'));

function makeClassList(initial) {
  const s = new Set(initial || []);
  return {
    add: (...a) => a.forEach(n => s.add(n)),
    remove: (...a) => a.forEach(n => s.delete(n)),
    contains: n => s.has(n),
    toggle: (n, f) => {
      const on = f === undefined ? !s.has(n) : !!f;
      if (on) s.add(n); else s.delete(n);
      return on;
    },
  };
}

function makeEmitter() {
  const m = new Map();
  return {
    addEventListener(t, fn) {
      if (!m.has(t)) m.set(t, []);
      m.get(t).push(fn);
    },
    removeEventListener(t, fn) {
      const l = m.get(t);
      const i = l ? l.indexOf(fn) : -1;
      if (i !== -1) l.splice(i, 1);
    },
    emit(t, ev) {
      for (const fn of (m.get(t) || []).slice()) fn(ev || {});
    },
    listenerCount(t) {
      return (m.get(t) || []).length;
    },
  };
}

function makeEl(o = {}) {
  const em = makeEmitter();
  const attrs = Object.assign({}, o.attrs);
  return {
    id: o.id || '',
    tagName: (o.tagName || 'DIV').toUpperCase(),
    nodeType: o.nodeType || 1,
    parentElement: o.parentElement || null,
    parentNode: o.parentNode || null,
    dataset: Object.assign({}, o.dataset),
    classList: makeClassList(o.classes),
    style: Object.assign({}, o.style),
    isContentEditable: !!o.isContentEditable,
    ownerDocument: o.ownerDocument || null,
    textContent: o.textContent || '',
    addEventListener: em.addEventListener,
    removeEventListener: em.removeEventListener,
    emit: em.emit,
    listenerCount: em.listenerCount,
    getAttribute: n => (Object.prototype.hasOwnProperty.call(attrs, n) ? attrs[n] : null),
    setAttribute: (n, v) => { attrs[n] = String(v); },
    hasAttribute: n => Object.prototype.hasOwnProperty.call(attrs, n),
    closest: sel => (typeof o.closest === 'function' ? o.closest(sel) : null),
    blurCount: 0,
    blur() { this.blurCount++; },
  };
}

function readAttr(tag, name) {
  const lower = tag.toLowerCase();
  const needle = name.toLowerCase() + '=';
  for (let pos = 0; (pos = lower.indexOf(needle, pos)) !== -1; pos += needle.length) {
    if (pos > 0 && ' \t\n\r'.includes(lower[pos - 1])) {
      const q = tag[pos + needle.length];
      if (q === '"' || q === "'") {
        const end = tag.indexOf(q, pos + needle.length + 1);
        if (end !== -1) return tag.slice(pos + needle.length + 1, end);
      }
    }
  }
  return null;
}

function extractTags(html, tagName) {
  const lower = html.toLowerCase();
  const open = '<' + tagName.toLowerCase();
  const out = [];
  for (let pos = 0, start; (start = lower.indexOf(open, pos)) !== -1;) {
    const next = lower[start + open.length];
    if (next && !' \t\n\r>'.includes(next)) { pos = start + open.length; continue; }
    const end = lower.indexOf('>', start);
    if (end === -1) break;
    out.push(html.slice(start, end + 1));
    pos = end + 1;
  }
  return out;
}

// ============================================================================
// 1. Unit tests for js/input-guard.js
// ============================================================================
{
  // Browser UMD registration
  const guardSrc = fs.readFileSync(path.join(ROOT, 'js', 'input-guard.js'), 'utf8');
  const winCtx = {};
  winCtx.window = winCtx;
  vm.runInNewContext(guardSrc, winCtx);
  assert.equal(typeof winCtx.ConductedInputGuard, 'object');
  assert.equal(typeof winCtx.ConductedInputGuard.shouldCaptureKey, 'function');
  assert.equal(typeof winCtx.ConductedInputGuard.bindReleaseOnFocusLoss, 'function');

  const doc = { activeElement: makeEl({ tagName: 'BODY' }), querySelector: () => null };

  // Editable targets
  for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) {
    const el = makeEl({ tagName: tag, ownerDocument: doc });
    assert.equal(Guard.isEditableTarget(el), true, `${tag} is editable`);
    assert.equal(Guard.shouldCaptureKey({ key: ' ', target: el }, { document: doc }), false);
    assert.equal(Guard.shouldIgnoreEvent({ key: 'Enter', target: el }, { document: doc }), true);
  }
  assert.equal(Guard.isEditableTarget(makeEl({ isContentEditable: true })), true);
  assert.equal(Guard.isEditableTarget(makeEl({ attrs: { contenteditable: 'true' } })), true);
  assert.equal(Guard.isEditableTarget(makeEl({ attrs: { contenteditable: '' } })), true);
  assert.equal(Guard.isEditableTarget(makeEl({ attrs: { contenteditable: 'false' } })), false);
  assert.equal(
    Guard.isEditableTarget(makeEl({
      tagName: 'SPAN',
      closest: sel => (sel.includes('[contenteditable="true"]') ? { tagName: 'DIV' } : null),
    })),
    true
  );

  // Interactive controls: tags, roles, nested SVG/span via closest(), and text nodes
  const btn = makeEl({ tagName: 'BUTTON', ownerDocument: doc });
  const link = makeEl({ tagName: 'A', attrs: { href: 'index.html' }, ownerDocument: doc });
  const summary = makeEl({ tagName: 'SUMMARY', ownerDocument: doc });
  assert.equal(Guard.isInteractiveControl(btn), true);
  assert.equal(Guard.isInteractiveControl(link), true);
  assert.equal(Guard.isInteractiveControl(summary), true);

  for (const role of ['button', 'link', 'menuitem', 'tab', 'checkbox', 'switch']) {
    const roleEl = makeEl({ tagName: 'DIV', attrs: { role }, ownerDocument: doc });
    assert.equal(Guard.isInteractiveControl(roleEl), true, `role="${role}" is interactive`);
    assert.equal(Guard.shouldCaptureKey({ key: 'Enter', target: roleEl }, { document: doc }), false);
    assert.equal(Guard.shouldCaptureKey({ key: ' ', target: roleEl }, { document: doc }), false);
  }

  const nestedSvg = makeEl({
    tagName: 'SVG',
    ownerDocument: doc,
    closest: sel => (sel.includes('button') ? btn : null),
  });
  assert.equal(Guard.isInteractiveControl(nestedSvg), true, 'nested SVG inside button is interactive via closest()');
  assert.equal(Guard.shouldCaptureKey({ key: ' ', code: 'Space', target: nestedSvg }, { document: doc }), false);

  const nestedSpanInLink = makeEl({
    tagName: 'SPAN',
    ownerDocument: doc,
    closest: sel => (sel.includes('a[href]') ? link : null),
  });
  assert.equal(Guard.isInteractiveControl(nestedSpanInLink), true, 'nested span inside a[href] is interactive via closest()');
  assert.equal(Guard.shouldCaptureKey({ key: 'Enter', code: 'Enter', target: nestedSpanInLink }, { document: doc }), false);

  const textNodeInBtn = makeEl({ nodeType: 3, parentElement: btn, ownerDocument: doc });
  assert.equal(Guard.isInteractiveControl(textNodeInBtn), true, 'text node inside button resolves parentElement');

  // activationOnly mode
  assert.equal(Guard.shouldCaptureKey({ key: 'Enter', target: btn }, { document: doc, activationOnly: true }), false);
  assert.equal(Guard.shouldCaptureKey({ key: ' ', target: btn }, { document: doc, activationOnly: true }), false);
  assert.equal(Guard.shouldCaptureKey({ key: 'ArrowRight', target: btn }, { document: doc, activationOnly: true }), true);

  // Modifier keys
  const canvas = makeEl({ tagName: 'CANVAS', ownerDocument: doc });
  doc.activeElement = canvas;
  assert.equal(Guard.shouldCaptureKey({ key: 'r', ctrlKey: true, target: canvas }, { document: doc }), false);
  assert.equal(Guard.shouldCaptureKey({ key: 'l', metaKey: true, target: canvas }, { document: doc }), false);
  assert.equal(Guard.shouldCaptureKey({ key: 'ArrowLeft', altKey: true, target: canvas }, { document: doc }), false);

  // Open modal selectors
  for (const modalSelector of ['[role="dialog"]:not(.hidden)', '[aria-modal="true"]:not(.hidden)', '.modal:not(.hidden)']) {
    const modalDoc = {
      activeElement: canvas,
      querySelector: sel => (sel.includes(modalSelector) ? { id: 'open-modal' } : null),
    };
    assert.equal(
      Guard.shouldCaptureKey({ key: 'ArrowRight', target: canvas }, { document: modalDoc }),
      false,
      `open modal matching ${modalSelector} blocks capture`
    );
  }

  // Body and canvas capture gameplay keys normally
  for (const target of [makeEl({ tagName: 'BODY', ownerDocument: doc }), canvas]) {
    doc.activeElement = target;
    for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd', ' ', 'Enter']) {
      assert.equal(Guard.shouldCaptureKey({ key, target }, { document: doc }), true);
    }
  }

  // Defensive handling of null / throwing DOM nodes
  assert.equal(Guard.shouldCaptureKey(null), true);
  assert.equal(
    Guard.shouldCaptureKey({
      key: 'ArrowUp',
      target: {
        tagName: 'DIV',
        closest() { throw new Error('boom'); },
        getAttribute() { throw new Error('boom'); },
      },
    }, { document: doc }),
    true
  );

  // bindReleaseOnFocusLoss: blur, pagehide, visibilitychange (hidden only), and unbind
  const winEm = makeEmitter();
  const docEm = makeEmitter();
  const mockDoc = Object.assign({ hidden: false, visibilityState: 'visible' }, docEm);
  let releases = 0;
  const unbind = Guard.bindReleaseOnFocusLoss(() => { releases++; }, { window: winEm, document: mockDoc });

  winEm.emit('blur');
  assert.equal(releases, 1, 'window blur triggers release');

  winEm.emit('pagehide');
  assert.equal(releases, 2, 'window pagehide triggers release');

  mockDoc.hidden = false;
  mockDoc.visibilityState = 'visible';
  docEm.emit('visibilitychange');
  assert.equal(releases, 2, 'visibilitychange when visible does not trigger release');

  mockDoc.hidden = true;
  mockDoc.visibilityState = 'hidden';
  docEm.emit('visibilitychange');
  assert.equal(releases, 3, 'visibilitychange when hidden triggers release');

  unbind();
  assert.equal(winEm.listenerCount('blur'), 0);
  assert.equal(winEm.listenerCount('pagehide'), 0);
  assert.equal(docEm.listenerCount('visibilitychange'), 0);
  winEm.emit('blur');
  assert.equal(releases, 3, 'unbind stops further releases');
}

// ============================================================================
// 2. Copper Version integration (copper/src/core/input.js & copper/src/main.js)
// ============================================================================
for (const withGuard of [true, false]) {
  const label = withGuard ? 'ConductedInputGuard' : 'fallback';
  const h = H.load();
  const CD = h.CD;
  assert.ok(h.ctx.ConductedInputGuard, 'copper harness loads js/input-guard.js');
  if (!withGuard) {
    h.ctx.ConductedInputGuard = null;
    h.ctx.ConductedA11y = null;
  }

  const winEm = makeEmitter();
  const docEm = makeEmitter();
  const htmlClassList = makeClassList();
  const body = makeEl({ tagName: 'BODY' });
  const canvas = makeEl({ id: 'screen', tagName: 'CANVAS' });
  const pad = { id: 'pad', hidden: true, querySelectorAll: () => [] };
  const padToggle = makeEl({
    id: 'pad-toggle',
    tagName: 'BUTTON',
    closest: sel => (sel.includes('#pad-toggle') || sel.includes('button') ? padToggle : null),
  });
  const muteToggle = makeEl({
    id: 'mute-toggle',
    tagName: 'BUTTON',
    closest: sel => (sel.includes('#mute-toggle') || sel.includes('button') ? muteToggle : null),
  });
  const muteSvg = makeEl({
    tagName: 'SVG',
    closest: sel => (sel.includes('#mute-toggle') || sel.includes('button') ? muteToggle : null),
  });
  const muteLabel = makeEl({ id: 'mute-toggle-label', tagName: 'SPAN' });

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: body,
    body,
    documentElement: {
      classList: htmlClassList,
      style: { setProperty() {} },
    },
    addEventListener: docEm.addEventListener,
    removeEventListener: docEm.removeEventListener,
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById(id) {
      if (id === 'screen') return canvas;
      if (id === 'pad') return pad;
      if (id === 'pad-toggle') return padToggle;
      if (id === 'mute-toggle') return muteToggle;
      if (id === 'mute-toggle-label') return muteLabel;
      return null;
    },
  };
  body.ownerDocument = doc;
  canvas.ownerDocument = doc;
  padToggle.ownerDocument = doc;
  muteToggle.ownerDocument = doc;
  muteSvg.ownerDocument = doc;

  h.ctx.document = doc;
  h.ctx.innerWidth = 1024;
  h.ctx.innerHeight = 768;
  h.ctx.addEventListener = winEm.addEventListener;
  h.ctx.removeEventListener = winEm.removeEventListener;
  h.ctx.navigator = {};

  CD.input.bindKeyboard(h.ctx, doc);
  CD.main.bindInputMode();
  CD.main.bindMuteControl();

  // #mute-toggle and #pad-toggle (and nested SVG): Enter/Space does not capture or set held.start/a
  for (const el of [muteToggle, muteSvg, padToggle]) {
    doc.activeElement = el;
    for (const [key, code] of [['Enter', 'Enter'], [' ', 'Space']]) {
      let prevented = false;
      winEm.emit('keydown', { key, code, target: el, preventDefault: () => { prevented = true; } });
      CD.input.update();
      assert.equal(prevented, false, `[Copper ${label}] must not preventDefault(${code}) on ${el.id || el.tagName}`);
      assert.equal(CD.input.held.start || CD.input.held.a, false, `[Copper ${label}] must not set held.start/a`);
    }
  }

  // Keyboard activation (click detail === 0) toggles aria-pressed and preserves focus (no blur)
  muteToggle.emit('click', { detail: 0, target: muteToggle });
  assert.equal(muteToggle.getAttribute('aria-pressed'), 'true', `[Copper ${label}] #mute-toggle aria-pressed toggles on`);
  assert.equal(muteToggle.blurCount, 0, `[Copper ${label}] keyboard activation must not blur #mute-toggle`);

  padToggle.emit('click', { detail: 0, target: padToggle });
  assert.equal(padToggle.getAttribute('aria-pressed'), 'true', `[Copper ${label}] #pad-toggle aria-pressed toggles on`);
  assert.equal(padToggle.blurCount, 0, `[Copper ${label}] keyboard activation must not blur #pad-toggle`);

  // Pressing Enter on focused #pad-toggle does not exit touch mode via bindInputMode
  doc.activeElement = padToggle;
  winEm.emit('keydown', { key: 'Enter', code: 'Enter', target: padToggle, preventDefault() {} });
  assert.equal(htmlClassList.contains('touch'), true, `[Copper ${label}] Enter on #pad-toggle keeps touch mode`);

  // Gameplay keys on canvas work normally and call preventDefault()
  doc.activeElement = canvas;
  let canvasPrev = false;
  winEm.emit('keydown', { key: 'ArrowRight', code: 'ArrowRight', target: canvas, preventDefault: () => { canvasPrev = true; } });
  CD.input.update();
  assert.equal(canvasPrev && CD.input.held.right, true, `[Copper ${label}] ArrowRight on canvas sets held.right`);

  // blur clears held keys
  winEm.emit('blur');
  assert.equal(CD.input.held.right, false, `[Copper ${label}] blur releases held.right`);

  // visibilitychange (hidden) clears held keys
  winEm.emit('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', target: canvas, preventDefault() {} });
  CD.input.update();
  assert.equal(CD.input.held.left, true);
  doc.hidden = true;
  doc.visibilityState = 'hidden';
  docEm.emit('visibilitychange');
  assert.equal(CD.input.held.left, false, `[Copper ${label}] visibilitychange(hidden) releases held.left`);
}

// ============================================================================
// 3. Runaway Junction integration (js/dispatch/main.js)
// ============================================================================
function mountRunaway(withGuard) {
  let docRef = null;
  function makeRjEl(tag, attrs) {
    const em = makeEmitter();
    const map = new Map(Object.entries(attrs || {}));
    const el = {
      tagName: tag.toUpperCase(),
      id: map.get('id') || '',
      textContent: '',
      style: {},
      classList: makeClassList(),
      width: 320,
      height: 192,
      get ownerDocument() { return docRef; },
      getAttribute: n => (map.has(n) ? map.get(n) : null),
      setAttribute: (n, v) => { map.set(n, String(v)); },
      hasAttribute: n => map.has(n),
      addEventListener: em.addEventListener,
      removeEventListener: em.removeEventListener,
      dispatchEvent(ev) {
        const event = Object.assign({
          target: el,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() {},
        }, ev);
        em.emit(event.type, event);
        return event;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 192 }),
    };
    if (tag === 'canvas') {
      el.getContext = () => ({
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
      });
    }
    return el;
  }

  const byId = new Map();
  const reg = el => { if (el.id) byId.set(el.id, el); return el; };
  const canvas = reg(makeRjEl('canvas', { id: 'rj-canvas' }));
  const body = makeRjEl('body', {});
  for (const id of ['rj-round', 'rj-score', 'rj-best', 'rj-ontime', 'rj-engine', 'rj-engine-bar', 'rj-runaway', 'rj-runaway-bar', 'rj-msg']) {
    reg(makeRjEl('span', { id }));
  }
  const muteBtn = reg(makeRjEl('button', { type: 'button', 'data-act': 'mute', id: 'rj-mute', 'aria-pressed': 'false' }));
  const backLink = makeRjEl('a', { href: 'index.html' });
  const holdBtns = [
    makeRjEl('button', { type: 'button', 'data-hold': 'brake' }),
    makeRjEl('button', { type: 'button', 'data-hold': 'power' }),
  ];
  const actBtns = [muteBtn];

  const docEm = makeEmitter();
  const winEm = makeEmitter();
  const raf = [];
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    body,
    activeElement: body,
    getElementById: id => byId.get(id) || null,
    querySelectorAll: sel => (sel === '[data-hold]' ? holdBtns : (sel === '[data-act]' ? actBtns : [])),
    querySelector: () => null,
    addEventListener: docEm.addEventListener,
    removeEventListener: docEm.removeEventListener,
    dispatchEvent: ev => docEm.emit(ev.type, ev),
  };
  docRef = doc;

  const win = {
    ConductedInputGuard: withGuard ? Guard : null,
    ConductedA11y: null,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener: winEm.addEventListener,
    removeEventListener: winEm.removeEventListener,
    dispatchEvent(ev) {
      const event = Object.assign({ defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, ev);
      winEm.emit(event.type, event);
      return event;
    },
  };
  win.window = win;
  win.document = doc;
  win.DispatchLogic = L;
  win.DispatchArt = A;
  win.DispatchSound = S;

  let nowMs = 0;
  const ctx = {
    window: win, self: win, document: doc, console, Math, Set, Map, Array, Object, Number, String, Boolean, Uint8ClampedArray,
    performance: { now: () => nowMs },
    requestAnimationFrame: fn => { raf.push(fn); return raf.length; },
    setTimeout: () => 0,
    localStorage: { getItem: () => null, setItem() {} },
    DispatchLogic: L, DispatchArt: A, DispatchSound: S,
  };
  const src = fs.readFileSync(path.join(ROOT, 'js', 'dispatch', 'main.js'), 'utf8');
  vm.runInNewContext(src, ctx, { filename: 'js/dispatch/main.js' });

  return {
    api: win.DispatchMain,
    window: win,
    document: doc,
    canvas,
    body,
    muteBtn,
    backLink,
    byId,
    step() {
      nowMs += 1000 / 60;
      const fn = raf.shift();
      if (fn) fn(nowMs);
    },
  };
}

for (const withGuard of [true, false]) {
  const label = withGuard ? 'ConductedInputGuard' : 'fallback';
  const env = mountRunaway(withGuard);

  // #rj-mute Enter/Space does not start Round 1
  env.document.activeElement = env.muteBtn;
  for (const key of ['Enter', ' ']) {
    const ev = env.window.dispatchEvent({ type: 'keydown', key, target: env.muteBtn });
    assert.equal(ev.defaultPrevented, false, `[Runaway ${label}] must not preventDefault(${key}) on #rj-mute`);
  }
  env.step();
  assert.equal(env.byId.get('rj-round').textContent, '-', `[Runaway ${label}] #rj-mute Enter/Space must not start Round 1`);

  // a[href="index.html"] Enter is not prevented
  env.document.activeElement = env.backLink;
  const linkEv = env.window.dispatchEvent({ type: 'keydown', key: 'Enter', target: env.backLink });
  assert.equal(linkEv.defaultPrevented, false, `[Runaway ${label}] Enter on back link must not be prevented`);
  env.step();
  assert.equal(env.byId.get('rj-round').textContent, '-', `[Runaway ${label}] Enter on back link must not start Round 1`);

  // Gameplay on canvas starts round and holds power; blur & visibilitychange release it
  env.document.activeElement = env.canvas;
  const startEv = env.window.dispatchEvent({ type: 'keydown', key: 'Enter', target: env.canvas });
  assert.equal(startEv.defaultPrevented, true, `[Runaway ${label}] Enter on canvas starts game`);
  env.step();
  assert.equal(env.byId.get('rj-round').textContent, '1');

  const upEv = env.window.dispatchEvent({ type: 'keydown', key: 'ArrowUp', target: env.canvas });
  assert.equal(upEv.defaultPrevented && env.api.mounted.held.power, true);
  env.window.dispatchEvent({ type: 'blur' });
  assert.equal(env.api.mounted.held.power, false, `[Runaway ${label}] blur clears held.power`);

  env.window.dispatchEvent({ type: 'keydown', key: 'ArrowDown', target: env.canvas });
  assert.equal(env.api.mounted.held.brake, true);
  env.document.hidden = true;
  env.document.visibilityState = 'hidden';
  env.document.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(env.api.mounted.held.brake, false, `[Runaway ${label}] visibilitychange(hidden) clears held.brake`);
}

// ============================================================================
// 4. Grand Transit integration (js/input.js & js/main.js)
// ============================================================================
for (const withGuard of [true, false]) {
  const label = withGuard ? 'ConductedInputGuard' : 'fallback';
  const inputSrc = fs.readFileSync(path.join(ROOT, 'js', 'input.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');

  const winEm = makeEmitter();
  const docEm = makeEmitter();
  let openModal = null;

  const body = makeEl({ tagName: 'BODY' });
  const canvas = makeEl({ id: 'gameCanvas', tagName: 'CANVAS' });
  const muteBtn = makeEl({
    id: 'header-mute-btn',
    tagName: 'BUTTON',
    closest: sel => (sel.includes('button') ? muteBtn : null),
  });
  const muteLabel = makeEl({ id: 'header-mute-label', tagName: 'SPAN' });
  const sidebarLink = makeEl({ tagName: 'A', attrs: { href: 'traindex.html' } });
  const textarea = makeEl({ id: 'import-textarea', tagName: 'TEXTAREA' });

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    body,
    activeElement: body,
    addEventListener: docEm.addEventListener,
    removeEventListener: docEm.removeEventListener,
    querySelector: sel => (sel.includes('[role="dialog"]:not(.hidden)') ? openModal : null),
    getElementById(id) {
      if (id === 'gameCanvas') return canvas;
      if (id === 'header-mute-btn') return muteBtn;
      if (id === 'header-mute-label') return muteLabel;
      if (id === 'import-textarea') return textarea;
      return null;
    },
  };
  body.ownerDocument = doc;
  canvas.ownerDocument = doc;
  muteBtn.ownerDocument = doc;
  sidebarLink.ownerDocument = doc;
  textarea.ownerDocument = doc;

  const playedSounds = [];
  let audioMuted = false;
  const mockGame = {
    state: 'title',
    input: null,
    audio: {
      get muted() { return audioMuted; },
      unlock() {},
      playSound(name) { playedSounds.push(name); },
      playMusic() {},
      toggleMute() { audioMuted = !audioMuted; return audioMuted; },
    },
    initAssets: () => ({ then() {} }),
  };

  const win = {
    ConductedInputGuard: withGuard ? Guard : null,
    ConductedA11y: null,
    addEventListener: winEm.addEventListener,
    removeEventListener: winEm.removeEventListener,
  };
  const ctx = {
    window: win,
    document: doc,
    console: { log() {}, error() {}, warn() {} },
    CONSTANTS: { STATES: { TITLE: 'title', OVERWORLD: 'overworld', BATTLE: 'battle', BATTLE_SUMMARY: 'battle_summary' } },
    Game: function MockGame() { return mockGame; },
    module: { exports: {} },
  };

  vm.runInNewContext(inputSrc, ctx);
  const input = new ctx.module.exports();
  mockGame.input = input;

  vm.runInNewContext(mainSrc, ctx);
  docEm.emit('DOMContentLoaded');
  ctx.setupMuteControl(mockGame);

  // #header-mute-btn Enter/Space does not capture keys or play SFX; keyboard click keeps focus
  doc.activeElement = muteBtn;
  for (const key of ['Enter', ' ']) {
    let prevented = false;
    winEm.emit('keydown', { key, target: muteBtn, preventDefault: () => { prevented = true; } });
    assert.equal(prevented, false, `[Grand Transit ${label}] must not preventDefault(${key}) on #header-mute-btn`);
    assert.equal(input.isKeyDown(key), false);
  }
  assert.deepEqual(playedSounds, [], `[Grand Transit ${label}] no SFX when pressing Enter/Space on #header-mute-btn`);

  // Nested <span> inside #header-mute-btn must also be protected via closest() even when activeElement is body
  doc.activeElement = body;
  const nestedMuteSpan = makeEl({
    tagName: 'SPAN',
    ownerDocument: doc,
    closest: sel => (sel.includes('button') ? muteBtn : null),
  });
  let nestedSpanPrev = false;
  winEm.emit('keydown', { key: 'Enter', target: nestedMuteSpan, preventDefault: () => { nestedSpanPrev = true; } });
  assert.equal(nestedSpanPrev, false, `[Grand Transit ${label}] must not preventDefault(Enter) on nested span inside button`);
  assert.equal(input.isKeyDown('Enter'), false, `[Grand Transit ${label}] must not record Enter on nested span inside button`);
  assert.deepEqual(playedSounds, [], `[Grand Transit ${label}] no SFX when pressing Enter on nested span inside button`);

  // Non-boolean truthy isContentEditable (e.g. "false" string) must not be treated as editable
  const nonBooleanCe = { tagName: 'DIV', isContentEditable: 'false', ownerDocument: doc, closest: () => null };
  assert.equal(ctx.shouldCaptureKey({ key: 'Enter', target: nonBooleanCe }), true, `[Grand Transit ${label}] strict isContentEditable === true check`);
  assert.equal(input.shouldCaptureKey(null), true, `[Grand Transit ${label}] InputHandler.shouldCaptureKey handles null event`);
  assert.equal(input.shouldCaptureKey(undefined), true, `[Grand Transit ${label}] InputHandler.shouldCaptureKey handles undefined event`);
  assert.equal(ctx.shouldCaptureKey(null), true, `[Grand Transit ${label}] main.js shouldCaptureKey handles null event`);

  doc.activeElement = muteBtn;
  muteBtn.emit('click', { detail: 0, target: muteBtn });
  assert.equal(audioMuted, true, `[Grand Transit ${label}] #header-mute-btn toggles mute`);
  assert.equal(muteBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(muteBtn.blurCount, 0, `[Grand Transit ${label}] keyboard activation must not blur #header-mute-btn`);

  // Sidebar link Enter is not prevented
  doc.activeElement = sidebarLink;
  let linkPrev = false;
  winEm.emit('keydown', { key: 'Enter', target: sidebarLink, preventDefault: () => { linkPrev = true; } });
  assert.equal(linkPrev || input.isKeyDown('Enter'), false);

  // #import-textarea inside open #import-modal: spaces, Enter, Backspace, z, x, u are untouched
  openModal = { id: 'import-modal' };
  doc.activeElement = textarea;
  const mutedBeforeTyping = audioMuted;
  for (const key of ['a', ' ', 'Enter', 'Backspace', 'z', 'x', 'u']) {
    let prevented = false;
    winEm.emit('keydown', { key, target: textarea, preventDefault: () => { prevented = true; } });
    assert.equal(prevented, false, `[Grand Transit ${label}] must not preventDefault(${JSON.stringify(key)}) in #import-textarea`);
    assert.equal(input.isKeyDown(key), false, `[Grand Transit ${label}] must not record ${JSON.stringify(key)} in #import-textarea`);
  }
  assert.deepEqual(playedSounds, [], `[Grand Transit ${label}] typing in #import-textarea must not play SFX`);
  assert.equal(audioMuted, mutedBeforeTyping, `[Grand Transit ${label}] typing u in #import-textarea must not toggle mute`);
  openModal = null;

  // Gameplay on canvas works normally, and blur / visibilitychange clear held keys and keyJustPressed
  doc.activeElement = canvas;
  let rightPrev = false;
  winEm.emit('keydown', { key: 'ArrowRight', target: canvas, preventDefault: () => { rightPrev = true; } });
  assert.equal(rightPrev, true, `[Grand Transit ${label}] ArrowRight on canvas calls preventDefault`);
  assert.equal(input.keys.ArrowRight, true);
  assert.equal(input.keyJustPressed.ArrowRight, true);

  winEm.emit('blur');
  assert.equal(Boolean(input.keys.ArrowRight), false, `[Grand Transit ${label}] blur clears input.keys.ArrowRight`);
  assert.deepEqual(Object.keys(input.keyJustPressed), [], `[Grand Transit ${label}] blur clears input.keyJustPressed`);

  winEm.emit('keydown', { key: 'ArrowRight', target: canvas, preventDefault() {} });
  assert.equal(input.keys.ArrowRight, true);
  doc.hidden = true;
  doc.visibilityState = 'hidden';
  docEm.emit('visibilitychange');
  assert.equal(Boolean(input.keys.ArrowRight), false, `[Grand Transit ${label}] visibilitychange(hidden) clears input.keys.ArrowRight`);
  assert.deepEqual(Object.keys(input.keyJustPressed), [], `[Grand Transit ${label}] visibilitychange(hidden) clears input.keyJustPressed`);
}

// ============================================================================
// 5. Single-character shortcut toggle: detection, persistence, DOM sync, and
//    cross-game suppression + release-on-disable (WCAG 2.2 SC 2.1.4 / G217)
// ============================================================================
{
  // 5a. isCharacterShortcutEvent detection
  const charEvents = [
    { key: 'w', code: 'KeyW' },
    { key: 'W', code: 'KeyW', shiftKey: true },
    { key: 'm', code: 'KeyM' },
    { key: 'u', code: 'KeyU' },
    { key: '1', code: 'Digit1' },
    { key: '4', code: 'Digit4' },
    { key: '?', code: 'Slash', shiftKey: true },
    { key: '/', code: 'Slash' },
    { key: '!', code: 'Digit1', shiftKey: true },
    { key: 'ц', code: 'KeyW' }, // Cyrillic layout letter
    { key: 'é', code: 'Digit2' }, // Accented letter
    { key: 'Dead', code: 'Quote' }, // International dead key fallback via code
    { key: 'Unidentified', code: 'KeyA' }, // IME/unidentified fallback via code
    { code: 'KeyZ' }, // code-only synthetic event
    { code: 'Digit3' },
    { code: 'Numpad2' },
    { code: 'Comma' },
  ];
  for (const ev of charEvents) {
    assert.equal(
      Guard.isCharacterShortcutEvent(ev),
      true,
      `expected character shortcut for ${JSON.stringify(ev)}`
    );
  }

  const nonCharEvents = [
    null,
    undefined,
    { key: 'ArrowUp', code: 'ArrowUp' },
    { key: 'ArrowDown', code: 'ArrowDown' },
    { key: 'ArrowLeft', code: 'ArrowLeft' },
    { key: 'ArrowRight', code: 'ArrowRight' },
    { key: 'Enter', code: 'Enter' },
    { key: ' ', code: 'Space' },
    { key: 'Spacebar', code: 'Space' },
    { key: 'Backspace', code: 'Backspace' },
    { key: 'Escape', code: 'Escape' },
    { key: 'Shift', code: 'ShiftLeft' },
    { key: 'Shift', code: 'ShiftRight' },
    { key: 'Tab', code: 'Tab' },
    { key: 'Control', code: 'ControlLeft' },
    { key: 'Alt', code: 'AltLeft' },
    { key: 'Meta', code: 'MetaLeft' },
    { key: 'F1', code: 'F1' },
    { key: 'r', code: 'KeyR', ctrlKey: true },
    { key: 'l', code: 'KeyL', metaKey: true },
    { key: 'a', code: 'KeyA', altKey: true },
  ];
  for (const ev of nonCharEvents) {
    assert.equal(
      Guard.isCharacterShortcutEvent(ev),
      false,
      `expected non-character key for ${JSON.stringify(ev)}`
    );
  }

  // 5b. localStorage persistence and reload across instances
  const storeMap = new Map();
  const storage = {
    getItem: k => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => { storeMap.set(k, String(v)); },
  };
  const docElDataset = {};
  const mockDoc = {
    documentElement: { dataset: docElDataset },
    activeElement: makeEl({ tagName: 'BODY' }),
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
  };
  const g1 = Guard.createInputGuard({ window: {}, document: mockDoc, storage });
  assert.equal(g1.areCharacterShortcutsEnabled(), true, 'defaults to enabled');
  assert.equal(docElDataset.charShortcuts, 'on');

  g1.setCharacterShortcutsEnabled(false);
  assert.equal(g1.areCharacterShortcutsEnabled(), false);
  assert.equal(storeMap.get(Guard.STORAGE_KEY), 'false', 'persists disabled state');
  assert.equal(docElDataset.charShortcuts, 'off');

  // New guard reading same storage starts disabled
  const g2 = Guard.createInputGuard({ window: {}, document: mockDoc, storage });
  assert.equal(g2.areCharacterShortcutsEnabled(), false, 'reloads persisted disabled state');
  assert.equal(g2.shouldCaptureKey({ key: 'w', code: 'KeyW', target: mockDoc.activeElement }, { document: mockDoc }), false);
  assert.equal(g2.shouldCaptureKey({ key: 'ArrowUp', code: 'ArrowUp', target: mockDoc.activeElement }, { document: mockDoc }), true);
  assert.equal(g2.shouldCaptureKey({ key: 'Enter', code: 'Enter', target: mockDoc.activeElement }, { document: mockDoc }), true);
  assert.equal(g2.shouldCaptureKey({ key: ' ', code: 'Space', target: mockDoc.activeElement }, { document: mockDoc }), true);
  assert.equal(g2.shouldCaptureKey({ key: 'Backspace', code: 'Backspace', target: mockDoc.activeElement }, { document: mockDoc }), true);
  assert.equal(g2.shouldCaptureKey({ key: 'Escape', code: 'Escape', target: mockDoc.activeElement }, { document: mockDoc }), true);
  assert.equal(g2.shouldCaptureKey({ key: 'Shift', code: 'ShiftLeft', target: mockDoc.activeElement }, { document: mockDoc }), true);

  // Defensive fallback when localStorage throws
  const throwingStorage = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
  };
  const gThrow = Guard.createInputGuard({ window: {}, document: mockDoc, storage: throwingStorage });
  assert.equal(gThrow.areCharacterShortcutsEnabled(), true, 'falls back to enabled when getItem throws');
  assert.equal(gThrow.setCharacterShortcutsEnabled(false), false, 'updates in-memory state even when setItem throws');
  assert.equal(gThrow.areCharacterShortcutsEnabled(), false);

  const throwingWin = {};
  Object.defineProperty(throwingWin, 'localStorage', {
    get() { throw new Error('Access denied'); },
  });
  const gThrowWin = Guard.createInputGuard({ window: throwingWin, document: mockDoc });
  assert.equal(gThrowWin.areCharacterShortcutsEnabled(), true, 'handles throwing window.localStorage getter');

  // 5c. DOM toggle button binding, subscriber sync, announcements, and release-on-disable
  const announcements = [];
  const mockAnnouncer = {
    announcePolite(msg, opts) { announcements.push({ msg, opts }); return true; },
  };
  const toggleLabel = makeEl({ id: 'shortcut-toggle-label', tagName: 'SPAN', textContent: 'Shortcuts: On' });
  const toggleBtn = makeEl({
    id: 'shortcut-toggle',
    tagName: 'BUTTON',
    attrs: { type: 'button', 'aria-pressed': 'true' },
  });
  toggleBtn.querySelector = sel => (sel === '[data-shortcut-label]' ? toggleLabel : null);

  const toggleDoc = {
    documentElement: { dataset: {} },
    querySelectorAll: sel => (sel === '[data-shortcut-toggle]' ? [toggleBtn] : []),
    getElementById: id => (id === 'shortcut-toggle' ? toggleBtn : (id === 'shortcut-toggle-label' ? toggleLabel : null)),
    querySelector: () => null,
  };
  const toggleStore = new Map();
  const gDom = Guard.createInputGuard({
    window: { ConductedA11yAnnouncer: mockAnnouncer },
    document: toggleDoc,
    storage: {
      getItem: k => (toggleStore.has(k) ? toggleStore.get(k) : null),
      setItem: (k, v) => { toggleStore.set(k, String(v)); },
    },
  });
  let releasedOnDisable = 0;
  const unbindRel = gDom.bindReleaseOnFocusLoss(() => { releasedOnDisable++; }, { window: makeEmitter(), document: makeEmitter() });
  const seenStates = [];
  gDom.subscribe(s => seenStates.push(s.characterShortcutsEnabled));
  gDom.init();

  assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(toggleLabel.textContent, 'Shortcuts: On');

  toggleBtn.emit('click', { detail: 0, target: toggleBtn });
  assert.equal(gDom.areCharacterShortcutsEnabled(), false);
  assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'aria-pressed updates to false');
  assert.equal(toggleBtn.getAttribute('data-shortcut-state'), 'off');
  assert.equal(toggleLabel.textContent, 'Shortcuts: Off', 'label updates to Shortcuts: Off');
  assert.equal(toggleBtn.blurCount, 0, 'keyboard toggle click preserves focus');
  assert.equal(releasedOnDisable, 1, 'disabling shortcuts fires registered release callback');
  assert.deepEqual(seenStates, [false]);
  assert.equal(announcements.length, 1);
  assert.match(announcements[0].msg, /disabled/i);

  toggleBtn.emit('click', { detail: 0, target: toggleBtn });
  assert.equal(gDom.areCharacterShortcutsEnabled(), true);
  assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true', 'aria-pressed updates back to true');
  assert.equal(toggleLabel.textContent, 'Shortcuts: On');
  assert.equal(releasedOnDisable, 1, 're-enabling does not fire release callback');
  assert.deepEqual(seenStates, [false, true]);
  assert.equal(announcements.length, 2);
  assert.match(announcements[1].msg, /enabled/i);
  unbindRel();
  gDom.destroy();

  // Fallback announcement to #rj-msg when ConductedA11yAnnouncer is absent
  const rjMsg = makeEl({ id: 'rj-msg', tagName: 'P' });
  const rjFallbackDoc = {
    documentElement: { dataset: {} },
    getElementById: id => (id === 'rj-msg' ? rjMsg : null),
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const gRjFallback = Guard.createInputGuard({ window: {}, document: rjFallbackDoc, storage: null });
  gRjFallback.setCharacterShortcutsEnabled(false, { announce: true });
  assert.match(rjMsg.textContent, /disabled/i, 'falls back to #rj-msg when ConductedA11yAnnouncer is absent');

  // 5d. Copper Version: character shortcuts blocked when disabled, non-char keys active, held key released on toggle off
  {
    const h = H.load();
    const CD = h.CD;
    const copperGuard = h.ctx.ConductedInputGuard;
    const winEm = makeEmitter();
    const docEm = makeEmitter();
    const canvas = makeEl({ id: 'screen', tagName: 'CANVAS' });
    const doc = {
      hidden: false,
      visibilityState: 'visible',
      activeElement: canvas,
      body: makeEl({ tagName: 'BODY' }),
      documentElement: { dataset: {} },
      addEventListener: docEm.addEventListener,
      removeEventListener: docEm.removeEventListener,
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: id => (id === 'screen' ? canvas : null),
    };
    canvas.ownerDocument = doc;
    h.ctx.document = doc;
    h.ctx.addEventListener = winEm.addEventListener;
    h.ctx.removeEventListener = winEm.removeEventListener;
    h.ctx.navigator = {};
    CD.state = { options: { sound: true } };
    let copperMuted = false;
    CD.audio = { unlock() {}, setMuted(v) { copperMuted = v; } };
    CD.input.bindKeyboard(h.ctx, doc);

    // Hold KeyW, then disable character shortcuts -> held.up releases immediately
    winEm.emit('keydown', { key: 'w', code: 'KeyW', target: canvas, preventDefault() {} });
    CD.input.update();
    assert.equal(CD.input.held.up, true, '[Copper] KeyW sets held.up while enabled');
    copperGuard.setCharacterShortcutsEnabled(false);
    assert.equal(CD.input.held.up, false, '[Copper] disabling shortcuts releases held.up immediately');

    // All 10 Copper character keys are blocked and never call preventDefault()
    for (const [key, code] of [
      ['w', 'KeyW'], ['a', 'KeyA'], ['s', 'KeyS'], ['d', 'KeyD'],
      ['z', 'KeyZ'], ['j', 'KeyJ'], ['x', 'KeyX'], ['k', 'KeyK'],
      ['c', 'KeyC'], ['m', 'KeyM'],
    ]) {
      let prevented = false;
      winEm.emit('keydown', { key, code, target: canvas, preventDefault: () => { prevented = true; } });
      CD.input.update();
      assert.equal(prevented, false, `[Copper] ${code} must not call preventDefault when shortcuts disabled`);
    }
    assert.equal(copperMuted, false, '[Copper] KeyM must not mute when shortcuts disabled');
    assert.equal(CD.input.held.up || CD.input.held.down || CD.input.held.left || CD.input.held.right || CD.input.held.a || CD.input.held.b || CD.input.held.select, false);

    // Non-character keys still work
    for (const [key, code, btn] of [
      ['ArrowRight', 'ArrowRight', 'right'],
      [' ', 'Space', 'a'],
      ['Backspace', 'Backspace', 'b'],
      ['Escape', 'Escape', 'b'],
      ['Enter', 'Enter', 'start'],
      ['Shift', 'ShiftLeft', 'select'],
    ]) {
      let prevented = false;
      winEm.emit('keydown', { key, code, target: canvas, preventDefault: () => { prevented = true; } });
      CD.input.update();
      assert.equal(prevented, true, `[Copper] ${code} still calls preventDefault when shortcuts disabled`);
      assert.equal(CD.input.held[btn], true, `[Copper] ${code} still activates ${btn}`);
      winEm.emit('keyup', { key, code, target: canvas });
      CD.input.update();
    }
    copperGuard.setCharacterShortcutsEnabled(true);
  }

  // 5e. Runaway Junction: character shortcuts blocked when disabled, non-char keys active, held key released on toggle off
  {
    const env = mountRunaway(true);
    try {
      env.document.activeElement = env.canvas;
      env.window.dispatchEvent({ type: 'keydown', key: 'Enter', code: 'Enter', target: env.canvas });
      env.step();
      assert.equal(env.byId.get('rj-round').textContent, '1');

      // Hold 'w', then toggle shortcuts off -> held.power releases immediately
      env.window.dispatchEvent({ type: 'keydown', key: 'w', code: 'KeyW', target: env.canvas });
      assert.equal(env.api.mounted.held.power, true, '[Runaway] w sets held.power while enabled');
      Guard.setCharacterShortcutsEnabled(false);
      assert.equal(env.api.mounted.held.power, false, '[Runaway] disabling shortcuts releases held.power immediately');

      // All Runaway Junction character shortcuts are blocked
      for (const key of ['w', 's', 'p', 'm', 'r', '1', '2', '3', '4', 'a', 'b', 'c', 'd']) {
        const ev = env.window.dispatchEvent({ type: 'keydown', key, target: env.canvas });
        assert.equal(ev.defaultPrevented, false, `[Runaway] ${key} must not be prevented when shortcuts disabled`);
      }
      assert.equal(env.api.mounted.held.power, false);
      assert.equal(env.api.mounted.held.brake, false);
      assert.equal(env.muteBtn.getAttribute('aria-pressed'), 'false', '[Runaway] m must not toggle mute when shortcuts disabled');

      // ArrowUp, ArrowDown, Space still work
      const upEv = env.window.dispatchEvent({ type: 'keydown', key: 'ArrowUp', code: 'ArrowUp', target: env.canvas });
      assert.equal(upEv.defaultPrevented && env.api.mounted.held.power, true, '[Runaway] ArrowUp still works');
      env.window.dispatchEvent({ type: 'keyup', key: 'ArrowUp', code: 'ArrowUp', target: env.canvas });

      const spaceEv = env.window.dispatchEvent({ type: 'keydown', key: ' ', code: 'Space', target: env.canvas });
      assert.equal(spaceEv.defaultPrevented, true, '[Runaway] Space still works');
    } finally {
      Guard.setCharacterShortcutsEnabled(true);
    }
  }

  // 5f. Grand Transit: character shortcuts blocked when disabled, non-char keys active, held key released on toggle off
  {
    const inputSrc = fs.readFileSync(path.join(ROOT, 'js', 'input.js'), 'utf8');
    const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
    const winEm = makeEmitter();
    const docEm = makeEmitter();
    const canvas = makeEl({ id: 'gameCanvas', tagName: 'CANVAS' });
    const muteBtn = makeEl({ id: 'header-mute-btn', tagName: 'BUTTON' });
    const muteLabel = makeEl({ id: 'header-mute-label', tagName: 'SPAN' });
    const doc = {
      hidden: false,
      visibilityState: 'visible',
      body: makeEl({ tagName: 'BODY' }),
      activeElement: canvas,
      documentElement: { dataset: {} },
      addEventListener: docEm.addEventListener,
      removeEventListener: docEm.removeEventListener,
      querySelector: () => null,
      getElementById(id) {
        if (id === 'gameCanvas') return canvas;
        if (id === 'header-mute-btn') return muteBtn;
        if (id === 'header-mute-label') return muteLabel;
        return null;
      },
    };
    canvas.ownerDocument = doc;

    const playedSounds = [];
    let audioMuted = false;
    const mockGame = {
      state: 'overworld',
      input: null,
      audio: {
        get muted() { return audioMuted; },
        unlock() {},
        playSound(name) { playedSounds.push(name); },
        playMusic() {},
        toggleMute() { audioMuted = !audioMuted; return audioMuted; },
      },
      initAssets: () => ({ then() {} }),
    };

    const gtGuard = Guard.createInputGuard({ window: {}, document: doc, storage: null });
    const win = {
      ConductedInputGuard: gtGuard,
      ConductedA11y: null,
      addEventListener: winEm.addEventListener,
      removeEventListener: winEm.removeEventListener,
    };
    const ctx = {
      window: win,
      document: doc,
      console: { log() {}, error() {}, warn() {} },
      CONSTANTS: { STATES: { TITLE: 'title', OVERWORLD: 'overworld', BATTLE: 'battle', BATTLE_SUMMARY: 'battle_summary' } },
      Game: function MockGame() { return mockGame; },
      module: { exports: {} },
    };
    vm.runInNewContext(inputSrc, ctx);
    const input = new ctx.module.exports();
    mockGame.input = input;
    vm.runInNewContext(mainSrc, ctx);
    docEm.emit('DOMContentLoaded');
    ctx.setupMuteControl(mockGame);

    // Hold 'w', then toggle shortcuts off -> input.keys.w clears immediately
    winEm.emit('keydown', { key: 'w', code: 'KeyW', target: canvas, preventDefault() {} });
    assert.equal(input.isKeyDown('w'), true, '[Grand Transit] w held while enabled');
    gtGuard.setCharacterShortcutsEnabled(false);
    assert.equal(input.isKeyDown('w'), false, '[Grand Transit] disabling shortcuts releases held w');

    // All Grand Transit character shortcuts are blocked (no key capture, no SFX, no mute)
    for (const key of ['w', 'a', 's', 'd', 'z', 'x', 'm', 'M', 'u', 'U']) {
      let prevented = false;
      winEm.emit('keydown', { key, target: canvas, preventDefault: () => { prevented = true; } });
      assert.equal(prevented, false, `[Grand Transit] ${key} must not call preventDefault when disabled`);
      assert.equal(input.isKeyDown(key), false, `[Grand Transit] ${key} must not be recorded when disabled`);
    }
    assert.deepEqual(playedSounds, [], '[Grand Transit] z/x must not play SFX when shortcuts disabled');
    assert.equal(audioMuted, false, '[Grand Transit] u/U must not toggle mute when shortcuts disabled');

    // Non-character keys still work
    for (const key of ['ArrowUp', 'Enter', ' ', 'Backspace', 'Escape']) {
      winEm.emit('keydown', { key, target: canvas, preventDefault() {} });
      assert.equal(input.isKeyDown(key), true, `[Grand Transit] ${key} still works when shortcuts disabled`);
    }
    assert.deepEqual(playedSounds, ['select', 'cancel'], '[Grand Transit] Enter/Backspace still trigger SFX');
  }
}

// ============================================================================
// 6. HTML entry points script load-order and #shortcut-toggle verification
// ============================================================================
for (const entry of [
  { file: 'index.html', announcer: 'js/a11y-announcer.js', guard: 'js/input-guard.js', input: 'copper/src/core/input.js' },
  { file: 'copper/index.html', announcer: '../js/a11y-announcer.js', guard: '../js/input-guard.js', input: 'src/core/input.js' },
  { file: 'runaway.html', announcer: 'js/a11y-announcer.js', guard: 'js/input-guard.js', input: 'js/dispatch/main.js' },
  { file: 'grand-transit.html', announcer: 'js/a11y-announcer.js', guard: 'js/input-guard.js', input: 'js/input.js' },
]) {
  const html = fs.readFileSync(path.join(ROOT, entry.file), 'utf8');
  const srcs = extractTags(html, 'script')
    .map(t => (readAttr(t, 'src') || '').split('?')[0])
    .filter(Boolean);
  const announcerIdx = srcs.indexOf(entry.announcer);
  const guardIdx = srcs.indexOf(entry.guard);
  const inputIdx = srcs.indexOf(entry.input);
  assert.notEqual(announcerIdx, -1, `${entry.file} must load ${entry.announcer}`);
  assert.notEqual(guardIdx, -1, `${entry.file} must load ${entry.guard}`);
  assert.notEqual(inputIdx, -1, `${entry.file} must load ${entry.input}`);
  assert.ok(announcerIdx < guardIdx, `${entry.file} must load ${entry.announcer} before ${entry.guard}`);
  assert.ok(guardIdx < inputIdx, `${entry.file} must load ${entry.guard} before ${entry.input}`);

  const buttons = extractTags(html, 'button');
  const shortcutBtn = buttons.find(t => readAttr(t, 'id') === 'shortcut-toggle');
  assert.ok(shortcutBtn, `${entry.file} must include #shortcut-toggle button`);
  assert.equal(readAttr(shortcutBtn, 'type'), 'button', `${entry.file} #shortcut-toggle must have type="button"`);
  assert.equal(readAttr(shortcutBtn, 'aria-pressed'), 'true', `${entry.file} #shortcut-toggle must initialize aria-pressed="true"`);
  assert.ok(shortcutBtn.includes('data-shortcut-toggle'), `${entry.file} #shortcut-toggle must have data-shortcut-toggle`);
  assert.ok(html.includes('data-shortcut-label'), `${entry.file} must include a [data-shortcut-label] element`);
  assert.ok(html.includes('focus-tokens.css'), `${entry.file} must load focus-tokens.css`);
}

console.log('input-guard.test: ok');
