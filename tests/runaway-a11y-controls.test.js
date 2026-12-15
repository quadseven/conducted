// Unit and integration tests for Runaway Junction keyboard & touch accessibility:
// runaway.html script order & button semantics (indexOf-only HTML checks),
// js/dispatch/main.js focus-guarded keydown, ConductedA11y.bindAccessibleControl
// on [data-hold] buttons (with fallback & cleanup), window blur hold reset,
// and aria-pressed synchronization on [data-act] toggle buttons.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const A11y = require(path.join(ROOT, 'js', 'shared', 'a11y-controls.js'));
const L = require(path.join(ROOT, 'js', 'dispatch', 'logic.js'));
const A = require(path.join(ROOT, 'js', 'dispatch', 'art.js'));
const S = require(path.join(ROOT, 'js', 'dispatch', 'sound.js'));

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

function stripInnerMarkup(text) {
  let out = '';
  let inTag = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '<') inTag = true;
    else if (ch === '>') inTag = false;
    else if (!inTag) out += ch;
  }
  return out.trim();
}

function extractInlineStyles(html) {
  const lower = html.toLowerCase();
  const blocks = [];
  let pos = 0;
  while (pos < lower.length) {
    const openStart = lower.indexOf('<style', pos);
    if (openStart === -1) break;
    const openEnd = lower.indexOf('>', openStart + 6);
    if (openEnd === -1) break;
    const closeStart = lower.indexOf('</style', openEnd + 1);
    if (closeStart === -1) break;
    blocks.push(html.slice(openEnd + 1, closeStart));
    const closeEnd = lower.indexOf('>', closeStart + 7);
    pos = closeEnd === -1 ? lower.length : closeEnd + 1;
  }
  return blocks.join('\n');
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
  function makeElement(tag, attrs) {
    const listeners = new Map();
    const attrMap = new Map(Object.entries(attrs || {}));
    const el = {
      tagName: tag.toUpperCase(),
      id: attrMap.get('id') || '',
      textContent: '',
      style: {},
      classList: makeClassList(),
      width: 320,
      height: 192,
      capturedPointers: [],
      get ownerDocument() { return docRef; },
      getAttribute(name) { return attrMap.has(name) ? attrMap.get(name) : null; },
      setAttribute(name, val) { attrMap.set(name, String(val)); },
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
      listenerCount(type) { return (listeners.get(type) || []).length; },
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
      setPointerCapture(pointerId) { el.capturedPointers.push(pointerId); },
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
  const hudIds = ['rj-round', 'rj-score', 'rj-best', 'rj-ontime', 'rj-engine', 'rj-engine-bar', 'rj-runaway', 'rj-runaway-bar', 'rj-msg'];
  for (const id of hudIds) register(makeElement('span', { id }));

  const holdButtons = [
    makeElement('button', { type: 'button', 'data-hold': 'brake' }),
    makeElement('button', { type: 'button', 'data-hold': 'power' })
  ];
  const actSpecs = [
    { type: 'button', 'data-act': 'start' },
    { type: 'button', 'data-act': 'pause' },
    { type: 'button', 'data-act': 'mute', id: 'rj-mute', 'aria-pressed': 'false' },
    { type: 'button', 'data-act': 'next' },
    { type: 'button', 'data-act': 'reverse' },
    { type: 'button', 'data-act': 'points-1', 'aria-pressed': 'false' },
    { type: 'button', 'data-act': 'points-2', 'aria-pressed': 'false' },
    { type: 'button', 'data-act': 'points-3', 'aria-pressed': 'false' },
    { type: 'button', 'data-act': 'gate-A', 'aria-pressed': 'false' },
    { type: 'button', 'data-act': 'gate-B', 'aria-pressed': 'false' },
    { type: 'button', 'data-act': 'gate-C', 'aria-pressed': 'false' }
  ];
  const actButtons = actSpecs.map(attrs => register(makeElement('button', attrs)));
  const allButtons = holdButtons.concat(actButtons);

  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = [];
  let openDialog = null;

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
      if (sel.includes('[role="dialog"]:not(.hidden)')) return openDialog;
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
    ConductedA11y: cfg.withA11y === false ? null : A11y,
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
      nowMs += 1000 / 60;
      const fn = rafQueue.shift();
      if (fn) fn(nowMs);
    }
  }

  return {
    api: windowObj.DispatchMain,
    window: windowObj,
    document,
    canvas,
    body,
    byId,
    makeElement,
    setOpenDialog(d) { openDialog = d; },
    btn: sel => document.querySelector(sel),
    stepFrames
  };
}

// 1. runaway.html script order, button semantics, aria-pressed defaults, and >= 24px target sizing
{
  const html = fs.readFileSync(path.join(ROOT, 'runaway.html'), 'utf8');
  const srcs = extractTags(html, 'script')
    .map(t => (readAttr(t, 'src') || '').split('?')[0])
    .filter(Boolean);

  const a11yIdx = srcs.indexOf('js/shared/a11y-controls.js');
  const mainIdx = srcs.indexOf('js/dispatch/main.js');
  assert.notEqual(a11yIdx, -1, 'runaway.html must load js/shared/a11y-controls.js');
  assert.notEqual(mainIdx, -1, 'runaway.html must load js/dispatch/main.js');
  assert.ok(a11yIdx < mainIdx, 'js/shared/a11y-controls.js must load before js/dispatch/main.js');

  const buttons = extractButtonElements(html);
  assert.ok(buttons.length >= 13, 'expected all Runaway Junction control buttons');
  for (const b of buttons) {
    assert.equal(readAttr(b.openTag, 'type'), 'button', `every button must have type="button": ${b.openTag}`);
    const label = readAttr(b.openTag, 'aria-label') || stripInnerMarkup(b.inner);
    assert.ok(label.length > 0, `every button must have an accessible label: ${b.openTag}`);
  }

  for (const act of ['points-1', 'points-2', 'points-3', 'gate-A', 'gate-B', 'gate-C', 'mute']) {
    const found = buttons.find(b => readAttr(b.openTag, 'data-act') === act);
    assert.ok(found, `expected toggle button [data-act="${act}"]`);
    assert.equal(readAttr(found.openTag, 'aria-pressed'), 'false', `[data-act="${act}"] must initialize aria-pressed="false"`);
  }

  const css = extractInlineStyles(html);
  const btnMinHeight = css.match(/button\s*\{[^}]*min-height\s*:\s*(\d+)px/);
  assert.ok(btnMinHeight && Number(btnMinHeight[1]) >= 24, 'button min-height must be >= 24px (WCAG 2.2 SC 2.5.8)');
}

// 2. Global keydown focus guard (with ConductedA11y and inline fallback)
for (const withA11y of [true, false]) {
  const modeLabel = withA11y ? 'ConductedA11y' : 'fallback';
  const env = mountDispatchShell({ withA11y });

  for (const tag of ['a', 'button', 'input', 'textarea']) {
    const el = env.makeElement(tag, {});
    env.document.activeElement = el;
    for (const key of ['Enter', ' ', 'ArrowUp', 'ArrowDown']) {
      const ev = env.window.dispatchEvent({ type: 'keydown', key, target: el });
      assert.equal(ev.defaultPrevented, false, `[${modeLabel}] must not preventDefault(${JSON.stringify(key)}) on <${tag}>`);
      assert.equal(env.api.mounted.held.power, false, `[${modeLabel}] must not engage power on <${tag}>`);
      assert.equal(env.api.mounted.held.brake, false, `[${modeLabel}] must not engage brake on <${tag}>`);
    }
    env.stepFrames(1);
    assert.equal(env.byId.get('rj-round').textContent, '-', `[${modeLabel}] must not start game when Enter/Space pressed on <${tag}>`);
  }

  // Open dialog blocks gameplay key capture even when canvas is focused
  env.document.activeElement = env.canvas;
  env.setOpenDialog({ id: 'mock-dialog' });
  const dlgEv = env.window.dispatchEvent({ type: 'keydown', key: 'Enter', target: env.canvas });
  assert.equal(dlgEv.defaultPrevented, false, `[${modeLabel}] must not capture keys when a dialog is open`);
  env.setOpenDialog(null);

  // Focusing canvas or body captures gameplay keys normally
  env.document.activeElement = env.canvas;
  const startEv = env.window.dispatchEvent({ type: 'keydown', key: 'Enter', target: env.canvas });
  assert.equal(startEv.defaultPrevented, true, `[${modeLabel}] Enter on canvas must start game and preventDefault`);
  env.stepFrames(1);
  assert.equal(env.byId.get('rj-round').textContent, '1', `[${modeLabel}] Enter on canvas starts round 1`);

  env.document.activeElement = env.body;
  const upEv = env.window.dispatchEvent({ type: 'keydown', key: 'ArrowUp', target: env.body });
  assert.equal(upEv.defaultPrevented, true, `[${modeLabel}] ArrowUp on body engages power`);
  assert.equal(env.api.mounted.held.power, true);
  env.window.dispatchEvent({ type: 'keyup', key: 'ArrowUp', target: env.body });
  assert.equal(env.api.mounted.held.power, false);

  const downEv = env.window.dispatchEvent({ type: 'keydown', key: 'ArrowDown', target: env.body });
  assert.equal(downEv.defaultPrevented, true, `[${modeLabel}] ArrowDown on body engages brake`);
  assert.equal(env.api.mounted.held.brake, true);
  env.window.dispatchEvent({ type: 'keyup', key: 'ArrowDown', target: env.body });
  assert.equal(env.api.mounted.held.brake, false);
}

// 3. [data-hold] buttons: pointer + keyboard Space/Enter activation, blur release, window blur reset, cleanup
for (const withA11y of [true, false]) {
  const modeLabel = withA11y ? 'ConductedA11y' : 'fallback';
  const env = mountDispatchShell({ withA11y });
  const brakeBtn = env.btn('[data-hold="brake"]');
  const powerBtn = env.btn('[data-hold="power"]');

  // Pointerdown / pointerup on brake
  const pd = brakeBtn.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'touch', button: 0 });
  assert.equal(pd.defaultPrevented, true, `[${modeLabel}] brake pointerdown prevents default`);
  assert.equal(env.api.mounted.held.brake, true);
  assert.equal(brakeBtn.classList.contains('down'), true);
  brakeBtn.dispatchEvent({ type: 'pointerup', pointerId: 1 });
  assert.equal(env.api.mounted.held.brake, false);
  assert.equal(brakeBtn.classList.contains('down'), false);

  // Keyboard Space keydown / keyup on power
  env.document.activeElement = powerBtn;
  const kdSpace = powerBtn.dispatchEvent({ type: 'keydown', key: ' ', code: 'Space', repeat: false });
  assert.equal(kdSpace.defaultPrevented, true, `[${modeLabel}] Space on power button prevents default`);
  assert.equal(env.api.mounted.held.power, true);
  assert.equal(powerBtn.classList.contains('down'), true);
  const kuSpace = powerBtn.dispatchEvent({ type: 'keyup', key: ' ', code: 'Space' });
  assert.equal(kuSpace.defaultPrevented, true);
  assert.equal(env.api.mounted.held.power, false);
  assert.equal(powerBtn.classList.contains('down'), false);

  // Keyboard Enter keydown + button blur release on brake
  env.document.activeElement = brakeBtn;
  const kdEnter = brakeBtn.dispatchEvent({ type: 'keydown', key: 'Enter', code: 'Enter', repeat: false });
  assert.equal(kdEnter.defaultPrevented, true, `[${modeLabel}] Enter on brake button prevents default`);
  assert.equal(env.api.mounted.held.brake, true);
  assert.equal(brakeBtn.classList.contains('down'), true);
  brakeBtn.dispatchEvent({ type: 'blur' });
  assert.equal(env.api.mounted.held.brake, false, `[${modeLabel}] blur releases brake hold`);
  assert.equal(brakeBtn.classList.contains('down'), false);

  // Window blur clears held state and resets internal pointer state so subsequent press works
  powerBtn.dispatchEvent({ type: 'pointerdown', pointerId: 2, pointerType: 'touch', button: 0 });
  assert.equal(env.api.mounted.held.power, true);
  env.window.dispatchEvent({ type: 'blur' });
  assert.equal(env.api.mounted.held.power, false, `[${modeLabel}] window blur clears held.power`);
  assert.equal(powerBtn.classList.contains('down'), false);

  powerBtn.dispatchEvent({ type: 'pointerdown', pointerId: 3, pointerType: 'touch', button: 0 });
  assert.equal(env.api.mounted.held.power, true, `[${modeLabel}] subsequent pointerdown after window blur re-engages power`);
  powerBtn.dispatchEvent({ type: 'pointerup', pointerId: 3 });
  assert.equal(env.api.mounted.held.power, false);

  // Cleanup unbinds all hold button listeners cleanly
  env.api.mounted.unbindHoldControls();
  powerBtn.dispatchEvent({ type: 'keydown', key: ' ', code: 'Space', repeat: false });
  assert.equal(env.api.mounted.held.power, false, `[${modeLabel}] unbindHoldControls stops responding to keydown`);
  assert.equal(powerBtn.listenerCount('keydown'), 0, `[${modeLabel}] keydown listener removed on cleanup`);
  assert.equal(powerBtn.listenerCount('pointerdown'), 0, `[${modeLabel}] pointerdown listener removed on cleanup`);
}

// 4. [data-act] toggle buttons sync aria-pressed accurately (gates A-C, points 1-3, mute init)
{
  const env = mountDispatchShell({ withA11y: true, storage: { 'rj-muted': '1' } });
  assert.equal(env.byId.get('rj-mute').getAttribute('aria-pressed'), 'true', 'initial muted preference sets #rj-mute aria-pressed="true"');

  // Start game so switches and gates can be toggled
  env.btn('[data-act="start"]').dispatchEvent({ type: 'click', detail: 1 });
  env.stepFrames(1);

  for (const id of ['A', 'B', 'C']) {
    const b = env.btn('[data-act="gate-' + id + '"]');
    assert.equal(b.getAttribute('aria-pressed'), 'false', `gate-${id} starts with aria-pressed="false"`);
    b.dispatchEvent({ type: 'pointerdown', pointerId: 20, pointerType: 'touch', button: 0 });
    b.dispatchEvent({ type: 'pointerup', pointerId: 20 });
    env.stepFrames(1);
    assert.equal(b.classList.contains('red'), true);
    assert.equal(b.getAttribute('aria-pressed'), 'true', `gate-${id} closed sets aria-pressed="true"`);

    b.dispatchEvent({ type: 'click', detail: 0 });
    env.stepFrames(1);
    assert.equal(b.classList.contains('red'), false);
    assert.equal(b.getAttribute('aria-pressed'), 'false', `gate-${id} reopened sets aria-pressed="false"`);
  }

  for (const n of ['1', '2', '3']) {
    const b = env.btn('[data-act="points-' + n + '"]');
    assert.equal(b.getAttribute('aria-pressed'), 'false', `points-${n} starts with aria-pressed="false"`);
    b.dispatchEvent({ type: 'click', detail: 0 });
    env.stepFrames(1);
    assert.equal(b.classList.contains('diverge'), true);
    assert.equal(b.getAttribute('aria-pressed'), 'true', `points-${n} diverged sets aria-pressed="true"`);

    // Keyboard shortcut on body also updates aria-pressed
    env.document.activeElement = env.body;
    env.window.dispatchEvent({ type: 'keydown', key: n, target: env.body });
    env.stepFrames(1);
    assert.equal(b.classList.contains('diverge'), false);
    assert.equal(b.getAttribute('aria-pressed'), 'false', `points-${n} restored via key shortcut sets aria-pressed="false"`);
  }
}

console.log('runaway-a11y-controls.test: ok');
