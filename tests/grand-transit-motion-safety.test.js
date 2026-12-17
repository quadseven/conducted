// Unit and integration tests for Grand Transit WCAG 2.2 motion safety:
// - SC 2.3.1 (Three Flashes or Below Threshold): no battle flash or evolution
//   alternation exceeds 3 flashes in any 1-second window under default motion.
// - SC 2.3.3 (Animation from Interactions, Technique C39): grand-transit.html
//   motion-safety.js integration, #motion-toggle binding + announcer wiring,
//   styles.css reduced-motion rules for both media query and attribute toggle,
//   and js/battle.js reduced-motion suppression of sprite shake, full-canvas
//   flash overlays, vertical loco bobbing, and evolution flicker.
//
// Uses indexOf-based HTML/CSS parsing (no HTML tag regexes).
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

const CONSTANTS = require(path.join(ROOT, 'js', 'constants.js'));
global.CONSTANTS = CONSTANTS;
global.Utils = require(path.join(ROOT, 'js', 'utils.js'));
const moveData = require(path.join(ROOT, 'js', 'moves.js'));
global.MOVES_DB = moveData.MOVES_DB;
global.getTypeEffectiveness = moveData.getTypeEffectiveness;
global.Items = require(path.join(ROOT, 'js', 'items.js')).Items;
global.TRAIN_SPECIES = require(path.join(ROOT, 'js', 'train-data.js'));
const Train = require(path.join(ROOT, 'js', 'train.js'));
const Battle = require(path.join(ROOT, 'js', 'battle.js'));
const MotionSafety = require(path.join(ROOT, 'js', 'shared', 'motion-safety.js'));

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

function makeMockCtx() {
  const fillTexts = [];
  const fillRects = [];
  const state = {
    canvas: { width: CONSTANTS.CANVAS_WIDTH, height: CONSTANTS.CANVAS_HEIGHT },
    imageSmoothingEnabled: true,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    globalAlpha: 1,
    shadowColor: '',
    shadowBlur: 0,
    lineJoin: 'miter',
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arcTo() {},
    arc() {},
    ellipse() {},
    fill() {},
    stroke() {},
    strokeRect() {},
    translate() {},
    scale() {},
    createLinearGradient() { return { addColorStop() {} }; },
    measureText(text) { return { width: String(text).length * 8 }; },
    fillRect(x, y, w, h) {
      fillRects.push({ x, y, w, h, fillStyle: this.fillStyle, globalAlpha: this.globalAlpha });
    },
    fillText(text, x, y) {
      fillTexts.push({ text: String(text), x, y });
    },
  };
  return { ctx: state, fillTexts, fillRects };
}

function makeBattle() {
  const player = {
    items: { boxcar: 3 },
    party: [],
    registerSeen() {},
    registerCaught() {},
  };
  const hero = new Train(1, 10, ['Ram', 'Steam Jet']);
  const foe = new Train(10, 10, ['Ram']);
  return new Battle({ player }, [hero], [foe], true);
}

// ---------------------------------------------------------------------------
// 1. grand-transit.html: script order, focus-tokens.css, and #motion-toggle
// ---------------------------------------------------------------------------
{
  const html = fs.readFileSync(path.join(ROOT, 'grand-transit.html'), 'utf8');
  const scriptSrcs = extractTags(html, 'script')
    .map(t => (readAttr(t, 'src') || '').split('?')[0])
    .filter(Boolean);

  const announcerIdx = scriptSrcs.indexOf('js/a11y-announcer.js');
  const a11yIdx = scriptSrcs.indexOf('js/shared/a11y-controls.js');
  const motionIdx = scriptSrcs.indexOf('js/shared/motion-safety.js');
  const battleIdx = scriptSrcs.indexOf('js/battle.js');
  const mainIdx = scriptSrcs.indexOf('js/main.js');

  assert.notEqual(motionIdx, -1, 'grand-transit.html must load js/shared/motion-safety.js');
  assert.ok(announcerIdx !== -1 && announcerIdx < motionIdx, 'motion-safety.js must load after js/a11y-announcer.js');
  assert.ok(a11yIdx !== -1 && a11yIdx < motionIdx, 'motion-safety.js must load after js/shared/a11y-controls.js');
  assert.ok(battleIdx !== -1 && motionIdx < battleIdx, 'motion-safety.js must load before js/battle.js');
  assert.ok(mainIdx !== -1 && motionIdx < mainIdx, 'motion-safety.js must load before js/main.js');

  const links = extractTags(html, 'link');
  assert.ok(
    links.some(t => (readAttr(t, 'href') || '').split('?')[0] === 'focus-tokens.css'),
    'grand-transit.html must load focus-tokens.css for visible keyboard focus indicators'
  );

  const headerStart = html.indexOf('<header id="game-header">');
  const headerEnd = html.indexOf('</header>', headerStart);
  assert.ok(headerStart !== -1 && headerEnd !== -1, 'grand-transit.html must contain #game-header');
  const headerHtml = html.slice(headerStart, headerEnd);

  const headerButtons = extractTags(headerHtml, 'button');
  const motionBtn = headerButtons.find(t => readAttr(t, 'id') === 'motion-toggle');
  assert.ok(motionBtn, '#game-header must include #motion-toggle button');
  assert.equal(readAttr(motionBtn, 'type'), 'button', '#motion-toggle must have type="button"');
  assert.equal(hasBoolAttr(motionBtn, 'data-motion-toggle'), true, '#motion-toggle must have data-motion-toggle attribute');
  assert.equal(readAttr(motionBtn, 'aria-pressed'), 'false', '#motion-toggle must initialize aria-pressed="false"');
  assert.ok(headerHtml.includes('data-motion-label'), '#motion-toggle must include a [data-motion-label] element');
}

// ---------------------------------------------------------------------------
// 2. ConductedMotionSafety binds #motion-toggle and announces via announcer
// ---------------------------------------------------------------------------
{
  const attrs = new Map([
    ['id', 'motion-toggle'],
    ['type', 'button'],
    ['aria-pressed', 'false'],
  ]);
  const clickListeners = [];
  const labelEl = { id: 'motion-toggle-label', textContent: 'Reduce motion' };
  const btn = {
    id: 'motion-toggle',
    getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => { attrs.set(k, String(v)); },
    querySelector: sel => (sel === '[data-motion-label]' ? labelEl : null),
    addEventListener: (type, fn) => { if (type === 'click') clickListeners.push(fn); },
    removeEventListener: (type, fn) => {
      const idx = clickListeners.indexOf(fn);
      if (idx !== -1) clickListeners.splice(idx, 1);
    },
  };
  const docEl = { dataset: {} };
  const doc = {
    documentElement: docEl,
    querySelectorAll: sel => (sel === '[data-motion-toggle]' ? [btn] : []),
    getElementById: id => (id === 'motion-toggle' ? btn : (id === 'motion-toggle-label' ? labelEl : null)),
  };
  const announcements = [];
  const announcer = {
    announcePolite(msg, opts) { announcements.push({ msg, opts }); return true; },
  };
  const storageMap = new Map();
  const storage = {
    getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => { storageMap.set(k, String(v)); },
  };
  const controller = MotionSafety.createMotionSafety({
    window: { ConductedA11yAnnouncer: announcer, localStorage: storage },
    document: doc,
    storage,
  });
  controller.init();
  assert.equal(docEl.dataset.reducedMotion, 'false');
  assert.equal(btn.getAttribute('aria-pressed'), 'false');
  assert.equal(labelEl.textContent, 'Reduce motion');

  clickListeners.forEach(fn => fn());
  assert.equal(controller.prefersReducedMotion(), true);
  assert.equal(docEl.dataset.reducedMotion, 'true');
  assert.equal(btn.getAttribute('aria-pressed'), 'true');
  assert.equal(labelEl.textContent, 'Motion reduced');
  assert.equal(announcements.length, 1);
  assert.ok(announcements[0].msg.toLowerCase().includes('reduced motion'), 'announces reduced-motion enable');

  clickListeners.forEach(fn => fn());
  assert.equal(controller.prefersReducedMotion(), false);
  assert.equal(docEl.dataset.reducedMotion, 'false');
  assert.equal(btn.getAttribute('aria-pressed'), 'false');
  assert.equal(labelEl.textContent, 'Reduce motion');
  assert.equal(announcements.length, 2);
  controller.destroy();
}

// ---------------------------------------------------------------------------
// 3. styles.css: reduced-motion rules for both media query (C39) and attribute
// ---------------------------------------------------------------------------
{
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

  const mediaBlock = extractBalancedBlock(css, '@media (prefers-reduced-motion: reduce)');
  assert.ok(mediaBlock, 'styles.css must define @media (prefers-reduced-motion: reduce)');
  assert.ok(
    mediaBlock.includes('html:not([data-reduced-motion="false"])'),
    '@media (prefers-reduced-motion: reduce) must scope with html:not([data-reduced-motion="false"]) (Technique C39)'
  );
  assert.ok(mediaBlock.includes('animation-duration'), 'media query must clamp animation-duration');
  assert.ok(mediaBlock.includes('animation-iteration-count: 1'), 'media query must clamp animation-iteration-count');

  const attrIdx = css.indexOf('html[data-reduced-motion="true"]');
  assert.notEqual(attrIdx, -1, 'styles.css must define html[data-reduced-motion="true"] reduced-motion rules');
  const attrBlock = extractBalancedBlock(css, 'html[data-reduced-motion="true"]');
  assert.ok(attrBlock, 'html[data-reduced-motion="true"] must have a CSS rule block');
  assert.ok(attrBlock.includes('animation-duration'), 'attribute rule must clamp animation-duration');
  assert.ok(attrBlock.includes('animation-iteration-count: 1'), 'attribute rule must clamp animation-iteration-count');
}

// ---------------------------------------------------------------------------
// 4. js/battle.js: defensive prefersReducedMotion() helper
// ---------------------------------------------------------------------------
{
  assert.equal(typeof Battle.prefersReducedMotion, 'function', 'Battle.prefersReducedMotion is exported');
  assert.equal(Battle.prefersReducedMotion(), false, 'returns false safely in Node without window');
  assert.equal(Battle.prefersReducedMotion(null), false, 'returns false safely for null window');
  assert.equal(
    Battle.prefersReducedMotion({ ConductedMotionSafety: { prefersReducedMotion: () => true } }),
    true,
    'reads ConductedMotionSafety.prefersReducedMotion() when true'
  );
  assert.equal(
    Battle.prefersReducedMotion({
      ConductedMotionSafety: { prefersReducedMotion: () => false },
      matchMedia: () => ({ matches: true }),
    }),
    false,
    'ConductedMotionSafety explicit false overrides OS matchMedia'
  );
  assert.equal(
    Battle.prefersReducedMotion({ matchMedia: () => ({ matches: true }) }),
    true,
    'falls back to window.matchMedia when ConductedMotionSafety is absent'
  );

  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    assert.equal(
      Battle.prefersReducedMotion({
        ConductedMotionSafety: { prefersReducedMotion() { throw new Error('controller boom'); } },
        matchMedia: () => ({ matches: true }),
      }),
      true,
      'falls back to matchMedia when ConductedMotionSafety throws'
    );
  } finally {
    console.warn = origWarn;
  }
  assert.ok(
    warnings.some(args => String(args[0]).includes('ConductedMotionSafety')),
    'logs a warning when ConductedMotionSafety throws'
  );
  assert.equal(
    Battle.prefersReducedMotion({ matchMedia() { throw new Error('blocked'); } }),
    false,
    'returns false safely when matchMedia throws'
  );
}

// ---------------------------------------------------------------------------
// 5. js/battle.js: reduced motion suppresses shake, drawFlash, and loco bobbing
//    while preserving static indicators and full-motion rendering
// ---------------------------------------------------------------------------
{
  const prevWin = globalThis.window;
  const prevBattleGraphics = globalThis.BattleGraphics;
  const prevSpriteAtlas = globalThis.spriteAtlas;

  try {
    // 5a. Sprite shake + BattleGraphics.drawFlash under reduced vs full motion
    const flashCalls = [];
    globalThis.BattleGraphics = {
      drawFlash(ctx, width, height, alpha, color) {
        flashCalls.push({ width, height, alpha, color });
      },
    };
    const atlasCalls = [];
    globalThis.spriteAtlas = {
      draw(ctx, key, w, h, paint, x, y, opts) {
        atlasCalls.push({ key, x, y, opts });
      },
    };

    const battle = makeBattle();
    battle.state = CONSTANTS.BATTLE_STATES.ANIMATION;
    battle.animationTimer = Math.PI / 80; // Math.sin(animationTimer * 40) === 1
    battle.enemyShake = 3;
    battle.playerShake = 3;
    battle.criticalFlash = 1;
    battle.effectivenessFlash = 1;
    battle.capturePulse = 1;

    const enemyXs = [];
    const playerXs = [];
    const origDrawEnemy = battle.drawEnemyTrain.bind(battle);
    const origDrawPlayer = battle.drawPlayerTrain.bind(battle);
    battle.drawEnemyTrain = (ctx, x, y) => { enemyXs.push(x); origDrawEnemy(ctx, x, y); };
    battle.drawPlayerTrain = (ctx, x, y) => { playerXs.push(x); origDrawPlayer(ctx, x, y); };

    // Reduced motion active: zero shake offset, zero drawFlash calls, static callouts preserved
    globalThis.window = { ConductedMotionSafety: { prefersReducedMotion: () => true } };
    const redMock = makeMockCtx();
    battle.render(redMock.ctx);

    assert.equal(enemyXs[0], 464, 'enemy sprite shake is suppressed under reduced motion');
    assert.equal(playerXs[0], 67, 'player sprite shake is suppressed under reduced motion');
    assert.equal(flashCalls.length, 0, 'BattleGraphics.drawFlash is suppressed under reduced motion');
    assert.ok(
      redMock.fillTexts.some(t => t.text === 'CRITICAL!'),
      'static CRITICAL! indicator remains visible under reduced motion'
    );
    assert.ok(
      redMock.fillTexts.some(t => t.text === 'SUPER EFFECTIVE!'),
      'static SUPER EFFECTIVE! indicator remains visible under reduced motion'
    );
    assert.ok(
      redMock.fillTexts.some(t => t.text.includes('HP')),
      'static HP readout remains visible under reduced motion'
    );

    // Also verify fallback full-canvas flash fillRect is suppressed when BattleGraphics is undefined
    globalThis.BattleGraphics = undefined;
    const redFallbackMock = makeMockCtx();
    battle.render(redFallbackMock.ctx);
    assert.equal(
      redFallbackMock.fillRects.some(r => r.x === 0 && r.y === 0 && r.w === CONSTANTS.CANVAS_WIDTH && r.h === 548 && String(r.fillStyle).startsWith('rgba(255,235,150')),
      false,
      'fallback full-canvas flash overlay is suppressed under reduced motion'
    );

    // Full motion active: shake offsets and BattleGraphics.drawFlash work normally
    globalThis.BattleGraphics = {
      drawFlash(ctx, width, height, alpha, color) {
        flashCalls.push({ width, height, alpha, color });
      },
    };
    globalThis.window = { ConductedMotionSafety: { prefersReducedMotion: () => false } };
    const fullMock = makeMockCtx();
    battle.render(fullMock.ctx);

    assert.notEqual(enemyXs[2], 464, 'enemy sprite shake is active under full motion');
    assert.notEqual(playerXs[2], 67, 'player sprite shake is active under full motion');
    assert.equal(flashCalls.length, 1, 'BattleGraphics.drawFlash renders under full motion');
    assert.ok(flashCalls[0].alpha > 0 && flashCalls[0].alpha <= 0.2, 'flash overlay alpha stays gentle');

    // 5b. Continuous vertical loco bobbing in drawLoco
    battle.drawEnemyTrain = origDrawEnemy;
    battle.drawPlayerTrain = origDrawPlayer;

    const bobBattle = makeBattle();
    const sampleTimers = [0, 0.35, 0.7, 1.05, 1.4, 1.75, 2.1, 2.45];

    globalThis.window = { ConductedMotionSafety: { prefersReducedMotion: () => true } };
    const redYs = [];
    for (const t of sampleTimers) {
      atlasCalls.length = 0;
      bobBattle.animationTimer = t;
      bobBattle.drawLoco(makeMockCtx().ctx, 464, 114, 'front', bobBattle.enemyActive);
      redYs.push(atlasCalls[0].y);
    }
    assert.equal(new Set(redYs).size, 1, `vertical loco bobbing must be suppressed under reduced motion (got Y values: ${redYs.join(', ')})`);

    globalThis.window = { ConductedMotionSafety: { prefersReducedMotion: () => false } };
    const fullYs = [];
    for (const t of sampleTimers) {
      atlasCalls.length = 0;
      bobBattle.animationTimer = t;
      bobBattle.drawLoco(makeMockCtx().ctx, 464, 114, 'front', bobBattle.enemyActive);
      fullYs.push(atlasCalls[0].y);
    }
    assert.ok(new Set(fullYs).size > 1, 'vertical loco bobbing remains active under full motion');
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
    if (prevBattleGraphics === undefined) delete globalThis.BattleGraphics;
    else globalThis.BattleGraphics = prevBattleGraphics;
    if (prevSpriteAtlas === undefined) delete globalThis.spriteAtlas;
    else globalThis.spriteAtlas = prevSpriteAtlas;
  }
}

// ---------------------------------------------------------------------------
// 6. WCAG 2.2 SC 2.3.1 (< 3 flashes in any 1-second window under default motion)
// ---------------------------------------------------------------------------
{
  const prevWin = globalThis.window;
  const origRandomInt = Utils.randomInt;
  try {
    globalThis.window = { ConductedMotionSafety: { prefersReducedMotion: () => false } };

    // 6a. Evolution form alternation stays strictly < 3 flashes in any 1s window
    const evoBattle = makeBattle();
    evoBattle.evolution = { train: evoBattle.playerActive, target: 2, timer: 0 };
    const swapTimes = [];
    let lastSpecies = null;
    evoBattle.drawLoco = (ctx, x, y, facing, shown) => {
      if (lastSpecies !== null && shown.speciesId !== lastSpecies) {
        swapTimes.push(evoBattle.evolution.timer);
      }
      lastSpecies = shown.speciesId;
    };
    const mock = makeMockCtx();
    // Sample at 60 fps across full 2.4s evolution duration
    for (let f = 0; f <= 144; f++) {
      evoBattle.evolution.timer = f / 60;
      evoBattle.drawEvolution(mock.ctx);
    }
    // Each full flash cycle is 2 form swaps (old -> new -> old); verify < 3 flashes (< 6 swaps) in any 1.0s window
    let maxSwapsIn1s = 0;
    for (let i = 0; i < swapTimes.length; i++) {
      const count = swapTimes.filter(t => t >= swapTimes[i] && t < swapTimes[i] + 1.0).length;
      if (count > maxSwapsIn1s) maxSwapsIn1s = count;
    }
    const maxFlashHz = maxSwapsIn1s / 2;
    assert.ok(
      maxFlashHz < 3,
      `evolution alternation must stay strictly below 3 Hz in any 1s window (got ${maxFlashHz} Hz, ${maxSwapsIn1s} swaps/s)`
    );

    // Under reduced motion, evolution performs at most 1 single transition (no strobing)
    globalThis.window = { ConductedMotionSafety: { prefersReducedMotion: () => true } };
    const redSwapTimes = [];
    lastSpecies = null;
    evoBattle.drawLoco = (ctx, x, y, facing, shown) => {
      if (lastSpecies !== null && shown.speciesId !== lastSpecies) {
        redSwapTimes.push(evoBattle.evolution.timer);
      }
      lastSpecies = shown.speciesId;
    };
    for (let f = 0; f <= 144; f++) {
      evoBattle.evolution.timer = f / 60;
      evoBattle.drawEvolution(mock.ctx);
    }
    assert.equal(redSwapTimes.length, 1, 'reduced-motion evolution transitions once without flickering');

    // 6b. Boxcar capture pulse flashes stay strictly < 3 flashes in any 1s window under default motion
    globalThis.window = { ConductedMotionSafety: { prefersReducedMotion: () => false } };
    Utils.randomInt = () => 0; // force all 4 shake stages
    const capBattle = makeBattle();
    capBattle.state = CONSTANTS.BATTLE_STATES.ITEM;
    capBattle.useBoxcar();
    const pulseTimes = [];
    let prevPulse = 0;
    let elapsed = 0;
    const dt = 1 / 60;
    for (let f = 0; f < 240 && !capBattle.battleEnded; f++) {
      capBattle.update(dt);
      elapsed += dt;
      if (capBattle.capturePulse > prevPulse) {
        pulseTimes.push(elapsed);
      }
      prevPulse = capBattle.capturePulse;
    }
    assert.equal(capBattle.battleEnded, true, 'capture sequence completes normally');
    assert.equal(pulseTimes.length, 4, 'capture sequence triggers all 4 shake stages');
    let maxPulsesIn1s = 0;
    for (let i = 0; i < pulseTimes.length; i++) {
      const count = pulseTimes.filter(t => t >= pulseTimes[i] && t < pulseTimes[i] + 1.0).length;
      if (count > maxPulsesIn1s) maxPulsesIn1s = count;
    }
    assert.ok(
      maxPulsesIn1s < 3,
      `capture pulse flashes must stay strictly below 3 flashes in any 1s window (got ${maxPulsesIn1s})`
    );
  } finally {
    Utils.randomInt = origRandomInt;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
}

// ---------------------------------------------------------------------------
// 7. Grand Transit title, overworld, fast-travel, and graphics.js motion safety
// ---------------------------------------------------------------------------
{
  const Game = require(path.join(ROOT, 'js', 'game.js'));
  const Graphics = require(path.join(ROOT, 'js', 'graphics.js'));

  const prevWin = globalThis.window;
  const prevDrawTile = globalThis.drawWorldTile;
  const prevDrawDeco = globalThis.drawWorldDecoration;
  const prevDrawChar = globalThis.drawWorldCharacter;
  const prevSpriteAtlas = globalThis.spriteAtlas;

  try {
    const ctrl = MotionSafety.createMotionSafety({ window: null, document: null, storage: null });
    globalThis.window = { ConductedMotionSafety: ctrl };

    const game = Object.create(Game.prototype);
    game.canvas = { width: CONSTANTS.CANVAS_WIDTH, height: CONSTANTS.CANVAS_HEIGHT };
    game.animClock = 0;
    game.fastTravelTransitionTime = 0;
    game.fastTravelTarget = 'CoalHarbor';
    game.fastTravelDestinations = ['PistonTown', 'CoalHarbor'];
    game.maps = {
      PistonTown: { id: 'PistonTown', name: 'Piston Town' },
      CoalHarbor: { id: 'CoalHarbor', name: 'Coal Harbor' },
    };
    game.player = {
      x: 2,
      y: 2,
      isMoving: true,
      direction: CONSTANTS.DIRECTIONS.DOWN,
      currentMap: 'PistonTown',
      visitedMaps: ['PistonTown', 'CoalHarbor'],
      getDisplayPosition() { return { x: 2, y: 2 }; },
    };
    game.currentMap = {
      id: 'PistonTown',
      name: 'Piston Town',
      width: 4,
      height: 4,
      getTile(x, y) { return (x === 1 && y === 1) ? 4 : 1; },
      decorations: [{ type: 'fountain', x: 2, y: 1 }],
      npcs: [{ id: 'npc1', x: 1, y: 2, direction: CONSTANTS.DIRECTIONS.DOWN }],
    };
    game.save = () => {};
    game.setState = s => { game.state = s; };

    // 7a. renderTitle: steady PRESS ENTER and static drawTitleTrain steam under reduced motion
    ctrl.setMode('reduce');
    game.animClock = 0.0;
    const titleRed0 = makeMockCtx();
    game.renderTitle(titleRed0.ctx);
    game.animClock = 0.6; // Math.floor(0.6 * 2) % 2 === 1 (blink-off phase in full motion)
    const titleRed1 = makeMockCtx();
    game.renderTitle(titleRed1.ctx);

    assert.ok(titleRed0.fillTexts.some(t => t.text === 'PRESS ENTER'), 'reduced motion shows PRESS ENTER at t=0.0');
    assert.ok(titleRed1.fillTexts.some(t => t.text === 'PRESS ENTER'), 'reduced motion keeps PRESS ENTER visible at t=0.6');
    const steamRed0 = titleRed0.fillRects.filter(r => r.fillStyle === '#d9e7df').map(r => r.x);
    const steamRed1 = titleRed1.fillRects.filter(r => r.fillStyle === '#d9e7df').map(r => r.x);
    assert.equal(steamRed0[0], steamRed1[0], 'reduced motion holds drawTitleTrain steam static');

    ctrl.setMode('full');
    game.animClock = 0.6;
    const titleFullOff = makeMockCtx();
    game.renderTitle(titleFullOff.ctx);
    assert.equal(titleFullOff.fillTexts.some(t => t.text === 'PRESS ENTER'), false, 'full motion blinks PRESS ENTER off at t=0.6');
    game.animClock = 0.0;
    const titleFull0 = makeMockCtx();
    game.renderTitle(titleFull0.ctx);
    const steamFull0 = titleFull0.fillRects.filter(r => r.fillStyle === '#d9e7df').map(r => r.x);
    const steamFull1 = titleFullOff.fillRects.filter(r => r.fillStyle === '#d9e7df').map(r => r.x);
    assert.notEqual(steamFull0[0], steamFull1[0], 'full motion drifts drawTitleTrain steam');

    // 7b. renderFastTravel: <= 2 Hz under full motion, steady high-contrast color under reduced motion, 0.6s timing preserved
    ctrl.setMode('full');
    const fullColors = [];
    for (let f = 0; f < 60; f++) {
      game.fastTravelTransitionTime = f / 60;
      const m = makeMockCtx();
      m.ctx.fillText = function (text) {
        if (text === 'ALL ABOARD...') fullColors.push(this.fillStyle);
      };
      game.renderFastTravel(m.ctx, true);
    }
    let colorTransitions = 0;
    for (let i = 1; i < fullColors.length; i++) {
      if (fullColors[i] !== fullColors[i - 1]) colorTransitions++;
    }
    assert.ok(colorTransitions / 2 < 3, `full-motion fast-travel pulse must be < 3 Hz (got ${colorTransitions / 2} Hz)`);

    ctrl.setMode('reduce');
    const redColors = new Set();
    for (let f = 0; f <= 36; f++) {
      game.fastTravelTransitionTime = f / 60;
      const m = makeMockCtx();
      m.ctx.fillText = function (text) {
        if (text === 'ALL ABOARD...') redColors.add(this.fillStyle);
      };
      game.renderFastTravel(m.ctx, true);
    }
    assert.equal(redColors.size, 1, 'reduced-motion fast-travel renders a single steady color');
    assert.ok(redColors.has('#f8f4e8'), 'reduced-motion fast-travel uses high-contrast #f8f4e8');

    game.fastTravelTransitionTime = 0;
    game.state = CONSTANTS.STATES.FAST_TRAVEL_TRANSITION;
    game.updateFastTravelTransition(0.5);
    assert.equal(game.state, CONSTANTS.STATES.FAST_TRAVEL_TRANSITION, 'fast travel stays in transition before 0.6s');
    game.updateFastTravelTransition(0.15);
    assert.equal(game.state, CONSTANTS.STATES.OVERWORLD, 'fast travel completes at 0.6s');
    assert.equal(game.player.currentMap, 'CoalHarbor', 'fast travel arrives at target map');

    // 7c. renderOverworld & drawFallbackTile gate ambient clock while keeping drawWorldCharacter advancing
    game.currentMap = {
      id: 'PistonTown',
      name: 'Piston Town',
      width: 4,
      height: 4,
      getTile(x, y) { return (x === 1 && y === 1) ? 4 : 1; },
      decorations: [{ type: 'fountain', x: 2, y: 1 }],
      npcs: [{ id: 'npc1', x: 1, y: 2, direction: CONSTANTS.DIRECTIONS.DOWN }],
    };
    const tileClocks = [];
    const decoClocks = [];
    const charClocks = [];
    globalThis.drawWorldTile = (_c, _t, _sx, _sy, _sz, _x, _y, opts) => { tileClocks.push(opts.clock); };
    globalThis.drawWorldDecoration = (_c, _d, _cx, _cy, _sz, opts) => { decoClocks.push(opts.clock); };
    globalThis.drawWorldCharacter = (_c, _ch, _sx, _sy, _sz, opts) => { charClocks.push(opts.clock); };

    game.animClock = 2.5;
    ctrl.setMode('reduce');
    game.renderOverworld(makeMockCtx().ctx);
    assert.ok(tileClocks.length > 0 && tileClocks.every(c => c === 0), 'reduced motion passes clock 0 to drawWorldTile');
    assert.ok(decoClocks.length > 0 && decoClocks.every(c => c === 0), 'reduced motion passes clock 0 to drawWorldDecoration');
    assert.ok(charClocks.length > 0 && charClocks.every(c => c === 2.5), 'drawWorldCharacter keeps advancing animClock');

    tileClocks.length = 0;
    decoClocks.length = 0;
    ctrl.setMode('full');
    game.renderOverworld(makeMockCtx().ctx);
    assert.ok(tileClocks.length > 0 && tileClocks.every(c => c === 2.5), 'toggling back to full motion restores tile clock immediately');
    assert.ok(decoClocks.length > 0 && decoClocks.every(c => c === 2.5), 'toggling back to full motion restores decoration clock immediately');

    // drawFallbackTile water stays static under reduced motion
    ctrl.setMode('reduce');
    game.animClock = 0.0;
    const fb0 = makeMockCtx();
    game.drawFallbackTile(fb0.ctx, 4, 0, 0, 32, 0, 0);
    game.animClock = 1.5;
    const fb1 = makeMockCtx();
    game.drawFallbackTile(fb1.ctx, 4, 0, 0, 32, 0, 0);
    assert.equal(fb0.fillRects[2].x, fb1.fillRects[2].x, 'reduced motion keeps drawFallbackTile water ripples static');

    // 7d. Direct js/graphics.js calls: drawWater & drawFountain gate defensively, drawWorldCharacter still steps
    const charKeys = [];
    globalThis.spriteAtlas = {
      draw(_ctx, key) { charKeys.push(key); },
    };

    ctrl.setMode('reduce');
    const water0 = makeMockCtx();
    const water1 = makeMockCtx();
    Graphics.WorldArt.drawWater(water0.ctx, 0, 0, 32, 1, 1, game.currentMap, 0);
    Graphics.WorldArt.drawWater(water1.ctx, 0, 0, 32, 1, 1, game.currentMap, 0.75);
    assert.equal(water0.fillRects[2].x, water1.fillRects[2].x, 'direct drawWater holds static phase under reduced motion');

    const fnt0 = makeMockCtx();
    const fnt1 = makeMockCtx();
    Graphics.WorldArt.drawWorldDecoration(fnt0.ctx, { type: 'fountain', x: 0, y: 0 }, 0, 0, 32, { map: game.currentMap, clock: 0 });
    Graphics.WorldArt.drawWorldDecoration(fnt1.ctx, { type: 'fountain', x: 0, y: 0 }, 0, 0, 32, { map: game.currentMap, clock: 0.25 });
    assert.equal(
      fnt0.fillRects[fnt0.fillRects.length - 1].x,
      fnt1.fillRects[fnt1.fillRects.length - 1].x,
      'direct drawFountain holds static phase under reduced motion'
    );

    charKeys.length = 0;
    Graphics.WorldArt.drawWorldCharacter(makeMockCtx().ctx, { isPlayer: true }, 0, 0, 32, {
      map: game.currentMap, moving: true, clock: 0, direction: 'down',
    });
    Graphics.WorldArt.drawWorldCharacter(makeMockCtx().ctx, { isPlayer: true }, 0, 0, 32, {
      map: game.currentMap, moving: true, clock: 0.2, direction: 'down',
    });
    assert.notEqual(charKeys[0], charKeys[1], 'drawWorldCharacter continues animating walk-step frames under reduced motion');

    ctrl.destroy();
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
    if (prevDrawTile === undefined) delete globalThis.drawWorldTile;
    else globalThis.drawWorldTile = prevDrawTile;
    if (prevDrawDeco === undefined) delete globalThis.drawWorldDecoration;
    else globalThis.drawWorldDecoration = prevDrawDeco;
    if (prevDrawChar === undefined) delete globalThis.drawWorldCharacter;
    else globalThis.drawWorldCharacter = prevDrawChar;
    if (prevSpriteAtlas === undefined) delete globalThis.spriteAtlas;
    else globalThis.spriteAtlas = prevSpriteAtlas;
  }
}

console.log('grand-transit-motion-safety tests passed');
