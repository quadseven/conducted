// Persistent worker thread for running synchronous copper/tests/*.test.js suites.
//
// Keeps copper/tests/harness.js (and its compiled vm.Script cache) warm across
// suites while clearing each suite module from require.cache after execution.
'use strict';
const path = require('path');
const { parentPort } = require('worker_threads');

const COPPER_TESTS_DIR = path.resolve(__dirname, '..', 'copper', 'tests');
const COPPER_PREFIX = 'copper/tests/';

// Strictly validate that a requested suite resolves to a direct *.test.js file
// inside copper/tests/ with no traversal segments.
function resolveCopperSuite(suite) {
  if (typeof suite !== 'string' || !suite.length) return null;
  if (suite.includes('\0') || suite.includes('\\') || suite.includes('..')) return null;

  const name = suite.startsWith(COPPER_PREFIX) ? suite.slice(COPPER_PREFIX.length) : suite;
  if (!name.length || name.includes('/') || !name.endsWith('.test.js')) return null;
  if (path.basename(name) !== name) return null;

  const resolved = path.resolve(COPPER_TESTS_DIR, name);
  if (path.dirname(resolved) !== COPPER_TESTS_DIR || !resolved.endsWith('.test.js')) return null;
  return resolved;
}

if (require.main === module && parentPort) {
  let activeCapture = null;

  // If a suite calls process.exit() directly, flush any buffered output to the
  // worker's stdout stream before exiting so the runner can report it.
  process.on('exit', () => {
    if (!activeCapture) return;
    const { chunks, origStdoutWrite, origStderrWrite } = activeCapture;
    activeCapture = null;
    process.stdout.write = origStdoutWrite;
    process.stderr.write = origStderrWrite;
    if (chunks.length) {
      origStdoutWrite.call(process.stdout, Buffer.concat(chunks));
    }
  });

  parentPort.on('message', msg => {
    const id = msg && msg.id;
    const suite = msg && (msg.suite !== undefined ? msg.suite : msg.suitePath);
    const resolved = resolveCopperSuite(suite);
    if (!resolved) {
      parentPort.postMessage({
        id,
        ok: false,
        output: 'Invalid copper suite path: ' + String(suite) + '\n',
      });
      return;
    }

    process.exitCode = 0;
    const chunks = [];
    const origStdoutWrite = process.stdout.write;
    const origStderrWrite = process.stderr.write;

    function captureWrite(chunk, encoding, cb) {
      if (typeof encoding === 'function') {
        cb = encoding;
        encoding = undefined;
      }
      if (Buffer.isBuffer(chunk)) {
        chunks.push(chunk);
      } else {
        chunks.push(Buffer.from(String(chunk), typeof encoding === 'string' ? encoding : 'utf8'));
      }
      if (typeof cb === 'function') cb();
      return true;
    }

    activeCapture = { chunks, origStdoutWrite, origStderrWrite };
    process.stdout.write = captureWrite;
    process.stderr.write = captureWrite;

    let caught = null;
    try {
      delete require.cache[resolved];
      require(resolved);
    } catch (err) {
      caught = err;
    } finally {
      activeCapture = null;
      process.stdout.write = origStdoutWrite;
      process.stderr.write = origStderrWrite;
      delete require.cache[resolved];
    }

    const exitCode = process.exitCode || 0;
    process.exitCode = 0;
    let output = Buffer.concat(chunks).toString('utf8');
    if (caught) {
      output += String(caught.stack || caught) + '\n';
    }
    const ok = !caught && exitCode === 0;
    parentPort.postMessage({ id, ok, output });
  });
}

module.exports = { COPPER_TESTS_DIR, resolveCopperSuite };
