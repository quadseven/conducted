// Dedicated worker thread for running batched node:test suites in tests/.
//
// Runs validated tests/*.test.js files in one worker using node:test's
// isolation: 'none' mode and attributes failure and diagnostic output back to
// each suite's repo-relative path.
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
function resolveNodeTestSuite(suite) {
  if (typeof suite !== 'string' || !suite.length) return null;
  if (suite.includes('\0') || suite.includes('\\') || suite.includes('..')) return null;

  const name = suite.startsWith(ROOT_PREFIX) ? suite.slice(ROOT_PREFIX.length) : suite;
  if (!name.length || name.includes('/') || !name.endsWith('.test.js')) return null;
  if (path.basename(name) !== name) return null;

  const resolved = path.resolve(ROOT_TESTS_DIR, name);
  if (path.dirname(resolved) !== ROOT_TESTS_DIR || !resolved.endsWith('.test.js')) return null;
  return resolved;
}

function formatTestFailure(data) {
  const name = data && data.name ? String(data.name) : '(unnamed test)';
  const err = data && data.details && data.details.error;
  const inner = (err && err.cause) || err;
  const detail = inner ? String(inner.stack || inner.message || inner) : 'test failed';
  return 'FAIL ' + name + '\n' + detail + '\n';
}

function resolveEventSuite(data, fileToSuite) {
  if (!data) return null;
  if (typeof data.file === 'string' && data.file.length) {
    const byFile = fileToSuite.get(path.resolve(data.file));
    if (byFile) return byFile;
  }
  if (typeof data.name === 'string' && data.name.length) {
    const direct = fileToSuite.get(data.name);
    if (direct) return direct;
    const byNamePath = fileToSuite.get(path.resolve(data.name));
    if (byNamePath) return byNamePath;
  }
  return null;
}

function clearTestCache() {
  for (const key of Object.keys(require.cache)) {
    if (isUnderDir(key, ROOT_TESTS_DIR) || isUnderDir(key, JS_DIR)) {
      delete require.cache[key];
    }
  }
}

if (require.main === module && parentPort) {
  const { run } = require('node:test');

  parentPort.on('message', async msg => {
    const id = msg && msg.id;
    const requested = Array.isArray(msg && msg.suites) ? msg.suites : [];
    const results = Object.create(null);
    const files = [];
    const fileToSuite = new Map();
    const stateBySuite = new Map();

    for (const suite of requested) {
      const resolved = resolveNodeTestSuite(suite);
      if (!resolved) {
        results[String(suite)] = {
          ok: false,
          output: 'Invalid node:test suite path: ' + String(suite) + '\n',
        };
        continue;
      }
      if (!fileToSuite.has(resolved)) {
        fileToSuite.set(resolved, suite);
        files.push(resolved);
        stateBySuite.set(suite, { ok: true, lines: [] });
      } else {
        const primarySuite = fileToSuite.get(resolved);
        stateBySuite.set(suite, stateBySuite.get(primarySuite));
      }
    }

    if (!files.length) {
      parentPort.postMessage({ id, results });
      return;
    }

    process.exitCode = 0;
    let unattributedFailure = false;

    // node:test with isolation: 'none' waits for beforeExit to finalize the
    // root test plan; unref parentPort during the batch so the message listener
    // does not keep the event loop alive indefinitely.
    parentPort.unref();
    try {
      const stream = run({ files, isolation: 'none', concurrency: false });
      for await (const event of stream) {
        const data = event && event.data;
        const suite = resolveEventSuite(data, fileToSuite);
        if (event.type === 'test:fail') {
          if (suite && stateBySuite.has(suite)) {
            const state = stateBySuite.get(suite);
            state.ok = false;
            state.lines.push(formatTestFailure(data));
          } else {
            unattributedFailure = true;
          }
        } else if (event.type === 'test:stdout' || event.type === 'test:stderr') {
          if (suite && stateBySuite.has(suite) && data && data.message) {
            stateBySuite.get(suite).lines.push(String(data.message));
          }
        } else if (event.type === 'test:diagnostic') {
          if (suite && stateBySuite.has(suite) && data && data.message) {
            const text = String(data.message);
            stateBySuite.get(suite).lines.push(text.endsWith('\n') ? text : text + '\n');
          }
        }
      }
    } catch (err) {
      unattributedFailure = true;
      for (const state of stateBySuite.values()) {
        if (!state.ok) continue;
        state.lines.push(String(err && err.stack ? err.stack : err) + '\n');
      }
    } finally {
      parentPort.ref();
      clearTestCache();
    }

    const exitCode = process.exitCode || 0;
    process.exitCode = 0;

    if (!unattributedFailure && exitCode === 0) {
      for (const [suite, state] of stateBySuite.entries()) {
        results[suite] = { ok: state.ok, output: state.lines.join('') };
      }
    } else {
      // Leave passing suites unattributed when an unattributed failure or
      // non-zero exitCode occurred so the runner can re-run them individually.
      for (const [suite, state] of stateBySuite.entries()) {
        if (!state.ok) {
          results[suite] = { ok: false, output: state.lines.join('') };
        }
      }
    }

    parentPort.postMessage({ id, results });
  });
}

module.exports = { ROOT_TESTS_DIR, resolveNodeTestSuite };
