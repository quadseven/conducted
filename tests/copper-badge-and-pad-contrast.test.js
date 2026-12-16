// WCAG 2.2 AA checks for #pad-toggle border contrast (SC 1.4.11 / G207) and
// Copper canvas badge palette & shared helper (SC 1.4.3 / G18).
// Plain Node only; uses indexOf scanning (no HTML tag regexes).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../copper/tests/harness');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
// WCAG 2.2 normative thresholds (https://www.w3.org/TR/WCAG22/)
const TEXT_MIN = 4.5; // SC 1.4.3 Contrast (Minimum) / Technique G18
const NON_TEXT_MIN = 3.0; // SC 1.4.11 Non-text Contrast / Technique G207

function luminance(hex) {
  const h = hex.trim().replace(/^#/, '');
  const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
  assert.match(full, /^[0-9a-fA-F]{6}$/, 'expected hex color, got ' + hex);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const l1 = luminance(a), l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractInlineStyle(html) {
  const lower = html.toLowerCase();
  const open = lower.indexOf('<style');
  assert.notEqual(open, -1, 'expected inline <style> block');
  const start = lower.indexOf('>', open) + 1;
  const end = lower.indexOf('</style', start);
  assert.notEqual(end, -1, 'expected closing </style> tag');
  return html.slice(start, end);
}

function ruleDecls(css, selector) {
  const s = css.replace(/\/\*[\s\S]*?\*\//g, ''), decls = {};
  for (let pos = 0, open; (open = s.indexOf('{', pos)) !== -1; ) {
    const hdr = s.slice(pos, open).replace(/^}\s*/, '').replace(/\s+/g, ' ').trim();
    const close = s.indexOf('}', open + 1);
    if (close === -1) break;
    if (hdr === selector) {
      for (const d of s.slice(open + 1, close).split(';')) {
        const c = d.indexOf(':');
        if (c > 0) decls[d.slice(0, c).trim().toLowerCase()] = d.slice(c + 1).trim();
      }
    }
    pos = close + 1;
  }
  return decls;
}

// 1. #pad-toggle resting border in index.html & copper/index.html (SC 1.4.11 / G207)
const focusVars = ruleDecls(read('focus-tokens.css'), ':root');
const borderHex = focusVars['--control-border-rest'];
assert.ok(borderHex, 'focus-tokens.css must define --control-border-rest');
for (const page of ['index.html', 'copper/index.html']) {
  const css = extractInlineStyle(read(page));
  const bgHex = ruleDecls(css, ':root')['--bg'];
  const padToggle = ruleDecls(css, '#pad-toggle');
  assert.ok(padToggle.border && padToggle.border.includes('var(--control-border-rest)'), page + ' #pad-toggle border must use var(--control-border-rest)');
  assert.ok(!padToggle.border.includes('#3f3754'), page + ' #pad-toggle must not keep low-contrast #3f3754');
  const ratio = contrastRatio(borderHex, bgHex);
  assert.ok(ratio >= NON_TEXT_MIN, page + ' #pad-toggle border ' + borderHex + ' on ' + bgHex + ' must meet >= 3.0:1 (got ' + ratio.toFixed(2) + ':1)');
}

// 2. Copper badge palette contrast & VFX CD.typeColor preservation (SC 1.4.3 / G18)
const { CD } = H.load();
const expectedVfx = {
  STEAM: '#d0703f', ELECTRIC: '#e3b53a', DIESEL: '#8a6a4a', MAGLEV: '#9a6cc8',
  FREIGHT: '#5a7a96', PASSENGER: '#b4a888', NUCLEAR: '#6cbf4a', MONORAIL: '#4aa8b8',
};
for (const type of Array.from(CD.types.TYPES)) {
  assert.strictEqual(CD.typeColor[type], expectedVfx[type], 'CD.typeColor.' + type + ' must remain unchanged for battle VFX');
  const pair = CD.badgePalette && CD.badgePalette.type && CD.badgePalette.type[type];
  assert.ok(pair && pair.bg && pair.fg, 'CD.badgePalette.type.' + type + ' must define { bg, fg }');
  const ratio = contrastRatio(pair.fg, pair.bg);
  assert.ok(ratio >= TEXT_MIN, 'type badge ' + type + ' (' + pair.fg + ' on ' + pair.bg + ') must meet >= 4.5:1 (got ' + ratio.toFixed(2) + ':1)');
}
for (const st of Object.keys(CD.battle.STATUS_TEXT)) {
  const entry = CD.badgePalette && CD.badgePalette.status && CD.badgePalette.status[st];
  assert.ok(entry && entry.label && entry.bg && entry.fg, 'CD.badgePalette.status.' + st + ' must define { label, bg, fg }');
  const ratio = contrastRatio(entry.fg, entry.bg);
  assert.ok(ratio >= TEXT_MIN, 'status badge ' + st + ' (' + entry.fg + ' on ' + entry.bg + ') must meet >= 4.5:1 (got ' + ratio.toFixed(2) + ':1)');
}

// 3. Runtime pixel check on Copper Surface for typeChip & statusTag
function hasColorInRect(surf, x, y, w, h, colorHex) {
  const target = CD.gfx.hex(colorHex);
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      if (surf.data[py * surf.w + px] === target) return true;
    }
  }
  return false;
}

const { Surface } = CD.gfx;
for (const type of Array.from(CD.types.TYPES)) {
  const pair = CD.badgePalette.type[type];
  const s1 = new Surface(90, 20);
  const w1 = CD.partyScreen.typeChip(s1, 2, 2, type);
  assert.ok(w1 > 6, 'typeChip must return positive width for ' + type);
  assert.ok(hasColorInRect(s1, 3, 3, w1 - 2, 8, pair.bg), 'typeChip ' + type + ' must fill with badge bg');
  assert.ok(hasColorInRect(s1, 3, 3, w1 - 2, 8, pair.fg), 'typeChip ' + type + ' must draw text with badge fg');
  if (pair.fg !== CD.pal.white) {
    assert.ok(!hasColorInRect(s1, 3, 3, w1 - 2, 8, CD.pal.white), 'typeChip ' + type + ' must not draw P.white on bright fill');
  }
  const s2 = new Surface(90, 20);
  CD.partyScreen.typeChip(s2, 2, 2, type, { w: 60, h: 12, center: true });
  assert.ok(hasColorInRect(s2, 3, 3, 58, 10, pair.fg), 'centered MoveMenu typeChip ' + type + ' must draw text with badge fg');
}
for (const st of Object.keys(CD.battle.STATUS_TEXT)) {
  const entry = CD.badgePalette.status[st];
  const s = new Surface(30, 16);
  const w = CD.partyScreen.statusTag(s, 2, 2, st);
  assert.strictEqual(w, 18, 'statusTag ' + st + ' must draw 18px pill');
  assert.ok(hasColorInRect(s, 3, 3, 16, 7, entry.bg), 'statusTag ' + st + ' must fill with badge bg');
  assert.ok(hasColorInRect(s, 3, 3, 16, 7, entry.fg), 'statusTag ' + st + ' must draw text with badge fg');
}
assert.strictEqual(CD.partyScreen.statusTag(new Surface(30, 16), 2, 2, null), 0, 'statusTag(null) must be a no-op');

// 4. Shared helper wiring across battlescene.js, partyui.js, and dex.js
const battleSrc = read('copper/src/game/battlescene.js');
const partySrc = read('copper/src/game/partyui.js');
const dexSrc = read('copper/src/game/dex.js');
const menuSrc = read('copper/src/game/menu.js');
const titleSrc = read('copper/src/game/title.js');
assert.ok(battleSrc.includes('CD.partyScreen.statusTag('), 'battlescene.js must render status tags via CD.partyScreen.statusTag');
assert.ok(battleSrc.includes('CD.partyScreen.typeChip('), 'battlescene.js must render move type chips via CD.partyScreen.typeChip');
assert.ok(!battleSrc.includes('STATUS_TAG'), 'battlescene.js must not keep local hardcoded STATUS_TAG colors');
assert.ok(battleSrc.includes('CD.typeColor[type]'), 'battlescene.js playFx must keep using CD.typeColor for VFX');
assert.ok(partySrc.includes('CD.badgePalette') && partySrc.includes('drawBadge'), 'partyui.js must route badges through drawBadge and CD.badgePalette');
assert.ok(dexSrc.includes('CD.partyScreen.typeChip('), 'dex.js must render type chips via CD.partyScreen.typeChip');

// 5. Semantic ink tokens in CD.pal (SC 1.4.3 / G18) and existing art color preservation
const P = CD.pal;
assert.strictEqual(P.red, '#c8513f', 'CD.pal.red must remain unchanged for overworld sprites and art');
assert.strictEqual(P.copperD, '#8b5230', 'CD.pal.copperD must remain unchanged for panel rims and art');
assert.strictEqual(P.paper, '#f7f0dc', 'CD.pal.paper must remain unchanged');

const semanticInkSurfaces = [
  ['inkMuted', [
    ['P.paper', P.paper],
    ['P.cream', P.cream],
    ['#eef2f6', '#eef2f6'],
    ['#f4ecd8', '#f4ecd8'],
    ['intro top #f4ead0', '#f4ead0'],
    ['intro hint #f2e7cc', '#f2e7cc'],
  ]],
  ['inkAlert', [
    ['P.paper', P.paper],
    ['P.cream', P.cream],
    ['swap row #f0d8a8', '#f0d8a8'],
  ]],
  ['inkCopper', [
    ['recessed strip #dfd0b4', '#dfd0b4'],
    ['P.paper', P.paper],
    ['P.cream', P.cream],
  ]],
];
const seenSemanticHex = new Set();
for (const [token, surfaces] of semanticInkSurfaces) {
  assert.strictEqual(typeof P[token], 'string', 'CD.pal.' + token + ' must be a hex color string');
  assert.match(P[token], /^#[0-9a-fA-F]{6}$/, 'CD.pal.' + token + ' must be a valid 6-digit hex string (got ' + P[token] + ')');
  const norm = P[token].toLowerCase();
  assert.ok(!seenSemanticHex.has(norm), 'CD.pal.' + token + ' (' + P[token] + ') must be distinct from other semantic ink tokens');
  seenSemanticHex.add(norm);
  for (const [label, bg] of surfaces) {
    const ratio = contrastRatio(P[token], bg);
    assert.ok(
      ratio >= TEXT_MIN,
      'CD.pal.' + token + ' (' + P[token] + ') on ' + label + ' (' + bg + ') must meet >= 4.5:1 (got ' + ratio.toFixed(2) + ':1)'
    );
  }
}

// 6. Five Copper screen modules use semantic ink tokens instead of low-contrast literals
assert.ok(dexSrc.includes('P.inkMuted'), 'dex.js must use P.inkMuted for secondary Traindex text');
assert.ok(!dexSrc.includes("'#8a7a6a'") && !dexSrc.includes("'#a09080'"), 'dex.js must not retain low-contrast #8a7a6a or #a09080 literals');

assert.ok(partySrc.includes('P.inkAlert') && partySrc.includes('P.inkMuted'), 'partyui.js must use P.inkAlert and P.inkMuted');
assert.ok(!partySrc.includes('P.red'), 'partyui.js must not use low-contrast P.red for status/warning text');
assert.ok(!partySrc.includes("'#8a7a6a'") && !partySrc.includes("'#a09080'"), 'partyui.js must not retain low-contrast #8a7a6a or #a09080 literals');

assert.ok(battleSrc.includes("'No PP left!', ox + 166, oy + 16, P.inkAlert"), 'battlescene.js must draw No PP left! with P.inkAlert');
assert.ok(battleSrc.includes('m.pp === 0 ? P.inkAlert : P.ink'), 'battlescene.js must draw zero-PP count with P.inkAlert');

assert.ok(menuSrc.includes('P.inkMuted') && menuSrc.includes('P.inkCopper'), 'menu.js must use P.inkMuted and P.inkCopper');
assert.ok(!menuSrc.includes("'#8a6a52'"), 'menu.js must not retain low-contrast #8a6a52 literals');
assert.ok(menuSrc.includes("'STAMPS ' + summary.earned + '/' + summary.total, ox + 207, oy + 111, P.inkCopper"), 'menu.js must draw STAMPS count with P.inkCopper');

assert.ok(titleSrc.includes('P.inkMuted'), 'title.js must use P.inkMuted for NameEntry and intro skip hints');
assert.ok(!titleSrc.includes("'#8a7a6a'"), 'title.js must not retain low-contrast #8a7a6a literals');

// 7. Runaway Junction .panel button.red gradient contrast against --cream (SC 1.4.3 / G18)
const runawayCss = extractInlineStyle(read('runaway.html'));
const runawayVars = ruleDecls(runawayCss, ':root');
const creamHex = runawayVars['--cream'];
const redTopHex = runawayVars['--red-btn-top'];
const redBottomHex = runawayVars['--red-btn-bottom'];
assert.ok(creamHex, 'runaway.html :root must define --cream');
assert.strictEqual(redTopHex, '#a83728', 'runaway.html :root must define --red-btn-top: #a83728');
assert.strictEqual(redBottomHex, '#7d211d', 'runaway.html :root must define --red-btn-bottom: #7d211d');
const redBtnRule = ruleDecls(runawayCss, '.panel button.red');
assert.ok(
  redBtnRule.background && redBtnRule.background.includes('var(--red-btn-top)') && redBtnRule.background.includes('var(--red-btn-bottom)'),
  'runaway.html .panel button.red must use var(--red-btn-top) and var(--red-btn-bottom)'
);
assert.ok(!redBtnRule.background.includes('#b8412f'), 'runaway.html .panel button.red must not keep low-contrast #b8412f');
for (const [label, stopHex] of [['--red-btn-top', redTopHex], ['--red-btn-bottom', redBottomHex]]) {
  const ratio = contrastRatio(creamHex, stopHex);
  assert.ok(
    ratio >= TEXT_MIN,
    'runaway.html .panel button.red ' + label + ' (' + creamHex + ' on ' + stopHex + ') must meet >= 4.5:1 (got ' + ratio.toFixed(2) + ':1)'
  );
}

console.log('copper-badge-and-pad-contrast.test: ok');
