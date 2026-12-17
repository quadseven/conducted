// Unit and integration tests for js/shared/motion-safety.js, Copper's
// options menu Reduced Motion wiring, and index.html / copper/index.html
// script load order and toggle button markup (indexOf scanning, no HTML regexes).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const MotionSafety = require(path.join(ROOT, 'js', 'shared', 'motion-safety.js'));
const H = require(path.join(ROOT, 'copper', 'tests', 'harness.js'));

function makeStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    map,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function makeModernMql(initialMatches) {
  const listeners = new Set();
  const mql = {
    matches: !!initialMatches,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener(type, fn) {
      if (type === 'change') listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'change') listeners.delete(fn);
    },
    emitChange(nextMatches) {
      mql.matches = !!nextMatches;
      for (const fn of Array.from(listeners)) fn({ matches: mql.matches, media: mql.media });
    },
    listenerCount() { return listeners.size; },
  };
  return mql;
}

function makeLegacyMql(initialMatches) {
  const listeners = new Set();
  const mql = {
    matches: !!initialMatches,
    media: '(prefers-reduced-motion: reduce)',
    addListener(fn) { listeners.add(fn); },
    removeListener(fn) { listeners.delete(fn); },
    emitChange(nextMatches) {
      mql.matches = !!nextMatches;
      for (const fn of Array.from(listeners)) fn({ matches: mql.matches, media: mql.media });
    },
    listenerCount() { return listeners.size; },
  };
  return mql;
}

function makeMockDocument() {
  const dataset = {};
  const attrs = {};
  return {
    documentElement: {
      dataset,
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    },
    querySelectorAll() { return []; },
    getElementById() { return null; },
  };
}

function makeMockButton(id) {
  const attrs = { type: 'button', 'aria-pressed': 'false' };
  const handlers = new Map();
  const labelEl = { textContent: 'Reduce motion' };
  return {
    id: id || 'motion-toggle',
    labelEl,
    attrs,
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    querySelector(sel) { return sel === '[data-motion-label]' ? labelEl : null; },
    addEventListener(type, fn) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (handlers.has(type)) handlers.get(type).delete(fn);
    },
    click() {
      for (const fn of Array.from(handlers.get('click') || [])) fn({ type: 'click', target: this });
    },
  };
}

// 1. Mode resolution: auto, reduce, full, invalid mode handling
{
  const mql = makeModernMql(false);
  const doc = makeMockDocument();
  const storage = makeStorage();
  const ctrl = MotionSafety.createMotionSafety({
    window: { matchMedia: () => mql },
    document: doc,
    storage,
  });

  assert.equal(ctrl.getMode(), 'auto');
  assert.equal(ctrl.prefersReducedMotion(), false);
  assert.equal(doc.documentElement.dataset.reducedMotion, 'false');

  assert.equal(ctrl.setMode('reduce'), true);
  assert.equal(ctrl.getMode(), 'reduce');
  assert.equal(ctrl.prefersReducedMotion(), true);
  assert.equal(doc.documentElement.dataset.reducedMotion, 'true');
  assert.equal(storage.getItem(MotionSafety.STORAGE_KEY), 'reduce');

  assert.equal(ctrl.setMode('full'), true);
  assert.equal(ctrl.getMode(), 'full');
  assert.equal(ctrl.prefersReducedMotion(), false);
  assert.equal(doc.documentElement.dataset.reducedMotion, 'false');
  assert.equal(storage.getItem(MotionSafety.STORAGE_KEY), 'full');

  // Invalid mode is rejected without mutating state or storage
  assert.equal(ctrl.setMode('invalid-mode'), false);
  assert.equal(ctrl.getMode(), 'full');
  assert.equal(storage.getItem(MotionSafety.STORAGE_KEY), 'full');

  assert.equal(ctrl.setMode('auto'), true);
  assert.equal(ctrl.getMode(), 'auto');
  assert.equal(ctrl.prefersReducedMotion(), false);
  ctrl.destroy();
}

// 2. Live matchMedia change events via modern addEventListener
{
  const mql = makeModernMql(false);
  const doc = makeMockDocument();
  const ctrl = MotionSafety.createMotionSafety({
    window: { matchMedia: () => mql },
    document: doc,
    storage: makeStorage(),
  });
  const events = [];
  const unsub = ctrl.subscribe(snap => events.push(snap));

  assert.equal(mql.listenerCount(), 1);
  mql.emitChange(true);
  assert.equal(ctrl.prefersReducedMotion(), true);
  assert.equal(doc.documentElement.dataset.reducedMotion, 'true');
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], { mode: 'auto', reduced: true, osReduced: true });

  // Override to 'full' ignores OS reduced motion
  ctrl.setMode('full');
  assert.equal(ctrl.prefersReducedMotion(), false);
  assert.equal(doc.documentElement.dataset.reducedMotion, 'false');

  const countBefore = events.length;
  mql.emitChange(false);
  assert.equal(ctrl.prefersReducedMotion(), false);
  assert.equal(events.length, countBefore);

  // Override to 'reduce' stays true even when OS flips, without spurious notifications
  ctrl.setMode('reduce');
  assert.equal(ctrl.prefersReducedMotion(), true);
  assert.equal(doc.documentElement.dataset.reducedMotion, 'true');

  const countBeforeReduceOsChange = events.length;
  mql.emitChange(true);
  mql.emitChange(false);
  assert.equal(ctrl.prefersReducedMotion(), true);
  assert.equal(doc.documentElement.dataset.reducedMotion, 'true');
  assert.equal(events.length, countBeforeReduceOsChange);

  unsub();
  unsub(); // idempotent
  ctrl.destroy();
  assert.equal(mql.listenerCount(), 0);
}

// 3. Legacy MediaQueryList addListener / removeListener fallback (older Safari)
{
  const mql = makeLegacyMql(true);
  const doc = makeMockDocument();
  const ctrl = MotionSafety.createMotionSafety({
    window: { matchMedia: () => mql },
    document: doc,
    storage: makeStorage(),
  });

  assert.equal(ctrl.prefersReducedMotion(), true);
  assert.equal(doc.documentElement.dataset.reducedMotion, 'true');
  assert.equal(mql.listenerCount(), 1);

  const seen = [];
  ctrl.subscribe(snap => seen.push(snap));
  mql.emitChange(false);
  assert.equal(ctrl.prefersReducedMotion(), false);
  assert.equal(doc.documentElement.dataset.reducedMotion, 'false');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].reduced, false);

  ctrl.destroy();
  assert.equal(mql.listenerCount(), 0);
}

// 4. Defensive guards: missing/throwing matchMedia, throwing localStorage, invalid stored values
{
  const doc = makeMockDocument();
  const throwingStorage = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
  };
  const throwingWin = {
    matchMedia() { throw new Error('matchMedia unavailable'); },
  };

  const ctrl = MotionSafety.createMotionSafety({
    window: throwingWin,
    document: doc,
    storage: throwingStorage,
  });
  assert.equal(ctrl.getMode(), 'auto');
  assert.equal(ctrl.prefersReducedMotion(), false);
  assert.equal(ctrl.setMode('reduce'), true);
  assert.equal(ctrl.prefersReducedMotion(), true);
  assert.equal(doc.documentElement.dataset.reducedMotion, 'true');
  ctrl.destroy();

  // Absent window/document/storage (Node environment)
  const headless = MotionSafety.createMotionSafety({ window: null, document: null, storage: null });
  assert.equal(headless.getMode(), 'auto');
  assert.equal(headless.prefersReducedMotion(), false);
  assert.equal(headless.toggleReducedMotion(), true);
  assert.equal(headless.getMode(), 'reduce');
  assert.equal(headless.toggleReducedMotion(), false);
  assert.equal(headless.getMode(), 'full');
  headless.destroy();

  // Persistence across instances and invalid stored value fallback
  const sharedStorage = makeStorage({ [MotionSafety.STORAGE_KEY]: 'reduce' });
  const restored = MotionSafety.createMotionSafety({
    window: { matchMedia: () => makeModernMql(false) },
    document: makeMockDocument(),
    storage: sharedStorage,
  });
  assert.equal(restored.getMode(), 'reduce');
  assert.equal(restored.prefersReducedMotion(), true);
  restored.destroy();

  const corruptStorage = makeStorage({ [MotionSafety.STORAGE_KEY]: 'unknown-value' });
  const fallback = MotionSafety.createMotionSafety({
    window: { matchMedia: () => makeModernMql(false) },
    document: makeMockDocument(),
    storage: corruptStorage,
  });
  assert.equal(fallback.getMode(), 'auto');
  fallback.destroy();
}

// 5. toggleReducedMotion, subscribe error isolation, syncToggleButton, bindToggleButton, announcer
{
  const mql = makeModernMql(true);
  const doc = makeMockDocument();
  const announcements = [];
  const announcer = {
    announcePolite(msg, opts) { announcements.push({ msg, opts }); return true; },
  };
  const ctrl = MotionSafety.createMotionSafety({
    window: { matchMedia: () => mql, ConductedA11yAnnouncer: announcer },
    document: doc,
    storage: makeStorage(),
  });

  // Subscriber error isolation
  let goodCalls = 0;
  ctrl.subscribe(() => { throw new Error('broken listener'); });
  ctrl.subscribe(() => { goodCalls++; });

  const btn = makeMockButton('motion-toggle');
  const unbind = ctrl.bindToggleButton(btn);
  // OS reduced motion starts true -> button synced on bind without announcing
  assert.equal(btn.getAttribute('aria-pressed'), 'true');
  assert.equal(btn.labelEl.textContent, 'Motion reduced');
  assert.equal(announcements.length, 0);

  // Clicking toggles from OS-true auto -> 'full' (false) and announces
  btn.click();
  assert.equal(ctrl.getMode(), 'full');
  assert.equal(ctrl.prefersReducedMotion(), false);
  assert.equal(btn.getAttribute('aria-pressed'), 'false');
  assert.equal(btn.labelEl.textContent, 'Reduce motion');
  assert.equal(doc.documentElement.dataset.reducedMotion, 'false');
  assert.equal(goodCalls, 1);
  assert.equal(announcements.length, 1);
  assert.equal(announcements[0].msg, 'Reduced motion disabled');
  assert.equal(announcements[0].opts.force, true);

  // Clicking again toggles 'full' -> 'reduce' (true) and announces
  btn.click();
  assert.equal(ctrl.getMode(), 'reduce');
  assert.equal(ctrl.prefersReducedMotion(), true);
  assert.equal(btn.getAttribute('aria-pressed'), 'true');
  assert.equal(btn.labelEl.textContent, 'Motion reduced');
  assert.equal(announcements.length, 2);
  assert.equal(announcements[1].msg, 'Reduced motion enabled');

  // External mode change syncs the bound button automatically
  ctrl.setMode('full');
  assert.equal(btn.getAttribute('aria-pressed'), 'false');
  assert.equal(btn.labelEl.textContent, 'Reduce motion');

  unbind();
  btn.click();
  assert.equal(ctrl.getMode(), 'full'); // unbound button no longer toggles
  ctrl.destroy();
}

// 6. Copper options menu integration (with and without ConductedMotionSafety)
{
  const h = H.load();
  const CD = h.CD;
  assert.ok(h.ctx.ConductedMotionSafety, 'Copper harness loads ConductedMotionSafety');
  assert.equal(h.ctx.ConductedMotionSafety.getMode(), 'auto');

  // Verify Reduced Motion label fits inside options menu width (w: 150, text starts at x+15)
  assert.ok(CD.font.measure('REDUCED MOTION: AUTO') <= 130, 'REDUCED MOTION: AUTO fits inside options window');

  CD.engine.spawn(CD.menu.options(), 'motion-options');
  h.step(2);
  const items0 = Array.from(h.top().items);
  assert.ok(items0.includes('REDUCED MOTION: AUTO'), 'options menu shows REDUCED MOTION: AUTO initially');

  // Move to index 4 (REDUCED MOTION) and cycle AUTO -> ON (reduce) -> OFF (full) -> AUTO
  h.press('down'); // 1 MUSIC
  h.press('down'); // 2 SFX
  h.press('down'); // 3 BATTLE ANIMS
  h.press('down'); // 4 REDUCED MOTION
  assert.equal(h.top().i, 4);

  h.press('a');
  assert.equal(h.ctx.ConductedMotionSafety.getMode(), 'reduce');
  assert.equal(h.ctx.ConductedMotionSafety.prefersReducedMotion(), true);
  assert.equal(h.store.get(MotionSafety.STORAGE_KEY), 'reduce');
  assert.equal(h.top().items[4], 'REDUCED MOTION: ON');

  h.press('a');
  assert.equal(h.ctx.ConductedMotionSafety.getMode(), 'full');
  assert.equal(h.ctx.ConductedMotionSafety.prefersReducedMotion(), false);
  assert.equal(h.store.get(MotionSafety.STORAGE_KEY), 'full');
  assert.equal(h.top().items[4], 'REDUCED MOTION: OFF');

  h.press('a');
  assert.equal(h.ctx.ConductedMotionSafety.getMode(), 'auto');
  assert.equal(h.store.get(MotionSafety.STORAGE_KEY), 'auto');
  assert.equal(h.top().items[4], 'REDUCED MOTION: AUTO');

  // Close options menu cleanly with B
  h.press('b');
  assert.equal(h.top(), undefined);

  // Fallback when ConductedMotionSafety is absent
  h.ctx.ConductedMotionSafety = null;
  CD.engine.spawn(CD.menu.options(), 'motion-options-fallback');
  h.step(2);
  assert.equal(h.top().items[4], 'REDUCED MOTION: OFF');
  h.press('down'); h.press('down'); h.press('down'); h.press('down');
  h.press('a');
  assert.equal(CD.state.options.reducedMotion, true);
  assert.equal(h.top().items[4], 'REDUCED MOTION: ON');
  h.press('b');
}

// 7. HTML markup & script load order checks (indexOf-only, no HTML regexes)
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

function extractScripts(html) {
  const lower = html.toLowerCase();
  const srcs = [];
  let pos = 0;
  while ((pos = lower.indexOf('<script', pos)) !== -1) {
    const end = lower.indexOf('>', pos);
    if (end === -1) break;
    const tag = html.slice(pos, end + 1);
    const src = readAttr(tag, 'src');
    if (src !== null) srcs.push(src);
    pos = end + 1;
  }
  return srcs;
}

function findTagById(html, tagName, idValue) {
  const lower = html.toLowerCase();
  const open = '<' + tagName.toLowerCase();
  let pos = 0;
  while ((pos = lower.indexOf(open, pos)) !== -1) {
    const end = lower.indexOf('>', pos);
    if (end === -1) break;
    const tag = html.slice(pos, end + 1);
    if (readAttr(tag, 'id') === idValue) return { tag, start: pos, end };
    pos = end + 1;
  }
  return null;
}

const pages = [
  {
    file: path.join(ROOT, 'index.html'),
    label: 'index.html',
    motionScript: 'js/shared/motion-safety.js',
    firstCopperScript: 'copper/src/core/gfx.js',
    focusCss: 'focus-tokens.css',
  },
  {
    file: path.join(ROOT, 'copper', 'index.html'),
    label: 'copper/index.html',
    motionScript: '../js/shared/motion-safety.js',
    firstCopperScript: 'src/core/gfx.js',
    focusCss: '../focus-tokens.css',
  },
];

for (const page of pages) {
  const html = fs.readFileSync(page.file, 'utf8');
  const scripts = extractScripts(html);
  const motionIdx = scripts.indexOf(page.motionScript);
  const copperIdx = scripts.indexOf(page.firstCopperScript);
  assert.ok(motionIdx !== -1, `${page.label} loads ${page.motionScript}`);
  assert.ok(copperIdx !== -1, `${page.label} loads ${page.firstCopperScript}`);
  assert.ok(motionIdx < copperIdx, `${page.label} loads motion-safety.js before Copper game scripts`);

  assert.ok(html.indexOf(`href="${page.focusCss}"`) !== -1, `${page.label} links ${page.focusCss}`);

  const topBarStart = html.indexOf('<header id="top-bar">');
  const topBarEnd = html.indexOf('</header>', topBarStart);
  assert.ok(topBarStart !== -1 && topBarEnd !== -1, `${page.label} has #top-bar header`);

  const btn = findTagById(html, 'button', 'motion-toggle');
  assert.ok(btn, `${page.label} has #motion-toggle button`);
  assert.ok(btn.start > topBarStart && btn.end < topBarEnd, `${page.label} places #motion-toggle inside #top-bar`);
  assert.equal(readAttr(btn.tag, 'type'), 'button', `${page.label} #motion-toggle has type="button"`);
  assert.equal(readAttr(btn.tag, 'aria-pressed'), 'false', `${page.label} #motion-toggle has aria-pressed="false"`);
  assert.ok(btn.tag.indexOf('data-motion-toggle') !== -1, `${page.label} #motion-toggle has data-motion-toggle`);

  const labelSpan = findTagById(html, 'span', 'motion-toggle-label');
  assert.ok(labelSpan, `${page.label} has #motion-toggle-label`);
  assert.ok(labelSpan.tag.indexOf('data-motion-label') !== -1, `${page.label} #motion-toggle-label has data-motion-label`);
}

// 8. Shared ambientClock and flashSafePulse helpers (WCAG 2.2 SC 2.2.2 & SC 2.3.1)
{
  const mql = makeModernMql(false);
  const ctrl = MotionSafety.createMotionSafety({
    window: { matchMedia: () => mql },
    document: makeMockDocument(),
    storage: makeStorage(),
  });

  assert.equal(MotionSafety.MAX_FLASH_SAFE_HZ, 2, 'MAX_FLASH_SAFE_HZ is 2 Hz (< 3 Hz WCAG limit)');
  assert.equal(typeof MotionSafety.ambientClock, 'function', 'default export exposes ambientClock');
  assert.equal(typeof MotionSafety.flashSafePulse, 'function', 'default export exposes flashSafePulse');

  // ambientClock: passes through finite values in full motion, returns 0 in reduced motion
  assert.equal(ctrl.ambientClock(42), 42);
  assert.equal(ctrl.ambientClock(1.75), 1.75);
  assert.equal(ctrl.ambientClock(NaN), 0);
  assert.equal(ctrl.ambientClock(undefined), 0);

  ctrl.setMode('reduce');
  assert.equal(ctrl.ambientClock(42), 0);
  assert.equal(ctrl.ambientClock(1.75), 0);

  // Live OS matchMedia change updates ambientClock immediately in auto mode
  ctrl.setMode('auto');
  assert.equal(ctrl.ambientClock(120), 120);
  mql.emitChange(true);
  assert.equal(ctrl.ambientClock(120), 0);
  mql.emitChange(false);
  assert.equal(ctrl.ambientClock(120), 120);

  // flashSafePulse: static 0 under reduced motion; capped at <= 2 Hz under full motion
  ctrl.setMode('reduce');
  for (let f = 0; f <= 60; f++) {
    assert.equal(ctrl.flashSafePulse(f / 60, 9), 0, 'reduced motion flashSafePulse stays static at 0');
  }

  ctrl.setMode('full');
  let transitions = 0;
  let prev = ctrl.flashSafePulse(0, 9);
  for (let f = 1; f < 60; f++) {
    const cur = ctrl.flashSafePulse(f / 60, 9);
    assert.ok(cur === 0 || cur === 1, 'flashSafePulse returns binary 0/1');
    if (cur !== prev) transitions++;
    prev = cur;
  }
  const flashHz = transitions / 2;
  assert.ok(flashHz > 0 && flashHz <= 2, `flashSafePulse caps 9 Hz request to <= 2 Hz (got ${flashHz} Hz)`);
  assert.equal(ctrl.flashSafePulse(0.3, 0), 0, 'hz <= 0 returns static 0');
  assert.equal(ctrl.flashSafePulse(-1, 2), 0, 'negative elapsed time clamps to 0');
  ctrl.destroy();
}

console.log('motion-safety.test: ok');
