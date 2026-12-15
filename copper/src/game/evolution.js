// Evolution: the old and new forms flicker as silhouettes, faster and faster,
// until the new form holds. Pressing B during a level-up evolution stops it.
(function (CD) {
  'use strict';
  const { mix } = CD.gfx;
  const E = CD.engine, I = CD.input, U = CD.ui, T = CD.train;
  const SW = CD.gfx.W;

  function backdrop(spriteId) {
    let t0 = 0;
    const sc = {
      opaque: true,
      spriteId,
      sil: 0,
      rays: 0,
      spark: 0,
      update() {},
      draw(s) {
        if (!U.prefersReducedMotion()) t0++;
        for (let y = 0; y < 112; y++) s.hline(0, y, SW, mix('#1a1430', '#3a2a58', y / 112));
        // slow rotating rays of light behind the train
        const cx = 120, cy = 58;
        for (let i = 0; i < 12; i++) {
          const a = i * Math.PI / 6 + t0 * 0.01;
          for (let r = 10; r < 150; r += 2) { const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.8; if (y < 112) s.blend(x, y, '#f8e8b0', 0.25 * (1 - r / 150) * (0.5 + sc.rays * 0.5)); }
        }
        const img = CD.trainArt.sprite(sc.spriteId, 'front');
        s.blit(img, 88, 26, sc.sil > 0 ? { tint: '#ffffff', tintA: sc.sil } : undefined);
        if (sc.spark > 0 && sc.spark < 1) {
          const p = sc.spark, alpha = 1 - p;
          for (let i = 0; i < 16; i++) {
            const ang = i * Math.PI / 8;
            const r = i % 2 === 0 ? 10 + p * 44 : 6 + p * 30;
            const x = Math.round(cx + Math.cos(ang) * r);
            const y = Math.round(cy + Math.sin(ang) * r * 0.85);
            const col = i % 2 === 0 ? '#fff8c8' : '#f8c850';
            if (y >= 0 && y < 112 && x >= 0 && x < SW) {
              s.blend(x, y, col, alpha);
              if (x + 1 < SW) s.blend(x + 1, y, col, alpha * 0.85);
              if (y + 1 < 112) s.blend(x, y + 1, col, alpha * 0.85);
              if (x > 0) s.blend(x - 1, y, '#ffffff', alpha * 0.6);
              if (y > 0) s.blend(x, y - 1, '#ffffff', alpha * 0.6);
            }
          }
        }
        s.fill(0, 112, SW, 48, CD.pal.ink);
      },
    };
    return sc;
  }

  function* run(t, into, forced, opts) {
    const deferResume = typeof opts === 'object' && opts !== null ? !!opts.deferResume : !!opts;
    const from = t.id;
    const oldName = T.name(t);
    let showNew = false, cancelled = false;
    const sc = (opts && typeof opts === 'object' && opts.scene) || backdrop(from);
    sc.spriteId = from;
    sc.sil = 0;
    sc.rays = 0;
    sc.spark = 0;
    if (!(opts && typeof opts === 'object' && opts.scene)) {
      E.push(sc);
      CD.audio.music(null);
      yield* U.fadeIn(12);
    }
    yield* U.say(`What? ${oldName} is evolving!`);
    CD.audio.music('evolve');
    // Silhouette transition: cap swaps at >= 20 frames (<= 1.5 Hz at 60 fps, WCAG 2.2 SC 2.3.1 / G19).
    // Under reduced motion, avoid oscillating flicker and transition cleanly in a single step.
    const MIN_SWAP_GAP = 20;
    const reduced = U.prefersReducedMotion();
    yield* E.tween(20, v => { sc.sil = v; sc.rays = v; });
    if (reduced) {
      for (let f = 0; f < 40; f++) {
        if (!forced && I.pressed.b) { cancelled = true; break; }
        yield;
      }
    } else {
      let gap = 24, elapsed = 0, swaps = 0;
      while (elapsed <= 200 || !showNew) {
        for (let f = 0; f < gap; f++) {
          if (!forced && I.pressed.b) { cancelled = true; break; }
          yield;
        }
        if (cancelled) break;
        showNew = !showNew;
        sc.spriteId = showNew ? into : from;
        CD.audio.sfx('expfill', swaps++);
        elapsed += gap;
        gap = Math.max(MIN_SWAP_GAP, gap - 2);
      }
    }
    if (cancelled) {
      CD.audio.sfx('cancel');
      showNew = false;
      sc.spriteId = from;
      yield* E.tween(16, v => { sc.sil = 1 - v; sc.rays = 1 - v; });
      CD.audio.music(null);
      yield* U.say(`Huh? ${oldName} stopped evolving!`);
      yield* U.fadeOut(12);
      E.remove(sc);
      if (!deferResume) {
        if (CD.overworld) CD.overworld.resume();
        yield* U.fadeIn(12);
      }
      return false;
    }
    showNew = true;
    sc.spriteId = into;
    CD.fx.flash = 0;
    yield* E.wait(12);
    if (reduced || U.prefersReducedMotion()) {
      sc.spark = 0;
      yield* E.tween(20, v => { sc.sil = 1 - v; });
    } else {
      yield* E.tween(24, v => { sc.sil = 1 - v; sc.spark = v; });
    }
    sc.spark = 0;
    CD.audio.cry(into, CD.species.get(into).types[0]);
    CD.audio.jingle('evolved', null);
    const events = T.evolve(t, into);
    CD.state.dex.seen[into] = true; CD.state.dex.caught[into] = true;
    yield* U.say(`Congratulations! Your ${oldName} evolved into ${CD.species.get(into).name}!`);
    for (const e of events) yield* CD.battleScene.learnMove(t, e);
    yield* U.fadeOut(12);
    E.remove(sc);
    if (!deferResume) {
      if (CD.overworld) CD.overworld.resume();
      yield* U.fadeIn(12);
    }
    return true;
  }
  CD.evolution = { run, backdrop };
})(window.CD);
