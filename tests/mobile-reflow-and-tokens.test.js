// WCAG 2.2 AA checks for focus-tokens.css, grand-transit.html, styles.css, and
// traindex.html (SC 1.4.3/G18, 1.4.10/C32, 1.4.11/G207, 2.4.11/C43, 2.5.3/G208,
// 2.5.8/C42). Uses indexOf scanning (no HTML tag regexes).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
// WCAG 2.2 normative thresholds (https://www.w3.org/TR/WCAG22/)
const TEXT_MIN = 4.5, NON_TEXT_MIN = 3.0; // SC 1.4.3/G18, SC 1.4.11/G207
const REFLOW_PX = 320, TARGET_MIN = 24, TOUCH_FLOOR = 36; // SC 1.4.10/C32, SC 2.5.8/C42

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

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
function closeBrace(s, open) {
  let depth = 1, i = open + 1;
  while (i < s.length && depth > 0) depth += (s[i] === '{') - (s[i++] === '}');
  return depth === 0 ? i : -1;
}

function braceBlock(css, marker) {
  const s = stripComments(css), at = s.indexOf(marker);
  const open = at === -1 ? -1 : s.indexOf('{', at + marker.length);
  const end = open === -1 ? -1 : closeBrace(s, open);
  return end === -1 ? null : s.slice(open + 1, end - 1);
}

function ruleDecls(css, selector) {
  const s = stripComments(css), decls = {};
  for (let pos = 0, open; (open = s.indexOf('{', pos)) !== -1; ) {
    const hdr = s.slice(pos, open).trim();
    if (/^@(media|supports|keyframes)\b/.test(hdr)) {
      if ((pos = closeBrace(s, open)) === -1) break;
      continue;
    }
    const close = s.indexOf('}', open + 1);
    if (close === -1) break;
    if (hdr.replace(/^}\s*/, '').replace(/\s+/g, ' ').trim() === selector) {
      for (const d of s.slice(open + 1, close).split(';')) {
        const c = d.indexOf(':');
        if (c > 0) decls[d.slice(0, c).trim().toLowerCase()] = d.slice(c + 1).trim();
      }
    }
    pos = close + 1;
  }
  return decls;
}

function readButton(html, id) {
  const lower = html.toLowerCase(), idIdx = lower.indexOf('id="' + id.toLowerCase() + '"');
  if (idIdx === -1) return null;
  const openStart = lower.lastIndexOf('<button', idIdx), openEnd = html.indexOf('>', idIdx);
  const closeStart = lower.indexOf('</button', openEnd + 1);
  if (openStart === -1 || openEnd === -1 || closeStart === -1) return null;
  const openTag = html.slice(openStart, openEnd + 1), ariaIdx = openTag.toLowerCase().indexOf('aria-label="');
  const ariaLabel = ariaIdx === -1 ? null : openTag.slice(ariaIdx + 12, openTag.indexOf('"', ariaIdx + 12));
  const inner = html.slice(openEnd + 1, closeStart);
  let text = '', pos = 0;
  for (let lt, gt; (lt = inner.indexOf('<', pos)) !== -1 && (gt = inner.indexOf('>', lt + 1)) !== -1; pos = gt + 1) text += inner.slice(pos, lt);
  return { text: (text + inner.slice(pos)).replace(/\s+/g, ' ').trim(), ariaLabel };
}

function px(val, label) {
  const m = (val || '').match(/^(\d+(?:\.\d+)?)px$/);
  assert.ok(m, label + ': expected px, got "' + val + '"');
  return Number(m[1]);
}

function evalLenPx(expr, containerPx, label) {
  const t = (expr || '').trim();
  if (/^\d+(?:\.\d+)?px$/.test(t)) return Number(t.slice(0, -2));
  const m = t.match(/^min\(\s*([^,]+)\s*,\s*([^)]+)\s*\)$/);
  assert.ok(m, label + ': expected px or min(a, b), got "' + expr + '"');
  const term = (a) => (a.trim().endsWith('%') ? (Number(a.trim().slice(0, -1)) / 100) * containerPx : px(a.trim(), label));
  return Math.min(term(m[1]), term(m[2]));
}

// 1. focus-tokens.css — SC 1.4.11 (G207) & SC 1.4.3 (G18) contrast tokens
const focusCss = read('focus-tokens.css'), rootVars = ruleDecls(focusCss, ':root');
assert.ok(contrastRatio(rootVars['--control-border-rest'], '#1a1422') >= NON_TEXT_MIN, '--control-border-rest must meet >= 3.0:1 on #1a1422 (SC 1.4.11/G207)');
assert.ok(contrastRatio(rootVars['--evo-chain-ink'], '#e9edf2') >= TEXT_MIN, '--evo-chain-ink must meet >= 4.5:1 on #e9edf2 (SC 1.4.3/G18)');
assert.ok(contrastRatio(rootVars['--evo-chain-ink'], '#ffffff') >= TEXT_MIN, '--evo-chain-ink must meet >= 4.5:1 on #ffffff (SC 1.4.3/G18)');
assert.ok(focusCss.includes(':focus-visible') && braceBlock(focusCss, '@media (forced-colors: active)'), 'focus-tokens.css must retain :focus-visible and forced-colors rules');

// 2. grand-transit.html — SC 2.5.3 Label in Name (G208)
const grandHtml = read('grand-transit.html');
for (const id of ['btn-menu', 'btn-b', 'btn-a']) {
  const btn = readButton(grandHtml, id);
  assert.ok(btn && btn.text && btn.ariaLabel, '#' + id + ' must have visible text and aria-label');
  assert.ok(btn.ariaLabel.toLowerCase().startsWith(btn.text.toLowerCase()), '#' + id + ' aria-label must start with visible text (SC 2.5.3/G208)');
}
assert.match(readButton(grandHtml, 'btn-menu').text, /\S+\s+\S+/, '#btn-menu visible text must separate words with whitespace');

// 3. styles.css — SC 2.5.8 (C42) touch targets & non-overlapping 320px flex layout
const stylesCss = read('styles.css');
assert.equal(ruleDecls(stylesCss, '#mobile-controls').display, 'none', '#mobile-controls must stay hidden on desktop');
const bp840 = braceBlock(stylesCss, '@media (max-width: 840px)'), bp480 = braceBlock(stylesCss, '@media (max-width: 480px)');
assert.ok(bp840 && bp480, 'styles.css must define 840px and 480px mobile breakpoints');
const act840 = ruleDecls(bp840, '#action-buttons'), act480 = ruleDecls(bp480, '#action-buttons');
assert.match(ruleDecls(bp840, '#mobile-controls').display || '', /^flex\b/, '#mobile-controls must use flex layout');
assert.equal(act840.display, 'flex', '#action-buttons must use flex layout');
for (const [tag, act] of [['840px', act840], ['480px', act480]]) {
  assert.notEqual(act.position, 'absolute', tag + ' #action-buttons must not be position: absolute');
  assert.ok(!(act.transform || '').includes('rotate('), tag + ' #action-buttons must not rotate');
}
for (const [tag, blk] of [['840px', bp840], ['480px', bp480]]) {
  for (const sel of ['.dpad-btn', '.action-btn', '.action-b', '.action-menu']) {
    const d = ruleDecls(blk, sel), w = px(d.width, tag + ' ' + sel), h = px(d.height, tag + ' ' + sel);
    assert.ok(w >= TARGET_MIN && h >= TARGET_MIN && w >= TOUCH_FLOOR && h >= TOUCH_FLOOR, tag + ' ' + sel + ' must be >= 36x36px (> 24px SC 2.5.8/C42), got ' + w + 'x' + h);
  }
}
const gap480 = px(ruleDecls(bp480, '#mobile-controls').gap, '480px gap');
const dpadW = px(ruleDecls(bp480, '.dpad-btn').width, '480px .dpad-btn') * 3;
const pairW = px(ruleDecls(bp480, '.action-b').width, '480px .action-b') + px(ruleDecls(bp480, '.action-pair').gap, '480px .action-pair') + px(ruleDecls(bp480, '.action-btn').width, '480px .action-btn');
const actionsW = Math.max(px(ruleDecls(bp480, '.action-menu').width, '480px .action-menu'), pairW);
assert.ok(gap480 > 0 && dpadW + gap480 + actionsW <= REFLOW_PX - 56, '320px mobile controls must fit within 264px inner width with positive gap');

// 4. traindex.html — SC 1.4.10 (C32) reflow, SC 2.4.11 (C43) focus flow, SC 1.4.3 contrast
const traindexHtml = read('traindex.html'), styleStart = traindexHtml.indexOf('>', traindexHtml.toLowerCase().indexOf('<style')) + 1;
const traindexCss = traindexHtml.slice(styleStart, traindexHtml.toLowerCase().indexOf('</style', styleStart));
const bodyInner320 = REFLOW_PX - 40; // body horizontal padding: 20px * 2
const gridMatch = (ruleDecls(traindexCss, '.train-grid')['grid-template-columns'] || '').match(/repeat\(\s*auto-fill\s*,\s*minmax\(\s*(.+?)\s*,\s*1fr\s*\)\s*\)/);
assert.ok(gridMatch && evalLenPx(gridMatch[1], bodyInner320, '.train-grid') <= bodyInner320, '.train-grid must reflow within 320px (SC 1.4.10/C32)');
assert.ok(evalLenPx(ruleDecls(traindexCss, '.controls input').width, bodyInner320, '.controls input') <= bodyInner320, '.controls input must reflow within 320px');
assert.notEqual(ruleDecls(traindexCss, '.back-button').position, 'fixed', '.back-button must not be position: fixed (SC 2.4.11/C43)');
assert.ok(px(ruleDecls(traindexCss, 'html')['scroll-padding-top'], 'html scroll-padding-top') > 0, 'traindex.html must set positive html scroll-padding-top (SC 2.4.11/C43)');
const navStart = traindexHtml.indexOf('<nav aria-label="Breadcrumb">'), navEnd = traindexHtml.indexOf('</nav>', navStart);
assert.ok(navStart !== -1 && navEnd !== -1 && traindexHtml.slice(navStart, navEnd).includes('class="back-button"'), '.back-button must live inside <nav aria-label="Breadcrumb">');
assert.ok(navEnd < traindexHtml.indexOf('<header class="header">'), 'breadcrumb nav must precede <header class="header">');
assert.equal(ruleDecls(traindexCss, '.evolution-chain').color, 'var(--evo-chain-ink)', '.evolution-chain must use var(--evo-chain-ink)');

// 5. Narrow-viewport reflow & navigation accessibility (SC 1.4.10, 2.4.6, 4.1.2, 2.5.8)
// 5a. focus-tokens.css includes summary in :focus-visible, legacy :focus fallback, and forced-colors
assert.ok(focusCss.includes('summary:focus-visible'), 'focus-tokens.css must include summary:focus-visible');
assert.ok(braceBlock(focusCss, '@supports not selector(:focus-visible)').includes('summary:focus'), 'focus-tokens.css legacy fallback must include summary:focus');
assert.ok(braceBlock(focusCss, '@media (forced-colors: active)').includes('summary:focus-visible'), 'focus-tokens.css forced-colors must include summary:focus-visible');

// 5b. styles.css body removes min-width: 320px and overflow-x: hidden; <=840px reflows save-load controls and keeps info/nav visible
const bodyDecls = ruleDecls(stylesCss, 'body');
assert.notEqual(bodyDecls['overflow-x'], 'hidden', 'styles.css body must not set overflow-x: hidden (SC 1.4.10)');
assert.notEqual(bodyDecls['min-width'], '320px', 'styles.css body must not set min-width: 320px (SC 1.4.10)');

const saveGrid840 = ruleDecls(bp840, '#save-load-controls');
assert.match(saveGrid840['grid-template-columns'] || '', /repeat\(\s*2\s*,/, 'styles.css <=840px #save-load-controls must use a 2-column grid');
const saveBtn840 = ruleDecls(bp840, '.save-load-btn');
assert.notEqual(saveBtn840['font-size'], '0', 'styles.css <=840px .save-load-btn must not set font-size: 0');
assert.ok(px(saveBtn840['min-height'], '840px .save-load-btn min-height') >= 44, 'styles.css <=840px .save-load-btn must be >= 44px tall');
const saveLabel840 = ruleDecls(bp840, '.save-load-btn span:last-child');
assert.notEqual(saveLabel840.display, 'none', 'styles.css <=840px must not hide .save-load-btn span:last-child');
assert.ok(!bp840.includes('#controls-info') && !bp840.includes('#game-info'), 'styles.css <=840px must not hide #controls-info or #game-info');
assert.ok(px(ruleDecls(stylesCss, '.disclosure-summary')['min-height'], '.disclosure-summary min-height') >= 44, 'styles.css .disclosure-summary must keep min-height >= 44px (SC 2.5.8)');

// 5c. grand-transit.html save/load buttons have type="button" and aria-hidden="true" on .button-code
for (const [id, expectedLabel] of [
  ['btn-save', 'Save journey'],
  ['btn-load', 'Load journey'],
  ['btn-export', 'Export token'],
  ['btn-import', 'Import token'],
]) {
  const lower = grandHtml.toLowerCase();
  const idIdx = lower.indexOf('id="' + id + '"');
  assert.ok(idIdx !== -1, 'grand-transit.html must contain #' + id);
  const openStart = lower.lastIndexOf('<button', idIdx);
  const openEnd = grandHtml.indexOf('>', idIdx);
  const closeStart = lower.indexOf('</button', openEnd + 1);
  assert.ok(openStart !== -1 && openEnd !== -1 && closeStart !== -1, 'grand-transit.html must have valid <button> for #' + id);
  const openTag = grandHtml.slice(openStart, openEnd + 1);
  const inner = grandHtml.slice(openEnd + 1, closeStart);
  assert.ok(openTag.includes('type="button"'), '#' + id + ' must declare type="button"');
  const codeIdx = inner.indexOf('class="button-code"');
  assert.ok(codeIdx !== -1, '#' + id + ' must retain .button-code span');
  const codeTag = inner.slice(inner.lastIndexOf('<span', codeIdx), inner.indexOf('>', codeIdx) + 1);
  assert.ok(codeTag.includes('aria-hidden="true"'), '#' + id + ' .button-code span must set aria-hidden="true"');
  assert.ok(inner.includes(expectedLabel), '#' + id + ' must retain visible label "' + expectedLabel + '"');
}

// 5d. grand-transit.html has <nav aria-label="Related games and guides"> with all 3 links and native <details>/<summary>
const relNavAttr = grandHtml.indexOf('aria-label="Related games and guides"');
assert.ok(relNavAttr !== -1, 'grand-transit.html must include a nav labeled "Related games and guides"');
const relNavStart = grandHtml.lastIndexOf('<nav', relNavAttr);
const relNavEnd = grandHtml.indexOf('</nav>', relNavAttr);
assert.ok(relNavStart !== -1 && relNavEnd !== -1, 'Related games and guides landmark must be a <nav> element');
const relNavBlock = grandHtml.slice(relNavStart, relNavEnd + 6);
for (const linkText of ['Open Traindex', 'Play Copper Version', 'Play Runaway Junction']) {
  assert.ok(relNavBlock.includes(linkText), '<nav aria-label="Related games and guides"> must include "' + linkText + '"');
}
for (const [containerId, summaryText] of [['controls-info', 'Control notation'], ['game-info', 'Service brief']]) {
  const cStart = grandHtml.indexOf('id="' + containerId + '"');
  assert.ok(cStart !== -1, 'grand-transit.html must retain #' + containerId);
  const dStart = grandHtml.indexOf('<details', cStart);
  const dEnd = grandHtml.indexOf('</details>', dStart);
  assert.ok(dStart !== -1 && dEnd !== -1, '#' + containerId + ' must wrap content in native <details>');
  const detailsBlock = grandHtml.slice(dStart, dEnd + 10);
  const sStart = detailsBlock.indexOf('<summary');
  const sEnd = detailsBlock.indexOf('</summary>', sStart);
  assert.ok(sStart !== -1 && sEnd !== -1, '#' + containerId + ' <details> must include a <summary>');
  assert.ok(detailsBlock.slice(sStart, sEnd).includes(summaryText), '#' + containerId + ' <summary> must include "' + summaryText + '"');
}

// 5e. runaway.html body has no overflow-x: hidden and portrait <=720px collapses .panel to 3 columns
const runawayHtml = read('runaway.html');
const rStyleStart = runawayHtml.indexOf('>', runawayHtml.toLowerCase().indexOf('<style')) + 1;
const runawayCss = runawayHtml.slice(rStyleStart, runawayHtml.toLowerCase().indexOf('</style', rStyleStart));
assert.notEqual(ruleDecls(runawayCss, 'body')['overflow-x'], 'hidden', 'runaway.html body must not set overflow-x: hidden (SC 1.4.10)');
assert.equal(ruleDecls(runawayCss, '.yard-tab')['min-width'], '0', 'runaway.html .yard-tab must set min-width: 0 (SC 1.4.10)');
assert.equal(ruleDecls(runawayCss, '.drive, .panel')['min-width'], '0', 'runaway.html .panel must set min-width: 0 (SC 1.4.10)');
const rBp720 = braceBlock(runawayCss, '@media (max-width: 720px)');
assert.ok(rBp720, 'runaway.html must define @media (max-width: 720px)');
assert.match(ruleDecls(rBp720, '.panel')['grid-template-columns'] || '', /repeat\(\s*3\s*,\s*minmax\(\s*44px\s*,\s*1fr\s*\)\s*\)/, 'runaway.html <=720px .panel must collapse to 3 columns of minmax(44px, 1fr)');

console.log('mobile-reflow-and-tokens.test: ok');
