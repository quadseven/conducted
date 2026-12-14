// Guards WCAG 2.2 SC 1.4.4 (Resize Text) viewport zoom unlock and scoped
// touch-action rules across Conducted and Grand Transit entry points.
//
// Uses indexOf-based tag scanning (no HTML tag regexes) to extract <meta>
// elements cleanly.
//
// Run with: node tests/viewport-zoom-touch-action.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const EXPECTED_VIEWPORT = 'width=device-width, initial-scale=1, viewport-fit=cover';

// Extract attribute value from an opening HTML tag string using indexOf scanning.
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
        if (valEnd !== -1) {
          return tag.slice(valStart + 1, valEnd);
        }
      }
    }
    pos += needle.length;
  }
  return null;
}

// Return all content values for <meta name="viewport"> tags in an HTML document.
function extractViewportContents(html) {
  const lower = html.toLowerCase();
  const results = [];
  let pos = 0;
  while (pos < lower.length) {
    const start = lower.indexOf('<meta', pos);
    if (start === -1) break;
    const nextChar = lower[start + 5];
    if (nextChar && nextChar !== ' ' && nextChar !== '\t' && nextChar !== '\n' && nextChar !== '\r' && nextChar !== '>') {
      pos = start + 5;
      continue;
    }
    const end = lower.indexOf('>', start);
    if (end === -1) break;
    const tag = html.slice(start, end + 1);
    const name = readAttr(tag, 'name');
    if (name && name.toLowerCase() === 'viewport') {
      const content = readAttr(tag, 'content');
      if (content !== null) results.push(content);
    }
    pos = end + 1;
  }
  return results;
}

// Parse a viewport content string into a map of lowercase directive -> value.
function parseViewportDirectives(content) {
  const directives = new Map();
  for (const part of content.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) {
      directives.set(trimmed.toLowerCase(), '');
    } else {
      directives.set(
        trimmed.slice(0, eq).trim().toLowerCase(),
        trimmed.slice(eq + 1).trim().toLowerCase()
      );
    }
  }
  return directives;
}

// Assert a viewport content string does not disable or cap user zoom.
function assertZoomUnlocked(content, label) {
  const directives = parseViewportDirectives(content);
  const userScalable = directives.get('user-scalable');
  assert.ok(
    userScalable !== 'no' && userScalable !== '0',
    label + ': viewport must not disable zoom via user-scalable=' + userScalable
  );
  if (directives.has('maximum-scale')) {
    const maxScale = Number(directives.get('maximum-scale'));
    assert.ok(
      Number.isFinite(maxScale) && maxScale >= 2,
      label + ': viewport maximum-scale must allow at least 200% zoom, got ' + directives.get('maximum-scale')
    );
  }
}

// Extract all CSS declaration blocks for an exact selector.
function extractCssRuleBlocks(css, selector) {
  const blocks = [];
  let pos = 0;
  while ((pos = css.indexOf(selector, pos)) !== -1) {
    const before = pos > 0 ? css[pos - 1] : '\n';
    const afterStart = pos + selector.length;
    let cursor = afterStart;
    while (cursor < css.length && /\s/.test(css[cursor])) cursor++;
    if ((before === '\n' || before === ' ' || before === '\t' || before === '}' || before === '\r') && css[cursor] === '{') {
      const close = css.indexOf('}', cursor);
      if (close !== -1) {
        blocks.push(css.slice(cursor + 1, close));
        pos = close + 1;
        continue;
      }
    }
    pos = afterStart;
  }
  return blocks;
}

// 1. All primary game HTML entry points use the standardized compliant viewport tag.
const GAME_ENTRY_POINTS = [
  'index.html',
  'copper/index.html',
  'grand-transit.html',
  'runaway.html',
];

for (const rel of GAME_ENTRY_POINTS) {
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const viewports = extractViewportContents(html);
  assert.equal(viewports.length, 1, rel + ' must declare exactly one meta[name="viewport"] tag');
  assert.equal(viewports[0], EXPECTED_VIEWPORT, rel + ' viewport must match the standardized compliant pattern');
  assertZoomUnlocked(viewports[0], rel);
}

// 2. Every HTML file in the repository must keep zoom unlocked.
for (const rel of ['traindex.html', 'error-test.html']) {
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  for (const content of extractViewportContents(html)) {
    assertZoomUnlocked(content, rel);
  }
}

// 3. js/main.js no longer attaches a document-level touchend listener calling preventDefault().
const mainJs = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
assert.ok(
  !/document\.addEventListener\s*\(\s*['"]touchend['"]/.test(mainJs),
  'js/main.js must not attach a document-level touchend listener'
);
assert.ok(
  !mainJs.includes('lastTouchEnd'),
  'js/main.js must not retain the 300ms lastTouchEnd double-tap zoom blocker'
);

// 4. styles.css keeps touch-action: none on #mobile-controls and sets touch-action: manipulation on discrete buttons.
const stylesCss = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

const mobileControlsBlocks = extractCssRuleBlocks(stylesCss, '#mobile-controls').join('\n');
assert.ok(mobileControlsBlocks.length > 0, 'styles.css must define a #mobile-controls rule');
assert.match(mobileControlsBlocks, /touch-action\s*:\s*none\b/, '#mobile-controls must keep touch-action: none');

const dpadBtnBlocks = extractCssRuleBlocks(stylesCss, '.dpad-btn').join('\n');
assert.ok(dpadBtnBlocks.length > 0, 'styles.css must define a .dpad-btn rule');
assert.match(dpadBtnBlocks, /touch-action\s*:\s*manipulation\b/, '.dpad-btn must set touch-action: manipulation');

const actionBtnBlocks = extractCssRuleBlocks(stylesCss, '.action-btn').join('\n');
assert.ok(actionBtnBlocks.length > 0, 'styles.css must define an .action-btn rule');
assert.match(actionBtnBlocks, /touch-action\s*:\s*manipulation\b/, '.action-btn must set touch-action: manipulation');

// 5. index.html and copper/index.html allow scrolling at 200% zoom and preserve scoped touch-action: none on controls.
for (const rel of ['index.html', 'copper/index.html']) {
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');

  const htmlBodyBlocks = extractCssRuleBlocks(html, 'html, body').join('\n');
  assert.ok(htmlBodyBlocks.length > 0, rel + ' must define an html, body rule');
  assert.match(htmlBodyBlocks, /overflow\s*:\s*auto\b/, rel + ' html, body must set overflow: auto');
  assert.ok(!/overflow\s*:\s*hidden\b/.test(htmlBodyBlocks), rel + ' html, body must not set overflow: hidden');
  assert.match(htmlBodyBlocks, /min-height\s*:\s*100dvh\b/, rel + ' html, body must set min-height: 100dvh');

  const canvasBlocks = extractCssRuleBlocks(html, 'canvas#screen').join('\n');
  assert.ok(canvasBlocks.length > 0, rel + ' must define a canvas#screen rule');
  assert.match(canvasBlocks, /touch-action\s*:\s*none\b/, rel + ' canvas#screen must keep touch-action: none');

  const padControlBlocks = extractCssRuleBlocks(html, '#dpad, #pad .btn').join('\n');
  assert.ok(padControlBlocks.length > 0, rel + ' must define a #dpad, #pad .btn rule');
  assert.match(padControlBlocks, /touch-action\s*:\s*none\b/, rel + ' #dpad, #pad .btn must keep touch-action: none');
}

// 6. Negative self-checks: locked viewport strings fail assertZoomUnlocked.
assert.throws(
  () => assertZoomUnlocked('width=device-width, initial-scale=1, user-scalable=no', 'negative'),
  assert.AssertionError,
  'user-scalable=no must be rejected'
);
assert.throws(
  () => assertZoomUnlocked('width=device-width, initial-scale=1, maximum-scale=1', 'negative'),
  assert.AssertionError,
  'maximum-scale=1 must be rejected'
);
assert.throws(
  () => assertZoomUnlocked('width=device-width, initial-scale=1.0, maximum-scale=1.0', 'negative'),
  assert.AssertionError,
  'maximum-scale=1.0 must be rejected'
);

console.log('viewport-zoom-touch-action.test: ok');
