// UI primitives and modal scenes: framed windows, the dialogue box (slides up,
// typewriter, two lines per page, speaker tab), yes/no and list choices (which
// fade and slide open, cursor travelling between rows), and screen fades.
(function (CD) {
  'use strict';
  const { Surface, hex, shade } = CD.gfx;
  const P = CD.pal;
  const F = CD.font;
  const E = CD.engine;
  const I = CD.input;

  function getAnnouncer() {
    try {
      if (typeof window !== 'undefined' && window && window.ConductedA11yAnnouncer) {
        return window.ConductedA11yAnnouncer;
      }
    } catch (_) {
      // Defensive: ignore throwing window getter.
    }
    try {
      if (typeof globalThis !== 'undefined' && globalThis && globalThis.ConductedA11yAnnouncer) {
        return globalThis.ConductedA11yAnnouncer;
      }
    } catch (_) {
      // Defensive: ignore throwing globalThis getter.
    }
    return null;
  }

  function announce(message, priority) {
    if (!message) return false;
    const text = String(message).trim();
    if (!text) return false;
    const announcer = getAnnouncer();
    if (!announcer) return false;
    const assertive = priority === 'assertive';
    try {
      const fn = assertive
        ? (typeof announcer.announceAssertive === 'function' ? announcer.announceAssertive : announcer.announcePolite)
        : announcer.announcePolite;
      if (typeof fn === 'function') {
        return fn.call(announcer, text) !== false;
      }
      if (typeof announcer.announce === 'function') {
        return announcer.announce(text, assertive ? 'assertive' : 'polite') !== false;
      }
    } catch (_) {
      // Defensive: missing or throwing announcer/DOM must never break gameplay.
    }
    return false;
  }

  function announcePolite(message) {
    return announce(message, 'polite');
  }

  function announceAssertive(message) {
    return announce(message, 'assertive');
  }

  // A ticket-stock window: cream paper, double ink rule, copper corner rivets
  function frame(s, x, y, w, h, opts) {
    opts = opts || {};
    const paper = opts.paper || P.paper;
    s.fill(x + 1, y, w - 2, h, P.ink); s.fill(x, y + 1, w, h - 2, P.ink);
    s.fill(x + 1, y + 1, w - 2, h - 2, opts.rim || '#8a6a52');
    s.fill(x + 2, y + 2, w - 4, h - 4, P.ink);
    s.fill(x + 3, y + 3, w - 6, h - 6, paper);
    s.hline(x + 3, y + 3, w - 6, P.cream);
    s.hline(x + 3, y + h - 4, w - 6, P.paper2);
    for (const [cx, cy] of [[x + 1, y + 1], [x + w - 2, y + 1], [x + 1, y + h - 2], [x + w - 2, y + h - 2]]) s.px(cx, cy, P.brassL);
  }
  function cursor(s, x, y, blink) {
    if (blink && !prefersReducedMotion() && (CD.frame >> 4) % 2) return;
    F.draw(s, '\x01', x, y, P.ink);
  }

  // ---------- fades ----------
  const fx = { a: 0, color: '#000000', flash: 0, flashColor: '#ffffff' };
  fx.draw = function (s) {
    if (fx.a > 0) { const c = hex(fx.color); if (fx.a >= 1) s.data.fill(c); else for (let i = 0; i < s.data.length; i++) s.data[i] = CD.gfx.mix(s.data[i], c, fx.a); }
    if (fx.flash > 0) { const c = hex(fx.flashColor); for (let i = 0; i < s.data.length; i++) s.data[i] = CD.gfx.mix(s.data[i], c, fx.flash); }
  };
  CD.fx = fx;
  function* fadeOut(n, color) { fx.color = color || '#000000'; yield* E.tween(n || 16, v => { fx.a = v; }); fx.a = 1; }
  function* fadeIn(n) { const a0 = fx.a; yield* E.tween(n || 16, v => { fx.a = a0 * (1 - v); }); fx.a = 0; }
  function prefersReducedMotion() {
    try {
      if (typeof window !== 'undefined' && window.ConductedMotionSafety) {
        const ms = window.ConductedMotionSafety;
        if (typeof ms.getMode === 'function') {
          const mode = ms.getMode();
          if (mode === 'reduce') return true;
          if (mode === 'full') return false;
          if (typeof ms.prefersReducedMotion === 'function' && ms.prefersReducedMotion()) return true;
        } else if (typeof ms.prefersReducedMotion === 'function') {
          return !!ms.prefersReducedMotion();
        }
      }
    } catch (e) {
      // Fall through to matchMedia / options fallback.
    }
    try {
      if (typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return true;
      }
    } catch (e) {
      // Ignore matchMedia errors in headless/restricted environments.
    }
    return !!(CD.state && CD.state.options && CD.state.options.reducedMotion);
  }

  function* flash(times, color) {
    const count = Math.max(0, times || 0);
    if (count <= 0) {
      fx.flash = 0;
      return;
    }
    const totalFrames = Math.max(12, Math.min(24, count * 8));
    if (prefersReducedMotion()) {
      fx.flash = 0;
      yield* E.wait(totalFrames);
      return;
    }
    fx.flashColor = color || '#ffffff';
    // Single smooth fade pulse (never > 3 Hz, WCAG 2.2 SC 2.3.1 / G19).
    yield* E.tween(totalFrames, v => { fx.flash = 0.45 * Math.sin(v * Math.PI); });
    fx.flash = 0;
  }

  // ---------- dialogue ----------
  const BOX = { x: 4, y: 112, w: 232, h: 46 };
  // ink border, white rule inside it, then text padding; openFrames is the slide-up length
  const DIALOG = { border: 3, rule: 2, pad: 3, openFrames: 8 };
  const INSET = DIALOG.border + DIALOG.rule + DIALOG.pad;
  const TEXT_SPEED = { slow: 2, mid: 1, fast: 0 };
  function textSpeed() { return CD.state && CD.state.options ? CD.state.options.textSpeed || 'mid' : 'mid'; }
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  // frame the last dialogue box closed; a box opening that same frame continues the conversation
  let closedAt = null;

  // The Pokemon-style dialogue border: solid ink, a white rule, then paper
  function dialogFrame(s, x, y, w, h) {
    const b = DIALOG.border, r = DIALOG.rule;
    s.fill(x, y, w, h, P.ink);
    s.fill(x + b, y + b, w - 2 * b, h - 2 * b, P.white);
    s.fill(x + b + r, y + b + r, w - 2 * (b + r), h - 2 * (b + r), P.paper);
  }

  // Substitute tokens: {PLAYER} {RIVAL} {STARTER} and any key in state.vars
  function fill(text) {
    const st = CD.state || {};
    return String(text).replace(/\{(\w+)\}/g, (m, k) => {
      if (k === 'PLAYER') return st.name || 'ALEX';
      if (k === 'RIVAL') return st.rivalName || 'BLAKE';
      if (st.vars && st.vars[k] !== undefined) return st.vars[k];
      return m;
    });
  }

  class TextBox {
    constructor(text, opts) {
      opts = opts || {};
      this.speaker = opts.speaker || null;
      this.keepOpen = !!opts.keepOpen;
      if (opts.speed !== undefined && !(opts.speed in TEXT_SPEED)) throw new Error('unknown text speed: ' + opts.speed);
      this.speed = opts.speed;
      this.lines = F.wrap(fill(text), BOX.w - 2 * INSET);
      this.page = 0; this.shown = 0; this.tick = 0;
      this.autoClose = opts.auto || 0;
      this.top = !!opts.top;
      this.pos = this.top ? { x: BOX.x, y: 4 } : { x: BOX.x, y: BOX.y };
      this.opened = opts.slide === false ? DIALOG.openFrames : 0;
    }
    enter() {
      if (closedAt !== null && closedAt === CD.frame) this.opened = DIALOG.openFrames;
      this.announcePage();
    }
    exit() { closedAt = CD.frame; }
    announcePage() {
      const pageStr = this.pageText().join(' ').trim();
      if (!pageStr) return;
      announcePolite(this.speaker ? this.speaker + ': ' + pageStr : pageStr);
    }
    // Pixels the box still sits from its resting place: below for a bottom box, above for a top one
    offset() {
      if (prefersReducedMotion()) return 0;
      const away = this.top ? -(this.pos.y + BOX.h) : CD.gfx.H - this.pos.y;
      return Math.round(away * (1 - easeOut(this.opened / DIALOG.openFrames)));
    }
    pageText() { return this.lines.slice(this.page * 2, this.page * 2 + 2); }
    typed() { return this.shown >= this.pageText().join('').length; }
    update(active) {
      if (this.opened < DIALOG.openFrames) {
        if (prefersReducedMotion()) { this.opened = DIALOG.openFrames; }
        else { this.opened++; return; }
      }
      const total = this.pageText().join('').length;
      if (this.shown < total) {
        const spd = TEXT_SPEED[this.speed || textSpeed()];
        const skip = active && (I.held.a || I.held.b);
        if (spd === 0 || skip) this.shown = Math.min(total, this.shown + (skip ? 4 : 3));
        else if (++this.tick >= spd) { this.tick = 0; this.shown++; if (this.shown % 3 === 0) CD.audio.sfx('text'); }
        return;
      }
      if (this.autoClose) { if (--this.autoClose <= 0) this.done = true; return; }
      const more = (this.page + 1) * 2 < this.lines.length;
      if (!active) return;
      if (I.pressed.a || I.pressed.b) {
        if (more) { this.page++; this.shown = 0; CD.audio.sfx('text'); this.announcePage(); }
        else { this.done = true; }
      }
    }
    draw(s) {
      const x = this.pos.x, y = this.pos.y + this.offset();
      dialogFrame(s, x, y, BOX.w, BOX.h);
      if (this.speaker) {
        const w = F.measure(this.speaker) + 10;
        frame(s, x + 6, y - 12, w, 15, { paper: P.paper2 });
        F.draw(s, this.speaker, x + 11, y - 8, P.ink);
      }
      let left = this.shown;
      this.pageText().forEach((ln, i) => {
        const part = ln.slice(0, Math.max(0, left));
        left -= ln.length;
        F.draw(s, part, x + INSET, y + 11 + i * 15, P.ink, P.paper2);
      });
      if (this.typed() && !this.autoClose) {
        const more = (this.page + 1) * 2 < this.lines.length;
        const bob = prefersReducedMotion() ? 0 : (CD.frame >> 3) % 2;
        // the down triangle is the "A to continue" prompt; its glyph is 5px wide
        if (more || !this.keepOpen) F.draw(s, '\x02', x + BOX.w - INSET - 5, y + BOX.h - 12 + bob, P.copperD);
      }
    }
  }
  function* say(text, opts) {
    if (typeof opts === 'string') opts = { speaker: opts };
    return yield* E.run(new TextBox(text, opts));
  }
  // ---------- menu motion ----------
  // An option list arrives rather than appearing. It fades up over openFrames --
  // 200ms at 60fps, the span the select jingle reads as -- while sliding the last
  // openSlide pixels into place, and its cursor then takes cursorFrames to travel
  // between rows. Everything is counted in engine frames, so a transition runs at
  // whatever rate the loop steps at, and the only per-frame work is a blit of the
  // window's own pixels.
  const MENU_ANIM = { openFrames: 12, closeFrames: 9, openSlide: 8, cursorFrames: 6 };
  const ROW = 13;   // row pitch of an option list
  // A scratch surface to compose a fading window in. Reused and grown as needed, so a
  // transition allocates nothing once it has run once. Cleared transparent: the four
  // corner pixels frame() leaves unpainted stay that way, so a fading window dims the
  // scene beneath it without painting over the corners an undrawn one would not either.
  let fadeBuf = null;
  function fadeBuffer(w, h) {
    if (!fadeBuf || fadeBuf.w < w || fadeBuf.h < h) fadeBuf = new Surface(w, h);
    fadeBuf.clear(0);
    return fadeBuf;
  }

  // Composable open/close window motion supporting fadeSlide (12f fade + 8px vertical slide)
  // and slideRight (12f slide-in from right, 9f slide-out to right). Reuses fadeBuffer while
  // transitioning and draws directly onto the target surface once settled.
  class WindowMotion {
    constructor(opts) {
      opts = opts || {};
      this.mode = opts.mode || 'fadeSlide';
      this.openFrames = opts.openFrames !== undefined ? opts.openFrames : MENU_ANIM.openFrames;
      this.closeFrames = opts.closeFrames !== undefined ? opts.closeFrames : MENU_ANIM.closeFrames;
      this.slide = opts.slide !== undefined ? opts.slide : MENU_ANIM.openSlide;
      this.animate = opts.animate !== false;
      this.bornAt = opts.bornAt !== undefined ? opts.bornAt : CD.frame;
      this.closing = false;
      this.closeStart = null;
      this.done = false;
    }
    start(frame) {
      this.bornAt = frame !== undefined ? frame : CD.frame;
      this.closing = false;
      this.closeStart = null;
      this.done = false;
    }
    arrived(bornAt) {
      if (!this.animate || this.openFrames <= 0 || prefersReducedMotion()) return 1;
      const b = bornAt !== undefined ? bornAt : this.bornAt;
      return Math.max(0, Math.min(1, (CD.frame - b) / this.openFrames));
    }
    settled(bornAt) {
      return !this.closing && this.arrived(bornAt) >= 1;
    }
    close() {
      if (this.closing) return;
      this.closing = true;
      this.closeStart = CD.frame;
      if (!this.animate || this.closeFrames <= 0 || prefersReducedMotion()) this.done = true;
    }
    stepClose() {
      if (!this.closing) return false;
      if (!this.animate || this.closeFrames <= 0 || prefersReducedMotion() || (CD.frame - this.closeStart) >= this.closeFrames) {
        this.done = true;
        return true;
      }
      return false;
    }
    closeProgress() {
      if (!this.closing) return 0;
      if (!this.animate || this.closeFrames <= 0 || prefersReducedMotion()) return 1;
      return Math.max(0, Math.min(1, (CD.frame - this.closeStart) / this.closeFrames));
    }
    draw(s, x, y, w, h, drawFn, bornAt) {
      if (this.closing) {
        const t = this.closeProgress();
        if (t >= 1) return;
        const p = easeOut(t);
        const buf = fadeBuffer(w, h);
        drawFn(buf, 0, 0);
        if (this.mode === 'slideRight') {
          const dist = Math.max(w, CD.gfx.W - x);
          s.blit(buf, x + Math.round(dist * p), y, { sw: w, sh: h });
        } else {
          s.blit(buf, x, y + Math.round(this.slide * p), { sw: w, sh: h, alpha: 1 - p });
        }
        return;
      }
      const a = this.arrived(bornAt);
      if (a >= 1) {
        drawFn(s, x, y);
        return;
      }
      const p = easeOut(a);
      const buf = fadeBuffer(w, h);
      drawFn(buf, 0, 0);
      if (this.mode === 'slideRight') {
        const dist = Math.max(w, CD.gfx.W - x);
        s.blit(buf, x + Math.round(dist * (1 - p)), y, { sw: w, sh: h });
      } else {
        s.blit(buf, x, y + Math.round(this.slide * (1 - p)), { sw: w, sh: h, alpha: p });
      }
    }
  }

  // Composable 1D/2D cursor interpolation over MENU_ANIM.cursorFrames using easeOut.
  // Steps larger than 1 in either axis (wrap-around jumps) snap immediately.
  class CursorTrack {
    constructor(x, y, opts) {
      if (typeof y === 'object' || y === undefined) {
        opts = y || {};
        y = 0;
      } else {
        opts = opts || {};
      }
      x = x || 0;
      this.frames = opts.frames !== undefined ? opts.frames : MENU_ANIM.cursorFrames;
      this.x = this.fx = this.tx = x;
      this.y = this.fy = this.ty = y;
      this.t = 1;
    }
    aim(x, y) {
      if (y === undefined) y = 0;
      if (prefersReducedMotion() || Math.abs(x - this.x) > 1 || Math.abs(y - this.y) > 1) {
        this.snap(x, y);
      } else {
        this.fx = this.x; this.tx = x;
        this.fy = this.y; this.ty = y;
        this.t = 0;
      }
    }
    snap(x, y) {
      if (y === undefined) y = 0;
      this.fx = this.tx = this.x = x;
      this.fy = this.ty = this.y = y;
      this.t = 1;
    }
    update() {
      if (this.t < 1) {
        if (prefersReducedMotion()) {
          this.snap(this.tx, this.ty);
          return;
        }
        this.t = Math.min(1, this.t + 1 / this.frames);
        const p = easeOut(this.t);
        this.x = this.fx + (this.tx - this.fx) * p;
        this.y = this.fy + (this.ty - this.fy) * p;
      }
    }
  }

  // Show a box that stays on screen (drawn) while another prompt appears
  class Choice {
    constructor(items, opts) {
      opts = opts || {};
      this.items = items; this.i = opts.start || 0; this.cancel = opts.cancel === undefined ? items.length - 1 : opts.cancel;
      this.w = opts.w || Math.max(...items.map(t => F.measure(typeof t === 'string' ? t : t.label))) + 24;
      this.h = items.length * ROW + 10;
      this.x = opts.x !== undefined ? opts.x : 236 - this.w;
      this.y = opts.y !== undefined ? opts.y : BOX.y - this.h - 2;
      this.under = opts.under || null;
      this.onMove = opts.onMove;
      this.motion = new WindowMotion({ mode: 'fadeSlide', animate: opts.animate !== false });
      this.cursor = new CursorTrack(this.i);
    }
    enter() { this.motion.start(this.bornAt); this.announceCurrent(); }
    announceCurrent() {
      const label = this.label(this.i);
      if (!label) return;
      announcePolite(this.disabled(this.i) ? label + ' (unavailable)' : label);
    }
    get t() { return this.cursor.t; }
    get cy() { return this.cursor.x; }
    label(i) { const t = this.items[i]; return typeof t === 'string' ? t : t.label; }
    disabled(i) { const t = this.items[i]; return t && t.disabled; }
    // how far the open transition has got, 0 to 1
    arrived() { return this.motion.arrived(this.bornAt); }
    // Move the cursor along to its row
    advance() { this.cursor.update(); }
    // Send the cursor to row j. Wrapping past either end lands at once rather than
    // sweeping every row in between.
    aim(j) { this.cursor.aim(j); }
    update(active) {
      if (!active) return;
      this.advance();
      const n = this.items.length;
      if (I.repeat.up) { this.i = (this.i + n - 1) % n; this.aim(this.i); CD.audio.sfx('cursor'); this.announceCurrent(); if (this.onMove) this.onMove(this.i); }
      if (I.repeat.down) { this.i = (this.i + 1) % n; this.aim(this.i); CD.audio.sfx('cursor'); this.announceCurrent(); if (this.onMove) this.onMove(this.i); }
      if (I.pressed.a) {
        if (this.disabled(this.i)) { CD.audio.sfx('bump'); return; }
        CD.audio.sfx('select'); this.result = this.i; this.done = true;
      } else if (I.pressed.b && this.cancel !== null && this.cancel >= 0) { CD.audio.sfx('cancel'); this.result = this.cancel === 'none' ? -1 : this.cancel; this.done = true; }
    }
    draw(s) {
      if (this.under) this.under.draw(s);
      this.motion.draw(s, this.x, this.y, this.w, this.h, (t, ox, oy) => this.window(t, ox, oy), this.bornAt);
    }
    // The paper frame, the labels, and the cursor wherever it has got to
    window(s, x, y) {
      frame(s, x, y, this.w, this.h);
      for (let i = 0; i < this.items.length; i++) F.draw(s, this.label(i), x + 15, y + 7 + i * ROW, this.disabled(i) ? '#a09080' : P.ink);
      cursor(s, x + 7, y + 7 + Math.round(this.cursor.x * ROW));
    }
  }
  function* choose(items, opts) { return yield* E.run(new Choice(items, opts)); }
  // Ask a yes/no question: the question stays visible beneath the choice
  function* ask(text, opts) {
    opts = opts || {};
    const tb = new TextBox(text, { speaker: opts.speaker, keepOpen: true });
    E.push(tb);
    // the box pages itself; hand over to the choice once its last page is fully typed
    while (!tb.typed() || (tb.page + 1) * 2 < tb.lines.length) yield;
    E.remove(tb);
    const r = yield* E.run(new Choice(opts.items || ['YES', 'NO'], { under: tb, cancel: opts.cancel === undefined ? 1 : opts.cancel }));
    closedAt = CD.frame;   // the question leaves with the choice, so a reply right after it does not slide
    return r;
  }

  // A scene that just draws something until done is set by a script
  function overlay(drawFn) { return { draw: drawFn, update() {} }; }

  CD.ui = { frame, cursor, say, ask, choose, TextBox, Choice, WindowMotion, CursorTrack, prefersReducedMotion, announce, announcePolite, announceAssertive, fadeOut, fadeIn, flash, fill, overlay, BOX, DIALOG, MENU_ANIM };
})(window.CD);
