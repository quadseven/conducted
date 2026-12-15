// Town services: the Train Depot (healing and storage) and the Mart.
// All spending goes through spend(), which refuses rather than go negative.
(function (CD) {
  'use strict';
  const E = CD.engine, I = CD.input, U = CD.ui, F = CD.font, T = CD.train;
  const P = CD.pal;

  function spend(n) {
    if (n < 0 || CD.state.money < n) return false;
    CD.state.money -= n;
    return true;
  }
  // Atomic purchase: money and items change together or not at all
  function buy(id, qty) {
    const item = CD.items.get(id);
    if (!item || qty < 1) return false;
    if (!spend(item.price * qty)) return false;
    CD.state.bag[id] = (CD.state.bag[id] || 0) + qty;
    return true;
  }
  function sell(id, qty) {
    const item = CD.items.get(id);
    if (!item || item.kind === 'key' || (CD.state.bag[id] || 0) < qty) return false;
    CD.state.bag[id] -= qty; if (!CD.state.bag[id]) delete CD.state.bag[id];
    CD.state.money += Math.floor(item.price / 2) * qty;
    return true;
  }

  // ---------- depot ----------
  function* nurse(npc, here) {
    const S = t => U.say(t, { speaker: 'DEPOT' });
    yield* S('Welcome to the Train Depot! We service tired trains back to full steam.');
    const r = yield* U.ask('Shall we service your trains?');
    if (r !== 0) { yield* S('We hope to see you again!'); return; }
    yield* S("Okay, I'll take your trains for a moment.");
    npc.dir = 'left';
    CD.audio.music(null);
    CD.audio.jingle('heal', CD.world.get(CD.state.map).music);
    for (let i = 0; i < CD.state.party.length; i++) { CD.audio.sfx('steam'); yield* E.wait(14); }
    yield* E.wait(Math.round(CD.audio.jingleSeconds('heal') * 60));
    for (const t of CD.state.party) T.heal(t);
    CD.state.lastHeal = here;
    npc.dir = 'down';
    CD.overworld.resume();
    yield* S('Thank you for waiting. Your trains are fighting fit!');
    yield* S('We hope to see you again!');
  }

  // Storage terminal: deposit and withdraw
  class BoxList {
    constructor(title, opts) {
      this.opts = opts || {};
      this.title = title;
      this.i = 0;
      this.top = 0;
      this.motion = new U.WindowMotion({ mode: 'fadeSlide', animate: this.opts.animate !== false });
      this.cursor = new U.CursorTrack(0);
    }
    get opaque() { return this.motion.settled(this.bornAt); }
    enter() { this.motion.start(this.bornAt); }
    tick() { if (this.motion.closing && this.motion.stepClose()) this.done = true; }
    update(a) {
      if (this.motion.closing) {
        if (this.motion.stepClose()) this.done = true;
        return;
      }
      if (!a) return;
      this.cursor.update();
      const n = CD.state.box.length + 1;
      const prev = this.i;
      if (I.repeat.up) { this.i = (this.i + n - 1) % n; CD.audio.sfx('cursor'); }
      if (I.repeat.down) { this.i = (this.i + 1) % n; CD.audio.sfx('cursor'); }
      if (this.i !== prev) {
        if (this.i < this.top) this.top = this.i;
        if (this.i > this.top + 7) this.top = this.i - 7;
        if (Math.abs(this.i - prev) > 1) this.cursor.snap(this.i - this.top);
        else this.cursor.aim(this.i - this.top);
      }
      if (I.pressed.a) { CD.audio.sfx('select'); this.result = this.i < CD.state.box.length ? this.i : -1; this.motion.close(); }
      else if (I.pressed.b) { CD.audio.sfx('cancel'); this.result = -1; this.motion.close(); }
    }
    draw(s) {
      this.motion.draw(s, 0, 0, CD.gfx.W, CD.gfx.H, dst => {
        dst.clear('#c8d0d8');
        U.frame(dst, 4, 4, 232, 124);
        F.draw(dst, this.title + '  (' + CD.state.box.length + ' stored)', 12, 10, P.copperD);
        const rows = CD.state.box.map(t => T.name(t) + '  L' + t.level).concat(['CANCEL']);
        for (let r = 0; r < 8 && this.top + r < rows.length; r++) {
          const y = 24 + r * 12, k = this.top + r;
          F.draw(dst, rows[k], 24, y, P.ink);
        }
        U.cursor(dst, 14, 24 + Math.round(this.cursor.x * 12));
        const t = CD.state.box[this.i];
        if (t) dst.blit(CD.trainArt.sprite(t.id, 'front'), 168, 40);
        U.frame(dst, 4, 128, 232, 28);
        F.draw(dst, t ? 'Take out ' + T.name(t) + '?' : 'Close the storage list.', 12, 138, P.ink);
      }, this.bornAt);
    }
  }
  function* storage() {
    CD.audio.sfx('select');
    yield* U.say('{PLAYER} logged into the depot storage system.');
    for (;;) {
      const r = yield* U.choose(['WITHDRAW', 'DEPOSIT', 'LOG OFF'], { x: 140, y: 20, w: 96 });
      if (r === 0) {
        if (!CD.state.box.length) { yield* U.say('There are no trains in storage.'); continue; }
        if (CD.state.party.length >= 6) { yield* U.say('Your party is full! Deposit a train first.'); continue; }
        const i = yield* E.run(new BoxList('WITHDRAW'));
        if (i < 0) continue;
        const t = CD.state.box.splice(i, 1)[0];
        CD.state.party.push(t);
        yield* U.say(`${T.name(t)} rejoined your party.`);
      } else if (r === 1) {
        if (CD.state.party.length <= 1) { yield* U.say("You can't deposit your last train!"); continue; }
        const i = yield* CD.partyScreen.pick({ title: 'Deposit which train?' });
        if (i < 0) continue;
        const able = CD.state.party.filter((t, j) => j !== i && t.hp > 0).length;
        if (!able) { yield* U.say('You need at least one train that can run!'); continue; }
        const t = CD.state.party.splice(i, 1)[0];
        CD.state.box.push(t);
        yield* U.say(`${T.name(t)} was stored in the depot.`);
      } else return;
    }
  }

  // ---------- mart ----------
  class ShopList {
    constructor(ids, mode, opts) {
      this.opts = opts || {};
      this.ids = ids;
      this.mode = mode;
      this.i = 0;
      this._opened = false;
      this.motion = new U.WindowMotion({ mode: 'fadeSlide', animate: this.opts.animate !== false });
      this.cursor = new U.CursorTrack(0);
    }
    topRow() { return Math.max(0, Math.min(this.i - 3, this.ids.length + 1 - 6)); }
    enter() {
      if (this._opened) {
        // Re-pushed beneath Qty: stay settled without replaying the open transition.
        this.motion.animate = false;
        this.motion.closing = false;
        this.motion.done = false;
        this.motion.start(this.bornAt);
      } else {
        this._opened = true;
        this.motion.start(this.bornAt);
      }
    }
    tick() { if (this.motion.closing && this.motion.stepClose()) this.done = true; }
    price(id) { const p = CD.items.get(id).price; return this.mode === 'sell' ? Math.floor(p / 2) : p; }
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
        const visRow = this.i - this.topRow();
        if (Math.abs(this.i - prev) > 1) this.cursor.snap(visRow);
        else this.cursor.aim(visRow);
      }
      if (I.pressed.a) {
        CD.audio.sfx('select');
        if (this.i < this.ids.length) {
          this.result = this.ids[this.i];
          this.done = true;
        } else {
          this.result = null;
          this.motion.close();
        }
      } else if (I.pressed.b) {
        CD.audio.sfx('cancel');
        this.result = null;
        this.motion.close();
      }
    }
    draw(s) {
      this.motion.draw(s, 0, 0, CD.gfx.W, CD.gfx.H, t => {
        U.frame(t, 4, 4, 100, 20);
        F.draw(t, '\x07' + CD.state.money, 12, 10, P.ink);
        U.frame(t, 60, 26, 176, 84);
        const rows = this.ids.concat(['__']);
        const top = this.topRow();
        for (let r = 0; r < 6 && top + r < rows.length; r++) {
          const k = top + r, id = rows[k], y = 34 + r * 12;
          if (id === '__') F.draw(t, 'CANCEL', 78, y, P.ink);
          else { F.draw(t, CD.items.name(id), 78, y, P.ink); F.drawRight(t, this.mode === 'sell' ? '\x08' + CD.state.bag[id] + '  \x07' + this.price(id) : '\x07' + this.price(id), 228, y, P.ink); }
        }
        U.cursor(t, 70, 34 + Math.round(this.cursor.x * 12));
        U.frame(t, 4, 112, 232, 46);
        const id = this.ids[this.i];
        F.wrap(id ? CD.items.get(id).desc : 'Leave the counter.', 214).forEach((ln, j) => F.draw(t, ln, 12, 122 + j * 14, P.ink));
      }, this.bornAt);
    }
  }
  class Qty {
    constructor(max, unit, opts) {
      this.opts = opts || {};
      this.n = 1;
      this.max = Math.max(1, max);
      this.unit = unit;
      this.motion = new U.WindowMotion({ mode: 'fadeSlide', animate: this.opts.animate !== false });
      this.cursor = new U.CursorTrack(0);
    }
    enter() { this.motion.start(this.bornAt); }
    tick() { if (this.motion.closing && this.motion.stepClose()) this.done = true; }
    update(a) {
      if (this.motion.closing) {
        if (this.motion.stepClose()) this.done = true;
        return;
      }
      if (!a) return;
      this.cursor.update();
      if (I.repeat.up) { this.n = this.n >= this.max ? 1 : this.n + 1; this.cursor.snap(-1); this.cursor.aim(0); CD.audio.sfx('cursor'); }
      if (I.repeat.down) { this.n = this.n <= 1 ? this.max : this.n - 1; this.cursor.snap(1); this.cursor.aim(0); CD.audio.sfx('cursor'); }
      if (I.repeat.right) { this.n = Math.min(this.max, this.n + 10); this.cursor.snap(-1); this.cursor.aim(0); CD.audio.sfx('cursor'); }
      if (I.repeat.left) { this.n = Math.max(1, this.n - 10); this.cursor.snap(1); this.cursor.aim(0); CD.audio.sfx('cursor'); }
      if (I.pressed.a) { CD.audio.sfx('select'); this.result = this.n; this.motion.close(); }
      if (I.pressed.b) { CD.audio.sfx('cancel'); this.result = 0; this.motion.close(); }
    }
    draw(s) {
      this.motion.draw(s, 136, 84, 100, 26, (t, ox, oy) => {
        U.frame(t, ox, oy, 100, 26, { paper: P.cream });
        const dy = Math.round(this.cursor.x * 2);
        F.draw(t, '\x08' + String(this.n).padStart(2, '0'), ox + 8, oy + 9 + dy, P.ink);
        F.drawRight(t, '\x07' + this.unit * this.n, ox + 92, oy + 9, P.ink);
      }, this.bornAt);
    }
  }
  function* mart(stock) {
    const S = t => U.say(t, { speaker: 'CLERK' });
    yield* S('Hi there! May I help you?');
    for (;;) {
      const r = yield* U.choose(['BUY', 'SELL', 'QUIT'], { x: 4, y: 4, w: 64 });
      if (r === 0) {
        for (;;) {
          const list = new ShopList(stock, 'buy');
          const id = yield* E.run(list);
          if (!id) break;
          const item = CD.items.get(id);
          const q = new Qty(Math.min(99, Math.floor(CD.state.money / item.price)), item.price);
          if (q.max < 1 || CD.state.money < item.price) { yield* S("You don't have enough money."); continue; }
          E.push(list); const n = yield* E.run(q); E.remove(list);
          if (!n) continue;
          const c = yield* U.ask(`${item.name}, and you want ${n}. That will be \x07${item.price * n}. OK?`);
          if (c !== 0) continue;
          if (buy(id, n)) { CD.audio.sfx('save'); yield* S('Here you are! Thank you!'); }
          else yield* S("You don't have enough money.");
        }
      } else if (r === 1) {
        for (;;) {
          const ids = Object.keys(CD.state.bag).filter(k => CD.state.bag[k] > 0 && CD.items.get(k) && CD.items.get(k).kind !== 'key');
          if (!ids.length) { yield* S("You don't have anything I can buy."); break; }
          const list = new ShopList(ids, 'sell');
          const id = yield* E.run(list);
          if (!id) break;
          const q = new Qty(CD.state.bag[id], Math.floor(CD.items.get(id).price / 2));
          E.push(list); const n = yield* E.run(q); E.remove(list);
          if (!n) continue;
          const c = yield* U.ask(`I can pay \x07${Math.floor(CD.items.get(id).price / 2) * n} for that. OK?`);
          if (c === 0 && sell(id, n)) CD.audio.sfx('save');
        }
      } else { yield* S('Please come again!'); return; }
    }
  }

  CD.town = { spend, buy, sell, nurse, storage, mart, ShopList, BoxList, Qty };
})(window.CD);
