// Unit and integration tests for js/shared/a11y-controls.js, Copper's
// focus-guarded keyboard/pad input bindings, and index.html / copper/index.html
// accessible controller markup (WCAG 2.2 SC 2.1.1, 2.4.3, 2.5.8, 4.1.2).
//
// Uses indexOf-based HTML tag scanning (no HTML tag regexes).
// Run with: node tests/a11y-controls.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const A11y = require(path.join(ROOT, 'js', 'shared', 'a11y-controls.js'));
const H = require(path.join(ROOT, 'copper', 'tests', 'harness.js'));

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

function makeEmitter() {
  const map = new Map();
  return {
    addEventListener(type, fn) {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = map.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    emit(type, event) {
      const list = (map.get(type) || []).slice();
      for (const fn of list) fn(event || {});
    },
    listenerCount(type) {
      return (map.get(type) || []).length;
    },
  };
}

function makeMockEl(opts) {
  opts = opts || {};
  const emitter = makeEmitter();
  const attrs = Object.assign({}, opts.attrs || {});
  const captured = [];
  const el = {
    id: opts.id || '',
    tagName: (opts.tagName || 'DIV').toUpperCase(),
    dataset: Object.assign({}, opts.dataset || {}),
    classList: makeClassList(opts.classes || []),
    isContentEditable: !!opts.isContentEditable,
    hidden: !!opts.hidden,
    disabled: !!opts.disabled,
    parentNode: opts.parentNode || null,
    ownerDocument: opts.ownerDocument || null,
    focusedCount: 0,
    capturedPointers: captured,
    addEventListener: emitter.addEventListener,
    removeEventListener: emitter.removeEventListener,
    emit: emitter.emit,
    listenerCount: emitter.listenerCount,
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
    setAttribute(name, val) { attrs[name] = String(val); },
    removeAttribute(name) { delete attrs[name]; },
    setPointerCapture(id) { captured.push(id); },
    focus() {
      el.focusedCount++;
      if (el.ownerDocument) el.ownerDocument.activeElement = el;
    },
    closest(sel) {
      if (typeof opts.closest === 'function') return opts.closest(sel, el);
      return null;
    },
    getBoundingClientRect() {
      return opts.rect || { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 };
    },
  };
  if (opts.hasInertProp) {
    el.inert = !!opts.inert;
  }
  return el;
}

// =========================================================================
// 1. shouldCaptureGameKey
// =========================================================================
{
  const doc = {
    activeElement: makeMockEl({ tagName: 'BODY' }),
    querySelector() { return null; },
  };

  for (const tag of ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A']) {
    const target = makeMockEl({ tagName: tag, ownerDocument: doc });
    assert.equal(A11y.shouldCaptureGameKey({ target }, doc), false, tag + ' target must not capture game keys');
  }

  // contenteditable
  assert.equal(
    A11y.shouldCaptureGameKey({ target: makeMockEl({ tagName: 'DIV', isContentEditable: true, ownerDocument: doc }) }, doc),
    false,
    'isContentEditable element must not capture game keys'
  );
  assert.equal(
    A11y.shouldCaptureGameKey({ target: makeMockEl({ tagName: 'DIV', attrs: { contenteditable: '' }, ownerDocument: doc }) }, doc),
    false,
    'contenteditable="" attribute must not capture game keys'
  );
  assert.equal(
    A11y.shouldCaptureGameKey({ target: makeMockEl({ tagName: 'DIV', attrs: { contenteditable: 'false' }, ownerDocument: doc }) }, doc),
    true,
    'contenteditable="false" should allow game key capture'
  );

  // role="button"
  assert.equal(
    A11y.shouldCaptureGameKey({ target: makeMockEl({ tagName: 'SPAN', attrs: { role: 'button' }, ownerDocument: doc }) }, doc),
    false,
    'role="button" must not capture game keys'
  );

  // nested child inside button via closest()
  const nestedSpan = makeMockEl({
    tagName: 'SPAN',
    ownerDocument: doc,
    closest(sel) { return sel.includes('button') ? { tagName: 'BUTTON' } : null; },
  });
  assert.equal(A11y.shouldCaptureGameKey({ target: nestedSpan }, doc), false, 'child of button must not capture game keys');

  // activeElement is interactive even if event.target is body
  const activeDoc = {
    activeElement: makeMockEl({ tagName: 'BUTTON' }),
    querySelector() { return null; },
  };
  assert.equal(
    A11y.shouldCaptureGameKey({ target: makeMockEl({ tagName: 'BODY', ownerDocument: activeDoc }) }, activeDoc),
    false,
    'interactive document.activeElement must block game key capture'
  );

  // open dialog in document blocks capture
  const dialogDoc = {
    activeElement: makeMockEl({ tagName: 'BODY' }),
    querySelector(sel) { return sel.includes('[role="dialog"]:not(.hidden)') ? { id: 'token-modal' } : null; },
  };
  assert.equal(
    A11y.shouldCaptureGameKey({ target: makeMockEl({ tagName: 'CANVAS', ownerDocument: dialogDoc }) }, dialogDoc),
    false,
    'visible open dialog must block game key capture'
  );

  // non-interactive canvas/body with no dialog captures game keys
  assert.equal(
    A11y.shouldCaptureGameKey({ target: makeMockEl({ tagName: 'CANVAS', ownerDocument: doc }) }, doc),
    true,
    'canvas target with no open dialog should capture game keys'
  );

  // defensive guards for null event, missing doc, throwing closest
  assert.equal(A11y.shouldCaptureGameKey(null, null), true, 'null event and doc must not throw');
  const throwingTarget = {
    tagName: 'DIV',
    closest() { throw new Error('selector boom'); },
    getAttribute() { throw new Error('attr boom'); },
  };
  assert.equal(A11y.shouldCaptureGameKey({ target: throwingTarget }, doc), true, 'throwing DOM helpers must be guarded');
}

// =========================================================================
// 2. bindAccessibleControl
// =========================================================================
{
  // Null element guard
  const noop = A11y.bindAccessibleControl(null, { onPress() {} });
  assert.equal(typeof noop, 'function', 'null element returns no-op unbind function');
  noop();

  const btn = makeMockEl({ tagName: 'BUTTON' });
  const events = [];
  const unbind = A11y.bindAccessibleControl(btn, {
    onPress(e, meta) { events.push(['press', meta.source]); },
    onRelease(e, meta) { events.push(['release', meta.source]); },
  });

  // Pointer press & release
  let prevented = false;
  btn.emit('pointerdown', { pointerId: 1, pointerType: 'touch', preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'pointerdown calls preventDefault');
  assert.deepEqual(btn.capturedPointers, [1], 'pointerdown captures pointerId');
  assert.deepEqual(events, [['press', 'pointer']]);

  btn.emit('pointerup', { pointerId: 1, type: 'pointerup' });
  assert.deepEqual(events, [['press', 'pointer'], ['release', 'pointer']]);

  // Pointer cancel & lostpointercapture release
  events.length = 0;
  btn.emit('pointerdown', { pointerId: 2, pointerType: 'touch', preventDefault() {} });
  btn.emit('pointercancel', { pointerId: 2, type: 'pointercancel' });
  assert.deepEqual(events, [['press', 'pointer'], ['release', 'pointer']]);

  events.length = 0;
  btn.emit('pointerdown', { pointerId: 3, pointerType: 'touch', preventDefault() {} });
  btn.emit('lostpointercapture', { pointerId: 3, type: 'lostpointercapture' });
  assert.deepEqual(events, [['press', 'pointer'], ['release', 'pointer']]);

  // Secondary mouse button ignored
  events.length = 0;
  btn.emit('pointerdown', { pointerId: 4, pointerType: 'mouse', button: 2, preventDefault() {} });
  assert.deepEqual(events, [], 'right-click mouse button must be ignored');

  // Keyboard Enter and Space with repeat suppression
  events.length = 0;
  let keyPrev = false;
  btn.emit('keydown', { key: 'Enter', code: 'Enter', repeat: false, preventDefault() { keyPrev = true; } });
  assert.equal(keyPrev, true, 'Enter keydown calls preventDefault');
  btn.emit('keydown', { key: 'Enter', code: 'Enter', repeat: true, preventDefault() {} });
  assert.deepEqual(events, [['press', 'keyboard']], 'key repeat must not fire duplicate onPress');
  btn.emit('keyup', { key: 'Enter', code: 'Enter', preventDefault() {} });
  assert.deepEqual(events, [['press', 'keyboard'], ['release', 'keyboard']]);

  events.length = 0;
  btn.emit('keydown', { key: ' ', code: 'Space', repeat: false, preventDefault() {} });
  assert.deepEqual(events, [['press', 'keyboard']]);
  // Blur releases held keyboard input so it never sticks
  btn.emit('blur', {});
  assert.deepEqual(events, [['press', 'keyboard'], ['release', 'blur']]);

  // Simultaneous pointer + keyboard: release only fires once both are released
  events.length = 0;
  btn.emit('pointerdown', { pointerId: 7, pointerType: 'touch', preventDefault() {} });
  btn.emit('keydown', { key: ' ', code: 'Space', repeat: false, preventDefault() {} });
  assert.deepEqual(events, [['press', 'pointer']], 'already-active control does not fire duplicate onPress');
  btn.emit('pointerup', { pointerId: 7, type: 'pointerup' });
  assert.deepEqual(events, [['press', 'pointer']], 'releasing pointer while key is held keeps control pressed');
  btn.emit('keyup', { key: ' ', code: 'Space', preventDefault() {} });
  assert.deepEqual(events, [['press', 'pointer'], ['release', 'keyboard']]);

  // Unbind removes all listeners
  unbind();
  events.length = 0;
  btn.emit('pointerdown', { pointerId: 9, pointerType: 'touch', preventDefault() {} });
  btn.emit('keydown', { key: 'Enter', code: 'Enter', preventDefault() {} });
  assert.deepEqual(events, [], 'unbind must stop all press/release callbacks');
}

// =========================================================================
// 3. createModalController
// =========================================================================
{
  // Null modal guard
  const nullCtrl = A11y.createModalController(null);
  assert.equal(nullCtrl.isOpen(), false);
  nullCtrl.open();
  nullCtrl.close();
  nullCtrl.destroy();

  // Helper to build a mock modal environment
  function makeModalEnv(opts) {
    const docEmitter = makeEmitter();
    const doc = {
      activeElement: null,
      addEventListener: docEmitter.addEventListener,
      removeEventListener: docEmitter.removeEventListener,
      emit: docEmitter.emit,
      listenerCount: docEmitter.listenerCount,
    };
    const trigger = makeMockEl({ id: 'btn-export', tagName: 'BUTTON', ownerDocument: doc });
    const bg = makeMockEl({ id: 'game-container', tagName: 'MAIN', ownerDocument: doc, hasInertProp: opts.hasInertProp });
    const first = makeMockEl({ id: 'token-textarea', tagName: 'TEXTAREA', ownerDocument: doc });
    const mid = makeMockEl({ id: 'btn-copy', tagName: 'BUTTON', ownerDocument: doc });
    const last = makeMockEl({ id: 'btn-close', tagName: 'BUTTON', ownerDocument: doc });
    const focusables = opts.empty ? [] : [first, mid, last];
    const modal = makeMockEl({ id: 'token-modal', tagName: 'DIV', classes: ['modal', 'hidden'], ownerDocument: doc });
    modal.querySelectorAll = () => focusables;
    doc.activeElement = trigger;
    return { doc, trigger, bg, modal, first, mid, last };
  }

  // Case A: Browser with native inert support
  {
    const env = makeModalEnv({ hasInertProp: true });
    let openCalls = 0, closeCalls = 0;
    const ctrl = A11y.createModalController(env.modal, {
      doc: env.doc,
      backgroundEl: env.bg,
      onOpen() { openCalls++; },
      onClose() { closeCalls++; },
    });

    ctrl.open(env.trigger);
    assert.equal(ctrl.isOpen(), true);
    assert.equal(env.modal.classList.contains('hidden'), false, 'open removes hidden class');
    assert.equal(env.doc.activeElement, env.first, 'open moves focus to first focusable element');
    assert.equal(env.bg.inert, true, 'open marks background inert');
    assert.equal(openCalls, 1);

    // Double open is a no-op
    ctrl.open(env.mid);
    assert.equal(openCalls, 1, 'double open must not re-run open');

    // Tab wrap: last -> first
    env.last.focus();
    let tabPrev = false;
    env.doc.emit('keydown', { key: 'Tab', shiftKey: false, preventDefault() { tabPrev = true; } });
    assert.equal(tabPrev, true, 'Tab on last focusable prevents default');
    assert.equal(env.doc.activeElement, env.first, 'Tab wraps focus from last to first');

    // Shift+Tab wrap: first -> last
    let shiftTabPrev = false;
    env.doc.emit('keydown', { key: 'Tab', shiftKey: true, preventDefault() { shiftTabPrev = true; } });
    assert.equal(shiftTabPrev, true, 'Shift+Tab on first focusable prevents default');
    assert.equal(env.doc.activeElement, env.last, 'Shift+Tab wraps focus from first to last');

    // Clicking inside modal does NOT close
    env.modal.emit('click', { target: env.mid });
    assert.equal(ctrl.isOpen(), true, 'clicking modal child must not close modal');

    // Escape closes and restores focus & inert
    let escPrev = false;
    env.doc.emit('keydown', { key: 'Escape', preventDefault() { escPrev = true; } });
    assert.equal(escPrev, true, 'Escape calls preventDefault');
    assert.equal(ctrl.isOpen(), false);
    assert.equal(env.modal.classList.contains('hidden'), true, 'close restores hidden class');
    assert.equal(env.bg.inert, false, 'close restores background inert state');
    assert.equal(env.doc.activeElement, env.trigger, 'close restores focus to trigger');
    assert.equal(closeCalls, 1);
    assert.equal(env.doc.listenerCount('keydown'), 0, 'close removes document keydown listener');
  }

  // Case B: Fallback to aria-hidden="true" when inert is unavailable + backdrop click close
  {
    const env = makeModalEnv({ hasInertProp: false });
    const ctrl = A11y.createModalController(env.modal, {
      doc: env.doc,
      backgroundEl: env.bg,
    });
    ctrl.open(env.trigger);
    assert.equal(env.bg.getAttribute('aria-hidden'), 'true', 'fallback sets aria-hidden="true" on background');

    // Backdrop click closes
    env.modal.emit('click', { target: env.modal });
    assert.equal(ctrl.isOpen(), false, 'backdrop click closes modal');
    assert.equal(env.bg.getAttribute('aria-hidden'), null, 'close removes fallback aria-hidden');
    assert.equal(env.doc.activeElement, env.trigger, 'backdrop close restores focus to trigger');
  }

  // Case C: Modal with no focusable children focuses modalEl with tabindex="-1"
  {
    const env = makeModalEnv({ hasInertProp: false, empty: true });
    const ctrl = A11y.createModalController(env.modal, { doc: env.doc });
    ctrl.open(env.trigger);
    assert.equal(env.modal.getAttribute('tabindex'), '-1', 'empty modal sets tabindex="-1"');
    assert.equal(env.doc.activeElement, env.modal, 'empty modal focuses container');
    ctrl.destroy();
    assert.equal(ctrl.isOpen(), false);
    assert.equal(env.doc.activeElement, env.trigger);
  }
}

// =========================================================================
// 4. Copper CD.input integration (bindKeyboard focus guard & #dpad / #pad)
// =========================================================================
{
  const h = H.load();
  const CD = h.CD;
  assert.ok(h.ctx.ConductedA11y, 'Copper harness loads window.ConductedA11y from copper/index.html');

  const winEmitter = makeEmitter();
  const docEmitter = makeEmitter();
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: { classList: makeClassList(['touch']) },
    addEventListener: docEmitter.addEventListener,
    removeEventListener: docEmitter.removeEventListener,
    querySelector() { return null; },
    getElementById(id) { return id === 'dpad' ? dpad : null; },
    querySelectorAll(sel) { return sel === '[data-btn]' ? allBtns : []; },
  };
  h.ctx.document = doc;
  h.ctx.navigator = {};

  const dpad = makeMockEl({
    id: 'dpad',
    tagName: 'DIV',
    ownerDocument: doc,
    rect: { left: 20, top: 200, width: 120, height: 120, right: 140, bottom: 320 },
    closest(sel) { return sel.includes('#dpad') || sel.includes('#pad') ? dpad : null; },
  });

  function makePadBtn(name, insideDpad) {
    const el = makeMockEl({
      tagName: 'BUTTON',
      dataset: { btn: name },
      parentNode: insideDpad ? dpad : null,
      ownerDocument: doc,
      closest(sel) {
        if (sel.includes('#dpad') && insideDpad) return dpad;
        if (sel.includes('[data-btn]') || sel.includes('#pad')) return el;
        return null;
      },
    });
    return el;
  }

  const btnUp = makePadBtn('up', true);
  const btnDown = makePadBtn('down', true);
  const btnLeft = makePadBtn('left', true);
  const btnRight = makePadBtn('right', true);
  const btnA = makePadBtn('a', false);
  const btnB = makePadBtn('b', false);
  const btnSelect = makePadBtn('select', false);
  const btnStart = makePadBtn('start', false);
  const allBtns = [btnUp, btnDown, btnLeft, btnRight, btnA, btnB, btnSelect, btnStart];

  CD.input.bindKeyboard(winEmitter);
  CD.input.bindTouch(doc, winEmitter);

  // 4a. bindKeyboard focus guard: Enter / Space / ArrowRight / KeyM on focused <button> must NOT preventDefault or trigger game input
  const muteBtn = makeMockEl({ id: 'mute-toggle', tagName: 'BUTTON', ownerDocument: doc });
  doc.activeElement = muteBtn;
  const initialMuted = CD.audio.muted;

  for (const ev of [
    { key: 'Enter', code: 'Enter' },
    { key: ' ', code: 'Space' },
    { key: 'ArrowRight', code: 'ArrowRight' },
    { key: 'm', code: 'KeyM' },
  ]) {
    let prevented = false;
    winEmitter.emit('keydown', Object.assign({}, ev, {
      target: muteBtn,
      repeat: false,
      preventDefault() { prevented = true; },
    }));
    CD.input.update();
    assert.equal(prevented, false, ev.code + ' on focused <button> must not call preventDefault');
  }
  assert.equal(CD.input.held.start, false, 'Enter on <button> must not trigger game start');
  assert.equal(CD.input.held.a, false, 'Space on <button> must not trigger game A');
  assert.equal(CD.input.held.right, false, 'ArrowRight on <button> must not trigger game right');
  assert.equal(CD.audio.muted, initialMuted, 'KeyM on <button> must not toggle mute');

  // Keyboard input on body DOES work
  const bodyEl = makeMockEl({ tagName: 'BODY', ownerDocument: doc });
  doc.activeElement = bodyEl;
  let bodyPrevented = false;
  winEmitter.emit('keydown', { key: 'ArrowRight', code: 'ArrowRight', target: bodyEl, preventDefault() { bodyPrevented = true; } });
  CD.input.update();
  assert.equal(bodyPrevented, true, 'ArrowRight on body calls preventDefault');
  assert.equal(CD.input.held.right, true, 'ArrowRight on body sets held.right');
  winEmitter.emit('keyup', { key: 'ArrowRight', code: 'ArrowRight', target: bodyEl });
  CD.input.update();
  assert.equal(CD.input.held.right, false, 'ArrowRight keyup releases held.right');

  // 4b. #dpad button keyboard activation (Space / Enter) + blur release
  let stopped = false;
  btnUp.emit('keydown', {
    key: ' ',
    code: 'Space',
    repeat: false,
    preventDefault() {},
    stopPropagation() { stopped = true; },
  });
  CD.input.update();
  assert.equal(stopped, true, 'keyboard activation on #pad button stops propagation so touch mode stays active');
  assert.equal(CD.input.held.up, true, 'Space on #dpad up button sets held.up');
  assert.equal(dpad.classList.contains('up'), true, '#dpad reflects active up highlight');
  assert.equal(btnUp.classList.contains('on'), true, 'up button gets .on class');

  btnUp.emit('blur', {});
  CD.input.update();
  assert.equal(CD.input.held.up, false, 'blur on #dpad up button releases held.up');
  assert.equal(dpad.classList.contains('up'), false, '#dpad clears up highlight on blur');

  // 4c. Pointer slide-to-steer starting on #dpad up button and sliding to right arm
  btnUp.emit('pointerdown', { pointerId: 101, pointerType: 'touch', clientX: 80, clientY: 215, preventDefault() {} });
  CD.input.update();
  assert.equal(CD.input.held.up, true, 'pointerdown on #dpad up button holds up');

  // Slide thumb to right arm of #dpad (center is 80,260; right arm is 130,260)
  docEmitter.emit('pointermove', { pointerId: 101, clientX: 130, clientY: 260 });
  CD.input.update();
  assert.equal(CD.input.held.up, false, 'sliding thumb right releases up');
  assert.equal(CD.input.held.right, true, 'sliding thumb right holds right');

  btnUp.emit('pointerup', { pointerId: 101, type: 'pointerup' });
  CD.input.update();
  assert.equal(CD.input.held.right, false, 'pointerup ends slide-to-steer');

  // 4d. Multi-touch simultaneous A + B presses
  btnA.emit('pointerdown', { pointerId: 201, pointerType: 'touch', preventDefault() {} });
  btnB.emit('pointerdown', { pointerId: 202, pointerType: 'touch', preventDefault() {} });
  CD.input.update();
  assert.equal(CD.input.held.a, true, 'multi-touch holds A');
  assert.equal(CD.input.held.b, true, 'multi-touch holds B');

  btnA.emit('pointerup', { pointerId: 201, type: 'pointerup' });
  CD.input.update();
  assert.equal(CD.input.held.a, false, 'releasing A clears held.a');
  assert.equal(CD.input.held.b, true, 'releasing A keeps B held');

  btnB.emit('pointerup', { pointerId: 202, type: 'pointerup' });
  CD.input.update();
  assert.equal(CD.input.held.b, false, 'releasing B clears held.b');
}

// =========================================================================
// 5. Static HTML & CSS markup verification (indexOf scanning, no HTML regex)
// =========================================================================
function readAttr(tag, attrName) {
  const lower = tag.toLowerCase();
  const needle = attrName.toLowerCase() + '=';
  let pos = 0;
  while ((pos = lower.indexOf(needle, pos)) !== -1) {
    const prev = pos > 0 ? lower[pos - 1] : '';
    if (prev === ' ' || prev === '\t' || prev === '\n' || prev === '\r') {
      const valStart = pos + needle.length;
      const quote = tag[valStart];
      if (quote === '"' || quote === "'") {
        const valEnd = tag.indexOf(quote, valStart + 1);
        if (valEnd !== -1) return tag.slice(valStart + 1, valEnd);
      }
    }
    pos += needle.length;
  }
  return null;
}

function extractOpeningTags(html, tagName) {
  const lower = html.toLowerCase();
  const open = '<' + tagName.toLowerCase();
  const tags = [];
  let pos = 0;
  while (pos < lower.length) {
    const start = lower.indexOf(open, pos);
    if (start === -1) break;
    const nextChar = lower[start + open.length];
    if (nextChar && nextChar !== ' ' && nextChar !== '\t' && nextChar !== '\n' && nextChar !== '\r' && nextChar !== '>') {
      pos = start + open.length;
      continue;
    }
    const end = lower.indexOf('>', start);
    if (end === -1) break;
    tags.push(html.slice(start, end + 1));
    pos = end + 1;
  }
  return tags;
}

function extractElementSlice(html, idAttr) {
  const marker = 'id="' + idAttr + '"';
  const idx = html.indexOf(marker);
  assert.notEqual(idx, -1, 'expected element with ' + marker);
  const openStart = html.lastIndexOf('<', idx);
  const closeEnd = html.indexOf('</div>', idx);
  assert.notEqual(closeEnd, -1, 'expected closing </div> for ' + idAttr);
  return html.slice(openStart, closeEnd + 6);
}

function extractCssRuleBlocks(css, selector) {
  const blocks = [];
  let pos = 0;
  while ((pos = css.indexOf(selector, pos)) !== -1) {
    const before = pos > 0 ? css[pos - 1] : '\n';
    const afterStart = pos + selector.length;
    let cursor = afterStart;
    while (cursor < css.length && /\s/.test(css[cursor])) cursor++;
    if ((before === '\n' || before === ' ' || before === '\t' || before === '}' || before === '\r') && css[cursor] === '{') {
      const close = css.indexOf('}', cursor);
      if (close !== -1) {
        blocks.push(css.slice(cursor + 1, close));
        pos = close + 1;
        continue;
      }
    }
    pos = afterStart;
  }
  return blocks;
}

const EXPECTED_DPAD_BUTTONS = [
  { btn: 'up', label: 'Move up' },
  { btn: 'down', label: 'Move down' },
  { btn: 'left', label: 'Move left' },
  { btn: 'right', label: 'Move right' },
];

for (const entry of [
  { file: 'index.html', a11yScript: 'js/shared/a11y-controls.js', inputScript: 'copper/src/core/input.js' },
  { file: 'copper/index.html', a11yScript: '../js/shared/a11y-controls.js', inputScript: 'src/core/input.js' },
]) {
  const html = fs.readFileSync(path.join(ROOT, entry.file), 'utf8');

  // Script order: a11y-controls.js loaded before input.js
  const scriptSrcs = extractOpeningTags(html, 'script').map(t => readAttr(t, 'src')).filter(Boolean);
  const a11yIdx = scriptSrcs.indexOf(entry.a11yScript);
  const inputIdx = scriptSrcs.indexOf(entry.inputScript);
  assert.notEqual(a11yIdx, -1, entry.file + ' must load ' + entry.a11yScript);
  assert.notEqual(inputIdx, -1, entry.file + ' must load ' + entry.inputScript);
  assert.ok(a11yIdx < inputIdx, entry.file + ' must load a11y-controls.js before input.js');

  // #dpad container and four native directional <button> elements
  const dpadSlice = extractElementSlice(html, 'dpad');
  const dpadOpenTag = extractOpeningTags(dpadSlice, 'div')[0];
  assert.equal(readAttr(dpadOpenTag, 'role'), 'group', entry.file + ' #dpad must have role="group"');
  assert.equal(readAttr(dpadOpenTag, 'aria-label'), 'Directional pad', entry.file + ' #dpad must have aria-label="Directional pad"');

  const dpadButtons = extractOpeningTags(dpadSlice, 'button');
  assert.equal(dpadButtons.length, 4, entry.file + ' #dpad must contain 4 native <button> elements');
  for (const spec of EXPECTED_DPAD_BUTTONS) {
    const match = dpadButtons.find(t => readAttr(t, 'data-btn') === spec.btn);
    assert.ok(match, entry.file + ' #dpad must contain button[data-btn="' + spec.btn + '"]');
    assert.equal(readAttr(match, 'type'), 'button', entry.file + ' dpad ' + spec.btn + ' must have type="button"');
    assert.equal(readAttr(match, 'aria-label'), spec.label, entry.file + ' dpad ' + spec.btn + ' must have aria-label="' + spec.label + '"');
  }

  // #pad .pill sizing: horizontal unrotated with min-width: 88px and min-height: 36px
  const pillBlocks = extractCssRuleBlocks(html, '#pad .pill');
  assert.ok(pillBlocks.length >= 1, entry.file + ' must define #pad .pill CSS rule');
  const pillCss = pillBlocks[0];
  assert.ok(pillCss.includes('min-width: 88px'), entry.file + ' #pad .pill must enforce min-width: 88px');
  assert.ok(pillCss.includes('min-height: 36px'), entry.file + ' #pad .pill must enforce min-height: 36px');
  assert.ok(!pillCss.includes('rotate('), entry.file + ' #pad .pill must be horizontal and unrotated');
}

console.log('a11y-controls.test: ok');
