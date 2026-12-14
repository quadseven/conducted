// Shared ARIA live-region announcer for Conducted (Copper) and Grand Transit.
// Satisfies WCAG 2.2 SC 4.1.3 (Status Messages) using pre-mounted persistent
// polite (role="status") and assertive (role="alert") live regions.
// All DOM lookups, attribute writes, and textContent updates are wrapped in
// defensive try/catch blocks so a missing or throwing DOM node never breaks
// game execution. Announcements are written strictly via textContent (never innerHTML).
(function (root) {
  'use strict';

  const POLITE_ID = 'a11y-live-polite';
  const ASSERTIVE_ID = 'a11y-live-assertive';
  const MAX_MESSAGE_LENGTH = 500;

  const SR_ONLY_STYLE =
    'position:absolute;width:1px;height:1px;padding:0;margin:-1px;' +
    'overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;';

  // Announcements are written strictly via textContent (never innerHTML);
  // strip ASCII control characters and cap length to keep live-region output clean.
  function normalizeText(message) {
    if (message === null || message === undefined) return '';
    const cleaned = String(message)
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned.length > MAX_MESSAGE_LENGTH ? cleaned.slice(0, MAX_MESSAGE_LENGTH) : cleaned;
  }

  function applySrOnly(el) {
    if (!el) return;
    try {
      if (el.classList && typeof el.classList.add === 'function') {
        el.classList.add('sr-only');
      }
      if (el.style && typeof el.style.cssText === 'string' && !el.style.cssText) {
        el.style.cssText = SR_ONLY_STYLE;
      }
    } catch (_) {
      // Defensive: ignore throwing DOM nodes so announcements never break gameplay.
    }
  }

  function ensureRegion(doc, id, role, politeness) {
    if (!doc || typeof doc.getElementById !== 'function') return null;
    try {
      let el = doc.getElementById(id);
      if (!el && typeof doc.createElement === 'function' && doc.body && typeof doc.body.appendChild === 'function') {
        el = doc.createElement('div');
        el.id = id;
        applySrOnly(el);
        doc.body.appendChild(el);
      }
      if (el && typeof el.setAttribute === 'function') {
        el.setAttribute('role', role);
        el.setAttribute('aria-live', politeness);
        el.setAttribute('aria-atomic', 'true');
      }
      return el;
    } catch (_) {
      return null;
    }
  }

  function createAnnouncer(options) {
    const opts = options || {};
    const getDoc = typeof opts.document !== 'undefined'
      ? () => opts.document
      : () => (typeof document !== 'undefined' ? document : null);
    const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();
    const setTimer = typeof opts.setTimeout === 'function'
      ? opts.setTimeout
      : (fn, ms) => (typeof setTimeout === 'function' ? setTimeout(fn, ms) : (fn(), null));
    const clearTimer = typeof opts.clearTimeout === 'function'
      ? opts.clearTimeout
      : (id) => { if (id !== null && id !== undefined && typeof clearTimeout === 'function') clearTimeout(id); };

    const dedupeWindowMs = typeof opts.dedupeWindowMs === 'number' ? opts.dedupeWindowMs : 400;
    const throttleMs = typeof opts.throttleMs === 'number' ? opts.throttleMs : 80;
    const reannounceDelayMs = typeof opts.reannounceDelayMs === 'number' ? opts.reannounceDelayMs : 20;

    const channels = {
      polite: {
        id: opts.politeId || POLITE_ID,
        role: 'status',
        live: 'polite',
        el: null,
        lastText: '',
        lastTime: -Infinity,
        throttleTimer: null,
        reannounceTimer: null,
        pendingText: null,
        pendingForce: false,
      },
      assertive: {
        id: opts.assertiveId || ASSERTIVE_ID,
        role: 'alert',
        live: 'assertive',
        el: null,
        lastText: '',
        lastTime: -Infinity,
        throttleTimer: null,
        reannounceTimer: null,
        pendingText: null,
        pendingForce: false,
      },
    };

    function getChannel(politeness) {
      return politeness === 'assertive' ? channels.assertive : channels.polite;
    }

    function setTextSafe(el, value) {
      if (!el) return;
      try {
        el.textContent = value;
      } catch (err) {
        if (typeof console !== 'undefined' && typeof console.warn === 'function') {
          console.warn('ConductedA11yAnnouncer setTextSafe error:', err);
        }
      }
    }

    function init() {
      let doc = null;
      try {
        doc = getDoc();
      } catch (_) {
        doc = null;
      }
      channels.polite.el = ensureRegion(doc, channels.polite.id, 'status', 'polite');
      channels.assertive.el = ensureRegion(doc, channels.assertive.id, 'alert', 'assertive');
      return { polite: channels.polite.el, assertive: channels.assertive.el };
    }

    function writeToRegion(ch, text, isIdentical) {
      if (!ch.el) init();
      const el = ch.el;
      ch.lastText = text;
      ch.lastTime = nowFn();

      if (!el) return true;

      if (ch.reannounceTimer !== null) {
        clearTimer(ch.reannounceTimer);
        ch.reannounceTimer = null;
      }

      if (isIdentical) {
        setTextSafe(el, '');
        ch.reannounceTimer = setTimer(() => {
          try {
            ch.reannounceTimer = null;
            setTextSafe(el, text);
          } catch (err) {
            ch.reannounceTimer = null;
            if (typeof console !== 'undefined' && typeof console.warn === 'function') {
              console.warn('ConductedA11yAnnouncer reannounce timer error:', err);
            }
          }
        }, reannounceDelayMs);
      } else {
        setTextSafe(el, text);
      }
      return true;
    }

    function announce(message, announceOpts) {
      const text = normalizeText(message);
      if (!text) return false;

      const cfg = typeof announceOpts === 'string'
        ? { politeness: announceOpts }
        : (announceOpts || {});
      const ch = getChannel(cfg.politeness);
      const force = !!cfg.force;
      const now = nowFn();
      const elapsed = now - ch.lastTime;
      const isIdentical = text === ch.lastText && ch.lastText !== '';

      if (isIdentical && !force && elapsed < dedupeWindowMs) {
        return false;
      }

      if (!force && elapsed < throttleMs) {
        ch.pendingText = text;
        ch.pendingForce = ch.pendingForce || force;
        if (ch.throttleTimer === null) {
          const wait = Math.max(0, throttleMs - elapsed);
          ch.throttleTimer = setTimer(() => {
            try {
              ch.throttleTimer = null;
              const nextText = ch.pendingText;
              const nextForce = ch.pendingForce;
              ch.pendingText = null;
              ch.pendingForce = false;
              if (!nextText) return;
              const sameAsLast = nextText === ch.lastText && ch.lastText !== '';
              if (sameAsLast && !nextForce && (nowFn() - ch.lastTime) < dedupeWindowMs) return;
              writeToRegion(ch, nextText, sameAsLast);
            } catch (err) {
              ch.throttleTimer = null;
              if (typeof console !== 'undefined' && typeof console.warn === 'function') {
                console.warn('ConductedA11yAnnouncer throttle timer error:', err);
              }
            }
          }, wait);
        }
        return true;
      }

      if (ch.throttleTimer !== null) {
        clearTimer(ch.throttleTimer);
        ch.throttleTimer = null;
        ch.pendingText = null;
        ch.pendingForce = false;
      }

      return writeToRegion(ch, text, isIdentical);
    }

    function announcePolite(message, announceOpts) {
      const cfg = Object.assign({}, announceOpts || {}, { politeness: 'polite' });
      return announce(message, cfg);
    }

    function announceAssertive(message, announceOpts) {
      const cfg = Object.assign({}, announceOpts || {}, { politeness: 'assertive' });
      return announce(message, cfg);
    }

    function clear() {
      for (const key of ['polite', 'assertive']) {
        const ch = channels[key];
        if (ch.throttleTimer !== null) {
          clearTimer(ch.throttleTimer);
          ch.throttleTimer = null;
        }
        if (ch.reannounceTimer !== null) {
          clearTimer(ch.reannounceTimer);
          ch.reannounceTimer = null;
        }
        ch.pendingText = null;
        ch.pendingForce = false;
        ch.lastText = '';
        ch.lastTime = -Infinity;
        if (ch.el) setTextSafe(ch.el, '');
      }
    }

    function getRegions() {
      if (!channels.polite.el || !channels.assertive.el) init();
      return { polite: channels.polite.el, assertive: channels.assertive.el };
    }

    return { init, announce, announcePolite, announceAssertive, clear, getRegions };
  }

  const defaultAnnouncer = createAnnouncer();
  const api = {
    POLITE_ID,
    ASSERTIVE_ID,
    createAnnouncer,
    init: defaultAnnouncer.init,
    announce: defaultAnnouncer.announce,
    announcePolite: defaultAnnouncer.announcePolite,
    announceAssertive: defaultAnnouncer.announceAssertive,
    clear: defaultAnnouncer.clear,
    getRegions: defaultAnnouncer.getRegions,
  };

  try {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => defaultAnnouncer.init(), { once: true });
      } else {
        defaultAnnouncer.init();
      }
    }
  } catch (_) {
    // Defensive: ignore DOM bootstrap errors so module load never breaks gameplay.
  }

  if (root) {
    root.ConductedA11yAnnouncer = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
