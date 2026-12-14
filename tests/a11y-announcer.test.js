// Verifies WCAG 2.2 accessibility requirements across Copper and Grand Transit:
// - SC 4.1.3 (Status Messages): shared ARIA live-region announcer, Copper TextBox/Choice,
//   and Grand Transit DialogueBox/menu announcement wiring.
// - SC 1.1.1 (Non-text Content): descriptive <canvas> aria-label attributes.
// - SC 1.4.2 (Audio Control): persistent keyboard-focusable mute controls with aria-pressed.
// - SC 1.3.1 (Info and Relationships): semantic <main> and labeled <nav> landmarks,
//   plus index.html / copper/index.html parity.
// Spec-driven assertions check ARIA roles/states and anti-spam live-region behavior;
// visible label strings and shortcut copy are marked as UI contract checks.
// Uses indexOf-based HTML tag scanning (no HTML tag regexes).
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const Announcer = require(path.join(ROOT, 'js', 'a11y-announcer.js'));
const { DialogueBox } = require(path.join(ROOT, 'js', 'ui.js'));
const Game = require(path.join(ROOT, 'js', 'game.js'));
const CopperHarness = require(path.join(ROOT, 'copper', 'tests', 'harness.js'));

// ---------- indexOf-based HTML helpers (no HTML tag regexes) ----------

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

function findOpeningTags(html, tagName) {
  const lower = html.toLowerCase();
  const token = '<' + tagName.toLowerCase();
  const tags = [];
  let pos = 0;
  while (pos < lower.length) {
    const start = lower.indexOf(token, pos);
    if (start === -1) break;
    const nextChar = lower[start + token.length];
    if (nextChar && nextChar !== ' ' && nextChar !== '\t' && nextChar !== '\n' && nextChar !== '\r' && nextChar !== '>' && nextChar !== '/') {
      pos = start + token.length;
      continue;
    }
    const end = lower.indexOf('>', start);
    if (end === -1) break;
    tags.push(html.slice(start, end + 1));
    pos = end + 1;
  }
  return tags;
}

function findTagById(html, tagName, id) {
  return findOpeningTags(html, tagName).find((t) => readAttr(t, 'id') === id) || null;
}

// ---------- fake DOM + clock for deterministic announcer unit tests ----------

function makeFakeElement(id) {
  const attrs = {};
  const classes = new Set();
  return {
    id: id || '',
    textContent: '',
    style: { cssText: '' },
    classList: {
      add(name) { classes.add(name); },
      contains(name) { return classes.has(name); },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
  };
}

function makeFakeDoc(premountedIds) {
  const byId = new Map();
  const appended = [];
  for (const id of premountedIds || []) {
    byId.set(id, makeFakeElement(id));
  }
  return {
    byId,
    appended,
    body: {
      appendChild(el) {
        appended.push(el);
        if (el.id) byId.set(el.id, el);
        return el;
      },
    },
    getElementById(id) {
      return byId.get(id) || null;
    },
    createElement() {
      return makeFakeElement('');
    },
  };
}

function makeFakeClock() {
  let time = 1000;
  let nextId = 1;
  const tasks = new Map();
  return {
    now: () => time,
    setTimeout(fn, delay) {
      const id = nextId++;
      tasks.set(id, { fn, at: time + (delay || 0) });
      return id;
    },
    clearTimeout(id) {
      tasks.delete(id);
    },
    advance(ms) {
      time += ms;
      for (const [id, task] of [...tasks.entries()]) {
        if (task.at <= time) {
          tasks.delete(id);
          task.fn();
        }
      }
    },
  };
}

// ---------- 1. Shared announcer core behavior ----------

{
  // Deterministic fake-clock timing constants chosen for this unit test.
  const DEDUPE_MS = 300;
  const THROTTLE_MS = 50;
  const REANNOUNCE_MS = 15;
  const doc = makeFakeDoc([Announcer.POLITE_ID, Announcer.ASSERTIVE_ID]);
  const clock = makeFakeClock();
  const ann = Announcer.createAnnouncer({
    document: doc,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    dedupeWindowMs: DEDUPE_MS,
    throttleMs: THROTTLE_MS,
    reannounceDelayMs: REANNOUNCE_MS,
  });

  const regions = ann.init();
  assert.equal(doc.appended.length, 0, 'attaches to pre-mounted regions without creating duplicates');
  assert.equal(regions.polite.getAttribute('role'), 'status');
  assert.equal(regions.polite.getAttribute('aria-live'), 'polite');
  assert.equal(regions.polite.getAttribute('aria-atomic'), 'true');
  assert.equal(regions.assertive.getAttribute('role'), 'alert');
  assert.equal(regions.assertive.getAttribute('aria-live'), 'assertive');
  assert.equal(regions.assertive.getAttribute('aria-atomic'), 'true');

  // Polite vs assertive routing
  assert.equal(ann.announcePolite('  Hello   world  '), true);
  assert.equal(regions.polite.textContent, 'Hello world', 'normalizes whitespace on polite channel');
  assert.equal(regions.assertive.textContent, '', 'assertive channel remains untouched');

  assert.equal(ann.announceAssertive('Emergency brake!'), true);
  assert.equal(regions.assertive.textContent, 'Emergency brake!', 'routes assertive announcements to alert region');

  // Empty messages ignored
  assert.equal(ann.announcePolite('   '), false);

  // Deduplication within dedupeWindowMs
  clock.advance(25);
  assert.equal(ann.announcePolite('Hello world'), false, 'deduplicates identical polite message within dedupeWindowMs');

  // Throttling rapid typewriter-style bursts coalesces to the latest message
  ann.announcePolite('A');
  clock.advance(10);
  ann.announcePolite('AB');
  clock.advance(10);
  ann.announcePolite('ABC');
  assert.equal(regions.polite.textContent, 'Hello world', 'rapid burst waits for throttle window');
  clock.advance(THROTTLE_MS);
  assert.equal(regions.polite.textContent, 'ABC', 'trailing throttle emits only the latest message');

  // Identical consecutive message re-announcement via force: true clears then re-assigns
  clock.advance(10);
  assert.equal(ann.announcePolite('ABC', { force: true }), true);
  assert.equal(regions.polite.textContent, '', 'clears identical message before re-assigning');
  clock.advance(REANNOUNCE_MS);
  assert.equal(regions.polite.textContent, 'ABC', 're-assigns identical message after short timeout');

  // Identical consecutive message after dedupeWindowMs also clears then re-assigns
  clock.advance(DEDUPE_MS + 50);
  assert.equal(ann.announcePolite('ABC'), true);
  assert.equal(regions.polite.textContent, '', 'clears identical message after dedupe window');
  clock.advance(REANNOUNCE_MS);
  assert.equal(regions.polite.textContent, 'ABC', 're-assigns identical message after timeout');

  // Control-character stripping and length capping (500 chars max)
  clock.advance(500);
  assert.equal(ann.announcePolite('Line1\x00\x07\x1fLine2\x7f!'), true);
  assert.equal(regions.polite.textContent, 'Line1 Line2 !', 'strips ASCII control characters before collapsing whitespace');

  clock.advance(500);
  const longMsg = 'A'.repeat(620);
  assert.equal(ann.announcePolite(longMsg), true);
  assert.equal(regions.polite.textContent.length, 500, 'caps announcement length at 500 characters');

  // Auto-mount fallback when regions are not pre-mounted
  const emptyDoc = makeFakeDoc([]);
  const fallbackAnn = Announcer.createAnnouncer({ document: emptyDoc, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const created = fallbackAnn.init();
  assert.equal(emptyDoc.appended.length, 2, 'mounts polite and assertive regions when missing');
  assert.ok(created.polite.classList.contains('sr-only'), 'mounted polite region gets sr-only class');
  assert.ok(created.assertive.classList.contains('sr-only'), 'mounted assertive region gets sr-only class');

  // Defensive error handling: throwing DOM lookups/writes must never break callers
  const throwingDoc = {
    getElementById() { throw new Error('DOM unavailable'); },
  };
  const safeAnn = Announcer.createAnnouncer({ document: throwingDoc, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  assert.doesNotThrow(() => {
    safeAnn.init();
    safeAnn.announcePolite('Safe message');
    safeAnn.clear();
  }, 'throwing DOM lookups never escape announcer');

  const throwingEl = {
    setAttribute() { throw new Error('attr error'); },
    set textContent(_) { throw new Error('write error'); },
  };
  const throwingWriteDoc = {
    getElementById() { return throwingEl; },
  };
  const safeWriteAnn = Announcer.createAnnouncer({ document: throwingWriteDoc, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  assert.doesNotThrow(() => {
    safeWriteAnn.init();
    safeWriteAnn.announcePolite('Safe write');
    safeWriteAnn.announcePolite('Safe write', { force: true });
    clock.advance(50);
    safeWriteAnn.clear();
  }, 'throwing DOM attribute/textContent writes never escape announcer or reannounce timer');

  // Timer callback resilience: an error inside throttle timer execution must not escape
  // and must be logged via console.warn.
  {
    let t = 1000;
    let calls = 0;
    let pendingTimer = null;
    const warnCalls = [];
    const origWarn = console.warn;
    console.warn = (...args) => { warnCalls.push(args); };
    try {
      const resilientDoc = makeFakeDoc([Announcer.POLITE_ID, Announcer.ASSERTIVE_ID]);
      const resilientAnn = Announcer.createAnnouncer({
        document: resilientDoc,
        now: () => {
          calls++;
          if (calls === 4) throw new Error('clock failure inside throttle callback');
          return t;
        },
        setTimeout: (fn) => { pendingTimer = fn; return 1; },
        clearTimeout: () => {},
        throttleMs: 50,
      });
      resilientAnn.announcePolite('first');
      t += 10;
      resilientAnn.announcePolite('second');
      t += 50;
      assert.ok(typeof pendingTimer === 'function', 'throttle timer was scheduled');
      assert.doesNotThrow(() => pendingTimer(), 'throttle timer callback guards against internal errors');
      assert.equal(warnCalls.length, 1, 'throttle timer error is logged via console.warn');
      assert.ok(
        warnCalls[0].some((arg) => arg instanceof Error && arg.message.includes('clock failure')),
        'console.warn receives the caught timer error'
      );
    } finally {
      console.warn = origWarn;
    }
  }

  // setTextSafe resilience: a throwing textContent setter must not escape announce()
  // or the reannounce timer, and must log via console.warn.
  {
    const warnCalls = [];
    const origWarn = console.warn;
    console.warn = (...args) => { warnCalls.push(args); };
    try {
      const writeErr = new Error('textContent write failed');
      const throwingTextEl = {
        setAttribute() {},
        set textContent(_) { throw writeErr; },
      };
      const throwingTextDoc = {
        getElementById(id) {
          return id === Announcer.POLITE_ID ? throwingTextEl : makeFakeElement(id);
        },
      };
      const warnClock = makeFakeClock();
      const warnAnn = Announcer.createAnnouncer({
        document: throwingTextDoc,
        now: warnClock.now,
        setTimeout: warnClock.setTimeout,
        clearTimeout: warnClock.clearTimeout,
        reannounceDelayMs: 15,
      });

      assert.doesNotThrow(() => {
        warnAnn.announcePolite('Direct write');
      }, 'announce does not throw when live-region textContent setter throws');
      assert.equal(warnCalls.length, 1, 'setTextSafe logs a console.warn on direct write error');
      assert.ok(
        warnCalls[0].some((arg) => typeof arg === 'string' && arg.includes('setTextSafe')),
        'console.warn includes setTextSafe context message'
      );
      assert.ok(
        warnCalls[0].includes(writeErr),
        'console.warn receives the caught textContent error'
      );

      // Identical forced re-announcement exercises setTextSafe both on clear and inside the reannounce timer
      assert.doesNotThrow(() => {
        warnAnn.announcePolite('Direct write', { force: true });
        warnClock.advance(15);
      }, 'reannounce timer does not throw when textContent setter throws');
      assert.equal(warnCalls.length, 3, 'setTextSafe logs warnings for both clear and reannounce timer writes');
      assert.ok(warnCalls[2].includes(writeErr), 'reannounce timer warning receives the caught error');
    } finally {
      console.warn = origWarn;
    }
  }
}

// ---------- 2. Copper TextBox, Choice, and Mute Control integration ----------

{
  const h = CopperHarness.load();
  const politeLog = [];
  h.ctx.ConductedA11yAnnouncer = {
    announcePolite(msg, opts) { politeLog.push({ msg, opts }); },
  };

  // TextBox announces each page once (never per typewriter character)
  const longText = 'Welcome to Copper Station! Choose your first locomotive carefully before heading out on Route 1.';
  const tb = new h.CD.ui.TextBox(longText, { speaker: 'CONDUCTOR', slide: false });
  assert.ok(tb.lines.length > 2, 'test fixture spans multiple pages');
  h.CD.engine.push(tb);
  assert.equal(politeLog.length, 1, 'TextBox announces first page once on enter');
  assert.ok(politeLog[0].msg.startsWith('CONDUCTOR: '), 'includes speaker name');

  // Step through all typewriter frames of page 1
  for (let i = 0; i < 120; i++) h.step(1);
  assert.equal(politeLog.length, 1, 'typewriter frames do not spam announcer');

  // Advance to page 2
  h.press('a', 4);
  assert.equal(politeLog.length, 2, 'advancing page announces second page once');
  assert.ok(politeLog[1].msg.startsWith('CONDUCTOR: '), 'second page includes speaker name');
  h.CD.engine.remove(tb);

  // Choice announces focused option on enter and on navigation
  politeLog.length = 0;
  const ch = new h.CD.ui.Choice(['CONTINUE', 'NEW GAME', { label: 'LOCKED', disabled: true }]);
  h.CD.engine.push(ch);
  assert.equal(politeLog.length, 1);
  assert.equal(politeLog[0].msg, 'CONTINUE');

  h.press('down', 4);
  assert.equal(politeLog.length, 2);
  assert.equal(politeLog[1].msg, 'NEW GAME');

  h.press('down', 4);
  assert.equal(politeLog.length, 3);
  assert.equal(politeLog[2].msg, 'LOCKED (unavailable)');
  h.CD.engine.remove(ch);

  // Copper persistent mute button syncs with CD.audio.setMuted():
  // aria-pressed toggle semantics are anchored to WCAG 2.2 SC 1.4.2 (Audio Control) /
  // ARIA toggle-button state; visible label strings ('Mute audio' / 'Audio muted')
  // are UI contract assertions.
  politeLog.length = 0;
  const btnAttrs = {};
  let clickFn = null;
  const labelEl = { textContent: 'Mute audio' };
  const btnEl = {
    setAttribute(k, v) { btnAttrs[k] = String(v); },
    getAttribute(k) { return btnAttrs[k]; },
    addEventListener(type, fn) { if (type === 'click') clickFn = fn; },
    blur() {},
  };
  h.ctx.document = {
    getElementById(id) {
      if (id === 'mute-toggle') return btnEl;
      if (id === 'mute-toggle-label') return labelEl;
      return null;
    },
  };
  h.CD.main.bindMuteControl();
  assert.equal(btnEl.getAttribute('aria-pressed'), 'false');
  assert.equal(labelEl.textContent, 'Mute audio');

  // Clicking mute button mutes audio, updates aria-pressed/label, and announces
  clickFn();
  assert.equal(h.CD.audio.muted, true);
  assert.equal(btnEl.getAttribute('aria-pressed'), 'true');
  assert.equal(labelEl.textContent, 'Audio muted');
  assert.equal(politeLog.length, 1);
  assert.equal(politeLog[0].msg, 'Audio muted');

  // External mute toggle (e.g. M shortcut calling CD.audio.setMuted) stays in sync
  h.CD.audio.setMuted(false);
  assert.equal(btnEl.getAttribute('aria-pressed'), 'false');
  assert.equal(labelEl.textContent, 'Mute audio');
  assert.equal(politeLog.length, 2);
  assert.equal(politeLog[1].msg, 'Audio unmuted');
}

// ---------- 3. Grand Transit DialogueBox integration ----------

{
  const gtLog = [];
  const prevGlobal = globalThis.ConductedA11yAnnouncer;
  globalThis.ConductedA11yAnnouncer = {
    announcePolite(msg) { gtLog.push(msg); },
  };
  try {
    const box = new DialogueBox();
    box.show([
      { speaker: 'Stationmaster', text: 'All aboard the Aurum Express!' },
      { text: 'Tickets ready for inspection.' },
    ]);
    assert.equal(gtLog.length, 1, 'DialogueBox announces first entry once on show');
    assert.equal(gtLog[0], 'Stationmaster: All aboard the Aurum Express!');

    // Simulate typewriter frames
    for (let i = 0; i < 30; i++) box.update(0.05);
    assert.equal(gtLog.length, 1, 'DialogueBox.update() never spams announcer per character');

    // Advance to second dialogue entry
    box.advance();
    assert.equal(gtLog.length, 2, 'DialogueBox announces next entry once on advance');
    assert.equal(gtLog[1], 'Tickets ready for inspection.');
  } finally {
    if (prevGlobal === undefined) delete globalThis.ConductedA11yAnnouncer;
    else globalThis.ConductedA11yAnnouncer = prevGlobal;
  }
  // Grand Transit Game menu navigation and options null-safety + announcements
  const mkInput = (key) => ({
    isKeyJustPressed: (k) => k === key,
    isVirtualKeyJustPressed: () => false,
  });

  // updateMenuBag in use_on_train mode must not throw when player or party is missing
  {
    const log = [];
    assert.doesNotThrow(() => {
      Game.prototype.updateMenuBag.call({
        bagMode: 'use_on_train',
        trainSelection: 1,
        player: null,
        input: mkInput('ArrowUp'),
        announce(m) { log.push(m); },
      });
    }, 'updateMenuBag use_on_train handles null player safely');
    assert.equal(log.length, 0);

    // Hand-worked from fixture: trainSelection starts at 0 ('Copper King'); ArrowDown moves
    // to index 1 whose species.name is secondTrainName. Per WCAG 2.2 SC 4.1.3, moving focus
    // announces the newly focused train name.
    const secondTrainName = 'Steamling';
    Game.prototype.updateMenuBag.call({
      bagMode: 'use_on_train',
      trainSelection: 0,
      player: { party: [{ nickname: 'Copper King' }, { species: { name: secondTrainName } }] },
      input: mkInput('ArrowDown'),
      announce(m) { log.push(m); },
    });
    assert.equal(log.length, 1, 'updateMenuBag announces once when party train focus moves');
    assert.ok(log[0].includes(secondTrainName), 'announcement names the newly focused party train from fixture');
  }

  // updateMenuBag in list mode must not throw when player or items is missing
  {
    const log = [];
    assert.doesNotThrow(() => {
      Game.prototype.updateMenuBag.call({
        bagMode: 'list',
        bagSelection: 0,
        player: null,
        input: mkInput('ArrowDown'),
        announce(m) { log.push(m); },
      });
    }, 'updateMenuBag list handles null player safely');
    assert.equal(log.length, 0);

    // Hand-worked from fixture: bagSelection starts at 0 (coal: 2); ArrowDown moves
    // to index 1 (secondItemKey: secondItemCount). Per WCAG 2.2 SC 4.1.3, moving focus
    // announces the newly focused item name and quantity.
    const secondItemKey = 'oil';
    const secondItemCount = 5;
    Game.prototype.updateMenuBag.call({
      bagMode: 'list',
      bagSelection: 0,
      player: { items: { coal: 2, [secondItemKey]: secondItemCount } },
      input: mkInput('ArrowDown'),
      announce(m) { log.push(m); },
    });
    assert.equal(log.length, 1, 'updateMenuBag announces once when bag focus moves');
    assert.ok(
      log[0].includes(secondItemKey) && log[0].includes(String(secondItemCount)),
      'announcement names the newly focused bag item and count from fixture'
    );
  }

  // updateMenuOptions must not throw when audio or dialogueBox is missing
  {
    const log = [];
    assert.doesNotThrow(() => {
      Game.prototype.updateMenuOptions.call({
        optionsSelection: 0,
        audio: null,
        input: mkInput('Enter'),
        announce(m) { log.push(m); },
      });
    }, 'updateMenuOptions audio toggle handles null audio safely');
    assert.equal(log.length, 0);

    // Hand-worked from existing Grand Transit text-speed cycle (SLOW -> MID -> FAST in js/game.js):
    // toggling from MID advances to FAST without throwing when dialogueBox is null,
    // and emits a status announcement naming the updated setting (WCAG 2.2 SC 4.1.3).
    const optGame = {
      optionsSelection: 1,
      textSpeedSetting: 'MID',
      dialogueBox: null,
      audio: null,
      input: mkInput('Enter'),
      announce(m) { log.push(m); },
    };
    assert.doesNotThrow(() => {
      Game.prototype.updateMenuOptions.call(optGame);
    }, 'updateMenuOptions text speed handles null dialogueBox safely');
    assert.equal(optGame.textSpeedSetting, 'FAST');
    assert.equal(log.length, 1, 'updateMenuOptions announces once when text speed changes');
    assert.ok(log[0].includes(optGame.textSpeedSetting), 'announcement names the updated text speed setting');
  }

  // Grand Transit setupMuteControl U-shortcut input guard in js/main.js
  {
    const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
    const keydownListeners = [];
    const announced = [];
    const btnAttrs = {};
    const muteBtn = {
      setAttribute(k, v) { btnAttrs[k] = String(v); },
      getAttribute(k) { return btnAttrs[k]; },
      addEventListener() {},
      blur() {},
    };
    const muteLabel = { textContent: 'Mute audio' };
    const fakeWindow = {
      addEventListener(type, fn) {
        if (type === 'keydown') keydownListeners.push(fn);
      },
      ConductedA11yAnnouncer: {
        announcePolite(msg, opts) { announced.push({ msg, opts }); },
      },
    };
    const fakeDocument = {
      addEventListener() {},
      getElementById(id) {
        if (id === 'header-mute-btn') return muteBtn;
        if (id === 'header-mute-label') return muteLabel;
        return null;
      },
      body: { addEventListener() {} },
    };
    const sandbox = {
      window: fakeWindow,
      document: fakeDocument,
      CONSTANTS: {
        STATES: {
          TITLE: 'TITLE',
          OVERWORLD: 'OVERWORLD',
          BATTLE: 'BATTLE',
          BATTLE_SUMMARY: 'BATTLE_SUMMARY',
        },
      },
      console,
    };
    vm.runInNewContext(mainSrc, sandbox, { filename: 'js/main.js' });

    let toggleCount = 0;
    const playedTracks = [];
    const fakeGame = {
      state: 'OVERWORLD',
      audio: {
        muted: false,
        toggleMute() {
          toggleCount++;
          this.muted = !this.muted;
          return this.muted;
        },
        playMusic(track) { playedTracks.push(track); },
      },
    };
    sandbox.setupMuteControl(fakeGame);
    assert.equal(keydownListeners.length, 1, 'setupMuteControl registers a window keydown listener');
    const onKeydown = keydownListeners[0];

    // Editable targets and repeat/modifier keys must be ignored for both 'u' and 'U'
    const ignoredEvents = [
      { key: 'u', target: { tagName: 'INPUT' } },
      { key: 'U', target: { tagName: 'INPUT' } },
      { key: 'u', target: { tagName: 'TEXTAREA' } },
      { key: 'U', target: { tagName: 'TEXTAREA' } },
      { key: 'u', target: { tagName: 'SELECT' } },
      { key: 'U', target: { tagName: 'SELECT' } },
      { key: 'u', target: { tagName: 'DIV', isContentEditable: true } },
      { key: 'U', target: { tagName: 'DIV', isContentEditable: true } },
      { key: 'u', repeat: true, target: { tagName: 'BODY' } },
      { key: 'U', ctrlKey: true, target: { tagName: 'BODY' } },
      { key: 'u', metaKey: true, target: { tagName: 'BODY' } },
      { key: 'U', altKey: true, target: { tagName: 'CANVAS' } },
    ];
    for (const evt of ignoredEvents) {
      onKeydown(evt);
    }
    assert.equal(toggleCount, 0, 'U shortcut ignores editable targets, repeat events, and modifier keys');
    assert.equal(fakeGame.audio.muted, false);

    // Non-editable targets ('BODY' and 'CANVAS') toggle mute on 'u' and 'U'
    onKeydown({ key: 'u', target: { tagName: 'BODY' } });
    assert.equal(toggleCount, 1, 'pressing u on BODY toggles mute');
    assert.equal(fakeGame.audio.muted, true);
    assert.equal(muteBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(muteLabel.textContent, 'Audio muted');
    assert.equal(announced.length, 1);
    assert.equal(announced[0].msg, 'Audio muted');

    onKeydown({ key: 'U', target: { tagName: 'CANVAS' } });
    assert.equal(toggleCount, 2, 'pressing U on CANVAS toggles mute back off');
    assert.equal(fakeGame.audio.muted, false);
    assert.equal(muteBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(muteLabel.textContent, 'Mute audio');
    assert.deepEqual(playedTracks, ['overworld'], 'unmuting resumes current state music');
    assert.equal(announced.length, 2);
    assert.equal(announced[1].msg, 'Audio unmuted');
  }
}

// ---------- 4. HTML landmarks, live regions, canvas labels, mute controls ----------

function assertPageA11y(relPath, expected) {
  const html = fs.readFileSync(path.join(ROOT, relPath), 'utf8');

  // Pre-mounted polite and assertive live regions
  const polite = findTagById(html, 'div', Announcer.POLITE_ID);
  assert.ok(polite, relPath + ' must pre-mount #' + Announcer.POLITE_ID);
  assert.equal(readAttr(polite, 'role'), 'status', relPath + ' polite region needs role="status"');
  assert.equal(readAttr(polite, 'aria-live'), 'polite', relPath + ' polite region needs aria-live="polite"');
  assert.equal(readAttr(polite, 'aria-atomic'), 'true', relPath + ' polite region needs aria-atomic="true"');

  const assertive = findTagById(html, 'div', Announcer.ASSERTIVE_ID);
  assert.ok(assertive, relPath + ' must pre-mount #' + Announcer.ASSERTIVE_ID);
  assert.equal(readAttr(assertive, 'role'), 'alert', relPath + ' assertive region needs role="alert"');
  assert.equal(readAttr(assertive, 'aria-live'), 'assertive', relPath + ' assertive region needs aria-live="assertive"');
  assert.equal(readAttr(assertive, 'aria-atomic'), 'true', relPath + ' assertive region needs aria-atomic="true"');

  // Semantic landmarks: <main> and labeled <nav>
  assert.ok(findOpeningTags(html, 'main').length >= 1, relPath + ' must include a <main> landmark');
  const nav = findTagById(html, 'nav', expected.navId);
  assert.ok(nav, relPath + ' must wrap #' + expected.navId + ' in a <nav> landmark');
  assert.ok(readAttr(nav, 'aria-label'), relPath + ' <nav> must have an aria-label');

  // Canvas descriptive aria-label
  const canvas = findTagById(html, 'canvas', expected.canvasId);
  assert.ok(canvas, relPath + ' must include <canvas id="' + expected.canvasId + '">');
  assert.ok(readAttr(canvas, 'aria-label'), relPath + ' canvas must have an aria-label');

  // Persistent mute toggle button with aria-pressed
  const muteBtn = findTagById(html, 'button', expected.muteBtnId);
  assert.ok(muteBtn, relPath + ' must include mute toggle <button id="' + expected.muteBtnId + '">');
  assert.equal(readAttr(muteBtn, 'type'), 'button', relPath + ' mute button must have type="button"');
  assert.equal(readAttr(muteBtn, 'aria-pressed'), 'false', relPath + ' mute button must expose aria-pressed="false"');

  // Shared announcer script loaded
  const scripts = findOpeningTags(html, 'script').map((t) => readAttr(t, 'src')).filter(Boolean);
  assert.ok(
    scripts.some((src) => src === expected.announcerSrc),
    relPath + ' must load ' + expected.announcerSrc
  );
}

assertPageA11y('index.html', {
  navId: 'pad',
  canvasId: 'screen',
  muteBtnId: 'mute-toggle',
  announcerSrc: 'js/a11y-announcer.js',
});

assertPageA11y('copper/index.html', {
  navId: 'pad',
  canvasId: 'screen',
  muteBtnId: 'mute-toggle',
  announcerSrc: '../js/a11y-announcer.js',
});

assertPageA11y('grand-transit.html', {
  navId: 'mobile-controls',
  canvasId: 'gameCanvas',
  muteBtnId: 'header-mute-btn',
  announcerSrc: 'js/a11y-announcer.js?v=10',
});

// Verify Grand Transit Control Notation documents non-conflicting U shortcut while M remains start menu
{
  const gtHtml = fs.readFileSync(path.join(ROOT, 'grand-transit.html'), 'utf8');
  assert.ok(gtHtml.includes('<kbd>U</kbd><span>Mute audio</span>'), 'grand-transit.html must document U mute shortcut');
  const inputJs = fs.readFileSync(path.join(ROOT, 'js', 'input.js'), 'utf8');
  assert.ok(inputJs.includes("this.isKeyJustPressed('m')"), 'js/input.js must preserve M binding for start/pause menu');
}

console.log('a11y-announcer.test: ok');
