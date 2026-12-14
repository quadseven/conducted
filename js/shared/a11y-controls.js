// Shared accessibility primitives for Conducted (Copper, Grand Transit, Runaway Junction):
// - shouldCaptureGameKey(event, doc): focus- and modal-aware guard before preventDefault()
// - bindAccessibleControl(element, handlers): unified pointer + keyboard (Enter/Space) + blur release
// - createModalController(modalEl, options): focus trap, Escape/backdrop close, inert background, focus restore
(function (root) {
  'use strict';

  const INTERACTIVE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A']);
  const INTERACTIVE_SELECTOR = 'input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="button"]';
  const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function resolveDoc(event, doc) {
    if (doc) return doc;
    if (event && event.target && event.target.ownerDocument) return event.target.ownerDocument;
    return typeof document !== 'undefined' ? document : null;
  }

  function isInteractiveNode(el) {
    if (!el || typeof el !== 'object') return false;
    if (typeof el.closest === 'function') {
      try {
        if (el.closest(INTERACTIVE_SELECTOR)) return true;
      } catch (_) {
        // Fall through to manual property checks for lightweight test mocks
      }
    }
    let cur = el;
    while (cur && typeof cur === 'object') {
      const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
      if (INTERACTIVE_TAGS.has(tag)) return true;
      if (cur.isContentEditable === true) return true;
      if (typeof cur.getAttribute === 'function') {
        const ce = cur.getAttribute('contenteditable');
        if (ce !== null && ce !== undefined && String(ce).toLowerCase() !== 'false') return true;
        const role = cur.getAttribute('role');
        if (role && String(role).toLowerCase() === 'button') return true;
      }
      cur = cur.parentElement || null;
    }
    return false;
  }

  function hasVisibleDialog(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return false;
    const dialog = doc.querySelector('[role="dialog"]:not(.hidden)');
    if (!dialog) return false;
    if (dialog.hidden) return false;
    if (dialog.classList && typeof dialog.classList.contains === 'function' && dialog.classList.contains('hidden')) {
      return false;
    }
    return true;
  }

  /**
   * Returns false when game keyboard shortcuts should yield to native UI controls
   * or an open dialog modal. Call before event.preventDefault().
   */
  function shouldCaptureGameKey(event, doc) {
    const d = resolveDoc(event, doc);
    if (event && isInteractiveNode(event.target)) return false;
    if (d && isInteractiveNode(d.activeElement)) return false;
    if (hasVisibleDialog(d)) return false;
    return true;
  }

  function normalizeActivationKey(event) {
    if (!event) return null;
    if (event.code === 'Space' || event.key === ' ' || event.key === 'Spacebar') return 'Space';
    if (event.code === 'Enter' || event.key === 'Enter') return 'Enter';
    return null;
  }

  /**
   * Unifies pointer events (pointerdown, pointerup, pointercancel, lostpointercapture)
   * with keyboard activation (keydown/keyup for Enter and Space) and blur release.
   */
  function bindAccessibleControl(element, handlers) {
    if (!element || typeof element.addEventListener !== 'function') {
      return { release() {}, destroy() {} };
    }
    const opts = handlers || {};
    const onPress = typeof opts.onPress === 'function' ? opts.onPress : null;
    const onRelease = typeof opts.onRelease === 'function' ? opts.onRelease : null;
    const capturePointer = opts.capturePointer !== false;
    const preventContextMenu = opts.preventContextMenu !== false;

    const activePointers = new Set();
    const activeKeys = new Set();

    function isActive() {
      return activePointers.size > 0 || activeKeys.size > 0;
    }

    function releaseAll(event) {
      if (!isActive()) return;
      activePointers.clear();
      activeKeys.clear();
      if (onRelease) onRelease(event);
    }

    function onPointerDown(e) {
      if (e.pointerType === 'mouse' && typeof e.button === 'number' && e.button !== 0) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (capturePointer && typeof element.setPointerCapture === 'function' && e.pointerId !== undefined) {
        try { element.setPointerCapture(e.pointerId); } catch (_) { /* capture is best-effort */ }
      }
      const pid = e.pointerId !== undefined ? e.pointerId : 'default';
      const wasActive = isActive();
      activePointers.add(pid);
      if (!wasActive && onPress) onPress(e);
    }

    function onPointerEnd(e) {
      const hadActive = isActive();
      if (e && e.type === 'lostpointercapture' && e.pointerId === undefined) {
        activePointers.clear();
      } else {
        const pid = e && e.pointerId !== undefined ? e.pointerId : 'default';
        activePointers.delete(pid);
      }
      if (hadActive && !isActive() && onRelease) onRelease(e);
    }

    function onKeyDown(e) {
      const k = normalizeActivationKey(e);
      if (!k) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (e.repeat) return;
      const wasActive = isActive();
      activeKeys.add(k);
      if (!wasActive && onPress) onPress(e);
    }

    function onKeyUp(e) {
      const k = normalizeActivationKey(e);
      if (!k) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (!activeKeys.has(k)) return;
      activeKeys.delete(k);
      if (!isActive() && onRelease) onRelease(e);
    }

    function onBlur(e) {
      releaseAll(e);
    }

    function onContextMenu(e) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
    }

    element.addEventListener('pointerdown', onPointerDown, { passive: false });
    element.addEventListener('pointerup', onPointerEnd);
    element.addEventListener('pointercancel', onPointerEnd);
    element.addEventListener('lostpointercapture', onPointerEnd);
    element.addEventListener('keydown', onKeyDown);
    element.addEventListener('keyup', onKeyUp);
    element.addEventListener('blur', onBlur);
    if (preventContextMenu) element.addEventListener('contextmenu', onContextMenu);

    return {
      release(event) {
        if (event && event.pointerId !== undefined && activePointers.has(event.pointerId)) {
          onPointerEnd(event);
          return;
        }
        releaseAll(event);
      },
      destroy() {
        releaseAll();
        if (typeof element.removeEventListener !== 'function') return;
        element.removeEventListener('pointerdown', onPointerDown);
        element.removeEventListener('pointerup', onPointerEnd);
        element.removeEventListener('pointercancel', onPointerEnd);
        element.removeEventListener('lostpointercapture', onPointerEnd);
        element.removeEventListener('keydown', onKeyDown);
        element.removeEventListener('keyup', onKeyUp);
        element.removeEventListener('blur', onBlur);
        if (preventContextMenu) element.removeEventListener('contextmenu', onContextMenu);
      },
    };
  }

  function getFocusableElements(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return [];
    const nodes = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));
    return nodes.filter(el => {
      if (!el || el.disabled || el.hidden) return false;
      if (typeof el.getAttribute === 'function' && el.getAttribute('aria-hidden') === 'true') return false;
      if (typeof el.offsetParent !== 'undefined' && el.offsetParent === null) {
        // Allow elements in fixed-position modals if getComputedStyle says visible
        if (typeof getComputedStyle === 'function') {
          try {
            const cs = getComputedStyle(el);
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
          } catch (_) {
            return false;
          }
        }
      }
      return true;
    });
  }

  function supportsInertProperty(el) {
    if (typeof HTMLElement !== 'undefined' && HTMLElement.prototype && 'inert' in HTMLElement.prototype) {
      return true;
    }
    return !!(el && 'inert' in el);
  }

  /**
   * Creates an accessible modal dialog controller that traps Tab/Shift+Tab,
   * dismisses on Escape or backdrop click, marks the background inert
   * (falling back to aria-hidden="true"), preserves aria-labelledby,
   * and restores focus to the triggering element on close.
   */
  function createModalController(modalEl, options) {
    const opts = options || {};
    const hiddenClass = opts.hiddenClass || 'hidden';
    const inertSelector = opts.inertSelector || '#game-container';
    const doc = opts.document || (modalEl && modalEl.ownerDocument) || (typeof document !== 'undefined' ? document : null);

    let openState = false;
    let triggerEl = null;
    let prevAriaHidden = null;
    let usedInert = false;

    function resolveBackground() {
      if (opts.backgroundEl) return opts.backgroundEl;
      if (doc && typeof doc.querySelector === 'function') return doc.querySelector(inertSelector);
      return null;
    }

    function setBackgroundInert(active) {
      const bg = resolveBackground();
      if (!bg) return;
      if (active) {
        usedInert = supportsInertProperty(bg);
        if (usedInert) {
          bg.inert = true;
        } else {
          prevAriaHidden = typeof bg.getAttribute === 'function' ? bg.getAttribute('aria-hidden') : null;
          if (typeof bg.setAttribute === 'function') bg.setAttribute('aria-hidden', 'true');
        }
      } else if (usedInert) {
        bg.inert = false;
        usedInert = false;
      } else {
        if (prevAriaHidden === null) {
          if (typeof bg.removeAttribute === 'function') bg.removeAttribute('aria-hidden');
        } else if (typeof bg.setAttribute === 'function') {
          bg.setAttribute('aria-hidden', prevAriaHidden);
        }
        prevAriaHidden = null;
      }
    }

    function onKeyDown(e) {
      if (!openState) return;
      if (e.key === 'Escape') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        close();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = getFocusableElements(modalEl);
        if (!focusables.length) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = doc ? doc.activeElement : null;
        const inside = typeof modalEl.contains === 'function' ? modalEl.contains(active) : focusables.includes(active);
        if (e.shiftKey) {
          if (active === first || !inside) {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            if (typeof last.focus === 'function') last.focus();
          }
        } else if (active === last || !inside) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          if (typeof first.focus === 'function') first.focus();
        }
      }
    }

    function onBackdropClick(e) {
      if (openState && e && e.target === modalEl) {
        close();
      }
    }

    function open(trigger) {
      if (!modalEl) return;
      if (openState) close();
      triggerEl = trigger || (doc && doc.activeElement) || null;
      if (modalEl.classList && typeof modalEl.classList.remove === 'function') {
        modalEl.classList.remove(hiddenClass);
      }
      setBackgroundInert(true);
      openState = true;
      if (doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('keydown', onKeyDown);
      }
      if (typeof modalEl.addEventListener === 'function') {
        modalEl.addEventListener('click', onBackdropClick);
      }

      let target = null;
      if (typeof opts.initialFocus === 'string' && typeof modalEl.querySelector === 'function') {
        target = modalEl.querySelector(opts.initialFocus);
      } else if (opts.initialFocus && typeof opts.initialFocus.focus === 'function') {
        target = opts.initialFocus;
      }
      if (!target) {
        const focusables = getFocusableElements(modalEl);
        target = focusables[0] || modalEl;
      }
      if (target && typeof target.focus === 'function') {
        target.focus();
      }
      if (typeof opts.onOpen === 'function') opts.onOpen();
    }

    function close() {
      if (!modalEl) return;
      const wasOpen = openState;
      openState = false;
      if (modalEl.classList && typeof modalEl.classList.add === 'function') {
        modalEl.classList.add(hiddenClass);
      }
      if (doc && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('keydown', onKeyDown);
      }
      if (typeof modalEl.removeEventListener === 'function') {
        modalEl.removeEventListener('click', onBackdropClick);
      }
      if (wasOpen) {
        setBackgroundInert(false);
        const restore = triggerEl;
        triggerEl = null;
        if (restore && typeof restore.focus === 'function') restore.focus();
        if (typeof opts.onClose === 'function') opts.onClose();
      } else {
        triggerEl = null;
      }
    }

    return {
      open,
      close,
      isOpen() { return openState; },
      destroy: close,
    };
  }

  const ConductedA11y = {
    shouldCaptureGameKey,
    bindAccessibleControl,
    createModalController,
  };

  if (root) root.ConductedA11y = ConductedA11y;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ConductedA11y;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
