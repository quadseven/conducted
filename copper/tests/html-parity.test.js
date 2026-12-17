// Verify copper/index.html is a lightweight static redirect to ../index.html
// with a visible fallback link, unlocked viewport zoom, and zero game scripts.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function extractOpeningTags(html, tagName) {
  const lower = html.toLowerCase();
  const openToken = '<' + tagName.toLowerCase();
  const tags = [];
  let pos = 0;

  while ((pos = lower.indexOf(openToken, pos)) !== -1) {
    const nextChar = lower[pos + openToken.length];
    if (nextChar && !' \t\n\r>/'.includes(nextChar)) {
      pos += openToken.length;
      continue;
    }
    const end = lower.indexOf('>', pos);
    if (end === -1) break;
    tags.push({ tag: html.slice(pos, end + 1), start: pos, end });
    pos = end + 1;
  }

  return tags;
}

function readAttr(tag, attrName) {
  const lower = tag.toLowerCase();
  const needle = attrName.toLowerCase() + '=';
  let pos = 0;

  while ((pos = lower.indexOf(needle, pos)) !== -1) {
    if (pos > 0 && ' \t\n\r'.includes(lower[pos - 1])) {
      const quote = tag[pos + needle.length];
      if (quote === '"' || quote === "'") {
        const end = tag.indexOf(quote, pos + needle.length + 1);
        if (end !== -1) return tag.slice(pos + needle.length + 1, end);
      }
    }
    pos += needle.length;
  }

  return null;
}

function assertCopperRedirect(html) {
  const metas = extractOpeningTags(html, 'meta');

  const refreshMeta = metas.find(
    ({ tag }) => (readAttr(tag, 'http-equiv') || '').toLowerCase() === 'refresh'
  );
  assert.ok(refreshMeta, 'copper/index.html must include a meta http-equiv="refresh" tag');
  const refreshContent = (readAttr(refreshMeta.tag, 'content') || '').trim();
  assert.strictEqual(
    refreshContent,
    '0; url=../index.html',
    'copper/index.html meta refresh must redirect immediately to ../index.html'
  );

  const viewportMeta = metas.find(
    ({ tag }) => (readAttr(tag, 'name') || '').toLowerCase() === 'viewport'
  );
  assert.ok(viewportMeta, 'copper/index.html must include a viewport meta tag');
  const viewportContent = (readAttr(viewportMeta.tag, 'content') || '').toLowerCase();
  assert.ok(
    viewportContent.includes('width=device-width') && viewportContent.includes('initial-scale=1'),
    'copper/index.html viewport must set width=device-width and initial-scale=1'
  );
  assert.ok(
    !viewportContent.includes('user-scalable=no') && !viewportContent.includes('user-scalable=0'),
    'copper/index.html must not disable pinch zoom via user-scalable'
  );
  assert.ok(
    !viewportContent.includes('maximum-scale'),
    'copper/index.html must not cap zoom via maximum-scale'
  );

  const anchors = extractOpeningTags(html, 'a');
  const fallbackAnchor = anchors.find(({ tag }) => readAttr(tag, 'href') === '../index.html');
  assert.ok(fallbackAnchor, 'copper/index.html must include a fallback <a href="../index.html"> link');
  const closeAnchor = html.toLowerCase().indexOf('</a>', fallbackAnchor.end + 1);
  assert.notStrictEqual(closeAnchor, -1, 'fallback anchor must have a closing </a> tag');
  const anchorText = html.slice(fallbackAnchor.end + 1, closeAnchor).trim();
  assert.ok(anchorText.length > 0, 'fallback anchor must have visible link text');

  const scripts = extractOpeningTags(html, 'script');
  assert.strictEqual(scripts.length, 0, 'copper/index.html must not load any <script> tags');
}

// 1. Real repository copper/index.html must satisfy all redirect invariants.
const copperHtml = fs.readFileSync(path.join(ROOT, 'copper', 'index.html'), 'utf8');
assertCopperRedirect(copperHtml);

// 2. Negative self-checks: regressions in redirect target, fallback link, zoom, or scripts must fail.
assert.throws(
  () => assertCopperRedirect(copperHtml.replace('http-equiv="refresh"', 'http-equiv="other"')),
  assert.AssertionError,
  'missing meta refresh must fail'
);

assert.throws(
  () => assertCopperRedirect(copperHtml.replace('0; url=../index.html', '0; url=index.html')),
  assert.AssertionError,
  'wrong redirect target must fail'
);

assert.throws(
  () => assertCopperRedirect(copperHtml.replace('href="../index.html"', 'href="/"')),
  assert.AssertionError,
  'missing fallback ../index.html link must fail'
);

assert.throws(
  () => assertCopperRedirect(copperHtml.replace('initial-scale=1', 'initial-scale=1, user-scalable=no')),
  assert.AssertionError,
  'locked viewport zoom must fail'
);

assert.throws(
  () => assertCopperRedirect(copperHtml + '<script src="src/main.js"></script>\n'),
  assert.AssertionError,
  'adding a <script> tag to copper/index.html must fail'
);

console.log('html-parity.test: ok');
