// Unit and integration tests for createModalController (js/shared/a11y-controls.js),
// Grand Transit focus-guarded input (js/input.js), accessible mobile controls
// (js/mobile-controls.js), and grand-transit.html / styles.css markup (indexOf only).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const A11y = require(path.join(ROOT, 'js', 'shared', 'a11y-controls.js'));

function makeClassList(initial) {
  const s = new Set(initial || []);
  return { add: (...a) => a.forEach(n => s.add(n)), remove: (...a) => a.forEach(n => s.delete(n)), contains: n => s.has(n) };
}

function makeEmitter() {
  const m = new Map();
  return {
    addEventListener: (t, fn) => { if (!m.has(t)) m.set(t, []); m.get(t).push(fn); },
    removeEventListener: (t, fn) => { const l = m.get(t); const i = l ? l.indexOf(fn) : -1; if (i !== -1) l.splice(i, 1); },
    emit: (t, ev) => { for (const fn of (m.get(t) || []).slice()) fn(ev || {}); },
    listenerCount: t => (m.get(t) || []).length,
  };
}

function makeEl(o = {}) {
  const em = makeEmitter(), attrs = Object.assign({}, o.attrs);
  const el = {
    id: o.id || '', tagName: (o.tagName || 'DIV').toUpperCase(),
    classList: makeClassList(o.classes), style: Object.assign({}, o.style),
    disabled: !!o.disabled, hidden: !!o.hidden, isConnected: o.isConnected !== false,
    isContentEditable: !!o.isContentEditable, ownerDocument: o.ownerDocument || null, focusCount: 0,
    focus() { this.focusCount++; if (this.ownerDocument) this.ownerDocument.activeElement = this; },
    addEventListener: em.addEventListener, removeEventListener: em.removeEventListener,
    emit: em.emit, listenerCount: em.listenerCount,
    getAttribute: n => (Object.prototype.hasOwnProperty.call(attrs, n) ? attrs[n] : null),
    setAttribute: (n, v) => { attrs[n] = String(v); }, removeAttribute: n => { delete attrs[n]; },
    setPointerCapture: () => {},
    closest: sel => (typeof o.closest === 'function' ? o.closest(sel) : null),
    querySelectorAll: sel => (typeof o.querySelectorAll === 'function' ? o.querySelectorAll(sel) : []),
  };
  if (o.withInert) el.inert = Boolean(o.inert);
  return el;
}

// 1. createModalController
{
  const noop = A11y.createModalController(null);
  assert.equal(noop.isOpen(), false);
  noop.open(); noop.close(); noop.destroy();

  const docEm = makeEmitter();
  const doc = Object.assign({ activeElement: null }, docEm);
  const trigger = makeEl({ id: 'btn-export', tagName: 'BUTTON', ownerDocument: doc });
  const bgInert = makeEl({ id: 'game-container', ownerDocument: doc, withInert: true });
  const textarea = makeEl({ id: 'token-textarea', tagName: 'TEXTAREA', ownerDocument: doc });
  const copyBtn = makeEl({ id: 'btn-copy-token', tagName: 'BUTTON', ownerDocument: doc });
  const closeBtn = makeEl({ id: 'btn-close-modal', tagName: 'BUTTON', ownerDocument: doc });
  const hiddenBtn = makeEl({ id: 'hidden-btn', tagName: 'BUTTON', classes: ['hidden'], ownerDocument: doc });
  const modal = makeEl({ id: 'token-modal', classes: ['modal', 'hidden'], ownerDocument: doc, querySelectorAll: () => [textarea, copyBtn, closeBtn, hiddenBtn] });

  let closedCount = 0;
  const ctrl = A11y.createModalController(modal, { backgroundEl: bgInert, onClose: () => { closedCount++; }, document: doc });

  doc.activeElement = trigger;
  ctrl.open();
  assert.equal(ctrl.isOpen() && !modal.classList.contains('hidden') && bgInert.inert, true);
  assert.equal(doc.activeElement, textarea);

  // Tab wraps last -> first; Shift+Tab wraps first -> last
  doc.activeElement = closeBtn;
  let tabPrev = false, shiftPrev = false, escPrev = false;
  doc.emit('keydown', { key: 'Tab', shiftKey: false, preventDefault: () => { tabPrev = true; } });
  assert.equal(tabPrev && doc.activeElement === textarea, true);
  doc.emit('keydown', { key: 'Tab', shiftKey: true, preventDefault: () => { shiftPrev = true; } });
  assert.equal(shiftPrev && doc.activeElement === closeBtn, true);

  // Escape closes, restores inert + trigger focus, and removes listeners
  doc.emit('keydown', { key: 'Escape', preventDefault: () => { escPrev = true; } });
  assert.equal(escPrev && !ctrl.isOpen() && modal.classList.contains('hidden') && !bgInert.inert, true);
  assert.equal(closedCount, 1);
  assert.equal(doc.activeElement, trigger);
  assert.equal(doc.listenerCount('keydown') + modal.listenerCount('click'), 0);

  // Backdrop click closes; inner element click does not
  ctrl.open({ triggerEl: trigger });
  modal.emit('click', { target: copyBtn });
  assert.equal(ctrl.isOpen(), true);
  modal.emit('click', { target: modal });
  assert.equal(!ctrl.isOpen() && doc.activeElement === trigger, true);

  // aria-hidden fallback when 'inert' is absent + empty focusables fallback + disconnected trigger
  const bgNoInert = makeEl({ id: 'game-container', ownerDocument: doc });
  const emptyModal = makeEl({ id: 'empty-modal', classes: ['modal', 'hidden'], ownerDocument: doc });
  const goneTrigger = makeEl({ id: 'gone', tagName: 'BUTTON', isConnected: false, ownerDocument: doc });
  const fbCtrl = A11y.createModalController(emptyModal, { backgroundEl: bgNoInert, triggerEl: goneTrigger, document: doc });
  fbCtrl.open();
  assert.equal(bgNoInert.getAttribute('aria-hidden'), 'true');
  assert.equal(emptyModal.getAttribute('tabindex'), '-1');
  assert.equal(doc.activeElement, emptyModal);
  fbCtrl.close();
  assert.equal(bgNoInert.getAttribute('aria-hidden'), null);
  assert.equal(goneTrigger.focusCount, 0);
}

// 2. Grand Transit js/input.js focus guard
{
  const inputSrc = fs.readFileSync(path.join(ROOT, 'js', 'input.js'), 'utf8');
  const winEm = makeEmitter();
  let openDialog = null;
  const doc = { activeElement: null, querySelector: sel => (sel.includes('[role="dialog"]:not(.hidden)') ? openDialog : null) };
  const ctx = { window: { addEventListener: winEm.addEventListener, ConductedA11y: A11y }, document: doc, module: { exports: {} } };
  vm.runInNewContext(inputSrc, ctx);
  const input = new ctx.module.exports();

  for (const tag of ['BUTTON', 'A', 'TEXTAREA']) {
    const el = makeEl({ tagName: tag, ownerDocument: doc });
    doc.activeElement = el;
    for (const key of ['ArrowUp', ' ', 'Enter']) {
      let prev = false;
      winEm.emit('keydown', { key, target: el, preventDefault: () => { prev = true; } });
      assert.equal(prev || input.isKeyDown(key), false, `must not capture ${key} on ${tag}`);
    }
  }

  const canvas = makeEl({ tagName: 'CANVAS', ownerDocument: doc });
  doc.activeElement = canvas;
  openDialog = { id: 'import-modal' };
  let dlgPrev = false;
  winEm.emit('keydown', { key: 'ArrowRight', target: canvas, preventDefault: () => { dlgPrev = true; } });
  assert.equal(dlgPrev || input.isKeyDown('ArrowRight'), false);

  openDialog = null;
  let canvasPrev = false;
  winEm.emit('keydown', { key: 'ArrowRight', target: canvas, preventDefault: () => { canvasPrev = true; } });
  assert.equal(canvasPrev && input.isKeyDown('ArrowRight') && input.isKeyJustPressed('ArrowRight'), true);
  winEm.emit('keyup', { key: 'ArrowRight', target: canvas });
  assert.equal(input.isKeyDown('ArrowRight'), false);

  // Inline fallback when ConductedA11y is absent
  ctx.window.ConductedA11y = null;
  const btn = makeEl({ tagName: 'BUTTON', ownerDocument: doc });
  doc.activeElement = btn;
  let fbPrev = false;
  winEm.emit('keydown', { key: 'Enter', target: btn, preventDefault: () => { fbPrev = true; } });
  assert.equal(fbPrev || input.isKeyDown('Enter'), false);
}

// 3. js/mobile-controls.js keyboard + pointer activation and release
{
  const inputSrc = fs.readFileSync(path.join(ROOT, 'js', 'input.js'), 'utf8');
  const mobileSrc = fs.readFileSync(path.join(ROOT, 'js', 'mobile-controls.js'), 'utf8');
  const buttons = {
    'mobile-controls': makeEl({ id: 'mobile-controls' }),
    'btn-up': makeEl({ id: 'btn-up', tagName: 'BUTTON', attrs: { 'data-key': 'up' } }),
    'btn-a': makeEl({ id: 'btn-a', tagName: 'BUTTON', attrs: { 'data-key': 'a' } }),
    'btn-menu': makeEl({ id: 'btn-menu', tagName: 'BUTTON', attrs: { 'data-key': 'start' } }),
  };
  const ctx = {
    window: { innerWidth: 390, addEventListener: () => {}, ConductedA11y: A11y },
    navigator: { userAgent: 'Mozilla/5.0 (iPhone)', vibrate: () => {} },
    document: { getElementById: id => buttons[id] || null },
    module: { exports: {} },
  };
  vm.runInNewContext(inputSrc, ctx);
  const input = new ctx.module.exports();
  ctx.module = { exports: {} };
  vm.runInNewContext(mobileSrc, ctx);
  const mobile = new ctx.module.exports(input);

  let stopped = false;
  buttons['btn-a'].emit('keydown', { key: ' ', code: 'Space', repeat: false, preventDefault() {}, stopPropagation: () => { stopped = true; } });
  assert.equal(stopped && buttons['btn-a'].classList.contains('active') && input.isVirtualKeyDown('a') && input.isVirtualKeyJustPressed('a'), true);
  buttons['btn-a'].emit('keyup', { key: ' ', code: 'Space', preventDefault() {} });
  assert.equal(buttons['btn-a'].classList.contains('active') || input.isVirtualKeyDown('a'), false);

  buttons['btn-menu'].emit('keydown', { key: 'Enter', code: 'Enter', repeat: false, preventDefault() {} });
  assert.equal(input.isVirtualKeyDown('start'), true);
  buttons['btn-menu'].emit('blur', {});
  assert.equal(buttons['btn-menu'].classList.contains('active') || input.isVirtualKeyDown('start'), false);

  buttons['btn-up'].emit('pointerdown', { pointerId: 1, pointerType: 'touch', preventDefault() {} });
  assert.equal(input.isVirtualKeyDown('up'), true);
  buttons['btn-up'].emit('pointerup', { pointerId: 1, type: 'pointerup' });
  assert.equal(input.isVirtualKeyDown('up'), false);
  mobile.destroy();
}

// 4. grand-transit.html script order, modal ARIA, and WCAG 2.2 SC 2.5.8 target size (>= 24x24px)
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

{
  const html = fs.readFileSync(path.join(ROOT, 'grand-transit.html'), 'utf8');
  const srcs = extractTags(html, 'script').map(t => (readAttr(t, 'src') || '').split('?')[0]).filter(Boolean);
  const a11yIdx = srcs.indexOf('js/shared/a11y-controls.js');
  assert.notEqual(a11yIdx, -1);
  for (const dep of ['js/input.js', 'js/mobile-controls.js', 'js/main.js']) {
    const depIdx = srcs.indexOf(dep);
    assert.ok(depIdx !== -1 && a11yIdx < depIdx, `a11y-controls.js must load before ${dep}`);
  }

  const divs = extractTags(html, 'div'), h2s = extractTags(html, 'h2');
  for (const [modalId, headingId] of [['token-modal', 'export-title'], ['import-modal', 'import-title']]) {
    const tag = divs.find(t => readAttr(t, 'id') === modalId);
    assert.ok(tag && readAttr(tag, 'role') === 'dialog' && readAttr(tag, 'aria-modal') === 'true' && readAttr(tag, 'aria-labelledby') === headingId);
    assert.ok(h2s.some(t => readAttr(t, 'id') === headingId));
  }

  const buttons = extractTags(html, 'button');
  for (const id of ['btn-up', 'btn-down', 'btn-left', 'btn-right', 'btn-menu', 'btn-b', 'btn-a']) {
    const btn = buttons.find(t => readAttr(t, 'id') === id);
    assert.ok(btn && readAttr(btn, 'type') === 'button' && readAttr(btn, 'aria-label'), `accessible #${id}`);
  }

  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  for (const sel of ['.dpad-btn {', '.action-btn {', '.action-b {', '.action-menu {']) {
    let pos = 0, found = 0;
    while ((pos = css.indexOf(sel, pos)) !== -1) {
      const block = css.slice(pos, css.indexOf('}', pos));
      const w = block.match(/width:\s*(\d+)px/), h = block.match(/height:\s*(\d+)px/);
      if (w && h) { found++; assert.ok(Number(w[1]) >= 24 && Number(h[1]) >= 24, `${sel} >= 24x24px`); }
      pos += sel.length;
    }
    assert.ok(found >= 1, `expected dimensions for ${sel}`);
  }
}

// 5. showImportModal (js/main.js:355) never leaks the save token to alert(), console.*, or #save-status
{
  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
  const docEm = makeEmitter();
  const winEm = makeEmitter();
  const doc = Object.assign({ activeElement: null, body: makeEl({ tagName: 'BODY' }) }, docEm);
  const bg = makeEl({ id: 'game-container', ownerDocument: doc, withInert: true });
  const triggerBtn = makeEl({ id: 'btn-import', tagName: 'BUTTON', ownerDocument: doc });
  const textarea = Object.assign(makeEl({ id: 'import-textarea', tagName: 'TEXTAREA', ownerDocument: doc }), { value: '' });
  const importBtn = makeEl({ id: 'btn-import-confirm', tagName: 'BUTTON', ownerDocument: doc });
  const closeBtn = makeEl({ id: 'btn-close-import-modal', tagName: 'BUTTON', ownerDocument: doc });
  const statusEl = Object.assign(makeEl({ id: 'save-status', ownerDocument: doc }), { textContent: '' });
  const modal = makeEl({
    id: 'import-modal',
    classes: ['modal', 'hidden'],
    ownerDocument: doc,
    querySelectorAll: () => [textarea, importBtn, closeBtn],
  });
  const byId = {
    'game-container': bg,
    'btn-import': triggerBtn,
    'import-modal': modal,
    'import-textarea': textarea,
    'btn-import-confirm': importBtn,
    'btn-close-import-modal': closeBtn,
    'save-status': statusEl,
  };
  doc.getElementById = id => byId[id] || null;

  const alerts = [];
  const consoleCalls = [];
  const spyConsole = {};
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    spyConsole[method] = (...args) => {
      consoleCalls.push({ method, text: args.map(a => String(a)).join(' ') });
    };
  }

  const ctx = {
    window: { addEventListener: winEm.addEventListener, ConductedA11y: A11y },
    document: doc,
    alert: msg => { alerts.push(String(msg)); },
    console: spyConsole,
  };
  vm.runInNewContext(mainSrc, ctx);
  assert.equal(typeof ctx.showImportModal, 'function');

  const SENTINEL = 'SENTINEL_SAVE_TOKEN_DO_NOT_LEAK_9f3c2a1b';

  // Valid-token branch: importSaveToken returns true
  {
    const received = [];
    const game = { importSaveToken: tok => { received.push(tok); return true; } };
    ctx.showImportModal(game, triggerBtn);
    assert.equal(modal.classList.contains('hidden'), false);
    assert.equal(bg.inert, true);
    textarea.value = `  ${SENTINEL}  `;
    importBtn.onclick();

    assert.deepEqual(received, [SENTINEL]);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].includes(SENTINEL), false, 'valid-token alert must not contain save token');
    assert.equal(consoleCalls.length, 0, 'valid-token import must not write to console.*');
    assert.ok(statusEl.textContent.length > 0);
    assert.equal(statusEl.textContent.includes(SENTINEL), false, '#save-status must not contain save token');
    assert.equal(modal.classList.contains('hidden'), true);
    assert.equal(bg.inert, false);
    assert.equal(doc.activeElement, triggerBtn);
  }

  // Invalid-token branch: importSaveToken returns false
  {
    alerts.length = 0;
    consoleCalls.length = 0;
    statusEl.textContent = '';
    const received = [];
    const game = { importSaveToken: tok => { received.push(tok); return false; } };
    ctx.showImportModal(game, triggerBtn);
    assert.equal(modal.classList.contains('hidden'), false);
    textarea.value = `  ${SENTINEL}  `;
    importBtn.onclick();

    assert.deepEqual(received, [SENTINEL]);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].includes(SENTINEL), false, 'invalid-token alert must not contain save token');
    assert.equal(consoleCalls.length, 0, 'invalid-token import must not write to console.*');
    assert.equal(statusEl.textContent.includes(SENTINEL), false, '#save-status must not contain save token');
    assert.equal(modal.classList.contains('hidden'), false);
    closeBtn.onclick();
    assert.equal(modal.classList.contains('hidden'), true);
  }
}

// 6. Real Game.load / Game.importSaveToken never leaks decoded token payload via console.* or alert()
{
  const gameSrc = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
  const docEm = makeEmitter();
  const winEm = makeEmitter();
  const doc = Object.assign({ activeElement: null, body: makeEl({ tagName: 'BODY' }) }, docEm);
  const bg = makeEl({ id: 'game-container', ownerDocument: doc, withInert: true });
  const triggerBtn = makeEl({ id: 'btn-import', tagName: 'BUTTON', ownerDocument: doc });
  const textarea = Object.assign(makeEl({ id: 'import-textarea', tagName: 'TEXTAREA', ownerDocument: doc }), { value: '' });
  const importBtn = makeEl({ id: 'btn-import-confirm', tagName: 'BUTTON', ownerDocument: doc });
  const closeBtn = makeEl({ id: 'btn-close-import-modal', tagName: 'BUTTON', ownerDocument: doc });
  const statusEl = Object.assign(makeEl({ id: 'save-status', ownerDocument: doc }), { textContent: '' });
  const modal = makeEl({
    id: 'import-modal',
    classes: ['modal', 'hidden'],
    ownerDocument: doc,
    querySelectorAll: () => [textarea, importBtn, closeBtn],
  });
  const byId = {
    'game-container': bg,
    'btn-import': triggerBtn,
    'import-modal': modal,
    'import-textarea': textarea,
    'btn-import-confirm': importBtn,
    'btn-close-import-modal': closeBtn,
    'save-status': statusEl,
  };
  doc.getElementById = id => byId[id] || null;

  const store = new Map();
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
  };
  const alerts = [];
  const consoleCalls = [];
  const spyConsole = {};
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    spyConsole[method] = (...args) => {
      const text = args.map(a => {
        if (a && typeof a === 'object') {
          return [String(a), a.message || '', a.stack || ''].join(' ');
        }
        return String(a);
      }).join(' ');
      consoleCalls.push({ method, text });
    };
  }

  const ctx = {
    window: { addEventListener: winEm.addEventListener, ConductedA11y: A11y },
    document: doc,
    localStorage,
    atob: globalThis.atob,
    btoa: globalThis.btoa,
    alert: msg => { alerts.push(String(msg)); },
    console: spyConsole,
    module: { exports: {} },
  };
  vm.runInNewContext(gameSrc, ctx);
  const GameCtor = ctx.module.exports;
  assert.equal(typeof GameCtor, 'function');
  vm.runInNewContext(mainSrc, ctx);
  assert.equal(typeof ctx.showImportModal, 'function');

  const realGame = Object.create(GameCtor.prototype);
  realGame.maps = {};

  const SENTINEL = 'SNTL_8B2F';
  const malformedJson = SENTINEL;
  const encodedBadToken = Buffer.from(malformedJson, 'utf8').toString('base64');

  // Verify JSON.parse in this runtime actually repeats the sentinel in its SyntaxError message
  let parseErrMsg = '';
  try { JSON.parse(malformedJson); } catch (e) { parseErrMsg = String(e && e.message); }
  assert.ok(parseErrMsg.includes(SENTINEL), 'JSON.parse error must echo sentinel to prove the test catches leaks');

  // 6a. End-to-end: showImportModal -> real Game.prototype.importSaveToken -> real Game.prototype.load
  ctx.showImportModal(realGame, triggerBtn);
  textarea.value = encodedBadToken;
  importBtn.onclick();

  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].includes(SENTINEL), false, 'alert must not contain decoded sentinel');
  assert.equal(alerts[0].includes(encodedBadToken), false, 'alert must not contain encoded token');
  for (const call of consoleCalls) {
    assert.equal(call.text.includes(SENTINEL), false, `console.${call.method} must not leak decoded sentinel`);
    assert.equal(call.text.includes(encodedBadToken), false, `console.${call.method} must not leak encoded token`);
  }
  assert.equal(statusEl.textContent.includes(SENTINEL), false, '#save-status must not leak decoded sentinel');
  assert.equal(modal.classList.contains('hidden'), false);
  closeBtn.onclick();

  // 6b. Direct Game.prototype.load with malformed JSON in localStorage
  consoleCalls.length = 0;
  localStorage.setItem(realGame.SAVE_KEY, malformedJson);
  assert.equal(realGame.load(), false);
  assert.ok(consoleCalls.some(c => c.method === 'error'));
  for (const call of consoleCalls) {
    assert.equal(call.text.includes(SENTINEL), false, `direct Game.load console.${call.method} must not leak decoded sentinel`);
  }

  // 6c. Direct Game.prototype.importSaveToken with invalid base64 containing sentinel
  consoleCalls.length = 0;
  const badBase64 = `!!!${SENTINEL}!!!`;
  assert.equal(realGame.importSaveToken(badBase64), false);
  assert.ok(consoleCalls.some(c => c.method === 'error'));
  for (const call of consoleCalls) {
    assert.equal(call.text.includes(SENTINEL), false, `invalid base64 import console.${call.method} must not leak sentinel`);
  }
}

console.log('grand-transit-a11y-controls.test: ok');
