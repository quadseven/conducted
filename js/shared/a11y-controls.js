// Shared keyboard and touch accessibility primitives for Conducted.
// Exposes window.ConductedA11y in browsers and module.exports in Node tests.
// Plain no-build-step JavaScript; all DOM lookups are guarded defensively.
(function (root) {
  'use strict';

  const INTERACTIVE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A']);
  const INTERACTIVE_SELECTOR =
    'input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="button"]';
  const OPEN_DIALOG_SELECTOR = '[role="dialog"]:not(.hidden), dialog[open]';

  function safeClosest(el, selector) {
    if (!el || typeof el.closest !== 'function') return null;
    try { return el.closest(selector); } catch (_) { return null; }
  }

  function safeGetAttribute(el, name) {
    if (!el || typeof el.getAttribute !== 'function') return null;
    try { return el.getAttribute(name); } catch (_) { return null; }
  }

  function isInteractiveControl(el) {
    if (!el || typeof el !== 'object') return false;
    const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
    if (INTERACTIVE_TAGS.has(tag) || el.isContentEditable === true) return true;
    const ce = safeGetAttribute(el, 'contenteditable');
    if (ce !== null && ce !== undefined && String(ce).toLowerCase() !== 'false') return true;
    const role = safeGetAttribute(el, 'role');
    if (role && String(role).toLowerCase() === 'button') return true;
    return Boolean(safeClosest(el, INTERACTIVE_SELECTOR) || safeClosest(el, OPEN_DIALOG_SELECTOR));
  }

  function hasOpenDialog(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return false;
    try { return Boolean(doc.querySelector(OPEN_DIALOG_SELECTOR)); } catch (_) { return false; }
  }

  function resolveDocument(event, docOverride) {
    if (docOverride) return docOverride;
    if (event && event.target && event.target.ownerDocument) return event.target.ownerDocument;
    return typeof document !== 'undefined' ? document : null;
  }

  // Returns false when event.target or document.activeElement is an interactive
  // control or when an open dialog is present, so native keyboard behavior works.
  function shouldCaptureGameKey(event, docOverride) {
    if (event && isInteractiveControl(event.target)) return false;
    const doc = resolveDocument(event, docOverride);
    if (doc) {
      let active = null;
      try { active = doc.activeElement || null; } catch (_) { active = null; }
      if (active && isInteractiveControl(active)) return false;
      if (hasOpenDialog(doc)) return false;
    }
    return true;
  }

  function isActivationKey(event) {
    if (!event) return false;
    return event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar' ||
      event.code === 'Enter' || event.code === 'Space';
  }

  // Unifies pointer events (pointerdown/up/cancel/lostpointercapture) with
  // keyboard activation (Enter/Space keydown/keyup) and blur release.
  // Returns a cleanup/unbind function.
  function bindAccessibleControl(element, handlers) {
    if (!element || typeof element.addEventListener !== 'function') {
      return function noopUnbind() {};
    }
    const cfg = handlers || {};
    const onPress = typeof cfg.onPress === 'function' ? cfg.onPress : null;
    const onRelease = typeof cfg.onRelease === 'function' ? cfg.onRelease : null;
    const preventDefault = cfg.preventDefault !== false;
    const capturePointer = cfg.capturePointer !== false;

    const activePointers = new Set();
    let keyActive = false;

    const pointerKey = e => (e && e.pointerId !== undefined ? e.pointerId : 'mouse');

    function onPointerDown(e) {
      if (e && e.pointerType === 'mouse' && typeof e.button === 'number' && e.button !== 0) return;
      if (preventDefault && e && typeof e.preventDefault === 'function') e.preventDefault();
      if (capturePointer && e && e.pointerId !== undefined && typeof element.setPointerCapture === 'function') {
        try { element.setPointerCapture(e.pointerId); } catch (_) { /* best-effort */ }
      }
      const wasActive = activePointers.size > 0 || keyActive;
      activePointers.add(pointerKey(e));
      if (!wasActive && onPress) onPress(e, { source: 'pointer', pointerId: e && e.pointerId });
    }

    function releasePointer(e) {
      const pid = pointerKey(e);
      if (activePointers.has(pid)) {
        activePointers.delete(pid);
      } else if (e && e.type === 'lostpointercapture' && e.pointerId === undefined && activePointers.size > 0) {
        activePointers.clear();
      } else {
        return;
      }
      if (activePointers.size === 0 && !keyActive && onRelease) {
        onRelease(e, { source: 'pointer', pointerId: e && e.pointerId });
      }
    }

    function onKeyDown(e) {
      if (!isActivationKey(e)) return;
      if (preventDefault && typeof e.preventDefault === 'function') e.preventDefault();
      if (e.repeat || keyActive) return;
      const wasActive = activePointers.size > 0 || keyActive;
      keyActive = true;
      if (!wasActive && onPress) onPress(e, { source: 'keyboard', key: e.key || e.code });
    }

    function onKeyUp(e) {
      if (!isActivationKey(e)) return;
      if (preventDefault && typeof e.preventDefault === 'function') e.preventDefault();
      if (!keyActive) return;
      keyActive = false;
      if (activePointers.size === 0 && onRelease) onRelease(e, { source: 'keyboard', key: e.key || e.code });
    }

    function onBlur(e) {
      if (!keyActive && activePointers.size === 0) return;
      keyActive = false;
      activePointers.clear();
      if (onRelease) onRelease(e, { source: 'blur' });
    }

    element.addEventListener('pointerdown', onPointerDown, { passive: false });
    element.addEventListener('pointerup', releasePointer);
    element.addEventListener('pointercancel', releasePointer);
    element.addEventListener('lostpointercapture', releasePointer);
    element.addEventListener('keydown', onKeyDown);
    element.addEventListener('keyup', onKeyUp);
    element.addEventListener('blur', onBlur);

    return function unbind() {
      activePointers.clear();
      keyActive = false;
      if (typeof element.removeEventListener !== 'function') return;
      element.removeEventListener('pointerdown', onPointerDown, { passive: false });
      element.removeEventListener('pointerup', releasePointer);
      element.removeEventListener('pointercancel', releasePointer);
      element.removeEventListener('lostpointercapture', releasePointer);
      element.removeEventListener('keydown', onKeyDown);
      element.removeEventListener('keyup', onKeyUp);
      element.removeEventListener('blur', onBlur);
    };
  }

  const api = { shouldCaptureGameKey, bindAccessibleControl };
  if (root) root.ConductedA11y = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
