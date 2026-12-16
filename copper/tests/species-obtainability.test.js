// Verify full 151-species obtainability on reachable maps and deterministic branched evolution.
'use strict';
const assert = require('assert');
const H = require('./harness.js');

function reachableMapIds(CD) {
  const maps = CD.world.maps;
  const visited = new Set();
  const queue = ['PlayerHouse2F', 'PistonTown'];
  while (queue.length) {
    const id = queue.shift();
    if (visited.has(id) || !maps[id]) continue;
    visited.add(id);
    const mp = maps[id];
    for (const w of mp.warps || []) {
      if (w.to && !visited.has(w.to)) queue.push(w.to);
    }
    if (mp.connections) {
      for (const dir of Object.keys(mp.connections)) {
        const c = mp.connections[dir];
        const to = typeof c === 'string' ? c : (c && (c.to || c.map));
        if (to && !visited.has(to)) queue.push(to);
      }
    }
  }
  return visited;
}

function mapEncounterTileKinds(CD, mp) {
  const kinds = new Set();
  if (!mp || !mp.rows) return kinds;
  for (let y = 0; y < mp.rows.length; y++) {
    for (let x = 0; x < mp.rows[0].length; x++) {
      const c = CD.world.cellAt(mp, x, y);
      if (c && c.cell && c.cell.grass) {
        kinds.add(c.cell.g === 'yard' ? 'yard' : 'grass');
      }
    }
  }
  return kinds;
}

function testEncounterTableAndMapSlots(CD) {
  const config = CD.encounterConfig;
  assert.strictEqual(config.validateConfig(), true, 'encounterConfig.validateConfig() should pass');

  Object.entries(config.ENCOUNTER_TABLES).forEach(([tableName, slots]) => {
    assert(Array.isArray(slots) && slots.length > 0, `${tableName} should be a non-empty array`);
    const seen = new Set();
    slots.forEach((slot, i) => {
      assert(Number.isInteger(slot.species) && slot.species >= 1 && slot.species <= 151,
        `${tableName}[${i}]: species ${slot.species} must be in 1..151`);
      assert(CD.species.get(slot.species), `${tableName}[${i}]: species ${slot.species} must exist in CD.species`);
      assert(!seen.has(slot.species), `${tableName}[${i}]: duplicate species ${slot.species}`);
      seen.add(slot.species);
      assert(slot.minLevel >= 1 && slot.minLevel <= slot.maxLevel && slot.maxLevel <= 100,
        `${tableName}[${i}]: invalid level range ${slot.minLevel}-${slot.maxLevel}`);
      assert(slot.weight > 0, `${tableName}[${i}]: weight must be > 0`);
    });
  });

  Object.entries(CD.world.maps).forEach(([mapId, mp]) => {
    if (!mp || !mp.encounters) return;
    Object.entries(mp.encounters).forEach(([terrain, enc]) => {
      assert(Array.isArray(enc.slots) && enc.slots.length > 0, `${mapId}.${terrain} should have slots`);
      assert(enc.rate > 0 && enc.rate <= 256, `${mapId}.${terrain} should have valid rate`);
      enc.slots.forEach((slot, i) => {
        const [speciesId, minLevel, maxLevel, weight] = slot;
        assert(CD.species.get(speciesId), `${mapId}.${terrain}[${i}]: species ${speciesId} must exist`);
        assert(minLevel >= 1 && minLevel <= maxLevel && maxLevel <= 100,
          `${mapId}.${terrain}[${i}]: invalid level range ${minLevel}-${maxLevel}`);
        assert(weight > 0, `${mapId}.${terrain}[${i}]: weight must be > 0`);
      });
    });
  });
}

function testDeterministicBranchedEvolution(CD) {
  const T = CD.train;

  // Below evolution threshold: locked regardless of stat spread
  const lowAtkFavored = T.make(134, 27, { iv: { atk: 15, def: 0, spd: 0, spc: 0 } });
  const lowDefFavored = T.make(134, 27, { iv: { atk: 0, def: 15, spd: 0, spc: 0 } });
  assert.strictEqual(T.evolveTarget(lowAtkFavored), null, 'LAMPLIGHT below lv 28 should not evolve (atk-favored)');
  assert.strictEqual(T.evolveTarget(lowDefFavored), null, 'LAMPLIGHT below lv 28 should not evolve (def-favored)');

  // Item argument must never trigger level-based branched evolution
  const lv28Def = T.make(134, 28, { iv: { atk: 0, def: 15, spd: 0, spc: 0 } });
  assert.strictEqual(T.evolveTarget(lv28Def, 'thunderstone'), null, 'item should not trigger level-based branch');

  // High DEF / low ATK selects branch 0 (135 SEMAFOR)
  assert(lv28Def.stats.atk < lv28Def.stats.def, 'def-favored LAMPLIGHT should have atk < def');
  assert.strictEqual(T.evolveTarget(lv28Def), 135, 'atk < def selects branch 135 (SEMAFOR)');
  assert.strictEqual(T.evolveTarget(lv28Def), 135, 'selection should be deterministic across calls');

  // Exact tie (atk === def) uses tie-breaker branch 0 (135 SEMAFOR)
  const lv28Tie = T.make(134, 28, { iv: { atk: 10, def: 0, spd: 0, spc: 0 } });
  assert.strictEqual(lv28Tie.stats.atk, lv28Tie.stats.def, 'tie fixture should have atk === def');
  assert.strictEqual(T.evolveTarget(lv28Tie), 135, 'atk === def tie-breaker selects branch 135 (SEMAFOR)');

  // High ATK / low DEF via natural IVs selects branch 1 (127 FLAGMAN)
  const lv28Atk = T.make(134, 28, { iv: { atk: 15, def: 0, spd: 0, spc: 0 } });
  assert(lv28Atk.stats.atk > lv28Atk.stats.def, 'atk-favored LAMPLIGHT should have atk > def');
  assert.strictEqual(T.evolveTarget(lv28Atk), 127, 'atk > def selects branch 127 (FLAGMAN)');
  assert.strictEqual(T.evolveTarget(lv28Atk), 127, 'selection should be deterministic across calls');

  // EV training can also steer an otherwise def-favored LAMPLIGHT into branch 127
  const evTrained = T.make(134, 28, { iv: { atk: 6, def: 6, spd: 6, spc: 6 } });
  assert.strictEqual(T.evolveTarget(evTrained), 135, 'untrained balanced LAMPLIGHT defaults to 135');
  evTrained.ev.atk = 65535;
  T.refresh(evTrained);
  assert(evTrained.stats.atk > evTrained.stats.def, 'ATK EV training raises atk above def');
  assert.strictEqual(T.evolveTarget(evTrained), 127, 'ATK-trained LAMPLIGHT selects branch 127 (FLAGMAN)');

  // Missing cached stats falls back cleanly to calcStats(t)
  const noCachedStats = T.make(134, 28, { iv: { atk: 15, def: 0, spd: 0, spc: 0 } });
  delete noCachedStats.stats;
  assert.strictEqual(T.evolveTarget(noCachedStats), 127, 'missing stats still computes branch deterministically');

  // Both branches actually evolve cleanly via CD.train.evolve
  T.evolve(lv28Def, 135);
  assert.strictEqual(lv28Def.id, 135, 'evolve into SEMAFOR (135) updates species ID');
  T.evolve(lv28Atk, 127);
  assert.strictEqual(lv28Atk.id, 127, 'evolve into FLAGMAN (127) updates species ID');
}

function readMartStock(h, martId) {
  const C = h.CD;
  while (C.engine.top() && C.engine.top() !== C.overworld.scene) C.engine.remove(C.engine.top());
  C.newState();
  C.state.flags.gotStarter = true;
  C.overworld.enterMap(martId, 2, 3, 'left', { quiet: true });
  if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
  h.step(2);
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), martId + ' opens BUY/SELL/QUIT menu');
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.town.ShopList, 300), martId + ' opens ShopList');
  const stock = Array.from(h.top().ids);
  h.press('b', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), martId + ' returns to menu');
  h.press('down', 2); h.press('down', 2); h.press('a', 4);
  assert(h.settle(), martId + ' closes cleanly');
  return stock;
}

function testAll151SpeciesObtainable(h) {
  const CD = h.CD;
  const reachable = reachableMapIds(CD);
  const obtainable = new Set();

  // Discover evolution items actually stocked in reachable town marts
  const availableEvoItems = new Set();
  const ALL_MARTS = [
    'HarborMart', 'VoltageMart', 'SteamspringMart', 'DieselMart',
    'MaglevMart', 'GraveyardMart', 'NuclearMart', 'SummitMart',
  ];
  for (const martId of ALL_MARTS) {
    assert(reachable.has(martId), `${martId} should be reachable`);
    for (const itemId of readMartStock(h, martId)) {
      const item = CD.items.get(itemId);
      if (item && item.kind === 'evo') availableEvoItems.add(itemId);
    }
  }
  for (const evoId of ['thunderstone', 'boilercore', 'fluxmagnet', 'turbocell', 'beamprism']) {
    assert(availableEvoItems.has(evoId), `${evoId} should be stocked in reachable marts`);
  }

  // Collect wild encounters from reachable maps that have matching grass/yard tiles
  for (const mapId of reachable) {
    const mp = CD.world.maps[mapId];
    if (!mp || !mp.encounters) continue;
    const tileKinds = mapEncounterTileKinds(CD, mp);
    Object.entries(mp.encounters).forEach(([terrain, enc]) => {
      if (!tileKinds.has(terrain)) return;
      for (const slot of enc.slots) {
        obtainable.add(slot[0]);
      }
    });
  }

  // Verify all 90 base (non-evolved) species are directly wild-obtainable on reachable maps
  const evolvedInto = new Set();
  for (let id = 1; id <= 151; id++) {
    const evo = CD.species.get(id).evo;
    if (evo) {
      (Array.isArray(evo.into) ? evo.into : [evo.into]).forEach(target => evolvedInto.add(target));
    }
  }
  const missingBase = [];
  for (let id = 1; id <= 151; id++) {
    if (!evolvedInto.has(id) && !obtainable.has(id)) missingBase.push(id);
  }
  assert.deepStrictEqual(missingBase, [],
    `All 90 base species should be wild-obtainable on reachable maps, missing: ${missingBase.join(', ')}`);

  // Expand obtainable set via level-up, deterministic branched evolution, and mart evolution items
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of Array.from(obtainable)) {
      const sp = CD.species.get(id);
      if (!sp || !sp.evo) continue;
      if (sp.evo.item) {
        if (availableEvoItems.has(sp.evo.item)) {
          const sample = CD.train.make(id, 20);
          const target = CD.train.evolveTarget(sample, sp.evo.item);
          if (target && !obtainable.has(target)) {
            obtainable.add(target);
            changed = true;
          }
        }
      } else {
        const level = sp.evo.level;
        const probes = [
          CD.train.make(id, level, { iv: { atk: 0, def: 15, spd: 0, spc: 0 } }),
          CD.train.make(id, level, { iv: { atk: 15, def: 0, spd: 0, spc: 0 } }),
        ];
        for (const probe of probes) {
          const target = CD.train.evolveTarget(probe);
          if (target && !obtainable.has(target)) {
            obtainable.add(target);
            changed = true;
          }
        }
      }
    }
  }

  const missingAll = [];
  for (let id = 1; id <= 151; id++) {
    if (!obtainable.has(id)) missingAll.push(id);
  }
  assert.deepStrictEqual(missingAll, [],
    `All 151 Conducted species should be obtainable, missing: ${missingAll.join(', ')}`);
  assert.strictEqual(obtainable.size, 151, 'Exactly 151 species (1-151) should be obtainable');
}

function testAll70MovesObtainable(CD) {
  const allMoves = Object.keys(CD.moves.M);
  assert.strictEqual(allMoves.length, 70, 'Expected 70 moves in CD.moves.M');

  const moveSpeciesCount = Object.create(null);
  for (const sp of CD.species.all()) {
    const seenOnSpecies = new Set();
    for (const entry of sp.learnset) {
      assert(CD.moves.get(entry.move), `${sp.name} learnset references unknown move: ${entry.move}`);
      if (!seenOnSpecies.has(entry.move)) {
        seenOnSpecies.add(entry.move);
        moveSpeciesCount[entry.move] = (moveSpeciesCount[entry.move] || 0) + 1;
      }
    }
  }

  const unobtainableMoves = allMoves.filter(m => !moveSpeciesCount[m]);
  assert.deepStrictEqual(unobtainableMoves, [],
    `All 70 moves should appear in at least one species learnset, missing: ${unobtainableMoves.join(', ')}`);

  const trainerMoves = new Set();
  for (const mp of Object.values(CD.world.maps)) {
    for (const npc of (mp.npcs || [])) {
      if (npc.trainer && Array.isArray(npc.trainer.party)) {
        for (const [spId, lv] of npc.trainer.party) {
          for (const mv of CD.train.movesAt(spId, lv)) trainerMoves.add(mv);
        }
      }
    }
  }
  for (const restored of ['Track Grease', 'High Beams', 'Multi-Track Drift', 'Derailment']) {
    assert(moveSpeciesCount[restored] >= 2, `${restored} should appear on multiple species`);
    assert(trainerMoves.has(restored), `${restored} should appear in trainer parties via movesAt`);
  }
}

const h = H.load({ seed: 42 });
const CD = h.CD;
testEncounterTableAndMapSlots(CD);
testDeterministicBranchedEvolution(CD);
testAll151SpeciesObtainable(h);
testAll70MovesObtainable(CD);
console.log('species-obtainability.test: ok');
