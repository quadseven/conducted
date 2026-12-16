// Cross-device browser control suite for Conducted: Copper Version.
// Drives headless Chrome/Chromium directly via the Chrome DevTools Protocol
// (tools/cdp-browser.js) with zero npm dependencies, verifying real rendered
// desktop, mobile portrait, and mobile landscape layout and input invariants.
//
// Run with: node tests/cross-device-controls.test.js (or via `npm test`)
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {
  DEFAULT_POLL_INTERVAL_MS,
  createCloseHandler,
  createWaitForFunction,
  resolveChromeOrSkip,
  startStaticServer,
  launchBrowser,
} = require(path.join(__dirname, '..', 'tools', 'cdp-browser.js'));

const ROOT = path.join(__dirname, '..');

// Independent WCAG 2.5.5 / mobile ergonomics minimum touch target size in CSS px.
const MIN_TOUCH_TARGET_PX = 44;

const VIEWPORTS = {
  desktop: { name: 'desktop', width: 1280, height: 720, deviceScaleFactor: 1, mobile: false, touch: false },
  portrait: { name: 'mobile-portrait', width: 390, height: 844, deviceScaleFactor: 2, mobile: true, touch: true },
  landscape: { name: 'mobile-landscape', width: 844, height: 390, deviceScaleFactor: 2, mobile: true, touch: true },
};

const TOUCH_CONTROL_SELECTORS = [
  { label: '#dpad', selector: '#dpad' },
  { label: '[data-btn="a"]', selector: '#pad [data-btn="a"]' },
  { label: '[data-btn="b"]', selector: '#pad [data-btn="b"]' },
  { label: '[data-btn="select"]', selector: '#pad [data-btn="select"]' },
  { label: '[data-btn="start"]', selector: '#pad [data-btn="start"]' },
];

function testMissingChromePolicy() {
  const missingEnv = { CHROME_PATH: path.join(ROOT, '__nonexistent_chrome_binary__') };

  const messages = [];
  const localRes = resolveChromeOrSkip({
    ci: false,
    env: missingEnv,
    log: msg => messages.push(msg),
  });
  assert.equal(localRes.available, false, 'missing Chrome outside CI should report unavailable');
  assert.equal(localRes.chromePath, null, 'missing Chrome outside CI should return null path');
  assert.equal(messages.length, 1, 'missing Chrome outside CI should log one clear skip message');
  assert.match(messages[0], /SKIP/i, 'skip message should clearly state SKIP');

  assert.throws(
    () => resolveChromeOrSkip({ ci: true, env: missingEnv, log: () => {} }),
    /Chrome\/Chromium binary not found in CI/,
    'missing Chrome inside CI (CI=true) must fail explicitly'
  );
}

async function testCdpPollingPolicy() {
  assert.equal(typeof DEFAULT_POLL_INTERVAL_MS, 'number', 'DEFAULT_POLL_INTERVAL_MS must be exported as a number');
  assert.ok(
    Number.isInteger(DEFAULT_POLL_INTERVAL_MS) && DEFAULT_POLL_INTERVAL_MS > 0,
    'DEFAULT_POLL_INTERVAL_MS must be a positive integer, got ' + DEFAULT_POLL_INTERVAL_MS
  );

  // Default interval: polls with DEFAULT_POLL_INTERVAL_MS until predicate turns truthy.
  {
    let now = 1000;
    const sleeps = [];
    const responses = [false, false, 'ready'];
    let evalCalls = 0;
    const waitForFunction = createWaitForFunction(
      async () => responses[evalCalls++],
      {
        now: () => now,
        sleep: async ms => {
          sleeps.push(ms);
          now += ms;
        },
      }
    );

    const value = await waitForFunction('check()', { timeoutMs: 200, description: 'default interval check' });
    assert.equal(value, 'ready', 'waitForFunction should resolve with the first truthy value');
    assert.deepEqual(
      sleeps,
      [DEFAULT_POLL_INTERVAL_MS, DEFAULT_POLL_INTERVAL_MS],
      'waitForFunction should sleep DEFAULT_POLL_INTERVAL_MS between falsy polls'
    );
  }

  // Immediate truthy result should not sleep at all.
  {
    const sleeps = [];
    const waitForFunction = createWaitForFunction(
      async () => 42,
      {
        now: () => 0,
        sleep: async ms => sleeps.push(ms),
      }
    );
    const value = await waitForFunction('immediate()', { timeoutMs: 100 });
    assert.equal(value, 42, 'waitForFunction should return immediately when predicate is truthy on first poll');
    assert.deepEqual(sleeps, [], 'waitForFunction should not sleep when first poll succeeds');
  }

  // Custom valid intervalMs override is respected.
  {
    let now = 0;
    const sleeps = [];
    let calls = 0;
    const waitForFunction = createWaitForFunction(
      async () => (++calls >= 2 ? true : false),
      {
        now: () => now,
        sleep: async ms => {
          sleeps.push(ms);
          now += ms;
        },
      }
    );
    const value = await waitForFunction('custom()', { timeoutMs: 200, intervalMs: 25 });
    assert.equal(value, true);
    assert.deepEqual(sleeps, [25], 'waitForFunction should honor a valid positive intervalMs override');
  }

  // Invalid intervalMs values fall back safely to DEFAULT_POLL_INTERVAL_MS.
  for (const invalidInterval of [0, -5, 2.5, Number.NaN, Number.POSITIVE_INFINITY, '12']) {
    let now = 0;
    const sleeps = [];
    let calls = 0;
    const waitForFunction = createWaitForFunction(
      async () => (++calls >= 2 ? 'ok' : false),
      {
        now: () => now,
        sleep: async ms => {
          sleeps.push(ms);
          now += ms;
        },
      }
    );
    const value = await waitForFunction('fallback()', { timeoutMs: 200, intervalMs: invalidInterval });
    assert.equal(value, 'ok');
    assert.deepEqual(
      sleeps,
      [DEFAULT_POLL_INTERVAL_MS],
      'invalid intervalMs (' + String(invalidInterval) + ') should fall back to DEFAULT_POLL_INTERVAL_MS'
    );
  }

  // Timeout error preserves timeoutMs, description, and lastValue formatting.
  {
    let now = 0;
    const sleeps = [];
    const waitForFunction = createWaitForFunction(
      async () => 0,
      {
        now: () => now,
        sleep: async ms => {
          sleeps.push(ms);
          now += ms;
        },
      }
    );
    await assert.rejects(
      () => waitForFunction('never()', { timeoutMs: 35, description: 'custom predicate' }),
      /Timed out after 35ms waiting for custom predicate \(last value: 0\)/,
      'waitForFunction should throw a descriptive timeout error with last value'
    );
    assert.ok(sleeps.length > 0 && sleeps.every(ms => ms === DEFAULT_POLL_INTERVAL_MS));
  }
}

function sendHttpRequest(port, method, reqPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        agent: false,
      },
      res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function testStaticServerCaching() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conducted-static-cache-'));
  try {
    const scriptPath = path.join(tmpDir, 'app.js');
    const subDir = path.join(tmpDir, 'subdir');
    const v1Content = 'window.__v = "v1-caf\\u00e9"; // café\n';
    const v2Content = 'window.__v = "v2-updated-payload";\n';
    fs.writeFileSync(scriptPath, v1Content, 'utf8');
    fs.mkdirSync(subDir);

    const server1 = await startStaticServer(tmpDir);
    try {
      const get1 = await sendHttpRequest(server1.port, 'GET', '/app.js');
      assert.equal(get1.statusCode, 200, 'initial GET should return 200');
      assert.equal(get1.headers['cache-control'], 'public, max-age=60', 'GET should set Cache-Control: public, max-age=60');
      assert.equal(get1.headers['content-type'], 'application/javascript; charset=utf-8', 'GET should set JS Content-Type');
      assert.equal(
        get1.headers['content-length'],
        String(Buffer.byteLength(v1Content, 'utf8')),
        'GET should report exact byte Content-Length'
      );
      assert.equal(get1.body.toString('utf8'), v1Content, 'GET should return initial file contents');

      const head1 = await sendHttpRequest(server1.port, 'HEAD', '/app.js');
      assert.equal(head1.statusCode, 200, 'HEAD should return 200');
      assert.equal(head1.headers['cache-control'], 'public, max-age=60', 'HEAD should set Cache-Control: public, max-age=60');
      assert.equal(head1.headers['content-type'], 'application/javascript; charset=utf-8', 'HEAD should set JS Content-Type');
      assert.equal(
        head1.headers['content-length'],
        String(Buffer.byteLength(v1Content, 'utf8')),
        'HEAD should report exact byte Content-Length'
      );
      assert.equal(head1.body.length, 0, 'HEAD response body must be empty');

      // Modify file on disk; same server instance should serve cached bytes.
      fs.writeFileSync(scriptPath, v2Content, 'utf8');
      const get2 = await sendHttpRequest(server1.port, 'GET', '/app.js');
      assert.equal(get2.statusCode, 200, 'cached GET should return 200');
      assert.equal(get2.headers['cache-control'], 'public, max-age=60', 'cached GET should preserve Cache-Control');
      assert.equal(
        get2.headers['content-length'],
        String(Buffer.byteLength(v1Content, 'utf8')),
        'cached GET should preserve cached Content-Length'
      );
      assert.equal(get2.body.toString('utf8'), v1Content, 'same server should return cached bytes after disk write');

      // Security and error handling must remain intact.
      const traversal = await sendHttpRequest(server1.port, 'GET', '/%2e%2e/package.json');
      assert.equal(traversal.statusCode, 403, 'path traversal must return 403');

      const missing = await sendHttpRequest(server1.port, 'GET', '/does-not-exist.js');
      assert.equal(missing.statusCode, 404, 'missing file must return 404');

      const dirRes = await sendHttpRequest(server1.port, 'GET', '/subdir');
      assert.equal(dirRes.statusCode, 404, 'directory request must return 404');

      const postRes = await sendHttpRequest(server1.port, 'POST', '/app.js');
      assert.equal(postRes.statusCode, 405, 'POST request must return 405');

      // Unexpected fs.readFile error must log the error, return 500, and not cache the failure.
      const readErrPath = path.join(tmpDir, 'read-error.js');
      fs.writeFileSync(readErrPath, 'console.log("ok");\n', 'utf8');
      const loggedErrors = [];
      const origReadFile = fs.readFile;
      const origConsoleError = console.error;
      fs.readFile = (targetPath, cb) => {
        if (targetPath === readErrPath) {
          const readErr = new Error('simulated disk read failure');
          readErr.code = 'EIO';
          process.nextTick(() => cb(readErr, null));
          return;
        }
        return origReadFile(targetPath, cb);
      };
      console.error = (...args) => loggedErrors.push(args);
      try {
        const errRes = await sendHttpRequest(server1.port, 'GET', '/read-error.js');
        assert.equal(errRes.statusCode, 500, 'fs.readFile error must return 500');
        assert.equal(errRes.body.length, 0, '500 read error response must end cleanly');
        assert.equal(loggedErrors.length, 1, 'fs.readFile error must be logged via console.error');
        assert.equal(loggedErrors[0][0], 'static_server_read_error', 'error log should use static_server_read_error tag');
        assert.equal(loggedErrors[0][1].filePath, readErrPath, 'error log should include filePath');
        assert.equal(loggedErrors[0][1].err, 'EIO', 'error log should include error code');
        assert.equal(
          loggedErrors[0][1].err.includes('simulated disk read failure'),
          false,
          'error log must not include raw error message'
        );
      } finally {
        fs.readFile = origReadFile;
        console.error = origConsoleError;
      }

      // Subsequent request after transient read error should succeed and not serve a cached failure.
      const recoveredRes = await sendHttpRequest(server1.port, 'GET', '/read-error.js');
      assert.equal(recoveredRes.statusCode, 200, 'subsequent request after transient read error should succeed');
    } finally {
      await server1.close();
    }

    // A fresh server instance must read the updated file from disk.
    const server2 = await startStaticServer(tmpDir);
    try {
      const getFresh = await sendHttpRequest(server2.port, 'GET', '/app.js');
      assert.equal(getFresh.statusCode, 200, 'fresh server GET should return 200');
      assert.equal(
        getFresh.headers['content-length'],
        String(Buffer.byteLength(v2Content, 'utf8')),
        'fresh server should report updated Content-Length'
      );
      assert.equal(getFresh.body.toString('utf8'), v2Content, 'fresh server should serve updated file bytes');
    } finally {
      await server2.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function testBrowserCloseTeardown() {
  // 1. server.close() runs concurrently with cdp.close() -> terminateProcess -> removeDirSafe,
  //    removeDirSafe runs strictly after terminateProcess, and close() is idempotent.
  {
    const events = [];
    let releaseTerminate;
    const terminateGate = new Promise(resolve => { releaseTerminate = resolve; });
    let serverStartedWhileTerminating = false;

    const mockProfileDir = path.join(os.tmpdir(), 'mock-profile-dir');
    const close = createCloseHandler(
      () => ({
        cdp: {
          async close() {
            events.push('cdp:start');
            events.push('cdp:end');
          },
        },
        child: { pid: 12345 },
        server: {
          async close() {
            events.push('server:start');
            serverStartedWhileTerminating = !events.includes('terminate:end');
            events.push('server:end');
          },
        },
        userDataDir: mockProfileDir,
      }),
      {
        async terminateProcess() {
          events.push('terminate:start');
          await terminateGate;
          events.push('terminate:end');
        },
        async removeDirSafe(dir) {
          assert.equal(dir, mockProfileDir, 'removeDirSafe should receive userDataDir');
          assert.ok(events.includes('terminate:end'), 'removeDirSafe must run strictly after terminateProcess');
          events.push('removeDir:done');
        },
      }
    );

    const firstClose = close();
    let secondCloseResolved = false;
    const secondClose = close().then(() => {
      secondCloseResolved = true;
    });

    await new Promise(resolve => setImmediate(resolve));
    assert.equal(serverStartedWhileTerminating, true, 'server.close() must run concurrently with browser shutdown');
    assert.equal(events.includes('removeDir:done'), false, 'removeDirSafe must wait for terminateProcess');
    assert.equal(
      secondCloseResolved,
      false,
      'concurrent second close() call must not resolve before in-flight teardown completes'
    );

    releaseTerminate();
    await Promise.all([firstClose, secondClose]);

    assert.equal(secondCloseResolved, true, 'concurrent second close() call must resolve once teardown completes');
    assert.ok(events.includes('server:end'), 'server.close() must complete');
    assert.ok(events.includes('removeDir:done'), 'removeDirSafe must complete');
    assert.ok(
      events.indexOf('terminate:end') < events.indexOf('removeDir:done'),
      'removeDirSafe must complete after terminateProcess'
    );
    assert.equal(
      events.filter(e => e === 'cdp:start').length,
      1,
      'concurrent close() calls must only invoke cdp.close() once'
    );
    assert.equal(
      events.filter(e => e === 'terminate:start').length,
      1,
      'concurrent close() calls must only invoke terminateProcess once'
    );
    assert.equal(
      events.filter(e => e === 'removeDir:done').length,
      1,
      'concurrent close() calls must only invoke removeDirSafe once'
    );
    assert.equal(
      events.filter(e => e === 'server:start').length,
      1,
      'concurrent close() calls must only invoke server.close() once'
    );

    // Calling close() again after completion must be a no-op (idempotent).
    const countAfterFirst = events.length;
    await close();
    assert.equal(events.length, countAfterFirst, 'subsequent close() call must be idempotent');
  }

  // 2. First-error reporting is preserved while all remaining cleanup steps still run.
  {
    const events = [];
    const cdpErr = new Error('cdp close failed');
    const serverErr = new Error('server close failed');

    const close = createCloseHandler(
      () => ({
        cdp: {
          async close() {
            events.push('cdp');
            throw cdpErr;
          },
        },
        child: { pid: 12345 },
        server: {
          async close() {
            events.push('server');
            throw serverErr;
          },
        },
        userDataDir: path.join(os.tmpdir(), 'mock-profile-err'),
      }),
      {
        async terminateProcess() {
          events.push('terminate');
        },
        async removeDirSafe() {
          events.push('removeDir');
        },
      }
    );

    await assert.rejects(
      () => close(),
      err => err === cdpErr,
      'close() should rethrow the first error encountered'
    );
    assert.ok(events.includes('terminate'), 'terminateProcess must still run after cdp.close() error');
    assert.ok(events.includes('removeDir'), 'removeDirSafe must still run after cdp.close() error');
    assert.ok(events.includes('server'), 'server.close() must still run after cdp.close() error');
    const countAfterErr = events.length;
    await assert.rejects(
      () => close(),
      err => err === cdpErr,
      'subsequent close() call should return the same settled promise without re-running teardown'
    );
    assert.equal(events.length, countAfterErr, 'subsequent close() call must not re-run teardown');
  }
}

function rectOverlapArea(a, b) {
  const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

function formatRect(r) {
  return '{left:' + r.left.toFixed(1) + ', top:' + r.top.toFixed(1) +
    ', right:' + r.right.toFixed(1) + ', bottom:' + r.bottom.toFixed(1) +
    ', w:' + r.width.toFixed(1) + ', h:' + r.height.toFixed(1) + '}';
}

async function waitForConductedReady(browser, expectedTouch, expectedOrientationClass) {
  await browser.waitForFunction(
    `(() => {
      if (!window.CD || !CD.main || !CD.input || !CD.gfx) return false;
      const canvas = document.getElementById('screen');
      const pad = document.getElementById('pad');
      if (!canvas || !pad) return false;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const isTouch = document.documentElement.classList.contains('touch');
      if (isTouch !== ${JSON.stringify(Boolean(expectedTouch))}) return false;
      if (${JSON.stringify(Boolean(expectedTouch))}) {
        if (pad.hidden) return false;
        if (!document.body.classList.contains(${JSON.stringify(expectedOrientationClass || '')})) return false;
      } else {
        if (!pad.hidden) return false;
      }
      return true;
    })()`,
    {
      timeoutMs: 10000,
      description: 'Conducted ready (touch=' + expectedTouch + ', orientation=' + (expectedOrientationClass || 'desktop') + ')',
    }
  );
}

async function assertDesktopControls(browser) {
  const vp = VIEWPORTS.desktop;
  await browser.setViewport(vp);
  await browser.navigate('/index.html');
  await waitForConductedReady(browser, false, null);

  const metrics = await browser.evaluate(`(() => {
    const canvas = document.getElementById('screen');
    const pad = document.getElementById('pad');
    const rect = canvas.getBoundingClientRect();
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      touchMode: document.documentElement.classList.contains('touch'),
      padHidden: pad.hidden,
      canvas: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
    };
  })()`);

  assert.equal(metrics.touchMode, false, 'desktop viewport should not start in touch mode');
  assert.equal(metrics.padHidden, true, 'desktop viewport should keep #pad hidden');
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth,
    'desktop viewport must not overflow horizontally (scrollWidth=' + metrics.scrollWidth + ', innerWidth=' + metrics.innerWidth + ')'
  );
  assert.ok(
    metrics.scrollHeight <= metrics.innerHeight,
    'desktop viewport must not scroll vertically (scrollHeight=' + metrics.scrollHeight + ', innerHeight=' + metrics.innerHeight + ')'
  );
  assert.ok(
    metrics.canvas.left >= 0 && metrics.canvas.top >= 0 &&
    metrics.canvas.right <= metrics.innerWidth && metrics.canvas.bottom <= metrics.innerHeight,
    'desktop #screen canvas must fit within viewport (' + vp.width + 'x' + vp.height + '), got ' + formatRect(metrics.canvas)
  );

  // Hold ArrowRight via real CDP keyboard event and verify blur clears held keys.
  await browser.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'ArrowRight',
    code: 'ArrowRight',
    windowsVirtualKeyCode: 39,
    nativeVirtualKeyCode: 39,
  });

  await browser.waitForFunction('Boolean(window.CD && CD.input && CD.input.held.right === true)', {
    timeoutMs: 5000,
    description: 'ArrowRight held on desktop',
  });

  // Also send ArrowDown to ensure directional keys do not scroll the desktop viewport.
  await browser.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'ArrowDown',
    code: 'ArrowDown',
    windowsVirtualKeyCode: 40,
    nativeVirtualKeyCode: 40,
  });

  await browser.waitForFunction('Boolean(window.CD && CD.input && CD.input.held.down === true)', {
    timeoutMs: 5000,
    description: 'ArrowDown held on desktop',
  });

  // Blur the window while keys are still held; releaseKeys() clears held keys synchronously.
  const afterBlur = await browser.evaluate(`(() => {
    window.dispatchEvent(new Event('blur'));
    return {
      allCleared: Boolean(window.CD && CD.input && CD.input.BTNS.every(b => !CD.input.held[b])),
      held: Object.assign({}, CD.input.held),
      scrollX: window.scrollX,
      scrollY: window.scrollY,
    };
  })()`);

  assert.equal(afterBlur.allCleared, true, 'desktop blur must clear all held keys synchronously');
  for (const btn of ['up', 'down', 'left', 'right', 'a', 'b', 'start', 'select']) {
    assert.equal(afterBlur.held[btn], false, 'desktop blur must clear held.' + btn);
  }
  assert.equal(afterBlur.scrollX, 0, 'desktop viewport scrollX must remain 0 after arrow key input');
  assert.equal(afterBlur.scrollY, 0, 'desktop viewport scrollY must remain 0 after arrow key input');
}

async function assertMobileViewportLayoutAndControls(browser, vp, orientationClass, options = {}) {
  const shouldNavigate = options.navigate !== false;
  await browser.setViewport(vp);
  if (shouldNavigate) {
    await browser.navigate('/index.html');
  }
  await waitForConductedReady(browser, true, orientationClass);

  const layout = await browser.evaluate(`((selectors) => {
    const canvas = document.getElementById('screen');
    const help = document.getElementById('help');
    const cr = canvas.getBoundingClientRect();
    const controls = selectors.map(({ label, selector }) => {
      const el = document.querySelector(selector);
      const r = el ? el.getBoundingClientRect() : null;
      return {
        label,
        exists: Boolean(el),
        rect: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null,
      };
    });
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      helpDisplay: help ? getComputedStyle(help).display : 'none',
      canvas: { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, width: cr.width, height: cr.height },
      controls,
    };
  })(${JSON.stringify(TOUCH_CONTROL_SELECTORS)})`);

  assert.equal(layout.helpDisplay, 'none', vp.name + ': keyboard #help bar should be hidden in touch mode');

  const canvasArea = layout.canvas.width * layout.canvas.height;
  assert.ok(canvasArea > 0, vp.name + ': #screen canvas must have non-zero area');

  for (const ctrl of layout.controls) {
    assert.ok(ctrl.exists && ctrl.rect, vp.name + ': control ' + ctrl.label + ' must exist and be rendered');

    assert.ok(
      ctrl.rect.width >= MIN_TOUCH_TARGET_PX && ctrl.rect.height >= MIN_TOUCH_TARGET_PX,
      vp.name + ' (' + vp.width + 'x' + vp.height + '): ' + ctrl.label +
        ' must meet >=' + MIN_TOUCH_TARGET_PX + 'x' + MIN_TOUCH_TARGET_PX + ' CSS px minimum, got ' + formatRect(ctrl.rect)
    );

    assert.ok(
      ctrl.rect.left >= -0.5 && ctrl.rect.top >= -0.5 &&
      ctrl.rect.right <= layout.innerWidth + 0.5 && ctrl.rect.bottom <= layout.innerHeight + 0.5,
      vp.name + ' (' + vp.width + 'x' + vp.height + '): ' + ctrl.label +
        ' must fit inside viewport, got ' + formatRect(ctrl.rect)
    );

    const overlapArea = rectOverlapArea(layout.canvas, ctrl.rect);
    const overlapPct = canvasArea > 0 ? (overlapArea / canvasArea) * 100 : 0;
    assert.equal(
      overlapArea,
      0,
      vp.name + ' (' + vp.width + 'x' + vp.height + '): ' + ctrl.label +
        ' overlaps #screen canvas by ' + overlapPct.toFixed(2) + '% ' +
        '(canvas=' + formatRect(layout.canvas) + ', control=' + formatRect(ctrl.rect) + ')'
    );
  }

  // Verify pointermove drags across #dpad, pointerup release, and blur clearing
  // in a single batched in-page async evaluation synchronized on CD.frame ticks.
  const dragSteps = [
    { dir: 'up', dx: 0, dy: -0.35 },
    { dir: 'right', dx: 0.35, dy: 0 },
    { dir: 'down', dx: 0, dy: 0.35 },
    { dir: 'left', dx: -0.35, dy: 0 },
  ];

  const touchResults = await browser.evaluate(`(async (steps) => {
    const dirs = ['up', 'down', 'left', 'right'];
    const dpad = document.getElementById('dpad');
    const aBtn = document.querySelector('#pad [data-btn="a"]');
    if (!dpad || !aBtn) {
      throw new Error('Missing touch controls (#dpad or [data-btn="a"])');
    }

    function waitForNextFrame(label, timeoutMs = 5000) {
      const startFrame = CD.frame;
      const deadline = performance.now() + timeoutMs;
      return new Promise((resolve, reject) => {
        function tick() {
          if (CD.frame > startFrame) {
            resolve();
            return;
          }
          if (performance.now() >= deadline) {
            reject(new Error('Timed out after ' + timeoutMs + 'ms waiting for CD.frame increment (' + label + ')'));
            return;
          }
          requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      });
    }

    function snapshotDirs() {
      const held = {};
      const classes = {};
      for (const d of dirs) {
        held[d] = Boolean(CD.input.held[d]);
        classes[d] = dpad.classList.contains(d);
      }
      return { held, classes };
    }

    const r = dpad.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;

    const dragResults = [];
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const eventType = i === 0 ? 'pointerdown' : 'pointermove';
      dpad.dispatchEvent(new PointerEvent(eventType, {
        bubbles: true,
        cancelable: true,
        pointerId: 11,
        pointerType: 'touch',
        clientX: cx + r.width * step.dx,
        clientY: cy + r.height * step.dy,
      }));
      await waitForNextFrame('dpad drag to ' + step.dir);
      dragResults.push({ dir: step.dir, ...snapshotDirs() });
    }

    dpad.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      pointerId: 11,
      pointerType: 'touch',
    }));
    await waitForNextFrame('dpad pointerup releases directions');
    const afterPointerUp = snapshotDirs();

    // Verify blur clears active touch pointers cleanly.
    const dr = dpad.getBoundingClientRect();
    const ar = aBtn.getBoundingClientRect();
    dpad.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      pointerId: 21,
      pointerType: 'touch',
      clientX: dr.left + dr.width / 2,
      clientY: dr.top + dr.height * 0.15,
    }));
    aBtn.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      pointerId: 22,
      pointerType: 'touch',
      clientX: ar.left + ar.width / 2,
      clientY: ar.top + ar.height / 2,
    }));
    await waitForNextFrame('active touch pointers engaged before blur');
    const beforeBlur = {
      up: Boolean(CD.input.held.up),
      a: Boolean(CD.input.held.a),
    };

    // clearAll() clears CD.input.held and visual classes synchronously on blur.
    window.dispatchEvent(new Event('blur'));
    const afterBlur = {
      allCleared: CD.input.BTNS.every(b => !CD.input.held[b]),
      held: Object.assign({}, CD.input.held),
      activeBtnCount: document.querySelectorAll('#pad [data-btn].on').length,
      activeDpadDirs: dirs.filter(d => dpad.classList.contains(d)),
    };

    return { dragResults, afterPointerUp, beforeBlur, afterBlur };
  })(${JSON.stringify(dragSteps)})`);

  for (const res of touchResults.dragResults) {
    for (const d of ['up', 'down', 'left', 'right']) {
      const expected = d === res.dir;
      assert.equal(
        res.held[d],
        expected,
        vp.name + ' dpad drag to ' + res.dir + ': expected CD.input.held.' + d + ' === ' + expected
      );
      assert.equal(
        res.classes[d],
        expected,
        vp.name + ' dpad drag to ' + res.dir + ': expected #dpad.' + d + ' class === ' + expected
      );
    }
  }

  for (const d of ['up', 'down', 'left', 'right']) {
    assert.equal(
      touchResults.afterPointerUp.held[d],
      false,
      vp.name + ' dpad pointerup must release CD.input.held.' + d
    );
  }

  assert.equal(touchResults.beforeBlur.up, true, vp.name + ': dpad up pointer must be held before blur');
  assert.equal(touchResults.beforeBlur.a, true, vp.name + ': A button pointer must be held before blur');

  assert.equal(touchResults.afterBlur.allCleared, true, vp.name + ': blur must clear all held touch buttons synchronously');
  assert.equal(touchResults.afterBlur.activeBtnCount, 0, vp.name + ': blur must clear active #pad [data-btn].on classes');
  assert.deepEqual(touchResults.afterBlur.activeDpadDirs, [], vp.name + ': blur must clear active #dpad direction classes');
}

async function main() {
  testMissingChromePolicy();
  await testCdpPollingPolicy();
  await testStaticServerCaching();
  await testBrowserCloseTeardown();

  const resolved = resolveChromeOrSkip();
  if (!resolved.available) {
    return;
  }

  const browser = await launchBrowser({
    rootDir: ROOT,
    chromePath: resolved.chromePath,
  });
  const serverPort = Number(new URL(browser.baseUrl).port);

  try {
    await assertDesktopControls(browser);
    await assertMobileViewportLayoutAndControls(browser, VIEWPORTS.portrait, 'portrait');
    await assertMobileViewportLayoutAndControls(browser, VIEWPORTS.landscape, 'landscape', { navigate: false });
  } finally {
    await browser.close();
  }

  // Verify browser.close() cleaned up the static server and temporary profile dir,
  // and remains idempotent on repeated calls.
  assert.equal(
    fs.existsSync(browser.userDataDir),
    false,
    'browser.close() must remove temporary Chrome profile directory'
  );
  await assert.rejects(
    () => sendHttpRequest(serverPort, 'GET', '/index.html'),
    'browser.close() must shut down the static HTTP server'
  );
  await browser.close();

  console.log('Cross-device browser control tests passed (desktop, mobile-portrait, mobile-landscape)');
}

main().catch(err => {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
