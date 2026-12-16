// Unit and integration tests for Runaway Junction signal/gate accessibility:
// - WCAG 2.2 (https://www.w3.org/TR/WCAG22/) SC 1.4.1 Use of Color (G14):
//   visible non-color state cues (STR/DIV for points, OPEN/SHUT/WARN for gates).
// - WCAG 2.2 SC 2.5.3 Label in Name (G208):
//   switch/gate panel buttons omit overriding static aria-label and use .sr-only
//   context prefixes so accessible names always contain visible text across states.
// - WCAG 2.2 SC 4.1.2 Name, Role, Value (G108):
//   aria-pressed sync on points, gates, and startup #rj-mute from localStorage.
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

function extractSrOnlyText(inner) {
  const lower = inner.toLowerCase();
  const marker = lower.indexOf('class="sr-only"');
  if (marker === -1) return null;
  const openEnd = lower.indexOf('>', marker);
  if (openEnd === -1) return null;
  const closeStart = lower.indexOf('</', openEnd + 1);
  if (closeStart === -1) return null;
  return inner.slice(openEnd + 1, closeStart);
}

function stripMarkup(html) {
  let out = '';
  let inTag = false;
  for (let i = 0; i < html.length; i++) {
    const ch = html[i];
    if (ch === '<') inTag = true;
    else if (ch === '>') inTag = false;
    else if (!inTag) out += ch;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function stripSrOnlySpans(inner) {
  const lower = inner.toLowerCase();
  const marker = lower.indexOf('class="sr-only"');
  if (marker === -1) return inner;
  const tagStart = lower.lastIndexOf('<span', marker);
  const closeStart = lower.indexOf('</span>', marker);
  if (tagStart === -1 || closeStart === -1) return inner;
  return inner.slice(0, tagStart) + inner.slice(closeStart + 7);
}

function extractCssRuleBlock(css, selector) {
  const idx = css.indexOf(selector);
  if (idx === -1) return null;
  const open = css.indexOf('{', idx + selector.length);
  if (open === -1) return null;
  const close = css.indexOf('}', open + 1);
  if (close === -1) return null;
  return css.slice(open + 1, close);
}

function normalizeCssDecls(block) {
  return block
    .split(';')
    .map(part => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .sort();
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
    [{ type: 'button', 'data-act': 'points-1', 'aria-pressed': 'false' }, 'STR'],
    [{ type: 'button', 'data-act': 'points-2', 'aria-pressed': 'false' }, 'STR'],
    [{ type: 'button', 'data-act': 'points-3', 'aria-pressed': 'false' }, 'STR'],
    [{ type: 'button', 'data-act': 'gate-A', 'aria-pressed': 'false' }, 'OPEN'],
    [{ type: 'button', 'data-act': 'gate-B', 'aria-pressed': 'false' }, 'OPEN'],
    [{ type: 'button', 'data-act': 'gate-C', 'aria-pressed': 'false' }, 'OPEN']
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

test('runaway.html exposes sr-only label prefixes, aria-pressed, visible non-color state cues, polite #rj-msg, and >= 44px panel targets (WCAG 2.2 SC 1.4.1, 2.5.3, 4.1.2, 4.1.3)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'runaway.html'), 'utf8');
  const focusCss = fs.readFileSync(path.join(ROOT, 'focus-tokens.css'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

  const focusSrOnly = extractCssRuleBlock(focusCss, '.sr-only');
  const stylesSrOnly = extractCssRuleBlock(stylesCss, '.sr-only');
  assert.ok(focusSrOnly, 'focus-tokens.css defines shared .sr-only utility');
  assert.deepEqual(
    normalizeCssDecls(focusSrOnly),
    normalizeCssDecls(stylesSrOnly),
    'focus-tokens.css .sr-only matches styles.css .sr-only identically'
  );

  const panelButtonCss = extractCssRuleBlock(html, '.panel button');
  assert.ok(panelButtonCss && panelButtonCss.includes('position: relative'), '.panel button anchors absolutely positioned .sr-only spans with position: relative');

  const buttons = extractButtonElements(html);

  const expectedPanel = [
    ['points-1', 'Points ', '1', 'STR'],
    ['points-2', 'Points ', '2', 'STR'],
    ['points-3', 'Points ', '3', 'STR'],
    ['gate-A', 'Gate ', 'A', 'OPEN'],
    ['gate-B', 'Gate ', 'B', 'OPEN'],
    ['gate-C', 'Gate ', 'C', 'OPEN']
  ];

  for (const [act, srPrefix, visibleKey, cue] of expectedPanel) {
    const b = buttons.find(el => readAttr(el.openTag, 'data-act') === act);
    assert.ok(b, `expected panel button [data-act="${act}"]`);
    assert.equal(readAttr(b.openTag, 'aria-label'), null, `[data-act="${act}"] omits overriding static aria-label`);
    assert.equal(readAttr(b.openTag, 'aria-pressed'), 'false', `[data-act="${act}"] initializes aria-pressed="false"`);
    assert.equal(extractSrOnlyText(b.inner), srPrefix, `[data-act="${act}"] renders .sr-only prefix ${JSON.stringify(srPrefix)} with trailing space`);
    assert.equal(extractStateCueText(b.inner), cue, `[data-act="${act}"] renders visible non-color cue "${cue}"`);
    const accessibleName = stripMarkup(b.inner);
    const visibleLabel = stripMarkup(stripSrOnlySpans(b.inner));
    assert.equal(visibleLabel, `${visibleKey} ${cue}`, `[data-act="${act}"] visible label is "${visibleKey} ${cue}"`);
    assert.equal(accessibleName, `${srPrefix}${visibleKey} ${cue}`, `[data-act="${act}"] accessible name is "${srPrefix}${visibleKey} ${cue}"`);
    assert.ok(accessibleName.includes(visibleLabel), `[data-act="${act}"] accessible name contains visible label (WCAG 2.2 SC 2.5.3)`);
  }

  const msgTag = extractElementOpenTagById(html, 'rj-msg');
  assert.ok(msgTag, 'expected #rj-msg status live region');
  assert.equal(readAttr(msgTag, 'role'), 'status', '#rj-msg has role="status"');
  assert.equal(readAttr(msgTag, 'aria-live'), 'polite', '#rj-msg has aria-live="polite"');

  assert.ok(html.includes('minmax(44px, 1fr)'), '.panel preserves >= 44px tap target column minimum');
});

test('dynamically generated panel buttons satisfy Label in Name across all yards and states (WCAG 2.2 SC 2.5.3)', () => {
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
  function makeNode(tag, attrs) {
    const listeners = new Map();
    const attrMap = new Map(Object.entries(attrs || {}));
    const childNodes = [];
    const styleProps = new Map();
    let ownText = '';
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      id: attrMap.get('id') || '',
      childNodes,
      get children() { return childNodes.filter(n => n.nodeType === 1); },
      get textContent() {
        if (childNodes.length === 0) return ownText;
        return childNodes.map(n => n.textContent).join('');
      },
      set textContent(val) {
        childNodes.length = 0;
        ownText = String(val);
      },
      style: {
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; }
      },
      classList: makeClassList(),
      width: 320,
      height: 192,
      get ownerDocument() { return docRef; },
      getAttribute(name) { return attrMap.has(name) ? attrMap.get(name) : null; },
      setAttribute(name, val) {
        attrMap.set(name, String(val));
        if (name === 'id') el.id = String(val);
        if (name === 'class') {
          for (const cls of String(val).split(/\s+/).filter(Boolean)) el.classList.add(cls);
        }
      },
      appendChild(child) { childNodes.push(child); return child; },
      replaceChildren(...nodes) { childNodes.length = 0; ownText = ''; for (const n of nodes) childNodes.push(n); },
      querySelector(sel) {
        if (sel === '[data-state]') return el.children.find(c => c.getAttribute('data-state') !== null) || null;
        if (sel === '.sr-only') return el.children.find(c => c.classList.contains('sr-only') || c.getAttribute('class') === 'sr-only') || null;
        if (sel === '[data-yard-best]') return el.children.find(c => c.getAttribute('data-yard-best') !== null) || null;
        return null;
      },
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

  function accessibleNameOf(btn) {
    assert.equal(btn.getAttribute('aria-label'), null, `${btn.getAttribute('data-act')} must not set static aria-label`);
    return btn.textContent.replace(/\s+/g, ' ').trim();
  }

  function visibleLabelOf(btn) {
    return btn.childNodes
      .filter(n => !(n.nodeType === 1 && (n.classList.contains('sr-only') || n.getAttribute('class') === 'sr-only')))
      .map(n => n.textContent)
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const byId = new Map();
  const register = el => { if (el.id) byId.set(el.id, el); return el; };

  register(makeNode('canvas', { id: 'rj-canvas' }));
  const body = makeNode('body', {});
  const panelEl = register(makeNode('div', { id: 'rj-panel' }));
  for (const id of ['rj-round', 'rj-score', 'rj-best', 'rj-ontime', 'rj-engine', 'rj-engine-bar', 'rj-runaway', 'rj-runaway-bar', 'rj-msg']) {
    register(makeNode('span', { id }));
  }

  const holdButtons = [
    makeNode('button', { type: 'button', 'data-hold': 'brake' }),
    makeNode('button', { type: 'button', 'data-hold': 'power' })
  ];
  const staticActButtons = [
    makeNode('button', { type: 'button', 'data-act': 'start' }),
    makeNode('button', { type: 'button', 'data-act': 'pause', 'aria-pressed': 'false' }),
    register(makeNode('button', { type: 'button', 'data-act': 'mute', id: 'rj-mute', 'aria-pressed': 'false' })),
    makeNode('button', { type: 'button', 'data-act': 'next' }),
    makeNode('button', { type: 'button', 'data-act': 'reverse' })
  ];
  const yardButtons = L.YARDS.map((y, idx) => {
    const b = makeNode('button', { type: 'button', 'data-yard': y.id, 'aria-pressed': idx === 0 ? 'true' : 'false' });
    const bestEl = makeNode('small', { 'data-yard-best': y.id });
    bestEl.textContent = 'Best 0';
    b.appendChild(bestEl);
    return b;
  });

  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = [];

  const document = {
    hidden: false,
    body,
    activeElement: body,
    createElement(tag) { return makeNode(tag, {}); },
    createTextNode(text) { return { nodeType: 3, textContent: String(text) }; },
    getElementById(id) { return byId.get(id) || null; },
    querySelectorAll(sel) {
      if (sel === '[data-hold]') return holdButtons;
      if (sel === '[data-act]') return staticActButtons.concat(panelEl.children);
      if (sel === '[data-yard]') return yardButtons;
      return [];
    },
    querySelector(sel) {
      const match = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
      if (!match) return null;
      return holdButtons.concat(staticActButtons, panelEl.children, yardButtons)
        .find(b => b.getAttribute(match[1]) === match[2]) || null;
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
    JSON,
    Uint8ClampedArray,
    performance: { now: () => nowMs },
    requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length; },
    setTimeout() { return 0; },
    localStorage: { getItem() { return null; }, setItem() {} },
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

  for (let yardIdx = 0; yardIdx < L.YARDS.length; yardIdx++) {
    const yard = L.YARDS[yardIdx];
    yardButtons[yardIdx].dispatchEvent({ type: 'click', detail: 1 });
    document.querySelector('[data-act="start"]').dispatchEvent({ type: 'click', detail: 1 });
    stepFrames(1);

    const layout = L.buildLayout(yard);
    assert.equal(panelEl.children.length, layout.switches.length + layout.gates.length);

    for (const sw of layout.switches) {
      const num = sw.sw.id.slice(1);
      const b = document.querySelector('[data-act="points-' + num + '"]');
      assert.ok(b, `${yard.id}: expected dynamic points-${num} button`);
      const sr = b.querySelector('.sr-only');
      assert.ok(sr && sr.textContent === 'Points ', `${yard.id}: points-${num} has .sr-only "Points " prefix`);
      assert.equal(visibleLabelOf(b), `${num} STR`);
      assert.equal(accessibleNameOf(b), `Points ${num} STR`);
      assert.ok(accessibleNameOf(b).includes(visibleLabelOf(b)));

      b.dispatchEvent({ type: 'click', detail: 0 });
      stepFrames(1);
      assert.equal(visibleLabelOf(b), `${num} DIV`);
      assert.equal(accessibleNameOf(b), `Points ${num} DIV`);
      assert.ok(accessibleNameOf(b).includes(visibleLabelOf(b)));

      b.dispatchEvent({ type: 'click', detail: 0 });
      stepFrames(1);
      assert.equal(visibleLabelOf(b), `${num} STR`);
      assert.equal(accessibleNameOf(b), `Points ${num} STR`);
    }

    for (const g of layout.gates) {
      const b = document.querySelector('[data-act="gate-' + g.id + '"]');
      assert.ok(b, `${yard.id}: expected dynamic gate-${g.id} button`);
      const sr = b.querySelector('.sr-only');
      assert.ok(sr && sr.textContent === 'Gate ', `${yard.id}: gate-${g.id} has .sr-only "Gate " prefix`);
      assert.equal(visibleLabelOf(b), `${g.id} OPEN`);
      assert.equal(accessibleNameOf(b), `Gate ${g.id} OPEN`);
      assert.ok(accessibleNameOf(b).includes(visibleLabelOf(b)));

      b.dispatchEvent({ type: 'click', detail: 0 });
      stepFrames(1);
      assert.equal(visibleLabelOf(b), `${g.id} SHUT`);
      assert.equal(accessibleNameOf(b), `Gate ${g.id} SHUT`);
      assert.ok(accessibleNameOf(b).includes(visibleLabelOf(b)));

      b.dispatchEvent({ type: 'click', detail: 0 });
      stepFrames(1);
      assert.equal(visibleLabelOf(b), `${g.id} OPEN`);
      assert.equal(accessibleNameOf(b), `Gate ${g.id} OPEN`);
    }
  }

  // Verify WARN state on Copper Junction Gate C keeps accessible name containing visible label
  yardButtons[0].dispatchEvent({ type: 'click', detail: 1 });
  document.querySelector('[data-act="start"]').dispatchEvent({ type: 'click', detail: 1 });
  stepFrames(1);
  const gateC = document.querySelector('[data-act="gate-C"]');
  let sawWarn = false;
  for (let i = 0; i < 240; i++) {
    stepFrames(1);
    if (gateC.classList.contains('warn')) {
      sawWarn = true;
      break;
    }
  }
  assert.equal(sawWarn, true, 'expected dynamic Gate C to enter warn state');
  assert.equal(visibleLabelOf(gateC), 'C WARN');
  assert.equal(accessibleNameOf(gateC), 'Gate C WARN');
  assert.ok(accessibleNameOf(gateC).includes(visibleLabelOf(gateC)));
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
