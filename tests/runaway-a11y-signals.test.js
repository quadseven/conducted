// Unit and integration tests for Runaway Junction signal/gate accessibility:
// - WCAG 2.2 (https://www.w3.org/TR/WCAG22/) SC 1.4.1 Use of Color (G14):
//   visible non-color state cues (STR/DIV for points, OPEN/SHUT/WARN for gates).
// - WCAG 2.2 SC 4.1.2 Name, Role, Value (G108):
//   aria-pressed sync on points 1-3, gates A-C, and startup #rj-mute from localStorage.
// - WCAG 2.2 SC 4.1.3 Status Messages (ARIA22):
//   concise #rj-msg polite live-region updates on points throw, pause/resume, and mute/unmute.
//
// Uses indexOf-based HTML scanning (no HTML tag regexes).
// Run with: node --test tests/runaway-a11y-signals.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const L = require(path.join(ROOT, 'js', 'dispatch', 'logic.js'));
const A = require(path.join(ROOT, 'js', 'dispatch', 'art.js'));
const S = require(path.join(ROOT, 'js', 'dispatch', 'sound.js'));
const A11y = require(path.join(ROOT, 'js', 'shared', 'a11y-controls.js'));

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

function extractButtonElements(html) {
  const lower = html.toLowerCase();
  const out = [];
  let pos = 0;
  while (pos < lower.length) {
    const start = lower.indexOf('<button', pos);
    if (start === -1) break;
    const next = lower[start + 7];
    if (next && !' \t\n\r>'.includes(next)) { pos = start + 7; continue; }
    const openEnd = lower.indexOf('>', start);
    if (openEnd === -1) break;
    const closeStart = lower.indexOf('</button', openEnd + 1);
    if (closeStart === -1) break;
    const closeEnd = lower.indexOf('>', closeStart + 8);
    out.push({
      openTag: html.slice(start, openEnd + 1),
      inner: html.slice(openEnd + 1, closeStart)
    });
    pos = closeEnd === -1 ? lower.length : closeEnd + 1;
  }
  return out;
}

function extractElementOpenTagById(html, id) {
  const needle = 'id="' + id + '"';
  const idx = html.indexOf(needle);
  if (idx === -1) return null;
  const start = html.lastIndexOf('<', idx);
  const end = html.indexOf('>', idx);
  if (start === -1 || end === -1) return null;
  return html.slice(start, end + 1);
}

function extractStateCueText(inner) {
  const lower = inner.toLowerCase();
  const marker = lower.indexOf('data-state');
  if (marker === -1) return null;
  const openEnd = lower.indexOf('>', marker);
  if (openEnd === -1) return null;
  const closeStart = lower.indexOf('</', openEnd + 1);
  if (closeStart === -1) return null;
  return inner.slice(openEnd + 1, closeStart).trim();
}

function mountDispatchShell(opts) {
  const cfg = opts || {};
  function makeClassList() {
    const set = new Set();
    return {
      add(c) { set.add(c); },
      remove(c) { set.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) { set.add(c); return true; }
        set.delete(c); return false;
      },
      contains(c) { return set.has(c); }
    };
  }

  let docRef = null;
  function makeElement(tag, attrs, initialStateCue) {
    const listeners = new Map();
    const attrMap = new Map(Object.entries(attrs || {}));
    const stateEl = initialStateCue != null
      ? { tagName: 'SMALL', textContent: initialStateCue }
      : null;
    const el = {
      tagName: tag.toUpperCase(),
      id: attrMap.get('id') || '',
      textContent: '',
      style: {},
      classList: makeClassList(),
      width: 320,
      height: 192,
      stateEl,
      get ownerDocument() { return docRef; },
      getAttribute(name) { return attrMap.has(name) ? attrMap.get(name) : null; },
      setAttribute(name, val) { attrMap.set(name, String(val)); },
      querySelector(sel) { return sel === '[data-state]' ? stateEl : null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx !== -1) list.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const event = Object.assign({
          target: el,
          defaultPrevented: false,
          propagationStopped: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.propagationStopped = true; }
        }, ev);
        for (const fn of (listeners.get(event.type) || []).slice()) fn(event);
        return event;
      },
      getBoundingClientRect() { return { left: 0, top: 0, width: 320, height: 192 }; }
    };
    if (tag === 'canvas') {
      el.getContext = () => ({
        createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
        putImageData() {}
      });
    }
    return el;
  }

  const byId = new Map();
  const register = el => { if (el.id) byId.set(el.id, el); return el; };

  const canvas = register(makeElement('canvas', { id: 'rj-canvas' }));
  const body = makeElement('body', {});
  const minimal = Boolean(cfg.minimalDom);

  if (!minimal) {
    const hudIds = ['rj-round', 'rj-score', 'rj-best', 'rj-ontime', 'rj-engine', 'rj-engine-bar', 'rj-runaway', 'rj-runaway-bar', 'rj-msg'];
    for (const id of hudIds) register(makeElement('span', { id }));
  }

  const holdButtons = minimal ? [] : [
    makeElement('button', { type: 'button', 'data-hold': 'brake' }),
    makeElement('button', { type: 'button', 'data-hold': 'power' })
  ];
  const actSpecs = minimal ? [] : [
    [{ type: 'button', 'data-act': 'start' }, null],
    [{ type: 'button', 'data-act': 'pause', 'aria-pressed': 'false' }, null],
    [{ type: 'button', 'data-act': 'mute', id: 'rj-mute', 'aria-pressed': 'false' }, null],
    [{ type: 'button', 'data-act': 'next' }, null],
    [{ type: 'button', 'data-act': 'reverse' }, null],
    [{ type: 'button', 'data-act': 'points-1', 'aria-label': 'Points 1', 'aria-pressed': 'false' }, 'STR'],
    [{ type: 'button', 'data-act': 'points-2', 'aria-label': 'Points 2', 'aria-pressed': 'false' }, 'STR'],
    [{ type: 'button', 'data-act': 'points-3', 'aria-label': 'Points 3', 'aria-pressed': 'false' }, 'STR'],
    [{ type: 'button', 'data-act': 'gate-A', 'aria-label': 'Gate A', 'aria-pressed': 'false' }, 'OPEN'],
    [{ type: 'button', 'data-act': 'gate-B', 'aria-label': 'Gate B', 'aria-pressed': 'false' }, 'OPEN'],
    [{ type: 'button', 'data-act': 'gate-C', 'aria-label': 'Gate C', 'aria-pressed': 'false' }, 'OPEN']
  ];
  const actButtons = actSpecs.map(([attrs, cue]) => register(makeElement('button', attrs, cue)));
  const allButtons = holdButtons.concat(actButtons);

  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = [];

  const document = {
    hidden: false,
    body,
    activeElement: body,
    getElementById(id) { return byId.get(id) || null; },
    querySelectorAll(sel) {
      if (sel === '[data-hold]') return holdButtons;
      if (sel === '[data-act]') return actButtons;
      return [];
    },
    querySelector(sel) {
      const match = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
      if (!match) return null;
      return allButtons.find(b => b.getAttribute(match[1]) === match[2]) || null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      const event = Object.assign({ defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, ev);
      for (const fn of (docListeners.get(event.type) || []).slice()) fn(event);
      return event;
    }
  };
  docRef = document;

  let nowMs = 0;
  const windowObj = {
    ConductedA11y: A11y,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      const event = Object.assign({ defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, ev);
      for (const fn of (winListeners.get(event.type) || []).slice()) fn(event);
      return event;
    }
  };

  const storage = new Map(Object.entries(cfg.storage || {}));
  const context = {
    window: windowObj,
    self: windowObj,
    document,
    console,
    Math,
    Set,
    Map,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Uint8ClampedArray,
    performance: { now: () => nowMs },
    requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length; },
    setTimeout() { return 0; },
    localStorage: {
      getItem(k) { return storage.has(k) ? storage.get(k) : null; },
      setItem(k, v) { storage.set(k, String(v)); }
    },
    DispatchLogic: L,
    DispatchArt: A,
    DispatchSound: S
  };
  windowObj.window = windowObj;
  windowObj.document = document;
  windowObj.DispatchLogic = L;
  windowObj.DispatchArt = A;
  windowObj.DispatchSound = S;

  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'dispatch', 'main.js'), 'utf8');
  vm.runInNewContext(mainSrc, context, { filename: 'js/dispatch/main.js' });

  function stepFrames(count) {
    for (let i = 0; i < count; i++) {
      nowMs += 17;
      const fn = rafQueue.shift();
      if (fn) fn(nowMs);
    }
  }

  return {
    api: windowObj.DispatchMain,
    window: windowObj,
    document,
    byId,
    btn: sel => document.querySelector(sel),
    msg: () => (byId.get('rj-msg') ? byId.get('rj-msg').textContent : ''),
    stepFrames
  };
}

test('runaway.html exposes aria-pressed, visible non-color state cues, polite #rj-msg, and >= 44px panel targets (WCAG 2.2 SC 1.4.1, 4.1.2, 4.1.3)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'runaway.html'), 'utf8');
  const buttons = extractButtonElements(html);

  const expectedPanel = [
    ['points-1', 'Points 1', 'STR'],
    ['points-2', 'Points 2', 'STR'],
    ['points-3', 'Points 3', 'STR'],
    ['gate-A', 'Gate A', 'OPEN'],
    ['gate-B', 'Gate B', 'OPEN'],
    ['gate-C', 'Gate C', 'OPEN']
  ];

  for (const [act, label, cue] of expectedPanel) {
    const b = buttons.find(el => readAttr(el.openTag, 'data-act') === act);
    assert.ok(b, `expected panel button [data-act="${act}"]`);
    assert.equal(readAttr(b.openTag, 'aria-label'), label, `[data-act="${act}"] keeps accessible name`);
    assert.equal(readAttr(b.openTag, 'aria-pressed'), 'false', `[data-act="${act}"] initializes aria-pressed="false"`);
    assert.equal(extractStateCueText(b.inner), cue, `[data-act="${act}"] renders visible non-color cue "${cue}"`);
  }

  const msgTag = extractElementOpenTagById(html, 'rj-msg');
  assert.ok(msgTag, 'expected #rj-msg status live region');
  assert.equal(readAttr(msgTag, 'role'), 'status', '#rj-msg has role="status"');
  assert.equal(readAttr(msgTag, 'aria-live'), 'polite', '#rj-msg has aria-live="polite"');

  assert.ok(html.includes('minmax(44px, 1fr)'), '.panel preserves >= 44px tap target column minimum');
});

test('startup #rj-mute aria-pressed syncs from localStorage (WCAG 2.2 SC 4.1.2)', () => {
  const mutedEnv = mountDispatchShell({ storage: { 'rj-muted': '1' } });
  assert.equal(mutedEnv.byId.get('rj-mute').getAttribute('aria-pressed'), 'true');
  assert.equal(mutedEnv.byId.get('rj-mute').textContent, 'Sound off');

  const unmutedEnv = mountDispatchShell({ storage: { 'rj-muted': '0' } });
  assert.equal(unmutedEnv.byId.get('rj-mute').getAttribute('aria-pressed'), 'false');
  assert.equal(unmutedEnv.byId.get('rj-mute').textContent, 'Sound on');
});

test('points 1-3 sync aria-pressed, STR/DIV cues, and #rj-msg on throw without per-frame chatter (WCAG 2.2 SC 1.4.1, 4.1.2, 4.1.3)', () => {
  const env = mountDispatchShell();
  env.btn('[data-act="start"]').dispatchEvent({ type: 'click', detail: 1 });
  env.stepFrames(1);

  for (const n of ['1', '2', '3']) {
    const b = env.btn('[data-act="points-' + n + '"]');
    assert.equal(b.getAttribute('aria-pressed'), 'false');
    assert.equal(b.stateEl.textContent, 'STR');

    b.dispatchEvent({ type: 'click', detail: 0 });
    env.stepFrames(1);
    assert.equal(b.getAttribute('aria-pressed'), 'true');
    assert.equal(b.stateEl.textContent, 'DIV');
    assert.equal(env.msg(), `Points ${n} set to diverging.`);

    // Subsequent idle frames must not overwrite the status message
    env.stepFrames(3);
    assert.equal(env.msg(), `Points ${n} set to diverging.`);

    b.dispatchEvent({ type: 'click', detail: 0 });
    env.stepFrames(1);
    assert.equal(b.getAttribute('aria-pressed'), 'false');
    assert.equal(b.stateEl.textContent, 'STR');
    assert.equal(env.msg(), `Points ${n} set to straight.`);
  }
});

test('gates A-C sync aria-pressed, OPEN/SHUT/WARN cues, and #rj-msg updates (WCAG 2.2 SC 1.4.1, 4.1.2, 4.1.3)', () => {
  const env = mountDispatchShell();
  env.btn('[data-act="start"]').dispatchEvent({ type: 'click', detail: 1 });
  env.stepFrames(1);

  for (const id of ['A', 'B']) {
    const b = env.btn('[data-act="gate-' + id + '"]');
    assert.equal(b.getAttribute('aria-pressed'), 'false');
    assert.equal(b.stateEl.textContent, 'OPEN');

    b.dispatchEvent({ type: 'click', detail: 0 });
    env.stepFrames(1);
    assert.equal(b.getAttribute('aria-pressed'), 'true');
    assert.equal(b.stateEl.textContent, 'SHUT');
    assert.ok(env.msg().includes(`Gate ${id} closed`), `expected Gate ${id} closed status message`);

    b.dispatchEvent({ type: 'click', detail: 0 });
    env.stepFrames(1);
    assert.equal(b.getAttribute('aria-pressed'), 'false');
    assert.equal(b.stateEl.textContent, 'OPEN');
    assert.ok(env.msg().includes(`Gate ${id} open`), `expected Gate ${id} open status message`);
  }

  // Advance simulation until the runaway approaches open Gate C (within 7 tiles)
  const gateC = env.btn('[data-act="gate-C"]');
  let sawWarn = false;
  for (let i = 0; i < 240; i++) {
    env.stepFrames(1);
    if (gateC.classList.contains('warn')) {
      sawWarn = true;
      break;
    }
  }
  assert.equal(sawWarn, true, 'expected open Gate C to enter warn state as runaway approaches');
  assert.equal(gateC.getAttribute('aria-pressed'), 'false', 'warned open gate keeps aria-pressed="false"');
  assert.equal(gateC.stateEl.textContent, 'WARN', 'warned open gate displays non-color WARN cue');

  // Closing the warned gate switches cue from WARN to SHUT and aria-pressed to true
  gateC.dispatchEvent({ type: 'click', detail: 0 });
  env.stepFrames(1);
  assert.equal(gateC.getAttribute('aria-pressed'), 'true');
  assert.equal(gateC.stateEl.textContent, 'SHUT');
  assert.ok(env.msg().includes('Gate C closed'));
});

test('togglePause and toggleMute publish concise #rj-msg status updates (WCAG 2.2 SC 4.1.3)', () => {
  const env = mountDispatchShell();
  const pauseBtn = env.btn('[data-act="pause"]');
  const muteBtn = env.btn('[data-act="mute"]');

  // Title demo pause / resume
  pauseBtn.dispatchEvent({ type: 'click', detail: 1 });
  assert.equal(env.msg(), 'Demo paused.');
  pauseBtn.dispatchEvent({ type: 'click', detail: 1 });
  assert.equal(env.msg(), 'Demo resumed.');

  // Active gameplay pause / resume
  env.btn('[data-act="start"]').dispatchEvent({ type: 'click', detail: 1 });
  env.stepFrames(1);
  pauseBtn.dispatchEvent({ type: 'click', detail: 1 });
  assert.equal(env.msg(), 'Game paused.');
  pauseBtn.dispatchEvent({ type: 'click', detail: 1 });
  assert.equal(env.msg(), 'Game resumed.');

  // Audio mute / unmute
  muteBtn.dispatchEvent({ type: 'click', detail: 1 });
  assert.equal(muteBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(env.msg(), 'Sound muted.');

  muteBtn.dispatchEvent({ type: 'click', detail: 1 });
  assert.equal(muteBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(env.msg(), 'Sound on.');
});

test('updateHud, togglePause, and startup mute sync handle missing DOM nodes defensively', () => {
  assert.doesNotThrow(() => {
    const env = mountDispatchShell({ minimalDom: true, storage: { 'rj-muted': '1' } });
    env.stepFrames(3);
    env.api.mounted.togglePause();
    env.stepFrames(2);
    env.api.mounted.togglePause();
  });
});
