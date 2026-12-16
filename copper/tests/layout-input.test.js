// Adaptive safe-zone layout, dynamic touch/keyboard input mode, screen tap
// pointerType gating, and blur/visibilitychange touch pointer cleanup.
'use strict';
const assert = require('assert');
const H = require('./harness.js');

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
    emit(type, event) {
      for (const fn of (map.get(type) || [])) fn(event || {});
    },
  };
}

const shared = H.load();
let prevWinEmitter = null;

function makeEnv(opts) {
  opts = opts || {};
  const h = shared;
  if (prevWinEmitter) prevWinEmitter.emit('blur', {});
  for (const b of h.CD.input.BTNS) h.CD.input.script(b, false);
  h.CD.input.clearTouch();
  h.CD.input.clear();
  h.ctx.navigator = { getGamepads: () => [] };
  h.CD.input.update();
  h.CD.input.update();
  h.CD.input.swallow();
  h.store.clear();
  h.errors.length = 0;

  const winEmitter = makeEmitter();
  prevWinEmitter = winEmitter;
  const docEmitter = makeEmitter();
  const toggleEmitter = makeEmitter();

  const htmlClassList = makeClassList(opts.initialTouchClass ? ['touch'] : []);
  const bodyClassList = makeClassList();
  const htmlProps = Object.assign({ '--safe-left': '0px', '--safe-right': '0px' }, opts.cssProps || {});

  const canvas = {
    id: 'screen',
    style: {},
    closest() { return null; },
  };
  const dpad = {
    id: 'dpad',
    dataset: {},
    classList: makeClassList(),
    closest(sel) { return sel.includes('#dpad') || sel.includes('#pad') ? this : null; },
    getBoundingClientRect() { return opts.rects && opts.rects.dpad || { left: 14, right: 149, top: 150, bottom: 285, width: 135, height: 135 }; },
  };
  const makeBtn = (name, rectKey) => ({
    dataset: { btn: name },
    classList: makeClassList(),
    closest(sel) { return sel.includes('[data-btn]') || sel.includes('#pad') ? this : null; },
    getBoundingClientRect() { return opts.rects && opts.rects[rectKey] || { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }; },
  });
  const btnA = makeBtn('a', 'a');
  const btnB = makeBtn('b', 'b');
  const btnSelect = makeBtn('select', 'select');
  const btnStart = makeBtn('start', 'start');
  const buttons = [btnA, btnB, btnSelect, btnStart];

  const pad = {
    id: 'pad',
    hidden: true,
    querySelectorAll(sel) {
      const out = [];
      if (sel.includes('#dpad')) out.push(dpad);
      if (sel.includes('[data-btn="select"]')) out.push(btnSelect);
      if (sel.includes('[data-btn="a"]')) out.push(btnA);
      if (sel.includes('[data-btn="b"]')) out.push(btnB);
      if (sel.includes('[data-btn="start"]')) out.push(btnStart);
      return out;
    },
  };

  let toggleBlurred = false;
  const toggleAttrs = {};
  const toggle = {
    id: 'pad-toggle',
    addEventListener: toggleEmitter.addEventListener,
    click() { toggleEmitter.emit('click', { target: toggle }); },
    setAttribute(k, v) { toggleAttrs[k] = String(v); },
    getAttribute(k) { return toggleAttrs[k]; },
    blur() { toggleBlurred = true; },
    closest(sel) { return sel.includes('#pad-toggle') ? this : null; },
  };

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: {
      classList: htmlClassList,
      style: { setProperty(k, v) { htmlProps[k] = v; } },
    },
    body: { classList: bodyClassList },
    addEventListener: docEmitter.addEventListener,
    getElementById(id) {
      if (id === 'screen') return canvas;
      if (id === 'pad') return pad;
      if (id === 'dpad') return dpad;
      if (id === 'pad-toggle') return toggle;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-btn]') return buttons;
      return [];
    },
  };

  h.ctx.document = doc;
  h.ctx.innerWidth = opts.vw || 844;
  h.ctx.innerHeight = opts.vh || 390;
  h.ctx.navigator = {};
  h.ctx.addEventListener = winEmitter.addEventListener;
  h.ctx.matchMedia = q => ({ matches: !!opts.coarseNoHover && q === '(pointer: coarse) and (hover: none)' });
  if (opts.hasOnTouchStart) h.ctx.ontouchstart = null;
  else delete h.ctx.ontouchstart;
  h.ctx.getComputedStyle = () => ({ getPropertyValue: p => htmlProps[p] || '' });
  doc.defaultView = h.ctx;

  return {
    h, CD: h.CD, ctx: h.ctx, doc, canvas, pad, dpad, btnA, btnB, btnSelect, btnStart, toggle,
    winEmitter, docEmitter, htmlProps, getToggleBlurred: () => toggleBlurred,
  };
}

// 1. Landscape safe-zone layout reserves actual left & right control rails + 8px gutter (0% overlap at 844x390)
{
  const env = makeEnv({
    vw: 844, vh: 390, initialTouchClass: true,
    rects: {
      dpad: { left: 14, right: 149, top: 152, bottom: 287, width: 135, height: 135 },
      select: { left: 14, right: 107, top: 14, bottom: 58, width: 93, height: 44 },
      a: { left: 766, right: 830, top: 136, bottom: 200, width: 64, height: 64 },
      b: { left: 694, right: 758, top: 183, bottom: 247, width: 64, height: 64 },
      start: { left: 737, right: 830, top: 14, bottom: 58, width: 93, height: 44 },
    },
  });
  env.CD.main.layout();
  const left = parseInt(env.canvas.style.left, 10);
  const width = parseInt(env.canvas.style.width, 10);
  const height = parseInt(env.canvas.style.height, 10);
  const right = left + width;
  assert.strictEqual(env.pad.hidden, false, 'pad is visible in touch mode');
  assert(left >= 149 + 8, `canvas left (${left}) clears left rail (149) + 8px gutter`);
  assert(right <= 694 - 8, `canvas right (${right}) clears right rail (694) - 8px gutter`);
  assert(Math.abs(width / height - 1.5) < 0.02, 'canvas preserves 3:2 native aspect ratio');
}

// 2. Asymmetric camera notch (47px left safe-area inset) keeps 0% overlap and centers within safe zone
{
  const env = makeEnv({
    vw: 844, vh: 390, initialTouchClass: true,
    cssProps: { '--safe-left': '47px', '--safe-right': '0px' },
    rects: {
      dpad: { left: 47, right: 182, top: 152, bottom: 287, width: 135, height: 135 },
      select: { left: 47, right: 140, top: 14, bottom: 58, width: 93, height: 44 },
      a: { left: 766, right: 830, top: 136, bottom: 200, width: 64, height: 64 },
      b: { left: 694, right: 758, top: 183, bottom: 247, width: 64, height: 64 },
      start: { left: 737, right: 830, top: 14, bottom: 58, width: 93, height: 44 },
    },
  });
  env.CD.main.layout();
  const left = parseInt(env.canvas.style.left, 10);
  const width = parseInt(env.canvas.style.width, 10);
  const right = left + width;
  assert(left >= 182 + 8, `notched left (${left}) clears left rail (182) + 8px gutter`);
  assert(right <= 694 - 8, `notched right (${right}) clears right rail (694) - 8px gutter`);
}

// 3. Fallback rail measurement when DOM rects are unavailable (0 width) still reserves rails + safe insets + 8px gutter
{
  const env = makeEnv({
    vw: 667, vh: 375, initialTouchClass: true,
    cssProps: { '--safe-left': '20px', '--safe-right': '14px' },
    rects: {
      dpad: { left: 0, right: 0, width: 0, height: 0 },
      select: { left: 0, right: 0, width: 0, height: 0 },
      a: { left: 0, right: 0, width: 0, height: 0 },
      b: { left: 0, right: 0, width: 0, height: 0 },
      start: { left: 0, right: 0, width: 0, height: 0 },
    },
  });
  const rails = env.CD.main.measureLandscapeRails(env.pad, 667, 375);
  assert(rails.left > 120, 'fallback left rail reserves safe inset + clamped dpad + gutter');
  assert(rails.right > 120, 'fallback right rail reserves safe inset + clamped ab buttons + gutter');
  env.CD.main.layout();
  const width = parseInt(env.canvas.style.width, 10);
  assert(width >= 240, `narrow landscape keeps readable canvas width (${width}px >= 240px)`);
}

// 4. Hybrid touch laptop detection (ontouchstart present, fine pointer/hover) starts in desktop mode
{
  const env = makeEnv({ vw: 1280, vh: 720, hasOnTouchStart: true, coarseNoHover: false });
  assert.strictEqual(env.CD.main.detectInitialTouchMode(), false, 'hybrid laptop does not boot into touch mode');
  env.CD.main.setTouchMode(env.CD.main.detectInitialTouchMode());
  assert.strictEqual(env.doc.documentElement.classList.contains('touch'), false, 'html.touch is absent');
  assert.strictEqual(env.pad.hidden, true, '#pad stays hidden on hybrid laptop boot');

  const mobileEnv = makeEnv({ vw: 390, vh: 844, hasOnTouchStart: true, coarseNoHover: true });
  assert.strictEqual(mobileEnv.CD.main.detectInitialTouchMode(), true, 'coarse/no-hover device boots into touch mode');
}

// 5. Dynamic switching: touch pointerdown -> touch mode, keydown -> desktop mode, #pad-toggle -> manual override
{
  const env = makeEnv({ vw: 1280, vh: 720, hasOnTouchStart: true, coarseNoHover: false });
  env.CD.input.bindTouch(env.doc, env.ctx);
  env.CD.main.bindInputMode();
  env.CD.main.layout();
  assert.strictEqual(env.pad.hidden, true, 'starts with #pad hidden');

  // Mouse pointerdown does not switch to touch mode
  env.winEmitter.emit('pointerdown', { pointerType: 'mouse', target: env.canvas });
  assert.strictEqual(env.doc.documentElement.classList.contains('touch'), false, 'mouse pointerdown keeps desktop mode');
  assert.strictEqual(env.pad.hidden, true, '#pad remains hidden on mouse click');

  // Touch pointerdown switches to touch mode
  env.winEmitter.emit('pointerdown', { pointerType: 'touch', target: env.canvas });
  assert.strictEqual(env.doc.documentElement.classList.contains('touch'), true, 'touch pointerdown enables touch mode');
  assert.strictEqual(env.pad.hidden, false, '#pad becomes visible on touch');
  assert.strictEqual(env.toggle.getAttribute('aria-pressed'), 'true', 'toggle aria-pressed syncs to true');

  // Hold button A via touch, then press keyboard key -> switches back to desktop, hides pad, clears stuck touch input
  let btnAPrevented = false;
  env.docEmitter.emit('pointerdown', { pointerId: 10, pointerType: 'touch', target: env.btnA, preventDefault: () => { btnAPrevented = true; } });
  assert.strictEqual(btnAPrevented, true, 'touch pointerdown on button A calls preventDefault');
  env.CD.input.update();
  assert.strictEqual(env.CD.input.held.a, true, 'touch button A is held');

  env.winEmitter.emit('keydown', { code: 'ArrowRight', target: env.doc.body });
  assert.strictEqual(env.doc.documentElement.classList.contains('touch'), false, 'keydown exits touch mode');
  assert.strictEqual(env.pad.hidden, true, 'keydown hides #pad');
  assert.strictEqual(env.toggle.getAttribute('aria-pressed'), 'false', 'toggle aria-pressed syncs to false');
  assert.strictEqual(env.CD.input.held.a, false, 'switching to desktop clears held touch buttons');

  // Manual toggle turns touch mode back on and blurs button
  env.toggle.click();
  assert.strictEqual(env.doc.documentElement.classList.contains('touch'), true, 'manual toggle enables touch mode');
  assert.strictEqual(env.pad.hidden, false, 'manual toggle reveals #pad');
  assert.strictEqual(env.getToggleBlurred(), true, 'manual toggle blurs after click');

  // Tapping toggle with touch does not get undone by global pointerdown listener
  env.winEmitter.emit('pointerdown', { pointerType: 'touch', target: env.toggle });
  env.toggle.click();
  assert.strictEqual(env.doc.documentElement.classList.contains('touch'), false, 'manual toggle turns touch mode off');
  assert.strictEqual(env.pad.hidden, true, 'manual toggle hides #pad again');
}

// 6. #screen tap-to-A shortcut ignores mouse clicks and requires touch/pen + active touch mode
{
  const env = makeEnv({ vw: 1280, vh: 720, initialTouchClass: false });
  env.CD.input.bindTouch(env.doc, env.ctx);

  // Desktop mouse click on #screen must not fire A
  let prevented = false;
  env.docEmitter.emit('pointerdown', { pointerId: 1, pointerType: 'mouse', target: env.canvas, preventDefault: () => { prevented = true; } });
  env.CD.input.update();
  assert.strictEqual(prevented, false, 'mouse click on #screen does not preventDefault');
  assert.strictEqual(env.CD.input.held.a, false, 'mouse click on #screen does not set held.a');
  assert.strictEqual(env.CD.input.pressed.a, false, 'mouse click on #screen does not set pressed.a');

  // Touch tap on #screen when touch mode is inactive must not fire A
  prevented = false;
  env.docEmitter.emit('pointerdown', { pointerId: 2, pointerType: 'touch', target: env.canvas, preventDefault: () => { prevented = true; } });
  env.CD.input.update();
  assert.strictEqual(prevented, false, 'touch tap on #screen does not preventDefault when touch mode is off');
  assert.strictEqual(env.CD.input.held.a, false, 'touch tap on #screen ignored when touch mode is off');

  // Enable touch mode: mouse click still must NOT fire A
  env.doc.documentElement.classList.add('touch');
  prevented = false;
  env.docEmitter.emit('pointerdown', { pointerId: 3, pointerType: 'mouse', target: env.canvas, preventDefault: () => { prevented = true; } });
  env.CD.input.update();
  assert.strictEqual(prevented, false, 'mouse click on #screen does not preventDefault even when touch mode is on');
  assert.strictEqual(env.CD.input.held.a, false, 'mouse click on #screen ignored even when touch mode is on');
  assert.strictEqual(env.CD.input.pressed.a, false, 'mouse click on #screen does not press A in touch mode');

  // Touch tap on #screen while touch mode is active fires A
  prevented = false;
  env.docEmitter.emit('pointerdown', { pointerId: 4, pointerType: 'touch', target: env.canvas, preventDefault: () => { prevented = true; } });
  env.CD.input.update();
  assert.strictEqual(prevented, true, 'touch tap on #screen calls preventDefault in touch mode');
  assert.strictEqual(env.CD.input.held.a, true, 'touch tap on #screen sets held.a in touch mode');
  assert.strictEqual(env.CD.input.pressed.a, true, 'touch tap on #screen sets pressed.a in touch mode');
  env.docEmitter.emit('pointerup', { pointerId: 4 });
  env.CD.input.update();
  assert.strictEqual(env.CD.input.held.a, false, 'pointerup releases screen tap A');

  // Pen tap on #screen while touch mode is active also fires A
  prevented = false;
  env.docEmitter.emit('pointerdown', { pointerId: 5, pointerType: 'pen', target: env.canvas, preventDefault: () => { prevented = true; } });
  env.CD.input.update();
  assert.strictEqual(prevented, true, 'pen tap on #screen calls preventDefault in touch mode');
  assert.strictEqual(env.CD.input.held.a, true, 'pen tap on #screen sets held.a in touch mode');
  env.docEmitter.emit('pointerup', { pointerId: 5 });
  env.CD.input.update();
}

// 7. Window blur and document visibilitychange (hidden) clear active touch pointers and held states
{
  const env = makeEnv({ vw: 844, vh: 390, initialTouchClass: true });
  env.CD.input.bindTouch(env.doc, env.ctx);

  // Hold button B on screen, then dispatch window blur
  let prevented = false;
  env.docEmitter.emit('pointerdown', { pointerId: 21, pointerType: 'touch', target: env.btnB, preventDefault: () => { prevented = true; } });
  assert.strictEqual(prevented, true, 'touch pointerdown on button B calls preventDefault');
  env.CD.input.update();
  assert.strictEqual(env.CD.input.held.b, true, 'button B is held before blur');
  assert.strictEqual(env.btnB.classList.contains('on'), true, 'button B has .on class before blur');

  env.winEmitter.emit('blur', {});
  assert.strictEqual(env.CD.input.held.b, false, 'window blur immediately clears held.b');
  assert.strictEqual(env.btnB.classList.contains('on'), false, 'window blur clears .on class');
  env.CD.input.update();
  assert.strictEqual(env.CD.input.held.b, false, 'held.b stays false on next frame after blur');

  // Hold button A on screen, then dispatch visibilitychange with hidden = true
  prevented = false;
  env.docEmitter.emit('pointerdown', { pointerId: 22, pointerType: 'touch', target: env.btnA, preventDefault: () => { prevented = true; } });
  assert.strictEqual(prevented, true, 'touch pointerdown on button A calls preventDefault');
  env.CD.input.update();
  assert.strictEqual(env.CD.input.held.a, true, 'button A is held before visibilitychange');
  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.docEmitter.emit('visibilitychange', {});
  assert.strictEqual(env.CD.input.held.a, false, 'visibilitychange (hidden) clears held.a');
  assert.strictEqual(env.btnA.classList.contains('on'), false, 'visibilitychange (hidden) clears .on class');
  env.CD.input.update();
  assert.strictEqual(env.CD.input.held.a, false, 'held.a stays false on next frame after visibilitychange');
}

// 8. swallow() preserves fresh presses on unheld buttons while suppressing held buttons until release
{
  const env = makeEnv({ vw: 844, vh: 390 });
  const I = env.CD.input;

  I.script('a', true);
  I.update();
  assert.strictEqual(I.held.a, true, 'a is held before swallow');
  assert.strictEqual(I.held.b, false, 'b is unheld before swallow');

  I.swallow();

  // Next frame: a stays held (must stay swallowed), b is freshly pressed (must not be dropped)
  I.script('b', true);
  I.update();
  assert.strictEqual(I.held.a, true, 'a remains held after swallow');
  assert.strictEqual(I.pressed.a, false, 'continuously held button stays swallowed');
  assert.strictEqual(I.held.b, true, 'freshly pressed unheld button is held');
  assert.strictEqual(I.pressed.b, true, 'fresh press on unheld button is not dropped after swallow');

  // Releasing and re-pressing the previously held button produces a fresh press
  I.script('a', false);
  I.script('b', false);
  I.update();
  assert.strictEqual(I.held.a, false, 'held button releases cleanly');
  I.script('a', true);
  I.update();
  assert.strictEqual(I.pressed.a, true, 're-press after release triggers pressed');
  I.script('a', false);
  I.update();
}

// 9. pollGamepad() clears sources.pad on disconnect without disturbing keyboard, touch, or script sources
{
  const env = makeEnv({ vw: 844, vh: 390, initialTouchClass: true });
  const I = env.CD.input;
  I.bindKeyboard(env.ctx, env.doc);
  I.bindTouch(env.doc, env.ctx);

  let connected = true;
  env.ctx.navigator.getGamepads = () => {
    if (!connected) return [null];
    const btns = Array.from({ length: 16 }, () => ({ pressed: false }));
    btns[0] = { pressed: true }; // a
    return [{ connected: true, buttons: btns, axes: [1.0, 0] }]; // right via axis
  };

  // Hold other buttons via keyboard, touch, and script simultaneously
  env.winEmitter.emit('keydown', { code: 'KeyX', target: env.doc.body, preventDefault() {} }); // b
  env.docEmitter.emit('pointerdown', { pointerId: 30, pointerType: 'touch', target: env.btnStart, preventDefault() {} }); // start
  I.script('up', true);

  I.update();
  assert.strictEqual(I.held.a, true, 'gamepad button a is held while connected');
  assert.strictEqual(I.held.right, true, 'gamepad right axis is held while connected');
  assert.strictEqual(I.held.b, true, 'keyboard button b is held');
  assert.strictEqual(I.held.start, true, 'touch button start is held');
  assert.strictEqual(I.held.up, true, 'script button up is held');

  // Disconnect gamepad: gamepad buttons release on the first disconnected frame, other sources stay intact
  connected = false;
  I.update();
  assert.strictEqual(I.held.a, false, 'gamepad button a releases on disconnect');
  assert.strictEqual(I.released.a, true, 'gamepad button a reports released edge on disconnect');
  assert.strictEqual(I.held.right, false, 'gamepad right releases on disconnect');
  assert.strictEqual(I.released.right, true, 'gamepad right reports released edge on disconnect');
  assert.strictEqual(I.held.b, true, 'keyboard source is undisturbed by gamepad disconnect');
  assert.strictEqual(I.held.start, true, 'touch source is undisturbed by gamepad disconnect');
  assert.strictEqual(I.held.up, true, 'script source is undisturbed by gamepad disconnect');

  I.script('up', false);
}

// 10. Touch D-pad applies diagonal hysteresis near 45 degrees while preserving the 0.12 deadzone
{
  const env = makeEnv({
    vw: 844, vh: 390, initialTouchClass: true,
    rects: {
      dpad: { left: 0, right: 100, top: 0, bottom: 100, width: 100, height: 100 },
    },
  });
  const I = env.CD.input;
  I.bindTouch(env.doc, env.ctx);

  const emitDpad = (type, x, y) => env.docEmitter.emit(type, {
    pointerId: 40, pointerType: 'touch', clientX: x, clientY: y,
    target: env.dpad, preventDefault() {},
  });

  // Start right (dx = 40, dy = 0)
  emitDpad('pointerdown', 90, 50);
  I.update();
  assert.strictEqual(I.dir(), 'right', 'initial dpad press registers right');

  // Slide slightly past 45 degrees (dx = 20, dy = 22): within 1.2x hysteresis band, stays right
  emitDpad('pointermove', 70, 72);
  I.update();
  assert.strictEqual(I.dir(), 'right', 'diagonal slide inside hysteresis band keeps horizontal axis');

  // Slide clearly past 1.2x hysteresis threshold (dx = 20, dy = 26 > 24): switches to down
  emitDpad('pointermove', 70, 76);
  I.update();
  assert.strictEqual(I.dir(), 'down', 'diagonal slide past hysteresis threshold switches to vertical axis');

  // Slide back slightly past 45 degrees (dx = 22, dy = 20): within 1.2x hysteresis band, stays down
  emitDpad('pointermove', 72, 70);
  I.update();
  assert.strictEqual(I.dir(), 'down', 'return slide inside hysteresis band keeps vertical axis');

  // Slide clearly past 1.2x horizontal threshold (dx = 26 > 24, dy = 20): switches back to right
  emitDpad('pointermove', 76, 70);
  I.update();
  assert.strictEqual(I.dir(), 'right', 'return slide past hysteresis threshold switches back to horizontal axis');

  // Slide into center deadzone (dx = 5, dy = 5, dist ~7.07 < 12): clears direction
  emitDpad('pointermove', 55, 55);
  I.update();
  assert.strictEqual(I.dir(), null, 'center deadzone clears active direction');
  assert.strictEqual(I.held.right, false, 'deadzone releases right');
  assert.strictEqual(I.held.down, false, 'deadzone releases down');

  emitDpad('pointerup', 55, 55);
  I.update();
}

console.log('layout-input.test: ok');
