// Unit and regression tests for js/shared/a11y-controls.js (window.ConductedA11y),
// Copper #dpad/#pad .pill markup, and keyboard/touch/modal guards across all three games.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const A11y = require('../js/shared/a11y-controls.js');
const InputHandler = require('../js/input.js');
const H = require('../copper/tests/harness.js');

const ROOT = path.join(__dirname, '..');

function makeClassList(initial) {
  const set = new Set(initial || []);
  return {
    add(...names) { for (const n of names) set.add(n); },
    remove(...names) { for (const n of names) set.delete(n); },
    contains(name) { return set.has(name); },
    toggle(name, force) {
      if (force === undefined) {
        if (set.has(name)) { set.delete(name); return false; }
        set.add(name); return true;
      }
      if (force) set.add(name); else set.delete(name);
      return !!force;
    },
  };
}

function makeMockElement(tagName, opts) {
  opts = opts || {};
  const listeners = new Map();
  const attrs = Object.assign({}, opts.attrs || {});
  const el = {
    tagName: tagName.toUpperCase(),
    id: opts.id || '',
    dataset: Object.assign({}, opts.dataset || {}),
    classList: makeClassList(opts.classes || []),
    parentElement: opts.parentElement || null,
    isContentEditable: !!opts.isContentEditable,
    disabled: !!opts.disabled,
    hidden: !!opts.hidden,
    capturedPointers: [],
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    emit(type, event) {
      const ev = Object.assign({ type, target: el, preventDefault() { ev.defaultPrevented = true; }, stopPropagation() { ev.propagationStopped = true; } }, event || {});
      for (const fn of (listeners.get(type) || []).slice()) fn(ev);
      return ev;
    },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    setAttribute(k, v) { attrs[k] = String(v); },
    removeAttribute(k) { delete attrs[k]; },
    setPointerCapture(id) { el.capturedPointers.push(id); },
    focus() {
      if (opts.doc) opts.doc.activeElement = el;
      el.focusedCount = (el.focusedCount || 0) + 1;
    },
    focusedCount: 0,
  };
  if (opts.supportsInert) el.inert = false;
  return el;
}

// ---------------------------------------------------------------------------
// 1. shouldCaptureGameKey
// ---------------------------------------------------------------------------
{
  const body = makeMockElement('body');
  const canvas = makeMockElement('canvas', { id: 'screen' });
  const doc = {
    activeElement: body,
    querySelector() { return null; },
  };

  assert.strictEqual(A11y.shouldCaptureGameKey({ target: body }, doc), true, 'captures on body');
  assert.strictEqual(A11y.shouldCaptureGameKey({ target: canvas }, doc), true, 'captures on canvas');

  for (const tag of ['input', 'textarea', 'select', 'button', 'a']) {
    const el = makeMockElement(tag);
    assert.strictEqual(A11y.shouldCaptureGameKey({ target: el }, doc), false, `blocks when target is ${tag}`);
    const child = makeMockElement('span', { parentElement: el });
    assert.strictEqual(A11y.shouldCaptureGameKey({ target: child }, doc), false, `blocks when target is child of ${tag}`);
  }

  const editable = makeMockElement('div', { attrs: { contenteditable: 'true' } });
  assert.strictEqual(A11y.shouldCaptureGameKey({ target: editable }, doc), false, 'blocks on contenteditable="true"');

  const editableEmpty = makeMockElement('div', { attrs: { contenteditable: '' } });
  assert.strictEqual(A11y.shouldCaptureGameKey({ target: editableEmpty }, doc), false, 'blocks on contenteditable=""');

  const nonEditable = makeMockElement('div', { attrs: { contenteditable: 'false' } });
  assert.strictEqual(A11y.shouldCaptureGameKey({ target: nonEditable }, doc), true, 'allows on contenteditable="false"');

  const roleBtn = makeMockElement('div', { attrs: { role: 'button' } });
  assert.strictEqual(A11y.shouldCaptureGameKey({ target: roleBtn }, doc), false, 'blocks on role="button"');

  // activeElement check even when event.target is body
  doc.activeElement = makeMockElement('button');
  assert.strictEqual(A11y.shouldCaptureGameKey({ target: body }, doc), false, 'blocks when activeElement is button');
  doc.activeElement = makeMockElement('textarea');
  assert.strictEqual(A11y.shouldCaptureGameKey({ target: body }, doc), false, 'blocks when activeElement is textarea');
  doc.activeElement = body;

  // Visible dialog check
  const openDialog = makeMockElement('div', { attrs: { role: 'dialog' } });
  const docWithOpenModal = {
    activeElement: body,
    querySelector(sel) { return sel === '[role="dialog"]:not(.hidden)' ? openDialog : null; },
  };
  assert.strictEqual(A11y.shouldCaptureGameKey({ target: body }, docWithOpenModal), false, 'blocks when visible dialog is open');

  openDialog.classList.add('hidden');
  assert.strictEqual(A11y.shouldCaptureGameKey({ target: body }, docWithOpenModal), true, 'allows when dialog has .hidden');
}

// ---------------------------------------------------------------------------
// 2. bindAccessibleControl
// ---------------------------------------------------------------------------
{
  const btn = makeMockElement('button');
  let presses = 0;
  let releases = 0;
  const ctrl = A11y.bindAccessibleControl(btn, {
    onPress() { presses++; },
    onRelease() { releases++; },
  });

  // Pointer press + release
  const pd = btn.emit('pointerdown', { pointerId: 3, pointerType: 'touch' });
  assert.strictEqual(pd.defaultPrevented, true, 'pointerdown calls preventDefault');
  assert.deepStrictEqual(btn.capturedPointers, [3], 'pointerdown captures pointer');
  assert.strictEqual(presses, 1);
  assert.strictEqual(releases, 0);

  btn.emit('pointerup', { pointerId: 3 });
  assert.strictEqual(releases, 1, 'pointerup triggers onRelease');

  // pointercancel and lostpointercapture
  btn.emit('pointerdown', { pointerId: 4, pointerType: 'touch' });
  assert.strictEqual(presses, 2);
  btn.emit('pointercancel', { pointerId: 4 });
  assert.strictEqual(releases, 2, 'pointercancel triggers onRelease');

  btn.emit('pointerdown', { pointerId: 5, pointerType: 'touch' });
  assert.strictEqual(presses, 3);
  btn.emit('lostpointercapture', { pointerId: 5 });
  assert.strictEqual(releases, 3, 'lostpointercapture triggers onRelease');

  // Space & Enter keyboard hold + repeat suppression + keyup release
  const kdSpace = btn.emit('keydown', { key: ' ', code: 'Space', repeat: false });
  assert.strictEqual(kdSpace.defaultPrevented, true, 'Space keydown calls preventDefault');
  assert.strictEqual(presses, 4);
  btn.emit('keydown', { key: ' ', code: 'Space', repeat: true });
  assert.strictEqual(presses, 4, 'Space key repeat does not double-press');
  btn.emit('keyup', { key: ' ', code: 'Space' });
  assert.strictEqual(releases, 4, 'Space keyup releases');

  const kdEnter = btn.emit('keydown', { key: 'Enter', code: 'Enter', repeat: false });
  assert.strictEqual(kdEnter.defaultPrevented, true, 'Enter keydown calls preventDefault');
  assert.strictEqual(presses, 5);
  btn.emit('blur', {});
  assert.strictEqual(releases, 5, 'blur releases held keyboard control without stuck state');

  // Non-activation key ignored
  const kdTab = btn.emit('keydown', { key: 'Tab', code: 'Tab' });
  assert.strictEqual(kdTab.defaultPrevented, undefined, 'Tab is not intercepted by bindAccessibleControl');
  assert.strictEqual(presses, 5);

  ctrl.destroy();
}

// ---------------------------------------------------------------------------
// 3. createModalController (inert support + aria-hidden fallback)
// ---------------------------------------------------------------------------
function testModalController(supportsInert) {
  const docListeners = new Map();
  const doc = {
    activeElement: null,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    emit(type, event) {
      const ev = Object.assign({ type, preventDefault() { ev.defaultPrevented = true; }, stopPropagation() { ev.propagationStopped = true; } }, event || {});
      for (const fn of (docListeners.get(type) || []).slice()) fn(ev);
      return ev;
    },
    querySelector(sel) {
      if (sel === '#game-container') return bg;
      return null;
    },
  };

  const bg = makeMockElement('main', { id: 'game-container', supportsInert, doc });
  const trigger = makeMockElement('button', { id: 'btn-import', doc });
  trigger.focus();

  const textarea = makeMockElement('textarea', { id: 'import-textarea', doc });
  const confirmBtn = makeMockElement('button', { id: 'btn-import-confirm', doc });
  const cancelBtn = makeMockElement('button', { id: 'btn-close-import-modal', doc });
  const focusables = [textarea, confirmBtn, cancelBtn];

  const modal = makeMockElement('div', {
    id: 'import-modal',
    classes: ['modal', 'hidden'],
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'import-title' },
    doc,
  });
  modal.querySelectorAll = () => focusables;
  modal.contains = el => el === modal || focusables.includes(el);

  const controller = A11y.createModalController(modal, { document: doc, inertSelector: '#game-container' });

  // Open moves focus to first focusable element, preserves aria-labelledby, marks background inert/aria-hidden
  controller.open(trigger);
  assert.strictEqual(controller.isOpen(), true);
  assert.strictEqual(modal.classList.contains('hidden'), false, 'modal visible after open');
  assert.strictEqual(modal.getAttribute('aria-labelledby'), 'import-title', 'preserves aria-labelledby');
  assert.strictEqual(doc.activeElement, textarea, 'moves focus to first focusable element');
  if (supportsInert) {
    assert.strictEqual(bg.inert, true, 'marks #game-container inert when supported');
  } else {
    assert.strictEqual(bg.getAttribute('aria-hidden'), 'true', 'falls back to aria-hidden="true" when inert unsupported');
  }

  // Shift+Tab from first element wraps to last
  const shiftTab = doc.emit('keydown', { key: 'Tab', shiftKey: true });
  assert.strictEqual(shiftTab.defaultPrevented, true, 'Shift+Tab on first focusable prevented');
  assert.strictEqual(doc.activeElement, cancelBtn, 'Shift+Tab wraps focus to last focusable');

  // Tab from last element wraps to first
  const tab = doc.emit('keydown', { key: 'Tab', shiftKey: false });
  assert.strictEqual(tab.defaultPrevented, true, 'Tab on last focusable prevented');
  assert.strictEqual(doc.activeElement, textarea, 'Tab wraps focus to first focusable');

  // Escape closes and restores focus to trigger
  const esc = doc.emit('keydown', { key: 'Escape' });
  assert.strictEqual(esc.defaultPrevented, true, 'Escape prevented');
  assert.strictEqual(controller.isOpen(), false);
  assert.strictEqual(modal.classList.contains('hidden'), true, 'modal hidden after Escape');
  assert.strictEqual(doc.activeElement, trigger, 'focus restored to triggering button');
  if (supportsInert) {
    assert.strictEqual(bg.inert, false, 'clears inert on close');
  } else {
    assert.strictEqual(bg.getAttribute('aria-hidden'), null, 'removes aria-hidden fallback on close');
  }

  // Reopen and close via backdrop click (clicking inside modal content does not close)
  controller.open(trigger);
  modal.emit('click', { target: textarea });
  assert.strictEqual(controller.isOpen(), true, 'click inside modal content does not close');
  modal.emit('click', { target: modal });
  assert.strictEqual(controller.isOpen(), false, 'backdrop click closes modal');
  assert.strictEqual(doc.activeElement, trigger, 'focus restored after backdrop click');
}

testModalController(true);
testModalController(false);

// ---------------------------------------------------------------------------
// 4. HTML markup & CSS regression checks across all entry points
// ---------------------------------------------------------------------------
for (const rel of ['index.html', 'copper/index.html']) {
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert(html.includes('a11y-controls.js'), `${rel} loads a11y-controls.js`);
  assert(
    html.indexOf('a11y-controls.js') < html.indexOf('core/input.js'),
    `${rel} loads a11y-controls.js before core/input.js`
  );
  for (const [btn, label] of [['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right']]) {
    const re = new RegExp(`<button[^>]*type="button"[^>]*data-btn="${btn}"[^>]*aria-label="${label}"`);
    assert(re.test(html), `${rel} has focusable native <button> for #dpad ${btn}`);
  }
  assert(html.includes('min-width: 88px'), `${rel} sets #pad .pill min-width: 88px`);
  assert(html.includes('min-height: 36px'), `${rel} sets #pad .pill min-height: 36px`);
  assert(!html.includes('-18deg'), `${rel} does not rotate #pad .pill buttons`);
  assert(html.includes(':focus-visible'), `${rel} defines high-contrast :focus-visible outlines`);
}

{
  const gtHtml = fs.readFileSync(path.join(ROOT, 'grand-transit.html'), 'utf8');
  assert(gtHtml.includes('js/shared/a11y-controls.js'), 'grand-transit.html loads shared a11y-controls.js');
  assert(
    gtHtml.indexOf('js/shared/a11y-controls.js') < gtHtml.indexOf('js/input.js'),
    'grand-transit.html loads a11y-controls.js before js/input.js'
  );
}

{
  const rjHtml = fs.readFileSync(path.join(ROOT, 'runaway.html'), 'utf8');
  assert(rjHtml.includes('js/shared/a11y-controls.js'), 'runaway.html loads shared a11y-controls.js');
  assert(
    rjHtml.indexOf('js/shared/a11y-controls.js') < rjHtml.indexOf('js/dispatch/main.js'),
    'runaway.html loads a11y-controls.js before js/dispatch/main.js'
  );
}

// ---------------------------------------------------------------------------
// 5. Copper CD.input keyboard guard & accessible on-screen buttons
// ---------------------------------------------------------------------------
{
  const h = H.load();
  const winListeners = new Map();
  const docListeners = new Map();

  const btnUp = makeMockElement('button', { dataset: { btn: 'up' }, classes: ['dpad-btn'] });
  const btnA = makeMockElement('button', { dataset: { btn: 'a' }, classes: ['btn', 'ab'] });
  const dpad = makeMockElement('div', { id: 'dpad' });
  dpad.contains = el => el === dpad || el === btnUp;
  dpad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 120 });
  btnUp.closest = sel => (sel.includes('#dpad') ? dpad : sel.includes('[data-btn]') ? btnUp : null);
  btnA.closest = sel => (sel.includes('[data-btn]') ? btnA : null);

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: makeMockElement('body'),
    documentElement: { classList: makeClassList(['touch']) },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    emit(type, ev) {
      for (const fn of (docListeners.get(type) || [])) fn(ev);
    },
    getElementById(id) { return id === 'dpad' ? dpad : null; },
    querySelector(sel) { return null; },
    querySelectorAll(sel) { return sel === '[data-btn]' ? [btnUp, btnA] : []; },
  };
  h.ctx.document = doc;
  h.ctx.addEventListener = (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  };
  doc.defaultView = h.ctx;

  h.CD.input.bindKeyboard(h.ctx);
  h.CD.input.bindTouch(doc, h.ctx);

  // Global keydown yields when focus is on a button
  const focusedBtn = makeMockElement('button');
  let prevented = false;
  for (const fn of winListeners.get('keydown')) {
    fn({ code: 'Space', key: ' ', target: focusedBtn, preventDefault() { prevented = true; } });
  }
  h.CD.input.update();
  assert.strictEqual(prevented, false, 'Copper bindKeyboard does not preventDefault on focused button');
  assert.strictEqual(h.CD.input.held.a, false, 'Copper bindKeyboard does not trigger game A on focused button');

  // Focused #dpad directional button activates on Space and releases cleanly on blur
  btnUp.emit('keydown', { code: 'Space', key: ' ', repeat: false });
  h.CD.input.update();
  assert.strictEqual(h.CD.input.held.up, true, 'Copper #dpad up button activates via Space keydown');
  assert.strictEqual(dpad.classList.contains('up'), true, '#dpad reflects active up highlight');

  btnUp.emit('blur', {});
  h.CD.input.update();
  assert.strictEqual(h.CD.input.held.up, false, 'Copper #dpad up button releases cleanly on blur');
  assert.strictEqual(dpad.classList.contains('up'), false, '#dpad clears up highlight on blur');

  // Pointer thumb-slide starting on #dpad up button and sliding to right
  btnUp.emit('pointerdown', { pointerId: 9, pointerType: 'touch', clientX: 60, clientY: 10 });
  h.CD.input.update();
  assert.strictEqual(h.CD.input.held.up, true, 'pointerdown on #dpad up button holds up');
  doc.emit('pointermove', { pointerId: 9, clientX: 110, clientY: 60 });
  h.CD.input.update();
  assert.strictEqual(h.CD.input.held.up, false, 'thumb-slide off up releases up');
  assert.strictEqual(h.CD.input.held.right, true, 'thumb-slide onto right holds right');
  doc.emit('pointerup', { pointerId: 9 });
  h.CD.input.update();
  assert.strictEqual(h.CD.input.held.right, false, 'pointerup releases thumb-slide');

  // Tab keydown on document body must not hide #pad in touch mode
  h.CD.main.bindInputMode();
  assert.strictEqual(doc.documentElement.classList.contains('touch'), true, 'touch mode active before Tab');
  for (const fn of winListeners.get('keydown')) {
    fn({ code: 'Tab', key: 'Tab', target: doc.activeElement, preventDefault() {} });
  }
  assert.strictEqual(doc.documentElement.classList.contains('touch'), true, 'Tab keydown keeps touch mode active');
}

// ---------------------------------------------------------------------------
// 6. Grand Transit InputHandler keyboard guard
// ---------------------------------------------------------------------------
{
  const listeners = new Map();
  const body = makeMockElement('body');
  const textarea = makeMockElement('textarea');
  const mockDoc = {
    activeElement: textarea,
    querySelector() { return null; },
  };
  const mockWin = {
    ConductedA11y: A11y,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };
  const ctx = { window: mockWin, document: mockDoc, module: { exports: {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/input.js'), 'utf8'), ctx);
  const GTInput = ctx.module.exports;
  const input = new GTInput();

  // While textarea is focused, ArrowUp / Space / Enter are not intercepted
  let prevented = false;
  for (const fn of listeners.get('keydown')) {
    fn({ key: ' ', target: textarea, preventDefault() { prevented = true; } });
  }
  assert.strictEqual(prevented, false, 'Grand Transit InputHandler does not preventDefault when textarea is focused');
  assert.strictEqual(input.isKeyDown(' '), false, 'Grand Transit InputHandler ignores keys in textarea');

  // When body is focused, Space is captured
  mockDoc.activeElement = body;
  prevented = false;
  for (const fn of listeners.get('keydown')) {
    fn({ key: ' ', target: body, preventDefault() { prevented = true; } });
  }
  assert.strictEqual(prevented, true, 'Grand Transit InputHandler captures Space when body is focused');
  assert.strictEqual(input.isKeyDown(' '), true, 'Grand Transit InputHandler records Space when body is focused');
}

console.log('a11y-controls.test: ok');
