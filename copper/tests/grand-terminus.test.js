'use strict';
const assert = require('assert');
const H = require('./harness.js');

const ALL_BADGES = ['harbor', 'voltage', 'boiler', 'piston', 'levitation', 'specter', 'fusion', 'summit'];
const ASCII = /^[\x20-\x7e\n]+$/;

function resetOverworld(h, mapId, x, y, dir) {
  const C = h.CD;
  while (C.engine.top() && C.engine.top() !== C.overworld.scene) C.engine.remove(C.engine.top());
  C.overworld.enterMap(mapId, x, y, dir || 'up', { quiet: true });
  if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
  h.step(2);
}

// 1. Original railway IP check & map/encounter wiring
{
  const h = H.load({ seed: 101 });
  const C = h.CD;
  const W = C.world;

  const tunnel = W.get('TerminusTunnel');
  const lobby = W.get('GrandTerminusLobby');
  const mountaintop = W.get('MonorailMountaintop');
  const switchbacks = W.get('SummitSwitchbacks');

  assert.strictEqual(tunnel.name, 'TERMINUS TUNNEL', 'TerminusTunnel uses original railway display name');
  assert.strictEqual(switchbacks.name, 'SUMMIT SWITCHBACKS', 'SummitSwitchbacks uses original railway display name');
  assert.strictEqual(W.maps.VictoryRoad, undefined, 'Legacy VictoryRoad stub is removed');
  assert.strictEqual(lobby.name, 'GRAND TERMINUS LOBBY', 'GrandTerminusLobby has expected display name');
  assert.strictEqual(mountaintop.connections.north.map, 'TerminusTunnel', 'MonorailMountaintop connects north to TerminusTunnel');
  assert.strictEqual(tunnel.connections.south.map, 'MonorailMountaintop', 'TerminusTunnel connects south to MonorailMountaintop');

  // Ensure no commercial franchise terms remain in player-facing text
  const summitGym = C.gyms.byBadge('summit');
  const playerFacingTexts = [
    tunnel.name,
    switchbacks.name,
    lobby.name,
    ...summitGym.dialogue.post,
    ...summitGym.dialogue.award,
    ...(tunnel.signs || []).map(s => s.text),
  ];
  for (const text of playerFacingTexts) {
    assert(!/victory road|elite four/i.test(text), 'No commercial franchise phrase in: ' + text);
    assert(ASCII.test(text), 'Player-facing text is ASCII-only: ' + text);
  }

  // TerminusTunnel encounters match GRAND_TERMINUS (lv 55-60)
  assert(tunnel.encounters && tunnel.encounters.grass, 'TerminusTunnel has wild grass encounters');
  const slots = tunnel.encounters.grass.slots;
  assert(slots.length >= 5, 'TerminusTunnel has populated GRAND_TERMINUS encounter slots');
  for (const [speciesId, minLv, maxLv, weight] of slots) {
    assert(C.species.get(speciesId), 'Encounter species exists: ' + speciesId);
    assert(minLv >= 55 && maxLv <= 60 && minLv <= maxLv, `Encounter levels ${minLv}-${maxLv} are in 55-60`);
    assert(weight > 0, 'Encounter slot has positive weight');
  }

  // Verify tall grass cells exist in TerminusTunnel
  const compiled = W.compile(tunnel);
  assert(compiled.cells.some(c => c.grass), 'TerminusTunnel has walkable tall-grass encounter tiles');

  // TerminusTunnel endgame gauntlet: 4 reachable trainers (Lv 54-58, clear sightlines), 1 briefing scout near south entrance, >= 2 pickups
  const npcs = tunnel.npcs || [];
  const trainers = npcs.filter(n => n.trainer);
  const scouts = npcs.filter(n => !n.trainer);
  assert.strictEqual(trainers.length, 4, 'TerminusTunnel has 4 endgame gauntlet trainers');
  assert.strictEqual(scouts.length, 1, 'TerminusTunnel has 1 non-trainer briefing scout NPC');
  assert(
    Math.abs(scouts[0].x - 9) + Math.abs(scouts[0].y - 17) <= 4 && scouts[0].y >= 14,
    `TerminusTunnel briefing scout ${scouts[0].id} stands near the south entrance (9,17), got (${scouts[0].x},${scouts[0].y})`
  );
  assert((tunnel.pickups || []).length >= 2, 'TerminusTunnel has at least 2 supply pickups');

  const reachSeen = new Set(['9,17']);
  const reachQueue = [[9, 17]];
  for (let i = 0; i < reachQueue.length; i++) {
    const [cx, cy] = reachQueue[i];
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const nx = cx + dx, ny = cy + dy, key = nx + ',' + ny;
      if (nx < 0 || ny < 0 || nx >= compiled.w || ny >= compiled.h || reachSeen.has(key)) continue;
      if (compiled.cells[ny * compiled.w + nx].solid) continue;
      reachSeen.add(key);
      reachQueue.push([nx, ny]);
    }
  }
  for (const n of npcs) {
    assert(reachSeen.has(n.x + ',' + n.y), `TerminusTunnel NPC ${n.id} is reachable from south entrance`);
    if (n.text) {
      assert(ASCII.test(n.text), `TerminusTunnel NPC ${n.id} text is ASCII`);
      assert(!/victory road|elite four/i.test(n.text), `TerminusTunnel NPC ${n.id} uses original IP`);
    }
    if (n.trainer) {
      assert.strictEqual(typeof n.talk, 'function', `TerminusTunnel trainer ${n.id} is wired`);
      const delta = W.DV[n.dir];
      const sight = n.trainer.sight || 4;
      for (let step = 1; step <= sight; step++) {
        const sc = W.cellAt(tunnel, n.x + delta[0] * step, n.y + delta[1] * step);
        assert(sc && sc.map === tunnel && !sc.cell.solid, `TerminusTunnel trainer ${n.id} sightline clear at step ${step}`);
      }
      for (const [spId, lv] of n.trainer.party) {
        assert(C.species.get(spId), `TerminusTunnel trainer ${n.id} species ${spId} exists`);
        assert(lv >= 54 && lv <= 58, `TerminusTunnel trainer ${n.id} level ${lv} is in 54-58`);
      }
    }
  }
}

// 2. 8-badge Conductor Inspector gate: blocks < 8 badges, allows all 8 badges, reaches Lobby
{
  const h = H.load({ seed: 102 });
  const C = h.CD;
  C.newState();
  C.state.flags.gotStarter = true;
  C.state.party.push(C.train.make(3, 60));

  // Blocked with 0 badges
  resetOverworld(h, 'MonorailMountaintop', 9, 2, 'up');
  h.walk('up', 1);
  assert(h.settle(), 'gate blocker dialogue settles with 0 badges');
  assert.strictEqual(C.state.map, 'MonorailMountaintop', 'player with 0 badges stays on MonorailMountaintop');
  assert.strictEqual(C.ow.player.y, 2, 'player with 0 badges is turned back south');

  // Blocked with 7 badges (missing summit)
  C.state.badges = ALL_BADGES.slice(0, 7);
  resetOverworld(h, 'MonorailMountaintop', 10, 2, 'up');
  h.walk('up', 1);
  assert(h.settle(), 'gate blocker dialogue settles with 7 badges');
  assert.strictEqual(C.state.map, 'MonorailMountaintop', 'player with 7 badges cannot enter TerminusTunnel');
  assert.strictEqual(C.ow.player.y, 2, 'player with 7 badges is turned back south');

  // Allowed with all 8 badges -> walks north into TerminusTunnel
  C.state.badges = ALL_BADGES.slice();
  resetOverworld(h, 'MonorailMountaintop', 9, 1, 'up');
  h.walk('up', 2);
  assert(h.settle(), 'crossing into TerminusTunnel settles');
  assert.strictEqual(C.state.map, 'TerminusTunnel', 'player with all 8 badges enters TerminusTunnel');
  assert.strictEqual(C.ow.player.y, 17, 'arrives on the south edge of TerminusTunnel');

  // North end of TerminusTunnel warps into GrandTerminusLobby and doormat returns
  resetOverworld(h, 'TerminusTunnel', 9, 5, 'up');
  h.walk('up', 1);
  h.step(40);
  assert.strictEqual(C.state.map, 'GrandTerminusLobby', 'TerminusTunnel north door enters GrandTerminusLobby');
  h.hold('down', 8);
  h.step(40);
  assert.strictEqual(C.state.map, 'TerminusTunnel', 'GrandTerminusLobby doormat returns to TerminusTunnel');
  assert.strictEqual(C.state.x, 9, 'returns to TerminusTunnel door x');
  assert.strictEqual(C.state.y, 5, 'steps off TerminusTunnel door');
}

// 3. GrandTerminusLobby Depot Healer and high-tier Rail Mart
{
  const h = H.load({ seed: 103 });
  const C = h.CD;
  C.newState();
  C.state.flags.gotStarter = true;
  C.state.money = 10000;
  const ace = C.train.make(3, 62);
  ace.hp = 5;
  ace.status = 'brn';
  C.state.party.push(ace);

  // Depot Healer across west counter
  resetOverworld(h, 'GrandTerminusLobby', 2, 3, 'up');
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), 'GrandTerminusLobby healer asks to service trains');
  h.press('a', 4); // YES
  assert(h.until(() => C.ow.locked === 0 && h.top() === C.overworld.scene, 1200, 'a'), 'GrandTerminusLobby healer finishes');
  assert.strictEqual(ace.hp, ace.stats.hp, 'GrandTerminusLobby healer restores full HP');
  assert.strictEqual(ace.status, null, 'GrandTerminusLobby healer clears status');
  assert.strictEqual(C.state.lastHeal.map, 'GrandTerminusLobby', 'GrandTerminusLobby healer sets lastHeal');

  // High-tier Rail Mart across east counter
  resetOverworld(h, 'GrandTerminusLobby', 10, 3, 'up');
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), 'GrandTerminusLobby clerk opens BUY/SELL/QUIT');
  h.press('a', 4); // BUY
  assert(h.until(() => h.top() instanceof C.town.ShopList, 300), 'GrandTerminusLobby opens ShopList');
  for (const itemId of ['ultraball', 'turbocouple', 'fulloverhaul', 'maxjumpstart']) {
    assert(h.top().ids.includes(itemId), 'GrandTerminusLobby mart stocks high-tier item ' + itemId);
  }
  h.press('b', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), 'returns to mart menu');
  h.press('down', 2); h.press('down', 2); h.press('a', 4); // QUIT
  assert(h.settle(), 'GrandTerminusLobby mart closes cleanly');
}

// 4. Full 5-battle sequential Championship Gauntlet, Hall of Conductors, save/load, loss reset, and rematches
{
  const h = H.load({ seed: 104 });
  const C = h.CD;
  C.newState();
  C.state.flags.gotStarter = true;
  C.state.badges = ALL_BADGES.slice();
  const initialFrames = 12345;
  C.state.frames = initialFrames;
  const lead = C.train.make(3, 70);
  const partner = C.train.make(6, 68);
  C.state.party.push(lead, partner);
  const maxHp = C.state.party[0].stats.hp;
  const damagedHp = Math.max(1, Math.floor(maxHp / 2));

  // Gauntlet roster contract: 4 Elite Conductors followed by Champion Rosa fielding a full 6-train party
  const EXPECTED_CHALLENGERS = ['DIESEL', 'LUNA', 'BLAZE', 'SURGE', 'ROSA'];
  const FULL_PARTY_SIZE = 6; // Copper's maximum active party size
  let scriptedOutcomes = ['win', 'win', 'win', 'win', 'win'];
  let fought = [];
  C.battleScene.battle = function* (opts) {
    fought.push({
      name: opts.trainer.name,
      cls: opts.trainer.cls,
      partySize: opts.enemy.length,
      types: opts.enemy.map(e => C.species.get(e.id).types),
    });
    // Simulate battle damage relative to max HP so we can verify healing after loss or induction
    C.state.party[0].hp = damagedHp;
    assert(C.state.party[0].hp < maxHp, 'lead train is damaged below max HP before induction or loss');
    if (scriptedOutcomes.length === 0) throw new Error('unexpected extra gauntlet battle');
    return scriptedOutcomes.shift();
  };

  function challengeSteward() {
    resetOverworld(h, 'GrandTerminusLobby', 6, 2, 'up');
    h.press('a', 4);
    assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), 'Steward asks to enter Gauntlet');
    h.press('a', 4); // YES
    assert(h.until(() => C.ow.locked === 0 && h.top() === C.overworld.scene, 6000, 'a'), 'Gauntlet run settles');
  }

  // First full clear
  challengeSteward();
  assert.deepStrictEqual(
    fought.map(f => f.name),
    EXPECTED_CHALLENGERS,
    'Gauntlet fights all 5 challengers in exact sequence'
  );
  assert.strictEqual(fought[4].cls, 'CHAMPION', '5th challenger is Champion Rosa');
  assert.strictEqual(
    fought[4].partySize,
    FULL_PARTY_SIZE,
    'Champion Rosa fields a full 6-train endgame team matching Copper party cap'
  );
  assert(
    fought.slice(0, 4).every(f => f.partySize > 0 && f.partySize < FULL_PARTY_SIZE),
    'Elite Conductors field smaller teams than Champion Rosa full-party roster'
  );
  assert(fought[0].types.every(ts => ts.includes('DIESEL')), 'Marshal Diesel runs Diesel-type trains');
  assert(fought[1].types.every(ts => ts.includes('MAGLEV')), 'Conductor Luna runs Maglev-type trains');
  assert(fought[2].types.every(ts => ts.includes('STEAM')), 'Engineer Blaze runs Steam-type trains');
  assert(fought[3].types.every(ts => ts.includes('ELECTRIC')), 'Admiral Surge runs Electric-type trains');

  assert.strictEqual(C.state.flags.champion, true, 'Hall of Conductors sets flags.champion');
  assert.strictEqual(C.state.hallOfConductors.length, 1, 'Hall of Conductors records 1st induction');
  assert.strictEqual(C.state.hallOfConductors[0].clearCount, 1, '1st induction records clearCount = 1');
  assert.strictEqual(C.state.hallOfConductors[0].party.length, 2, '1st induction snapshots player party');
  assert('frames' in C.state.hallOfConductors[0], '1st induction includes frames field');
  assert.strictEqual(typeof C.state.hallOfConductors[0].frames, 'number', '1st induction frames is a number');
  assert(C.state.hallOfConductors[0].frames >= initialFrames, '1st induction records play time frames');
  assert.strictEqual(C.state.map, 'GrandTerminusLobby', 'induction returns player to GrandTerminusLobby');
  assert.strictEqual(C.state.party[0].hp, maxHp, 'induction heals player party');
  assert.strictEqual(C.terminus.getActiveRun(), null, 'active run clears after induction');

  // Save/load persistence
  assert(C.save.save(1).ok, 'save after Champion induction succeeds');
  C.newState();
  assert.strictEqual(C.state.flags.champion, undefined, 'fresh state is not Champion');
  assert.strictEqual(C.state.hallOfConductors.length, 0, 'fresh state has empty hallOfConductors');
  assert(C.save.load(1).ok, 'reload after Champion induction succeeds');
  assert.strictEqual(C.state.flags.champion, true, 'flags.champion persists across save/load');
  assert.strictEqual(C.state.hallOfConductors.length, 1, 'hallOfConductors persists across save/load');
  assert.strictEqual(C.state.hallOfConductors[0].clearCount, 1, 'clearCount persists across save/load');

  // Mid-gauntlet loss on battle 3 (Engineer Blaze): resets only active run, heals party, returns to Lobby
  fought = [];
  scriptedOutcomes = ['win', 'win', 'lose', 'win', 'win'];
  challengeSteward();
  assert.deepStrictEqual(
    fought.map(f => f.name),
    EXPECTED_CHALLENGERS.slice(0, 3),
    'Loss on battle 3 stops gauntlet before Surge and Rosa'
  );
  assert.strictEqual(C.terminus.getActiveRun(), null, 'mid-gauntlet loss clears active run');
  assert.strictEqual(C.state.map, 'GrandTerminusLobby', 'mid-gauntlet loss returns player to GrandTerminusLobby');
  assert.strictEqual(C.state.party[0].hp, maxHp, 'mid-gauntlet loss heals party');
  assert.strictEqual(C.state.flags.champion, true, 'mid-gauntlet loss preserves existing champion flag');
  assert.strictEqual(C.state.hallOfConductors.length, 1, 'mid-gauntlet loss does not append to hallOfConductors');

  // Repeatable rematch: second clear increments clearCount to 2
  fought = [];
  scriptedOutcomes = ['win', 'win', 'win', 'win', 'win'];
  challengeSteward();
  assert.strictEqual(fought.length, 5, 'rematch runs full 5-battle sequence again');
  assert.strictEqual(C.state.hallOfConductors.length, 2, 'rematch appends second Hall of Conductors entry');
  assert.strictEqual(C.state.hallOfConductors[1].clearCount, 2, 'rematch increments clearCount to 2');
}

// 5. Backward-compatible deserialization of pre-endgame V1/V2 saves and malformed state
{
  const h = H.load({ seed: 105 });
  const C = h.CD;

  assert.strictEqual(C.STATE_VERSION, 2, 'STATE_VERSION remains 2 for save compatibility');

  const v1Save = JSON.stringify({
    v: 1,
    state: { name: 'OLDV1', party: [C.train.make(1, 50)], box: [] },
  });
  const loadedV1 = C.save.deserialize(v1Save);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(loadedV1.hallOfConductors)), [], 'V1 save gets empty hallOfConductors');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(loadedV1.flags)), {}, 'V1 save gets empty flags object');

  const v2PreEndgame = JSON.stringify({
    v: 2,
    state: {
      name: 'OLDV2',
      party: [C.train.make(4, 52)],
      box: [],
      badges: ALL_BADGES.slice(),
      flags: { gotStarter: true },
    },
  });
  const loadedV2 = C.save.deserialize(v2PreEndgame);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(loadedV2.hallOfConductors)), [], 'V2 pre-endgame save gets empty hallOfConductors');
  assert.strictEqual(loadedV2.badges.length, 8, 'V2 pre-endgame save keeps all 8 badges');

  const loggedErrors = [];
  const origConsoleError = console.error;
  console.error = (...args) => loggedErrors.push(args.join(' '));
  let loadedMalformed, loadedMalformedEntry;
  try {
    const loadedV2Clean = C.save.deserialize(v2PreEndgame);
    assert.strictEqual(loadedV2Clean.hallOfConductors.length, 0, 'clean pre-endgame save initializes hallOfConductors');
    assert.strictEqual(loggedErrors.length, 0, 'clean pre-endgame save logs no corruption errors');

    const malformed = JSON.stringify({
      v: 2,
      state: {
        name: 'WEIRD',
        party: [],
        box: [],
        flags: null,
        badges: 'not-an-array',
        hallOfConductors: 'not-an-array',
      },
    });
    loadedMalformed = C.save.deserialize(malformed);

    const malformedEntry = JSON.stringify({
      v: 2,
      state: {
        name: 'CORRUPT_ENTRY',
        party: [],
        box: [],
        hallOfConductors: [null, { party: 'bad', frames: 'bad', clearCount: -1 }],
      },
    });
    loadedMalformedEntry = C.save.deserialize(malformedEntry);
  } finally {
    console.error = origConsoleError;
  }
  assert.deepStrictEqual(JSON.parse(JSON.stringify(loadedMalformed.flags)), {}, 'malformed flags normalized to {}');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(loadedMalformed.badges)), [], 'malformed badges normalized to []');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(loadedMalformed.hallOfConductors)), [], 'malformed hallOfConductors normalized to []');
  assert(
    loggedErrors.some(msg => msg.includes('hallOfConductors corrupted')),
    'corrupted non-array hallOfConductors logs an error instead of failing silently'
  );
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(loadedMalformedEntry.hallOfConductors)),
    [{ party: [], frames: 0, clearCount: 0 }],
    'malformed hallOfConductors entry drops non-objects and falls back clearCount to 0'
  );
  assert(
    loggedErrors.some(msg => msg.includes('hallOfConductors entry corrupted')),
    'malformed hallOfConductors entry logs an error instead of failing silently'
  );
}

// 6. Conductor Pass displays Champion status & handles malformed state safely
{
  const h = H.load({ seed: 106 });
  const C = h.CD;
  C.newState();
  C.state.party.push(C.train.make(1, 60));
  resetOverworld(h, 'GrandTerminusLobby', 6, 6, 'down');

  assert.strictEqual(C.menu.championLabel(C.state), '', 'non-champion has no Champion label');

  C.state.flags.champion = true;
  C.state.hallOfConductors = [{ party: [], frames: 100, clearCount: 1 }];
  const label1 = C.menu.championLabel(C.state);
  assert(typeof label1 === 'string' && label1.length > 0, '1-clear Champion displays a non-empty label');
  assert(label1.includes('CHAMPION'), '1-clear Champion label indicates Champion status');

  C.state.hallOfConductors.push({ party: [], frames: 200, clearCount: 2 });
  const label2 = C.menu.championLabel(C.state);
  assert(typeof label2 === 'string' && label2.length > 0, '2-clear Champion displays a non-empty label');
  assert(label2.includes('CHAMPION') && label2.includes('2'), '2-clear Champion label indicates Champion status and clear count');
  assert.notStrictEqual(label2, label1, '2-clear Champion label differs from 1-clear label');

  // Render Conductor Pass screen with Champion seal and close cleanly
  const gen = C.menu.card();
  C.engine.spawn(gen, 'test-card');
  h.step(20);
  h.press('b', 4);
  assert(h.settle(), 'Champion Conductor Pass renders and closes cleanly');

  // Explicit malformed-state safety regression test: Conductor Pass must not throw
  // when flags, badges, or hallOfConductors are null
  C.state.flags = null;
  C.state.badges = null;
  C.state.hallOfConductors = null;
  assert.doesNotThrow(() => {
    C.engine.spawn(C.menu.card(), 'test-card-malformed');
    h.step(20);
    h.press('b', 4);
  }, 'Conductor Pass handles malformed state without throwing');
  assert.strictEqual(C.menu.championLabel(C.state), '', 'championLabel returns empty string on malformed state');
  assert(h.settle(), 'Conductor Pass settles cleanly after malformed-state render');
}

// 7. Hall of Conductors ceremony: champion fanfare, hallShow roster, fadeOut/fadeIn, and reduced motion
{
  const runInductionCheck = reducedMotion => {
    const h = H.load({ seed: reducedMotion ? 108 : 107 });
    const C = h.CD;
    C.newState();
    C.state.name = 'ROBIN';
    C.state.flags.gotStarter = true;
    C.state.badges = ALL_BADGES.slice();
    const p1 = C.train.make(3, 70);
    const p2 = C.train.make(6, 68);
    C.state.party.push(p1, p2);
    resetOverworld(h, 'GrandTerminusLobby', 6, 3, 'up');
    h.ctx.matchMedia = q => ({ matches: !!reducedMotion && q === '(prefers-reduced-motion: reduce)', media: q });

    const jingles = [];
    const origJingle = C.audio.jingle;
    C.audio.jingle = (id, resume) => { jingles.push(id); return origJingle(id, resume); };

    const drawnFrontIds = new Set();
    const origSprite = C.trainArt.sprite;
    C.trainArt.sprite = (id, kind) => {
      if (kind === 'front') drawnFrontIds.add(id);
      return origSprite(id, kind);
    };

    const enterMapFadeValues = [];
    const origEnterMap = C.overworld.enterMap;
    C.overworld.enterMap = (...args) => {
      enterMapFadeValues.push(C.fx.a);
      return origEnterMap(...args);
    };

    let sawHallMotion = false;
    let maxFlash = 0;
    const preCeremony = new Uint32Array(h.draw().data);
    const hallFrames = [];
    const task = C.engine.spawn(C.terminus.inductHallOfConductors(), 'test-induction');
    try {
      assert(h.until(() => {
        maxFlash = Math.max(maxFlash, C.fx.flash);
        const top = h.top();
        if (top && top.motion instanceof C.ui.WindowMotion && Array.isArray(top.roster)) {
          sawHallMotion = true;
          const surf = h.draw();
          if (top.motion.settled(top.bornAt) && !top.motion.closing && top.currentIndex === 0 && hallFrames.length < 2) {
            hallFrames.push(new Uint32Array(surf.data));
          }
        }
        return task.done;
      }, 2000, 'a'), `inductHallOfConductors completes (reducedMotion=${reducedMotion})`);
    } finally {
      C.audio.jingle = origJingle;
      C.trainArt.sprite = origSprite;
      C.overworld.enterMap = origEnterMap;
      delete h.ctx.matchMedia;
    }

    assert(jingles.includes('champion'), 'inductHallOfConductors plays champion fanfare');
    assert(!jingles.includes('badge'), 'inductHallOfConductors does not reuse badge jingle');
    assert(sawHallMotion, 'hallShow presents ceremony via U.WindowMotion');
    assert(drawnFrontIds.has(p1.id) && drawnFrontIds.has(p2.id), 'hallShow renders every inducted party train sprite');
    assert.strictEqual(enterMapFadeValues.length, 1, 'enterMap runs once on lobby return');
    assert(enterMapFadeValues[0] >= 1, 'U.fadeOut(16) reaches full fade before enterMap');
    assert.strictEqual(C.fx.a, 0, 'U.fadeIn(16) restores full visibility after enterMap');
    assert.strictEqual(maxFlash, 0, 'hallShow never raises CD.fx.flash');
    assert.strictEqual(hallFrames.length, 2, 'captured consecutive settled hallShow frames');

    let overlayDiffPx = 0;
    for (let i = 0; i < hallFrames[0].length; i++) {
      if (hallFrames[0][i] !== preCeremony[i]) overlayDiffPx++;
    }
    assert(overlayDiffPx > 0, 'hallShow renders ceremony overlay over pre-ceremony frame');

    let diffPx = 0;
    for (let i = 0; i < hallFrames[0].length; i++) {
      if (hallFrames[0][i] !== hallFrames[1][i]) diffPx++;
    }
    if (reducedMotion) {
      assert.strictEqual(diffPx, 0, 'reduced motion suppresses hallShow shimmer and orbiting accents');
    } else {
      assert(diffPx > 0, 'normal motion animates hallShow reveal shimmer and accents');
    }
  };

  runInductionCheck(false);
  runInductionCheck(true);
}

console.log('grand-terminus.test: ok');
