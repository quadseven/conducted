// Runs every automated suite in this repo with one command: `npm test`.
//
// Dependency-free, like the suites themselves, so a fresh clone can run the
// tests with nothing but the Node already on PATH. Each suite runs alone in
// its own worker thread because that is how they are written (top-level
// assertions that throw, and a game VM built per suite), and the run exits
// non-zero if any suite fails, so a broken overworld or battle loop fails the
// command the way a broken test is supposed to.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');

const ROOT = path.join(__dirname, '..');
const COPPER_WORKER = path.join(__dirname, 'copper-worker.js');
const COPPER_PREFIX = 'copper/tests/';
const ROOT_WORKER = path.join(__dirname, 'root-worker.js');
const ROOT_PREFIX = 'tests/';
const NON_SYNC_ROOT_PATTERN = /\b(?:node:test|worker_threads|async|Promise|setInterval|setImmediate)\b|process\.exit\b/;
const SET_TIMEOUT_PATTERN = /\bsetTimeout\b/g;
const DISALLOWED_SET_TIMEOUT_RECEIVERS = new Set(['global', 'globalThis', 'window', 'self', 'timers']);

// How long one suite may take before the run gives up on it and moves on.
const TIMEOUT_MS = 120000;

// Directories whose *.test.js files are suites. Everything in them runs headless.
const SUITE_DIRS = ['copper/tests', 'tests'];

// Suites that cannot join the headless run, each with the reason it is out, so
// that excluding them stays visible instead of quietly dropping coverage.
const NOT_HEADLESS = {
  'tests/menu-navigation.test.js': 'drives a real browser through Playwright, which this repo does not depend on',
  'tests/rival.test.js': 'instantiates the browser build in js/, which needs window and a DOM',
  'tests/rail-mart.test.js': 'drives the shop path inside Game.updateMenu, which the menu overlays replaced',
};

// Every suite in the repo, as repo-relative paths, in a stable order.
function discover() {
  const found = [];
  for (const dir of SUITE_DIRS) {
    for (const name of fs.readdirSync(path.join(ROOT, dir)).sort()) {
      if (name.endsWith('.test.js')) found.push(dir + '/' + name);
    }
  }
  return found;
}

// Run one suite on its own worker, collecting whatever it printed so a failure
// can show the assertion that broke. A worker rather than a child process: it
// isolates the suite just as well, it needs no command line assembled to do
// it, and a suite path can never be read as a Node option. Code scanning reads
// the command-line form as a command injection (CWE-78) either way.
function run(suite) {
  return new Promise(resolve => {
    const chunks = [];
    let failure = null;
    let timedOut = false;

    const worker = new Worker(path.join(ROOT, suite), { stdout: true, stderr: true });
    worker.stdout.on('data', chunk => chunks.push(chunk));
    worker.stderr.on('data', chunk => chunks.push(chunk));

    const timer = setTimeout(() => { timedOut = true; worker.terminate(); }, TIMEOUT_MS);
    worker.on('error', err => { failure = String(err.stack || err); });
    worker.on('exit', code => {
      clearTimeout(timer);
      const output = Buffer.concat(chunks).toString('utf8');
      const reason = timedOut ? 'timed out after ' + (TIMEOUT_MS / 1000) + 's' : failure;
      resolve({ ok: code === 0 && !reason, output: reason ? output + reason + '\n' : output });
    });
  });
}

function defaultConcurrency() {
  const raw = process.env.TEST_CONCURRENCY;
  if (typeof raw === 'string' && /^\s*\d+\s*$/.test(raw)) {
    const parsed = Number(raw.trim());
    if (Number.isSafeInteger(parsed) && parsed >= 1) return parsed;
  }
  return os.availableParallelism ? os.availableParallelism() : os.cpus().length;
}

function isCopperSuite(suite) {
  if (typeof suite !== 'string') return false;
  if (!suite.startsWith(COPPER_PREFIX) || !suite.endsWith('.test.js')) return false;
  if (suite.includes('..') || suite.includes('\\')) return false;
  return suite.indexOf('/', COPPER_PREFIX.length) === -1;
}

// Conservatively returns true if any `setTimeout` token in `source` could
// reference or invoke a real timer. Only local mock/stub object keys
// (`setTimeout: ...`), object method definitions (`setTimeout(...) {`), and
// non-global member reads (`clock.setTimeout`) are treated as safe.
function hasRealSetTimeout(source) {
  for (const match of source.matchAll(SET_TIMEOUT_PATTERN)) {
    const before = source.slice(0, match.index);
    const after = source.slice(match.index + match[0].length);

    if (/[{,]\s*$/.test(before) && (/^\s*:/.test(after) || /^\s*\([^(){}]*\)\s*\{/.test(after))) {
      continue;
    }

    const memberMatch = before.match(/([A-Za-z_$][\w$]*)\s*\.\s*$/);
    if (memberMatch && !DISALLOWED_SET_TIMEOUT_RECEIVERS.has(memberMatch[1]) && !/^\s*[.(]/.test(after)) {
      continue;
    }

    return true;
  }
  return false;
}

function isSyncRootSuite(suite) {
  if (typeof suite !== 'string') return false;
  if (!suite.startsWith(ROOT_PREFIX) || !suite.endsWith('.test.js')) return false;
  if (suite.includes('\0') || suite.includes('..') || suite.includes('\\')) return false;
  if (suite.indexOf('/', ROOT_PREFIX.length) !== -1) return false;
  try {
    const source = fs.readFileSync(path.join(ROOT, suite), 'utf8');
    return !NON_SYNC_ROOT_PATTERN.test(source) && !hasRealSetTimeout(source);
  } catch (_) {
    return false;
  }
}

// Lazily owns one persistent Worker for a pool slot.
// Reuses the worker across matching suites, discards and respawns it on
// failure/crash/exit/timeout, and terminates it on close().
function createPersistentSlot(workerScript, timeoutMs) {
  let w = null;
  let nextId = 0;

  function discard(target) {
    if (w === target) w = null;
    if (target) target.terminate().catch(() => {});
  }

  function runSuite(suite) {
    return new Promise(resolve => {
      if (!w) {
        w = new Worker(workerScript, { stdout: true, stderr: true });
      }
      const target = w;
      const id = ++nextId;
      const chunks = [];
      let failure = null;
      let timedOut = false;
      let settled = false;

      function onStdout(chunk) { chunks.push(chunk); }
      function onStderr(chunk) { chunks.push(chunk); }

      function cleanup() {
        clearTimeout(timer);
        target.off('message', onMessage);
        target.off('error', onError);
        target.off('exit', onExit);
        if (target.stdout) target.stdout.off('data', onStdout);
        if (target.stderr) target.stderr.off('data', onStderr);
      }

      function finish(outcome, shouldDiscard) {
        if (settled) return;
        settled = true;
        cleanup();
        if (shouldDiscard) discard(target);
        resolve(outcome);
      }

      function onMessage(msg) {
        if (!msg || msg.id !== id) return;
        const ok = Boolean(msg.ok);
        const output = String(msg.output || '');
        finish({ ok, output }, !ok);
      }

      function onError(err) {
        failure = String(err.stack || err);
        const output = Buffer.concat(chunks).toString('utf8');
        finish({ ok: false, output: output + failure + '\n' }, true);
      }

      function onExit(code) {
        const output = Buffer.concat(chunks).toString('utf8');
        let reason;
        if (timedOut) {
          reason = 'timed out after ' + (timeoutMs / 1000) + 's';
        } else if (failure) {
          reason = failure;
        } else if (code === 0) {
          // Unexpected protocol end: worker exited cleanly without posting a result message.
          reason = 'worker exited unexpectedly';
        } else {
          reason = 'worker exited with code ' + code;
        }
        finish({ ok: false, output: output + reason + '\n' }, true);
      }

      const timer = setTimeout(() => {
        timedOut = true;
        const output = Buffer.concat(chunks).toString('utf8');
        finish({ ok: false, output: output + 'timed out after ' + (timeoutMs / 1000) + 's\n' }, true);
      }, timeoutMs);

      target.on('message', onMessage);
      target.on('error', onError);
      target.on('exit', onExit);
      if (target.stdout) target.stdout.on('data', onStdout);
      if (target.stderr) target.stderr.on('data', onStderr);

      target.postMessage({ id, suite });
    });
  }

  async function close() {
    const target = w;
    w = null;
    if (target) await target.terminate().catch(() => {});
  }

  return { runSuite, close };
}

// Run a list of suites with a bounded pool of workers, returning { suite, outcome }
// entries in the exact input order so reporting stays deterministic.
async function runAll(suites, options = {}) {
  if (!suites.length) return [];
  const customRunSuite = options.runSuite || null;
  const requested = options.concurrency;
  const base = Number.isInteger(requested) && requested >= 1 ? requested : defaultConcurrency();
  const concurrency = Math.max(1, Math.min(suites.length, base || 1));
  const timeoutMs = Number.isInteger(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : TIMEOUT_MS;

  const results = new Array(suites.length);
  const slots = [];
  let next = 0;

  async function worker() {
    const copperSlot = customRunSuite ? null : createPersistentSlot(COPPER_WORKER, timeoutMs);
    const rootSlot = customRunSuite ? null : createPersistentSlot(ROOT_WORKER, timeoutMs);
    if (copperSlot) slots.push(copperSlot);
    if (rootSlot) slots.push(rootSlot);
    while (next < suites.length) {
      const index = next++;
      const suite = suites[index];
      let outcome;
      if (customRunSuite) {
        outcome = await customRunSuite(suite);
      } else if (isCopperSuite(suite)) {
        outcome = await copperSlot.runSuite(suite);
      } else if (isSyncRootSuite(suite)) {
        outcome = await rootSlot.runSuite(suite);
      } else {
        outcome = await run(suite);
      }
      results[index] = { suite, outcome };
    }
  }

  const workers = [];
  for (let i = 0; i < concurrency; i++) workers.push(worker());
  try {
    await Promise.all(workers);
  } finally {
    await Promise.all(slots.map(s => s.close()));
  }
  return results;
}

function report(suite, outcome) {
  if (outcome.ok) {
    console.log('  ok    ' + suite);
    return 0;
  }
  console.log('  FAIL  ' + suite);
  for (const line of outcome.output.trim().split('\n')) console.log('          ' + line);
  return 1;
}

function reportSkipped(suites) {
  if (!suites.length) return;
  console.log('\nNot run here (' + suites.length + ' suites, listed so the gap stays visible):');
  for (const suite of suites) console.log('  ' + suite + '\n      ' + NOT_HEADLESS[suite]);
}

async function main() {
  const filter = process.argv[2];
  const all = discover();
  const skipped = all.filter(s => NOT_HEADLESS[s]);
  const suites = all.filter(s => !NOT_HEADLESS[s] && (!filter || s.includes(filter)));
  if (!suites.length) {
    console.error('No suites matched' + (filter ? ' "' + filter + '"' : '') + '.');
    return 1;
  }

  console.log('Running ' + suites.length + ' suite' + (suites.length === 1 ? '' : 's') +
    ' headlessly on ' + process.version + '\n');

  const started = process.hrtime.bigint();
  const results = await runAll(suites);
  let failed = 0;
  for (const { suite, outcome } of results) failed += report(suite, outcome);
  const seconds = (Number(process.hrtime.bigint() - started) / 1e9).toFixed(1);

  console.log('\n' + (suites.length - failed) + ' passed, ' + failed + ' failed in ' + seconds + 's');
  reportSkipped(skipped);
  return failed ? 1 : 0;
}

module.exports = { discover, NOT_HEADLESS, SUITE_DIRS, isSyncRootSuite, run, runAll };

// Only the `npm test` entry point runs the suites; a test that requires this
// module gets the functions above and nothing else.
if (require.main === module) main().then(code => { process.exitCode = code; });