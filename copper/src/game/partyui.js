// Party screen, train summary and bag, used from the START menu and in battle.
(function (CD) {
  'use strict';
  const { shade } = CD.gfx;
  const E = CD.engine, I = CD.input, U = CD.ui, F = CD.font, T = CD.train;
  const P = CD.pal;
  const SW = CD.gfx.W;

  function hpBar(s, x, y, w, frac) {
    const f = Math.max(0, Math.min(1, frac));
    const c = f > 0.5 ? P.hpGreen : f > 0.2 ? P.hpYellow : P.hpRed;
    s.fill(x - 1, y - 1, w + 2, 5, P.ink); s.fill(x, y, w, 3, '#4a4458');
    if (f > 0) { s.fill(x, y, Math.ceil(w * f), 3, c); s.hline(x, y, Math.ceil(w * f), shade(c, 0.35)); }
  }
  function drawBadge(s, x, y, label, pair, opts) {
    opts = opts || {};
    const padX = opts.padX !== undefined ? opts.padX : 3;
    const w = opts.w !== undefined ? opts.w : F.measure(label) + padX * 2;
    const h = opts.h !== undefined ? opts.h : 10;
    const ty = y + (opts.ty !== undefined ? opts.ty : Math.ceil((h - 7) / 2));
    s.fill(x, y, w, h, pair.bg);
    s.rect(x, y, w, h, P.ink);
    if (opts.center) {
      const shadow = pair.fg === P.white ? shade(pair.bg, -0.5) : undefined;
      F.drawCenter(s, label, x + Math.round(w / 2), ty, pair.fg, shadow);
    } else {
      F.draw(s, label, x + padX, ty, pair.fg);
    }
    return w;
  }
  function typeChip(s, x, y, type, opts) {
    const pair = (CD.badgePalette && CD.badgePalette.type[type]) || { bg: P.ink, fg: P.white };
    return drawBadge(s, x, y, type || '---', pair, opts);
  }
  function statusTag(s, x, y, st) {
    const entry = st && CD.badgePalette && CD.badgePalette.status[st];
    if (!entry) return 0;
    return drawBadge(s, x, y, entry.label, entry, { w: 18, h: 9, padX: 2 });
  }

  const STATUS_LABELS = { brn: 'overheating', par: 'shorted out', psn: 'corroding', slp: 'idling' };

  function safeTrainName(tr, fallback) {
    if (!tr || typeof tr !== 'object') return fallback || 'Unknown train';
    if (typeof tr.nick === 'string' && tr.nick.trim()) return tr.nick.trim();
    const sp = CD.species && typeof CD.species.get === 'function' ? CD.species.get(tr.id) : null;
    if (sp && typeof sp.name === 'string' && sp.name.trim()) return sp.name.trim();
    return fallback || 'Unknown train';
  }
  function statusLabel(st) {
    if (!st || typeof st !== 'string') return '';
    return STATUS_LABELS[st] || st;
  }

  // ---------- party list ----------
  class PartyList {
    constructor(opts) {
      this.opts = opts || {};
      this.i = 0;
      this.swapFrom = -1;
      this.motion = new U.WindowMotion({ mode: 'fadeSlide', animate: this.opts.animate !== false });
      this.cursor = new U.CursorTrack(0);
    }
    get opaque() { return this.motion.settled(this.bornAt); }
    enter() { this.motion.start(this.bornAt); this.announceCurrent(true); }
    announceCurrent(isEntry) {
      const party = (CD.state && Array.isArray(CD.state.party)) ? CD.state.party : [];
      const title = (typeof this.opts.title === 'string' && this.opts.title.trim()) ? this.opts.title.trim() : 'Choose a train.';
      if (party.length === 0) {
        if (this.opts.cancel !== false) U.announcePolite(isEntry ? 'Party is empty. CANCEL' : 'CANCEL');
        else if (isEntry) U.announcePolite('Party is empty.');
        return;
      }
      if (this.i >= party.length) {
        U.announcePolite(isEntry ? `${title} CANCEL` : 'CANCEL');
        return;
      }
      const tr = party[this.i];
      const parts = [safeTrainName(tr, 'Unknown train')];
      if (tr && Number.isFinite(tr.level)) parts.push('Level ' + tr.level);
      if (tr && Number.isFinite(tr.hp)) {
        const maxHp = tr.stats && Number.isFinite(tr.stats.hp) ? tr.stats.hp : null;
        parts.push(maxHp !== null ? `HP ${tr.hp} of ${maxHp}` : `HP ${tr.hp}`);
      }
      if (tr && Number.isFinite(tr.hp) && tr.hp <= 0) {
        parts.push('fainted');
      } else if (tr && tr.status) {
        const st = statusLabel(tr.status);
        if (st) parts.push(st);
      }
      if (typeof this.opts.note === 'function' && tr) {
        try {
          const note = this.opts.note(tr);
          if (typeof note === 'string' && note.trim()) parts.push(note.trim());
        } catch (_) {
          // Defensive: ignore throwing note callbacks.
        }
      }
      if (this.swapFrom >= 0 && this.swapFrom < party.length) {
        if (this.i === this.swapFrom) parts.push('selected to move');
        else parts.push('swap with ' + safeTrainName(party[this.swapFrom], 'train'));
      }
      const body = parts.join(', ');
      U.announcePolite(isEntry ? `${title} ${body}` : body);
    }
    tick() { if (this.motion.closing && this.motion.stepClose()) this.done = true; }
    update(a) {
      if (this.motion.closing) {
        if (this.motion.stepClose()) this.done = true;
        return;
      }
      if (!a) return;
      this.cursor.update();
      const party = (CD.state && Array.isArray(CD.state.party)) ? CD.state.party : [];
      const n = party.length + (this.opts.cancel !== false ? 1 : 0);
      if (n <= 0) return;
      const prev = this.i;
      if (I.repeat.up) { this.i = (this.i + n - 1) % n; this.cursor.aim(this.i); CD.audio.sfx('cursor'); }
      if (I.repeat.down) { this.i = (this.i + 1) % n; this.cursor.aim(this.i); CD.audio.sfx('cursor'); }
      if (this.i !== prev) this.announceCurrent(false);
      if (I.pressed.a) {
        CD.audio.sfx('select');
        this.result = this.i >= party.length ? -1 : this.i;
        if (this.opts.keepOpen && (this.result >= 0 || this.swapFrom >= 0)) this.done = true;
        else this.motion.close();
      } else if (I.pressed.b && this.opts.cancel !== false) {
        CD.audio.sfx('cancel');
        this.result = -1;
        if (this.opts.keepOpen && this.swapFrom >= 0) this.done = true;
        else this.motion.close();
      }
    }
    draw(s) {
      this.motion.draw(s, 0, 0, SW, CD.gfx.H, t => {
        t.clear('#d8c8a8');
        for (let y = 0; y < 160; y += 4) t.hline(0, y, SW, '#d0c0a0');
        const party = CD.state.party;
        party.forEach((tr, i) => {
          const y = 4 + i * 19, sel = i === this.i, swap = i === this.swapFrom;
          U.frame(t, 4, y, 232, 19, { paper: swap ? '#f0d8a8' : sel ? P.cream : P.paper, rim: sel ? P.copper : undefined });
          const bob = sel && tr.hp > 0 ? ((CD.frame >> 3) % 2) : 0;
          t.blit(CD.trainArt.sprite(tr.id, 'icon'), 12, y - 3 - bob, tr.hp <= 0 ? { tint: '#8a8a9a', tintA: 0.6 } : undefined);
          F.draw(t, T.name(tr), 36, y + 6, P.ink);
          F.draw(t, 'L' + tr.level, 108, y + 6, P.ink);
          if (tr.status) { const tag = { brn: 'BRN', par: 'PAR', psn: 'PSN', slp: 'SLP' }[tr.status]; F.draw(t, tag, 128, y + 6, P.inkAlert); }
          if (tr.hp <= 0) F.draw(t, 'STALL', 128, y + 6, P.inkAlert);
          hpBar(t, 162, y + 7, 36, tr.hp / tr.stats.hp);
          F.drawRight(t, tr.hp + '/' + tr.stats.hp, 230, y + 6, P.ink);
          if (this.opts.note) { const n = this.opts.note(tr); if (n) F.drawRight(t, n, 230, y + 6, n === 'ABLE' ? P.blueD : P.inkAlert); }
        });
        if (this.opts.cancel !== false) {
          const y = 4 + party.length * 19;
          U.frame(t, 170, y, 66, 17, { paper: this.i === party.length ? P.cream : P.paper });
          F.draw(t, 'CANCEL', 184, y + 5, P.ink);
        }
        const cx = this.i === party.length ? 176 : 8;
        U.cursor(t, cx, 9 + Math.round(this.cursor.x * 19));
        U.frame(t, 4, 128, 160, 28);
        F.draw(t, this.opts.title || 'Choose a train.', 12, 138, P.ink);
      }, this.bornAt);
    }
  }
  function* pick(opts) { return yield* E.run(new PartyList(opts)); }

  // ---------- summary ----------
  function* summary(idx) {
    let i = idx, page = 0;
    const motion = new U.WindowMotion({ mode: 'fadeSlide' });
    function announcePage() {
      const party = (CD.state && Array.isArray(CD.state.party)) ? CD.state.party : [];
      const t = party[i];
      if (!t || typeof t !== 'object') return;
      const sp = (CD.species && typeof CD.species.get === 'function') ? CD.species.get(t.id) : null;
      const name = safeTrainName(t, 'Unknown train');
      if (page === 0) {
        const parts = [`${name} Stats`];
        if (Number.isFinite(t.level)) parts.push('Level ' + t.level);
        const types = (sp && Array.isArray(sp.types)) ? sp.types.filter(Boolean) : [];
        if (types.length) parts.push(types.join('/') + ' type');
        if (Number.isFinite(t.hp)) {
          const maxHp = t.stats && Number.isFinite(t.stats.hp) ? t.stats.hp : null;
          parts.push(maxHp !== null ? `HP ${t.hp} of ${maxHp}` : `HP ${t.hp}`);
        }
        if (t.stats && typeof t.stats === 'object') {
          [['Attack', 'atk'], ['Defense', 'def'], ['Speed', 'spd'], ['Special', 'spc']].forEach(([label, k]) => {
            if (Number.isFinite(t.stats[k])) parts.push(`${label} ${t.stats[k]}`);
          });
        }
        if (Number.isFinite(t.exp)) {
          parts.push('EXP ' + t.exp);
          if (Number.isFinite(t.level) && t.level < 100 && sp && sp.growth && typeof T.expAt === 'function') {
            const toNext = T.expAt(sp.growth, t.level + 1) - t.exp;
            if (Number.isFinite(toNext)) parts.push('To next ' + toNext);
          }
        }
        if (t.status) {
          const st = statusLabel(t.status);
          if (st) parts.push('Status ' + st);
        }
        U.announcePolite(parts.join(', '));
      } else {
        const moves = Array.isArray(t.moves) ? t.moves : [];
        const items = [];
        for (let j = 0; j < moves.length; j++) {
          const m = moves[j];
          if (!m || typeof m.name !== 'string' || !m.name.trim()) continue;
          const mName = m.name.trim();
          const mv = (CD.moves && typeof CD.moves.get === 'function') ? CD.moves.get(mName) : null;
          const details = [];
          if (mv && typeof mv.type === 'string' && mv.type.trim()) details.push(mv.type.trim() + ' type');
          if (Number.isFinite(m.pp)) {
            details.push(Number.isFinite(m.max) ? `PP ${m.pp} of ${m.max}` : `PP ${m.pp}`);
          }
          items.push(details.length ? `${mName} (${details.join(', ')})` : mName);
        }
        U.announcePolite(items.length ? `${name} Moves: ${items.join('; ')}` : `${name} Moves: None`);
      }
    }
    function cryTrain(tr) {
      if (!tr || typeof tr !== 'object') return;
      const sp = (CD.species && typeof CD.species.get === 'function') ? CD.species.get(tr.id) : null;
      if (sp && Array.isArray(sp.types) && sp.types[0]) CD.audio.cry(tr.id, sp.types[0]);
    }
    const sc = {
      motion,
      get opaque() { return motion.settled(this.bornAt); },
      enter() { motion.start(this.bornAt); announcePage(); },
      tick() { if (motion.closing && motion.stepClose()) this.done = true; },
      update(a) {
        if (motion.closing) { if (motion.stepClose()) this.done = true; return; }
        if (!a) return;
        const party = (CD.state && Array.isArray(CD.state.party)) ? CD.state.party : [];
        const n = party.length;
        const prevI = i, prevPage = page;
        if (I.repeat.up && n > 1) { i = (i + n - 1) % n; cryTrain(party[i]); }
        if (I.repeat.down && n > 1) { i = (i + 1) % n; cryTrain(party[i]); }
        if (I.repeat.left || I.repeat.right) { page ^= 1; CD.audio.sfx('cursor'); }
        if (i !== prevI || page !== prevPage) announcePage();
        if (I.pressed.b || I.pressed.a) { CD.audio.sfx('cancel'); motion.close(); }
      },
      draw(s) {
        motion.draw(s, 0, 0, SW, CD.gfx.H, dst => {
          const t = CD.state.party[i], sp = CD.species.get(t.id);
          dst.clear('#d8c8a8');
          U.frame(dst, 4, 4, 92, 100, { paper: '#eef2f6' });
          dst.blit(CD.trainArt.sprite(t.id, 'front'), 18, 20);
          F.draw(dst, 'No.' + String(t.id).padStart(3, '0'), 10, 10, P.copperD);
          F.draw(dst, T.name(t), 10, 88, P.ink);
          F.drawRight(dst, 'L' + t.level, 90, 88, P.ink);
          let x = 8; for (const ty of sp.types) x += typeChip(dst, x, 108, ty) + 3;
          U.frame(dst, 100, 4, 136, 152);
          if (page === 0) {
            F.draw(dst, 'STATS', 108, 10, P.copperD);
            F.drawRight(dst, '\x03\x02 train   \x01 moves', 230, 10, P.inkMuted);
            F.draw(dst, 'HP', 108, 26, P.ink); hpBar(dst, 130, 27, 60, t.hp / t.stats.hp); F.drawRight(dst, t.hp + '/' + t.stats.hp, 230, 26, P.ink);
            [['ATTACK', 'atk'], ['DEFENSE', 'def'], ['SPEED', 'spd'], ['SPECIAL', 'spc']].forEach(([l, k], j) => { F.draw(dst, l, 108, 40 + j * 13, P.ink); F.drawRight(dst, String(t.stats[k]), 230, 40 + j * 13, P.ink); });
            F.draw(dst, 'EXP', 108, 96, P.ink); F.drawRight(dst, String(t.exp), 230, 96, P.ink);
            F.draw(dst, 'TO NEXT', 108, 109, P.ink); F.drawRight(dst, t.level >= 100 ? '-' : String(T.expAt(sp.growth, t.level + 1) - t.exp), 230, 109, P.ink);
            dst.fill(108, 121, 122, 3, '#4a4458'); dst.fill(108, 121, Math.round(122 * T.expProgress(t)), 3, P.exp);
            F.draw(dst, 'CONDUCTOR', 108, 132, P.ink); F.drawRight(dst, t.ot || CD.state.name, 230, 132, P.ink);
            if (t.status) F.draw(dst, 'STATUS: ' + CD.battle.STATUS_TEXT[t.status].toUpperCase(), 108, 144, P.inkAlert);
          } else {
            F.draw(dst, 'MOVES', 108, 10, P.copperD);
            t.moves.forEach((m, j) => {
              const mv = CD.moves.get(m.name), y = 24 + j * 32;
              F.draw(dst, m.name.toUpperCase(), 108, y, P.ink);
              typeChip(dst, 108, y + 11, mv.type);
              F.drawRight(dst, 'PP ' + m.pp + '/' + m.max, 230, y + 12, P.ink);
              F.drawRight(dst, mv.cat === 'status' ? '---' : 'POW ' + mv.pow, 230, y, P.inkMuted);
            });
          }
        }, this.bornAt);
      },
    };
    const initParty = (CD.state && Array.isArray(CD.state.party)) ? CD.state.party : [];
    cryTrain(initParty[i]);
    yield* E.run(sc);
  }

  // Field party screen from the START menu: summary, reorder
  function* fieldParty() {
    const list = new PartyList({ title: 'Choose a train.', keepOpen: true });
    E.push(list);
    try {
      for (;;) {
        list.done = false; list.result = undefined;
        while (!list.done) yield;
        const i = list.result;
        if (i < 0) return;
        const t = CD.state.party[i];
        const r = yield* U.choose(['SUMMARY', 'SWITCH', 'CANCEL'], { x: 160, y: 64, w: 76 });
        if (r === 0) yield* summary(i);
        else if (r === 1) {
          list.swapFrom = i; list.opts.title = 'Move to where?';
          list.announceCurrent(true);
          list.done = false;
          while (!list.done) yield;
          const j = list.result;
          if (j >= 0 && j !== i) { const p = CD.state.party; [p[i], p[j]] = [p[j], p[i]]; CD.audio.sfx('select'); }
          list.swapFrom = -1; list.opts.title = 'Choose a train.';
          list.announceCurrent(true);
        }
      }
    } finally { E.remove(list); }
  }

  // ---------- bag ----------
  function owned(filter) { return Object.keys(CD.state.bag).filter(k => CD.state.bag[k] > 0 && CD.items.get(k) && (!filter || filter(CD.items.get(k)))); }
  class BagList {
    constructor(ids, title) {
      this.ids = Array.isArray(ids) ? ids : [];
      this.title = title;
      this.i = 0;
      this.top = 0;
      this.motion = new U.WindowMotion({ mode: 'fadeSlide' });
      this.cursor = new U.CursorTrack(0);
    }
    enter() { this.motion.start(this.bornAt); this.announceCurrent(true); }
    announceCurrent(isEntry) {
      const ids = Array.isArray(this.ids) ? this.ids : [];
      if (this.i >= ids.length) {
        if (ids.length === 0) U.announcePolite(isEntry ? 'Bag is empty. Close bag.' : 'Close bag.');
        else U.announcePolite(isEntry ? 'Bag. Close bag.' : 'Close bag.');
        return;
      }
      const k = ids[this.i];
      const item = (CD.items && typeof CD.items.get === 'function') ? CD.items.get(k) : null;
      const rawName = (typeof k === 'string' && CD.items && typeof CD.items.name === 'function') ? CD.items.name(k) : (item && item.name);
      const name = (typeof rawName === 'string' && rawName.trim()) ? rawName.trim() : (typeof k === 'string' && k.trim() ? k.trim() : 'Item');
      const rawQty = (CD.state && CD.state.bag) ? CD.state.bag[k] : undefined;
      const head = Number.isFinite(rawQty) ? `${name}, x${rawQty}` : name;
      const desc = (item && typeof item.desc === 'string' && item.desc.trim()) ? item.desc.trim() : '';
      const body = desc ? `${head}. ${desc}` : head;
      U.announcePolite(isEntry ? `Bag: ${body}` : body);
    }
    tick() { if (this.motion.closing && this.motion.stepClose()) this.done = true; }
    update(a) {
      if (this.motion.closing) {
        if (this.motion.stepClose()) this.done = true;
        return;
      }
      if (!a) return;
      this.cursor.update();
      const n = this.ids.length + 1;
      const prev = this.i;
      if (I.repeat.up) { this.i = (this.i + n - 1) % n; CD.audio.sfx('cursor'); }
      if (I.repeat.down) { this.i = (this.i + 1) % n; CD.audio.sfx('cursor'); }
      if (this.i !== prev) {
        if (this.i < this.top) this.top = this.i;
        if (this.i > this.top + 5) this.top = this.i - 5;
        if (Math.abs(this.i - prev) > 1) this.cursor.snap(this.i - this.top);
        else this.cursor.aim(this.i - this.top);
        this.announceCurrent(false);
      }
      if (I.pressed.a) { CD.audio.sfx('select'); this.result = this.i < this.ids.length ? this.ids[this.i] : null; this.motion.close(); }
      else if (I.pressed.b) { CD.audio.sfx('cancel'); this.result = null; this.motion.close(); }
    }
    draw(s) {
      this.motion.draw(s, 0, 0, SW, CD.gfx.H, t => {
        U.frame(t, 70, 4, 166, 106);
        F.draw(t, 'BAG', 80, 10, P.copperD);
        const rows = this.ids.concat(['__cancel']);
        for (let r = 0; r < 6 && this.top + r < rows.length; r++) {
          const k = rows[this.top + r], y = 24 + r * 13;
          if (k === '__cancel') F.draw(t, 'CLOSE BAG', 90, y, P.ink);
          else { F.draw(t, CD.items.name(k), 90, y, P.ink); F.drawRight(t, '\x08' + CD.state.bag[k], 228, y, P.ink); }
        }
        U.cursor(t, 82, 24 + Math.round(this.cursor.x * 13));
        U.frame(t, 4, 112, 232, 46);
        const k = this.ids[this.i];
        F.wrap(k ? CD.items.get(k).desc : 'Close the bag.', 214).forEach((ln, j) => F.draw(t, ln, 12, 122 + j * 14, P.ink));
      }, this.bornAt);
    }
  }
  function take(id) { CD.state.bag[id]--; if (CD.state.bag[id] <= 0) delete CD.state.bag[id]; }

  // Use a healing/cure/revive/evolution item on a party member outside battle
  function* useOn(id) {
    const item = CD.items.get(id);
    for (;;) {
      const i = yield* pick({ title: 'Use on which train?', note: item.kind === 'evo' ? t => (T.evolveTarget(t, id) ? 'ABLE' : 'NOT ABLE') : null });
      if (i < 0) return false;
      const t = CD.state.party[i];
      if (item.kind === 'evo') {
        const into = T.evolveTarget(t, id);
        if (!into) { yield* U.say("It won't have any effect."); continue; }
        take(id);
        if (CD.evolution) {
          yield* U.fadeOut(12);
          yield* CD.evolution.run(t, into, true);
        } else T.evolve(t, into);
        return true;
      }
      if (item.kind === 'revive') {
        if (t.hp > 0) { yield* U.say("It won't have any effect."); continue; }
        take(id); t.hp = Math.max(1, Math.floor(t.stats.hp * item.fx.revive)); t.status = null; CD.audio.sfx('heal');
        yield* U.say(`${T.name(t)} is running again!`); return true;
      }
      if (t.hp <= 0) { yield* U.say(`${T.name(t)} has no steam left. It needs a JUMP START.`); continue; }
      if (item.kind === 'heal') {
        const canHeal = t.hp < t.stats.hp;
        const canCure = !!(item.fx.cure && t.status && (item.fx.cure === 'all' || item.fx.cure === t.status));
        if (!canHeal && !canCure) { yield* U.say("It won't have any effect."); continue; }
        take(id); const from = t.hp;
        if (item.fx.full) t.hp = t.stats.hp;
        else if (item.fx.hp) t.hp = Math.min(t.stats.hp, t.hp + item.fx.hp);
        if (canCure) t.status = null;
        CD.audio.sfx('heal');
        if (t.hp > from && canCure) yield* U.say(`${T.name(t)} recovered ${t.hp - from} HP and is back in working order!`);
        else if (t.hp > from) yield* U.say(`${T.name(t)} recovered ${t.hp - from} HP!`);
        else yield* U.say(`${T.name(t)} is back in working order!`);
        return true;
      }
      if (item.kind === 'status') {
        if (!t.status || (item.fx.cure !== 'all' && item.fx.cure !== t.status)) { yield* U.say("It won't have any effect."); continue; }
        take(id); t.status = null; CD.audio.sfx('heal');
        yield* U.say(`${T.name(t)} is back in working order!`); return true;
      }
      return false;
    }
  }
  function* fieldBag() {
    for (;;) {
      const ids = owned();
      const id = yield* E.run(new BagList(ids));
      if (!id) return;
      const item = CD.items.get(id);
      const opts = item.kind === 'key' ? ['USE', 'CANCEL'] : ['USE', 'TOSS', 'CANCEL'];
      const r = yield* U.choose(opts, { x: 164, y: 60, w: 72, cancel: opts.length - 1 });
      if (opts[r] === 'USE') {
        if (['heal', 'status', 'revive', 'evo'].includes(item.kind)) yield* useOn(id);
        else if (item.kind === 'field' && item.fx.repel) { take(id); CD.state.repel = item.fx.repel; CD.audio.sfx('item'); yield* U.say(`{PLAYER} sounded the ${item.name}. Weak wild trains will keep their distance.`); }
        else if (item.kind === 'field' && item.fx.escape) {
          const h = CD.state.lastHeal;
          const maps = CD.world && CD.world.maps;
          const cur = maps && maps[CD.state.map];
          if (!h || !h.map || !maps || !maps[h.map] || !cur || cur.indoor || CD.state.map === h.map) {
            yield* U.say("This isn't the time to use that!"); continue;
          }
          take(id); CD.audio.sfx('item');
          yield* U.say(`{PLAYER} punched the ${item.name}!`);
          yield* CD.overworld.doWarp({ to: h.map, tx: h.x, ty: h.y, dir: 'up' });
          return 'close';
        }
        else if (item.kind === 'key' && id === 'pass' && CD.menu && CD.menu.card) yield* CD.menu.card();
        else if (item.kind === 'key' && id === 'mapcase') {
          const cur = CD.world && CD.world.maps && CD.world.maps[CD.state.map];
          const loc = cur && cur.name ? cur.name : CD.state.map;
          yield* U.say(`RAIL MAP: Current stop is ${loc}.`);
        }
        else yield* U.say("This isn't the time to use that!");
      } else if (opts[r] === 'TOSS') {
        const c = yield* U.ask(`Throw away one ${item.name}?`);
        if (c === 0) { take(id); yield* U.say(`Threw away a ${item.name}.`); }
      }
    }
  }
  // In battle: returns an action or null
  function* battleUse(b) {
    const ids = owned(it => it.kind === 'ball' || it.kind === 'heal' || it.kind === 'status' || it.kind === 'revive' || it.kind === 'battle');
    const id = yield* E.run(new BagList(ids));
    if (!id) return null;
    const item = CD.items.get(id);
    if (item.kind === 'ball') {
      if (b.kind !== 'wild') { yield* U.say("The trainer blocked the TRAINBALL! Don't be a thief!"); return null; }
      if (CD.state.party.length >= 6 && CD.state.box.length >= 240) { yield* U.say('There is no room left for another train!'); return null; }
      take(id);
      return { kind: 'item', id };
    }
    if (item.kind === 'battle') {
      const stat = item.fx && item.fx.stat;
      const stages = b && b.sides && b.sides[0] && b.sides[0].stages;
      if (!stat || !stages || stages[stat] >= 6) {
        yield* U.say("It won't have any effect.");
        return null;
      }
      take(id);
      return { kind: 'item', id };
    }
    for (;;) {
      const i = yield* pick({ title: 'Use on which train?' });
      if (i < 0) return null;
      const t = CD.state.party[i];
      const canCure = !!(item.fx.cure && t.status && (item.fx.cure === 'all' || item.fx.cure === t.status));
      const ok = item.kind === 'revive' ? t.hp <= 0 : t.hp > 0 && (item.kind === 'heal' ? (t.hp < t.stats.hp || canCure) : canCure);
      if (!ok) { yield* U.say("It won't have any effect."); continue; }
      take(id);
      return { kind: 'item', id, target: i };
    }
  }

  CD.partyScreen = { pick, summary, fieldParty, PartyList, drawBadge, typeChip, statusTag, hpBar };
  CD.bagScreen = { fieldBag, battleUse, useOn, BagList, take, owned };
  if (CD.menu) { CD.menu.screens.party = fieldParty; CD.menu.screens.bag = fieldBag; }
})(window.CD);
