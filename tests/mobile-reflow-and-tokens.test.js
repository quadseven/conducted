// Verifies WCAG 2.2 AA mobile controls, 320px reflow, focus-not-obscured flow,
// Label in Name, and shared contrast tokens across focus-tokens.css,
// grand-transit.html, styles.css, and traindex.html.
//
// Standards referenced:
// - WCAG 2.2 SC 1.4.3 Contrast (Minimum) >= 4.5:1 (Technique G18)
// - WCAG 2.2 SC 1.4.10 Reflow <= 320 CSS px (Technique C32)
// - WCAG 2.2 SC 1.4.11 Non-text Contrast >= 3.0:1 (Technique G207)
// - WCAG 2.2 SC 2.4.11 Focus Not Obscured (Minimum) (Technique C43)
// - WCAG 2.2 SC 2.5.3 Label in Name (Technique G208)
// - WCAG 2.2 SC 2.5.8 Target Size (Minimum) >= 24x24 CSS px (Technique C42)
//
// Uses indexOf-based HTML/CSS scanning (no HTML tag regexes).
// Run with: node tests/mobile-reflow-and-tokens.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

// WCAG 2.2 sRGB relative luminance (https://www.w3.org/TR/WCAG22/#dfn-relative-luminance)
const WCAG_TEXT_CONTRAST_MIN = 4.5;      // SC 1.4.3 / Technique G18
const WCAG_NON_TEXT_CONTRAST_MIN = 3.0;  // SC 1.4.11 / Technique G207
const WCAG_REFLOW_VIEWPORT_PX = 320;     // SC 1.4.10 / Technique C32
const WCAG_TARGET_SIZE_MIN_PX = 24;      // SC 2.5.8 / Technique C42
const TOUCH_TARGET_FLOOR_PX = 36;        // Exceeds SC 2.5.8 24x24px minimum for mobile controls

function normalizeHex(hex) {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return '#' + clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  assert.match(clean, /^[0-9a-fA-F]{6}$/, 'expected 3- or 6-digit hex color, got ' + hex);
  return '#' + clean.toLowerCase();
}

function relativeLuminance(hex) {
  const clean = normalizeHex(hex).slice(1);
  const channels = [0, 2, 4].map((offset) => {
    const srgb = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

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

function parseRootVars(css) {
  const clean = stripCssComments(css);
  const vars = {};
  let pos = 0;
  while ((pos = clean.indexOf(':root', pos)) !== -1) {
    const open = clean.indexOf('{', pos + 5);
    if (open === -1) break;
    const close = clean.indexOf('}', open + 1);
    if (close === -1) break;
    const body = clean.slice(open + 1, close);
    for (const decl of body.split(';')) {
      const colon = decl.indexOf(':');
      if (colon === -1) continue;
      const prop = decl.slice(0, colon).trim();
      const val = decl.slice(colon + 1).trim();
      if (prop.startsWith('--') && val) vars[prop] = val;
    }
    pos = close + 1;
  }
  return vars;
}

function extractInlineStyles(html) {
  const lower = html.toLowerCase();
  const blocks = [];
  let pos = 0;
  while (pos < lower.length) {
    const openStart = lower.indexOf('<style', pos);
    if (openStart === -1) break;
    const afterOpen = lower[openStart + 6];
    if (afterOpen && !' \t\n\r>'.includes(afterOpen)) {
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

function extractAtRuleBlock(css, header) {
  const clean = stripCssComments(css);
  const start = clean.indexOf(header);
  if (start === -1) return null;
  const openBrace = clean.indexOf('{', start + header.length);
  if (openBrace === -1) return null;
  let depth = 1;
  let cursor = openBrace + 1;
  while (cursor < clean.length && depth > 0) {
    if (clean[cursor] === '{') depth++;
    else if (clean[cursor] === '}') depth--;
    cursor++;
  }
  return depth === 0 ? clean.slice(openBrace + 1, cursor - 1) : null;
}

// Parse top-level selector declarations within a CSS string or @media body.
function findRuleDecls(css, selector) {
  const clean = stripCssComments(css);
  const decls = {};
  let pos = 0;
  while (pos < clean.length) {
    const open = clean.indexOf('{', pos);
    if (open === -1) break;
    const header = clean.slice(pos, open).trim();
    if (header.startsWith('@media') || header.startsWith('@supports') || header.startsWith('@keyframes')) {
      let depth = 1;
      let cursor = open + 1;
      while (cursor < clean.length && depth > 0) {
        if (clean[cursor] === '{') depth++;
        else if (clean[cursor] === '}') depth--;
        cursor++;
      }
      pos = cursor;
      continue;
    }
    const close = clean.indexOf('}', open + 1);
    if (close === -1) break;
    const normalizedHeader = header.replace(/^}\s*/, '').replace(/\s+/g, ' ').trim();
    if (normalizedHeader === selector) {
      const body = clean.slice(open + 1, close);
      for (const decl of body.split(';')) {
        const colon = decl.indexOf(':');
        if (colon === -1) continue;
        const prop = decl.slice(0, colon).trim().toLowerCase();
        const val = decl.slice(colon + 1).trim();
        if (prop && val) decls[prop] = val;
      }
    }
    pos = close + 1;
  }
  return decls;
}

function readAttr(tag, attrName) {
  const lower = tag.toLowerCase();
  const needle = attrName.toLowerCase() + '=';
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

// Extract a <button ...>...</button> element by id using indexOf scanning.
function extractButtonById(html, id) {
  const lower = html.toLowerCase();
  let pos = 0;
  while ((pos = lower.indexOf('<button', pos)) !== -1) {
    const next = lower[pos + 7];
    if (next && !' \t\n\r>'.includes(next)) {
      pos += 7;
      continue;
    }
    const openEnd = html.indexOf('>', pos);
    if (openEnd === -1) break;
    const openTag = html.slice(pos, openEnd + 1);
    const closeStart = lower.indexOf('</button', openEnd + 1);
    if (closeStart === -1) break;
    const closeEnd = html.indexOf('>', closeStart + 8);
    if (readAttr(openTag, 'id') === id) {
      return {
        openTag,
        innerHtml: html.slice(openEnd + 1, closeStart),
        ariaLabel: readAttr(openTag, 'aria-label'),
      };
    }
    pos = closeEnd === -1 ? html.length : closeEnd + 1;
  }
  return null;
}

// Strip inner HTML tags via indexOf scanning to obtain visible button text.
function stripTagsToText(fragment) {
  let out = '';
  let pos = 0;
  while (pos < fragment.length) {
    const open = fragment.indexOf('<', pos);
    if (open === -1) {
      out += fragment.slice(pos);
      break;
    }
    out += fragment.slice(pos, open);
    const close = fragment.indexOf('>', open + 1);
    if (close === -1) break;
    pos = close + 1;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function assertLabelInName(visibleText, ariaLabel, label) {
  assert.ok(visibleText.length > 0, label + ': visible text must be non-empty');
  assert.ok(ariaLabel && ariaLabel.trim().length > 0, label + ': aria-label must be non-empty');
  const normVisible = visibleText.replace(/\s+/g, ' ').trim().toLowerCase();
  const normAccessible = ariaLabel.replace(/\s+/g, ' ').trim().toLowerCase();
  assert.ok(
    normAccessible.startsWith(normVisible),
    label + ': WCAG 2.2 SC 2.5.3 (G208) requires accessible name "' + ariaLabel + '" to start with visible text "' + visibleText + '"'
  );
}

function parsePx(val, label) {
  assert.ok(val, label + ': expected px value');
  const match = val.match(/^(\d+(?:\.\d+)?)px$/);
  assert.ok(match, label + ': expected literal px length, got "' + val + '"');
  return Number(match[1]);
}

// Evaluate a simple CSS min(a, b) or px length at a given container width.
function evaluateMinLengthPx(expr, containerPx, label) {
  assert.ok(expr, label + ': expected CSS length expression');
  const trimmed = expr.trim();
  const literal = trimmed.match(/^(\d+(?:\.\d+)?)px$/);
  if (literal) return Number(literal[1]);
  const minCall = trimmed.match(/^min\(\s*([^,]+)\s*,\s*([^)]+)\s*\)$/);
  assert.ok(minCall, label + ': expected px or min(a, b) expression, got "' + expr + '"');
  const resolveArg = (arg) => {
    const a = arg.trim();
    if (a.endsWith('%')) return (Number(a.slice(0, -1)) / 100) * containerPx;
    if (a.endsWith('px')) return Number(a.slice(0, -2));
    assert.fail(label + ': unsupported length term "' + a + '"');
  };
  return Math.min(resolveArg(minCall[1]), resolveArg(minCall[2]));
}

// ---------------------------------------------------------------------------
// 1. focus-tokens.css — shared contrast tokens (WCAG 2.2 SC 1.4.11 & SC 1.4.3)
// ---------------------------------------------------------------------------
const focusCss = fs.readFileSync(path.join(ROOT, 'focus-tokens.css'), 'utf8');
const focusVars = parseRootVars(focusCss);

{
  const borderRest = focusVars['--control-border-rest'];
  assert.ok(borderRest, 'focus-tokens.css must define --control-border-rest');
  const borderRatio = contrastRatio(borderRest, '#1a1422');
  assert.ok(
    borderRatio >= WCAG_NON_TEXT_CONTRAST_MIN,
    '--control-border-rest (' + borderRest + ') on #1a1422 must meet WCAG 2.2 SC 1.4.11 (>= 3.0:1 / G207), got ' + borderRatio.toFixed(2) + ':1'
  );

  const evoInk = focusVars['--evo-chain-ink'];
  assert.ok(evoInk, 'focus-tokens.css must define --evo-chain-ink');
  const evoRatioCard = contrastRatio(evoInk, '#e9edf2');
  assert.ok(
    evoRatioCard >= WCAG_TEXT_CONTRAST_MIN,
    '--evo-chain-ink (' + evoInk + ') on #e9edf2 must meet WCAG 2.2 SC 1.4.3 (>= 4.5:1 / G18), got ' + evoRatioCard.toFixed(2) + ':1'
  );
  const evoRatioWhite = contrastRatio(evoInk, '#ffffff');
  assert.ok(
    evoRatioWhite >= WCAG_TEXT_CONTRAST_MIN,
    '--evo-chain-ink (' + evoInk + ') on #ffffff must meet WCAG 2.2 SC 1.4.3 (>= 4.5:1 / G18), got ' + evoRatioWhite.toFixed(2) + ':1'
  );

  // Backward compatibility: existing :focus-visible and forced-colors rules stay intact.
  assert.ok(focusCss.includes(':focus-visible'), 'focus-tokens.css must retain :focus-visible rules');
  assert.ok(
    extractAtRuleBlock(focusCss, '@media (forced-colors: active)'),
    'focus-tokens.css must retain @media (forced-colors: active) rules'
  );
}

// ---------------------------------------------------------------------------
// 2. grand-transit.html — Label in Name (WCAG 2.2 SC 2.5.3 / Technique G208)
// ---------------------------------------------------------------------------
{
  const grandHtml = fs.readFileSync(path.join(ROOT, 'grand-transit.html'), 'utf8');

  for (const id of ['btn-menu', 'btn-b', 'btn-a']) {
    const btn = extractButtonById(grandHtml, id);
    assert.ok(btn, 'grand-transit.html must contain #' + id);
    const visibleText = stripTagsToText(btn.innerHtml);
    assertLabelInName(visibleText, btn.ariaLabel, 'grand-transit.html #' + id);
  }

  // Specifically verify START and Menu have separating whitespace so visible text is "START Menu" not "STARTMenu".
  const menuBtn = extractButtonById(grandHtml, 'btn-menu');
  assert.equal(
    stripTagsToText(menuBtn.innerHtml),
    'START Menu',
    '#btn-menu visible text must separate START and Menu with whitespace'
  );
}

// ---------------------------------------------------------------------------
// 3. styles.css — Non-overlapping mobile flex layout & >= 36x36px targets
//    (WCAG 2.2 SC 2.5.8 / Technique C42, SC 1.4.10 Reflow)
// ---------------------------------------------------------------------------
{
  const stylesCss = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

  // Desktop (> 840px / > 768px) preserves hidden mobile controls.
  const baseMobile = findRuleDecls(stylesCss, '#mobile-controls');
  assert.equal(baseMobile.display, 'none', 'styles.css must keep #mobile-controls hidden on desktop');

  const tabletBlock = extractAtRuleBlock(stylesCss, '@media (max-width: 840px)');
  const phoneBlock = extractAtRuleBlock(stylesCss, '@media (max-width: 480px)');
  assert.ok(tabletBlock, 'styles.css must define @media (max-width: 840px)');
  assert.ok(phoneBlock, 'styles.css must define @media (max-width: 480px)');

  const mobileControls840 = findRuleDecls(tabletBlock, '#mobile-controls');
  const actionButtons840 = findRuleDecls(tabletBlock, '#action-buttons');
  const actionButtons480 = findRuleDecls(phoneBlock, '#action-buttons');

  assert.match(mobileControls840.display || '', /^flex\b/, '#mobile-controls must use flex layout on mobile');
  assert.equal(actionButtons840.display, 'flex', '#action-buttons must use flex layout on mobile');
  assert.notEqual(actionButtons840.position, 'absolute', '#action-buttons must not use position: absolute (840px)');
  assert.notEqual(actionButtons480.position, 'absolute', '#action-buttons must not use position: absolute (480px)');
  assert.ok(
    !(actionButtons840.transform || '').includes('rotate('),
    '#action-buttons must not apply CSS rotation that causes overlap'
  );
  assert.ok(
    !(actionButtons480.transform || '').includes('rotate('),
    '#action-buttons must not apply CSS rotation at <= 480px'
  );

  // Check touch target dimensions at both breakpoints (>= 36x36px, exceeding WCAG 2.2 SC 2.5.8 24x24px).
  for (const [label, block] of [['<=840px', tabletBlock], ['<=480px', phoneBlock]]) {
    for (const sel of ['.dpad-btn', '.action-btn', '.action-b', '.action-menu']) {
      const decls = findRuleDecls(block, sel);
      const w = parsePx(decls.width, label + ' ' + sel + ' width');
      const h = parsePx(decls.height, label + ' ' + sel + ' height');
      assert.ok(
        w >= WCAG_TARGET_SIZE_MIN_PX && h >= WCAG_TARGET_SIZE_MIN_PX,
        label + ' ' + sel + ' must meet WCAG 2.2 SC 2.5.8 (>= 24x24px)'
      );
      assert.ok(
        w >= TOUCH_TARGET_FLOOR_PX && h >= TOUCH_TARGET_FLOOR_PX,
        label + ' ' + sel + ' must be at least 36x36px, got ' + w + 'x' + h
      );
    }
  }

  // Compute horizontal layout budget at 320px viewport width from @media (max-width: 480px) declarations.
  const mobileControls480 = findRuleDecls(phoneBlock, '#mobile-controls');
  const dpadBtn480 = findRuleDecls(phoneBlock, '.dpad-btn');
  const actionBtn480 = findRuleDecls(phoneBlock, '.action-btn');
  const actionB480 = findRuleDecls(phoneBlock, '.action-b');
  const actionMenu480 = findRuleDecls(phoneBlock, '.action-menu');
  const actionPair480 = findRuleDecls(phoneBlock, '.action-pair');

  const dpadWidth = parsePx(dpadBtn480.width, '480px .dpad-btn width') * 3;
  const controlsGap = parsePx(mobileControls480.gap, '480px #mobile-controls gap');
  const pairGap = parsePx(actionPair480.gap, '480px .action-pair gap');
  const pairWidth = parsePx(actionB480.width, '480px .action-b width') + pairGap + parsePx(actionBtn480.width, '480px .action-btn width');
  const menuWidth = parsePx(actionMenu480.width, '480px .action-menu width');
  const actionsWidth = Math.max(menuWidth, pairWidth);

  assert.ok(controlsGap > 0, '#mobile-controls must have positive horizontal spacing between D-pad and action buttons');
  // Outer horizontal chrome at 320px: body 5px*2 + cabinet padding 8px*2 + cabinet border 3px*2 + mobile-controls border 3px*2 + padding 9px*2 = 56px.
  const availableInnerWidthAt320 = WCAG_REFLOW_VIEWPORT_PX - 56;
  const requiredContentWidth = dpadWidth + controlsGap + actionsWidth;
  assert.ok(
    requiredContentWidth <= availableInnerWidthAt320,
    '320px mobile controls content width (' + requiredContentWidth + 'px) must fit within available width (' + availableInnerWidthAt320 + 'px) with zero overlap'
  );
}

// ---------------------------------------------------------------------------
// 4. traindex.html — 320px reflow, Focus Not Obscured, evolution-chain contrast
//    (WCAG 2.2 SC 1.4.10 / C32, SC 2.4.11 / C43, SC 1.4.3 / G18)
// ---------------------------------------------------------------------------
{
  const traindexHtml = fs.readFileSync(path.join(ROOT, 'traindex.html'), 'utf8');
  const traindexCss = extractInlineStyles(traindexHtml).join('\n');

  // SC 1.4.10 Reflow (Technique C32): .train-grid min track <= 320px at 320px viewport.
  const trainGrid = findRuleDecls(traindexCss, '.train-grid');
  const cols = trainGrid['grid-template-columns'] || '';
  const minmaxMatch = cols.match(/repeat\(\s*auto-fill\s*,\s*minmax\(\s*(.+?)\s*,\s*1fr\s*\)\s*\)/);
  assert.ok(minmaxMatch, '.train-grid must use repeat(auto-fill, minmax(..., 1fr))');
  const bodyInnerAt320 = WCAG_REFLOW_VIEWPORT_PX - 40; // body padding: 20px left + 20px right
  const minTrackAt320 = evaluateMinLengthPx(minmaxMatch[1], bodyInnerAt320, '.train-grid min track');
  assert.ok(
    minTrackAt320 <= bodyInnerAt320,
    '.train-grid minimum track at 320px (' + minTrackAt320 + 'px) must not exceed container width (' + bodyInnerAt320 + 'px)'
  );

  // SC 1.4.10 Reflow: .controls input <= 320px.
  const controlsInput = findRuleDecls(traindexCss, '.controls input');
  const inputWidthAt320 = evaluateMinLengthPx(controlsInput.width, bodyInnerAt320, '.controls input width');
  assert.ok(
    inputWidthAt320 <= bodyInnerAt320,
    '.controls input width at 320px (' + inputWidthAt320 + 'px) must fit within 320px viewport'
  );

  // SC 2.4.11 Focus Not Obscured (Technique C43): .back-button in normal flow + html scroll-padding-top.
  const backButton = findRuleDecls(traindexCss, '.back-button');
  assert.notEqual(
    backButton.position,
    'fixed',
    '.back-button must not use position: fixed (WCAG 2.2 SC 2.4.11 / C43)'
  );

  const htmlRule = findRuleDecls(traindexCss, 'html');
  const scrollPadTop = parsePx(htmlRule['scroll-padding-top'], 'traindex.html html scroll-padding-top');
  assert.ok(scrollPadTop > 0, 'traindex.html must set positive html scroll-padding-top (WCAG 2.2 SC 2.4.11 / C43)');

  // Breadcrumb <nav> wraps .back-button above <header class="header">.
  const navStart = traindexHtml.indexOf('<nav aria-label="Breadcrumb">');
  const navEnd = navStart === -1 ? -1 : traindexHtml.indexOf('</nav>', navStart);
  const headerStart = traindexHtml.indexOf('<header class="header">');
  assert.ok(navStart !== -1 && navEnd !== -1, 'traindex.html must have <nav aria-label="Breadcrumb">');
  assert.ok(
    traindexHtml.slice(navStart, navEnd).includes('class="back-button"'),
    '.back-button must be inside <nav aria-label="Breadcrumb">'
  );
  assert.ok(headerStart !== -1 && navEnd < headerStart, 'breadcrumb nav must precede <header class="header">');

  // SC 1.4.3 Contrast (Minimum): .evolution-chain uses var(--evo-chain-ink).
  const evoChain = findRuleDecls(traindexCss, '.evolution-chain');
  assert.equal(
    evoChain.color,
    'var(--evo-chain-ink)',
    '.evolution-chain must use var(--evo-chain-ink) from focus-tokens.css'
  );
}

// ---------------------------------------------------------------------------
// 5. Negative self-checks (prove assertions catch prior WCAG failures)
// ---------------------------------------------------------------------------
assert.ok(
  contrastRatio('#3498db', '#e9edf2') < WCAG_TEXT_CONTRAST_MIN,
  'previous .evolution-chain color #3498db on #e9edf2 must fail 4.5:1 threshold'
);
assert.ok(
  contrastRatio('#3f3754', '#1a1422') < WCAG_NON_TEXT_CONTRAST_MIN,
  'previous #pad-toggle border #3f3754 on #1a1422 must fail 3.0:1 threshold'
);
assert.throws(
  () => assertLabelInName('B Menu', 'Cancel or open menu', 'old #btn-b'),
  assert.AssertionError,
  'old mismatched #btn-b aria-label must fail Label in Name check'
);
assert.throws(
  () => assertLabelInName('STARTMenu', 'START Menu', 'unspaced #btn-menu'),
  assert.AssertionError,
  'unspaced STARTMenu visible text must fail Label in Name check against "START Menu"'
);
assert.ok(
  evaluateMinLengthPx('350px', 280, 'old grid min') > 280,
  'previous 350px min track must exceed 320px viewport container width'
);

console.log('mobile-reflow-and-tokens.test: ok');
