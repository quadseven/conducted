// Full HTML, CSS, and script parity between root index.html and copper/index.html.
// Both shells serve the same game; the only allowed difference is relative path
// prefixes on <script src="..."> and <link href="..."> tags.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

// Rewrite relative URLs on matching tags inside copper/index.html to their
// equivalent root-relative paths using indexOf scanning (no HTML tag regexes).
function normalizeTagAttr(html, tagName, attrName) {
  const openToken = '<' + tagName;
  let out = '';
  let pos = 0;

  while (pos < html.length) {
    const start = html.indexOf(openToken, pos);
    if (start === -1) {
      out += html.slice(pos);
      break;
    }
    const nextChar = html[start + openToken.length];
    if (nextChar && nextChar !== ' ' && nextChar !== '\t' && nextChar !== '\n' && nextChar !== '\r' && nextChar !== '>') {
      out += html.slice(pos, start + openToken.length);
      pos = start + openToken.length;
      continue;
    }
    const end = html.indexOf('>', start);
    if (end === -1) {
      out += html.slice(pos);
      break;
    }

    const tag = html.slice(start, end + 1);
    const valIdx = findAttrValueStart(tag, attrName);
    if (valIdx === -1) {
      out += html.slice(pos, end + 1);
      pos = end + 1;
      continue;
    }

    const closeQuote = tag.indexOf('"', valIdx);
    if (closeQuote === -1) {
      out += html.slice(pos, end + 1);
      pos = end + 1;
      continue;
    }

    const rawVal = tag.slice(valIdx, closeQuote);
    const normalizedVal = isExternalOrAbsolute(rawVal)
      ? rawVal
      : path.posix.normalize('copper/' + rawVal);

    out += html.slice(pos, start);
    out += tag.slice(0, valIdx) + normalizedVal + tag.slice(closeQuote);
    pos = end + 1;
  }

  return out;
}

function expectedRootHtmlFromCopper(copperHtml) {
  const withScripts = normalizeTagAttr(copperHtml, 'script', 'src');
  return normalizeTagAttr(withScripts, 'link', 'href');
}

function findAttrValueStart(tag, attrName) {
  const needle = attrName + '="';
  let idx = 0;
  while ((idx = tag.indexOf(needle, idx)) !== -1) {
    const prev = idx > 0 ? tag[idx - 1] : '';
    if (prev === ' ' || prev === '\t' || prev === '\n' || prev === '\r') {
      return idx + needle.length;
    }
    idx += needle.length;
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

// 3. Relative parent paths (../js/..., ../focus-tokens.css) normalize cleanly to root-relative paths.
assertHtmlParity(
  '<html><link rel="stylesheet" href="focus-tokens.css"><script src="js/shared.js"></script></html>',
  '<html><link rel="stylesheet" href="../focus-tokens.css"><script src="../js/shared.js"></script></html>'
);

assert.throws(
  () => assertHtmlParity(
    '<html><link rel="stylesheet" href="focus-tokens.css"></html>',
    '<html><link rel="stylesheet" href="focus-tokens.css"></html>'
  ),
  assert.AssertionError,
  'missing ../ prefix on root stylesheet link in copper/index.html must fail parity'
);

console.log('html-parity.test: ok');
