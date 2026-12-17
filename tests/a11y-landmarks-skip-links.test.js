// Guards WCAG 2.2 SC 2.4.1 (Bypass Blocks), SC 1.3.1 (Info and Relationships),
// SC 1.1.1 (Non-text Content), SC 1.4.1 (Use of Color), and SC 1.4.11
// (Non-text Contrast) across index.html, copper/index.html, grand-transit.html,
// runaway.html, traindex.html, and focus-tokens.css.
//
// Plain Node only; uses indexOf-based HTML/CSS scanning (no HTML tag regexes).
// Run with: node tests/a11y-landmarks-skip-links.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const TEXT_MIN = 4.5;
const NON_TEXT_MIN = 3.0;

function hexToLuminance(hex) {
  const clean = hex.trim().replace(/^#/, '');
  const full = clean.length === 3
    ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
    : clean;
  assert.match(full, /^[0-9a-fA-F]{6}$/, 'expected hex color, got ' + hex);
  const channels = [0, 2, 4].map((offset) => {
    const srgb = parseInt(full.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = hexToLuminance(hexA);
  const l2 = hexToLuminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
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

function extractAtRuleBlock(css, header) {
  const start = css.indexOf(header);
  if (start === -1) return null;
  const open = css.indexOf('{', start + header.length);
  if (open === -1) return null;
  let depth = 1;
  let cursor = open + 1;
  while (cursor < css.length && depth > 0) {
    if (css[cursor] === '{') depth++;
    else if (css[cursor] === '}') depth--;
    cursor++;
  }
  return depth === 0 ? css.slice(open + 1, cursor - 1) : null;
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
    for (const decl of clean.slice(open + 1, close).split(';')) {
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

function findRuleDecls(css, selector) {
  const clean = stripCssComments(css);
  const decls = {};
  let pos = 0;
  while (pos < clean.length) {
    const open = clean.indexOf('{', pos);
    if (open === -1) break;
    const header = clean.slice(pos, open).trim();
    if (/^@(media|supports|keyframes)\b/.test(header)) {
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
    const normalized = header.replace(/^}\s*/, '').replace(/\s+/g, ' ').trim();
    if (normalized === selector) {
      for (const decl of clean.slice(open + 1, close).split(';')) {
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

function hasClass(tag, className) {
  const cls = readAttr(tag, 'class');
  return Boolean(cls && cls.split(/\s+/).includes(className));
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
  return blocks.join('\n');
}

function extractBodyContent(html) {
  const lower = html.toLowerCase();
  const openStart = lower.indexOf('<body');
  assert.notEqual(openStart, -1, 'expected <body> tag');
  const openEnd = lower.indexOf('>', openStart);
  assert.notEqual(openEnd, -1, 'expected closing > for <body>');
  const closeStart = lower.lastIndexOf('</body');
  assert.notEqual(closeStart, -1, 'expected </body> tag');
  return html.slice(openEnd + 1, closeStart);
}

// Remove <script>...</script> blocks so HTML tag scanning only inspects markup.
function stripScripts(html) {
  const lower = html.toLowerCase();
  let out = '';
  let pos = 0;
  while (pos < html.length) {
    const openStart = lower.indexOf('<script', pos);
    if (openStart === -1) {
      out += html.slice(pos);
      break;
    }
    const afterOpen = lower[openStart + 7];
    if (afterOpen && !' \t\n\r/>'.includes(afterOpen)) {
      out += html.slice(pos, openStart + 7);
      pos = openStart + 7;
      continue;
    }
    out += html.slice(pos, openStart);
    const openEnd = lower.indexOf('>', openStart + 7);
    if (openEnd === -1) break;
    const closeStart = lower.indexOf('</script', openEnd + 1);
    if (closeStart === -1) break;
    const closeEnd = lower.indexOf('>', closeStart + 8);
    pos = closeEnd === -1 ? html.length : closeEnd + 1;
  }
  return out;
}

// Find all paired <tagName ...>...</tagName> elements using indexOf scanning with nesting depth tracking.
function findElements(html, tagName) {
  const lower = html.toLowerCase();
  const openToken = '<' + tagName.toLowerCase();
  const closeToken = '</' + tagName.toLowerCase();
  const results = [];
  let pos = 0;
  while (pos < lower.length) {
    const start = lower.indexOf(openToken, pos);
    if (start === -1) break;
    const next = lower[start + openToken.length];
    if (next && !' \t\n\r>'.includes(next)) {
      pos = start + openToken.length;
      continue;
    }
    const openEnd = lower.indexOf('>', start + openToken.length);
    if (openEnd === -1) break;
    let depth = 1;
    let cursor = openEnd + 1;
    let closeStart = -1;
    let closeEnd = -1;
    while (cursor < lower.length && depth > 0) {
      const nextOpen = lower.indexOf(openToken, cursor);
      const nextClose = lower.indexOf(closeToken, cursor);
      if (nextClose === -1) break;
      if (nextOpen !== -1 && nextOpen < nextClose) {
        const afterOpen = lower[nextOpen + openToken.length];
        if (!afterOpen || ' \t\n\r>'.includes(afterOpen)) {
          depth++;
          const nestedEnd = lower.indexOf('>', nextOpen + openToken.length);
          cursor = nestedEnd === -1 ? lower.length : nestedEnd + 1;
        } else {
          cursor = nextOpen + openToken.length;
        }
      } else {
        const afterClose = lower[nextClose + closeToken.length];
        if (!afterClose || ' \t\n\r>'.includes(afterClose)) {
          depth--;
          const endIdx = lower.indexOf('>', nextClose + closeToken.length);
          if (depth === 0) {
            closeStart = nextClose;
            closeEnd = endIdx;
          }
          cursor = endIdx === -1 ? lower.length : endIdx + 1;
        } else {
          cursor = nextClose + closeToken.length;
        }
      }
    }
    if (closeStart === -1 || closeEnd === -1) break;
    results.push({
      start,
      end: closeEnd + 1,
      openTag: html.slice(start, openEnd + 1),
      inner: html.slice(openEnd + 1, closeStart),
    });
    pos = openEnd + 1;
  }
  return results;
}

// Find the first focusable element inside body markup using indexOf scanning.
function findFirstFocusableTag(bodyHtml) {
  const markup = stripScripts(bodyHtml);
  const lower = markup.toLowerCase();
  let pos = 0;
  while (pos < lower.length) {
    const lt = lower.indexOf('<', pos);
    if (lt === -1) break;
    const gt = lower.indexOf('>', lt + 1);
    if (gt === -1) break;
    const tag = markup.slice(lt, gt + 1);
    const trimmed = tag.slice(1, -1).trim();
    if (!trimmed || trimmed.startsWith('/') || trimmed.startsWith('!')) {
      pos = gt + 1;
      continue;
    }
    let nameEnd = 0;
    while (nameEnd < trimmed.length && !' \t\n\r/'.includes(trimmed[nameEnd])) nameEnd++;
    const tagName = trimmed.slice(0, nameEnd).toLowerCase();
    const tabindex = readAttr(tag, 'tabindex');
    const isFocusable =
      (tagName === 'a' && readAttr(tag, 'href') !== null) ||
      tagName === 'button' ||
      tagName === 'input' ||
      tagName === 'select' ||
      tagName === 'textarea' ||
      tagName === 'summary' ||
      (tabindex !== null && tabindex !== '-1');
    if (isFocusable) return { tagName, tag, pos: lt };
    pos = gt + 1;
  }
  return null;
}

function assertPageLandmarksAndSkipLink(html, label) {
  const body = stripScripts(extractBodyContent(html));
  const firstFocusable = findFirstFocusableTag(body);
  assert.ok(firstFocusable, label + ': must contain a focusable element in <body>');
  assert.equal(firstFocusable.tagName, 'a', label + ': first focusable element must be an <a> skip link');
  assert.ok(hasClass(firstFocusable.tag, 'skip-link'), label + ': first focusable link must have class="skip-link"');
  const href = readAttr(firstFocusable.tag, 'href');
  assert.ok(href && href.startsWith('#') && href.length > 1, label + ': skip link must target a fragment id');
  const targetId = href.slice(1);

  const headers = findElements(body, 'header');
  const mains = findElements(body, 'main');
  assert.equal(headers.length, 1, label + ': must contain exactly one <header> landmark');
  assert.equal(mains.length, 1, label + ': must contain exactly one <main> landmark');

  const mainEl = mains[0];
  const headerEl = headers[0];
  assert.equal(readAttr(mainEl.openTag, 'id'), targetId, label + ': <main> id must match skip link href #' + targetId);
  assert.equal(readAttr(mainEl.openTag, 'tabindex'), '-1', label + ': <main> must declare tabindex="-1"');

  const headerInsideMain = headerEl.start > mainEl.start && headerEl.end < mainEl.end;
  assert.equal(headerInsideMain, false, label + ': <header> must NOT be nested inside <main>');
}

function assertCanvasRoleAndFallback(html, canvasId, label) {
  const body = stripScripts(extractBodyContent(html));
  const canvases = findElements(body, 'canvas');
  const target = canvases.find((c) => readAttr(c.openTag, 'id') === canvasId);
  assert.ok(target, label + ': must contain <canvas id="' + canvasId + '">');
  assert.equal(readAttr(target.openTag, 'role'), 'img', label + ': canvas#' + canvasId + ' must declare role="img"');
  const ariaLabel = readAttr(target.openTag, 'aria-label');
  assert.ok(ariaLabel && ariaLabel.trim().length > 0, label + ': canvas#' + canvasId + ' must keep non-empty aria-label');
  assert.ok(target.inner.trim().length > 20, label + ': canvas#' + canvasId + ' must include descriptive non-empty fallback text');
}

// 1. focus-tokens.css: .skip-link styles, forced-colors support, and .current-stage contrast tokens
{
  const focusCss = read('focus-tokens.css');
  const cleanCss = stripCssComments(focusCss);
  const vars = parseRootVars(focusCss);

  // Skip link rules
  const skipBase = findRuleDecls(focusCss, '.skip-link');
  assert.equal(skipBase.position, 'fixed', 'focus-tokens.css .skip-link must be position: fixed');
  assert.equal(skipBase.overflow, 'hidden', 'focus-tokens.css .skip-link must hide overflow at rest');
  assert.ok(skipBase.top && skipBase.top.includes('env(safe-area-inset-top)'), 'focus-tokens.css .skip-link must respect safe-area-inset-top');
  assert.ok(skipBase.left && skipBase.left.includes('env(safe-area-inset-left)'), 'focus-tokens.css .skip-link must respect safe-area-inset-left');

  const skipFocus = findRuleDecls(focusCss, '.skip-link:focus, .skip-link:focus-visible');
  assert.equal(skipFocus.width, 'auto', 'focus-tokens.css .skip-link:focus must restore width: auto');
  assert.equal(skipFocus.height, 'auto', 'focus-tokens.css .skip-link:focus must restore height: auto');
  assert.ok(skipFocus.outline && skipFocus.outline.includes('var(--focus-ring-outer)'), '.skip-link:focus must reuse --focus-ring-outer');
  assert.ok(skipFocus['box-shadow'] && skipFocus['box-shadow'].includes('var(--focus-ring-inner)'), '.skip-link:focus must reuse --focus-ring-inner');
  assert.ok(
    contrastRatio(skipFocus.color, vars['--focus-ring-inner']) >= TEXT_MIN,
    '.skip-link:focus text must meet >= 4.5:1 contrast against --focus-ring-inner'
  );

  const forcedColors = extractAtRuleBlock(cleanCss, '@media (forced-colors: active)');
  assert.ok(forcedColors && forcedColors.includes('.skip-link:focus'), '@media (forced-colors: active) must style .skip-link:focus');
  assert.ok(forcedColors.includes('.current-stage'), '@media (forced-colors: active) must style .current-stage');

  // Shared .current-stage contrast tokens (WCAG 2.2 SC 1.4.11 >= 3:1 & SC 1.4.3 >= 4.5:1)
  const borderHex = vars['--current-stage-border'];
  const bgHex = vars['--current-stage-bg'];
  const badgeBg = vars['--current-stage-badge-bg'];
  const badgeInk = vars['--current-stage-badge-ink'];
  assert.ok(borderHex && bgHex && badgeBg && badgeInk, 'focus-tokens.css must define --current-stage-* tokens');
  assert.ok(contrastRatio(borderHex, '#e8e8e8') >= NON_TEXT_MIN, '--current-stage-border must have >= 3:1 contrast against .evolution-stages');
  assert.ok(contrastRatio(borderHex, '#f2f2f2') >= NON_TEXT_MIN, '--current-stage-border must have >= 3:1 contrast against .train-card');
  assert.ok(contrastRatio(borderHex, '#ffffff') >= NON_TEXT_MIN, '--current-stage-border must have >= 3:1 contrast against white');
  assert.ok(contrastRatio(borderHex, bgHex) >= NON_TEXT_MIN, '--current-stage-border must have >= 3:1 contrast against --current-stage-bg');
  assert.ok(contrastRatio(badgeInk, badgeBg) >= TEXT_MIN, '--current-stage-badge-ink on --current-stage-badge-bg must meet >= 4.5:1');
}

// 2. Skip links and top-level <header> / <main> landmarks across all pages
const ALL_PAGES = ['index.html', 'copper/index.html', 'grand-transit.html', 'runaway.html', 'traindex.html'];
for (const page of ALL_PAGES) {
  const html = read(page);
  assertPageLandmarksAndSkipLink(html, page);
  const h1s = findElements(stripScripts(extractBodyContent(html)), 'h1');
  assert.equal(h1s.length, 1, page + ': must contain exactly one <h1>');
  assert.ok(h1s[0].inner.trim().length > 0, page + ': <h1> must have non-empty text');
}

// 3. index.html and copper/index.html: sr-only <h1> inside <main>, canvas#screen role + fallback
for (const page of ['index.html', 'copper/index.html']) {
  const html = read(page);
  const body = stripScripts(extractBodyContent(html));
  const mainEl = findElements(body, 'main')[0];
  const h1sInMain = findElements(mainEl.inner, 'h1');
  assert.equal(h1sInMain.length, 1, page + ': <h1> must live inside <main>');
  assert.ok(hasClass(h1sInMain[0].openTag, 'sr-only'), page + ': <h1> must carry class="sr-only"');
  assert.equal(h1sInMain[0].inner.trim(), 'Conducted: Copper Version', page + ': <h1> text must match title');
  assertCanvasRoleAndFallback(html, 'screen', page);
}

// 4. grand-transit.html: div#game-container wraps header + main, canvas#gameCanvas role + fallback
{
  const html = read('grand-transit.html');
  const body = stripScripts(extractBodyContent(html));
  const containerIdx = body.indexOf('<div id="game-container">');
  assert.notEqual(containerIdx, -1, 'grand-transit.html must use <div id="game-container">');
  assert.equal(body.indexOf('<main id="game-container">'), -1, 'grand-transit.html must not use <main id="game-container">');
  const headerEl = findElements(body, 'header')[0];
  const mainEl = findElements(body, 'main')[0];
  assert.equal(readAttr(headerEl.openTag, 'id'), 'game-header', 'grand-transit.html must keep <header id="game-header">');
  assert.ok(containerIdx < headerEl.start && headerEl.end < mainEl.start, 'grand-transit.html #game-container must wrap <header> before <main>');
  assertCanvasRoleAndFallback(html, 'gameCanvas', 'grand-transit.html');
}

// 5. runaway.html: div.page-shell wraps header + main, no display:contents on main, 100dvh preserved, canvas#rj-canvas role + fallback
{
  const html = read('runaway.html');
  const body = stripScripts(extractBodyContent(html));
  const shellIdx = body.indexOf('<div class="page-shell">');
  assert.notEqual(shellIdx, -1, 'runaway.html must wrap header and main in <div class="page-shell">');
  const headerEl = findElements(body, 'header')[0];
  const mainEl = findElements(body, 'main')[0];
  assert.ok(shellIdx < headerEl.start && headerEl.end < mainEl.start, 'runaway.html .page-shell must wrap <header> before <main>');
  assertCanvasRoleAndFallback(html, 'rj-canvas', 'runaway.html');

  const css = extractInlineStyles(html);
  assert.equal(css.includes('display: contents') || css.includes('display:contents'), false, 'runaway.html must not use display: contents on <main>');
  const landscape = extractAtRuleBlock(stripCssComments(css), '@media (orientation: landscape) and (max-height: 520px)');
  assert.ok(landscape && landscape.includes('100dvh'), 'runaway.html short-landscape rule must keep 100dvh viewport fit');
}

// 6. traindex.html: <h2 class="train-name">, aria-current="true", visible Current badge, and token-backed CSS
{
  const html = read('traindex.html');
  const css = extractInlineStyles(html);
  const currentStageRule = findRuleDecls(css, '.current-stage');
  assert.ok(currentStageRule.border && currentStageRule.border.includes('var(--current-stage-border)'), 'traindex.html .current-stage must use var(--current-stage-border)');
  assert.ok(currentStageRule.background && currentStageRule.background.includes('var(--current-stage-bg)'), 'traindex.html .current-stage must use var(--current-stage-bg)');
  const badgeRule = findRuleDecls(css, '.current-stage-badge');
  assert.equal(badgeRule.background, 'var(--current-stage-badge-bg)', 'traindex.html .current-stage-badge must use var(--current-stage-badge-bg)');
  assert.equal(badgeRule.color, 'var(--current-stage-badge-ink)', 'traindex.html .current-stage-badge must use var(--current-stage-badge-ink)');

  // Execute inline script's createTrainCard in VM to verify rendered card markup
  const scriptStart = html.indexOf('<script>', html.indexOf('js/battle.js'));
  const scriptEnd = html.indexOf('</script>', scriptStart);
  assert.ok(scriptStart !== -1 && scriptEnd !== -1, 'traindex.html must contain inline script');
  const inlineScript = html.slice(scriptStart + 8, scriptEnd);

  const stubEl = () => ({ className: '', dataset: {}, innerHTML: '', addEventListener() {} });
  const sandbox = {
    console, Math, Date, Object, Array, String, Number, Boolean, Set, Map, JSON,
    setTimeout: () => 0,
    window: { addEventListener() {} },
    document: {
      getElementById: () => stubEl(),
      createElement: (tag) => tag === 'canvas'
        ? { width: 120, height: 120, getContext: () => ({ clearRect() {} }), toDataURL: () => 'data:image/png;base64,ok' }
        : stubEl(),
    },
    TRAIN_SPECIES: {
      1: { id: 1, name: 'Steamini', types: ['STEAM'], baseStats: { hp: 45, attack: 49, defense: 49, speed: 45, special: 65 }, evolution: { evolvesTo: 2, level: 16 } },
      2: { id: 2, name: 'Steamlok', types: ['STEAM'], baseStats: { hp: 60, attack: 62, defense: 63, speed: 60, special: 80 }, evolution: { evolvesTo: 3, level: 32 } },
      3: { id: 3, name: 'Steamodon', types: ['STEAM'], baseStats: { hp: 80, attack: 82, defense: 83, speed: 80, special: 100 }, evolution: null },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(inlineScript, sandbox, { filename: 'traindex.html' });

  const card = vm.runInContext('createTrainCard(TRAIN_SPECIES[2])', sandbox);
  assert.ok(card.innerHTML.includes('<h2 class="train-name">Steamlok</h2>'), 'createTrainCard must render species name in <h2 class="train-name">');
  assert.equal(card.innerHTML.includes('<div class="train-name">'), false, 'createTrainCard must not render <div class="train-name">');

  const stageDivs = findElements(card.innerHTML, 'div').filter((d) => hasClass(d.openTag, 'evolution-stage'));
  assert.equal(stageDivs.length, 3, '3-stage chain must render 3 .evolution-stage blocks');
  const currentStages = stageDivs.filter((d) => hasClass(d.openTag, 'current-stage'));
  const otherStages = stageDivs.filter((d) => !hasClass(d.openTag, 'current-stage'));
  assert.equal(currentStages.length, 1, 'exactly one stage must have .current-stage');
  assert.equal(readAttr(currentStages[0].openTag, 'aria-current'), 'true', '.current-stage must set aria-current="true"');
  assert.ok(currentStages[0].inner.includes('<span class="current-stage-badge">Current</span>'), '.current-stage must include visible Current badge');
  for (const other of otherStages) {
    assert.equal(readAttr(other.openTag, 'aria-current'), null, 'non-current stages must not set aria-current');
    assert.equal(other.inner.includes('current-stage-badge'), false, 'non-current stages must not render Current badge');
  }
}

// 7. Negative self-checks
assert.throws(
  () => assertPageLandmarksAndSkipLink('<body><a class="skip-link" href="#main-content">Skip</a><main id="main-content" tabindex="-1"><header>Bad</header></main></body>', 'nested-header'),
  assert.AssertionError,
  'nested <header> inside <main> must fail'
);
assert.throws(
  () => assertPageLandmarksAndSkipLink('<body><header><button>Menu</button></header><main id="main-content" tabindex="-1"></main></body>', 'missing-skip'),
  assert.AssertionError,
  'missing skip link must fail'
);
assert.throws(
  () => assertCanvasRoleAndFallback('<body><canvas id="c" aria-label="Game"></canvas></body>', 'c', 'missing-fallback'),
  assert.AssertionError,
  'canvas without role="img" and fallback text must fail'
);
assert.ok(
  contrastRatio('#f4ecc0', '#e8e8e8') < NON_TEXT_MIN,
  'old translucent gold tint (~#f4ecc0 on #e8e8e8) must remain below 3:1 non-text contrast'
);

console.log('a11y-landmarks-skip-links.test: ok');
