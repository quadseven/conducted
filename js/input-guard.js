// Shared zero-dependency keyboard input guard for Conducted (Copper Version,
// Runaway Junction, and Grand Transit).
// Skips game key capture on editable targets, open modal dialogs, modifier-key
// shortcuts, focused interactive controls (including nested SVG/span nodes via
// closest()), and disabled single-character shortcuts (WCAG 2.2 SC 2.1.4 / G217),
// and provides a shared focus-loss key-release helper plus header toggle binding.
// Follows the UMD pattern of js/a11y-announcer.js and js/shared/motion-safety.js
// (window.ConductedInputGuard in browsers and module.exports in Node tests).
(function (root) {
  'use strict';

  const STORAGE_KEY = 'conducted.charShortcutsEnabled';
  const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
  const INTERACTIVE_ROLES = new Set(['button', 'link', 'menuitem', 'tab', 'checkbox', 'switch']);
  const EDITABLE_SELECTOR =
    'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable]:not([contenteditable="false"])';
  const INTERACTIVE_SELECTOR =
    'button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="switch"]';
  const OPEN_MODAL_SELECTOR =
    '[role="dialog"]:not(.hidden), [aria-modal="true"]:not(.hidden), .modal:not(.hidden), dialog[open]';
  const CHARACTER_KEY_CODES = new Set([
    'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash',
    'IntlBackslash', 'IntlRo', 'IntlYen', 'Semicolon', 'Quote',
    'Backquote', 'Comma', 'Period', 'Slash',
    'NumpadDecimal', 'NumpadAdd', 'NumpadSubtract', 'NumpadMultiply',
    'NumpadDivide', 'NumpadEqual', 'NumpadComma',
  ]);
  const FALLBACK_KEY_NAMES = new Set(['Dead', 'Unidentified', 'Process']);

  function normalizeElement(el) {
    if (!el || typeof el !== 'object') return null;
    if (el.nodeType === 3) return el.parentElement || el.parentNode || null;
    return el;
  }

  function safeClosest(el, selector) {
    if (!el || typeof el.closest !== 'function') return null;
    try {
      return el.closest(selector);
    } catch (_) {
      return null;
    }
  }

  function safeGetAttribute(el, name) {
    if (!el || typeof el.getAttribute !== 'function') return null;
    try {
      return el.getAttribute(name);
    } catch (_) {
      return null;
    }
  }

  function hasModifierKey(event) {
    return Boolean(event && (event.ctrlKey || event.metaKey || event.altKey));
  }

  function isActivationKey(event) {
    if (!event) return false;
    return event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar' ||
      event.code === 'Enter' || event.code === 'Space';
  }

  function isCharacterKeyCode(code) {
    if (typeof code !== 'string' || !code) return false;
    if (/^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/.test(code)) return true;
    return CHARACTER_KEY_CODES.has(code);
  }

  // Returns true for single-character printable key shortcuts (letters, digits,
  // punctuation, symbols) while excluding modifier chords and non-character keys
  // such as Arrow*, Enter, Space, Backspace, Escape, Shift, Tab, and F-keys.
  function isCharacterShortcutEvent(event) {
    if (!event || hasModifierKey(event)) return false;

    const key = typeof event.key === 'string' ? event.key : '';
    if (key.length > 0 && !FALLBACK_KEY_NAMES.has(key)) {
      if (key === ' ' || key === 'Spacebar') return false;
      const chars = Array.from(key);
      if (chars.length === 1) {
        const cp = chars[0].codePointAt(0);
        // Exclude ASCII control characters (0x00-0x1F, 0x7F) and whitespace.
        if (cp <= 0x20 || cp === 0x7f) return false;
        if (/^\s$/.test(chars[0])) return false;
        return true;
      }
      return false;
    }

    return isCharacterKeyCode(event.code);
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

  function readStoredEnabled(storage, key) {
    if (!storage || typeof storage.getItem !== 'function') return true;
    try {
      const raw = storage.getItem(key);
      if (raw === 'false' || raw === '0') return false;
      if (raw === 'true' || raw === '1') return true;
      return true;
    } catch (_) {
      return true;
    }
  }

  function writeStoredEnabled(storage, key, enabled) {
    if (!storage || typeof storage.setItem !== 'function') return false;
    try {
      storage.setItem(key, enabled ? 'true' : 'false');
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

  function isEditableTarget(target) {
    const el = normalizeElement(target);
    if (!el) return false;
    const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
    if (EDITABLE_TAGS.has(tag)) return true;
    if (el.isContentEditable === true) return true;
    const ce = safeGetAttribute(el, 'contenteditable');
    if (ce !== null && ce !== undefined && String(ce).toLowerCase() !== 'false') return true;
    return Boolean(safeClosest(el, EDITABLE_SELECTOR));
  }

  function isInteractiveControl(target) {
    const el = normalizeElement(target);
    if (!el) return false;
    const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
    if (tag === 'BUTTON' || tag === 'SUMMARY') return true;
    if (tag === 'A') {
      if (typeof el.hasAttribute === 'function') {
        try {
          if (el.hasAttribute('href')) return true;
        } catch (_) { /* ignore */ }
      } else {
        const href = safeGetAttribute(el, 'href');
        if (href !== null || typeof el.getAttribute !== 'function' || el.href !== undefined) return true;
        // Minimal Node test mocks often create <a> without href attributes.
        return true;
      }
    }
    const role = safeGetAttribute(el, 'role');
    if (role && INTERACTIVE_ROLES.has(String(role).toLowerCase())) return true;
    return Boolean(safeClosest(el, INTERACTIVE_SELECTOR));
  }

  function resolveDocument(event, docOverride) {
    if (docOverride) return docOverride;
    const target = event && normalizeElement(event.target);
    if (target && target.ownerDocument) return target.ownerDocument;
    return typeof document !== 'undefined' ? document : null;
  }

  function hasOpenModal(doc, target) {
    const el = normalizeElement(target);
    if (el && safeClosest(el, OPEN_MODAL_SELECTOR)) return true;
    if (!doc || typeof doc.querySelector !== 'function') return false;
    try {
      return Boolean(doc.querySelector(OPEN_MODAL_SELECTOR));
    } catch (_) {
      return false;
    }
  }

  function createInputGuard(options) {
    const opts = options || {};
    const win = Object.prototype.hasOwnProperty.call(opts, 'window')
      ? opts.window
      : (root || (typeof window !== 'undefined' ? window : null));
    const doc = Object.prototype.hasOwnProperty.call(opts, 'document')
      ? opts.document
      : (win && win.document ? win.document : (typeof document !== 'undefined' ? document : null));
    const storageKey = typeof opts.storageKey === 'string' && opts.storageKey ? opts.storageKey : STORAGE_KEY;
    const storage = resolveStorage(win, opts);

    let charShortcutsEnabled = readStoredEnabled(storage, storageKey);
    const listeners = new Set();
    const releaseCallbacks = new Set();
    const boundButtons = typeof WeakSet === 'function' ? new WeakSet() : null;
    const autoUnbinds = [];

    function mirrorToDocument() {
      if (!doc) return;
      const value = charShortcutsEnabled ? 'on' : 'off';
      try {
        const el = doc.documentElement;
        if (!el) return;
        if (el.dataset && typeof el.dataset === 'object') {
          el.dataset.charShortcuts = value;
        } else if (typeof el.setAttribute === 'function') {
          el.setAttribute('data-char-shortcuts', value);
        }
      } catch (_) {
        // Defensive: ignore throwing DOM nodes.
      }
    }

    function getStateSnapshot() {
      return {
        characterShortcutsEnabled: charShortcutsEnabled,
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

    function releaseHeldKeys() {
      for (const fn of Array.from(releaseCallbacks)) {
        try {
          fn();
        } catch (_) {
          // Isolate release callback errors.
        }
      }
    }

    function announceState(explicitMessage) {
      const message = explicitMessage || (
        charShortcutsEnabled
          ? 'Character key shortcuts enabled'
          : 'Character key shortcuts disabled. Arrow keys, Enter, Space, and Escape remain active.'
      );
      const announcer = resolveAnnouncer(win, opts);
      if (announcer) {
        try {
          if (typeof announcer.announcePolite === 'function') {
            return announcer.announcePolite(message, { force: true });
          }
          if (typeof announcer.announce === 'function') {
            return announcer.announce(message, { politeness: 'polite', force: true });
          }
        } catch (_) {
          // Fall through to polite live-region element fallback.
        }
      }
      if (doc) {
        try {
          let region = null;
          if (typeof doc.getElementById === 'function') {
            region = doc.getElementById('rj-msg') || doc.getElementById('a11y-live-polite');
          }
          if (!region && typeof doc.querySelector === 'function') {
            region = doc.querySelector('[role="status"][aria-live="polite"]');
          }
          if (region) {
            region.textContent = message;
            return true;
          }
        } catch (_) {
          return false;
        }
      }
      return false;
    }

    function areCharacterShortcutsEnabled() {
      return charShortcutsEnabled;
    }

    function setCharacterShortcutsEnabled(enabled, setOpts) {
      const next = Boolean(enabled);
      const cfg = setOpts || {};
      const prev = charShortcutsEnabled;
      charShortcutsEnabled = next;
      writeStoredEnabled(storage, storageKey, charShortcutsEnabled);
      mirrorToDocument();
      if (prev && !charShortcutsEnabled) {
        releaseHeldKeys();
      }
      if (prev !== charShortcutsEnabled) {
        notify();
      }
      if (cfg.announce) {
        announceState(cfg.message);
      }
      return charShortcutsEnabled;
    }

    function toggleCharacterShortcuts(toggleOpts) {
      return setCharacterShortcutsEnabled(!charShortcutsEnabled, toggleOpts);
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
          const found = btn.querySelector('[data-shortcut-label]');
          if (found) return found;
        }
        if (doc && typeof doc.getElementById === 'function' && btn.id === 'shortcut-toggle') {
          const byId = doc.getElementById('shortcut-toggle-label');
          if (byId) return byId;
        }
      } catch (_) {
        return null;
      }
      return null;
    }

    function syncToggleButton(btn, syncOpts) {
      const cfg = syncOpts || {};
      const enabled = charShortcutsEnabled;
      const enabledLabel = typeof cfg.enabledLabel === 'string' ? cfg.enabledLabel : 'Shortcuts: On';
      const disabledLabel = typeof cfg.disabledLabel === 'string' ? cfg.disabledLabel : 'Shortcuts: Off';
      const nextLabel = enabled ? enabledLabel : disabledLabel;

      if (btn) {
        try {
          if (typeof btn.setAttribute === 'function') {
            btn.setAttribute('aria-pressed', String(enabled));
            btn.setAttribute('data-shortcut-state', enabled ? 'on' : 'off');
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
      return enabled;
    }

    function bindToggleButton(btn, bindOpts) {
      if (!btn || typeof btn.addEventListener !== 'function') {
        return function noopUnbind() {};
      }
      const cfg = bindOpts || {};
      syncToggleButton(btn, Object.assign({}, cfg, { announce: false }));

      function onClick() {
        toggleCharacterShortcuts({ announce: cfg.announce !== false, message: cfg.message });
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

    function bindToggleControls() {
      if (!doc) return;
      const targets = [];
      try {
        if (typeof doc.querySelectorAll === 'function') {
          const nodes = doc.querySelectorAll('[data-shortcut-toggle]');
          for (let i = 0; i < nodes.length; i++) targets.push(nodes[i]);
        }
        if (typeof doc.getElementById === 'function') {
          const byId = doc.getElementById('shortcut-toggle');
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
      bindToggleControls();
      return getStateSnapshot();
    }

    function destroy() {
      while (autoUnbinds.length > 0) {
        const fn = autoUnbinds.pop();
        try { fn(); } catch (_) { /* best-effort */ }
      }
      listeners.clear();
      releaseCallbacks.clear();
    }

    // Returns true when a global game keydown handler may capture the event and
    // call preventDefault(). Returns false for modifier shortcuts, disabled
    // single-character shortcuts, editable targets, open modal dialogs, and
    // focused interactive controls.
    function shouldCaptureKey(event, captureOpts) {
      if (!event) return true;
      if (hasModifierKey(event)) return false;
      if (!charShortcutsEnabled && isCharacterShortcutEvent(event)) return false;

      const cOpts = captureOpts || {};
      const target = normalizeElement(event.target);
      const targetDoc = resolveDocument(event, cOpts.document);
      let active = null;
      if (targetDoc) {
        try {
          active = normalizeElement(targetDoc.activeElement);
        } catch (_) {
          active = null;
        }
      }

      if (isEditableTarget(target) || isEditableTarget(active)) return false;
      if (hasOpenModal(targetDoc, target) || (active && hasOpenModal(null, active))) return false;

      if (isInteractiveControl(target) || isInteractiveControl(active)) {
        if (cOpts.activationOnly) return !isActivationKey(event);
        return false;
      }

      return true;
    }

    function shouldIgnoreEvent(event, captureOpts) {
      return !shouldCaptureKey(event, captureOpts);
    }

    // Binds window blur, window pagehide, and document visibilitychange (when
    // document.hidden is true) so held keys are always released on focus loss
    // and when single-character shortcuts are disabled mid-hold.
    // Returns an unbind() cleanup function.
    function bindReleaseOnFocusLoss(onRelease, releaseOpts) {
      if (typeof onRelease !== 'function') {
        return function noopUnbind() {};
      }
      const rOpts = releaseOpts || {};
      const targetWin = rOpts.window !== undefined
        ? rOpts.window
        : (win || (typeof window !== 'undefined' ? window : null));
      const targetDoc = rOpts.document !== undefined
        ? rOpts.document
        : (targetWin && targetWin.document) || doc || (typeof document !== 'undefined' ? document : null);

      const handleRelease = function () {
        onRelease();
      };
      const handleVisibilityChange = function () {
        if (targetDoc && (targetDoc.hidden || targetDoc.visibilityState === 'hidden')) {
          onRelease();
        }
      };

      releaseCallbacks.add(onRelease);

      if (targetWin && typeof targetWin.addEventListener === 'function') {
        targetWin.addEventListener('blur', handleRelease);
        targetWin.addEventListener('pagehide', handleRelease);
      }
      if (targetDoc && typeof targetDoc.addEventListener === 'function') {
        targetDoc.addEventListener('visibilitychange', handleVisibilityChange);
      }

      return function unbind() {
        releaseCallbacks.delete(onRelease);
        if (targetWin && typeof targetWin.removeEventListener === 'function') {
          targetWin.removeEventListener('blur', handleRelease);
          targetWin.removeEventListener('pagehide', handleRelease);
        }
        if (targetDoc && typeof targetDoc.removeEventListener === 'function') {
          targetDoc.removeEventListener('visibilitychange', handleVisibilityChange);
        }
      };
    }

    mirrorToDocument();

    return {
      STORAGE_KEY: storageKey,
      EDITABLE_SELECTOR,
      INTERACTIVE_SELECTOR,
      OPEN_MODAL_SELECTOR,
      hasModifierKey,
      isActivationKey,
      isCharacterShortcutEvent,
      isEditableTarget,
      isInteractiveControl,
      hasOpenModal,
      areCharacterShortcutsEnabled,
      setCharacterShortcutsEnabled,
      toggleCharacterShortcuts,
      subscribe,
      syncToggleButton,
      bindToggleButton,
      bindToggleControls,
      init,
      destroy,
      shouldCaptureKey,
      shouldIgnoreEvent,
      bindReleaseOnFocusLoss,
    };
  }

  const defaultGuard = createInputGuard();
  const api = {
    STORAGE_KEY,
    EDITABLE_SELECTOR,
    INTERACTIVE_SELECTOR,
    OPEN_MODAL_SELECTOR,
    createInputGuard,
    hasModifierKey,
    isActivationKey,
    isCharacterShortcutEvent,
    isEditableTarget,
    isInteractiveControl,
    hasOpenModal,
    areCharacterShortcutsEnabled: defaultGuard.areCharacterShortcutsEnabled,
    setCharacterShortcutsEnabled: defaultGuard.setCharacterShortcutsEnabled,
    toggleCharacterShortcuts: defaultGuard.toggleCharacterShortcuts,
    subscribe: defaultGuard.subscribe,
    syncToggleButton: defaultGuard.syncToggleButton,
    bindToggleButton: defaultGuard.bindToggleButton,
    bindToggleControls: defaultGuard.bindToggleControls,
    init: defaultGuard.init,
    destroy: defaultGuard.destroy,
    shouldCaptureKey: defaultGuard.shouldCaptureKey,
    shouldIgnoreEvent: defaultGuard.shouldIgnoreEvent,
    bindReleaseOnFocusLoss: defaultGuard.bindReleaseOnFocusLoss,
  };

  try {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => defaultGuard.init(), { once: true });
      } else {
        defaultGuard.init();
      }
    }
  } catch (_) {
    // Defensive: ignore DOM bootstrap errors so module load never breaks gameplay.
  }

  if (root) {
    root.ConductedInputGuard = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
