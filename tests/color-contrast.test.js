// Guards WCAG 2.2 AA color contrast tokens and component palettes across
// Grand Transit (styles.css), Conducted (index.html, copper/index.html),
// Runaway Junction (runaway.html), and Traindex (traindex.html).
//
// Thresholds follow WCAG 2.2 SC 1.4.3 (>= 4.5:1 normal text) and
// SC 1.4.11 (>= 3.0:1 non-text UI graphics).
// Uses indexOf-based HTML/CSS scanning (no HTML tag regexes).
// Run with: node tests/color-contrast.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

// WCAG 2.2 relative luminance (sRGB) and contrast ratio for #rgb or #rrggbb hex colors.
function normalizeHex(hex) {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return '#' + clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  assert.match(clean, /^[0-9a-fA-F]{6}$/, 'expected 3- or 6-digit hex color, got ' + hex);
  return '#' + clean.toLowerCase();
}

function hexToLuminance(hex) {
  const clean = normalizeHex(hex).slice(1);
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

function assertMinContrast(fg, bg, minRatio, label) {
  const ratio = contrastRatio(fg, bg);
  assert.ok(
    ratio >= minRatio,
    label + ': expected contrast >= ' + minRatio.toFixed(2) + ':1 for ' + fg + ' on ' + bg + ', got ' + ratio.toFixed(2) + ':1'
  );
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

// Extract the inner markup of an element with a given id using indexOf scanning.
function extractElementBlock(html, openTagPrefix, closeTag) {
  const start = html.indexOf(openTagPrefix);
  if (start === -1) return null;
  const end = html.indexOf(closeTag, start);
  if (end === -1) return null;
  return html.slice(start, end + closeTag.length);
}

// Strip CSS block comments before scanning rules.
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

// Parse all custom properties defined in :root { ... } blocks.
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
      if (prop.startsWith('--') && val) {
        vars[prop] = val;
      }
    }
    pos = close + 1;
  }
  return vars;
}

// Find all declaration blocks for an exact CSS selector (top-level or inside @media).
function findRuleDecls(css, selector) {
  const clean = stripCssComments(css);
  const decls = {};
  let pos = 0;
  while (pos < clean.length) {
    const open = clean.indexOf('{', pos);
    if (open === -1) break;
    const header = clean.slice(pos, open).trim();
    if (header.startsWith('@media') || header.startsWith('@supports') || header.startsWith('@keyframes')) {
      // Descend into @media / @supports blocks; skip @keyframes bodies.
      if (header.startsWith('@keyframes')) {
        let depth = 1;
        let cursor = open + 1;
        while (cursor < clean.length && depth > 0) {
          if (clean[cursor] === '{') depth++;
          else if (clean[cursor] === '}') depth--;
          cursor++;
        }
        pos = cursor;
      } else {
        pos = open + 1;
      }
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
        if (prop && val) {
          decls[prop] = val;
        }
      }
    }
    pos = close + 1;
  }
  return decls;
}

// Resolve var(--token) references using a root variable map.
function resolveCssValue(val, vars) {
  assert.ok(val, 'expected CSS value to be defined');
  return val.replace(/var\((--[a-zA-Z0-9-]+)\)/g, (_, name) => {
    assert.ok(vars[name], 'missing CSS custom property ' + name);
    return vars[name];
  });
}

// Extract all hex colors from a resolved CSS value (e.g. a linear-gradient).
function extractHexColors(val) {
  const matches = val.match(/#[0-9a-fA-F]{3,6}\b/g) || [];
  return matches.map(normalizeHex);
}

// --- 1. Grand Transit (styles.css) ---
{
  const stylesCss = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const vars = parseRootVars(stylesCss);

  assert.equal(normalizeHex(vars['--signal-accessible']), '#a82d20', 'styles.css must define --signal-accessible: #a82d20');
  assert.equal(normalizeHex(vars['--paper-muted']), '#4e3d26', 'styles.css must define --paper-muted: #4e3d26');

  for (const selector of ['.panel-index', '.action-btn', '.traindex-link:hover', '.modal-btn:hover']) {
    const decls = findRuleDecls(stylesCss, selector);
    assert.equal(decls.background, 'var(--signal-accessible)', selector + ' must use var(--signal-accessible) background');
    assert.equal(decls.color, 'var(--cream)', selector + ' must use var(--cream) text');
    assertMinContrast(
      resolveCssValue(decls.color, vars),
      resolveCssValue(decls.background, vars),
      4.5,
      'styles.css ' + selector
    );
  }

  const serviceLabel = findRuleDecls(stylesCss, '.service-board .service-label');
  assert.equal(serviceLabel.color, 'var(--display-ink)', '.service-board .service-label must use var(--display-ink)');
  assertMinContrast(
    resolveCssValue(serviceLabel.color, vars),
    vars['--display'],
    4.5,
    'styles.css .service-board .service-label'
  );

  const secondaryCode = findRuleDecls(stylesCss, '.secondary .button-code');
  const secondaryBtn = findRuleDecls(stylesCss, '.save-load-btn.secondary');
  assertMinContrast(
    resolveCssValue(secondaryCode.color, vars),
    resolveCssValue(secondaryBtn.background, vars),
    4.5,
    'styles.css .secondary .button-code'
  );

  for (const selector of ['.panel-heading small', '.section-rule']) {
    const decls = findRuleDecls(stylesCss, selector);
    assert.equal(decls.color, 'var(--paper-muted)', selector + ' must use var(--paper-muted)');
    assertMinContrast(
      resolveCssValue(decls.color, vars),
      vars['--paper'],
      4.5,
      'styles.css ' + selector
    );
  }

  const screenLabels = findRuleDecls(stylesCss, '.screen-labels, .screen-footer');
  assertMinContrast(
    resolveCssValue(screenLabels.color, vars),
    '#26332f',
    4.5,
    'styles.css .screen-labels/.screen-footer on #26332f'
  );

  const controlCaption = findRuleDecls(stylesCss, '.control-caption');
  assertMinContrast(
    resolveCssValue(controlCaption.color, vars),
    vars['--cabinet-light'],
    4.5,
    'styles.css .control-caption on --cabinet-light'
  );
  assertMinContrast(
    resolveCssValue(controlCaption.color, vars),
    vars['--cabinet'],
    4.5,
    'styles.css .control-caption on --cabinet'
  );

  const actionB = findRuleDecls(stylesCss, '.action-b');
  assert.equal(actionB.color, 'var(--ink)', '.action-b must use var(--ink) text');
  assert.equal(actionB.background, 'var(--brass)', '.action-b must use var(--brass) background');
  assertMinContrast(
    resolveCssValue(actionB.color, vars),
    resolveCssValue(actionB.background, vars),
    4.5,
    'styles.css .action-b'
  );
}

// --- 2. Conducted (index.html and copper/index.html) ---
{
  const rootHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const copperHtml = fs.readFileSync(path.join(ROOT, 'copper', 'index.html'), 'utf8');

  const rootStyles = extractInlineStyles(rootHtml).join('\n');
  const copperStyles = extractInlineStyles(copperHtml).join('\n');
  assert.equal(rootStyles, copperStyles, 'index.html and copper/index.html inline styles must stay identical');

  const rootDpad = extractElementBlock(rootHtml, '<div id="dpad"', '</div>');
  const copperDpad = extractElementBlock(copperHtml, '<div id="dpad"', '</div>');
  assert.ok(rootDpad, 'index.html must contain #dpad markup');
  assert.equal(rootDpad, copperDpad, 'index.html and copper/index.html #dpad markup must stay identical');

  const vars = parseRootVars(rootStyles);
  assert.equal(normalizeHex(vars['--dim']), '#a99bb0', 'Conducted must update --dim to #a99bb0');
  assert.equal(normalizeHex(vars['--dpad-arrow']), '#b8afd4', 'Conducted must define --dpad-arrow: #b8afd4');

  const helpRule = findRuleDecls(rootStyles, '#help');
  assert.equal(helpRule.color, 'var(--dim)', '#help must use var(--dim)');
  assertMinContrast(vars['--dim'], vars['--bg'], 4.5, 'Conducted #help on --bg (#1a1422)');
  assertMinContrast(vars['--dim'], '#2c2138', 4.5, 'Conducted #help on radial center (#2c2138)');

  const arrowRule = findRuleDecls(rootStyles, '#dpad .dpad-arrows');
  assert.equal(arrowRule.fill, 'var(--dpad-arrow)', '#dpad .dpad-arrows must apply var(--dpad-arrow)');
  assert.ok(rootDpad.includes('class="dpad-arrows"'), '#dpad SVG arrow group must carry class="dpad-arrows"');
  assert.ok(!rootDpad.includes('#7a7098'), '#dpad SVG must not retain low-contrast #7a7098 arrow fill');
  assertMinContrast(
    resolveCssValue(arrowRule.fill, vars),
    '#3c3450',
    3.0,
    'Conducted #dpad SVG arrows on #3c3450 (SC 1.4.11)'
  );
}

// --- 3. Runaway Junction (runaway.html) ---
{
  const runawayHtml = fs.readFileSync(path.join(ROOT, 'runaway.html'), 'utf8');
  const css = extractInlineStyles(runawayHtml).join('\n');
  const vars = parseRootVars(css);

  const diverge = findRuleDecls(css, '.panel button.diverge');
  const divergeInk = normalizeHex(resolveCssValue(diverge.color, vars));
  const divergeStops = extractHexColors(resolveCssValue(diverge.background, vars));
  assert.ok(divergeStops.length >= 2, '.panel button.diverge must define a 2-stop gradient');
  for (const stop of divergeStops) {
    assertMinContrast(divergeInk, stop, 4.5, 'runaway.html .panel button.diverge on ' + stop);
  }

  const power = findRuleDecls(css, '.power');
  const powerInk = normalizeHex(resolveCssValue(power.color || 'var(--cream)', vars));
  const powerStops = extractHexColors(resolveCssValue(power.background, vars));
  assert.ok(powerStops.length >= 2, '.power must define a 2-stop gradient');
  for (const stop of powerStops) {
    assertMinContrast(powerInk, stop, 4.5, 'runaway.html .power on ' + stop);
  }
}

// --- 4. Traindex (traindex.html) ---
{
  const traindexHtml = fs.readFileSync(path.join(ROOT, 'traindex.html'), 'utf8');
  const css = extractInlineStyles(traindexHtml).join('\n');
  const vars = parseRootVars(css);

  assert.equal(normalizeHex(vars['--badge-ink-dark']), '#1a1a1a', 'traindex.html must define --badge-ink-dark: #1a1a1a');

  for (const idx of [1, 2, 3]) {
    const selector = '.evolution-stage:nth-child(' + idx + ') .evolution-stage-label';
    const decls = findRuleDecls(css, selector);
    const ink = normalizeHex(resolveCssValue(decls.color, vars));
    const stops = extractHexColors(resolveCssValue(decls.background, vars));
    assert.ok(stops.length >= 2, selector + ' must define a pastel gradient');
    for (const stop of stops) {
      assertMinContrast(ink, stop, 4.5, 'traindex.html ' + selector + ' on ' + stop);
    }
  }

  const typeBadgeBase = findRuleDecls(css, '.type-badge');
  const defaultBadgeColor = normalizeHex(resolveCssValue(typeBadgeBase.color, vars));
  for (const typeName of ['STEAM', 'ELECTRIC', 'DIESEL', 'MAGLEV', 'FREIGHT', 'PASSENGER', 'NUCLEAR', 'MONORAIL']) {
    const decls = findRuleDecls(css, '.type-' + typeName);
    const fg = decls.color ? normalizeHex(resolveCssValue(decls.color, vars)) : defaultBadgeColor;
    const bg = normalizeHex(resolveCssValue(decls.background, vars));
    assertMinContrast(fg, bg, 4.5, 'traindex.html .type-' + typeName);
  }

  const trainNumber = findRuleDecls(css, '.train-number');
  assertMinContrast(
    normalizeHex(resolveCssValue(trainNumber.color, vars)),
    '#f2f2f2',
    4.5,
    'traindex.html .train-number on #f2f2f2'
  );
}

// --- 5. Negative self-checks ---
assert.throws(
  () => assertMinContrast('#f4c95d', '#b8d2ac', 4.5, 'old service-label'),
  assert.AssertionError,
  'old 1.04:1 service-label pair must fail WCAG AA text check'
);
assert.throws(
  () => assertMinContrast('#7a7098', '#3c3450', 3.0, 'old dpad arrow'),
  assert.AssertionError,
  'old 2.56:1 dpad arrow pair must fail WCAG AA non-text check'
);
assert.throws(
  () => assertMinContrast('#888888', '#f2f2f2', 4.5, 'old train-number'),
  assert.AssertionError,
  'old 3.17:1 train-number pair must fail WCAG AA text check'
);

console.log('color-contrast.test: ok');
