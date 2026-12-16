// Unit and integration tests for Runaway Junction WCAG 2.2 motion safety:
// - SC 2.3.1 (Three Flashes or Below Threshold, G19): crossing barrier stripes <= 2 steps/s
//   and runaway wagon beacons <= 1.5 Hz under default motion.
// - SC 2.2.2 (Pause, Stop, Hide, G4): title attract loop pause/resume via Pause button and P key,
//   starting paused when reduced motion is active, and pausing if reduced motion turns on.
// - SC 2.3.3 (Animation from Interactions, C39): runaway.html motion-safety.js integration,
//   #motion-toggle button, static .panel button.warn reduced-motion CSS, steady canvas indicators,
//   and crash canvas shake suppression under reduced motion.
//
// Uses indexOf-based HTML/CSS parsing (no HTML tag regexes).
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const L = require(path.join(ROOT, 'js', 'dispatch', 'logic.js'));
const A = require(path.join(ROOT, 'js', 'dispatch', 'art.js'));
const S = require(path.join(ROOT, 'js', 'dispatch', 'sound.js'));
const M = require(path.join(ROOT, 'js', 'dispatch', 'main.js'));
const MotionSafety = require(path.join(ROOT, 'js', 'shared', 'motion-safety.js'));
const A11y = require(path.join(ROOT, 'js', 'shared', 'a11y-controls.js'));
const InputGuard = require(path.join(ROOT, 'js', 'input-guard.js'));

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

function hasBoolAttr(tag, name) {
  const lower = tag.toLowerCase();
  const needle = name.toLowerCase();
  for (let pos = 0; (pos = lower.indexOf(needle, pos)) !== -1; pos += needle.length) {
    const before = pos > 0 ? lower[pos - 1] : '';
    const after = lower[pos + needle.length] || '';
    if (' \t\n\r'.includes(before) && (' \t\n\r>='.includes(after))) return true;
  }
  return false;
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

function extractBalancedBlock(text, marker) {
  const idx = text.indexOf(marker);
  if (idx === -1) return null;
  const open = text.indexOf('{', idx + marker.length);
  if (open === -1) return null;
  let depth = 1;
  let i = open + 1;
  while (i < text.length && depth > 0) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') depth--;
    i++;
  }
  return depth === 0 ? text.slice(open + 1, i - 1) : null;
}

function sliceRegion(surface, x0, y0, w, h) {
  const out = [];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      out.push(surface.get(x, y));
    }
  }
  return out;
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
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
      dataset: {},
      classList: makeClassList(),
      width: 320,
      height: 192,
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

  const htmlEl = makeElement('html', {});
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
    { type: 'button', 'data-act': 'pause', 'aria-pressed': 'false' },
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
  const motionLabel = register(makeElement('span', { id: 'motion-toggle-label', 'data-motion-label': '' }));
  motionLabel.textContent = 'Reduce motion';
  const motionToggle = register(makeElement('button', { type: 'button', id: 'motion-toggle', 'data-motion-toggle': '', 'aria-pressed': 'false' }));
  motionToggle.querySelector = sel => (sel === '[data-motion-label]' ? motionLabel : null);
  const allButtons = holdButtons.concat(actButtons, [motionToggle]);

  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = [];

  const document = {
    hidden: false,
    documentElement: htmlEl,
    body,
    activeElement: body,
    getElementById(id) { return byId.get(id) || null; },
    querySelectorAll(sel) {
      if (sel === '[data-hold]') return holdButtons;
      if (sel === '[data-act]') return actButtons;
      if (sel === '[data-motion-toggle]') return [motionToggle];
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

  const storageMap = new Map(Object.entries(cfg.storage || {}));
  const localStorageStub = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); }
  };

  let osMatches = Boolean(cfg.osReduced);
  const mqlListeners = [];
  const windowObj = {
    ConductedA11y: A11y,
    ConductedInputGuard: InputGuard,
    localStorage: localStorageStub,
    matchMedia: q => ({
      media: q,
      get matches() { return osMatches; },
      addEventListener(type, fn) { if (type === 'change') mqlListeners.push(fn); },
      removeEventListener(type, fn) {
        const idx = mqlListeners.indexOf(fn);
        if (idx !== -1) mqlListeners.splice(idx, 1);
      }
    }),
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

  const motionController = MotionSafety.createMotionSafety({
    window: windowObj,
    document,
    storage: localStorageStub
  });
  if (cfg.initialMode) motionController.setMode(cfg.initialMode);
  motionController.init();
  windowObj.ConductedMotionSafety = motionController;

  let nowMs = 0;
  let nextTimerId = 1;
  const pendingTimers = new Map();
  const soundLog = [];
  let DispatchSoundArg = S;
  if (cfg.spySound) {
    function SpySound() { this.muted = false; }
    SpySound.prototype.setMuted = function (m) { this.muted = Boolean(m); };
    SpySound.prototype.unlock = function () { soundLog.push({ op: 'unlock' }); };
    SpySound.prototype.play = function (seed, tonic) { soundLog.push({ op: 'play', seed, tonic }); };
    SpySound.prototype.stop = function () { soundLog.push({ op: 'stop' }); };
    SpySound.prototype.setIntensity = function () {};
    SpySound.prototype.fx = function (name, arg) { soundLog.push({ op: 'fx', name, arg }); };
    DispatchSoundArg = { Sound: SpySound };
  }
  const emittedParticles = [];
  let DispatchArtArg = A;
  if (cfg.spyParticles) {
    function SpyRenderer(layout, seed) {
      const inner = new A.Renderer(layout, seed);
      const origEmit = inner.particles.emit.bind(inner.particles);
      inner.particles.emit = function (p) {
        emittedParticles.push(p);
        return origEmit(p);
      };
      return inner;
    }
    DispatchArtArg = Object.assign({}, A, { Renderer: SpyRenderer });
  }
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
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      pendingTimers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) { pendingTimers.delete(id); },
    localStorage: localStorageStub,
    DispatchLogic: L,
    DispatchArt: DispatchArtArg,
    DispatchSound: DispatchSoundArg
  };
  windowObj.window = windowObj;
  windowObj.document = document;
  windowObj.DispatchLogic = L;
  windowObj.DispatchArt = DispatchArtArg;
  windowObj.DispatchSound = DispatchSoundArg;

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
    motionController,
    motionToggle,
    motionLabel,
    pauseBtn: document.querySelector('[data-act="pause"]'),
    startBtn: document.querySelector('[data-act="start"]'),
    reverseBtn: document.querySelector('[data-act="reverse"]'),
    soundLog,
    pendingTimers,
    emittedParticles,
    makeElement,
    stepFrames
  };
}

// ---------------------------------------------------------------------------
// 1. runaway.html: motion-safety.js, #motion-toggle, focus-tokens.css, and
//    static reduced-motion CSS for .panel button.warn
// ---------------------------------------------------------------------------
{
  const html = fs.readFileSync(path.join(ROOT, 'runaway.html'), 'utf8');
  const scriptSrcs = extractTags(html, 'script')
    .map(t => (readAttr(t, 'src') || '').split('?')[0])
    .filter(Boolean);

  const a11yIdx = scriptSrcs.indexOf('js/shared/a11y-controls.js');
  const motionIdx = scriptSrcs.indexOf('js/shared/motion-safety.js');
  const mainIdx = scriptSrcs.indexOf('js/dispatch/main.js');
  assert.notEqual(motionIdx, -1, 'runaway.html must load js/shared/motion-safety.js');
  assert.ok(a11yIdx !== -1 && a11yIdx < motionIdx, 'motion-safety.js must load after a11y-controls.js');
  assert.ok(motionIdx < mainIdx, 'motion-safety.js must load before js/dispatch/main.js');

  const links = extractTags(html, 'link');
  assert.ok(
    links.some(t => readAttr(t, 'href') === 'focus-tokens.css'),
    'runaway.html must load focus-tokens.css for visible keyboard focus indicators'
  );

  const headerStart = html.indexOf('<header>');
  const headerEnd = html.indexOf('</header>', headerStart);
  assert.ok(headerStart !== -1 && headerEnd !== -1, 'runaway.html must contain <header>');
  const headerHtml = html.slice(headerStart, headerEnd);

  const headerButtons = extractTags(headerHtml, 'button');
  const motionBtn = headerButtons.find(t => readAttr(t, 'id') === 'motion-toggle');
  assert.ok(motionBtn, 'utility bar must include #motion-toggle button');
  assert.equal(readAttr(motionBtn, 'type'), 'button', '#motion-toggle must have type="button"');
  assert.equal(hasBoolAttr(motionBtn, 'data-motion-toggle'), true, '#motion-toggle must have data-motion-toggle attribute');
  assert.equal(readAttr(motionBtn, 'aria-pressed'), 'false', '#motion-toggle must initialize aria-pressed="false"');
  assert.ok(headerHtml.includes('data-motion-label'), '#motion-toggle must include a [data-motion-label] element');

  const css = extractInlineStyles(html);
  const mediaBlock = extractBalancedBlock(css, '@media (prefers-reduced-motion: reduce)');
  assert.ok(mediaBlock, 'runaway.html CSS must define @media (prefers-reduced-motion: reduce)');
  assert.ok(mediaBlock.includes('.panel button.warn'), 'media query must style .panel button.warn');
  assert.ok(mediaBlock.includes('animation: none'), 'media query must disable .panel button.warn flash animation');
  assert.ok(mediaBlock.includes('var(--amber)'), 'media query must apply static amber warning background');

  const attrBlock = extractBalancedBlock(css, 'html[data-reduced-motion="true"] .panel button.warn');
  assert.ok(attrBlock, 'runaway.html CSS must define html[data-reduced-motion="true"] .panel button.warn');
  assert.ok(attrBlock.includes('animation: none'), 'html[data-reduced-motion="true"] must disable .panel button.warn flash animation');
  assert.ok(attrBlock.includes('var(--amber)'), 'html[data-reduced-motion="true"] must apply static amber warning background');
  assert.ok(attrBlock.includes('#10151c'), 'static warning style must use high-contrast dark text on amber');
}

// ---------------------------------------------------------------------------
// 2. js/dispatch/art.js: G19 default rate clamps & reduced-motion static states
// ---------------------------------------------------------------------------
{
  // Defensive prefersReducedMotion() helper never throws in Node
  assert.equal(typeof A.prefersReducedMotion, 'function', 'art.js exports prefersReducedMotion');
  assert.equal(A.prefersReducedMotion(), false, 'art.prefersReducedMotion() defaults to false in Node');

  const world = L.createWorld({ seed: 11, round: 1 });
  const renderer = new A.Renderer(world.layout, 5);
  const gateA = world.layout.gates.find(g => g.id === 'A');
  assert.ok(gateA, 'layout must include gate A');

  // 2a. Default motion: crossing barrier stripes advance at <= 2 steps/s (G19, slowed from 6 steps/s)
  gateA.red = true;
  let gx0 = 1e9, gy0 = 1e9, gx1 = -1, gy1 = -1;
  for (const [x, y] of gateA.cells) {
    gx0 = Math.min(gx0, x * A.T);
    gy0 = Math.min(gy0, y * A.T);
    gx1 = Math.max(gx1, x * A.T + A.T - 1);
    gy1 = Math.max(gy1, y * A.T + A.T - 1);
  }
  const barrierRow = (frame) => sliceRegion(frame, gx0 - 3, gy0 - 1, (gx1 + 3) - (gx0 - 3) + 1, 1);

  let stripeTransitions = 0;
  let prevRow = null;
  // Sample 60 frames across [0s, 1s) at 60 Hz
  for (let i = 0; i < 60; i++) {
    const t = i / 60;
    const frame = renderer.draw({ time: t, reducedMotion: false, trains: [] });
    const row = barrierRow(frame);
    if (prevRow && !arraysEqual(prevRow, row)) stripeTransitions++;
    prevRow = row;
  }
  assert.ok(
    stripeTransitions >= 1 && stripeTransitions <= 2,
    `crossing barrier stripes must advance at <= 2 steps/s under default motion (got ${stripeTransitions} transitions in 1s)`
  );

  // 2b. Default motion: runaway wagon beacons flash at <= 1.5 Hz (G19, slowed from 3 Hz)
  gateA.red = false;
  const runaway = world.runaway;
  assert.ok(runaway && !runaway.coupled && !runaway.stopped, 'world has an active uncoupled runaway');
  const pose0 = L.carPoses(runaway)[0];
  const bx = Math.round(pose0.x * A.T) - 7;
  const by = Math.round(pose0.y * A.T) - 7;
  const countGold = (frame) => {
    let n = 0;
    for (let y = by; y <= by + 14; y++) {
      for (let x = bx; x <= bx + 14; x++) {
        if (frame.get(x, y) === A.P.gold) n++;
      }
    }
    return n;
  };

  let beaconCycles = 0;
  let prevLit = null;
  // Sample 2.0 seconds at 60 Hz (120 frames) to measure full on/off flash frequency
  for (let i = 0; i < 120; i++) {
    const t = i / 60;
    const frame = renderer.draw({ time: t, reducedMotion: false, trains: [runaway] });
    const lit = countGold(frame) > 0;
    if (prevLit === false && lit === true) beaconCycles++;
    prevLit = lit;
  }
  const beaconHz = beaconCycles / 2.0;
  assert.ok(
    beaconHz > 0 && beaconHz <= 1.5,
    `runaway wagon beacon must flash at <= 1.5 Hz under default motion (got ${beaconHz} Hz, ${beaconCycles} cycles in 2s)`
  );

  // 2c. Reduced motion via window.ConductedMotionSafety: signals, barriers, beacons, warning badges,
  //     and hint brackets all render steadily with zero frame-to-frame blinking
  const prevWin = globalThis.window;
  try {
    globalThis.window = {
      ConductedMotionSafety: { prefersReducedMotion: () => true }
    };
    assert.equal(A.prefersReducedMotion(), true, 'art.prefersReducedMotion() reads window.ConductedMotionSafety');

    const gateB = world.layout.gates.find(g => g.id === 'B');
    const hintSwitch = world.layout.switches[0];
    gateA.red = true;
    gateB.red = false;

    const sampleTimes = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875];
    const baseFrame = renderer.draw({
      time: sampleTimes[0],
      trains: [runaway],
      warnGates: new Set(['B']),
      hint: hintSwitch
    }).data.slice();

    // Verify runaway beacon is steadily lit (gold pixels present) under reduced motion
    assert.ok(countGold(renderer.frame) > 0, 'runaway beacon remains visibly lit (steady gold) under reduced motion');

    // Verify warning badge on open gate B has steady amber background pixels
    const [blx, bly] = gateB.cells[0];
    const badgePixels = sliceRegion(renderer.frame, blx * A.T + 18, bly * A.T - 11, 8, 7);
    assert.ok(badgePixels.includes(A.P.amber), 'warning gate badge renders steady amber under reduced motion');

    // Verify hint bracket renders steady gold pixels around hint switch
    const hx0 = hintSwitch.x * A.T - 2;
    const hy0 = hintSwitch.y * A.T - 2;
    assert.equal(renderer.frame.get(hx0, hy0), A.P.gold, 'hint bracket corner renders steady gold under reduced motion');

    for (let i = 1; i < sampleTimes.length; i++) {
      const nextFrame = renderer.draw({
        time: sampleTimes[i],
        trains: [runaway],
        warnGates: new Set(['B']),
        hint: hintSwitch
      }).data;
      assert.ok(
        arraysEqual(baseFrame, nextFrame),
        `reduced-motion frame at t=${sampleTimes[i]}s must match t=0s with no blinking signals, barriers, beacons, badges, or hint brackets`
      );
    }

    // Throwing ConductedMotionSafety falls back safely without throwing
    globalThis.window = {
      ConductedMotionSafety: { prefersReducedMotion() { throw new Error('boom'); } },
      matchMedia: () => ({ matches: false })
    };
    assert.equal(A.prefersReducedMotion(), false, 'art.prefersReducedMotion() recovers when controller throws');
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
}

// ---------------------------------------------------------------------------
// 3. js/dispatch/main.js: prefersReducedMotion helper, title attract pause/resume,
//    reduced-motion auto-pause, and crash canvas shake suppression
// ---------------------------------------------------------------------------
{
  // 3a. Defensive prefersReducedMotion() helper in Node and with fallbacks
  assert.equal(typeof M.prefersReducedMotion, 'function', 'main.js exports prefersReducedMotion');
  assert.equal(M.prefersReducedMotion(), false, 'prefersReducedMotion() returns false safely in Node');
  assert.equal(M.prefersReducedMotion(null), false);
  assert.equal(
    M.prefersReducedMotion({ ConductedMotionSafety: { prefersReducedMotion: () => true } }),
    true,
    'prefersReducedMotion() reads ConductedMotionSafety when present'
  );
  assert.equal(
    M.prefersReducedMotion({
      ConductedMotionSafety: { prefersReducedMotion: () => false },
      matchMedia: () => ({ matches: true })
    }),
    false,
    'ConductedMotionSafety explicit false overrides matchMedia'
  );
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    assert.equal(
      M.prefersReducedMotion({
        ConductedMotionSafety: { prefersReducedMotion() { throw new Error('broken'); } },
        matchMedia: () => ({ matches: true })
      }),
      true,
      'falls back to matchMedia when ConductedMotionSafety throws'
    );
  } finally {
    console.warn = origWarn;
  }
  assert.ok(warnings.some(args => String(args[0]).includes('ConductedMotionSafety')), 'logs warning on controller error');

  // 3b. Default motion: title attract loop runs, and Pause button / P key pause & resume it
  const env = mountDispatchShell({ initialMode: 'full' });
  assert.equal(env.api.mounted.getState().mode, 'title');
  assert.equal(env.api.mounted.getState().titlePaused, false, 'title attract loop runs by default under full motion');
  assert.equal(env.pauseBtn.textContent, 'Pause');
  assert.equal(env.pauseBtn.getAttribute('aria-pressed'), 'false');

  env.stepFrames(5);
  const clockAfterRun = env.api.mounted.getState().clock;
  assert.ok(clockAfterRun > 0, 'title attract loop advances clock while unpaused');

  // Click Pause button on title screen
  env.pauseBtn.dispatchEvent({ type: 'click', detail: 1 });
  assert.equal(env.api.mounted.getState().titlePaused, true, 'Pause button pauses title attract loop');
  assert.equal(env.pauseBtn.textContent, 'Resume');
  assert.equal(env.pauseBtn.getAttribute('aria-pressed'), 'true');
  env.stepFrames(10);
  assert.equal(env.api.mounted.getState().clock, clockAfterRun, 'clock does not advance while title attract loop is paused');

  // Click Pause button again to resume
  env.pauseBtn.dispatchEvent({ type: 'click', detail: 1 });
  assert.equal(env.api.mounted.getState().titlePaused, false, 'Pause button resumes title attract loop');
  assert.equal(env.pauseBtn.textContent, 'Pause');
  assert.equal(env.pauseBtn.getAttribute('aria-pressed'), 'false');
  env.stepFrames(5);
  assert.ok(env.api.mounted.getState().clock > clockAfterRun, 'clock advances again after resuming title attract loop');

  // Keyboard P pauses and resumes title attract loop when focus is on canvas/body
  env.document.activeElement = env.canvas;
  const clockBeforeP = env.api.mounted.getState().clock;
  env.window.dispatchEvent({ type: 'keydown', key: 'p', target: env.canvas });
  assert.equal(env.api.mounted.getState().titlePaused, true, 'P key pauses title attract loop');
  assert.equal(env.pauseBtn.getAttribute('aria-pressed'), 'true');
  env.stepFrames(5);
  assert.equal(env.api.mounted.getState().clock, clockBeforeP, 'clock freezes after P key pause');

  env.window.dispatchEvent({ type: 'keydown', key: 'P', target: env.canvas });
  assert.equal(env.api.mounted.getState().titlePaused, false, 'P key resumes title attract loop');
  assert.equal(env.pauseBtn.getAttribute('aria-pressed'), 'false');

  // Keyboard guard remains intact: P on a focused interactive element does NOT toggle pause
  const inputEl = env.makeElement('input', {});
  env.document.activeElement = inputEl;
  env.window.dispatchEvent({ type: 'keydown', key: 'p', target: inputEl });
  assert.equal(env.api.mounted.getState().titlePaused, false, 'keyboard guard still blocks P on focused input');

  // Toggling reduced motion on via #motion-toggle while on title screen pauses attract loop cleanly
  env.motionToggle.dispatchEvent({ type: 'click' });
  assert.equal(env.motionController.prefersReducedMotion(), true, '#motion-toggle click enables reduced motion');
  assert.equal(env.motionToggle.getAttribute('aria-pressed'), 'true', '#motion-toggle syncs aria-pressed="true"');
  assert.equal(env.motionLabel.textContent, 'Motion reduced', '#motion-toggle updates label text');
  assert.equal(env.api.mounted.getState().titlePaused, true, 'enabling reduced motion on title screen pauses attract loop');
  assert.equal(env.pauseBtn.textContent, 'Resume');
  assert.equal(env.pauseBtn.getAttribute('aria-pressed'), 'true');

  // 3c. Reduced motion active on load: title attract loop starts paused
  const reducedEnv = mountDispatchShell({ initialMode: 'reduce' });
  assert.equal(reducedEnv.api.mounted.getState().mode, 'title');
  assert.equal(reducedEnv.api.mounted.getState().titlePaused, true, 'title attract loop starts paused when reduced motion is active');
  assert.equal(reducedEnv.pauseBtn.textContent, 'Resume');
  assert.equal(reducedEnv.pauseBtn.getAttribute('aria-pressed'), 'true');
  reducedEnv.stepFrames(10);
  assert.equal(reducedEnv.api.mounted.getState().clock, 0, 'title clock stays at 0 across frames when started paused');

  // 3d. Crash canvas shake suppressed under reduced motion, active under full motion
  reducedEnv.startBtn.dispatchEvent({ type: 'click', detail: 1 });
  reducedEnv.stepFrames(1);
  assert.equal(reducedEnv.api.mounted.getState().mode, 'play');
  reducedEnv.api.mounted.juice.onEvent({ type: 'crash', x: 9, y: 5, why: 'collision' }, {});
  reducedEnv.stepFrames(1);
  assert.equal(reducedEnv.canvas.style.transform, '', 'crash canvas shake is suppressed under reduced motion');

  const fullEnv = mountDispatchShell({ initialMode: 'full' });
  fullEnv.startBtn.dispatchEvent({ type: 'click', detail: 1 });
  fullEnv.stepFrames(1);
  fullEnv.api.mounted.juice.onEvent({ type: 'crash', x: 9, y: 5, why: 'collision' }, {});
  fullEnv.stepFrames(1);
  assert.ok(
    fullEnv.canvas.style.transform.startsWith('translate('),
    `full motion applies crash canvas shake transform (got ${JSON.stringify(fullEnv.canvas.style.transform)})`
  );

  // 3e. Shell audio & visual feedback: start chime, round-tonic pause/resume,
  //     caught music stop + fanfare timer cancellation, reverse steam, and round transition
  const fbEnv = mountDispatchShell({ initialMode: 'full', spySound: true, spyParticles: true });
  fbEnv.startBtn.dispatchEvent({ type: 'click', detail: 1 });
  assert.equal(
    fbEnv.soundLog.filter(e => e.op === 'fx' && e.name === 'start').length,
    1,
    'startGame fires sound.fx("start") once per new game'
  );
  assert.ok(
    fbEnv.api.mounted.juice.getRenderState().transition != null,
    'newRound starts a fade-in transition under full motion'
  );

  // Reversing emits steam smoke particles in normal motion.
  fbEnv.emittedParticles.length = 0;
  fbEnv.api.mounted.getWorld().player.speed = 0;
  fbEnv.window.dispatchEvent({ type: 'keydown', key: 'r', target: fbEnv.canvas });
  fbEnv.stepFrames(1);
  assert.ok(
    fbEnv.emittedParticles.some(p => p.kind === 'smoke'),
    'reversing emits locomotive steam smoke particles under full motion'
  );

  // Caught stops music before whistle, schedules clear fanfare, and cancels it when advancing to round 2.
  fbEnv.soundLog.length = 0;
  fbEnv.api.mounted.getWorld().events.push({ type: 'caught' });
  fbEnv.stepFrames(1);
  const stopIdx = fbEnv.soundLog.findIndex(e => e.op === 'stop');
  const whistleIdx = fbEnv.soundLog.findIndex(e => e.op === 'fx' && e.name === 'whistle');
  assert.ok(stopIdx !== -1 && whistleIdx > stopIdx, 'caught stops active music before playing whistle');
  assert.equal(fbEnv.pendingTimers.size, 1, 'caught schedules a pending clear fanfare timer');

  // Advance through the clear hold (3.2s -> ~195 frames) into round 2 without firing the timer.
  fbEnv.stepFrames(200);
  assert.equal(fbEnv.pendingTimers.size, 0, 'newRound cancels any pending clear fanfare timer');
  assert.equal(fbEnv.api.mounted.getState().mode, 'play');

  // Pause & resume on round 2 plays pause/resume cues and preserves round 2 tonic (60, not 57).
  fbEnv.soundLog.length = 0;
  fbEnv.api.mounted.togglePause();
  assert.ok(fbEnv.soundLog.some(e => e.op === 'stop'), 'pausing stops music');
  assert.ok(fbEnv.soundLog.some(e => e.op === 'fx' && e.name === 'pause'), 'pausing plays pause cue');
  fbEnv.api.mounted.togglePause();
  assert.ok(fbEnv.soundLog.some(e => e.op === 'fx' && e.name === 'resume'), 'resuming plays resume cue');
  const resumePlay = fbEnv.soundLog.find(e => e.op === 'play');
  assert.ok(resumePlay, 'resuming restarts music');
  assert.equal(resumePlay.tonic, M.roundTonic(2), 'resuming on round 2 preserves round 2 tonic (60)');

  // Under reduced motion, newRound suppresses transition and reversing emits zero steam particles.
  const redFbEnv = mountDispatchShell({ initialMode: 'reduce', spySound: true, spyParticles: true });
  redFbEnv.startBtn.dispatchEvent({ type: 'click', detail: 1 });
  assert.equal(
    redFbEnv.api.mounted.juice.getRenderState().transition,
    null,
    'newRound cuts directly with zero transition under reduced motion'
  );
  redFbEnv.emittedParticles.length = 0;
  redFbEnv.api.mounted.getWorld().player.speed = 0;
  redFbEnv.window.dispatchEvent({ type: 'keydown', key: 'r', target: redFbEnv.canvas });
  redFbEnv.stepFrames(1);
  assert.equal(
    redFbEnv.emittedParticles.filter(p => p.kind === 'smoke').length,
    0,
    'reversing emits zero steam particles under reduced motion'
  );
  assert.ok(
    redFbEnv.soundLog.some(e => e.op === 'fx' && e.name === 'reverse'),
    'reversing still plays audio cue under reduced motion'
  );
}

console.log('runaway-motion-safety tests passed');
