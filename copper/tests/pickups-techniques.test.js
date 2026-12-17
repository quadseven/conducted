// Headless tests for route supply pickups (CD.state.items), legacy save
// normalization, and all 8 gym field techniques (CD.state.techniques).
'use strict';
const assert = require('assert');
const H = require('./harness.js');

function resetOverworld(h, mapId, x, y, dir) {
  const C = h.CD;
  while (C.engine.top() && C.engine.top() !== C.overworld.scene) C.engine.remove(C.engine.top());
  C.newState();
  C.state.flags.gotStarter = true;
  C.state.flags.gotDex = true;
  C.overworld.enterMap(mapId, x, y, dir || 'down', { quiet: true });
  if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
  h.step(2);
}

function reachableTiles(W, map, sx, sy, blockedSet) {
  const sz = W.size(map);
  const startKey = sx + ',' + sy;
  const seen = new Set([startKey]);
  const queue = [[sx, sy]];
  for (let i = 0; i < queue.length; i++) {
    const [cx, cy] = queue[i];
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || nx >= sz.w || ny < 0 || ny >= sz.h) continue;
      const key = nx + ',' + ny;
      if (seen.has(key) || (blockedSet && blockedSet.has(key))) continue;
      const r = W.cellAt(map, nx, ny);
      if (!r || r.map !== map || r.cell.solid) continue;
      seen.add(key);
      queue.push([nx, ny]);
    }
  }
  return seen;
}

// 1. Validate all 24 route supply pickups across outdoor maps
{
  const h = H.load({ seed: 101 });
  const C = h.CD;
  const W = C.world;
  const allPickups = [];
  const seenKeys = new Set();
  const mapsWithPickups = new Set();

  for (const mapId of Object.keys(W.maps)) {
    const m = W.get(mapId);
    const list = m.pickups || [];
    if (!list.length) continue;
    mapsWithPickups.add(mapId);
    assert(!m.indoor, mapId + ' pickups live on outdoor maps');
    const sz = W.size(m);

    // Compute trainer sightlines and NPC/sign/warp tiles on this map
    const npcTiles = new Set((m.npcs || []).map(n => n.x + ',' + n.y));
    const signTiles = new Set((m.signs || []).map(s => s.x + ',' + s.y));
    const warpTiles = new Set((m.warps || []).map(w => w.x + ',' + w.y));
    const sightTiles = new Set();
    for (const n of m.npcs || []) {
      if (!n.trainer) continue;
      const [dx, dy] = W.DV[n.dir];
      const sight = n.trainer.sight || 4;
      for (let k = 1; k <= sight; k++) sightTiles.add((n.x + dx * k) + ',' + (n.y + dy * k));
    }

    const pickupSet = new Set();
    for (const pk of list) {
      const key = mapId + ':' + pk.x + ':' + pk.y;
      assert(!seenKeys.has(key), 'duplicate pickup coordinate ' + key);
      seenKeys.add(key);
      pickupSet.add(pk.x + ',' + pk.y);

      assert(C.items.get(pk.item), key + ' references valid item ' + pk.item);
      if (pk.qty !== undefined) {
        assert(Number.isInteger(pk.qty) && pk.qty > 0, key + ' has positive integer qty');
      }
      assert(pk.x >= 0 && pk.x < sz.w && pk.y >= 0 && pk.y < sz.h, key + ' is inside map bounds');

      const r = W.cellAt(m, pk.x, pk.y);
      assert(r && r.map === m && r.cell, key + ' resolves to a map cell');
      assert(!r.cell.solid, key + ' sits on a walkable non-solid tile');
      assert(!r.cell.door && !r.cell.exit, key + ' does not sit on a door or exit');
      assert(!r.cell.ledge, key + ' does not sit on a ledge');
      assert.notStrictEqual(r.cell.g, 'path', key + ' does not block the main == path');
      assert(!npcTiles.has(pk.x + ',' + pk.y), key + ' does not overlap an NPC');
      assert(!signTiles.has(pk.x + ',' + pk.y), key + ' does not overlap a sign');
      assert(!warpTiles.has(pk.x + ',' + pk.y), key + ' does not overlap a warp');
      assert(!sightTiles.has(pk.x + ',' + pk.y), key + ' does not block any trainer sightline');

      allPickups.push({ mapId, pk });
    }

    // Verify traversal remains open when all pickups on the map are solid
    const southX = m.rows[sz.h - 1].indexOf('=');
    const northX = m.rows[0].indexOf('=');
    let westY = -1;
    let eastY = -1;
    for (let y = 0; y < sz.h; y++) {
      if (westY < 0 && m.rows[y][0] === '=') westY = y;
      if (eastY < 0 && m.rows[y][sz.w - 1] === '=') eastY = y;
    }
    let entryX = 9;
    let entryY = 9;
    if (southX >= 0) { entryX = southX; entryY = sz.h - 1; }
    else if (northX >= 0) { entryX = northX; entryY = 0; }
    else if (westY >= 0) { entryX = 0; entryY = westY; }
    else if (eastY >= 0) { entryX = sz.w - 1; entryY = eastY; }
    const reach = reachableTiles(W, m, entryX, entryY, pickupSet);

    if (southX >= 0 && northX >= 0) {
      assert(reach.has(northX + ',0'), mapId + ' remains traversable south-to-north with pickups placed');
    }

    // Verify every pickup has at least one reachable adjacent tile to interact from
    for (const pk of list) {
      const adj = [[0, -1], [0, 1], [-1, 0], [1, 0]].some(([dx, dy]) => reach.has((pk.x + dx) + ',' + (pk.y + dy)));
      assert(adj, mapId + ':' + pk.x + ':' + pk.y + ' can be reached and interacted with');
    }
  }

  const SPECIAL_AND_TERMINUS_MAPS = [
    'VoltageValley', 'WhistlestopForest', 'HotSprings', 'IronMountainRange',
    'OrbitalRailport', 'SignalSpire', 'SunsetDesert', 'TurbinePowerhouse',
    'RadioactiveCaves', 'FrozenTundra', 'SummitSwitchbacks', 'TerminusTunnel',
  ];
  const POST_HARBOR_TOWNS = [
    'VoltageCity', 'SteamspringVillage', 'DieselDen', 'MaglevHeights',
    'GhostRailGraveyard', 'NuclearStation', 'MonorailMountaintop',
  ];
  const EXPECTED_PICKUP_MAPS = [
    'PistonTown', 'CoalHarbor',
    ...POST_HARBOR_TOWNS,
    'Route1', 'Route2', 'Route3', 'Route4', 'Route5', 'Route6', 'Route7', 'Route8',
    ...SPECIAL_AND_TERMINUS_MAPS,
  ];
  assert(allPickups.length >= 56, 'at least 1 pickup per town and 2 per route, special area, and TerminusTunnel');
  assert.strictEqual(mapsWithPickups.size, EXPECTED_PICKUP_MAPS.length, 'pickups span all 29 expected outdoor maps');
  for (const mapId of EXPECTED_PICKUP_MAPS) {
    assert(mapsWithPickups.has(mapId), mapId + ' has at least 1 supply pickup');
  }
  for (const rId of ['Route1', 'Route2', 'Route3', 'Route4', 'Route5', 'Route6', 'Route7', 'Route8', ...SPECIAL_AND_TERMINUS_MAPS]) {
    assert((W.get(rId).pickups || []).length >= 2, rId + ' has at least 2 supply pickups');
  }
}

// 2. Pickup rendering, collision, single collection, and save/load persistence
{
  const store = new Map();
  const h = H.load({ seed: 102, store });
  const C = h.CD;
  const W = C.world;

  // Test Route1 pickup at (5, 10): 2 TRAINBALLS; stand at (5, 9) facing down
  resetOverworld(h, 'Route1', 5, 9, 'down');
  const key = 'Route1:5:10';
  assert(!C.state.items[key], 'pickup starts uncollected');
  assert.strictEqual(C.state.bag.trainball || 0, 0, 'bag starts without pickup trainballs');

  // Uncollected crate blocks walking onto (5, 10)
  const blockedStep = C.overworld.startStep(C.ow.player, 'down', 'player');
  assert.strictEqual(blockedStep.ok, false, 'uncollected supply crate blocks walking through it');

  // Capture crate tile pixels before collection
  const beforeSurf = h.draw();
  const cam = C.ow.cam;
  const sx = 5 * 16 - cam.x;
  const sy = 10 * 16 - cam.y;
  const snapTile = (surf) => {
    const out = [];
    for (let y = sy; y < sy + 16; y++) {
      for (let x = sx; x < sx + 16; x++) out.push(surf.data[y * surf.w + x]);
    }
    return out;
  };
  const pixelsBefore = snapTile(beforeSurf);

  // Press A to collect
  h.press('a', 6);
  assert(h.until(() => h.top() instanceof C.ui.TextBox, 300), 'collecting pickup shows a message');
  const msg = h.topText();
  assert(msg && msg.includes('TRAINBALL'), 'pickup message names the received item');
  assert(h.settle(1000), 'pickup dialogue closes cleanly');

  assert.strictEqual(C.state.items[key], true, 'pickup key map:x:y recorded in CD.state.items');
  assert.strictEqual(C.state.bag.trainball, 2, 'pickup grants exact qty to CD.state.bag');

  // Crate disappears from rendered framebuffer after collection
  const afterSurf = h.draw();
  const pixelsAfter = snapTile(afterSurf);
  let diffPixels = 0;
  for (let i = 0; i < pixelsBefore.length; i++) if (pixelsBefore[i] !== pixelsAfter[i]) diffPixels++;
  assert(diffPixels > 40, 'collected crate disappears from overworld render (' + diffPixels + ' pixels changed)');

  // Pressing A again on the same tile does not re-grant the item
  h.press('a', 6);
  assert.strictEqual(C.ow.locked, 0, 'no script runs when pressing A on already-collected tile');
  assert.strictEqual(C.state.bag.trainball, 2, 'repeating A does not duplicate pickup item');

  // Tile is now walkable
  assert.strictEqual(h.walk('down', 1), 1, 'collected pickup tile becomes walkable');
  assert.strictEqual(C.state.y, 10, 'player stepped onto cleared pickup tile');

  // Save and reload in a fresh harness instance using the same storage
  C.ow.player.x = 5; C.ow.player.y = 9; C.ow.player.dir = 'down';
  assert.strictEqual(C.save.save(1).ok, true, 'save succeeds with collected pickup');

  const h2 = H.load({ seed: 103, store });
  const C2 = h2.CD;
  assert.strictEqual(C2.save.load(1).ok, true, 'reload succeeds');
  C2.overworld.enterMap(C2.state.map, C2.state.x, C2.state.y, C2.state.dir, { quiet: true });
  C2.engine.push(C2.overworld.scene);
  h2.step(2);

  assert.strictEqual(C2.state.items[key], true, 'pickup key persists across save/load');
  assert.strictEqual(C2.state.bag.trainball, 2, 'bag quantity persists across save/load');
  // Crate stays hidden and walkable after reload
  const reloadedSurf = h2.draw();
  const reloadedPixels = snapTile(reloadedSurf);
  let diffFromCleared = 0;
  for (let i = 0; i < pixelsAfter.length; i++) if (pixelsAfter[i] !== reloadedPixels[i]) diffFromCleared++;
  assert.strictEqual(diffFromCleared, 0, 'collected crate stays hidden after save/load');
  assert.strictEqual(h2.walk('down', 1), 1, 'collected pickup tile stays walkable after reload');

  // Verify special-area pickup collection and save/load persistence (VoltageValley:2:1 -> 2 RESET FUSE)
  const spStore = new Map();
  const hSp = H.load({ seed: 109, store: spStore });
  const CSp = hSp.CD;
  resetOverworld(hSp, 'VoltageValley', 2, 2, 'up');
  hSp.press('a', 6);
  assert(hSp.until(() => hSp.top() instanceof CSp.ui.TextBox, 300), 'special-area pickup shows dialogue');
  assert(hSp.settle(1000), 'special-area pickup dialogue settles');
  assert.strictEqual(CSp.state.items['VoltageValley:2:1'], true, 'special-area pickup recorded in CD.state.items');
  assert.strictEqual(CSp.state.bag.parlyzheal, 2, 'special-area pickup credits item qty');
  assert.strictEqual(CSp.save.save(1).ok, true, 'save succeeds after special-area pickup');
  const hSp2 = H.load({ seed: 110, store: spStore });
  assert.strictEqual(hSp2.CD.save.load(1).ok, true, 'reload succeeds after special-area pickup');
  assert.strictEqual(hSp2.CD.state.items['VoltageValley:2:1'], true, 'special-area pickup persists across save/load');
  assert.strictEqual(hSp2.CD.state.bag.parlyzheal, 2, 'special-area pickup bag qty persists across save/load');

  // Regression: collecting a pickup when CD.state.bag is undefined initializes bag without throwing
  resetOverworld(h, 'Route1', 5, 9, 'down');
  C.state.bag = undefined;
  h.press('a', 6);
  assert(h.until(() => h.top() instanceof C.ui.TextBox, 300), 'pickup succeeds when CD.state.bag starts undefined');
  assert(h.settle(1000), 'pickup dialogue settles after bag initialization');
  assert.strictEqual(C.state.bag.trainball, 2, 'bag initialized and credited with pickup qty');

  // Regression: pickup with unknown item id is ignored without corrupting state
  const r1 = C.world.get('Route1');
  const origPickups = r1.pickups.slice();
  r1.pickups.push({ x: 5, y: 11, item: 'nonexistent_item', qty: 1 });
  try {
    resetOverworld(h, 'Route1', 5, 10, 'down');
    h.press('a', 6);
    assert.strictEqual(C.ow.locked, 0, 'unknown pickup item does not start dialogue script');
    assert(!C.state.items['Route1:5:11'], 'unknown pickup item is not recorded in CD.state.items');
    assert.strictEqual(C.state.bag.nonexistent_item, undefined, 'unknown pickup item is not written to CD.state.bag');
  } finally {
    r1.pickups = origPickups;
  }
}

// 3. Legacy save deserialization normalizes missing/malformed items and techniques without bumping STATE_VERSION
{
  const h = H.load({ seed: 104 });
  const C = h.CD;
  assert.strictEqual(C.STATE_VERSION, 2, 'STATE_VERSION remains 2');

  const legacyPayload = JSON.stringify({
    v: 1,
    at: 1700000000000,
    state: {
      name: 'ALEX',
      rivalName: 'BLAKE',
      map: 'Route1',
      x: 9,
      y: 20,
      dir: 'up',
      flags: { gotStarter: true },
      party: [],
      box: [],
      bag: {},
      items: null,
      techniques: 'corrupt',
    },
  });
  const loaded = C.save.deserialize(legacyPayload);
  assert.strictEqual(typeof loaded.items, 'object');
  assert(!Array.isArray(loaded.items) && loaded.items !== null, 'malformed items normalized to plain object');
  assert.strictEqual(Object.keys(loaded.items).length, 0, 'normalized items starts empty');
  assert(Array.isArray(loaded.techniques), 'malformed techniques normalized to array');
  assert.strictEqual(loaded.techniques.length, 0, 'normalized techniques starts empty');
  assert.strictEqual(loaded.bag.pass, 1, 'legacy gotStarter save restores CONDUCTOR PASS');

  // Array items payload is also rejected/normalized to plain object
  const arrayItemsPayload = JSON.stringify({
    v: 2,
    at: 1700000000000,
    state: { party: [], box: [], items: ['bad'] },
  });
  const loaded2 = C.save.deserialize(arrayItemsPayload);
  assert(!Array.isArray(loaded2.items) && typeof loaded2.items === 'object', 'array items normalized to plain object');
}

// 4. Verify all 8 gym techniques have active gameplay effects
{
  const h = H.load({ seed: 105 });
  const C = h.CD;
  // All 8 gym field techniques named in the PR acceptance criteria
  const EXPECTED_TECHNIQUES = [
    'CARGO PULL',
    'ELECTRO-DASH',
    'STEAM CLOUD',
    'TORQUE SHIFT',
    'MAG LIFT',
    'NIGHT LAMP',
    'REACTOR SURGE',
    'SUMMIT CLIMB',
  ];
  const gymTechniques = C.gyms.LIST.map(g => g.effect.technique);
  assert.strictEqual(gymTechniques.length, EXPECTED_TECHNIQUES.length, '8 gym techniques defined');
  for (const tech of EXPECTED_TECHNIQUES) {
    assert(gymTechniques.includes(tech), 'gyms.LIST defines expected technique: ' + tech);
  }
  const verifiedTechniques = new Set();

  // 4a. ELECTRO-DASH: boosts running speed when holding B without changing normal walking speed
  function measureStepFrames(holdB, withTech) {
    resetOverworld(h, 'Route1', 9, 20, 'up');
    C.state.techniques = withTech ? ['ELECTRO-DASH'] : [];
    const p = C.ow.player;
    if (holdB) C.input.script('b', true);
    C.input.script('up', true);
    let frames = 0;
    // Wait until step starts (player already facing up, so starts on frame 1)
    while (!p.moving && frames < 20) { h.step(1); frames++; }
    assert(p.moving, 'player started stepping');
    let stepFrames = 0;
    while (p.moving && stepFrames < 30) { h.step(1); stepFrames++; }
    C.input.script('up', false);
    if (holdB) C.input.script('b', false);
    assert.strictEqual(p.y, 19, 'player moved one tile north');
    return stepFrames;
  }
  const walkFrames = measureStepFrames(false, false);
  const walkWithDashFrames = measureStepFrames(false, true);
  const normalRunFrames = measureStepFrames(true, false);
  const electroDashFrames = measureStepFrames(true, true);
  assert(walkFrames > 0 && normalRunFrames > 0 && electroDashFrames > 0, 'tile traversal completes in positive frames');
  assert.strictEqual(walkWithDashFrames, walkFrames, 'ELECTRO-DASH does not alter walking speed when B is not held');
  assert(normalRunFrames < walkFrames, 'holding B moves faster than walking');
  assert(electroDashFrames < normalRunFrames, 'ELECTRO-DASH boosts B-button running speed over standard B-run');
  verifiedTechniques.add('ELECTRO-DASH');

  // 4b. STEAM CLOUD and NIGHT LAMP: halve wild encounter rates in foggy/steam or dark/cave/night zones
  {
    const he = H.load({ seed: 106 });
    const CE = he.CD;
    const route1 = CE.world.get('Route1');
    const route4 = CE.world.get('Route4');
    const hotSprings = CE.world.get('HotSprings');
    const route6 = CE.world.get('Route6');
    const caves = CE.world.get('RadioactiveCaves');

    // Helper: test check() at a fixed RNG roll without stepping leftover battle tasks
    const checkWithFixedRoll = (mapObj, rollVal) => {
      const prevRng = CE.rng;
      CE.rng = () => rollVal / 256;
      try {
        return CE.encounters.check(mapObj, { g: 'tall' });
      } finally {
        CE.rng = prevRng;
      }
    };

    resetOverworld(he, 'Route4', 9, 9, 'up');
    CE.state.party.push(CE.train.make(1, 20));
    CE.clock.fixed = 12; // noon

    // Without techniques: base rates apply
    CE.state.techniques = [];
    const r4Base = route4.encounters.grass.rate;
    const r6Base = route6.encounters.grass.rate;
    const r1Base = route1.encounters.grass.rate;
    assert.strictEqual(CE.encounters.effectiveRate(route4, route4.encounters.grass), r4Base);
    assert.strictEqual(CE.encounters.effectiveRate(route6, route6.encounters.grass), r6Base);
    assert.strictEqual(checkWithFixedRoll(route4, r4Base * 0.75), true, 'Route4 spawns encounter at 0.75x base rate without STEAM CLOUD');

    // With STEAM CLOUD: halves rate on steam/foggy maps (Route4, HotSprings), leaves Route1 untouched
    CE.state.techniques = ['STEAM CLOUD'];
    assert.strictEqual(CE.encounters.effectiveRate(route4, route4.encounters.grass), r4Base * 0.5, 'STEAM CLOUD halves Route4 rate');
    assert.strictEqual(CE.encounters.effectiveRate(hotSprings, hotSprings.encounters.grass), hotSprings.encounters.grass.rate * 0.5, 'STEAM CLOUD halves HotSprings rate');
    assert.strictEqual(CE.encounters.effectiveRate(route1, route1.encounters.grass), r1Base, 'STEAM CLOUD leaves dry Route1 unchanged');
    assert.strictEqual(checkWithFixedRoll(route4, r4Base * 0.75), false, 'STEAM CLOUD suppresses roll at 0.75x base rate on Route4');
    assert.strictEqual(checkWithFixedRoll(route4, r4Base * 0.25), true, 'STEAM CLOUD still allows roll at 0.25x base rate on Route4');
    verifiedTechniques.add('STEAM CLOUD');

    // With NIGHT LAMP: halves rate in dark/cave maps (Route6, RadioactiveCaves) and on outdoor maps at night
    CE.state.techniques = ['NIGHT LAMP'];
    assert.strictEqual(CE.encounters.effectiveRate(route6, route6.encounters.grass), r6Base * 0.5, 'NIGHT LAMP halves Route6 rate');
    assert.strictEqual(CE.encounters.effectiveRate(caves, caves.encounters.grass), caves.encounters.grass.rate * 0.5, 'NIGHT LAMP halves RadioactiveCaves rate');
    assert.strictEqual(CE.encounters.effectiveRate(route1, route1.encounters.grass), r1Base, 'NIGHT LAMP leaves daytime Route1 unchanged');
    assert.strictEqual(checkWithFixedRoll(route6, r6Base * 0.75), false, 'NIGHT LAMP suppresses roll at 0.75x base rate on Route6');
    assert.strictEqual(checkWithFixedRoll(route6, r6Base * 0.25), true, 'NIGHT LAMP still allows roll at 0.25x base rate on Route6');

    // Nighttime outdoor check on Route1
    CE.clock.fixed = 22; // 10 PM night
    assert.strictEqual(CE.encounters.effectiveRate(route1, route1.encounters.grass), r1Base * 0.5, 'NIGHT LAMP halves outdoor Route1 rate at night');
    assert.strictEqual(checkWithFixedRoll(route1, r1Base * 0.75), false, 'NIGHT LAMP suppresses roll at 0.75x base rate on Route1 at night');
    CE.clock.fixed = 12;
    verifiedTechniques.add('NIGHT LAMP');
  }

  // 4c. Interactable technique checks for CARGO PULL, TORQUE SHIFT, MAG LIFT, REACTOR SURGE, SUMMIT CLIMB
  const INTERACT_TESTS = [
    { technique: 'CARGO PULL', mapId: 'CoalHarbor', px: 9, py: 7, dir: 'up', item: 'superpotion', qty: 2 },
    { technique: 'TORQUE SHIFT', mapId: 'DieselModShop', px: 5, py: 4, dir: 'up', item: 'boilertonic', qty: 2 },
    { technique: 'MAG LIFT', mapId: 'MaglevInstitute', px: 5, py: 4, dir: 'up', item: 'heavycouple', qty: 1 },
    { technique: 'REACTOR SURGE', mapId: 'NuclearLab', px: 5, py: 8, dir: 'up', item: 'fulloverhaul', qty: 1 },
    { technique: 'SUMMIT CLIMB', mapId: 'SummitStation', px: 9, py: 4, dir: 'up', item: 'turbocouple', qty: 1 },
  ];

  for (const t of INTERACT_TESTS) {
    // Verify standing tile is reachable from map entry
    const m = C.world.get(t.mapId);
    const entry = m.indoor ? m.warps[0] : { x: 9, y: 12 };
    const reach = reachableTiles(C.world, m, entry.x, entry.y);
    assert(reach.has(t.px + ',' + t.py), t.mapId + ' interaction spot (' + t.px + ',' + t.py + ') is reachable');

    // Without technique: shows locked hint naming the technique, grants nothing
    resetOverworld(h, t.mapId, t.px, t.py, t.dir);
    C.state.techniques = [];
    h.press('a', 6);
    assert(h.until(() => h.top() instanceof C.ui.TextBox, 300), t.technique + ' locked prop shows dialogue');
    const lockedMsg = h.topText();
    assert(lockedMsg && lockedMsg.includes(t.technique), t.technique + ' locked message names required technique');
    assert(h.settle(1000), t.technique + ' locked dialogue settles');
    assert.strictEqual(C.state.bag[t.item] || 0, 0, t.technique + ' grants nothing without technique');

    // With technique: unlocks and grants reward once
    C.state.techniques = [t.technique];
    h.press('a', 6);
    assert(h.until(() => h.top() instanceof C.ui.TextBox, 300), t.technique + ' unlock shows dialogue');
    const unlockMsg = h.topText();
    assert(unlockMsg && unlockMsg.includes(t.technique), t.technique + ' unlock message names technique');
    assert(h.settle(1000), t.technique + ' unlock dialogue settles');
    assert.strictEqual(C.state.bag[t.item], t.qty, t.technique + ' grants ' + t.qty + ' ' + t.item);

    // Second interaction does not re-grant
    h.press('a', 6);
    assert(h.until(() => h.top() instanceof C.ui.TextBox, 300), t.technique + ' repeat interaction shows cleared message');
    assert(h.settle(1000), t.technique + ' repeat dialogue settles');
    assert.strictEqual(C.state.bag[t.item], t.qty, t.technique + ' does not re-grant on repeat');

    verifiedTechniques.add(t.technique);
  }

  // Regression: technique stash unlock works even if CD.state.bag and CD.state.flags are undefined
  resetOverworld(h, 'CoalHarbor', 9, 7, 'up');
  C.state.techniques = ['CARGO PULL'];
  C.state.flags = undefined;
  C.state.bag = undefined;
  h.press('a', 6);
  assert(h.until(() => h.top() instanceof C.ui.TextBox, 300), 'stash unlock succeeds when flags/bag are undefined');
  assert(h.settle(1000), 'stash unlock dialogue settles');
  assert.strictEqual(C.state.flags.techCargoPull, true, 'flags initialized and stash flag recorded');
  assert.strictEqual(C.state.bag.superpotion, 2, 'bag initialized and stash reward credited');

  for (const tech of EXPECTED_TECHNIQUES) {
    assert(verifiedTechniques.has(tech), 'gym technique verified by gameplay test: ' + tech);
  }
}

console.log('pickups-techniques.test: ok');
