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

  function safeObj(v) {
    return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  }
  function safeArr(v) {
    return Array.isArray(v) ? v : [];
  }
  function countTruthy(obj) {
    let n = 0;
    for (const k in obj) if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k]) n++;
    return n;
  }
  function countUniqueBadges(arr) {
    const seen = new Set();
    for (let i = 0; i < arr.length; i++) {
      const b = arr[i];
      if (typeof b === 'string' && b) seen.add(b);
    }
    return seen.size;
  }
  function countDefeatedTrainers(trainers, flags) {
    let n = 0;
    for (const k in trainers) {
      if (!Object.prototype.hasOwnProperty.call(trainers, k) || !trainers[k]) continue;
      if (k === 'rival1' && !flags.beatRival1) continue;
      n++;
    }
    return n;
  }
  function countRematches(flags) {
    const gyms = (CD.gyms && Array.isArray(CD.gyms.LIST)) ? CD.gyms.LIST : [];
    if (gyms.length > 0) {
      let n = 0;
      for (let i = 0; i < gyms.length; i++) {
        const g = gyms[i];
        if (g && typeof g.badge === 'string' && flags['rematch_' + g.badge]) n++;
      }
      return n;
    }
    const fallback = ['harbor', 'voltage', 'boiler', 'piston', 'levitation', 'specter', 'fusion', 'summit'];
    let n = 0;
    for (let i = 0; i < fallback.length; i++) if (flags['rematch_' + fallback[i]]) n++;
    return n;
  }

  // 16 original railway milestones computed live from existing CD.state fields.
  const STAMPS = Object.freeze([
    Object.freeze({
      id: 'first_dispatch', code: 'DSP', icon: 'wheel',
      name: 'FIRST DISPATCH', hint: 'Choose a starter at Cypress Lab',
      check: (st, ctx) => !!ctx.flags.gotStarter,
    }),
    Object.freeze({
      id: 'first_victory', code: 'VIC', icon: 'bolt',
      name: 'FIRST VICTORY', hint: 'Win your first conductor battle',
      check: (st, ctx) => !!ctx.flags.beatRival1 || ctx.defeatedTrainers >= 1,
    }),
    Object.freeze({
      id: 'first_badge', code: 'BD1', icon: 'anchor',
      name: 'FIRST SIGNAL', hint: 'Earn your first Rail Badge',
      check: (st, ctx) => ctx.badgeCount >= 1,
    }),
    Object.freeze({
      id: 'halfway_line', code: 'BD4', icon: 'flame',
      name: 'HALFWAY LINE', hint: 'Earn 4 Rail Badges',
      check: (st, ctx) => ctx.badgeCount >= 4,
    }),
    Object.freeze({
      id: 'full_circuit', code: 'BD8', icon: 'peak',
      name: 'FULL CIRCUIT', hint: 'Earn all 8 Rail Badges',
      check: (st, ctx) => ctx.badgeCount >= 8,
    }),
    Object.freeze({
      id: 'dex_spotter', code: 'DX1', icon: 'lantern',
      name: 'RAIL SPOTTER', hint: 'Catch 10 species in Traindex',
      check: (st, ctx) => ctx.caughtCount >= 10,
    }),
    Object.freeze({
      id: 'dex_archivist', code: 'DX3', icon: 'atom',
      name: 'LINE ARCHIVIST', hint: 'Catch 30 species in Traindex',
      check: (st, ctx) => ctx.caughtCount >= 30,
    }),
    Object.freeze({
      id: 'route_veteran', code: 'VET', icon: 'signal',
      name: 'ROUTE VETERAN', hint: 'Defeat 10 conductors on the line',
      check: (st, ctx) => ctx.defeatedTrainers >= 10,
    }),
    Object.freeze({
      id: 'supply_forager', code: 'SUP', icon: 'crate',
      name: 'SUPPLY FORAGER', hint: 'Collect 5 route supply crates',
      check: (st, ctx) => ctx.pickupCount >= 5,
    }),
    Object.freeze({
      id: 'steam_punk_act1', code: 'SP1', icon: 'wrenches',
      name: 'DIESEL DEN HERO', hint: 'Beat Cinder & Ash in Diesel Den',
      check: (st, ctx) => !!ctx.flags.steamPunkAct1Complete,
    }),
    Object.freeze({
      id: 'steam_punk_act2', code: 'SP2', icon: 'gear',
      name: 'LANTERN GUARD', hint: 'Beat Boss Grease in Sanctuary',
      check: (st, ctx) => !!ctx.flags.steamPunkAct2Complete,
    }),
    Object.freeze({
      id: 'grand_champion', code: 'CHP', icon: 'crown',
      name: 'GRAND CHAMPION', hint: 'Enter the Hall of Conductors',
      check: (st, ctx) => !!ctx.flags.champion || ctx.hallCount >= 1,
    }),
    Object.freeze({
      id: 'dex_curator', code: 'DX6', icon: 'compass',
      name: 'RAIL CURATOR', hint: 'Catch 60 species in Traindex',
      check: (st, ctx) => ctx.caughtCount >= 60,
    }),
    Object.freeze({
      id: 'dex_master', code: 'DXC', icon: 'ribbon',
      name: 'CENTURY LOG', hint: 'Catch 100 species in Traindex',
      check: (st, ctx) => ctx.caughtCount >= 100,
    }),
    Object.freeze({
      id: 'dex_complete', code: 'DXF', icon: 'star',
      name: 'GRAND TRAINDEX', hint: 'Catch all 151 Traindex species',
      check: (st, ctx) => ctx.caughtCount >= 151,
    }),
    Object.freeze({
      id: 'rematch_circuit', code: 'RM8', icon: 'trophy',
      name: 'MASTER CIRCUIT', hint: 'Win all 8 gym rematches',
      check: (st, ctx) => ctx.rematchCount >= 8,
    }),
  ]);

  function evaluateStamps(st) {
    const raw = (arguments.length === 0) ? CD.state : st;
    const s = safeObj(raw);
    const flags = safeObj(s.flags);
    const dex = safeObj(s.dex);
    const caught = safeObj(dex.caught);
    const trainers = safeObj(s.trainers);
    const items = safeObj(s.items);
    const badges = safeArr(s.badges);
    const hall = safeArr(s.hallOfConductors);
    const party = safeArr(s.party);
    const ctx = {
      flags,
      badgeCount: countUniqueBadges(badges),
      caughtCount: countTruthy(caught),
      defeatedTrainers: countDefeatedTrainers(trainers, flags),
      pickupCount: countTruthy(items),
      hallCount: hall.filter(e => e && typeof e === 'object').length,
      partyCount: party.filter(t => t && typeof t === 'object').length,
      rematchCount: countRematches(flags),
    };
    return STAMPS.map(def => ({
      id: def.id,
      code: def.code,
      icon: def.icon,
      name: def.name,
      hint: def.hint,
      earned: !!def.check(s, ctx),
    }));
  }

  function stampSummary(st) {
    const stamps = (arguments.length === 0) ? evaluateStamps() : evaluateStamps(st);
    let earned = 0;
    for (let i = 0; i < stamps.length; i++) if (stamps[i].earned) earned++;
    return { earned, total: stamps.length, stamps };
  }

  function drawStampEmblem(t, icon, cx, cy) {
    const dark = '#4d3110';
    const hi = '#f7d58b';
    switch (icon) {
      case 'wheel':
        t.fill(cx - 2, cy - 3, 5, 1, dark);
        t.fill(cx - 2, cy + 3, 5, 1, dark);
        t.fill(cx - 3, cy - 2, 1, 5, dark);
        t.fill(cx + 3, cy - 2, 1, 5, dark);
        t.fill(cx - 2, cy, 5, 1, dark);
        t.fill(cx, cy - 2, 1, 5, dark);
        t.px(cx, cy, hi);
        break;
      case 'bolt':
        t.fill(cx + 1, cy - 4, 2, 2, dark);
        t.fill(cx, cy - 2, 2, 2, dark);
        t.fill(cx - 1, cy, 4, 1, dark);
        t.fill(cx, cy + 1, 2, 2, dark);
        t.fill(cx - 1, cy + 3, 2, 1, dark);
        break;
      case 'anchor':
        t.fill(cx, cy - 4, 1, 8, dark);
        t.fill(cx - 2, cy - 2, 5, 1, dark);
        t.px(cx - 3, cy + 2, dark);
        t.px(cx + 3, cy + 2, dark);
        t.fill(cx - 2, cy + 3, 5, 1, dark);
        break;
      case 'flame':
        t.fill(cx, cy - 4, 1, 2, dark);
        t.fill(cx - 1, cy - 2, 3, 2, dark);
        t.fill(cx - 2, cy, 5, 3, dark);
        t.fill(cx - 1, cy + 3, 3, 1, dark);
        break;
      case 'peak':
        t.px(cx, cy - 3, dark);
        t.fill(cx - 1, cy - 2, 3, 2, dark);
        t.fill(cx - 2, cy, 5, 2, dark);
        t.fill(cx - 3, cy + 2, 7, 2, dark);
        t.px(cx, cy - 1, hi);
        break;
      case 'lantern':
        t.fill(cx - 1, cy - 4, 3, 1, dark);
        t.fill(cx - 2, cy - 2, 5, 5, dark);
        t.fill(cx - 1, cy - 1, 3, 3, hi);
        t.fill(cx - 2, cy + 3, 5, 1, dark);
        break;
      case 'atom':
        t.fill(cx - 3, cy - 1, 7, 3, dark);
        t.fill(cx - 1, cy - 3, 3, 7, dark);
        t.fill(cx - 2, cy - 2, 5, 5, dark);
        t.fill(cx - 1, cy - 1, 3, 3, hi);
        t.px(cx, cy, dark);
        break;
      case 'signal':
        t.fill(cx - 1, cy - 4, 3, 6, dark);
        t.fill(cx, cy + 2, 1, 2, dark);
        t.fill(cx - 2, cy + 3, 5, 1, dark);
        t.px(cx, cy - 3, hi);
        t.px(cx, cy, hi);
        break;
      case 'crate':
        t.fill(cx - 3, cy - 3, 7, 7, dark);
        t.fill(cx - 2, cy - 2, 5, 5, hi);
        t.fill(cx - 2, cy, 5, 1, dark);
        t.fill(cx, cy - 2, 1, 5, dark);
        break;
      case 'wrenches':
        t.fill(cx - 3, cy - 3, 2, 2, dark);
        t.fill(cx - 1, cy - 1, 3, 3, dark);
        t.fill(cx + 2, cy + 2, 2, 2, dark);
        t.fill(cx + 2, cy - 3, 2, 2, dark);
        t.fill(cx - 3, cy + 2, 2, 2, dark);
        break;
      case 'gear':
        t.fill(cx - 1, cy - 4, 3, 9, dark);
        t.fill(cx - 4, cy - 1, 9, 3, dark);
        t.fill(cx - 3, cy - 3, 7, 7, dark);
        t.fill(cx - 1, cy - 1, 3, 3, hi);
        break;
      case 'crown':
        t.fill(cx - 3, cy + 1, 7, 3, dark);
        t.fill(cx - 3, cy - 2, 1, 3, dark);
        t.fill(cx, cy - 3, 1, 4, dark);
        t.fill(cx + 3, cy - 2, 1, 3, dark);
        t.fill(cx - 2, cy, 5, 1, dark);
        t.px(cx - 2, cy + 2, hi);
        t.px(cx, cy + 2, hi);
        t.px(cx + 2, cy + 2, hi);
        break;
      case 'compass':
        t.fill(cx, cy - 4, 1, 9, dark);
        t.fill(cx - 4, cy, 9, 1, dark);
        t.fill(cx - 2, cy - 2, 5, 5, dark);
        t.fill(cx - 1, cy - 1, 3, 3, hi);
        t.px(cx, cy - 2, hi);
        t.px(cx, cy, dark);
        break;
      case 'ribbon':
        t.fill(cx - 2, cy - 3, 5, 4, dark);
        t.fill(cx - 1, cy - 2, 3, 2, hi);
        t.fill(cx - 2, cy + 1, 2, 3, dark);
        t.fill(cx + 1, cy + 1, 2, 3, dark);
        t.px(cx - 2, cy + 4, dark);
        t.px(cx + 2, cy + 4, dark);
        break;
      case 'star':
        t.fill(cx, cy - 4, 1, 9, dark);
        t.fill(cx - 4, cy, 9, 1, dark);
        t.fill(cx - 2, cy - 2, 5, 5, dark);
        t.fill(cx - 1, cy - 1, 3, 3, hi);
        t.px(cx - 3, cy - 3, dark);
        t.px(cx + 3, cy - 3, dark);
        t.px(cx - 3, cy + 3, dark);
        t.px(cx + 3, cy + 3, dark);
        break;
      case 'trophy':
        t.fill(cx - 3, cy - 3, 7, 3, dark);
        t.fill(cx - 2, cy, 5, 1, dark);
        t.fill(cx - 1, cy + 1, 3, 2, dark);
        t.fill(cx - 2, cy + 3, 5, 1, dark);
        t.fill(cx - 2, cy - 2, 5, 1, hi);
        t.px(cx - 4, cy - 2, dark);
        t.px(cx + 4, cy - 2, dark);
        break;
    }
  }

  function drawSelectionBracket(t, cx, cy) {
    const s = 11, len = 4;
    t.fill(cx - s, cy - s, len, 1, P.ink);
    t.fill(cx - s, cy - s, 1, len, P.ink);
    t.fill(cx + s - len + 1, cy - s, len, 1, P.ink);
    t.fill(cx + s, cy - s, 1, len, P.ink);
    t.fill(cx - s, cy + s, len, 1, P.ink);
    t.fill(cx - s, cy + s - len + 1, 1, len, P.ink);
    t.fill(cx + s - len + 1, cy + s, len, 1, P.ink);
    t.fill(cx + s, cy + s - len + 1, 1, len, P.ink);
  }

  function* card() {
    const st = safeObj(CD.state);
    const name = (typeof st.name === 'string' && st.name) ? st.name : 'ALEX';
    const badges = safeArr(st.badges);
    const caught = countTruthy(safeObj(safeObj(st.dex).caught));
    const money = Number.isFinite(st.money) ? st.money : 0;
    const frames = Number.isFinite(st.frames) ? st.frames : 0;
    const champText = championLabel(st);
    const summary = stampSummary(st);
    const motion = new U.WindowMotion({ mode: 'fadeSlide' });
    const badgeNames = badges.filter(b => typeof b === 'string' && b.trim());
    const badgeCount = countUniqueBadges(badges);
    const STAMPS_PER_PAGE = 12;
    const stampPages = Math.max(1, Math.ceil((summary ? summary.total : 0) / STAMPS_PER_PAGE));
    const totalPages = 1 + stampPages;
    const sc = {
      opaque: false,
      motion,
      page: 0,
      totalPages,
      stampsPerPage: STAMPS_PER_PAGE,
      stampIdx: 0,
      announceCurrent(isEntry) {
        if (this.page === 0) {
          const badgePart = badgeCount > 0
            ? `${badgeCount} of 8 Rail Badges (${badgeNames.join(', ')})`
            : '0 of 8 Rail Badges';
          const parts = [
            `Conductor Pass: ${name}`,
            `Money ${money}`,
            `Traindex ${caught} caught`,
            `Time ${fmtTime(frames)}`,
            badgePart,
          ];
          if (champText) parts.push(champText);
          if (summary && Number.isFinite(summary.earned) && Number.isFinite(summary.total)) {
            parts.push(`Stamps ${summary.earned} of ${summary.total}`);
          }
          U.announcePolite(parts.join(', '));
          return;
        }
        const stamps = summary && Array.isArray(summary.stamps) ? summary.stamps : [];
        const sel = stamps[this.stampIdx] || stamps[0];
        if (!sel) return;
        const status = sel.earned ? 'earned' : 'locked';
        const detail = sel.hint ? `${sel.name}, ${status}. ${sel.hint}` : `${sel.name}, ${status}`;
        const pageLabel = `Page ${this.page + 1} of ${totalPages}`;
        U.announcePolite(
          isEntry
            ? `Conductor Pass Stamps, ${pageLabel} (${summary.earned} of ${summary.total}): ${detail}`
            : detail
        );
      },
      enter() { motion.start(this.bornAt); this.announceCurrent(true); },
      tick() { if (motion.closing && motion.stepClose()) this.done = true; },
      update(a) {
        if (motion.closing) { if (motion.stepClose()) this.done = true; return; }
        if (!a) return;
        if (I.pressed.left || I.pressed.right) {
          const dir = I.pressed.right ? 1 : -1;
          this.page = (this.page + dir + totalPages) % totalPages;
          if (this.page >= 1 && summary.total > 0) {
            const pageStart = (this.page - 1) * STAMPS_PER_PAGE;
            const pageEnd = Math.min(summary.total, pageStart + STAMPS_PER_PAGE);
            if (this.stampIdx < pageStart || this.stampIdx >= pageEnd) this.stampIdx = pageStart;
          }
          CD.audio.sfx('cursor');
          this.announceCurrent(true);
          return;
        }
        if (this.page >= 1) {
          if (I.pressed.up && summary.total > 0) {
            const prevPage = this.page;
            this.stampIdx = (this.stampIdx + summary.total - 1) % summary.total;
            this.page = 1 + Math.floor(this.stampIdx / STAMPS_PER_PAGE);
            CD.audio.sfx('cursor');
            this.announceCurrent(this.page !== prevPage);
            return;
          }
          if (I.pressed.down && summary.total > 0) {
            const prevPage = this.page;
            this.stampIdx = (this.stampIdx + 1) % summary.total;
            this.page = 1 + Math.floor(this.stampIdx / STAMPS_PER_PAGE);
            CD.audio.sfx('cursor');
            this.announceCurrent(this.page !== prevPage);
            return;
          }
          if (I.pressed.b) { CD.audio.sfx('cancel'); motion.close(); }
          return;
        }
        if (I.pressed.a || I.pressed.b) { CD.audio.sfx('cancel'); motion.close(); }
      },
      draw(s) {
        if (CD.state && typeof CD.state.map === 'string' && CD.world && CD.world.maps && CD.world.maps[CD.state.map]) {
          CD.overworld.drawWorld(s);
        } else {
          s.fill(0, 0, s.w, s.h, P.black);
        }
        motion.draw(s, 12, 10, 216, 140, (t, ox, oy) => {
          U.frame(t, ox, oy, 216, 140, { paper: '#f4ecd8' });
          t.fill(ox + 4, oy + 4, 208, 18, '#8b5230'); t.hline(ox + 4, oy + 21, 208, P.brass);
          F.draw(t, 'CONDUCTOR PASS', ox + 10, oy + 10, P.cream, P.ink);
          if (this.page === 0) {
            F.drawRight(t, 'No. ' + String((name.charCodeAt(0) * 7919) % 100000).padStart(5, '0'), ox + 206, oy + 10, P.brassL);
            const rows = [['NAME', name], ['MONEY', '\x07' + money], ['TRAINDEX', caught + ' caught'], ['TIME', fmtTime(frames)]];
            rows.forEach(([k, v], i) => { F.draw(t, k, ox + 12, oy + 32 + i * 14, P.inkMuted); F.draw(t, v, ox + 76, oy + 32 + i * 14, P.ink); });
            const f = CD.chars.frames('player');
            t.blitScaled(f.down[0], ox + 158, oy + 28, 2);
            F.draw(t, 'RAIL BADGES', ox + 12, oy + 94, P.inkMuted);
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
            F.drawRight(t, '< > STAMPS', ox + 206, oy + 127, P.inkMuted);
          } else {
            F.drawRight(t, 'PAGE ' + (this.page + 1) + '/' + totalPages + ' < >', ox + 206, oy + 10, P.brassL);
            const cols = 4, startX = ox + 36, startY = oy + 36, stepX = 48, stepY = 27;
            const pageStart = (this.page - 1) * STAMPS_PER_PAGE;
            const pageEnd = Math.min(summary.stamps.length, pageStart + STAMPS_PER_PAGE);
            for (let i = pageStart; i < pageEnd; i++) {
              const stmp = summary.stamps[i];
              const local = i - pageStart;
              const cx = startX + (local % cols) * stepX;
              const cy = startY + Math.floor(local / cols) * stepY;
              if (stmp.earned) {
                t.ellipse(cx, cy, 8, 8, P.brassD);
                t.ellipse(cx, cy, 7, 7, '#e5b34b');
                t.fill(cx - 3, cy - 5, 4, 1, '#f7d58b');
                t.fill(cx - 5, cy - 3, 1, 2, '#f7d58b');
                drawStampEmblem(t, stmp.icon, cx, cy);
              } else {
                t.ellipse(cx, cy, 8, 8, '#cbb597');
                t.ellipse(cx, cy, 7, 7, '#d8c5a8');
              }
              if (i === this.stampIdx) drawSelectionBracket(t, cx, cy);
            }
            // Recessed bottom caption strip with selected stamp name, count, and hint
            t.fill(ox + 4, oy + 107, 208, 29, '#dfd0b4');
            t.hline(ox + 4, oy + 107, 208, P.ink);
            const sel = summary.stamps[this.stampIdx] || summary.stamps[0];
            if (sel) {
              F.draw(t, sel.name, ox + 9, oy + 111, P.ink);
              F.drawRight(t, 'STAMPS ' + summary.earned + '/' + summary.total, ox + 207, oy + 111, P.inkCopper);
              F.draw(t, sel.hint, ox + 9, oy + 123, '#4d3110');
            }
          }
        }, this.bornAt);
      },
    };
    yield* E.run(sc);
  }

  function getMotionSafety() {
    return (typeof window !== 'undefined' && window.ConductedMotionSafety) ? window.ConductedMotionSafety : null;
  }

  function reducedMotionLabel(st) {
    const ms = getMotionSafety();
    if (ms && typeof ms.getMode === 'function') {
      const m = ms.getMode();
      if (m === 'reduce') return 'ON';
      if (m === 'full') return 'OFF';
      return 'AUTO';
    }
    return (st && st.options && st.options.reducedMotion) ? 'ON' : 'OFF';
  }

  function cycleReducedMotion(st) {
    const ms = getMotionSafety();
    if (ms && typeof ms.getMode === 'function' && typeof ms.setMode === 'function') {
      const modes = ['auto', 'reduce', 'full'];
      const idx = modes.indexOf(ms.getMode());
      const next = modes[(idx + 1) % modes.length];
      ms.setMode(next, { announce: true });
      return;
    }
    if (st && st.options) st.options.reducedMotion = !st.options.reducedMotion;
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
        'REDUCED MOTION: ' + reducedMotionLabel(st),
        'DONE',
      ];
      const r = yield* U.choose(items, { x: 60, y: 30, w: 150, cancel: 5, start, animate: first });
      first = false;
      start = r;
      if (r === 0) st.options.textSpeed = speeds[(speeds.indexOf(st.options.textSpeed) + 1) % 3];
      else if (r === 1) { st.options.musicVolume = (st.options.musicVolume + 1) % 11; CD.audio.setMusicVolume(st.options.musicVolume); }
      else if (r === 2) { st.options.sfxVolume = (st.options.sfxVolume + 1) % 11; CD.audio.setSfxVolume(st.options.sfxVolume); }
      else if (r === 3) st.options.battleAnims = !st.options.battleAnims;
      else if (r === 4) cycleReducedMotion(st);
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

  CD.menu = { open, screens, card, options, doSave, fmtTime, championLabel, STAMPS, evaluateStamps, stampSummary };
})(window.CD);
