// Shared keyboard, touch, and modal accessibility primitives for Conducted.
// Exposes window.ConductedA11y in browsers and module.exports in Node tests.
// Plain no-build-step JavaScript; all DOM lookups are guarded defensively.
(function (root) {
  'use strict';

  const INTERACTIVE_TAGS = {
    INPUT: true,
    TEXTAREA: true,
    SELECT: true,
    BUTTON: true,
    A: true,
  };

  const INTERACTIVE_SELECTOR =
    'input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="button"]';
  const OPEN_DIALOG_SELECTOR = '[role="dialog"]:not(.hidden), dialog[open]';
  const FOCUSABLE_SELECTOR =
    'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
    'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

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

  function isInteractiveControl(el) {
    if (!el || typeof el !== 'object') return false;
    const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
    if (INTERACTIVE_TAGS[tag]) return true;
    if (el.isContentEditable === true) return true;
    const contentEditable = safeGetAttribute(el, 'contenteditable');
    if (contentEditable !== null && contentEditable !== undefined && String(contentEditable).toLowerCase() !== 'false') {
      return true;
    }
    const role = safeGetAttribute(el, 'role');
    if (role && String(role).toLowerCase() === 'button') return true;
    if (safeClosest(el, INTERACTIVE_SELECTOR)) return true;
    if (safeClosest(el, OPEN_DIALOG_SELECTOR)) return true;
    return false;
  }

  function hasOpenDialog(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return false;
    try {
      return Boolean(doc.querySelector(OPEN_DIALOG_SELECTOR));
    } catch (_) {
      return false;
    }
  }

  function resolveDocument(event, docOverride) {
    if (docOverride) return docOverride;
    if (event && event.target && event.target.ownerDocument) return event.target.ownerDocument;
    if (typeof document !== 'undefined') return document;
    return null;
  }

  // Returns false when event.target or document.activeElement is an interactive
  // control or when an open dialog is present, so native keyboard behavior works.
  function shouldCaptureGameKey(event, docOverride) {
    if (event && isInteractiveControl(event.target)) return false;
    const doc = resolveDocument(event, docOverride);
    if (doc) {
      let active = null;
      try {
        active = doc.activeElement || null;
      } catch (_) {
        active = null;
      }
      if (active && isInteractiveControl(active)) return false;
      if (hasOpenDialog(doc)) return false;
    }
    return true;
  }

  function isActivationKey(event) {
    if (!event) return false;
    const key = event.key;
    const code = event.code;
    return (
      key === 'Enter' ||
      key === ' ' ||
      key === 'Spacebar' ||
      code === 'Enter' ||
      code === 'Space'
    );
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

    function pointerKey(e) {
      return e && e.pointerId !== undefined ? e.pointerId : 'mouse';
    }

    function onPointerDown(e) {
      if (e && e.pointerType === 'mouse' && typeof e.button === 'number' && e.button !== 0) {
        return;
      }
      if (preventDefault && e && typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
      if (capturePointer && e && e.pointerId !== undefined && typeof element.setPointerCapture === 'function') {
        try {
          element.setPointerCapture(e.pointerId);
        } catch (_) {
          // Pointer capture is best-effort across browsers and test mocks.
        }
      }
      const pid = pointerKey(e);
      const wasActive = activePointers.size > 0 || keyActive;
      activePointers.add(pid);
      if (!wasActive && onPress) {
        onPress(e, { source: 'pointer', pointerId: e && e.pointerId });
      }
    }

    function releasePointer(e) {
      const pid = pointerKey(e);
      const hadPointer = activePointers.has(pid);
      if (hadPointer) {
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
      if (preventDefault && typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
      if (e.repeat || keyActive) return;
      const wasActive = activePointers.size > 0 || keyActive;
      keyActive = true;
      if (!wasActive && onPress) {
        onPress(e, { source: 'keyboard', key: e.key || e.code });
      }
    }

    function onKeyUp(e) {
      if (!isActivationKey(e)) return;
      if (preventDefault && typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
      if (!keyActive) return;
      keyActive = false;
      if (activePointers.size === 0 && onRelease) {
        onRelease(e, { source: 'keyboard', key: e.key || e.code });
      }
    }

    function onBlur(e) {
      if (!keyActive && activePointers.size === 0) return;
      keyActive = false;
      activePointers.clear();
      if (onRelease) {
        onRelease(e, { source: 'blur' });
      }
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

  function isElementVisibleForFocus(el) {
    if (!el || typeof el !== 'object') return false;
    if (el.hidden === true || el.disabled === true) return false;
    if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('hidden')) {
      return false;
    }
    if (safeGetAttribute(el, 'aria-hidden') === 'true') return false;
    return true;
  }

  function getFocusableElements(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return [];
    let list;
    try {
      list = container.querySelectorAll(FOCUSABLE_SELECTOR);
    } catch (_) {
      return [];
    }
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const el = list[i];
      if (isElementVisibleForFocus(el)) out.push(el);
    }
    return out;
  }

  function supportsInertProperty(el) {
    if (el && 'inert' in el) return true;
    if (typeof HTMLElement !== 'undefined' && HTMLElement.prototype && 'inert' in HTMLElement.prototype) {
      return true;
    }
    return false;
  }

  // Reusable accessible modal focus-trap controller.
  function createModalController(modalEl, options) {
    if (!modalEl) {
      return {
        open() {},
        close() {},
        isOpen() { return false; },
        destroy() {},
      };
    }

    const opts = options || {};
    const hiddenClass = typeof opts.hiddenClass === 'string' ? opts.hiddenClass : 'hidden';
    const closeOnEscape = opts.closeOnEscape !== false;
    const closeOnBackdrop = opts.closeOnBackdrop !== false;

    let opened = false;
    let previousFocus = null;
    let activeBg = null;
    let usedInert = false;
    let prevInert = false;
    let prevAriaHidden = null;

    function getDoc() {
      if (opts.doc) return opts.doc;
      if (modalEl.ownerDocument) return modalEl.ownerDocument;
      if (typeof document !== 'undefined') return document;
      return null;
    }

    function resolveBackground(doc) {
      const target = opts.backgroundEl !== undefined ? opts.backgroundEl : opts.inertTarget;
      if (!target) return null;
      if (typeof target === 'string') {
        if (doc && typeof doc.querySelector === 'function') {
          try {
            return doc.querySelector(target);
          } catch (_) {
            return null;
          }
        }
        return null;
      }
      return target;
    }

    function resolveInitialFocus() {
      const spec = opts.initialFocus;
      if (typeof spec === 'function') {
        const res = spec(modalEl);
        if (res) return res;
      } else if (typeof spec === 'string' && typeof modalEl.querySelector === 'function') {
        try {
          const found = modalEl.querySelector(spec);
          if (found) return found;
        } catch (_) {
          // fall through to first focusable
        }
      } else if (spec && typeof spec === 'object') {
        return spec;
      }
      const focusables = getFocusableElements(modalEl);
      return focusables.length > 0 ? focusables[0] : modalEl;
    }

    function safeFocus(el) {
      if (!el || typeof el.focus !== 'function') return;
      try {
        el.focus();
      } catch (_) {
        // Ignore focus errors in detached or mock DOM nodes.
      }
    }

    function onKeyDown(e) {
      if (!opened || !e) return;
      if (closeOnEscape && (e.key === 'Escape' || e.code === 'Escape')) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        close();
        return;
      }
      if (e.key === 'Tab' || e.code === 'Tab') {
        const focusables = getFocusableElements(modalEl);
        if (focusables.length === 0) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          safeFocus(modalEl);
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const doc = getDoc();
        let active = null;
        try {
          active = doc ? doc.activeElement : null;
        } catch (_) {
          active = null;
        }
        if (e.shiftKey) {
          if (active === first || focusables.indexOf(active) === -1) {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            safeFocus(last);
          }
        } else if (active === last || focusables.indexOf(active) === -1) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          safeFocus(first);
        }
      }
    }

    function onBackdropClick(e) {
      if (!opened || !closeOnBackdrop || !e) return;
      if (e.target === modalEl) {
        close();
      }
    }

    function open(triggerEl) {
      if (opened) return;
      const doc = getDoc();
      try {
        previousFocus = triggerEl || (doc && doc.activeElement) || null;
      } catch (_) {
        previousFocus = triggerEl || null;
      }

      if (modalEl.classList && typeof modalEl.classList.remove === 'function') {
        modalEl.classList.remove(hiddenClass);
      }
      opened = true;

      activeBg = resolveBackground(doc);
      if (activeBg) {
        if (supportsInertProperty(activeBg)) {
          usedInert = true;
          prevInert = Boolean(activeBg.inert);
          activeBg.inert = true;
        } else {
          usedInert = false;
          prevAriaHidden = safeGetAttribute(activeBg, 'aria-hidden');
          if (typeof activeBg.setAttribute === 'function') {
            activeBg.setAttribute('aria-hidden', 'true');
          }
        }
      }

      if (doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('keydown', onKeyDown);
      } else if (typeof modalEl.addEventListener === 'function') {
        modalEl.addEventListener('keydown', onKeyDown);
      }
      if (typeof modalEl.addEventListener === 'function') {
        modalEl.addEventListener('click', onBackdropClick);
      }

      const initial = resolveInitialFocus();
      if (initial === modalEl && safeGetAttribute(modalEl, 'tabindex') === null && typeof modalEl.setAttribute === 'function') {
        modalEl.setAttribute('tabindex', '-1');
      }
      safeFocus(initial);

      if (typeof opts.onOpen === 'function') {
        opts.onOpen(modalEl);
      }
    }

    function close() {
      if (!opened) return;
      opened = false;
      const doc = getDoc();

      if (modalEl.classList && typeof modalEl.classList.add === 'function') {
        modalEl.classList.add(hiddenClass);
      }

      if (doc && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('keydown', onKeyDown);
      } else if (typeof modalEl.removeEventListener === 'function') {
        modalEl.removeEventListener('keydown', onKeyDown);
      }
      if (typeof modalEl.removeEventListener === 'function') {
        modalEl.removeEventListener('click', onBackdropClick);
      }

      if (activeBg) {
        if (usedInert) {
          activeBg.inert = prevInert;
        } else if (prevAriaHidden === null) {
          if (typeof activeBg.removeAttribute === 'function') {
            activeBg.removeAttribute('aria-hidden');
          }
        } else if (typeof activeBg.setAttribute === 'function') {
          activeBg.setAttribute('aria-hidden', prevAriaHidden);
        }
        activeBg = null;
      }

      const restoreTarget = previousFocus;
      previousFocus = null;
      safeFocus(restoreTarget);

      if (typeof opts.onClose === 'function') {
        opts.onClose(modalEl);
      }
    }

    function isOpen() {
      return opened;
    }

    function destroy() {
      close();
    }

    return { open, close, isOpen, destroy };
  }

  const api = {
    shouldCaptureGameKey,
    bindAccessibleControl,
    createModalController,
  };

  if (root) {
    root.ConductedA11y = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
