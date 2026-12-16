// Zero-dependency Chrome DevTools Protocol (CDP) browser helper for automated
// cross-device control tests. Uses only built-in Node APIs.
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const DEFAULT_POLL_INTERVAL_MS = 10;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const CHROME_CANDIDATE_NAMES = [
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
];

const CHROME_STANDARD_PATHS = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
];

function isExecutableFile(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return false;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (process.platform !== 'win32') {
      fs.accessSync(filePath, fs.constants.X_OK);
    }
    return true;
  } catch (_) {
    return false;
  }
}

function findChromeBinary(env = process.env) {
  const override = env && typeof env.CHROME_PATH === 'string' ? env.CHROME_PATH.trim() : '';
  if (override) {
    return isExecutableFile(override) ? override : null;
  }

  for (const candidate of CHROME_STANDARD_PATHS) {
    if (isExecutableFile(candidate)) return candidate;
  }

  const rawPath = env && typeof env.PATH === 'string' ? env.PATH : '';
  if (rawPath) {
    const dirs = rawPath.split(path.delimiter).filter(Boolean);
    for (const dir of dirs) {
      for (const name of CHROME_CANDIDATE_NAMES) {
        const full = path.join(dir, name);
        if (isExecutableFile(full)) return full;
      }
    }
  }

  return null;
}

function resolveChromeOrSkip(options = {}) {
  const env = options.env || process.env;
  const ci = options.ci !== undefined ? Boolean(options.ci) : env.CI === 'true';
  const log = typeof options.log === 'function' ? options.log : console.log;
  const chromePath = findChromeBinary(env);

  if (chromePath) {
    return { available: true, chromePath };
  }

  if (ci) {
    throw new Error(
      'Chrome/Chromium binary not found in CI (CI=true). Install google-chrome or chromium, or set CHROME_PATH.'
    );
  }

  log(
    'SKIP: Chrome/Chromium binary not found; install google-chrome or chromium, or set CHROME_PATH to run cross-device browser control tests.'
  );
  return { available: false, chromePath: null };
}

function resolveStaticFile(rootDir, rawUrl) {
  const cleanRoot = path.resolve(rootDir);
  const urlPath = String(rawUrl || '/').split('?')[0].split('#')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch (_) {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;

  const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(cleanRoot, rel);
  if (resolved !== cleanRoot && !resolved.startsWith(cleanRoot + path.sep)) {
    return null;
  }
  return resolved;
}

function startStaticServer(rootDir) {
  const cleanRoot = path.resolve(rootDir);
  const fileCache = new Map();
  let closed = false;

  function sendCached(req, res, entry) {
    res.writeHead(200, {
      'Content-Type': entry.contentType,
      'Content-Length': entry.body.length,
      'Cache-Control': 'public, max-age=60',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(entry.body);
  }

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      const filePath = resolveStaticFile(cleanRoot, req.url);
      if (!filePath) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const cached = fileCache.get(filePath);
      if (cached) {
        sendCached(req, res, cached);
        return;
      }

      fs.stat(filePath, (statErr, stat) => {
        if (statErr || !stat.isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }
        fs.readFile(filePath, (readErr, body) => {
          if (readErr) {
            console.error('static_server_read_error', { filePath, err: String((readErr && readErr.code) || 'UNKNOWN') });
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end();
            return;
          }
          const ext = path.extname(filePath).toLowerCase();
          const entry = {
            contentType: MIME_TYPES[ext] || 'application/octet-stream',
            body,
          };
          if (!closed) {
            fileCache.set(filePath, entry);
          }
          sendCached(req, res, entry);
        });
      });
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const baseUrl = 'http://127.0.0.1:' + addr.port;
      function close() {
        if (closed) return Promise.resolve();
        closed = true;
        fileCache.clear();
        return new Promise(done => {
          if (typeof server.closeAllConnections === 'function') {
            server.closeAllConnections();
          }
          server.close(() => done());
        });
      }
      resolve({ server, port: addr.port, baseUrl, close });
    });
  });
}

function sleep(ms) {
  return new Promise(resolve => {
    const t = setTimeout(resolve, ms);
    if (t.unref) t.unref();
  });
}

function waitForDebugPort(child, userDataDir, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stderrText = '';
    const activePortPath = path.join(userDataDir, 'DevToolsActivePort');

    function finish(err, port) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(poller);
      child.off('exit', onExit);
      child.off('error', onError);
      if (child.stderr) child.stderr.off('data', onStderr);
      if (err) reject(err);
      else resolve(port);
    }

    function parsePortFromText(text) {
      const match = /DevTools listening on ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)\//.exec(text);
      return match ? Number(match[1]) : null;
    }

    function onStderr(chunk) {
      stderrText += chunk.toString('utf8');
      const port = parsePortFromText(stderrText);
      if (port) finish(null, port);
    }

    function onExit(code, signal) {
      finish(new Error(
        'Chrome exited before opening DevTools port (code=' + code + ', signal=' + signal + '): ' + stderrText.trim()
      ));
    }

    function onError(err) {
      finish(err);
    }

    const poller = setInterval(() => {
      try {
        const content = fs.readFileSync(activePortPath, 'utf8');
        const firstLine = content.split(/\r?\n/)[0].trim();
        const port = Number(firstLine);
        if (Number.isInteger(port) && port > 0) finish(null, port);
      } catch (_) {
        // File may not exist yet while Chrome is starting.
      }
    }, DEFAULT_POLL_INTERVAL_MS);
    if (poller.unref) poller.unref();

    const timer = setTimeout(() => {
      finish(new Error('Timed out waiting for Chrome DevTools port after ' + timeoutMs + 'ms: ' + stderrText.trim()));
    }, timeoutMs);
    if (timer.unref) timer.unref();

    if (child.stderr) child.stderr.on('data', onStderr);
    child.on('exit', onExit);
    child.on('error', onError);
  });
}

async function waitForPageTargetWsUrl(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  const endpoint = 'http://127.0.0.1:' + port + '/json/list';
  let lastError = null;
  while (Date.now() < deadline) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;
    try {
      const res = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? await fetch(endpoint, { signal: AbortSignal.timeout(remainingMs) })
        : await fetch(endpoint);
      if (res.ok) {
        const targets = await res.json();
        const page = Array.isArray(targets)
          ? targets.find(t => t && t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string')
          : null;
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch (err) {
      lastError = err;
    }
    await sleep(DEFAULT_POLL_INTERVAL_MS);
  }
  throw new Error(
    'Timed out waiting for CDP page target on ' + endpoint + (lastError ? ': ' + lastError.message : '')
  );
}

function connectCdpWebSocket(wsUrl, timeoutMs) {
  if (typeof WebSocket !== 'function') {
    return Promise.reject(new Error('Global WebSocket API is unavailable in this Node runtime (' + process.version + ')'));
  }

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 0;
    const pending = new Map();
    const listeners = new Map();
    let opened = false;
    let closed = false;

    const openTimer = setTimeout(() => {
      if (!opened) {
        try { ws.close(); } catch (_) {}
        reject(new Error('Timed out connecting to CDP WebSocket: ' + wsUrl));
      }
    }, timeoutMs);
    if (openTimer.unref) openTimer.unref();

    function rejectAllPending(err) {
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(err);
      }
      pending.clear();
    }

    ws.addEventListener('open', () => {
      opened = true;
      clearTimeout(openTimer);

      function send(method, params = {}, cmdTimeoutMs = 15000) {
        if (closed) {
          return Promise.reject(new Error('CDP connection is closed (' + method + ')'));
        }
        const id = ++nextId;
        return new Promise((res, rej) => {
          const timer = setTimeout(() => {
            pending.delete(id);
            rej(new Error('CDP command timed out after ' + cmdTimeoutMs + 'ms: ' + method));
          }, cmdTimeoutMs);
          if (timer.unref) timer.unref();
          pending.set(id, { resolve: res, reject: rej, timer, method });
          ws.send(JSON.stringify({ id, method, params }));
        });
      }

      function on(eventName, fn) {
        if (!listeners.has(eventName)) listeners.set(eventName, new Set());
        listeners.get(eventName).add(fn);
      }

      function off(eventName, fn) {
        const set = listeners.get(eventName);
        if (set) set.delete(fn);
      }

      function close() {
        if (closed) return Promise.resolve();
        closed = true;
        rejectAllPending(new Error('CDP connection closed'));
        return new Promise(done => {
          if (ws.readyState === WebSocket.CLOSED) {
            done();
            return;
          }
          const doneTimer = setTimeout(done, 500);
          if (doneTimer.unref) doneTimer.unref();
          ws.addEventListener('close', () => {
            clearTimeout(doneTimer);
            done();
          }, { once: true });
          try { ws.close(); } catch (_) {
            clearTimeout(doneTimer);
            done();
          }
        });
      }

      resolve({ send, on, off, close });
    });

    ws.addEventListener('message', event => {
      let msg;
      try {
        msg = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
      } catch (_) {
        return;
      }
      if (msg.id && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new Error('CDP ' + entry.method + ' failed: ' + (msg.error.message || JSON.stringify(msg.error))));
        } else {
          entry.resolve(msg.result || {});
        }
        return;
      }
      if (msg.method && listeners.has(msg.method)) {
        for (const fn of Array.from(listeners.get(msg.method))) {
          try { fn(msg.params || {}); } catch (_) {}
        }
      }
    });

    ws.addEventListener('error', () => {
      if (!opened) {
        clearTimeout(openTimer);
        reject(new Error('Failed to connect to CDP WebSocket: ' + wsUrl));
      }
    });

    ws.addEventListener('close', () => {
      closed = true;
      rejectAllPending(new Error('CDP WebSocket closed unexpectedly'));
    });
  });
}

async function terminateProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise(resolve => {
    let finished = false;
    function done() {
      if (finished) return;
      finished = true;
      clearTimeout(killTimer);
      clearTimeout(giveUpTimer);
      child.off('exit', done);
      resolve();
    }
    child.once('exit', done);
    try { child.kill('SIGTERM'); } catch (_) { done(); return; }
    const killTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        try { child.kill('SIGKILL'); } catch (_) {}
      }
    }, 1500);
    if (killTimer.unref) killTimer.unref();
    const giveUpTimer = setTimeout(done, 3000);
    if (giveUpTimer.unref) giveUpTimer.unref();
  });
}

async function removeDirSafe(dirPath) {
  if (!dirPath) return;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    } catch (_) {
      await sleep(50);
    }
  }
}

function createWaitForFunction(evaluate, deps = {}) {
  const sleepFn = typeof deps.sleep === 'function' ? deps.sleep : sleep;
  const nowFn = typeof deps.now === 'function' ? deps.now : Date.now;

  return async function waitForFunction(expression, waitOpts = {}) {
    const waitTimeout = waitOpts.timeoutMs || 10000;
    const intervalMs = Number.isInteger(waitOpts.intervalMs) && waitOpts.intervalMs > 0
      ? waitOpts.intervalMs
      : DEFAULT_POLL_INTERVAL_MS;
    const description = waitOpts.description || 'predicate';
    const deadline = nowFn() + waitTimeout;
    let lastValue;
    while (nowFn() < deadline) {
      lastValue = await evaluate(expression);
      if (lastValue) return lastValue;
      await sleepFn(intervalMs);
    }
    throw new Error(
      'Timed out after ' + waitTimeout + 'ms waiting for ' + description + ' (last value: ' + JSON.stringify(lastValue) + ')'
    );
  };
}

function createCloseHandler(getState, deps = {}) {
  const terminate = typeof deps.terminateProcess === 'function' ? deps.terminateProcess : terminateProcess;
  const removeDir = typeof deps.removeDirSafe === 'function' ? deps.removeDirSafe : removeDirSafe;
  let closePromise = null;

  return function close() {
    if (closePromise) return closePromise;
    closePromise = (async () => {
      const { cdp, child, server, userDataDir } = getState();
      const browserErrors = [];
      const serverErrors = [];

      const browserTeardown = (async () => {
        if (cdp) {
          try { await cdp.close(); } catch (err) { browserErrors.push(err); }
        }
        if (child) {
          try { await terminate(child); } catch (err) { browserErrors.push(err); }
        }
        if (userDataDir) {
          try { await removeDir(userDataDir); } catch (err) { browserErrors.push(err); }
        }
      })();

      const serverTeardown = server
        ? Promise.resolve().then(() => server.close()).catch(err => { serverErrors.push(err); })
        : Promise.resolve();

      await Promise.all([browserTeardown, serverTeardown]);

      const errors = browserErrors.concat(serverErrors);
      if (errors.length) {
        throw errors[0];
      }
    })();
    return closePromise;
  };
}

async function launchBrowser(options = {}) {
  const rootDir = path.resolve(options.rootDir || path.join(__dirname, '..'));
  const timeoutMs = options.timeoutMs || 15000;
  const chromePath = options.chromePath || findChromeBinary(options.env || process.env);
  if (!chromePath) {
    throw new Error('Chrome/Chromium binary not found');
  }

  let server = null;
  let userDataDir = null;
  let child = null;
  let cdp = null;

  const close = createCloseHandler(() => ({ cdp, child, server, userDataDir }));

  try {
    server = await startStaticServer(rootDir);
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conducted-cdp-'));

    const args = [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-extensions',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--mute-audio',
      '--remote-debugging-port=0',
      '--user-data-dir=' + userDataDir,
      'about:blank',
    ];

    child = spawn(chromePath, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      shell: false,
    });

    const debugPort = await waitForDebugPort(child, userDataDir, timeoutMs);
    const wsUrl = await waitForPageTargetWsUrl(debugPort, timeoutMs);
    cdp = await connectCdpWebSocket(wsUrl, timeoutMs);

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    async function evaluate(expression, evalOpts = {}) {
      const res = await cdp.send('Runtime.evaluate', {
        expression,
        awaitPromise: evalOpts.awaitPromise !== false,
        returnByValue: evalOpts.returnByValue !== false,
      });
      if (res.exceptionDetails) {
        const desc = (res.exceptionDetails.exception && res.exceptionDetails.exception.description)
          || res.exceptionDetails.text
          || 'Runtime evaluation exception';
        throw new Error('Page evaluation error: ' + desc);
      }
      return res.result ? res.result.value : undefined;
    }

    const waitForFunction = createWaitForFunction(evaluate);

    async function setViewport({ width, height, deviceScaleFactor = 1, mobile = false, touch = false }) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor,
        mobile: Boolean(mobile),
      });
      await cdp.send(
        'Emulation.setTouchEmulationEnabled',
        touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false }
      );
    }

    async function navigate(urlPathOrFullUrl, navOpts = {}) {
      const targetUrl = /^https?:\/\//.test(urlPathOrFullUrl)
        ? urlPathOrFullUrl
        : server.baseUrl + (urlPathOrFullUrl.startsWith('/') ? urlPathOrFullUrl : '/' + urlPathOrFullUrl);

      const loadPromise = new Promise(resolve => {
        const onLoad = () => {
          cdp.off('Page.loadEventFired', onLoad);
          resolve();
        };
        cdp.on('Page.loadEventFired', onLoad);
      });

      const navRes = await cdp.send('Page.navigate', { url: targetUrl });
      if (navRes && navRes.errorText) {
        throw new Error('Navigation failed for ' + targetUrl + ': ' + navRes.errorText);
      }

      const navTimeout = navOpts.timeoutMs || 10000;
      await Promise.race([
        loadPromise,
        waitForFunction('document.readyState === "complete"', {
          timeoutMs: navTimeout,
          description: 'document.readyState === complete for ' + targetUrl,
        }),
      ]);
      return targetUrl;
    }

    async function screenshot(filePath) {
      const res = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const buf = Buffer.from(res.data, 'base64');
      if (filePath) {
        fs.writeFileSync(filePath, buf);
      }
      return buf;
    }

    return {
      baseUrl: server.baseUrl,
      userDataDir,
      chromePath,
      send: cdp.send,
      on: cdp.on,
      off: cdp.off,
      evaluate,
      waitForFunction,
      setViewport,
      navigate,
      screenshot,
      close,
    };
  } catch (err) {
    await close().catch(() => {});
    throw err;
  }
}

module.exports = {
  DEFAULT_POLL_INTERVAL_MS,
  createCloseHandler,
  createWaitForFunction,
  findChromeBinary,
  resolveChromeOrSkip,
  resolveStaticFile,
  startStaticServer,
  launchBrowser,
};
