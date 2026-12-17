// Guards the harness that `npm test` runs the repo's suites with.
//
// The runner used to shell out to Node once per suite. CodeQL read the variable
// command line as a high-severity command injection, and the shape it flagged
// was a real foot-gun as well: a suite file whose name started with a Node flag
// would have been read as that flag. The suites now run as workers, so nothing
// in the runner builds a command line, and the checks below keep it that way.
//
// Run with: node tests/test-runner-integrity.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const RUNNER = path.join(__dirname, '..', 'tools', 'run-tests.js');
const COPPER_WORKER = path.join(__dirname, '..', 'tools', 'copper-worker.js');
const ROOT_WORKER = path.join(__dirname, '..', 'tools', 'root-worker.js');
const NODE_TEST_WORKER = path.join(__dirname, '..', 'tools', 'node-test-worker.js');
const COPPER_TESTS_DIR = path.join(__dirname, '..', 'copper', 'tests');
const ROOT_TESTS_DIR = __dirname;
const source = fs.readFileSync(RUNNER, 'utf8');
const workerSource = fs.readFileSync(COPPER_WORKER, 'utf8');
const rootWorkerSource = fs.readFileSync(ROOT_WORKER, 'utf8');
const nodeTestWorkerSource = fs.readFileSync(NODE_TEST_WORKER, 'utf8');
let tempSuiteSeq = 0;

// Creates unique temporary _tmp-runner-*.test.js files in copper/tests/ for
// runner/worker tests and guarantees cleanup even if assertions throw.
async function withTempCopperSuites(specs, fn) {
    const created = [];
    const suites = {};
    try {
        for (const [label, code] of Object.entries(specs)) {
            const name = '_tmp-runner-' + label + '-' + process.pid + '-' + Date.now() + '-' + (++tempSuiteSeq) + '.test.js';
            const file = path.join(COPPER_TESTS_DIR, name);
            created.push(file);
            fs.writeFileSync(file, code, 'utf8');
            suites[label] = 'copper/tests/' + name;
        }
        return await fn(suites);
    } finally {
        for (const file of created) {
            fs.rmSync(file, { force: true });
        }
    }
}

// Creates unique temporary _tmp-runner-*.test.js files in tests/ for root
// runner/worker tests and guarantees cleanup even if assertions throw.
async function withTempRootSuites(specs, fn) {
    const created = [];
    const suites = {};
    try {
        for (const [label, code] of Object.entries(specs)) {
            const name = '_tmp-runner-' + label + '-' + process.pid + '-' + Date.now() + '-' + (++tempSuiteSeq) + '.test.js';
            const file = path.join(ROOT_TESTS_DIR, name);
            created.push(file);
            fs.writeFileSync(file, code, 'utf8');
            suites[label] = 'tests/' + name;
        }
        return await fn(suites);
    } finally {
        for (const file of created) {
            fs.rmSync(file, { force: true });
        }
    }
}

// The runner must never assemble a command line, and it must stay importable
// without running anything. Both are checked before the runner is required
// below, so a regression fails here instead of launching the suites again.
function testNoCommandLines() {
    for (const forbidden of ['child_process', 'spawnSync', 'spawn(', 'execSync', 'execFile', 'exec(']) {
        assert.ok(!source.includes(forbidden), 'the runner must not shell out (' + forbidden + ')');
        assert.ok(!workerSource.includes(forbidden), 'the copper worker must not shell out (' + forbidden + ')');
        assert.ok(!rootWorkerSource.includes(forbidden), 'the root worker must not shell out (' + forbidden + ')');
        assert.ok(!nodeTestWorkerSource.includes(forbidden), 'the node:test worker must not shell out (' + forbidden + ')');
    }
    for (const forbiddenEval of ['eval:', 'eval(']) {
        assert.ok(!source.includes(forbiddenEval), 'the runner must stay static without ' + forbiddenEval);
        assert.ok(!workerSource.includes(forbiddenEval), 'the copper worker must stay static without ' + forbiddenEval);
        assert.ok(!rootWorkerSource.includes(forbiddenEval), 'the root worker must stay static without ' + forbiddenEval);
        assert.ok(!nodeTestWorkerSource.includes(forbiddenEval), 'the node:test worker must stay static without ' + forbiddenEval);
    }
    assert.ok(source.includes('require.main === module'),
        'the runner runs the suites only when it is the entry point, so this test can require it');
    assert.ok(workerSource.includes('require.main === module'),
        'the copper worker attaches parentPort listeners only when it is the entry point');
    assert.ok(rootWorkerSource.includes('require.main === module'),
        'the root worker attaches parentPort listeners only when it is the entry point');
    assert.ok(nodeTestWorkerSource.includes('require.main === module'),
        'the node:test worker attaches parentPort listeners only when it is the entry point');
}

testNoCommandLines();

const {
    discover,
    NOT_HEADLESS,
    SUITE_DIRS,
    isSyncRootSuite,
    isNodeTestSuite,
    supportsNodeTestNoneIsolation,
    buildSchedule,
    runNodeTestBatch,
    run,
    runAll,
} = require(RUNNER);
const { resolveCopperSuite } = require(COPPER_WORKER);
const { resolveRootSuite } = require(ROOT_WORKER);
const { resolveNodeTestSuite } = require(NODE_TEST_WORKER);

// Every suite the runner finds is a plain file in a suite directory. Nothing
// outside those directories is ever run, and no name can point elsewhere.
function testDiscovery() {
    const suites = discover();
    assert.ok(suites.length >= 20, 'the runner finds the suites in ' + SUITE_DIRS.join(' and '));
    assert.ok(suites.includes('copper/tests/smoke.test.js'), 'the smoke suite is wired into npm test');
    for (const suite of suites) {
        const dir = suite.slice(0, suite.lastIndexOf('/'));
        assert.ok(SUITE_DIRS.includes(dir), suite + ' comes from a suite directory');
        assert.ok(!suite.includes('..'), suite + ' is a plain name, not a path out of the tree');
        assert.ok(fs.statSync(path.join(__dirname, '..', suite)).isFile(), suite + ' is a file on disk');
    }
    assert.deepEqual(suites, suites.slice().sort(), 'suites run in a stable order, so a failure reads the same twice');
}

// A suite is only left out of the headless run with a stated reason, so the
// gap stays visible instead of quietly costing coverage. An empty NOT_HEADLESS
// map is allowed when every discovered suite runs headlessly.
function testSkippedSuitesAreExplained() {
    const discovered = discover();
    const skipped = discovered.filter(suite => NOT_HEADLESS[suite]);
    assert.ok(skipped.length < discovered.length, 'skipped suites, if any, must not hide the whole test suite');
    for (const [suite, reason] of Object.entries(NOT_HEADLESS)) {
        assert.ok(typeof reason === 'string' && reason.length > 20,
            suite + ' is skipped with a reason worth reading');
    }
}

// Running a suite still works, and a passing suite passes.
async function testRunningASuite() {
    await withTempCopperSuites(
        { pass: 'console.log("fixture-run-ok");\n' },
        async ({ pass }) => {
            const outcome = await run(pass);
            assert.equal(outcome.ok, true, 'a passing suite passes: ' + outcome.output);
            assert.match(outcome.output, /fixture-run-ok/, 'its output is captured, so a failure can show it');
        }
    );
}

// runAll runs suites concurrently up to the configured limit and never exceeds it.
async function testRunAllConcurrencyLimit() {
    const suites = ['s1', 's2', 's3', 's4', 's5', 's6'];
    let inFlight = 0;
    let maxInFlight = 0;

    const results = await runAll(suites, {
        concurrency: 2,
        runSuite: async suite => {
            inFlight++;
            if (inFlight > maxInFlight) maxInFlight = inFlight;
            await new Promise(resolve => setTimeout(resolve, 20));
            inFlight--;
            return { ok: true, output: suite + '\n' };
        },
    });

    assert.equal(results.length, suites.length, 'every suite produces a result');
    assert.equal(maxInFlight, 2, 'concurrency reaches the configured limit and never exceeds it');
    assert.equal(inFlight, 0, 'all in-flight suites finish before runAll resolves');
}

// runAll preserves exact input order even when earlier suites finish after later ones.
async function testRunAllPreservesOrder() {
    const suites = ['slow-first', 'fast-second', 'medium-third', 'fastest-fourth'];
    const delays = { 'slow-first': 45, 'fast-second': 15, 'medium-third': 30, 'fastest-fourth': 5 };
    const completionOrder = [];

    const results = await runAll(suites, {
        concurrency: 4,
        runSuite: async suite => {
            await new Promise(resolve => setTimeout(resolve, delays[suite]));
            completionOrder.push(suite);
            return { ok: true, output: 'done:' + suite + '\n' };
        },
    });

    assert.notDeepEqual(completionOrder, suites, 'later suites actually finish before earlier ones');
    assert.deepEqual(results.map(r => r.suite), suites, 'returned results stay in exact input order');
    assert.deepEqual(
        results.map(r => r.outcome.output),
        suites.map(s => 'done:' + s + '\n'),
        'each outcome stays paired with its own suite'
    );
}

// Failing suite outcomes are preserved accurately alongside passing suites.
async function testRunAllPreservesFailures() {
    const suites = ['pass-1', 'fail-2', 'pass-3', 'fail-4'];
    const results = await runAll(suites, {
        concurrency: 2,
        runSuite: async suite => {
            const ok = !suite.startsWith('fail-');
            return { ok, output: (ok ? 'passed ' : 'assertion failed in ') + suite + '\n' };
        },
    });

    assert.deepEqual(
        results.map(r => ({ suite: r.suite, ok: r.outcome.ok })),
        [
            { suite: 'pass-1', ok: true },
            { suite: 'fail-2', ok: false },
            { suite: 'pass-3', ok: true },
            { suite: 'fail-4', ok: false },
        ],
        'passing and failing outcomes are preserved accurately in input order'
    );
    assert.match(results[1].outcome.output, /assertion failed in fail-2/);
    assert.match(results[3].outcome.output, /assertion failed in fail-4/);
}

// TEST_CONCURRENCY overrides concurrency when valid and falls back to default when invalid.
async function testRunAllEnvConcurrency() {
    const prev = process.env.TEST_CONCURRENCY;
    try {
        process.env.TEST_CONCURRENCY = '1';
        let inFlight = 0;
        let maxInFlight = 0;
        await runAll(['a', 'b', 'c'], {
            runSuite: async suite => {
                inFlight++;
                if (inFlight > maxInFlight) maxInFlight = inFlight;
                await new Promise(resolve => setTimeout(resolve, 10));
                inFlight--;
                return { ok: true, output: suite };
            },
        });
        assert.equal(maxInFlight, 1, 'TEST_CONCURRENCY=1 runs suites one at a time');

        for (const invalid of ['0', '-2', 'abc', '2.5', '']) {
            process.env.TEST_CONCURRENCY = invalid;
            const res = await runAll(['x', 'y'], {
                runSuite: async suite => ({ ok: true, output: suite }),
            });
            assert.deepEqual(res.map(r => r.suite), ['x', 'y'],
                'invalid TEST_CONCURRENCY (' + JSON.stringify(invalid) + ') falls back safely');
        }
    } finally {
        if (prev === undefined) delete process.env.TEST_CONCURRENCY;
        else process.env.TEST_CONCURRENCY = prev;
    }
}

// tools/copper-worker.js strictly rejects invalid or path-traversal suite names.
async function testCopperWorkerRejectsInvalidPaths() {
    const invalidPaths = [
        '',
        '../package.json',
        'copper/tests/../../package.json',
        'tests/test-runner-integrity.test.js',
        'copper/tests/harness.js',
        'copper/tests/sub/nested.test.js',
        'copper/tests\\smoke.test.js',
        '/etc/passwd',
        'smoke.test.js\0.txt',
    ];

    for (const bad of invalidPaths) {
        assert.equal(resolveCopperSuite(bad), null, 'resolveCopperSuite rejects ' + JSON.stringify(bad));
    }
    assert.ok(
        resolveCopperSuite('copper/tests/smoke.test.js').endsWith(path.join('copper', 'tests', 'smoke.test.js')),
        'resolveCopperSuite accepts repo-relative copper/tests/*.test.js'
    );
    assert.ok(
        resolveCopperSuite('smoke.test.js').endsWith(path.join('copper', 'tests', 'smoke.test.js')),
        'resolveCopperSuite accepts basename *.test.js'
    );

    const w = new Worker(COPPER_WORKER, { stdout: true, stderr: true });
    try {
        let nextId = 0;
        const send = suite => new Promise((resolve, reject) => {
            const id = ++nextId;
            const onMsg = msg => {
                if (!msg || msg.id !== id) return;
                w.off('message', onMsg);
                w.off('error', onErr);
                resolve(msg);
            };
            const onErr = err => {
                w.off('message', onMsg);
                w.off('error', onErr);
                reject(err);
            };
            w.on('message', onMsg);
            w.on('error', onErr);
            w.postMessage({ id, suite });
        });

        for (const bad of invalidPaths) {
            const res = await send(bad);
            assert.equal(res.ok, false, 'worker rejects invalid suite ' + JSON.stringify(bad));
            assert.match(res.output, /Invalid copper suite path/, 'worker explains invalid suite rejection');
        }

        await withTempCopperSuites(
            { valid: 'console.log("fixture-worker-valid");\n' },
            async ({ valid: validSuite }) => {
                const valid = await send(validSuite);
                assert.equal(valid.ok, true, 'worker still runs a valid suite after rejecting invalid paths: ' + valid.output);
                assert.ok(valid.output.trim().length > 0, 'valid suite output is captured');
                assert.match(valid.output, /fixture-worker-valid/, 'valid suite stdout marker is captured');
            }
        );
    } finally {
        await w.terminate();
    }
}

// Running multiple copper/tests/*.test.js suites via runAll preserves exact order and output.
async function testRunAllPersistentCopperOrderAndOutput() {
    await withTempCopperSuites(
        {
            first: 'console.log("fixture-order-first");\n',
            second: 'console.log("fixture-order-second");\n',
        },
        async ({ first, second }) => {
            const copperSuites = [first, second];
            const results = await runAll(copperSuites, { concurrency: 1 });
            assert.deepEqual(
                results.map(r => r.suite),
                copperSuites,
                'persistent Copper worker preserves exact input order'
            );
            for (const { suite, outcome } of results) {
                assert.equal(outcome.ok, true, suite + ' passes on persistent worker: ' + outcome.output);
                assert.ok(outcome.output.trim().length > 0, suite + ' captures non-empty output');
            }
            assert.match(results[0].outcome.output, /fixture-order-first/, 'first suite captures its own output');
            assert.match(results[1].outcome.output, /fixture-order-second/, 'second suite captures its own output');
            assert.notEqual(results[0].outcome.output, results[1].outcome.output, 'each suite keeps its own captured output');
        }
    );
}

// Persistent Copper workers recover cleanly if a suite throws or calls process.exit(0/1).
async function testRunAllPersistentCopperRecovery() {
    await withTempCopperSuites(
        {
            throwSuite: 'console.log("before throw"); throw new Error("intentional boom");\n',
            exitSuite: 'console.log("before exit"); process.exit(1);\n',
            exitZeroSuite: 'console.log("before exit 0"); process.exit(0);\n',
            okSuite: 'console.log("recovered ok");\n',
        },
        async ({ throwSuite, exitSuite, exitZeroSuite, okSuite }) => {
            const suites = [
                throwSuite,
                okSuite,
                exitSuite,
                okSuite,
                exitZeroSuite,
                okSuite,
            ];
            const results = await runAll(suites, { concurrency: 1 });
            assert.deepEqual(results.map(r => r.suite), suites, 'recovery run preserves exact suite order');

            assert.equal(results[0].outcome.ok, false, 'throwing suite reports failure');
            assert.match(results[0].outcome.output, /before throw/, 'stdout before throw is captured');
            assert.match(results[0].outcome.output, /intentional boom/, 'thrown error message is captured');

            assert.equal(results[1].outcome.ok, true, 'suite after throwing suite passes: ' + results[1].outcome.output);
            assert.match(results[1].outcome.output, /recovered ok/, 'recovered worker captures next suite output');

            assert.equal(results[2].outcome.ok, false, 'process.exit(1) suite reports failure');
            assert.match(results[2].outcome.output, /before exit/, 'stdout before process.exit(1) is captured');

            assert.equal(results[3].outcome.ok, true, 'suite after process.exit(1) passes on respawned worker: ' + results[3].outcome.output);
            assert.match(results[3].outcome.output, /recovered ok/, 'respawned worker captures next suite output');

            assert.equal(results[4].outcome.ok, false, 'process.exit(0) without protocol message reports failure');
            assert.match(results[4].outcome.output, /before exit 0/, 'stdout before process.exit(0) is captured');
            assert.match(results[4].outcome.output, /worker exited unexpectedly/, 'process.exit(0) reports unexpected worker exit');

            assert.equal(results[5].outcome.ok, true, 'suite after process.exit(0) passes on respawned worker: ' + results[5].outcome.output);
            assert.match(results[5].outcome.output, /recovered ok/, 'respawned worker captures next suite output after process.exit(0)');
        }
    );
}

// tools/root-worker.js strictly rejects invalid paths and isolates globals + require.cache.
async function testRootWorkerRejectsInvalidPathsAndIsolatesState() {
    const invalidPaths = [
        '',
        '../package.json',
        'tests/../../package.json',
        'copper/tests/smoke.test.js',
        'tests/helper.js',
        'tests/sub/nested.test.js',
        'tests\\core-integrity.test.js',
        '/etc/passwd',
        'core-integrity.test.js\0.txt',
    ];

    for (const bad of invalidPaths) {
        assert.equal(resolveRootSuite(bad), null, 'resolveRootSuite rejects ' + JSON.stringify(bad));
    }
    assert.ok(
        resolveRootSuite('tests/core-integrity.test.js').endsWith(path.join('tests', 'core-integrity.test.js')),
        'resolveRootSuite accepts repo-relative tests/*.test.js'
    );
    assert.ok(
        resolveRootSuite('core-integrity.test.js').endsWith(path.join('tests', 'core-integrity.test.js')),
        'resolveRootSuite accepts basename *.test.js'
    );

    const w = new Worker(ROOT_WORKER, { stdout: true, stderr: true });
    try {
        let nextId = 0;
        const send = suite => new Promise((resolve, reject) => {
            const id = ++nextId;
            const onMsg = msg => {
                if (!msg || msg.id !== id) return;
                w.off('message', onMsg);
                w.off('error', onErr);
                resolve(msg);
            };
            const onErr = err => {
                w.off('message', onMsg);
                w.off('error', onErr);
                reject(err);
            };
            w.on('message', onMsg);
            w.on('error', onErr);
            w.postMessage({ id, suite });
        });

        for (const bad of invalidPaths) {
            const res = await send(bad);
            assert.equal(res.ok, false, 'root worker rejects invalid suite ' + JSON.stringify(bad));
            assert.match(res.output, /Invalid root suite path/, 'root worker explains invalid suite rejection');
        }

        await withTempRootSuites(
            {
                mutate: [
                    'global.__tmpRootIsolationMarker = "leaked";',
                    'const constants = require("../js/constants.js");',
                    'constants.__tmpRootCacheMarker = "cached-leak";',
                    'console.log("root-worker-mutated");',
                ].join('\n') + '\n',
                verify: [
                    'const assert = require("node:assert/strict");',
                    'assert.equal(global.__tmpRootIsolationMarker, undefined, "global mutations are cleared between suites");',
                    'const constants = require("../js/constants.js");',
                    'assert.equal(constants.__tmpRootCacheMarker, undefined, "js/ require.cache entries are cleared between suites");',
                    'console.log("root-worker-isolated");',
                ].join('\n') + '\n',
            },
            async ({ mutate, verify }) => {
                const first = await send(mutate);
                assert.equal(first.ok, true, 'root worker runs valid suite after invalid paths: ' + first.output);
                assert.match(first.output, /root-worker-mutated/, 'first root suite stdout is captured');

                const second = await send(verify);
                assert.equal(second.ok, true, 'consecutive root suite sees clean globals and require.cache: ' + second.output);
                assert.match(second.output, /root-worker-isolated/, 'second root suite stdout is captured');
            }
        );
    } finally {
        await w.terminate();
    }
}

// Running synchronous tests/*.test.js suites via runAll preserves order/output and classifies non-sync suites safely.
async function testRunAllPersistentRootOrderAndOutput() {
    assert.equal(isSyncRootSuite('tests/core-integrity.test.js'), true, 'synchronous root suite uses persistent root slot');
    for (const mockTimerSuite of [
        'tests/a11y-announcer.test.js',
        'tests/input-guard.test.js',
        'tests/runaway-a11y-controls.test.js',
        'tests/runaway-motion-safety.test.js',
        'tests/traindex-page.test.js',
    ]) {
        assert.equal(isSyncRootSuite(mockTimerSuite), true, mockTimerSuite + ' uses only local mock setTimeout stubs and pools on persistent root slot');
    }
    assert.equal(isSyncRootSuite('tests/dispatch-logic.test.js'), false, 'node:test suite stays on one-shot run()');
    assert.equal(isSyncRootSuite('tests/test-runner-integrity.test.js'), false, 'worker_threads suite stays on one-shot run()');
    assert.equal(isSyncRootSuite('tests/whiteout-defeat.test.js'), false, 'Promise suite stays on one-shot run()');
    assert.equal(isSyncRootSuite('copper/tests/smoke.test.js'), false, 'copper suite is not classified as root suite');
    assert.equal(isSyncRootSuite('tests/../package.json'), false, 'traversal path is rejected by isSyncRootSuite');

    await withTempRootSuites(
        {
            mockProp: 'const env = { setTimeout: () => 0 };\n',
            mockMethod: 'const env = { setTimeout() { return 0; } };\n',
            mockMember: 'const clock = { setTimeout: () => 0 }; const env = { setTimeout: clock.setTimeout };\n',
            directCall: 'setTimeout(() => {}, 0);\n',
            globalCall: 'global.setTimeout(() => {}, 0);\n',
            globalThisCall: 'globalThis.setTimeout(() => {}, 0);\n',
            windowCall: 'window.setTimeout(() => {}, 0);\n',
            selfCall: 'self.setTimeout(() => {}, 0);\n',
            timersCall: 'timers.setTimeout(() => {}, 0);\n',
            shorthand: 'const env = { setTimeout };\n',
            bareRef: 'const fn = setTimeout;\n',
            dotCall: 'setTimeout.call(null, () => {}, 0);\n',
            mixedMockAndReal: 'const env = { setTimeout: () => 0 }; setTimeout(() => {}, 0);\n',
        },
        async fixtures => {
            assert.equal(isSyncRootSuite(fixtures.mockProp), true, 'object property key setTimeout stub is pooled');
            assert.equal(isSyncRootSuite(fixtures.mockMethod), true, 'object method setTimeout stub is pooled');
            assert.equal(isSyncRootSuite(fixtures.mockMember), true, 'non-global member read clock.setTimeout is pooled');
            assert.equal(isSyncRootSuite(fixtures.directCall), false, 'direct setTimeout(...) call stays one-shot');
            assert.equal(isSyncRootSuite(fixtures.globalCall), false, 'global.setTimeout(...) stays one-shot');
            assert.equal(isSyncRootSuite(fixtures.globalThisCall), false, 'globalThis.setTimeout(...) stays one-shot');
            assert.equal(isSyncRootSuite(fixtures.windowCall), false, 'window.setTimeout(...) stays one-shot');
            assert.equal(isSyncRootSuite(fixtures.selfCall), false, 'self.setTimeout(...) stays one-shot');
            assert.equal(isSyncRootSuite(fixtures.timersCall), false, 'timers.setTimeout(...) stays one-shot');
            assert.equal(isSyncRootSuite(fixtures.shorthand), false, 'shorthand { setTimeout } stays one-shot');
            assert.equal(isSyncRootSuite(fixtures.bareRef), false, 'bare setTimeout reference stays one-shot');
            assert.equal(isSyncRootSuite(fixtures.dotCall), false, 'setTimeout.call(...) stays one-shot');
            assert.equal(isSyncRootSuite(fixtures.mixedMockAndReal), false, 'mixed mock stub + real setTimeout stays one-shot');
        }
    );

    await withTempRootSuites(
        {
            first: 'console.log("root-order-first");\n',
            second: 'console.log("root-order-second");\n',
        },
        async ({ first, second }) => {
            const rootSuites = [first, second];
            const results = await runAll(rootSuites, { concurrency: 1 });
            assert.deepEqual(
                results.map(r => r.suite),
                rootSuites,
                'persistent root worker preserves exact input order'
            );
            for (const { suite, outcome } of results) {
                assert.equal(outcome.ok, true, suite + ' passes on persistent root worker: ' + outcome.output);
            }
            assert.match(results[0].outcome.output, /root-order-first/, 'first root suite captures its own output');
            assert.match(results[1].outcome.output, /root-order-second/, 'second root suite captures its own output');
            assert.notEqual(results[0].outcome.output, results[1].outcome.output, 'each root suite keeps its own captured output');
        }
    );
}

// Persistent root workers recover cleanly if a suite throws or exits dynamically (code 1 or 0).
async function testRunAllPersistentRootRecovery() {
    await withTempRootSuites(
        {
            throwSuite: 'console.log("root before throw"); throw new Error("root intentional boom");\n',
            exitSuite: 'console.log("root before exit 1"); process["exit"](1);\n',
            exitZeroSuite: 'console.log("root before exit 0"); process["exit"](0);\n',
            okSuite: 'console.log("root recovered ok");\n',
        },
        async ({ throwSuite, exitSuite, exitZeroSuite, okSuite }) => {
            assert.equal(isSyncRootSuite(exitSuite), true, 'dynamic exit fixture routes through persistent root slot');
            assert.equal(isSyncRootSuite(exitZeroSuite), true, 'dynamic exit(0) fixture routes through persistent root slot');

            const suites = [
                throwSuite,
                okSuite,
                exitSuite,
                okSuite,
                exitZeroSuite,
                okSuite,
            ];
            const results = await runAll(suites, { concurrency: 1 });
            assert.deepEqual(results.map(r => r.suite), suites, 'root recovery run preserves exact suite order');

            assert.equal(results[0].outcome.ok, false, 'throwing root suite reports failure');
            assert.match(results[0].outcome.output, /root before throw/, 'stdout before throw is captured');
            assert.match(results[0].outcome.output, /root intentional boom/, 'thrown error message is captured');

            assert.equal(results[1].outcome.ok, true, 'root suite after throw passes: ' + results[1].outcome.output);
            assert.match(results[1].outcome.output, /root recovered ok/, 'recovered root worker captures next suite output');

            assert.equal(results[2].outcome.ok, false, 'exit(1) root suite reports failure');
            assert.match(results[2].outcome.output, /root before exit 1/, 'stdout before exit(1) is captured');

            assert.equal(results[3].outcome.ok, true, 'root suite after exit(1) passes on respawned worker: ' + results[3].outcome.output);
            assert.match(results[3].outcome.output, /root recovered ok/, 'respawned root worker captures next suite output');

            assert.equal(results[4].outcome.ok, false, 'exit(0) without protocol message reports failure');
            assert.match(results[4].outcome.output, /root before exit 0/, 'stdout before exit(0) is captured');
            assert.match(results[4].outcome.output, /worker exited unexpectedly/, 'exit(0) reports unexpected worker exit');

            assert.equal(results[5].outcome.ok, true, 'root suite after exit(0) passes on respawned worker: ' + results[5].outcome.output);
            assert.match(results[5].outcome.output, /root recovered ok/, 'respawned root worker captures next suite output after exit(0)');
        }
    );
}

// supportsNodeTestNoneIsolation gates batching to Node >= 20.18.0 or >= 22.8.0.
function testNodeTestVersionGateAndClassification() {
    assert.equal(supportsNodeTestNoneIsolation('18.20.4'), false, 'Node 18 falls back to one-shot run()');
    assert.equal(supportsNodeTestNoneIsolation('20.17.9'), false, 'Node 20.17 falls back to one-shot run()');
    assert.equal(supportsNodeTestNoneIsolation('20.18.0'), true, 'Node 20.18.0 supports isolation: none');
    assert.equal(supportsNodeTestNoneIsolation('21.7.3'), false, 'Node 21 falls back to one-shot run()');
    assert.equal(supportsNodeTestNoneIsolation('22.7.0'), false, 'Node 22.7 falls back to one-shot run()');
    assert.equal(supportsNodeTestNoneIsolation('22.8.0'), true, 'Node 22.8.0 supports isolation: none');
    assert.equal(supportsNodeTestNoneIsolation('22.23.5'), true, 'Node 22.23.5 supports isolation: none');
    assert.equal(supportsNodeTestNoneIsolation('24.0.0'), true, 'Node 24 supports isolation: none');
    assert.equal(supportsNodeTestNoneIsolation(''), false, 'empty version string returns false');

    assert.equal(isNodeTestSuite('tests/dispatch-logic.test.js'), true, 'node:test suite is eligible for batching');
    assert.equal(isNodeTestSuite('tests/dispatch-sound.test.js'), true, 'dispatch-sound node:test suite is eligible for batching');
    assert.equal(isNodeTestSuite('tests/test-runner-integrity.test.js'), false, 'worker_threads/process.exit suite stays isolated');
    assert.equal(isNodeTestSuite('tests/core-integrity.test.js'), false, 'sync root suite is not a node:test suite');
    assert.equal(isNodeTestSuite('tests/whiteout-defeat.test.js'), false, 'Promise suite without node:test stays isolated');
    assert.equal(isNodeTestSuite('copper/tests/smoke.test.js'), false, 'copper suite is not a node:test suite');
    assert.equal(isNodeTestSuite('tests/../package.json'), false, 'traversal path is rejected by isNodeTestSuite');
}

// tools/node-test-worker.js rejects invalid paths and isolates failures per suite.
async function testNodeTestWorkerPathValidationAndAttribution() {
    const invalidPaths = [
        '',
        '../package.json',
        'tests/../../package.json',
        'copper/tests/smoke.test.js',
        'tests/helper.js',
        'tests/sub/nested.test.js',
        'tests\\dispatch-logic.test.js',
        '/etc/passwd',
        'dispatch-logic.test.js\0.txt',
    ];

    for (const bad of invalidPaths) {
        assert.equal(resolveNodeTestSuite(bad), null, 'resolveNodeTestSuite rejects ' + JSON.stringify(bad));
    }
    assert.ok(
        resolveNodeTestSuite('tests/dispatch-logic.test.js').endsWith(path.join('tests', 'dispatch-logic.test.js')),
        'resolveNodeTestSuite accepts repo-relative tests/*.test.js'
    );
    assert.ok(
        resolveNodeTestSuite('dispatch-logic.test.js').endsWith(path.join('tests', 'dispatch-logic.test.js')),
        'resolveNodeTestSuite accepts basename *.test.js'
    );

    const w = new Worker(NODE_TEST_WORKER, { stdout: true, stderr: true });
    try {
        let nextId = 0;
        const sendBatch = suites => new Promise((resolve, reject) => {
            const id = ++nextId;
            const onMsg = msg => {
                if (!msg || msg.id !== id) return;
                w.off('message', onMsg);
                w.off('error', onErr);
                resolve(msg);
            };
            const onErr = err => {
                w.off('message', onMsg);
                w.off('error', onErr);
                reject(err);
            };
            w.on('message', onMsg);
            w.on('error', onErr);
            w.postMessage({ id, suites });
        });

        const invalidRes = await sendBatch(invalidPaths);
        for (const bad of invalidPaths) {
            const entry = invalidRes.results[String(bad)];
            assert.ok(entry, 'worker reports result for invalid path ' + JSON.stringify(bad));
            assert.equal(entry.ok, false, 'worker rejects invalid path ' + JSON.stringify(bad));
            assert.match(entry.output, /Invalid node:test suite path/, 'worker explains invalid path rejection');
        }

        if (supportsNodeTestNoneIsolation()) {
            await withTempRootSuites(
                {
                    ntPassA: [
                        'const test = require("node:test");',
                        'const assert = require("node:assert/strict");',
                        'test("pass A", () => { assert.equal(1 + 1, 2); });',
                    ].join('\n') + '\n',
                    ntFail: [
                        'const test = require("node:test");',
                        'const assert = require("node:assert/strict");',
                        'test("failing assertion", t => {',
                        '  t.diagnostic("diag-from-failing-suite");',
                        '  assert.equal(1, 2, "intentional-batch-mismatch");',
                        '});',
                    ].join('\n') + '\n',
                    ntPassB: [
                        'const test = require("node:test");',
                        'const assert = require("node:assert/strict");',
                        'test("pass B", () => { assert.equal(2 + 2, 4); });',
                    ].join('\n') + '\n',
                },
                async ({ ntPassA, ntFail, ntPassB }) => {
                    const batchRes = await sendBatch([ntPassA, ntFail, ntPassB]);
                    assert.equal(batchRes.results[ntPassA].ok, true, 'healthy sibling A passes in batch');
                    assert.equal(batchRes.results[ntPassB].ok, true, 'healthy sibling B passes in batch');
                    assert.equal(batchRes.results[ntFail].ok, false, 'failing suite reports failure in batch');
                    assert.match(batchRes.results[ntFail].output, /intentional-batch-mismatch/, 'failure message attributed to failing suite');
                    assert.match(batchRes.results[ntFail].output, /diag-from-failing-suite/, 'diagnostic attributed to failing suite');
                    assert.doesNotMatch(batchRes.results[ntPassA].output, /intentional-batch-mismatch/, 'passing sibling A does not receive failure output');
                    assert.doesNotMatch(batchRes.results[ntPassB].output, /intentional-batch-mismatch/, 'passing sibling B does not receive failure output');
                }
            );

            const aliasLogFile = path.join(ROOT_TESTS_DIR, '_tmp-alias-count-' + process.pid + '-' + Date.now() + '.log');
            try {
                await withTempRootSuites(
                    {
                        ntAlias: [
                            'const fs = require("node:fs");',
                            'const test = require("node:test");',
                            'const assert = require("node:assert/strict");',
                            'test("aliased suite", t => {',
                            '  fs.appendFileSync(' + JSON.stringify(aliasLogFile) + ', "ran\\n");',
                            '  t.diagnostic("diag-from-aliased-suite");',
                            '  assert.equal(2 * 3, 6);',
                            '});',
                        ].join('\n') + '\n',
                    },
                    async ({ ntAlias }) => {
                        const basenameAlias = ntAlias.slice('tests/'.length);
                        const aliasRes = await sendBatch([ntAlias, basenameAlias]);
                        assert.ok(aliasRes.results[ntAlias], 'primary alias key is present in batch results');
                        assert.ok(aliasRes.results[basenameAlias], 'duplicate alias key is present in batch results');
                        assert.equal(aliasRes.results[ntAlias].ok, true, 'primary alias passes');
                        assert.equal(aliasRes.results[basenameAlias].ok, true, 'duplicate alias passes');
                        assert.match(aliasRes.results[ntAlias].output, /diag-from-aliased-suite/, 'primary alias captures diagnostic output');
                        assert.match(aliasRes.results[basenameAlias].output, /diag-from-aliased-suite/, 'duplicate alias shares diagnostic output');
                        const runs = fs.readFileSync(aliasLogFile, 'utf8').trim().split('\n');
                        assert.equal(runs.length, 1, 'aliased suite paths execute the test file only once');
                    }
                );
            } finally {
                fs.rmSync(aliasLogFile, { force: true });
            }
        }
    } finally {
        await w.terminate();
    }
}

// Batched node:test worker crashes and timeouts fall back to individual one-shot run().
async function testNodeTestBatchCrashAndTimeoutFallback() {
    await withTempRootSuites(
        {
            ntOk: [
                'const test = require("node:test");',
                'const assert = require("node:assert/strict");',
                'test("healthy suite", () => { assert.equal(3 * 3, 9); });',
            ].join('\n') + '\n',
            ntCrash: [
                'const test = require("node:test");',
                'test("crashes worker", () => { console.log("before-batch-crash"); process["exit"](1); });',
            ].join('\n') + '\n',
            ntHang: [
                'const test = require("node:test");',
                'test("hangs worker", () => new Promise(() => { setTimeout(() => {}, 60000); }));',
            ].join('\n') + '\n',
        },
        async ({ ntOk, ntCrash, ntHang }) => {
            assert.equal(isNodeTestSuite(ntOk), true, 'healthy fixture classifies as batchable node:test suite');
            assert.equal(isNodeTestSuite(ntCrash), true, 'dynamic exit fixture enters batch path to exercise crash fallback');
            assert.equal(isNodeTestSuite(ntHang), true, 'hanging fixture enters batch path to exercise timeout fallback');

            const fallbackCalls = [];
            const [crashResults, timeoutOutcomes] = await Promise.all([
                runAll([ntOk, ntCrash], { concurrency: 1 }),
                runNodeTestBatch([ntOk, ntHang], 250, async (suite, tMs) => {
                    fallbackCalls.push({ suite, tMs });
                    if (suite === ntHang) {
                        return { ok: false, output: 'timed out after ' + (tMs / 1000) + 's\n' };
                    }
                    return { ok: true, output: 'fallback-ok:' + suite + '\n' };
                }),
            ]);

            assert.deepEqual(crashResults.map(r => r.suite), [ntOk, ntCrash], 'crash fallback preserves input order');
            assert.equal(crashResults[0].outcome.ok, true, 'healthy suite passes after batch crash fallback: ' + crashResults[0].outcome.output);
            assert.equal(crashResults[1].outcome.ok, false, 'crashing suite fails after batch crash fallback');
            assert.match(crashResults[1].outcome.output, /before-batch-crash/, 'crashing suite output is preserved on fallback');

            assert.deepEqual(
                fallbackCalls,
                [{ suite: ntOk, tMs: 250 }, { suite: ntHang, tMs: 250 }],
                'timeout terminates batch worker and falls back per suite with timeoutMs'
            );
            assert.equal(timeoutOutcomes.get(ntOk).ok, true, 'healthy suite passes on timeout fallback');
            assert.equal(timeoutOutcomes.get(ntHang).ok, false, 'hanging suite fails on timeout fallback');
            assert.match(timeoutOutcomes.get(ntHang).output, /timed out/, 'hanging suite reports timeout on fallback');
        }
    );
}

// LPT scheduling dispatches isolated suites and the node:test batch before pooled
// suites while preserving exact input order, including duplicate suite entries.
async function testRunAllLptSchedulingAndInputOrder() {
    const sample = [
        'copper/tests/smoke.test.js',
        'tests/core-integrity.test.js',
        'tests/dispatch-logic.test.js',
        'tests/whiteout-defeat.test.js',
        'tests/dispatch-sound.test.js',
        'tests/dispatch-logic.test.js',
        'copper/tests/smoke.test.js',
    ];
    const lptJobs = buildSchedule(sample, { supportsNoneIsolation: true });
    assert.deepEqual(
        lptJobs.map(j => j.kind),
        ['isolated', 'node-test-batch', 'copper', 'copper', 'root'],
        'buildSchedule places isolated suites and node:test batch before pooled copper/root suites'
    );
    assert.equal(lptJobs[0].index, 3, 'isolated suite retains its original input index');
    assert.deepEqual(
        lptJobs[1].items,
        [
            { suite: 'tests/dispatch-logic.test.js', index: 2 },
            { suite: 'tests/dispatch-sound.test.js', index: 4 },
            { suite: 'tests/dispatch-logic.test.js', index: 5 },
        ],
        'node:test batch retains exact original input indices including duplicates'
    );

    const legacyJobs = buildSchedule(sample, { supportsNoneIsolation: false });
    assert.equal(
        legacyJobs.some(j => j.kind === 'node-test-batch'),
        false,
        'unsupported Node versions fall back to one-shot isolated jobs instead of batching'
    );

    const customJobs = buildSchedule(sample, { runSuite: async () => ({ ok: true, output: '' }) });
    assert.deepEqual(
        customJobs.map(j => ({ kind: j.kind, suite: j.suite, index: j.index })),
        sample.map((suite, index) => ({ kind: 'custom', suite, index })),
        'custom runSuite bypasses batching and category reordering'
    );

    const logFile = path.join(ROOT_TESTS_DIR, '_tmp-lpt-order-' + process.pid + '-' + Date.now() + '.log');
    const appendLine = label =>
        'require("node:fs").appendFileSync(' + JSON.stringify(logFile) + ', ' + JSON.stringify(label + '\n') + ');';
    try {
        await withTempCopperSuites(
            { copperLight: appendLine('copper') + ' console.log("copper-ok");\n' },
            async ({ copperLight }) => {
                await withTempRootSuites(
                    {
                        ntFirst: [
                            'const test = require("node:test");',
                            'test("nt1", () => {',
                            '  ' + appendLine('nt-first'),
                            '});',
                        ].join('\n') + '\n',
                        ntSecond: [
                            'const test = require("node:test");',
                            'test("nt2", () => {',
                            '  ' + appendLine('nt-second'),
                            '});',
                        ].join('\n') + '\n',
                    },
                    async ({ ntFirst, ntSecond }) => {
                        const input = [copperLight, ntFirst, ntSecond, ntFirst, copperLight];
                        const results = await runAll(input, { concurrency: 1 });
                        assert.deepEqual(
                            results.map(r => r.suite),
                            input,
                            'runAll returns exact input order including duplicate suites under LPT scheduling'
                        );
                        for (const { suite, outcome } of results) {
                            assert.equal(outcome.ok, true, suite + ' passes under LPT scheduling: ' + outcome.output);
                        }

                        const executed = fs.readFileSync(logFile, 'utf8').trim().split('\n');
                        const ntFirstPos = executed.indexOf('nt-first');
                        const ntSecondPos = executed.indexOf('nt-second');
                        const copperPos = executed.indexOf('copper');
                        assert.ok(ntFirstPos !== -1 && ntFirstPos < copperPos,
                            'batched node:test suite dispatches before pooled copper suite: ' + executed.join(', '));
                        assert.ok(ntSecondPos !== -1 && ntSecondPos < copperPos,
                            'second batched node:test suite dispatches before pooled copper suite: ' + executed.join(', '));
                    }
                );
            }
        );
    } finally {
        fs.rmSync(logFile, { force: true });
    }
}

(async () => {
    testDiscovery();
    testSkippedSuitesAreExplained();
    testNodeTestVersionGateAndClassification();
    await testRunAllEnvConcurrency();
    await Promise.all([
        testRunningASuite(),
        testRunAllConcurrencyLimit(),
        testRunAllPreservesOrder(),
        testRunAllPreservesFailures(),
        testCopperWorkerRejectsInvalidPaths(),
        testRunAllPersistentCopperOrderAndOutput(),
        testRunAllPersistentCopperRecovery(),
        testRootWorkerRejectsInvalidPathsAndIsolatesState(),
        testRunAllPersistentRootOrderAndOutput(),
        testRunAllPersistentRootRecovery(),
        testNodeTestWorkerPathValidationAndAttribution(),
        testNodeTestBatchCrashAndTimeoutFallback(),
        testRunAllLptSchedulingAndInputOrder(),
    ]);
    console.log('Test runner integrity tests passed');
})().catch(err => {
    console.error(err.stack || err);
    process.exitCode = 1;
});