// Cross-device browser control suite for Conducted: Copper Version.
// Drives headless Chrome/Chromium directly via the Chrome DevTools Protocol
// (tools/cdp-browser.js) with zero npm dependencies, verifying real rendered
// desktop, mobile portrait, and mobile landscape layout and input invariants.
//
// Run with: node tests/cross-device-controls.test.js (or via `npm test`)
'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const {
  resolveChromeOrSkip,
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

  // Blur the window while keys are still held; all held keys must clear cleanly.
  await browser.evaluate('window.dispatchEvent(new Event("blur"))');

  await browser.waitForFunction(
    'Boolean(window.CD && CD.input && CD.input.BTNS.every(b => !CD.input.held[b]))',
    {
      timeoutMs: 5000,
      description: 'desktop blur clears all held keys',
    }
  );

  const afterBlur = await browser.evaluate(`(() => ({
    held: Object.assign({}, CD.input.held),
    scrollX: window.scrollX,
    scrollY: window.scrollY,
  }))()`);

  for (const btn of ['up', 'down', 'left', 'right', 'a', 'b', 'start', 'select']) {
    assert.equal(afterBlur.held[btn], false, 'desktop blur must clear held.' + btn);
  }
  assert.equal(afterBlur.scrollX, 0, 'desktop viewport scrollX must remain 0 after arrow key input');
  assert.equal(afterBlur.scrollY, 0, 'desktop viewport scrollY must remain 0 after arrow key input');
}

async function assertMobileViewportLayoutAndControls(browser, vp, orientationClass) {
  await browser.setViewport(vp);
  await browser.navigate('/index.html');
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

  // Verify pointermove drags across #dpad update cardinal directions accurately.
  const dragSteps = [
    { dir: 'up', dx: 0, dy: -0.35 },
    { dir: 'right', dx: 0.35, dy: 0 },
    { dir: 'down', dx: 0, dy: 0.35 },
    { dir: 'left', dx: -0.35, dy: 0 },
  ];

  await browser.evaluate(`(() => {
    const dpad = document.getElementById('dpad');
    const r = dpad.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    dpad.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch',
      clientX: cx, clientY: cy - r.height * 0.35,
    }));
  })()`);

  for (let i = 0; i < dragSteps.length; i++) {
    const step = dragSteps[i];
    if (i > 0) {
      await browser.evaluate(`((dx, dy) => {
        const dpad = document.getElementById('dpad');
        const r = dpad.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        dpad.dispatchEvent(new PointerEvent('pointermove', {
          bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch',
          clientX: cx + r.width * dx, clientY: cy + r.height * dy,
        }));
      })(${step.dx}, ${step.dy})`);
    }

    await browser.waitForFunction(
      `(() => {
        const dirs = ['up', 'down', 'left', 'right'];
        const target = ${JSON.stringify(step.dir)};
        const dpad = document.getElementById('dpad');
        return dirs.every(d => CD.input.held[d] === (d === target) && dpad.classList.contains(d) === (d === target));
      })()`,
      {
        timeoutMs: 5000,
        description: vp.name + ' dpad drag to ' + step.dir,
      }
    );
  }

  await browser.evaluate(`(() => {
    const dpad = document.getElementById('dpad');
    dpad.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch',
    }));
  })()`);

  await browser.waitForFunction(
    'Boolean(["up","down","left","right"].every(d => !CD.input.held[d]))',
    {
      timeoutMs: 5000,
      description: vp.name + ' dpad pointerup releases directions',
    }
  );

  // Verify blur clears active touch pointers cleanly.
  await browser.evaluate(`(() => {
    const dpad = document.getElementById('dpad');
    const aBtn = document.querySelector('#pad [data-btn="a"]');
    const dr = dpad.getBoundingClientRect();
    const ar = aBtn.getBoundingClientRect();
    dpad.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, pointerId: 21, pointerType: 'touch',
      clientX: dr.left + dr.width / 2, clientY: dr.top + dr.height * 0.15,
    }));
    aBtn.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, pointerId: 22, pointerType: 'touch',
      clientX: ar.left + ar.width / 2, clientY: ar.top + ar.height / 2,
    }));
  })()`);

  await browser.waitForFunction(
    'Boolean(CD.input.held.up === true && CD.input.held.a === true)',
    {
      timeoutMs: 5000,
      description: vp.name + ' active touch pointers engaged before blur',
    }
  );

  await browser.evaluate('window.dispatchEvent(new Event("blur"))');

  await browser.waitForFunction(
    `(() => {
      const dpad = document.getElementById('dpad');
      const allCleared = CD.input.BTNS.every(b => !CD.input.held[b]);
      const noActiveBtn = document.querySelectorAll('#pad [data-btn].on').length === 0;
      const noDpadDir = ['up', 'down', 'left', 'right'].every(d => !dpad.classList.contains(d));
      return allCleared && noActiveBtn && noDpadDir;
    })()`,
    {
      timeoutMs: 5000,
      description: vp.name + ' blur clears active touch pointers and visual state',
    }
  );
}

async function main() {
  testMissingChromePolicy();

  const resolved = resolveChromeOrSkip();
  if (!resolved.available) {
    return;
  }

  const browser = await launchBrowser({
    rootDir: ROOT,
    chromePath: resolved.chromePath,
  });

  try {
    await assertDesktopControls(browser);
    await assertMobileViewportLayoutAndControls(browser, VIEWPORTS.portrait, 'portrait');
    await assertMobileViewportLayoutAndControls(browser, VIEWPORTS.landscape, 'landscape');
  } finally {
    await browser.close();
  }

  console.log('Cross-device browser control tests passed (desktop, mobile-portrait, mobile-landscape)');
}

main().catch(err => {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
