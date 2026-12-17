// The eight gyms. Each record in src/data/gyms.js becomes a gym guide, the gym
// crew, and a Station Master who battles once, awards the badge, unlocks its
// field technique and hands over a gift. Coal Harbor's lines follow
// WORLDBUILDING.md; the rest follow the leaders listed in STORY.md.
(function (CD) {
  'use strict';
  const W = CD.world, O = CD.overworld, U = CD.ui, E = CD.engine;
  const say = (t, sp) => U.say(t, sp ? { speaker: sp } : undefined);

  function guideNpc(g) {
    const gd = g.guide || {};
    return {
      id: 'guide:' + g.badge, sprite: gd.sprite || 'aide', look: gd.look, x: gd.x !== undefined ? gd.x : 4, y: gd.y !== undefined ? gd.y : 12, dir: 'down', move: 'still',
      text: s => s.badges.includes(g.badge)
        ? (gd.after || `You beat ${g.leader.title}! That ${g.badgeName} looks good on you.`)
        : (gd.before || `Hey, challenger! ${g.leader.title} runs ${g.type} trains. Pick your matchups carefully and keep your trains healthy!`),
    };
  }
  function crewNpc(c) {
    return { id: c.id, sprite: c.sprite, look: c.look, x: c.x, y: c.y, dir: c.dir, move: 'still',
      trainer: { id: c.id, cls: c.cls, name: c.name, sight: c.sight, prize: c.prize || 40, party: c.party, intro: c.intro, defeat: c.defeat, post: c.post } };
  }

  function leaderTalk(g) {
    const SP = g.leader.title, d = g.dialogue;
    return function* (n) {
      const st = CD.state;
      if (st.badges.includes(g.badge)) {
        const flags = safeFlags(st);
        const rm = g.rematch;
        if (flags.champion && rm) {
          const choice = yield* U.ask(rm.prompt, { speaker: SP });
          if (choice !== 0) {
            yield* say(rm.decline, SP);
            return;
          }
          for (const line of rm.pre) yield* say(line, SP);
          n.trainer = {
            id: g.leader.id, cls: 'STATIONMASTER', name: g.leader.name,
            prize: rm.prize, party: rm.party, items: rm.items, ai: 'ace',
            music: 'leader', victory: 'victoryTrainer', terrain: 'gym', defeat: rm.defeat,
          };
          const res = yield* CD.encounters.fightTrainer(n);
          n.trainer = null;
          if (res !== 'win') return;
          const rematchFlag = 'rematch_' + g.badge;
          const firstWin = !flags[rematchFlag];
          flags[rematchFlag] = true;
          yield* say(rm.win, SP);
          if (firstWin && rm.gift) {
            if (!st.bag || typeof st.bag !== 'object' || Array.isArray(st.bag)) st.bag = {};
            st.bag[rm.gift.item] = (st.bag[rm.gift.item] || 0) + rm.gift.count;
            CD.audio.jingle('item');
            const it = CD.items && CD.items.get ? CD.items.get(rm.gift.item) : null;
            yield* say(`{PLAYER} received ${rm.gift.count} ${it ? it.name : rm.gift.item.toUpperCase()}${rm.gift.count > 1 ? 'S' : ''} for the rematch victory!`);
          }
          O.resume();
          return;
        }
        for (const line of d.post) yield* say(line, SP);
        return;
      }
      for (const line of d.pre) yield* say(line, SP);
      n.trainer = { id: g.leader.id, cls: 'STATIONMASTER', name: g.leader.name, prize: g.prize, party: g.party, items: ['superpotion'], ai: 'ace',
        music: 'leader', victory: 'victoryTrainer', terrain: 'gym', defeat: d.defeat };
      const res = yield* CD.encounters.fightTrainer(n);
      n.trainer = null;
      if (res !== 'win') return;
      yield* award(g);
      O.resume();
    };
  }

  // Hand over a leader's badge, its technique and the gift. Awarding twice is a no-op.
  function* award(g) {
    const st = CD.state, SP = g.leader.title, d = g.dialogue;
    if (st.badges.includes(g.badge)) return;
    for (const line of d.award) yield* say(line, SP);
    st.badges.push(g.badge);
    if (g.effect.technique && !st.techniques.includes(g.effect.technique)) st.techniques.push(g.effect.technique);
    CD.audio.jingle('badge');
    yield* badgeShow(g.badge);
    yield* say(`{PLAYER} received the ${g.badgeName} from ${titleCase(SP)}!`);
    yield* say(d.effect, SP);
    if (g.gift) {
      st.bag[g.gift.item] = (st.bag[g.gift.item] || 0) + g.gift.count;
      CD.audio.jingle('item');
      const it = CD.items && CD.items.get ? CD.items.get(g.gift.item) : null;
      yield* say(`{PLAYER} also received ${g.gift.count} ${it ? it.name : g.gift.item.toUpperCase()}${g.gift.count > 1 ? 'S' : ''}!`);
    }
  }
  function titleCase(s) { return s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()); }

  for (const g of CD.gyms.LIST) {
    const gym = W.maps[g.map];
    if (!gym) throw new Error('gym ' + g.badge + ' has no interior map ' + g.map);
    gym.npcs = [guideNpc(g)].concat((g.crew || []).map(crewNpc), [
      { id: g.leader.id, sprite: g.leader.sprite, x: g.leader.x, y: g.leader.y, dir: 'down', move: 'still', talk: leaderTalk(g) },
    ]);
  }

  // Stepping onto a gym's rail switch flips its track tiles. It runs before the
  // trainer-sight hook so a crew member spotting the player cannot swallow it.
  CD.ow.hooks.afterStep.unshift((m, p) => { CD.railSwitch.onArrive(CD.state, m.id, p.x, p.y); return false; });

  // ---------- badge art ----------
  const BADGES = {};
  for (const g of CD.gyms.LIST) BADGES[g.badge] = Object.assign({ name: g.badgeName }, g.art);

  // Each mark is drawn on a 9x9 grid centred on the badge, one cell per pixel at k=1.
  const MARKS = {
    anchor: px => { for (let y = -3; y <= 2; y++) px(0, y); for (let x = -2; x <= 2; x++) px(x, -2); for (let x = -3; x <= 3; x++) px(x, 3 - Math.round(Math.abs(x) * 0.6)); px(0, -4); },
    bolt: px => { [[1, -4], [0, -3], [1, -3], [-1, -2], [0, -2], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [0, 0], [1, 0], [-1, 1], [0, 1], [-1, 2], [-2, 3]].forEach(([x, y]) => px(x, y)); },
    flame: px => { for (let y = -3; y <= 3; y++) { const r = y < 0 ? 3 + y : 3 - Math.floor(y / 2); for (let x = -r + 1; x < r; x++) px(x, y); } px(0, -4); },
    gear: px => { for (let a = 0; a < 8; a++) { const t = a * Math.PI / 4; px(Math.round(Math.cos(t) * 3), Math.round(Math.sin(t) * 3)); px(Math.round(Math.cos(t) * 4), Math.round(Math.sin(t) * 4)); } for (const [x, y] of [[-1, -2], [0, -2], [1, -2], [-2, -1], [2, -1], [-2, 0], [2, 0], [-2, 1], [2, 1], [-1, 2], [0, 2], [1, 2]]) px(x, y); },
    wing: px => { for (let x = -4; x <= 4; x++) px(x, Math.abs(x) > 2 ? -1 : 0); for (let x = -3; x <= 3; x++) px(x, 1); for (let x = -2; x <= 2; x++) px(x, 2); px(0, -1); px(0, -2); },
    lantern: px => { for (let x = -1; x <= 1; x++) { px(x, -4); px(x, 3); } for (let y = -3; y <= 2; y++) { px(-2, y); px(2, y); } px(0, -1); px(0, 0); px(0, 1); },
    atom: px => { for (let a = 0; a < 16; a++) { const t = a * Math.PI / 8; px(Math.round(Math.cos(t) * 4), Math.round(Math.sin(t) * 1.5)); px(Math.round(Math.sin(t) * 1.5), Math.round(Math.cos(t) * 4)); } px(0, 0); },
    peak: px => { for (let y = -3; y <= 3; y++) for (let x = -(y + 3) / 1.2; x <= (y + 3) / 1.2; x++) px(Math.round(x), y); },
  };

  function draw(s, id, cx, cy, big) {
    const b = BADGES[id]; if (!b) return;
    const k = big ? 3 : 1;
    s.ellipse(cx, cy, 7 * k, 7 * k, b.rim); s.ellipse(cx, cy, 6 * k, 6 * k, CD.pal.brass); s.ellipse(cx, cy, 4.5 * k, 4.5 * k, b.face);
    const px = (x, y) => s.fill(Math.round(cx + x * k), Math.round(cy + y * k), k, k, b.mark);
    (MARKS[b.shape] || MARKS.anchor)(px);
    if (big) for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + CD.frame * 0.05; s.px(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26, '#fff8d0'); }
  }
  function* badgeShow(id) {
    const motion = new U.WindowMotion({ mode: 'fadeSlide' });
    const sc = {
      motion,
      enter() { motion.start(this.bornAt); },
      tick() { if (motion.closing && motion.stepClose()) this.done = true; },
      update() { if (motion.closing && motion.stepClose()) this.done = true; },
      draw(s) {
        motion.draw(s, 76, 12, 88, 86, (t, ox, oy) => {
          U.frame(t, ox, oy, 88, 86, { paper: '#2a2440' });
          draw(t, id, ox + 44, oy + 38, true);
          const age = CD.frame - (this.bornAt || 0) - motion.openFrames;
          if (!motion.closing && age >= 0 && age < 20) {
            const band = -22 + (age / 19) * 44;
            for (let dy = -20; dy <= 20; dy++) {
              for (let dx = -20; dx <= 20; dx++) {
                if (dx * dx + dy * dy > 400) continue;
                const d = Math.abs((dx + dy * 0.6) - band);
                if (d < 4) t.blend(ox + 44 + dx, oy + 38 + dy, '#fff8d8', (1 - d / 4) * 0.65);
              }
            }
          }
          CD.font.drawCenter(t, BADGES[id].name, ox + 44, oy + 72, CD.pal.brassL);
        }, this.bornAt);
      },
    };
    E.push(sc);
    const hold = Math.max(motion.openFrames + 20, Math.round(CD.audio.jingleSeconds('badge') * 60) + 30);
    yield* E.wait(hold);
    motion.close();
    while (!sc.done) yield;
    E.remove(sc);
  }
  CD.badges = { BADGES, MARKS, draw, badgeShow, award };

  // ---------- Grand Terminus Lobby, 5-Battle Championship Gauntlet & Hall of Conductors ----------
  const TERMINUS_MART_STOCK = [
    'ultraball', 'heavycouple', 'turbocouple',
    'boilertonic', 'steamelixir', 'fulloverhaul',
    'fullheal', 'revive', 'maxjumpstart', 'maxhorn', 'escape',
    'torqueboost', 'armorplate', 'turbovalve', 'boilerboost', 'signalscope',
  ];

  const GAUNTLET = [
    {
      id: 'eliteDiesel', cls: 'ELITE CONDUCTOR', name: 'DIESEL', title: 'MARSHAL DIESEL',
      sprite: 'torque', look: { hatCol: '#5a4a3a', shirt: '#4a3a2a', shirt2: '#e8a030' },
      prize: 520, items: ['steamelixir'], ai: 'ace',
      party: [[15, 54], [27, 55], [36, 56], [54, 57], [9, 58]],
      pre: [
        'Welcome to Platform One of the Grand Terminus! I am Marshal Diesel, first of the Elite Conductors.',
        'My heavy diesel consist has crushed every timetable in Locomotia. Show me if your engines can take the torque!',
      ],
      defeat: 'Full throttle to the very end! You out-pulled my whole heavy consist.',
      after: 'Well fought, Challenger. Ahead waits Conductor Luna and her maglev express.',
    },
    {
      id: 'eliteLuna', cls: 'ELITE CONDUCTOR', name: 'LUNA', title: 'CONDUCTOR LUNA',
      sprite: 'aria', look: { hair: '#c8b8f0', hatCol: '#3a2a6a', hatBand: '#e8d8ff', shirt: '#3a2a6a', shirt2: '#e8d8ff' },
      prize: 560, items: ['steamelixir'], ai: 'ace',
      party: [[33, 56], [61, 57], [62, 58], [69, 59], [64, 60]],
      pre: [
        'You made it past Marshal Diesel. I am Conductor Luna, keeper of the High-Speed Maglev Line.',
        'When your wheels never touch the steel, hesitation is fatal. Let us see if you can read the field!',
      ],
      defeat: 'Astonishing poise. My magnetic field could not throw you off course.',
      after: 'Your focus is razor sharp. Proceed to Platform Three, where Engineer Blaze stokes the furnace.',
    },
    {
      id: 'eliteBlaze', cls: 'ELITE CONDUCTOR', name: 'BLAZE', title: 'ENGINEER BLAZE',
      sprite: 'ember', look: { hair: '#e0602a', hatCol: '#8a2a1a', hatBand: '#f8c040', shirt: '#a83a1a', shirt2: '#f8c040' },
      prize: 600, items: ['fulloverhaul'], ai: 'ace',
      party: [[102, 58], [24, 59], [21, 60], [66, 61], [3, 62]],
      pre: [
        'Feel that pressure rising? I am Engineer Blaze of the Elite Conductors!',
        'My steam boilers burn hotter than any engine on the line. Stand the heat or clear the track!',
      ],
      defeat: 'Hah! You blew my safety valves wide open! What a fiery battle!',
      after: 'You have the heart of a true boiler-room legend. Only Admiral Surge stands between you and the Champion.',
    },
    {
      id: 'eliteSurge', cls: 'ELITE CONDUCTOR', name: 'SURGE', title: 'ADMIRAL SURGE',
      sprite: 'marina', look: { hatCol: '#1a3a6a', hatBand: '#f8e040', shirt: '#1a3a6a', shirt2: '#f8e040' },
      prize: 640, items: ['fulloverhaul'], ai: 'ace',
      party: [[72, 60], [60, 61], [30, 62], [67, 63], [6, 64]],
      pre: [
        'All hands to battle stations! I am Admiral Surge, final gatekeeper of the Elite Conductors.',
        'My high-voltage fleet rides the storm grid at full amperage. Brace for impact!',
      ],
      defeat: 'Overloaded! Every breaker on my deck just tripped!',
      after: 'You conquered all four Elite Conductors. Step onto the Summit Platform; Champion Rosa awaits you.',
    },
    {
      id: 'championRosa', cls: 'CHAMPION', name: 'ROSA', title: 'CHAMPION ROSA',
      sprite: 'conductor', look: { hair: '#a82a4a', style: 'long', hatCol: '#8b2240', hatBand: '#f8d860', shirt: '#8b2240', shirt2: '#f8d860', buttons: '#f8d860' },
      prize: 1000, items: ['fulloverhaul', 'fulloverhaul'], ai: 'ace',
      party: [[3, 62], [6, 63], [9, 64], [148, 65], [150, 66], [151, 68]],
      pre: [
        'Welcome to the Grand Terminus Summit, {PLAYER}. I am Rosa, Champion of Locomotia.',
        'You crossed every line, earned all eight Rail Badges, and defeated all four Elite Conductors to stand here.',
        'Now show me the bond you forged with your trains. All aboard for the Championship!',
      ],
      defeat: 'Magnificent! Your trains ran as one unstoppable express. The title of Champion is yours!',
      after: 'Come with me, {PLAYER}. It is time to enter the Hall of Conductors.',
    },
  ];

  let activeRun = null;

  function safeFlags(st) {
    if (!st.flags || typeof st.flags !== 'object' || Array.isArray(st.flags)) st.flags = {};
    return st.flags;
  }
  function safeHall(st) {
    if (!Array.isArray(st.hallOfConductors)) st.hallOfConductors = [];
    return st.hallOfConductors;
  }
  function safeParty(st) {
    return Array.isArray(st && st.party) ? st.party : [];
  }
  function healAllTrains(st) {
    for (const t of safeParty(st)) CD.train.heal(t);
  }
  function hasAllBadges(st) {
    const owned = (st && Array.isArray(st.badges)) ? st.badges : [];
    return CD.gyms.LIST.every(g => owned.includes(g.badge));
  }

  function* hallShow(entry, playerName) {
    const roster = Array.isArray(entry && entry.party) ? entry.party : [];
    const clearCount = (entry && entry.clearCount) || 1;
    const label = String(playerName || 'ALEX').toUpperCase();
    const motion = new U.WindowMotion({ mode: 'fadeSlide' });
    const hold = Math.max(motion.openFrames + 24, Math.round(CD.audio.jingleSeconds('champion') * 60));
    const bodyFrames = Math.max(1, hold - motion.openFrames);
    const perTrain = Math.max(1, Math.floor(bodyFrames / Math.max(1, roster.length)));
    const sc = {
      motion,
      roster,
      currentIndex: 0,
      enter() { motion.start(this.bornAt); },
      tick() { if (motion.closing && motion.stepClose()) this.done = true; },
      update() { if (motion.closing && motion.stepClose()) this.done = true; },
      draw(s) {
        motion.draw(s, 8, 8, 224, 144, (t, ox, oy) => {
          U.frame(t, ox, oy, 224, 144, { paper: '#1e1c36' });
          CD.font.drawCenter(t, 'HALL OF CONDUCTORS', ox + 112, oy + 9, CD.pal.brassL);
          CD.font.drawCenter(t, `${label} - CLEAR #${clearCount}`, ox + 112, oy + 21, CD.pal.cream);
          const age = Math.max(0, CD.frame - (this.bornAt || 0) - motion.openFrames);
          const idx = roster.length ? Math.min(roster.length - 1, Math.floor(age / perTrain)) : 0;
          this.currentIndex = idx;
          const tr = roster[idx];
          const reduced = U.prefersReducedMotion();
          if (tr) {
            CD.gfx.shadow(t, ox + 112, oy + 98, 26, 4, 0.25);
            const spr = CD.trainArt && CD.trainArt.sprite ? CD.trainArt.sprite(tr.id, 'front') : null;
            if (spr) t.blit(spr, ox + 80, oy + 34);
            if (!reduced && !motion.closing) {
              const slotAge = age - idx * perTrain;
              if (slotAge >= 0 && slotAge < 20) {
                const band = -30 + (slotAge / 19) * 60;
                for (let dy = -28; dy <= 28; dy++) {
                  for (let dx = -28; dx <= 28; dx++) {
                    if (dx * dx + dy * dy > 784) continue;
                    const d = Math.abs((dx + dy * 0.6) - band);
                    if (d < 4) t.blend(ox + 112 + dx, oy + 66 + dy, '#fff8d8', (1 - d / 4) * 0.55);
                  }
                }
              }
              for (let i = 0; i < 6; i++) {
                const a = i * (Math.PI / 3) + CD.frame * 0.04;
                t.px(Math.round(ox + 112 + Math.cos(a) * 38), Math.round(oy + 66 + Math.sin(a) * 28), '#fff8d0');
              }
            }
            CD.font.drawCenter(t, `${tr.name}  Lv${tr.level}`, ox + 112, oy + 108, CD.pal.cream);
            CD.font.drawCenter(t, `TRAIN ${idx + 1}/${roster.length}`, ox + 112, oy + 122, CD.pal.brassL);
          } else {
            CD.font.drawCenter(t, 'CHAMPION INDUCTED', ox + 112, oy + 72, CD.pal.cream);
          }
        }, this.bornAt);
      },
    };
    E.push(sc);
    try {
      yield* E.wait(hold);
      motion.close();
      while (!sc.done) yield;
    } finally {
      E.remove(sc);
    }
  }

  function* inductHallOfConductors() {
    const st = CD.state || (CD.state = CD.freshState());
    const flags = safeFlags(st);
    const hall = safeHall(st);
    const party = safeParty(st);
    const clearCount = hall.length + 1;
    const entry = {
      party: party.map(t => ({ id: t.id, name: CD.train.name(t), level: t.level })),
      frames: Number.isFinite(st.frames) ? st.frames : 0,
      clearCount,
    };
    hall.push(entry);
    flags.champion = true;
    CD.audio.jingle('champion');
    yield* hallShow(entry, st.name || 'ALEX');
    yield* say('Welcome to the HALL OF CONDUCTORS!', 'CHAMPION ROSA');
    const roster = entry.party.length
      ? entry.party.map(t => `${t.name} Lv${t.level}`).join(', ')
      : 'your partner trains';
    yield* say(`{PLAYER} and ${roster} have been recorded in the Hall of Conductors (Clear #${clearCount})!`, 'HALL OF CONDUCTORS');
    healAllTrains(st);
    st.lastHeal = { map: 'GrandTerminusLobby', x: 6, y: 3 };
    yield* U.fadeOut(16);
    O.enterMap('GrandTerminusLobby', 6, 3, 'up', { quiet: true });
    yield* U.fadeIn(16);
    yield* say('Your trains have been restored to full steam. Challenge the Grand Terminus Gauntlet again anytime!', 'CHAMPIONSHIP STEWARD');
    return entry;
  }

  function* runGauntlet() {
    const st = CD.state || (CD.state = CD.freshState());
    const party = safeParty(st);
    if (!party.some(t => t && t.hp > 0)) {
      yield* say('Your trains need rest first! Visit the Depot Healer on the west counter before boarding.', 'CHAMPIONSHIP STEWARD');
      return 'blocked';
    }
    const flags = safeFlags(st);
    const prompt = flags.champion
      ? 'Welcome back, Champion {PLAYER}! Ready for another 5-battle Grand Terminus Championship Gauntlet run?'
      : 'Welcome to the Grand Terminus! Five battles await: the four Elite Conductors and Champion Rosa. Ready to enter the Championship Gauntlet?';
    const choice = yield* U.ask(prompt);
    if (choice !== 0) {
      yield* say('Take your time to heal and stock supplies. The Championship platform is always ready.', 'CHAMPIONSHIP STEWARD');
      return 'cancel';
    }

    activeRun = { active: true, index: 0, challenger: GAUNTLET[0].id };
    for (let i = 0; i < GAUNTLET.length; i++) {
      const c = GAUNTLET[i];
      activeRun = { active: true, index: i, challenger: c.id };
      for (const line of c.pre) yield* say(line, c.title);
      const npc = {
        id: c.id, sprite: c.sprite, look: c.look,
        trainer: {
          id: c.id, cls: c.cls, name: c.name, prize: c.prize,
          party: c.party, items: c.items, ai: c.ai,
          music: 'leader', victory: 'victoryTrainer', terrain: 'gym', defeat: c.defeat,
        },
      };
      const res = yield* CD.encounters.fightTrainer(npc, { noBlackout: true });
      if (res !== 'win') {
        activeRun = null;
        healAllTrains(st);
        st.lastHeal = { map: 'GrandTerminusLobby', x: 6, y: 3 };
        O.enterMap('GrandTerminusLobby', 6, 3, 'up', { quiet: true });
        yield* say(
          `Your consist ran out of steam against ${c.title}. Your trains have been healed in the Grand Terminus Lobby. Regroup and challenge the Gauntlet again!`,
          'CHAMPIONSHIP STEWARD'
        );
        return 'lose';
      }
      if (c.after) yield* say(c.after, c.title);
    }

    activeRun = null;
    yield* inductHallOfConductors();
    return 'win';
  }

  const lobby = W.maps.GrandTerminusLobby;
  if (lobby) {
    lobby.npcs = [
      {
        id: 'gtNurse', sprite: 'nurse', x: 2, y: 1, dir: 'down', move: 'still',
        talk: function* (n) { yield* CD.town.nurse(n, { map: 'GrandTerminusLobby', x: 2, y: 3 }); },
      },
      {
        id: 'gtClerk', sprite: 'clerk', x: 10, y: 1, dir: 'down', move: 'still',
        talk: function* () {
          const stock = TERMINUS_MART_STOCK.filter(id => CD.items && CD.items.get(id));
          if (stock.length) yield* CD.town.mart(stock);
          else yield* U.say('The shelves are bare today.');
        },
      },
      {
        id: 'gtSteward', sprite: 'conductor',
        look: { hatCol: '#8b5230', hatBand: '#f0d060', shirt: '#8b5230', shirt2: '#f0d060', buttons: '#f0d060' },
        x: 6, y: 1, dir: 'down', move: 'still',
        talk: function* () { yield* runGauntlet(); },
      },
    ];
    lobby.interact = (x, y, cell) => {
      if (!cell) return null;
      if (cell.ch === 'Q') return CD.town.storage();
      if (cell.ch === 'H') return U.say('The Grand Terminus restoration bay gleams with polished brass.');
      if (cell.ch === 'E') return U.say('Championship-grade couplings, tonics, and jump-start packs line the counter.');
      if (cell.ch === 'e') return U.say('A silver scale model of the Grand Terminus Express, honoring every inducted Champion.');
      return null;
    };
  }

  CD.terminus = {
    GAUNTLET,
    TERMINUS_MART_STOCK,
    hasAllBadges,
    runGauntlet,
    hallShow,
    inductHallOfConductors,
    getActiveRun: () => activeRun,
  };

  CD.encounters.wireTrainers();
})(window.CD);
