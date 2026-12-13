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

const RUNNER = path.join(__dirname, '..', 'tools', 'run-tests.js');
const source = fs.readFileSync(RUNNER, 'utf8');

// The runner must never assemble a command line, and it must stay importable
// without running anything. Both are checked before the runner is required
// below, so a regression fails here instead of launching the suites again.
function testNoCommandLines() {
    for (const forbidden of ['child_process', 'spawnSync', 'spawn(', 'execSync', 'execFile', 'exec(']) {
        assert.ok(!source.includes(forbidden), 'the runner must not shell out (' + forbidden + ')');
    }
    assert.ok(source.includes('require.main === module'),
        'the runner runs the suites only when it is the entry point, so this test can require it');
}

testNoCommandLines();

const { discover, NOT_HEADLESS, SUITE_DIRS, run, runAll } = require(RUNNER);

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
    const outcome = await run('copper/tests/smoke.test.js');
    assert.equal(outcome.ok, true, 'a passing suite passes: ' + outcome.output);
    assert.match(outcome.output, /smoke\.test/, 'its output is captured, so a failure can show it');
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

(async () => {
    testDiscovery();
    testSkippedSuitesAreExplained();
    await testRunningASuite();
    await testRunAllConcurrencyLimit();
    await testRunAllPreservesOrder();
    await testRunAllPreservesFailures();
    await testRunAllEnvConcurrency();
    console.log('Test runner integrity tests passed');
})().catch(err => {
    console.error(err.stack || err);
    process.exitCode = 1;
});