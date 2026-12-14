// Guards shared CSS focus tokens, two-color :focus-visible rings, legacy
// @supports fallback, scroll-margin-block / stacking context, and Windows High
// Contrast (forced-colors: active) support across Conducted, Grand Transit,
// Runaway Junction, and Traindex (WCAG 2.2 SC 2.4.7, 1.4.11, 2.4.11, 2.4.13).
//
// Uses indexOf-based HTML tag scanning (no HTML tag regexes).
// Run with: node tests/focus-visible-tokens.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FOCUS_CSS_PATH = path.join(ROOT, 'focus-tokens.css');
const STYLES_CSS_PATH = path.join(ROOT, 'styles.css');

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

// Extract all href values for <link rel="stylesheet"> tags using indexOf scanning.
function extractStylesheetHrefs(html) {
  const lower = html.toLowerCase();
  const hrefs = [];
  let pos = 0;
  while (pos < lower.length) {
    const start = lower.indexOf('<link', pos);
    if (start === -1) break;
    const nextChar = lower[start + 5];
    if (nextChar && nextChar !== ' ' && nextChar !== '\t' && nextChar !== '\n' && nextChar !== '\r' && nextChar !== '>') {
      pos = start + 5;
      continue;
    }
    const end = lower.indexOf('>', start);
    if (end === -1) break;
    const tag = html.slice(start, end + 1);
    const rel = readAttr(tag, 'rel');
    if (rel && rel.toLowerCase().split(/\s+/).includes('stylesheet')) {
      const href = readAttr(tag, 'href');
      if (href !== null) hrefs.push(href);
    }
    pos = end + 1;
  }
  return hrefs;
}

// Extract inline <style> block contents using indexOf scanning.
function extractInlineStyles(html) {
  const lower = html.toLowerCase();
  const blocks = [];
  let pos = 0;
  while (pos < lower.length) {
    const openStart = lower.indexOf('<style', pos);
    if (openStart === -1) break;
    const afterOpen = lower[openStart + 6];
    if (afterOpen && afterOpen !== ' ' && afterOpen !== '\t' && afterOpen !== '\n' && afterOpen !== '\r' && afterOpen !== '>') {
      pos = openStart + 6;
      continue;
    }
    const openEnd = lower.indexOf('>', openStart + 6);
    if (openEnd === -1) break;
    const closeStart = lower.indexOf('</style', openEnd + 1);
    if (closeStart === -1) break;
    blocks.push(html.slice(openEnd + 1, closeStart));
    const closeEnd = lower.indexOf('>', closeStart + 7);
    pos = closeEnd === -1 ? lower.length : closeEnd + 1;
  }
  return blocks;
}

// Strip CSS block comments before scanning declarations.
function stripCssComments(css) {
  let out = '';
  let pos = 0;
  while (pos < css.length) {
    const start = css.indexOf('/*', pos);
    if (start === -1) {
      out += css.slice(pos);
      break;
    }
    out += css.slice(pos, start);
    const end = css.indexOf('*/', start + 2);
    if (end === -1) break;
    pos = end + 2;
  }
  return out;
}

// Extract the balanced brace block following an at-rule header (e.g. @media (forced-colors: active)).
function extractAtRuleBlock(css, header) {
  const start = css.indexOf(header);
  if (start === -1) return null;
  const openBrace = css.indexOf('{', start + header.length);
  if (openBrace === -1) return null;
  let depth = 1;
  let cursor = openBrace + 1;
  while (cursor < css.length && depth > 0) {
    if (css[cursor] === '{') depth++;
    else if (css[cursor] === '}') depth--;
    cursor++;
  }
  return depth === 0 ? css.slice(openBrace + 1, cursor - 1) : null;
}

// WCAG 2.2 relative luminance and contrast ratio for #rrggbb hex colors.
function hexToLuminance(hex) {
  const clean = hex.trim().replace(/^#/, '');
  assert.match(clean, /^[0-9a-fA-F]{6}$/, 'expected 6-digit hex color, got ' + hex);
  const channels = [0, 2, 4].map((offset) => {
    const srgb = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = hexToLuminance(hexA);
  const l2 = hexToLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

// Assert CSS text contains no outline: none or outline: 0 declarations.
function assertNoSuppressedOutline(css, label) {
  const clean = stripCssComments(css);
  const match = clean.match(/\boutline\s*:\s*(?:none|0(?:px|em|rem)?)\b/i);
  assert.equal(
    match,
    null,
    label + ': must not suppress focus indicators with "' + (match && match[0]) + '"'
  );
}

// 1. focus-tokens.css exists and defines the four shared CSS custom properties.
assert.ok(fs.existsSync(FOCUS_CSS_PATH), 'focus-tokens.css must exist at repo root');
const focusCss = fs.readFileSync(FOCUS_CSS_PATH, 'utf8');
const cleanFocusCss = stripCssComments(focusCss);

const outerMatch = cleanFocusCss.match(/--focus-ring-outer\s*:\s*(#[0-9a-fA-F]{6})\s*;/);
const innerMatch = cleanFocusCss.match(/--focus-ring-inner\s*:\s*(#[0-9a-fA-F]{6})\s*;/);
const widthMatch = cleanFocusCss.match(/--focus-ring-width\s*:\s*3px\s*;/);
const offsetMatch = cleanFocusCss.match(/--focus-ring-offset\s*:\s*2px\s*;/);

assert.ok(outerMatch, 'focus-tokens.css must define --focus-ring-outer as a 6-digit hex color');
assert.ok(innerMatch, 'focus-tokens.css must define --focus-ring-inner as a 6-digit hex color');
assert.ok(widthMatch, 'focus-tokens.css must define --focus-ring-width: 3px');
assert.ok(offsetMatch, 'focus-tokens.css must define --focus-ring-offset: 2px');

// Verify WCAG 2.2 SC 1.4.11 (>= 3:1 non-text contrast) independently:
// outer vs inner contrast, outer on pure black (#000000), inner on pure white (#ffffff).
const outerColor = outerMatch[1];
const innerColor = innerMatch[1];
assert.ok(
  contrastRatio(outerColor, innerColor) >= 3,
  'outer and inner focus ring colors must have >= 3:1 contrast against each other'
);
assert.ok(
  contrastRatio(outerColor, '#000000') >= 3,
  'outer focus ring color must have >= 3:1 contrast on dark surfaces'
);
assert.ok(
  contrastRatio(innerColor, '#ffffff') >= 3,
  'inner focus ring halo must have >= 3:1 contrast on light surfaces'
);

// 2. Two-color :focus-visible rule covers all required interactive selectors.
const REQUIRED_SELECTORS = [
  'a',
  'button',
  'input',
  'select',
  'textarea',
  '[tabindex]:not([tabindex="-1"])',
  'canvas#screen',
  '#dpad',
  '#pad .btn',
  '.dpad-btn',
  '.action-btn',
  '#token-textarea',
  '#import-textarea',
  'header a',
  '.back-button',
  '#searchBox',
  '#typeFilter',
];

for (const selector of REQUIRED_SELECTORS) {
  assert.ok(
    cleanFocusCss.includes(selector + ':focus-visible'),
    'focus-tokens.css must include :focus-visible rule for selector: ' + selector
  );
}

assert.match(
  cleanFocusCss,
  /outline\s*:\s*var\(--focus-ring-width\)\s+solid\s+var\(--focus-ring-outer\)\s*;/,
  'focus-tokens.css must apply var(--focus-ring-width) solid var(--focus-ring-outer) outline'
);
assert.match(
  cleanFocusCss,
  /outline-offset\s*:\s*var\(--focus-ring-offset\)\s*;/,
  'focus-tokens.css must apply var(--focus-ring-offset) outline-offset'
);
assert.match(
  cleanFocusCss,
  /box-shadow\s*:\s*0\s+0\s+0\s+2px\s+var\(--focus-ring-inner\)\s*;/,
  'focus-tokens.css must apply 2px contrasting inner box-shadow halo with var(--focus-ring-inner)'
);

// 3. scroll-margin-block and raised stacking context for Focus Not Obscured (SC 2.4.11).
assert.match(
  cleanFocusCss,
  /scroll-margin-block\s*:\s*72px\s*;/,
  'focus-tokens.css must set scroll-margin-block: 72px on focusable elements'
);
assert.match(
  cleanFocusCss,
  /z-index\s*:\s*\d+\s*;/,
  'focus-tokens.css must raise z-index on :focus-visible elements'
);

// 4. @supports not selector(:focus-visible) fallback for legacy WebViews.
const supportsBlock = extractAtRuleBlock(cleanFocusCss, '@supports not selector(:focus-visible)');
assert.ok(supportsBlock, 'focus-tokens.css must define @supports not selector(:focus-visible) fallback');
assert.ok(
  supportsBlock.includes('button:focus') && supportsBlock.includes('a:focus'),
  '@supports fallback must target :focus on interactive controls'
);
assert.match(
  supportsBlock,
  /outline\s*:\s*var\(--focus-ring-width\)\s+solid\s+var\(--focus-ring-outer\)\s*;/,
  '@supports fallback must apply the shared outline on :focus'
);

// 5. @media (forced-colors: active) enforces 3px solid CanvasText outline.
const forcedColorsBlock = extractAtRuleBlock(cleanFocusCss, '@media (forced-colors: active)');
assert.ok(forcedColorsBlock, 'focus-tokens.css must define @media (forced-colors: active)');
assert.ok(
  forcedColorsBlock.includes(':focus-visible'),
  '@media (forced-colors: active) must target :focus-visible controls'
);
assert.match(
  forcedColorsBlock,
  /outline\s*:\s*3px\s+solid\s+CanvasText\s*;/,
  '@media (forced-colors: active) must enforce outline: 3px solid CanvasText'
);
assert.match(
  forcedColorsBlock,
  /outline-offset\s*:\s*2px\s*;/,
  '@media (forced-colors: active) must enforce outline-offset: 2px'
);

// 6. All 5 Conducted HTML entry points link focus-tokens.css and resolve on disk.
const PAGES = [
  { file: 'index.html', expectedHref: 'focus-tokens.css' },
  { file: 'copper/index.html', expectedHref: '../focus-tokens.css' },
  { file: 'grand-transit.html', expectedHref: 'focus-tokens.css' },
  { file: 'runaway.html', expectedHref: 'focus-tokens.css' },
  { file: 'traindex.html', expectedHref: 'focus-tokens.css' },
];

for (const page of PAGES) {
  const fullPath = path.join(ROOT, page.file);
  const html = fs.readFileSync(fullPath, 'utf8');
  const hrefs = extractStylesheetHrefs(html);
  const matchHref = hrefs.find((h) => h.split('?')[0] === page.expectedHref);
  assert.ok(
    matchHref,
    page.file + ' must link stylesheet ' + page.expectedHref + ' (found: ' + JSON.stringify(hrefs) + ')'
  );
  const resolved = path.resolve(path.dirname(fullPath), matchHref.split('?')[0]);
  assert.equal(resolved, FOCUS_CSS_PATH, page.file + ' stylesheet link must resolve to root focus-tokens.css');

  for (const inlineCss of extractInlineStyles(html)) {
    assertNoSuppressedOutline(inlineCss, page.file + ' inline <style>');
  }
}

// 7. Zero outline: none or outline: 0 rules in styles.css and focus-tokens.css.
const stylesCss = fs.readFileSync(STYLES_CSS_PATH, 'utf8');
assertNoSuppressedOutline(stylesCss, 'styles.css');
assertNoSuppressedOutline(focusCss, 'focus-tokens.css');

// 8. Negative self-checks.
assert.throws(
  () => assertNoSuppressedOutline('button:focus { outline: none; }', 'negative-none'),
  assert.AssertionError,
  'outline: none must be rejected'
);
assert.throws(
  () => assertNoSuppressedOutline('input:focus-visible { outline: 0; }', 'negative-zero'),
  assert.AssertionError,
  'outline: 0 must be rejected'
);
assert.deepEqual(
  extractStylesheetHrefs('<head><link rel="icon" href="icon.svg"></head>'),
  [],
  'non-stylesheet links must not be counted as stylesheets'
);

console.log('focus-visible-tokens.test: ok');
