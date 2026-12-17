// Syntax-checks every browser script under js/ (including js/dispatch/ and
// js/shared/) and copper/src/ using Node's vm.Script parser.
//
// Run with: node tests/js-syntax.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SCRIPT_DIRS = ['js', 'copper/src'];

function collectJsFiles(relDir, out) {
  const absDir = path.join(ROOT, relDir);
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const childRel = relDir + '/' + entry.name;
    if (entry.isDirectory()) {
      collectJsFiles(childRel, out);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      out.push(childRel);
    }
  }
}

const files = [];
for (const dir of SCRIPT_DIRS) {
  collectJsFiles(dir, files);
}

assert.ok(files.includes('js/a11y-announcer.js'), 'root js/ scripts are discovered');
assert.ok(files.includes('js/dispatch/logic.js'), 'js/dispatch/ scripts are discovered');
assert.ok(files.includes('js/shared/a11y-controls.js'), 'js/shared/ scripts are discovered');
assert.ok(files.includes('copper/src/main.js'), 'copper/src/ scripts are discovered');

for (const rel of files) {
  const source = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  new vm.Script(source, { filename: rel });
}

assert.throws(
  () => new vm.Script('const broken = ;', { filename: 'syntax-error-fixture.js' }),
  SyntaxError,
  'vm.Script rejects invalid JavaScript syntax'
);

console.log('js-syntax.test: ok (' + files.length + ' files parsed)');
