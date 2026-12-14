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
const COPPER_TESTS_DIR = path.join(__dirname, '..', 'copper', 'tests');
const source = fs.readFileSync(RUNNER, 'utf8');
const workerSource = fs.readFileSync(COPPER_WORKER, 'utf8');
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

// The runner must never assemble a command line, and it must stay importable
// without running anything. Both are checked before the runner is required
// below, so a regression fails here instead of launching the suites again.
function testNoCommandLines() {
    for (const forbidden of ['child_process', 'spawnSync', 'spawn(', 'execSync', 'execFile', 'exec(']) {
        assert.ok(!source.includes(forbidden), 'the runner must not shell out (' + forbidden + ')');
        assert.ok(!workerSource.includes(forbidden), 'the copper worker must not shell out (' + forbidden + ')');
    }
    for (const forbiddenEval of ['eval:', 'eval(']) {
        assert.ok(!source.includes(forbiddenEval), 'the runner must stay static without ' + forbiddenEval);
        assert.ok(!workerSource.includes(forbiddenEval), 'the copper worker must stay static without ' + forbiddenEval);
    }
    assert.ok(source.includes('require.main === module'),
        'the runner runs the suites only when it is the entry point, so this test can require it');
    assert.ok(workerSource.includes('require.main === module'),
        'the copper worker attaches parentPort listeners only when it is the entry point');
}

testNoCommandLines();

const { discover, NOT_HEADLESS, SUITE_DIRS, run, runAll } = require(RUNNER);
const { resolveCopperSuite } = require(COPPER_WORKER);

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
// gap stays visible instead of quietly costing coverage.
function testSkippedSuitesAreExplained() {
    const skipped = discover().filter(suite => NOT_HEADLESS[suite]);
    assert.ok(skipped.length < discover().length, 'some suites still cannot run headlessly, and say so');
    for (const suite of skipped) {
        assert.ok(typeof NOT_HEADLESS[suite] === 'string' && NOT_HEADLESS[suite].length > 20,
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

(async () => {
    testDiscovery();
    testSkippedSuitesAreExplained();
    await testRunningASuite();
    await testRunAllConcurrencyLimit();
    await testRunAllPreservesOrder();
    await testRunAllPreservesFailures();
    await testRunAllEnvConcurrency();
    await testCopperWorkerRejectsInvalidPaths();
    await testRunAllPersistentCopperOrderAndOutput();
    await testRunAllPersistentCopperRecovery();
    console.log('Test runner integrity tests passed');
})().catch(err => {
    console.error(err.stack || err);
    process.exitCode = 1;
});