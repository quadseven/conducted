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

  const FOCUSABLE_SELECTOR =
    'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
    'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), ' +
    '[contenteditable]:not([contenteditable="false"])';

  function safeFocus(el) {
    if (!el || typeof el.focus !== 'function') return false;
    try { el.focus(); return true; } catch (_) { return false; }
  }

  function isVisible(el) {
    if (!el || el.disabled || el.hidden === true || safeGetAttribute(el, 'aria-hidden') === 'true') return false;
    if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('hidden')) return false;
    return !(el.style && (el.style.display === 'none' || el.style.visibility === 'hidden'));
  }

  function getFocusables(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return [];
    let nodes;
    try { nodes = container.querySelectorAll(FOCUSABLE_SELECTOR); } catch (_) { return []; }
    const out = [];
    for (let i = 0; i < nodes.length; i++) if (isVisible(nodes[i])) out.push(nodes[i]);
    return out;
  }

  // Accessible dialog controller: focus placement, Tab/Shift+Tab trap, Escape &
  // backdrop close, inert (with aria-hidden fallback), and trigger focus restore.
  function createModalController(modalEl, options) {
    if (!modalEl || typeof modalEl !== 'object') {
      return { open() {}, close() {}, isOpen() { return false; }, destroy() {} };
    }
    const cfg = options || {};
    const hiddenClass = typeof cfg.hiddenClass === 'string' ? cfg.hiddenClass : 'hidden';
    const closeOnEscape = cfg.closeOnEscape !== false;
    const closeOnBackdrop = cfg.closeOnBackdrop !== false;
    const doc = cfg.document || modalEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const keyTarget = doc && typeof doc.addEventListener === 'function' ? doc : modalEl;

    let openState = false, triggerEl = null;
    let inertApplied = false, prevInert = false;
    let ariaHiddenApplied = false, prevAriaHidden = null;

    function focusInitial(openOpts) {
      const preferred = (openOpts && openOpts.initialFocusEl) || cfg.initialFocusEl || null;
      if (preferred && isVisible(preferred) && safeFocus(preferred)) return;
      const focusables = getFocusables(modalEl);
      if (focusables.length > 0 && safeFocus(focusables[0])) return;
      if (safeGetAttribute(modalEl, 'tabindex') === null && typeof modalEl.setAttribute === 'function') {
        modalEl.setAttribute('tabindex', '-1');
      }
      safeFocus(modalEl);
    }

    function onKeyDown(e) {
      if (!openState || !e) return;
      if (closeOnEscape && (e.key === 'Escape' || e.key === 'Esc')) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        close();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusables = getFocusables(modalEl);
      if (focusables.length === 0) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        safeFocus(modalEl);
        return;
      }
      const first = focusables[0], last = focusables[focusables.length - 1];
      let active = null;
      try { active = (doc && doc.activeElement) || e.target || null; } catch (_) { active = e.target || null; }
      const wrapTo = e.shiftKey
        ? ((active === first || focusables.indexOf(active) === -1) ? last : null)
        : ((active === last || focusables.indexOf(active) === -1) ? first : null);
      if (wrapTo) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        safeFocus(wrapTo);
      }
    }

    function onBackdropClick(e) {
      if (openState && closeOnBackdrop && e && e.target === modalEl) close();
    }

    function open(openOpts) {
      if (openState) { focusInitial(openOpts); return; }
      const opts = openOpts || {};
      let docActive = null;
      if (doc) { try { docActive = doc.activeElement || null; } catch (_) { docActive = null; } }
      triggerEl = opts.triggerEl || cfg.triggerEl || docActive || null;
      openState = true;

      if (modalEl.classList && typeof modalEl.classList.remove === 'function') modalEl.classList.remove(hiddenClass);
      const bg = cfg.backgroundEl || null;
      inertApplied = false;
      ariaHiddenApplied = false;
      if (bg && 'inert' in bg) {
        prevInert = Boolean(bg.inert);
        try { bg.inert = true; inertApplied = true; } catch (_) { /* fall back to aria-hidden */ }
      }
      if (bg && !inertApplied && typeof bg.setAttribute === 'function') {
        prevAriaHidden = safeGetAttribute(bg, 'aria-hidden');
        bg.setAttribute('aria-hidden', 'true');
        ariaHiddenApplied = true;
      }
      if (keyTarget && typeof keyTarget.addEventListener === 'function') keyTarget.addEventListener('keydown', onKeyDown);
      if (closeOnBackdrop && typeof modalEl.addEventListener === 'function') modalEl.addEventListener('click', onBackdropClick);
      focusInitial(opts);
    }

    function close() {
      if (!openState) return;
      openState = false;

      if (modalEl.classList && typeof modalEl.classList.add === 'function') modalEl.classList.add(hiddenClass);
      if (keyTarget && typeof keyTarget.removeEventListener === 'function') keyTarget.removeEventListener('keydown', onKeyDown);
      if (closeOnBackdrop && typeof modalEl.removeEventListener === 'function') modalEl.removeEventListener('click', onBackdropClick);

      const bg = cfg.backgroundEl || null;
      if (bg && inertApplied) {
        try { bg.inert = prevInert; } catch (_) { /* best-effort */ }
      } else if (bg && ariaHiddenApplied) {
        if (prevAriaHidden === null && typeof bg.removeAttribute === 'function') bg.removeAttribute('aria-hidden');
        else if (prevAriaHidden !== null && typeof bg.setAttribute === 'function') bg.setAttribute('aria-hidden', prevAriaHidden);
      }
      inertApplied = false;
      ariaHiddenApplied = false;

      const returnTarget = triggerEl;
      triggerEl = null;
      if (typeof cfg.onClose === 'function') cfg.onClose();
      if (returnTarget && returnTarget.isConnected !== false) safeFocus(returnTarget);
    }

    return { open, close, isOpen() { return openState; }, destroy() { close(); } };
  }

  const api = { shouldCaptureGameKey, bindAccessibleControl, createModalController };
  if (root) root.ConductedA11y = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
