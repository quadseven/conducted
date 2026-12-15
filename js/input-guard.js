// Shared zero-dependency keyboard input guard for Conducted (Copper Version,
// Runaway Junction, and Grand Transit).
// Skips game key capture on editable targets, open modal dialogs, modifier-key
// shortcuts, and focused interactive controls (including nested SVG/span nodes
// via closest()), and provides a shared focus-loss key-release helper.
// Follows the UMD pattern of js/a11y-announcer.js (window.ConductedInputGuard
// in browsers and module.exports in Node tests).
(function (root) {
  'use strict';

  const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
  const INTERACTIVE_ROLES = new Set(['button', 'link', 'menuitem', 'tab', 'checkbox', 'switch']);
  const EDITABLE_SELECTOR =
    'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable]:not([contenteditable="false"])';
  const INTERACTIVE_SELECTOR =
    'button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="switch"]';
  const OPEN_MODAL_SELECTOR =
    '[role="dialog"]:not(.hidden), [aria-modal="true"]:not(.hidden), .modal:not(.hidden), dialog[open]';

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

  // Returns true when a global game keydown handler may capture the event and
  // call preventDefault(). Returns false for modifier shortcuts, editable
  // targets, open modal dialogs, and focused interactive controls.
  function shouldCaptureKey(event, options) {
    if (!event) return true;
    if (hasModifierKey(event)) return false;

    const opts = options || {};
    const target = normalizeElement(event.target);
    const doc = resolveDocument(event, opts.document);
    let active = null;
    if (doc) {
      try {
        active = normalizeElement(doc.activeElement);
      } catch (_) {
        active = null;
      }
    }

    if (isEditableTarget(target) || isEditableTarget(active)) return false;
    if (hasOpenModal(doc, target) || (active && hasOpenModal(null, active))) return false;

    if (isInteractiveControl(target) || isInteractiveControl(active)) {
      if (opts.activationOnly) return !isActivationKey(event);
      return false;
    }

    return true;
  }

  function shouldIgnoreEvent(event, options) {
    return !shouldCaptureKey(event, options);
  }

  // Binds window blur, window pagehide, and document visibilitychange (when
  // document.hidden is true) so held keys are always released on focus loss.
  // Returns an unbind() cleanup function.
  function bindReleaseOnFocusLoss(onRelease, options) {
    if (typeof onRelease !== 'function') {
      return function noopUnbind() {};
    }
    const opts = options || {};
    const win = opts.window !== undefined
      ? opts.window
      : (typeof window !== 'undefined' ? window : null);
    const doc = opts.document !== undefined
      ? opts.document
      : (win && win.document) || (typeof document !== 'undefined' ? document : null);

    const handleRelease = function () {
      onRelease();
    };
    const handleVisibilityChange = function () {
      if (doc && (doc.hidden || doc.visibilityState === 'hidden')) {
        onRelease();
      }
    };

    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('blur', handleRelease);
      win.addEventListener('pagehide', handleRelease);
    }
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return function unbind() {
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('blur', handleRelease);
        win.removeEventListener('pagehide', handleRelease);
      }
      if (doc && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }

  const api = {
    EDITABLE_SELECTOR,
    INTERACTIVE_SELECTOR,
    OPEN_MODAL_SELECTOR,
    hasModifierKey,
    isActivationKey,
    isEditableTarget,
    isInteractiveControl,
    hasOpenModal,
    shouldCaptureKey,
    shouldIgnoreEvent,
    bindReleaseOnFocusLoss,
  };

  if (root) {
    root.ConductedInputGuard = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
