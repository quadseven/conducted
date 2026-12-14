// Persistent worker thread for running synchronous tests/*.test.js suites.
//
// Keeps a Node Worker warm across root suites while clearing tests/ and js/
// modules from require.cache and removing globals added during each suite.
'use strict';
const path = require('path');
const { parentPort } = require('worker_threads');

const ROOT_TESTS_DIR = path.resolve(__dirname, '..', 'tests');
const JS_DIR = path.resolve(__dirname, '..', 'js');
const ROOT_PREFIX = 'tests/';

function isUnderDir(filePath, dir) {
  return filePath === dir || filePath.startsWith(dir + path.sep);
}

// Strictly validate that a requested suite resolves to a direct *.test.js file
// inside tests/ with no traversal segments.
function resolveRootSuite(suite) {
  if (typeof suite !== 'string' || !suite.length) return null;
  if (suite.includes('\0') || suite.includes('\\') || suite.includes('..')) return null;

  const name = suite.startsWith(ROOT_PREFIX) ? suite.slice(ROOT_PREFIX.length) : suite;
  if (!name.length || name.includes('/') || !name.endsWith('.test.js')) return null;
  if (path.basename(name) !== name) return null;

  const resolved = path.resolve(ROOT_TESTS_DIR, name);
  if (path.dirname(resolved) !== ROOT_TESTS_DIR || !resolved.endsWith('.test.js')) return null;
  return resolved;
}

if (require.main === module && parentPort) {
  const baselineGlobals = new Set(Object.keys(global));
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

  parentPort.on('message', async msg => {
    const id = msg && msg.id;
    const suite = msg && (msg.suite !== undefined ? msg.suite : msg.suitePath);
    const resolved = resolveRootSuite(suite);
    if (!resolved) {
      parentPort.postMessage({
        id,
        ok: false,
        output: 'Invalid root suite path: ' + String(suite) + '\n',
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
    }

    try {
      // Drain pending microtasks and immediate callbacks so fire-and-forget
      // async logs stay inside this suite's capture window.
      await new Promise(resolve => setImmediate(resolve));
    } finally {
      activeCapture = null;
      process.stdout.write = origStdoutWrite;
      process.stderr.write = origStderrWrite;

      for (const key of Object.keys(require.cache)) {
        if (isUnderDir(key, ROOT_TESTS_DIR) || isUnderDir(key, JS_DIR)) {
          delete require.cache[key];
        }
      }
      for (const key of Object.keys(global)) {
        if (!baselineGlobals.has(key)) {
          try {
            delete global[key];
          } catch (_) {
            // Ignore non-configurable properties if any were defined.
          }
        }
      }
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

module.exports = { ROOT_TESTS_DIR, resolveRootSuite };
