// Shared motion-safety controller for Conducted (Copper, Runaway Junction, Grand Transit).
// Exposes window.ConductedMotionSafety in browsers and module.exports in Node tests.
// Plain no-build-step JavaScript; all DOM, matchMedia, and localStorage accesses are guarded.
(function (root) {
  'use strict';

  const STORAGE_KEY = 'conducted.motionSafety.mode';
  const MEDIA_QUERY = '(prefers-reduced-motion: reduce)';
  const MODES = Object.freeze(['auto', 'reduce', 'full']);
  // WCAG 2.2 SC 2.3.1 / G19: cap pulsing indicators at <= 2 Hz (strictly under 3 Hz).
  const MAX_FLASH_SAFE_HZ = 2;

  function isValidMode(value) {
    return value === 'auto' || value === 'reduce' || value === 'full';
  }

  function resolveStorage(win, opts) {
    if (opts && Object.prototype.hasOwnProperty.call(opts, 'storage')) {
      return opts.storage || null;
    }
    try {
      if (win && win.localStorage) return win.localStorage;
    } catch (_) {
      return null;
    }
    try {
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (_) {
      return null;
    }
    return null;
  }

  function readStoredMode(storage, key) {
    if (!storage || typeof storage.getItem !== 'function') return 'auto';
    try {
      const raw = storage.getItem(key);
      return isValidMode(raw) ? raw : 'auto';
    } catch (_) {
      return 'auto';
    }
  }

  function writeStoredMode(storage, key, mode) {
    if (!storage || typeof storage.setItem !== 'function') return false;
    try {
      storage.setItem(key, mode);
      return true;
    } catch (_) {
      return false;
    }
  }

  function resolveAnnouncer(win, opts) {
    if (opts && Object.prototype.hasOwnProperty.call(opts, 'announcer')) {
      return opts.announcer || null;
    }
    try {
      if (win && win.ConductedA11yAnnouncer) return win.ConductedA11yAnnouncer;
    } catch (_) {
      return null;
    }
    return null;
  }

  function createMotionSafety(options) {
    const opts = options || {};
    const win = Object.prototype.hasOwnProperty.call(opts, 'window')
      ? opts.window
      : (root || (typeof window !== 'undefined' ? window : null));
    const doc = Object.prototype.hasOwnProperty.call(opts, 'document')
      ? opts.document
      : (win && win.document ? win.document : (typeof document !== 'undefined' ? document : null));
    const storageKey = typeof opts.storageKey === 'string' && opts.storageKey ? opts.storageKey : STORAGE_KEY;
    const storage = resolveStorage(win, opts);

    let mode = readStoredMode(storage, storageKey);
    let mql = null;
    let mqlListenerType = null;
    let osReduced = false;
    let destroyed = false;
    const listeners = new Set();
    const boundButtons = typeof WeakSet === 'function' ? new WeakSet() : null;
    const autoUnbinds = [];

    function computeReduced() {
      if (mode === 'reduce') return true;
      if (mode === 'full') return false;
      return !!osReduced;
    }

    function mirrorToDocument() {
      if (!doc) return;
      const value = String(computeReduced());
      try {
        const el = doc.documentElement;
        if (!el) return;
        if (el.dataset && typeof el.dataset === 'object') {
          el.dataset.reducedMotion = value;
        } else if (typeof el.setAttribute === 'function') {
          el.setAttribute('data-reduced-motion', value);
        }
      } catch (_) {
        // Defensive: ignore throwing DOM nodes.
      }
    }

    function getStateSnapshot() {
      return {
        mode,
        reduced: computeReduced(),
        osReduced: !!osReduced,
      };
    }

    function notify() {
      const snapshot = getStateSnapshot();
      for (const fn of Array.from(listeners)) {
        try {
          fn(snapshot);
        } catch (_) {
          // Isolate subscriber errors so other listeners still sync.
        }
      }
    }

    function announceState(explicitMessage) {
      const announcer = resolveAnnouncer(win, opts);
      if (!announcer) return false;
      const reduced = computeReduced();
      const message = explicitMessage || (
        mode === 'auto'
          ? (reduced ? 'Motion set to automatic, reduced motion active' : 'Motion set to automatic, full motion active')
          : (reduced ? 'Reduced motion enabled' : 'Reduced motion disabled')
      );
      try {
        if (typeof announcer.announcePolite === 'function') {
          return announcer.announcePolite(message, { force: true });
        }
        if (typeof announcer.announce === 'function') {
          return announcer.announce(message, { politeness: 'polite', force: true });
        }
      } catch (_) {
        return false;
      }
      return false;
    }

    function onMediaChange(event) {
      if (destroyed) return;
      const nextOs = !!(event && typeof event.matches === 'boolean' ? event.matches : (mql && mql.matches));
      if (nextOs === osReduced) return;
      const prevReduced = computeReduced();
      osReduced = nextOs;
      mirrorToDocument();
      if (prevReduced !== computeReduced()) {
        notify();
      }
    }

    function setupMediaQuery() {
      if (!win || typeof win.matchMedia !== 'function') return;
      try {
        mql = win.matchMedia(MEDIA_QUERY);
        if (!mql) return;
        osReduced = !!mql.matches;
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', onMediaChange);
          mqlListenerType = 'modern';
        } else if (typeof mql.addListener === 'function') {
          mql.addListener(onMediaChange);
          mqlListenerType = 'legacy';
        }
      } catch (_) {
        mql = null;
        mqlListenerType = null;
        osReduced = false;
      }
    }

    function getMode() {
      return mode;
    }

    function prefersReducedMotion() {
      return computeReduced();
    }

    function ambientClock(value) {
      if (computeReduced()) return 0;
      return typeof value === 'number' && Number.isFinite(value) ? value : 0;
    }

    function flashSafePulse(elapsedSeconds, hz) {
      if (computeReduced()) return 0;
      const requestedHz = typeof hz === 'number' && Number.isFinite(hz) ? hz : MAX_FLASH_SAFE_HZ;
      if (requestedHz <= 0) return 0;
      const safeHz = Math.min(requestedHz, MAX_FLASH_SAFE_HZ);
      const t = typeof elapsedSeconds === 'number' && Number.isFinite(elapsedSeconds) && elapsedSeconds > 0
        ? elapsedSeconds
        : 0;
      return Math.floor(t * safeHz * 2) % 2;
    }

    function setMode(nextMode, setOpts) {
      if (!isValidMode(nextMode)) return false;
      const cfg = setOpts || {};
      const prevMode = mode;
      const prevReduced = computeReduced();
      mode = nextMode;
      writeStoredMode(storage, storageKey, mode);
      mirrorToDocument();
      if (mode !== prevMode || computeReduced() !== prevReduced) {
        notify();
      }
      if (cfg.announce) {
        announceState(cfg.message);
      }
      return true;
    }

    function toggleReducedMotion(toggleOpts) {
      const nextMode = computeReduced() ? 'full' : 'reduce';
      setMode(nextMode, toggleOpts);
      return computeReduced();
    }

    function subscribe(listener) {
      if (typeof listener !== 'function') {
        return function noopUnsubscribe() {};
      }
      listeners.add(listener);
      let active = true;
      return function unsubscribe() {
        if (!active) return;
        active = false;
        listeners.delete(listener);
      };
    }

    function findLabelElement(btn, syncOpts) {
      if (syncOpts && syncOpts.labelEl) return syncOpts.labelEl;
      if (!btn) return null;
      try {
        if (typeof btn.querySelector === 'function') {
          const found = btn.querySelector('[data-motion-label]');
          if (found) return found;
        }
        if (doc && typeof doc.getElementById === 'function' && btn.id === 'motion-toggle') {
          const byId = doc.getElementById('motion-toggle-label');
          if (byId) return byId;
        }
      } catch (_) {
        return null;
      }
      return null;
    }

    function syncToggleButton(btn, syncOpts) {
      const cfg = syncOpts || {};
      const reduced = computeReduced();
      const reducedLabel = typeof cfg.reducedLabel === 'string' ? cfg.reducedLabel : 'Motion reduced';
      const fullLabel = typeof cfg.fullLabel === 'string' ? cfg.fullLabel : 'Reduce motion';
      const nextLabel = reduced ? reducedLabel : fullLabel;

      if (btn) {
        try {
          if (typeof btn.setAttribute === 'function') {
            btn.setAttribute('aria-pressed', String(reduced));
            btn.setAttribute('data-motion-mode', mode);
          }
          const labelEl = findLabelElement(btn, cfg);
          if (labelEl) {
            labelEl.textContent = nextLabel;
          } else if (cfg.updateTextContent) {
            btn.textContent = nextLabel;
          }
        } catch (_) {
          // Defensive: ignore throwing button nodes.
        }
      }
      if (cfg.announce) {
        announceState(cfg.message);
      }
      return reduced;
    }

    function bindToggleButton(btn, bindOpts) {
      if (!btn || typeof btn.addEventListener !== 'function') {
        return function noopUnbind() {};
      }
      const cfg = bindOpts || {};
      syncToggleButton(btn, Object.assign({}, cfg, { announce: false }));

      function onClick() {
        toggleReducedMotion({ announce: cfg.announce !== false, message: cfg.message });
      }

      btn.addEventListener('click', onClick);
      const unsubscribe = subscribe(() => {
        syncToggleButton(btn, Object.assign({}, cfg, { announce: false }));
      });

      if (boundButtons) boundButtons.add(btn);
      let active = true;
      return function unbind() {
        if (!active) return;
        active = false;
        unsubscribe();
        if (typeof btn.removeEventListener === 'function') {
          btn.removeEventListener('click', onClick);
        }
        if (boundButtons) boundButtons.delete(btn);
      };
    }

    function bindDomToggles() {
      if (!doc) return;
      const targets = [];
      try {
        if (typeof doc.querySelectorAll === 'function') {
          const nodes = doc.querySelectorAll('[data-motion-toggle]');
          for (let i = 0; i < nodes.length; i++) targets.push(nodes[i]);
        }
        if (typeof doc.getElementById === 'function') {
          const byId = doc.getElementById('motion-toggle');
          if (byId && targets.indexOf(byId) === -1) targets.push(byId);
        }
      } catch (_) {
        // Defensive: ignore throwing DOM queries.
      }
      for (let i = 0; i < targets.length; i++) {
        const el = targets[i];
        if (!el || (boundButtons && boundButtons.has(el))) continue;
        autoUnbinds.push(bindToggleButton(el));
      }
    }

    function init() {
      mirrorToDocument();
      bindDomToggles();
      return getStateSnapshot();
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      if (mql) {
        try {
          if (mqlListenerType === 'modern' && typeof mql.removeEventListener === 'function') {
            mql.removeEventListener('change', onMediaChange);
          } else if (mqlListenerType === 'legacy' && typeof mql.removeListener === 'function') {
            mql.removeListener(onMediaChange);
          }
        } catch (_) {
          // Best-effort cleanup.
        }
      }
      while (autoUnbinds.length > 0) {
        const fn = autoUnbinds.pop();
        try { fn(); } catch (_) { /* best-effort */ }
      }
      listeners.clear();
    }

    setupMediaQuery();
    mirrorToDocument();

    return {
      STORAGE_KEY: storageKey,
      MODES,
      MAX_FLASH_SAFE_HZ,
      getMode,
      setMode,
      prefersReducedMotion,
      ambientClock,
      flashSafePulse,
      toggleReducedMotion,
      subscribe,
      syncToggleButton,
      bindToggleButton,
      init,
      destroy,
    };
  }

  const defaultController = createMotionSafety();
  const api = {
    STORAGE_KEY,
    MODES,
    MAX_FLASH_SAFE_HZ,
    createMotionSafety,
    getMode: defaultController.getMode,
    setMode: defaultController.setMode,
    prefersReducedMotion: defaultController.prefersReducedMotion,
    ambientClock: defaultController.ambientClock,
    flashSafePulse: defaultController.flashSafePulse,
    toggleReducedMotion: defaultController.toggleReducedMotion,
    subscribe: defaultController.subscribe,
    syncToggleButton: defaultController.syncToggleButton,
    bindToggleButton: defaultController.bindToggleButton,
    init: defaultController.init,
    destroy: defaultController.destroy,
  };

  try {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => defaultController.init(), { once: true });
      } else {
        defaultController.init();
      }
    }
  } catch (_) {
    // Defensive: ignore DOM bootstrap errors so module load never breaks gameplay.
  }

  if (root) {
    root.ConductedMotionSafety = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
