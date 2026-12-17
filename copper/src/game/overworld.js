// The overworld scene: grid movement for the player and NPCs, the camera,
// y-sorted drawing of ground, props, buildings and characters, map connections,
// warps, sign reading, and the hooks the story and encounters plug into.
(function (CD) {
  'use strict';
  const { Surface, shade } = CD.gfx;
  const W = CD.world, T = CD.tiles, E = CD.engine, I = CD.input, U = CD.ui;
  const P = CD.pal;
  const TS = 16;
  const SW = CD.gfx.W, SH = CD.gfx.H;

  const MAX_PARTICLES = 32;

  // A walker moves one tile at a time. prog counts pixels travelled into the step.
  // Normal speed: 1 pixel/frame for 16px tile = 16 frames (256ms at 60fps) for smooth Pokemon-style scrolling
  // Running speed: 2 pixels/frame = 8 frames (128ms at 60fps)
  // animPhase: current walking frame (0-3) - set to 0 in startStep, cycles during advance
  function walker(o) {
    return Object.assign({ x: 0, y: 0, dir: 'down', moving: false, prog: 0, speed: 1, anim: 0, tx: 0, ty: 0, jump: 0, hidden: false, animPhase: 0, bumpX: 0, bumpY: 0, bumpT: 0, turnDir: null }, o);
  }
  const ow = {
    player: walker({ sprite: 'player' }),
    npcs: [],          // runtime NPCs on the current map
    locked: 0,         // >0 while a script owns the controls
    queuedDir: null,    // most recent direction tapped during a player step
    queuedAction: null, // most recent 'a' or 'start' tapped during a player step
    banner: null,      // location name banner {text, t}
    emotes: [],        // {who, kind, t}
    particles: [],     // transient pixel particles {x, y, vx, vy, life, maxLife, color, size}
    hooks: { afterStep: [], beforeStep: [] },
    trainState: null,  // ambient trains on the current map
  };
  CD.ow = ow;

  function map() { return W.get(CD.state.map); }

  function reducedMotion() {
    return !!(U && typeof U.prefersReducedMotion === 'function' && U.prefersReducedMotion());
  }
  function ambientFrame() {
    if (reducedMotion()) return 0;
    try {
      if (typeof window !== 'undefined' && window.ConductedMotionSafety && typeof window.ConductedMotionSafety.ambientClock === 'function') {
        return window.ConductedMotionSafety.ambientClock(CD.frame);
      }
    } catch (_) {
      // Fall back to raw CD.frame if helper throws.
    }
    return CD.frame;
  }

  // ---------- loading ----------
  function loadNpcs(m) {
    ow.npcs = (m.npcs || []).filter(n => !n.cond || n.cond(CD.state)).map(n => walker(Object.assign({}, n, {
      map: m.id, home: { x: n.x, y: n.y }, dir: n.dir || 'down', wait: 60 + Math.floor(Math.random() * 120), speed: 1,
    })));
  }
  function enterMap(id, x, y, dir, opts) {
    opts = opts || {};
    const prev = CD.state.map;
    CD.state.map = id; CD.state.x = x; CD.state.y = y; if (dir) CD.state.dir = dir;
    const p = ow.player;
    ow.queuedDir = null;
    ow.queuedAction = null;
    ow.particles = [];
    p.x = x; p.y = y; p.tx = x; p.ty = y; p.moving = false; p.prog = 0; p.bumped = 0; p.bumpX = 0; p.bumpY = 0; p.bumpT = 0; p.turnDir = null; if (dir) p.dir = dir;
    const m = map();
    if (!opts.keepNpcs) loadNpcs(m);
    if (m.music) CD.audio.playMusic(typeof m.music === 'function' ? m.music(CD.state) : m.music);
    const prevMap = prev ? W.get(prev) : null;
    const prevName = prevMap ? prevMap.name : undefined;
    if (m && m.name && (!opts.quiet) && (prevName !== m.name)) {
      ow.banner = { text: m.name, t: 150 };
      const bannerText = typeof m.name === 'string' ? m.name.replace(/[\x00-\x1f\x7f]/g, '').trim() : '';
      if (bannerText && CD.ui && typeof CD.ui.announcePolite === 'function') CD.ui.announcePolite(bannerText);
    }
    ow.trainState = m.ambientTrain ? { t: m.ambientTrain.every * 0.4, x: null } : null;
    if (m.onEnter) script(m.onEnter(CD.state), 'enter:' + id);
  }

  // ---------- player helpers ----------
  function facing(w) { const [dx, dy] = W.DV[w.dir]; return { x: w.x + dx, y: w.y + dy }; }
  function pickupKey(m, x, y) { return m.id + ':' + x + ':' + y; }
  function pickupAt(m, x, y) {
    if (!m || !m.pickups) return null;
    const collected = CD.state && CD.state.items;
    for (const pk of m.pickups) {
      if (pk.x === x && pk.y === y && !(collected && collected[pickupKey(m, x, y)])) return pk;
    }
    return null;
  }
  function stateView() {
    return {
      npcs: ow.npcs,
      player: { map: CD.state.map, x: ow.player.x, y: ow.player.y, tx: ow.player.tx, ty: ow.player.ty },
      blocked: (m, x, y) => blockedByTrain(m, x, y) || CD.railSwitch.blocked(CD.state, m.id, x, y) || !!pickupAt(m, x, y),
    };
  }
  function blockedByTrain(m, x, y) {
    const ts = ow.trainState;
    if (!ts || ts.x === null || m.id !== CD.state.map) return false;
    const at = map().ambientTrain;
    return at && y === at.row && x >= Math.floor(ts.x / TS) - 1 && x <= Math.floor(ts.x / TS) + at.cars + 1;
  }

  function startStep(w, dir, who) {
    w.dir = dir;
    const m = W.get(w.map || CD.state.map);
    const r = W.canStep(stateView(), m, w.x, w.y, dir, who);
    if (!r.ok) return r;
    w.moving = true; w.prog = 0; w.tx = r.tx; w.ty = r.ty; w.jump = r.ledge ? 1 : 0; w.cross = r.crossMap || null; w.animPhase = 0;
    if (r.ledge) CD.audio.sfx('ledge');
    return r;
  }
  // ---------- overworld particles ----------
  function spawnParticle(pt) {
    if (ow.particles.length >= MAX_PARTICLES) ow.particles.shift();
    ow.particles.push(pt);
  }
  function updateParticles() {
    for (let i = ow.particles.length - 1; i >= 0; i--) {
      const pt = ow.particles[i];
      pt.x += pt.vx;
      pt.y += pt.vy;
      if (pt.ay) pt.vy += pt.ay;
      if (--pt.life <= 0) ow.particles.splice(i, 1);
    }
  }
  function drawParticles(s, camX, camY) {
    for (const pt of ow.particles) {
      const a = Math.max(0.2, Math.min(1, pt.life / pt.maxLife));
      const sz = pt.size || 1;
      s.fillA(Math.round(pt.x - camX), Math.round(pt.y - camY), sz, sz, pt.color, a);
    }
  }
  function emitRunDust(w) {
    const [dx, dy] = W.DV[w.dir];
    const bx = w.x * TS + 8 - dx * 5;
    const by = w.y * TS + 13 - dy * 3;
    const cols = [P.pathL, P.paper2];
    for (let i = 0; i < 2; i++) {
      const life = 12 + (i * 3);
      spawnParticle({
        x: bx + (i === 0 ? -1 : 1) * (dy ? 2 : 0),
        y: by + (i === 0 ? -1 : 1) * (dx ? 1 : 0),
        vx: -dx * 0.25 + (Math.random() - 0.5) * 0.2,
        vy: -dy * 0.15 - 0.15 - Math.random() * 0.1,
        life, maxLife: life,
        color: cols[i], size: i === 0 ? 2 : 1,
      });
    }
  }
  function emitLandingDust(w) {
    const cx = w.x * TS + 8, cy = w.y * TS + 14;
    const dirs = [[-0.65, -0.35], [0.65, -0.35], [-0.35, -0.15], [0.35, -0.15]];
    const cols = [P.pathL, P.paper2, P.sand, P.pathL];
    for (let i = 0; i < dirs.length; i++) {
      const life = 14 + (i % 2) * 3;
      spawnParticle({
        x: cx + (i % 2 === 0 ? -3 : 3),
        y: cy,
        vx: dirs[i][0],
        vy: dirs[i][1],
        ay: 0.03,
        life, maxLife: life,
        color: cols[i], size: i < 2 ? 2 : 1,
      });
    }
  }
  function emitGrassRustle(tx, ty) {
    const cx = tx * TS + 8, cy = ty * TS + 12;
    const cols = [P.tallL, P.tallLL, P.leafL];
    for (let i = 0; i < 3; i++) {
      const life = 18 + i * 2;
      spawnParticle({
        x: cx + (i - 1) * 3,
        y: cy - (i % 2),
        vx: (i - 1) * 0.28 + (Math.random() - 0.5) * 0.12,
        vy: -0.65 - (i % 2) * 0.18,
        ay: 0.06,
        life, maxLife: life,
        color: cols[i], size: i === 1 ? 2 : 1,
      });
    }
  }
  function emitTrainSparks(at, ts) {
    const wx = ts.x + (at.dir > 0 ? 8 : 20) + (Math.random() - 0.5) * 8;
    const wy = at.row * TS + 11;
    const cols = [P.brassL, P.cream, P.copperL];
    const life = 9 + Math.floor(Math.random() * 4);
    spawnParticle({
      x: wx,
      y: wy,
      vx: -at.dir * (0.45 + Math.random() * 0.45),
      vy: -(0.25 + Math.random() * 0.4),
      ay: 0.05,
      life, maxLife: life,
      color: cols[CD.frame % cols.length],
      size: 1,
    });
  }

  function advance(w) {
    if (!w.moving) return false;
    const dist = w.jump ? 32 : 16;
    const prevProg = w.prog;
    const wasJump = w.jump;
    if (prevProg === 0 && w === ow.player && !w.jump && w.speed > 1) emitRunDust(w);
    w.prog += w.speed;
    const t = w.prog / dist;
    w.animPhase = Math.floor(t * 4);
    if (w.prog >= dist) {
      w.x = w.tx; w.y = w.ty; w.moving = false; w.prog = 0; w.jump = 0; w.anim++; w.animPhase = 0;
      if (wasJump) emitLandingDust(w);
      const m = W.get(w.map || CD.state.map);
      const arrived = m && W.cellAt(m, w.x, w.y);
      if (arrived && arrived.cell.g === 'tall') emitGrassRustle(w.x, w.y);
      return true;
    }
    return false;
  }
  // Pixel position of a walker (top-left of its tile), including step interpolation
  function pixel(w) {
    let px = w.x * TS, py = w.y * TS, lift = 0;
    if (w.moving) {
      const dist = w.jump ? 32 : 16;
      const t = w.prog / dist;
      px += (w.tx - w.x) * TS * t; py += (w.ty - w.y) * TS * t;
      if (w.jump) lift = Math.round(Math.sin(t * Math.PI) * 8);
    }
    return { px, py, lift };
  }

  // Scripted movement: walk a list of directions, waiting for each step
  function* walk(w, dirs, opts) {
    opts = opts || {};
    // while a script walks someone, the scene loop must not also advance them
    w.scripted = (w.scripted || 0) + 1;
    try { return yield* walkSteps(w, dirs, opts); } finally { w.scripted--; }
  }
  function* walkSteps(w, dirs, opts) {
    for (const d of dirs) {
      if (d === 'face') continue;
      let tries = 0;
      w.speed = opts.speed || (w === ow.player ? 1 : 1);
      while (!w.moving) {
        const r = startStep(w, d, opts.force ? 'script' : (w === ow.player ? 'player' : 'npc'));
        if (!r.ok) {
          if (opts.force) { w.moving = true; w.prog = 0; const [dx, dy] = W.DV[d]; w.tx = w.x + dx; w.ty = w.y + dy; break; }
          if (++tries > 90) return false;
          yield;
        }
      }
      while (w.moving) { if (advance(w)) { if (w === ow.player) syncPlayer(); } yield; }
    }
    return true;
  }
  function syncPlayer() { const p = ow.player; CD.state.x = p.x; CD.state.y = p.y; CD.state.dir = p.dir; }
  function face(w, dir) { w.dir = dir; }
  function faceToward(w, t) { const dx = t.x - w.x, dy = t.y - w.y; w.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down'); }
  function npc(id) { return ow.npcs.find(n => n.id === id); }

  // ---------- interaction ----------
  function interact() {
    const p = ow.player, f = facing(p), m = map();
    const n = W.npcAt({ npcs: ow.npcs }, m, f.x, f.y);
    if (n) { runTalk(n); return; }
    // talk across a counter
    const r = W.cellAt(m, f.x, f.y);
    if (r) {
      const pk = pickupAt(r.map, r.x, r.y);
      if (pk) {
        const item = CD.items && CD.items.get(pk.item);
        if (!item) return;
        const key = pickupKey(r.map, pk.x, pk.y);
        script(function* () {
          const qty = pk.qty || 1;
          const items = CD.state.items || (CD.state.items = {});
          const bag = CD.state.bag || (CD.state.bag = {});
          items[key] = true;
          bag[pk.item] = (bag[pk.item] || 0) + qty;
          CD.audio.jingle('item');
          const label = item.name;
          yield* U.say(qty > 1
            ? `{PLAYER} unpacked ${qty} ${label} from the rail supply crate!`
            : `{PLAYER} unpacked ${label} from the rail supply crate!`);
        }, 'pickup:' + key);
        return;
      }
    }
    if (r && r.cell.counter) {
      const f2 = { x: f.x + (f.x - p.x), y: f.y + (f.y - p.y) };
      const n2 = W.npcAt({ npcs: ow.npcs }, m, f2.x, f2.y);
      if (n2) { runTalk(n2); return; }
    }
    const sgn = W.signAt(m, f.x, f.y);
    if (sgn && (!sgn.dir || sgn.dir === p.dir)) { script(function* () { if (sgn.script) yield* sgn.script(); else yield* U.say(sgn.text); }); return; }
    if (m.interact) { const g = m.interact(f.x, f.y, r && r.cell); if (g) { script(() => g); return; } }
  }
  function runTalk(n) {
    script(function* () {
      const prevDir = n.dir;
      if (!n.noFace) faceToward(n, ow.player);
      if (n.talk) yield* n.talk(n);
      else if (n.text) yield* U.say(typeof n.text === 'function' ? n.text(CD.state) : n.text, n.speaker ? { speaker: n.speaker } : undefined);
      if (n.move === 'still') n.dir = prevDir;
    }, 'talk:' + n.id);
  }
  // Run a story script with the controls locked
  function script(fn, name) {
    ow.locked++;
    const gen = typeof fn === 'function' ? fn() : fn;
    return E.spawn((function* () {
      try { yield* gen; }
      finally { ow.locked = Math.max(0, ow.locked - 1); I.swallow(); }
    })(), name || 'script');
  }

  // ---------- arrival: warps, triggers, encounters ----------
  function footstepSfx(m, cell) {
    if (m.indoor) return 'footIndoor';
    if (cell.grass || cell.g === 'grass' || cell.g === 'tall' || cell.g === 'flowers' || cell.g === 'yard') return 'footGrass';
    return 'footPath';
  }
  function* doWarp(w) {
    const dest = W.get(w.to);
    CD.audio.sfx(w.sfx || (dest.indoor ? 'doorOpen' : 'doorClose'));
    yield* U.fadeOut(10);
    enterMap(w.to, w.tx, w.ty, w.dir || 'down');
    yield* E.wait(4);
    yield* U.fadeIn(10);
    // stepping out of a door: take one step away from it
    const cell = W.cellAt(dest, w.tx, w.ty);
    if (cell && cell.cell.door) yield* walk(ow.player, ['down']);
  }
  function onArrive(prevDir) {
    const p = ow.player;
    let m = map();
    // crossing into a connected map
    if (p.cross) {
      const r = p.cross; p.cross = null;
      enterMap(r.map.id, r.x, r.y, p.dir);
      m = map();
    }
    syncPlayer();
    CD.state.stepCount++;
    for (const h of ow.hooks.afterStep) if (h(m, p)) return;
    const cell = W.cellAt(m, p.x, p.y).cell;
    const wp = W.warpAt(m, p.x, p.y);
    if (wp && (!cell.exit || prevDir === 'down' || wp.any)) { script(doWarp(wp), 'warp'); return; }
    const trig = (m.triggers || []).find(t => t.x === p.x && t.y === p.y && (!t.cond || t.cond(CD.state)));
    if (trig) { script(trig.script(), 'trigger'); return; }
    if (CD.state.stepCount % 3 === 0) CD.audio.sfx(footstepSfx(m, cell));
    if (CD.encounters && cell.grass) CD.encounters.check(m, cell);
  }

  // ---------- NPC behaviour ----------
  function updateNpcs() {
    for (const n of ow.npcs) {
      if (n.scripted) continue;
      if (n.moving) { advance(n); continue; }
      if (ow.locked || n.move === 'still' || n.scripted) continue;
      if (--n.wait > 0) continue;
      n.wait = 90 + Math.floor(Math.random() * 150);
      const dirs = ['up', 'down', 'left', 'right'];
      const d = dirs[Math.floor(Math.random() * 4)];
      if (n.move === 'look' || n.move === 'turn') { n.dir = d; continue; }
      const [dx, dy] = W.DV[d];
      const r = n.range === undefined ? 2 : n.range;
      if (Math.abs(n.x + dx - n.home.x) > r || Math.abs(n.y + dy - n.home.y) > r) { n.dir = d; continue; }
      startStep(n, d, 'npc');
    }
  }

  // ---------- ambient trains ----------
  function updateTrain() {
    const at = map().ambientTrain, ts = ow.trainState;
    if (!at || !ts) return;
    if (reducedMotion()) {
      ts.x = null;
      return;
    }
    if (ts.x === null) {
      if (--ts.t > 0) return;
      // do not start a train while the player stands on the line
      if (ow.player.y === at.row || ow.player.ty === at.row) { ts.t = 60; return; }
      ts.x = at.dir > 0 ? -at.cars * 32 - 32 : W.size(map()).w * TS + 32;
      CD.audio.sfx('whistle', 3);
      return;
    }
    ts.x += at.dir * at.speed;
    const w = W.size(map()).w * TS;
    if (ts.x > -24 && ts.x < w + 24 && CD.frame % 5 === 0) emitTrainSparks(at, ts);
    if ((at.dir > 0 && ts.x > w + 64) || (at.dir < 0 && ts.x < -at.cars * 32 - 64)) { ts.x = null; ts.t = at.every; }
  }

  // ---------- the scene ----------
  const scene = {
    opaque: true,
    update(active) {
      CD.state.frames++;
      updateNpcs();
      updateTrain();
      updateParticles();
      if (ow.banner && --ow.banner.t <= 0) ow.banner = null;
      ow.emotes = ow.emotes.filter(e => --e.t > 0);
      const p = ow.player;
      if (p.bumpT > 0) {
        p.bumpT--;
        if (p.bumpT === 0) { p.bumpX = 0; p.bumpY = 0; }
      }
      if (p.scripted) return;
      if (p.moving) {
        p.turnDir = null;
        if (active && !ow.locked) {
          const pressedDir = I.dir();
          if (pressedDir && I.pressed[pressedDir]) { ow.queuedDir = pressedDir; ow.queuedAction = null; }
          if (I.pressed.start) { ow.queuedAction = 'start'; ow.queuedDir = null; }
          else if (I.pressed.a) { ow.queuedAction = 'a'; ow.queuedDir = null; }
        }
        const canRun = I.held.b && !ow.locked && CD.state.flags.runningShoes !== false;
        const hasElectroDash = Array.isArray(CD.state.techniques) && CD.state.techniques.includes('ELECTRO-DASH');
        p.speed = p.jump ? 2 : (canRun ? (hasElectroDash ? 4 : 2) : 1);
        const prevDir = p.dir;
        if (advance(p)) onArrive(prevDir);
        if (p.moving || ow.locked) {
          if (!active || ow.locked) { ow.queuedDir = null; ow.queuedAction = null; }
          return;
        }
      }
      if (!active || ow.locked) { ow.queuedDir = null; ow.queuedAction = null; p.turnDir = null; return; }
      const queuedAction = ow.queuedAction;
      ow.queuedAction = null;
      if (I.pressed.start || queuedAction === 'start') { ow.queuedDir = null; p.turnDir = null; if (CD.menu) script(CD.menu.open(), 'menu'); return; }
      if (I.pressed.a || queuedAction === 'a') { ow.queuedDir = null; p.turnDir = null; interact(); return; }
      const queued = ow.queuedDir;
      ow.queuedDir = null;
      const d = queued || I.dir();
      if (!d) { p.turnDir = null; return; }
      if (d) {
        // a quick tap turns in place; holding for 5 frames walks
        if (!queued && p.dir !== d && I.heldFor[d] < 5) { p.dir = d; p.turnDir = d; return; }
        if (!queued && p.turnDir === d && I.heldFor[d] < 5) return;
        p.turnDir = null;
        const r = startStep(p, d, 'player');
        if (!r.ok) {
          p.dir = d;
          if (!p.bumped || CD.frame - p.bumped > 18) {
            CD.audio.sfx('bump');
            p.bumped = CD.frame;
            const [dx, dy] = W.DV[d];
            p.bumpX = dx * 2;
            p.bumpY = dy * 2;
            p.bumpT = 6;
          }
          // pressing into a doormat from inside exits even though the mat is the last cell
          const m = map(), c = W.cellAt(m, p.x, p.y);
          const wp = W.warpAt(m, p.x, p.y);
          if (c && c.cell.exit && wp && d === 'down') script(doWarp(wp), 'warp');
        }
      }
    },
    draw(s) { drawWorld(s); },
  };

  // ---------- drawing ----------
  function drawWorld(s) {
    const m = map();
    const p = ow.player;
    const pp = pixel(p);
    const camX = Math.round(pp.px - (SW / 2 - 8));
    const camY = Math.round(pp.py - (SH / 2 - 8));
    ow.cam = { x: camX, y: camY };
    const frame = ambientFrame();
    const x0 = Math.floor(camX / TS), y0 = Math.floor(camY / TS);
    const cols = Math.ceil(SW / TS) + 1, rows = Math.ceil(SH / TS) + 1;
    s.clear(m.indoor ? '#16121e' : P.grass);
    const tint = m.wallTint, floor = m.floor;
    for (let ty = y0; ty < y0 + rows; ty++) for (let tx = x0; tx < x0 + cols; tx++) {
      const label = W.labelAt(m, tx, ty);
      const nb = (dx, dy) => W.labelAt(m, tx + dx, ty + dy);
      T.drawCell(s, label, tx, ty, tx * TS - camX, ty * TS - camY, nb, frame, { tint: label === 'wall' ? tint : label === 'carpet' ? m.carpetTint : undefined, floor });
    }
    CD.railSwitch.draw(s, m, camX, camY);
    // gather sprites for y-sorting: [bottomY, drawFn]
    const list = [];
    for (let ty = y0 - 1; ty < y0 + rows + 2; ty++) for (let tx = x0 - 1; tx < x0 + cols + 1; tx++) {
      const r = W.cellAt(m, tx, ty);
      let prop = r ? r.cell.prop : (m.indoor ? null : 'tree');
      if (r && r.cell.egg && CD.state.flags['egg' + r.cell.egg]) prop = 'eggEmpty';
      if (prop) list.push([(ty + 1) * TS - 0.5, () => CD.props.draw(s, prop, tx, ty, camX, camY, Math.floor(CD.gfx.hash2(tx, ty, 2) * 6))]);
    }
    // outdoor light follows the local clock: day, dusk, night
    const light = m.indoor ? { tint: 0 } : CD.clock.light();
    const glows = [];
    // buildings of this map and any connected maps
    const origins = [[m, 0, 0]];
    const con = m.connections || {};
    const sz = W.size(m);
    if (con.north) { const n = W.get(con.north.map); origins.push([n, con.north.offset || 0, -W.size(n).h]); }
    if (con.south) origins.push([W.get(con.south.map), con.south.offset || 0, sz.h]);
    if (con.west) { const n = W.get(con.west.map); origins.push([n, -W.size(n).w, con.west.offset || 0]); }
    if (con.east) origins.push([W.get(con.east.map), sz.w, con.east.offset || 0]);
    for (const [mm, ox, oy] of origins) {
      for (const b of mm.buildings || []) {
        const bb = Object.assign({}, b, { x: b.x + ox, y: b.y + oy });
        if ((bb.x + bb.w) * TS < camX || bb.x * TS > camX + SW || (bb.y + bb.h) * TS < camY || (bb.y - 1) * TS > camY + SH) continue;
        if (light.windows) bb.lit = true;
        list.push([(bb.y + bb.h) * TS - 1, () => CD.buildings.draw(s, bb, camX, camY)]);
        if (light.windows) glows.push([bb.x * TS - camX + bb.w * 8, (bb.y + bb.h) * TS - camY - 12, bb.w * 7, 9]);
      }
      for (const pk of mm.pickups || []) {
        if (!pickupAt(mm, pk.x, pk.y)) continue;
        const px = pk.x + ox, py = pk.y + oy;
        if ((px + 1) * TS < camX || px * TS > camX + SW || (py + 1) * TS < camY || (py - 1) * TS > camY + SH) continue;
        list.push([(py + 1) * TS - 0.5, () => CD.props.draw(s, 'crate', px, py, camX, camY, 0)]);
      }
    }
    for (const n of ow.npcs) if (!n.hidden) list.push([pixel(n).py + TS, () => drawWalker(s, n, camX, camY)]);
    if (!p.hidden) list.push([pp.py + TS + 0.25, () => drawWalker(s, p, camX, camY)]);
    // ambient train
    const at = m.ambientTrain, ts = ow.trainState;
    if (at && ts && ts.x !== null) list.push([(at.row + 1) * TS - 0.1, () => drawAmbientTrain(s, at, ts.x - camX, at.row * TS - camY)]);
    list.sort((a, b) => a[0] - b[0]);
    for (const [, fn] of list) fn();
    drawParticles(s, camX, camY);
    // emotes ('!' bubbles)
    for (const e of ow.emotes) {
      const q = pixel(e.who);
      const x = q.px - camX + 3, y = q.py - camY - 16 - q.lift;
      CD.ui.frame(s, x - 1, y, 12, 13, {});
      CD.font.draw(s, e.kind === '?' ? '?' : '!', x + 4, y + 3, e.kind === '?' ? P.blue : P.red);
    }
    if (light.tint) {
      const c = CD.gfx.hex(light.color);
      for (let i = 0; i < s.data.length; i++) s.data[i] = CD.gfx.mix(s.data[i], c, light.tint);
      // lamps and lit windows glow through the dark
      if (light.windows) {
        for (let ty = y0 - 1; ty < y0 + rows + 2; ty++) for (let tx = x0 - 1; tx < x0 + cols + 1; tx++) {
          const r = W.cellAt(m, tx, ty);
          if (r && r.cell.prop === 'lamp') { const gx = tx * TS + 8 - camX, gy = ty * TS - 10 - camY; s.ellipseA(gx, gy, 14, 12, '#f8d888', 0.18); s.ellipseA(gx, gy, 6, 5, '#fff0b8', 0.35); s.ellipseA(gx, gy + 24, 12, 4, '#f8d888', 0.16); }
        }
        for (const [gx, gy, rx, ry] of glows) s.ellipseA(gx, gy, rx, ry, '#f8c868', 0.12);
      }
    }
    if (ow.banner) drawBanner(s, ow.banner);
  }
  function drawWalker(s, w, camX, camY) {
    const f = CD.chars.frames(w.sprite, w.look);
    let fr = 0;
    if (w.moving) {
      const t = w.prog / (w.jump ? 32 : 16);
      w.animPhase = Math.floor(t * 4);
      fr = CD.chars.frameFor(w.anim * 2 + w.animPhase);
    } else {
      fr = CD.chars.frameFor(w.anim * 2);
    }
    const q = pixel(w);
    const recoil = w.bumpT > 0 ? w.bumpT / 6 : 0;
    const bx = Math.round((w.bumpX || 0) * recoil);
    const by = Math.round((w.bumpY || 0) * recoil);
    const x = Math.round(q.px - camX) + bx, y = Math.round(q.py - camY) - 4 - q.lift + by;
    CD.gfx.shadow(s, x + 8, Math.round(q.py - camY) + 14 + by, 5, 2, w.jump ? 0.18 : 0.25);
    s.blit(f[w.dir][fr], x, y);
    // legs vanish into tall grass
    const m = map();
    const cx = w.moving && w.prog > 8 ? w.tx : w.x, cy = w.moving && w.prog > 8 ? w.ty : w.y;
    const c = W.cellAt(m, cx, cy);
    if (c && c.cell.g === 'tall' && !w.jump) s.blit(T.tallFront(Math.floor(ambientFrame() / 24)), Math.round(cx * TS - camX), Math.round(cy * TS - camY) + 8);
  }
  function drawAmbientTrain(s, at, x, y) {
    // a little freight train: engine plus boxcars, drawn along the rail row
    const loco = CD.trainArt ? CD.trainArt.overworldLoco(at.dir) : null;
    for (let i = 0; i < at.cars; i++) {
      const cx = at.dir > 0 ? x - (i + 1) * 30 : x + 32 + i * 30;
      s.fill(cx + 1, y - 6, 28, 16, ['#8a4a3a', '#4a6a8a', '#6a7a4a'][i % 3]);
      s.hline(cx + 1, y - 6, 28, '#e8dcc0'); s.hline(cx + 1, y + 9, 28, '#2a2230');
      for (let k = 4; k < 28; k += 6) s.vline(cx + k, y - 4, 12, shade(['#8a4a3a', '#4a6a8a', '#6a7a4a'][i % 3], -0.2));
      s.fill(cx + 4, y + 10, 5, 4, '#2a2230'); s.fill(cx + 20, y + 10, 5, 4, '#2a2230');
    }
    if (loco) s.blit(loco, x, y - 14);
    else { s.fill(x, y - 8, 30, 18, '#3a3a48'); s.fill(x + (at.dir > 0 ? 20 : 2), y - 14, 6, 7, '#2a2230'); }
    // smoke puffs trail behind the chimney
    if (!reducedMotion()) {
      for (let i = 0; i < 4; i++) {
        const age = (CD.frame + i * 12) % 48;
        s.ellipseA(x + (at.dir > 0 ? 22 : 6) - at.dir * age * 0.8, y - 18 - age * 0.35, 3 + age * 0.08, 2.5 + age * 0.06, '#f0ece4', 0.75 - age / 64);
      }
    }
  }
  function drawBanner(s, b) {
    const slide = reducedMotion() ? 1 : Math.min(1, (150 - b.t) / 12, b.t / 12);
    const w = CD.font.measure(b.text) + 22;
    const y = Math.round(-22 + slide * 26);
    CD.ui.frame(s, 4, y, w, 19, { paper: P.paper });
    CD.font.draw(s, '\x04', 10, y + 6, P.copperD);
    CD.font.draw(s, b.text, 18, y + 6, P.ink);
  }

  // Back from a battle or menu: restore the map's music without re-running its enter script
  function resume() { const m = map(); if (m.music) CD.audio.music(typeof m.music === 'function' ? m.music(CD.state) : m.music); }
  function emote(who, kind, frames) { ow.emotes.push({ who, kind: kind || '!', t: frames || 50 }); }

  CD.overworld = { scene, enterMap, resume, walk, face, faceToward, npc, script, emote, pixel, map, doWarp, interact, drawWorld, startStep };
})(window.CD);
