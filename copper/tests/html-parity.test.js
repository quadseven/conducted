// Full HTML, CSS, and script parity between root index.html and copper/index.html.
// Both shells serve the same game; the only allowed difference is the `copper/`
// relative path prefix on <script src="..."> tags.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

// Rewrite every relative `<script src="...">` inside copper/index.html to the
// equivalent root-relative path using indexOf scanning (no HTML tag regexes).
function expectedRootHtmlFromCopper(copperHtml) {
  let out = '';
  let pos = 0;

  while (pos < copperHtml.length) {
    const start = copperHtml.indexOf('<script', pos);
    if (start === -1) {
      out += copperHtml.slice(pos);
      break;
    }
    const end = copperHtml.indexOf('>', start);
    if (end === -1) {
      out += copperHtml.slice(pos);
      break;
    }

    const tag = copperHtml.slice(start, end + 1);
    const srcIdx = findSrcAttributeValueStart(tag);
    if (srcIdx === -1) {
      out += copperHtml.slice(pos, end + 1);
      pos = end + 1;
      continue;
    }

    const closeQuote = tag.indexOf('"', srcIdx);
    if (closeQuote === -1) {
      out += copperHtml.slice(pos, end + 1);
      pos = end + 1;
      continue;
    }

    const src = tag.slice(srcIdx, closeQuote);
    const normalizedSrc = isExternalOrAbsolute(src)
      ? src
      : path.posix.normalize('copper/' + src);

    out += copperHtml.slice(pos, start);
    out += tag.slice(0, srcIdx) + normalizedSrc + tag.slice(closeQuote);
    pos = end + 1;
  }

  return out;
}

function findSrcAttributeValueStart(tag) {
  let idx = 0;
  while ((idx = tag.indexOf('src="', idx)) !== -1) {
    const prev = idx > 0 ? tag[idx - 1] : '';
    if (prev === ' ' || prev === '\t' || prev === '\n' || prev === '\r') {
      return idx + 5;
    }
    idx += 5;
  }
  return -1;
}

function isExternalOrAbsolute(src) {
  return src.startsWith('http://') ||
    src.startsWith('https://') ||
    src.startsWith('//') ||
    src.startsWith('data:') ||
    src.startsWith('/');
}

function firstDiffMessage(rootHtml, expectedHtml) {
  const rootLines = rootHtml.split('\n');
  const expectedLines = expectedHtml.split('\n');
  const maxLines = Math.max(rootLines.length, expectedLines.length);
  for (let i = 0; i < maxLines; i++) {
    if (rootLines[i] !== expectedLines[i]) {
      return 'index.html and copper/index.html diverged at line ' + (i + 1) +
        '\n  index.html:          ' + JSON.stringify(rootLines[i]) +
        '\n  expected from copper:' + JSON.stringify(expectedLines[i]);
    }
  }
  return 'index.html and copper/index.html diverged';
}

function assertHtmlParity(rootHtml, copperHtml) {
  const expected = expectedRootHtmlFromCopper(copperHtml);
  if (rootHtml !== expected) {
    assert.fail(firstDiffMessage(rootHtml, expected));
  }
}

// 1. Real repository files must be byte-for-byte identical after script path normalization.
const rootHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const copperHtml = fs.readFileSync(path.join(ROOT, 'copper', 'index.html'), 'utf8');
assertHtmlParity(rootHtml, copperHtml);

// 2. Negative self-checks: verify HTML, CSS, and script drift all fail parity.
assert.throws(
  () => assertHtmlParity(rootHtml.replace('<title>Conducted: Copper Version</title>', '<title>Drifted</title>'), copperHtml),
  assert.AssertionError,
  'HTML markup drift must fail parity'
);

assert.throws(
  () => assertHtmlParity(rootHtml.replace('--bg: #1a1422;', '--bg: #000000;'), copperHtml),
  assert.AssertionError,
  'CSS rule drift must fail parity'
);

assert.throws(
  () => assertHtmlParity(rootHtml.replace('<script src="copper/src/main.js"></script>', '<script src="src/main.js"></script>'), copperHtml),
  assert.AssertionError,
  'missing copper/ script prefix in root index.html must fail parity'
);

assert.throws(
  () => assertHtmlParity(rootHtml, copperHtml + '<script src="src/extra.js"></script>\n'),
  assert.AssertionError,
  'extra script tag in copper/index.html must fail parity'
);

// 3. Relative parent paths (../js/...) normalize cleanly to root-relative paths.
assertHtmlParity(
  '<html><script src="js/shared.js"></script></html>',
  '<html><script src="../js/shared.js"></script></html>'
);

console.log('html-parity.test: ok');
