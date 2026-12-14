// The START menu and its simple screens: trainer card, options and save.
// Party, bag and Traindex screens register themselves in CD.menu.screens.
(function (CD) {
  'use strict';
  const E = CD.engine, I = CD.input, U = CD.ui, F = CD.font;
  const P = CD.pal;

  const screens = {};   // name -> generator function opening that screen

  function fmtTime(frames) {
    const m = Math.floor(frames / 3600), h = Math.floor(m / 60);
    return h + ':' + String(m % 60).padStart(2, '0');
  }

  function championLabel(st) {
    if (!st || typeof st !== 'object') return '';
    const flags = (st.flags && typeof st.flags === 'object') ? st.flags : {};
    if (!flags.champion) return '';
    const hall = Array.isArray(st.hallOfConductors) ? st.hallOfConductors : [];
    const clears = Math.max(1, hall.length);
    return clears > 1 ? 'CHAMPION x' + clears : 'CHAMPION';
  }

  function* card() {
    const st = (CD.state && typeof CD.state === 'object') ? CD.state : {};
    const name = (typeof st.name === 'string' && st.name) ? st.name : 'ALEX';
    const badges = Array.isArray(st.badges) ? st.badges : [];
    const caught = (st.dex && st.dex.caught && typeof st.dex.caught === 'object') ? Object.keys(st.dex.caught).length : 0;
    const money = Number.isFinite(st.money) ? st.money : 0;
    const frames = Number.isFinite(st.frames) ? st.frames : 0;
    const champText = championLabel(st);
    const motion = new U.WindowMotion({ mode: 'fadeSlide' });
    const sc = {
      opaque: false,
      motion,
      enter() { motion.start(this.bornAt); },
      tick() { if (motion.closing && motion.stepClose()) this.done = true; },
      update(a) {
        if (motion.closing) { if (motion.stepClose()) this.done = true; return; }
        if (a && (I.pressed.a || I.pressed.b)) { CD.audio.sfx('cancel'); motion.close(); }
      },
      draw(s) {
        CD.overworld.drawWorld(s);
        motion.draw(s, 12, 10, 216, 140, (t, ox, oy) => {
          U.frame(t, ox, oy, 216, 140, { paper: '#f4ecd8' });
          t.fill(ox + 4, oy + 4, 208, 18, '#8b5230'); t.hline(ox + 4, oy + 21, 208, P.brass);
          F.draw(t, 'CONDUCTOR PASS', ox + 10, oy + 10, P.cream, P.ink);
          F.drawRight(t, 'No. ' + String((name.charCodeAt(0) * 7919) % 100000).padStart(5, '0'), ox + 206, oy + 10, P.brassL);
          const rows = [['NAME', name], ['MONEY', '\x07' + money], ['TRAINDEX', caught + ' caught'], ['TIME', fmtTime(frames)]];
          rows.forEach(([k, v], i) => { F.draw(t, k, ox + 12, oy + 32 + i * 14, '#8a6a52'); F.draw(t, v, ox + 76, oy + 32 + i * 14, P.ink); });
          const f = CD.chars.frames('player');
          t.blitScaled(f.down[0], ox + 158, oy + 28, 2);
          F.draw(t, 'RAIL BADGES', ox + 12, oy + 94, '#8a6a52');
          if (champText) {
            const bx = ox + 114, by = oy + 91, bw = 94, bh = 12;
            t.fill(bx, by, bw, bh, '#8b5230');
            t.hline(bx, by, bw, P.brassL);
            t.hline(bx, by + bh - 1, bw, P.brassD);
            t.ellipse(bx + 7, by + 6, 4, 4, P.brassL);
            t.px(bx + 7, by + 6, '#fff8d0');
            F.drawRight(t, champText, bx + bw - 4, by + 3, P.cream, P.ink);
          }
          for (let i = 0; i < 8; i++) {
            const x = ox + 14 + i * 24, y = oy + 108;
            const got = badges[i];
            t.ellipse(x + 8, y + 8, 8, 8, got ? P.brassD : '#d8ccb4');
            t.ellipse(x + 8, y + 8, 6, 6, got ? P.brass : '#e8dcc4');
            if (got && CD.badges && CD.badges.draw) CD.badges.draw(t, got, x + 8, y + 8);
          }
        }, this.bornAt);
      },
    };
    yield* E.run(sc);
  }

  function* options() {
    const st = CD.state;
    const speeds = ['slow', 'mid', 'fast'];
    let start = 0;
    let first = true;
    for (;;) {
      const items = [
        'TEXT SPEED: ' + st.options.textSpeed.toUpperCase(),
        'MUSIC: ' + st.options.musicVolume,
        'SFX: ' + st.options.sfxVolume,
        'BATTLE ANIMS: ' + (st.options.battleAnims ? 'ON' : 'OFF'),
        'DONE',
      ];
      const r = yield* U.choose(items, { x: 60, y: 30, w: 150, cancel: 4, start, animate: first });
      first = false;
      start = r;
      if (r === 0) st.options.textSpeed = speeds[(speeds.indexOf(st.options.textSpeed) + 1) % 3];
      else if (r === 1) { st.options.musicVolume = (st.options.musicVolume + 1) % 11; CD.audio.setMusicVolume(st.options.musicVolume); }
      else if (r === 2) { st.options.sfxVolume = (st.options.sfxVolume + 1) % 11; CD.audio.setSfxVolume(st.options.sfxVolume); }
      else if (r === 3) st.options.battleAnims = !st.options.battleAnims;
      else return;
    }
  }

  function* doSave() {
    const r = yield* U.ask('Would you like to save your journey?');
    if (r !== 0) return;
    const slots = CD.save.slots();
    const labels = slots.map(s => s.exists ? 'SLOT ' + s.slot + ': ' + s.summary.name : 'SLOT ' + s.slot + ': EMPTY');
    const slot = yield* U.choose(labels.concat(['CANCEL']), { x: 44, y: 30, w: 152, cancel: labels.length });
    if (slot === undefined || slot < 0 || slot >= slots.length) return;
    const res = CD.save.save(slot + 1);
    if (res.ok) { CD.audio.sfx('save'); yield* U.say('{PLAYER} saved the journey!'); }
    else yield* U.say(res.error);
  }

  // A read-only bag listing; the party slice replaces it with a usable bag
  screens.bag = function* () {
    const ids = Object.keys(CD.state.bag).filter(k => CD.state.bag[k] > 0);
    if (!ids.length) { yield* U.say('The bag is empty.'); return; }
    const items = ids.map(k => CD.items.name(k) + '  \x08' + CD.state.bag[k]).concat(['CANCEL']);
    yield* U.choose(items, { x: 40, y: 8, w: 160 });
  };

  // A plain party summary; the party slice replaces it with the full screen
  screens.party = function* () {
    const items = CD.state.party.map(t => CD.train.name(t) + '  L' + t.level + '  ' + t.hp + '/' + t.stats.hp).concat(['CANCEL']);
    yield* U.choose(items, { x: 30, y: 8, w: 180 });
  };

  let last = 0;
  function* open() {
    CD.audio.sfx('select');
    for (;;) {
      const st = CD.state;
      const entries = [];
      if (st.flags.gotDex) entries.push(['TRAINDEX', screens.dex]);
      if (st.party.length) entries.push(['TRAINS', screens.party]);
      entries.push(['BAG', screens.bag]);
      entries.push([st.name, card]);
      entries.push(['SAVE', doSave]);
      entries.push(['OPTIONS', options]);
      entries.push(['EXIT', null]);
      const r = yield* U.choose(entries.map(e => e[0]), { x: 160, y: 4, w: 76, start: Math.min(last, entries.length - 1), cancel: entries.length - 1 });
      last = r;
      const fn = entries[r][1];
      if (!fn) return;
      const done = yield* fn();
      if (done === 'close') return;
    }
  }

  CD.menu = { open, screens, card, options, doSave, fmtTime, championLabel };
})(window.CD);
