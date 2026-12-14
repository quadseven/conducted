// Unit and integration tests for js/shared/a11y-controls.js, Copper's
// focus-guarded keyboard/pad input bindings, and index.html / copper/index.html
// accessible controller markup (indexOf scanning, no HTML tag regexes).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const A11y = require(path.join(ROOT, 'js', 'shared', 'a11y-controls.js'));
const H = require(path.join(ROOT, 'copper', 'tests', 'harness.js'));

function makeClassList(initial) {
  const s = new Set(initial || []);
  return {
    add: (...a) => a.forEach(n => s.add(n)),
    remove: (...a) => a.forEach(n => s.delete(n)),
    contains: n => s.has(n),
    toggle: (n, f) => { const on = f === undefined ? !s.has(n) : !!f; on ? s.add(n) : s.delete(n); return on; },
  };
}

function makeEmitter() {
  const m = new Map();
  return {
    addEventListener: (t, fn) => { if (!m.has(t)) m.set(t, []); m.get(t).push(fn); },
    removeEventListener: (t, fn) => { const l = m.get(t); const i = l ? l.indexOf(fn) : -1; if (i !== -1) l.splice(i, 1); },
    emit: (t, ev) => { for (const fn of (m.get(t) || []).slice()) fn(ev || {}); },
  };
}

function makeEl(o = {}) {
  const em = makeEmitter(), attrs = Object.assign({}, o.attrs), captured = [];
  return {
    id: o.id || '', tagName: (o.tagName || 'DIV').toUpperCase(),
    dataset: Object.assign({}, o.dataset), classList: makeClassList(o.classes),
    isContentEditable: !!o.isContentEditable, parentNode: o.parentNode || null,
    ownerDocument: o.ownerDocument || null, capturedPointers: captured,
    addEventListener: em.addEventListener, removeEventListener: em.removeEventListener, emit: em.emit,
    getAttribute: n => Object.prototype.hasOwnProperty.call(attrs, n) ? attrs[n] : null,
    setPointerCapture: id => captured.push(id),
    closest: sel => (typeof o.closest === 'function' ? o.closest(sel) : null),
    getBoundingClientRect: () => o.rect || { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 },
  };
}

// 1. shouldCaptureGameKey
{
  const doc = { activeElement: makeEl({ tagName: 'BODY' }), querySelector: () => null };
  for (const tag of ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A']) {
    assert.equal(A11y.shouldCaptureGameKey({ target: makeEl({ tagName: tag, ownerDocument: doc }) }, doc), false);
  }
  assert.equal(A11y.shouldCaptureGameKey({ target: makeEl({ isContentEditable: true, ownerDocument: doc }) }, doc), false);
  assert.equal(A11y.shouldCaptureGameKey({ target: makeEl({ attrs: { contenteditable: '' }, ownerDocument: doc }) }, doc), false);
  assert.equal(A11y.shouldCaptureGameKey({ target: makeEl({ attrs: { contenteditable: 'false' }, ownerDocument: doc }) }, doc), true);
  assert.equal(A11y.shouldCaptureGameKey({ target: makeEl({ tagName: 'SPAN', attrs: { role: 'button' }, ownerDocument: doc }) }, doc), false);
  assert.equal(A11y.shouldCaptureGameKey({
    target: makeEl({ tagName: 'SPAN', ownerDocument: doc, closest: sel => sel.includes('button') ? { tagName: 'BUTTON' } : null }),
  }, doc), false);

  const activeDoc = { activeElement: makeEl({ tagName: 'BUTTON' }), querySelector: () => null };
  assert.equal(A11y.shouldCaptureGameKey({ target: makeEl({ tagName: 'BODY', ownerDocument: activeDoc }) }, activeDoc), false);

  const dialogDoc = { activeElement: makeEl({ tagName: 'BODY' }), querySelector: sel => sel.includes('[role="dialog"]:not(.hidden)') ? { id: 'm' } : null };
  assert.equal(A11y.shouldCaptureGameKey({ target: makeEl({ tagName: 'CANVAS', ownerDocument: dialogDoc }) }, dialogDoc), false);
  assert.equal(A11y.shouldCaptureGameKey({ target: makeEl({ tagName: 'CANVAS', ownerDocument: doc }) }, doc), true);
  assert.equal(A11y.shouldCaptureGameKey(null, null), true);
  assert.equal(A11y.shouldCaptureGameKey({ target: { tagName: 'DIV', closest() { throw 1; }, getAttribute() { throw 1; } } }, doc), true);
}

// 2. bindAccessibleControl
{
  const noop = A11y.bindAccessibleControl(null, { onPress() {} });
  assert.equal(typeof noop, 'function');
  noop();

  const btn = makeEl({ tagName: 'BUTTON' }), log = [];
  const unbind = A11y.bindAccessibleControl(btn, {
    onPress: (_e, m) => log.push(['press', m.source]),
    onRelease: (_e, m) => log.push(['release', m.source]),
  });

  let prev = false;
  btn.emit('pointerdown', { pointerId: 1, pointerType: 'touch', preventDefault: () => { prev = true; } });
  assert.equal(prev, true);
  assert.deepEqual(btn.capturedPointers, [1]);
  btn.emit('pointerup', { pointerId: 1, type: 'pointerup' });
  assert.deepEqual(log, [['press', 'pointer'], ['release', 'pointer']]);

  for (const t of ['pointercancel', 'lostpointercapture']) {
    log.length = 0;
    btn.emit('pointerdown', { pointerId: 2, pointerType: 'touch', preventDefault() {} });
    btn.emit(t, { pointerId: 2, type: t });
    assert.deepEqual(log, [['press', 'pointer'], ['release', 'pointer']]);
  }
  log.length = 0;
  btn.emit('pointerdown', { pointerId: 3, pointerType: 'mouse', button: 2, preventDefault() {} });
  assert.deepEqual(log, []);

  // Keyboard Enter/Space, repeat suppression, blur release, and pointer+key overlap
  btn.emit('keydown', { key: 'Enter', code: 'Enter', repeat: false, preventDefault() {} });
  btn.emit('keydown', { key: 'Enter', code: 'Enter', repeat: true, preventDefault() {} });
  btn.emit('keyup', { key: 'Enter', code: 'Enter', preventDefault() {} });
  assert.deepEqual(log, [['press', 'keyboard'], ['release', 'keyboard']]);

  log.length = 0;
  btn.emit('keydown', { key: ' ', code: 'Space', repeat: false, preventDefault() {} });
  btn.emit('blur', {});
  assert.deepEqual(log, [['press', 'keyboard'], ['release', 'blur']]);

  log.length = 0;
  btn.emit('pointerdown', { pointerId: 7, pointerType: 'touch', preventDefault() {} });
  btn.emit('keydown', { key: ' ', code: 'Space', repeat: false, preventDefault() {} });
  btn.emit('pointerup', { pointerId: 7, type: 'pointerup' });
  assert.deepEqual(log, [['press', 'pointer']]);
  btn.emit('keyup', { key: ' ', code: 'Space', preventDefault() {} });
  assert.deepEqual(log, [['press', 'pointer'], ['release', 'keyboard']]);

  unbind();
  log.length = 0;
  btn.emit('pointerdown', { pointerId: 9, pointerType: 'touch', preventDefault() {} });
  btn.emit('keydown', { key: 'Enter', code: 'Enter', preventDefault() {} });
  assert.deepEqual(log, []);
}

// 3. Copper CD.input integration
{
  const h = H.load(), CD = h.CD;
  assert.ok(h.ctx.ConductedA11y);
  const winEm = makeEmitter(), docEm = makeEmitter();
  const doc = {
    hidden: false, visibilityState: 'visible', activeElement: null,
    documentElement: { classList: makeClassList(['touch']) },
    addEventListener: docEm.addEventListener, removeEventListener: docEm.removeEventListener,
    querySelector: () => null, getElementById: id => id === 'dpad' ? dpad : null,
    querySelectorAll: sel => sel === '[data-btn]' ? allBtns : [],
  };
  h.ctx.document = doc;
  h.ctx.navigator = {};

  const dpad = makeEl({
    id: 'dpad', ownerDocument: doc,
    rect: { left: 20, top: 200, width: 120, height: 120, right: 140, bottom: 320 },
    closest: sel => (sel.includes('#dpad') || sel.includes('#pad')) ? dpad : null,
  });
  const padBtn = (name, inDpad) => {
    const el = makeEl({
      tagName: 'BUTTON', dataset: { btn: name }, parentNode: inDpad ? dpad : null, ownerDocument: doc,
      closest: sel => (sel.includes('#dpad') && inDpad) ? dpad : ((sel.includes('[data-btn]') || sel.includes('#pad')) ? el : null),
    });
    return el;
  };
  const [btnUp, btnDown, btnLeft, btnRight] = ['up', 'down', 'left', 'right'].map(n => padBtn(n, true));
  const [btnA, btnB, btnSelect, btnStart] = ['a', 'b', 'select', 'start'].map(n => padBtn(n, false));
  const allBtns = [btnUp, btnDown, btnLeft, btnRight, btnA, btnB, btnSelect, btnStart];

  CD.input.bindKeyboard(winEm);
  CD.input.bindTouch(doc, winEm);

  // Focused <button> is not captured; non-interactive <body> is captured
  const muteBtn = makeEl({ id: 'mute-toggle', tagName: 'BUTTON', ownerDocument: doc });
  doc.activeElement = muteBtn;
  const mutedBefore = CD.audio.muted;
  for (const [key, code] of [['Enter', 'Enter'], [' ', 'Space'], ['ArrowRight', 'ArrowRight'], ['m', 'KeyM']]) {
    let prev = false;
    winEm.emit('keydown', { key, code, target: muteBtn, preventDefault: () => { prev = true; } });
    CD.input.update();
    assert.equal(prev, false);
  }
  assert.equal(CD.input.held.start || CD.input.held.a || CD.input.held.right, false);
  assert.equal(CD.audio.muted, mutedBefore);

  const body = makeEl({ tagName: 'BODY', ownerDocument: doc });
  doc.activeElement = body;
  let bodyPrev = false;
  winEm.emit('keydown', { key: 'ArrowRight', code: 'ArrowRight', target: body, preventDefault: () => { bodyPrev = true; } });
  CD.input.update();
  assert.equal(bodyPrev && CD.input.held.right, true);
  winEm.emit('keyup', { key: 'ArrowRight', code: 'ArrowRight', target: body });
  CD.input.update();
  assert.equal(CD.input.held.right, false);

  // #dpad button keyboard Space + blur release
  let stopped = false;
  btnUp.emit('keydown', { key: ' ', code: 'Space', repeat: false, preventDefault() {}, stopPropagation: () => { stopped = true; } });
  CD.input.update();
  assert.equal(stopped && CD.input.held.up && dpad.classList.contains('up'), true);
  btnUp.emit('blur', {});
  CD.input.update();
  assert.equal(CD.input.held.up || dpad.classList.contains('up'), false);

  // #dpad pointer slide-to-steer (up -> right) & multi-touch A + B
  btnUp.emit('pointerdown', { pointerId: 101, pointerType: 'touch', clientX: 80, clientY: 215, preventDefault() {} });
  CD.input.update();
  assert.equal(CD.input.held.up, true);
  docEm.emit('pointermove', { pointerId: 101, clientX: 130, clientY: 260 });
  CD.input.update();
  assert.equal(!CD.input.held.up && CD.input.held.right, true);
  btnUp.emit('pointerup', { pointerId: 101, type: 'pointerup' });
  CD.input.update();
  assert.equal(CD.input.held.right, false);

  btnA.emit('pointerdown', { pointerId: 201, pointerType: 'touch', preventDefault() {} });
  btnB.emit('pointerdown', { pointerId: 202, pointerType: 'touch', preventDefault() {} });
  CD.input.update();
  assert.equal(CD.input.held.a && CD.input.held.b, true);
  btnA.emit('pointerup', { pointerId: 201, type: 'pointerup' });
  CD.input.update();
  assert.equal(!CD.input.held.a && CD.input.held.b, true);
  btnB.emit('pointerup', { pointerId: 202, type: 'pointerup' });
  CD.input.update();
  assert.equal(CD.input.held.b, false);
}

// 4. index.html & copper/index.html markup and parity verification (indexOf only)
function readAttr(tag, name) {
  const lower = tag.toLowerCase(), needle = name.toLowerCase() + '=';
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
  const lower = html.toLowerCase(), open = '<' + tagName.toLowerCase(), out = [];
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

for (const entry of [
  { file: 'index.html', a11y: 'js/shared/a11y-controls.js', input: 'copper/src/core/input.js' },
  { file: 'copper/index.html', a11y: '../js/shared/a11y-controls.js', input: 'src/core/input.js' },
]) {
  const html = fs.readFileSync(path.join(ROOT, entry.file), 'utf8');
  const srcs = extractTags(html, 'script').map(t => readAttr(t, 'src')).filter(Boolean);
  assert.ok(srcs.indexOf(entry.a11y) !== -1 && srcs.indexOf(entry.a11y) < srcs.indexOf(entry.input), entry.file);

  const idIdx = html.indexOf('id="dpad"');
  assert.notEqual(idIdx, -1);
  const dpadHtml = html.slice(html.lastIndexOf('<', idIdx), html.indexOf('</div>', idIdx) + 6);
  const dpadDiv = extractTags(dpadHtml, 'div')[0];
  assert.equal(readAttr(dpadDiv, 'role'), 'group');
  assert.equal(readAttr(dpadDiv, 'aria-label'), 'Directional pad');

  const dpadBtns = extractTags(dpadHtml, 'button');
  assert.equal(dpadBtns.length, 4);
  for (const [btn, label] of [['up', 'Move up'], ['down', 'Move down'], ['left', 'Move left'], ['right', 'Move right']]) {
    const match = dpadBtns.find(t => readAttr(t, 'data-btn') === btn);
    assert.ok(match && readAttr(match, 'type') === 'button' && readAttr(match, 'aria-label') === label);
  }

  const pillIdx = html.indexOf('#pad .pill {');
  assert.notEqual(pillIdx, -1);
  const pillCss = html.slice(pillIdx, html.indexOf('}', pillIdx));
  assert.ok(pillCss.includes('min-width: 88px') && pillCss.includes('min-height: 36px') && !pillCss.includes('rotate('));
}

console.log('a11y-controls.test: ok');
