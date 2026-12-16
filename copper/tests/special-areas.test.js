// Connected special areas, CAVE_DUNGEONS reachability, Hot Springs healing,
// furnished Steamspring homes, and defensive v2 save map remapping.
'use strict';
const assert = require('node:assert/strict');
const H = require('./harness.js');

const h = H.load({ seed: 77 });
const C = h.CD;
const W = C.world;
const ASCII = /^[\x20-\x7e\n]+$/;

const SPECIAL_AREAS = [
  { id: 'VoltageValley', kind: 'edge', parent: 'Route3', side: 'east', entry: [0, 8], table: 'VOLTAGE_VALLEY', errandNpc: 'vvLinekeeper', talkPos: [14, 8, 'up'], flag: 'specialErrandVoltageValleyComplete', item: 'parlyzheal', qty: 2 },
  { id: 'WhistlestopForest', kind: 'edge', parent: 'Route4', side: 'west', entry: [19, 8], table: 'WHISTLESTOP_FOREST', errandNpc: 'wfForester', talkPos: [5, 8, 'up'], flag: 'specialErrandWhistlestopForestComplete', item: 'greatball', qty: 1 },
  { id: 'HotSprings', kind: 'edge', parent: 'SteamspringVillage', side: 'west', entry: [19, 9], table: 'HOT_SPRINGS', errandNpc: 'hsStoker', talkPos: [14, 8, 'up'], flag: 'specialErrandHotSpringsComplete', item: 'boilertonic', qty: 1 },
  { id: 'IronMountainRange', kind: 'edge', parent: 'Route5', side: 'east', entry: [0, 8], table: 'IRON_MOUNTAIN_RANGE', errandNpc: 'imSurveyor', talkPos: [14, 8, 'up'], flag: 'specialErrandIronMountainRangeComplete', item: 'ultraball', qty: 1 },
  { id: 'OrbitalRailport', kind: 'warp', parent: 'MaglevHeights', entry: [9, 16], table: 'ORBITAL_RAILPORT', errandNpc: 'orController', talkPos: [13, 13, 'right'], flag: 'specialErrandOrbitalRailportComplete', item: 'heavycouple', qty: 1 },
  { id: 'SignalSpire', kind: 'warp', parent: 'GhostRailGraveyard', entry: [9, 16], table: 'SIGNAL_SPIRE', errandNpc: 'ssLampman', talkPos: [13, 13, 'right'], flag: 'specialErrandSignalSpireComplete', item: 'fullheal', qty: 2 },
  { id: 'SunsetDesert', kind: 'edge', parent: 'Route7', side: 'east', entry: [0, 8], table: 'SUNSET_DESERT', errandNpc: 'sdProspector', talkPos: [14, 8, 'up'], flag: 'specialErrandSunsetDesertComplete', item: 'steamelixir', qty: 1 },
  { id: 'TurbinePowerhouse', kind: 'warp', parent: 'NuclearStation', entry: [9, 16], table: 'TURBINE_POWERHOUSE', errandNpc: 'tpTechnician', talkPos: [13, 12, 'right'], flag: 'specialErrandTurbinePowerhouseComplete', item: 'revive', qty: 1 },
  { id: 'RadioactiveCaves', kind: 'warp', parent: 'NuclearStation', entry: [9, 16], table: 'RADIOACTIVE_CAVES', errandNpc: 'rcGeologist', talkPos: [13, 10, 'right'], flag: 'specialErrandRadioactiveCavesComplete', item: 'fulloverhaul', qty: 1 },
  { id: 'FrozenTundra', kind: 'edge', parent: 'Route8', side: 'west', entry: [19, 8], table: 'FROZEN_TUNDRA', errandNpc: 'ftSpotter', talkPos: [5, 7, 'up'], flag: 'specialErrandFrozenTundraComplete', item: 'turbocouple', qty: 1 },
  { id: 'SummitSwitchbacks', kind: 'warp', parent: 'MonorailMountaintop', entry: [9, 16], table: 'SUMMIT_SWITCHBACKS', errandNpc: 'swPathfinder', talkPos: [13, 10, 'right'], flag: 'specialErrandSummitSwitchbacksComplete', item: 'maxjumpstart', qty: 1 },
];

function walkableReachable(map, sx, sy) {
  const c = W.compile(map);
  const seen = new Set([sx + ',' + sy]);
  const q = [[sx, sy]];
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const nx = x + dx, ny = y + dy, key = nx + ',' + ny;
      if (nx < 0 || ny < 0 || nx >= c.w || ny >= c.h || seen.has(key)) continue;
      if (c.cells[ny * c.w + nx].solid) continue;
      seen.add(key);
      q.push([nx, ny]);
    }
  }
  return seen;
}

function enterClean(mapId, x, y, dir) {
  while (C.engine.top() && C.engine.top() !== C.overworld.scene) C.engine.remove(C.engine.top());
  C.newState();
  C.state.flags.gotStarter = true;
  C.state.party.push(C.train.make(1, 20));
  C.overworld.enterMap(mapId, x, y, dir || 'down', { quiet: true });
  if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
  h.step(2);
}

// 1. Every special area has a distinct layout, dedicated biome table, aligned levels, reachable NPCs/trainers, wild grass, and clean links.
assert.strictEqual(C.encounterConfig.validateConfig(), true, 'CD.encounterConfig.validateConfig() returns true');
const seenLayouts = new Set();
const seenTables = new Set();
const seenNpcIds = new Set();
const seenTrainerIds = new Set();
const commercialRe = /victory road|mystery tower|weather institute|weather research|elite four|pokemon/i;

for (const spec of SPECIAL_AREAS) {
  const m = W.get(spec.id);
  assert(m, `${spec.id} is registered`);
  assert(ASCII.test(m.name), `${spec.id} display name is ASCII`);
  assert(!commercialRe.test(m.name), `${spec.id} display name is original railway IP: ${m.name}`);

  const layoutKey = m.rows.join('\n');
  assert(!seenLayouts.has(layoutKey), `${spec.id} has a distinct layout`);
  seenLayouts.add(layoutKey);

  // Dedicated biome encounter table check
  const expectedTable = C.encounterConfig.ENCOUNTER_TABLES[spec.table];
  assert(Array.isArray(expectedTable) && expectedTable.length > 0, `${spec.id} dedicated table ${spec.table} exists`);
  assert(!seenTables.has(spec.table), `${spec.id} uses distinct biome table ${spec.table}`);
  seenTables.add(spec.table);

  const compiled = W.compile(m);
  const reach = walkableReachable(m, spec.entry[0], spec.entry[1]);
  assert(reach.size > 20, `${spec.id} entry (${spec.entry.join(',')}) opens into walkable space`);

  // Walkable tall-grass/yard encounter tiles are reachable
  let reachableGrass = 0;
  for (let y = 0; y < compiled.h; y++) {
    for (let x = 0; x < compiled.w; x++) {
      if (compiled.cells[y * compiled.w + x].grass && reach.has(x + ',' + y)) reachableGrass++;
    }
  }
  assert(reachableGrass > 0, `${spec.id} has reachable wild encounter grass tiles`);
  assert(m.encounters && m.encounters.grass && m.encounters.grass.slots.length > 0, `${spec.id} has wild encounter table`);
  const actualTuples = m.encounters.grass.slots.map(s => Array.from(s));
  const expectedTuples = expectedTable.map(s => [s.species, s.minLevel, s.maxLevel, s.weight]);
  assert.deepStrictEqual(actualTuples, expectedTuples, `${spec.id} encounters match dedicated table ${spec.table}`);

  // Non-empty NPC and trainer content, all standing on reachable walkable cells
  const npcs = m.npcs || [];
  const trainers = npcs.filter(n => n.trainer);
  const interactiveNonTrainers = npcs.filter(n => !n.trainer && typeof n.talk === 'function');
  assert(npcs.length >= 3, `${spec.id} has at least 3 reachable NPCs`);
  assert(trainers.length >= 1, `${spec.id} has at least 1 trainer`);
  assert(interactiveNonTrainers.length >= 1, `${spec.id} has at least 1 interactive errand or healing NPC`);

  // Wild encounter max level stays within 5 levels of local trainer party levels
  const wildMaxLevel = Math.max(...actualTuples.map(s => s[2]));
  for (const tr of trainers) {
    for (const [, lv] of tr.trainer.party) {
      assert(
        Math.abs(wildMaxLevel - lv) <= 5,
        `${spec.id} wild max Lv ${wildMaxLevel} must be within 5 levels of trainer ${tr.id} Lv ${lv}`
      );
    }
  }

  for (const n of npcs) {
    assert(!seenNpcIds.has(n.id), `unique NPC id: ${n.id}`);
    seenNpcIds.add(n.id);
    assert(C.chars.CAST[n.sprite], `${n.id} uses valid sprite ${n.sprite}`);
    const cell = W.cellAt(m, n.x, n.y);
    assert(cell && cell.map === m && !cell.cell.solid, `${spec.id} NPC ${n.id} stands on walkable cell`);
    assert(reach.has(n.x + ',' + n.y), `${spec.id} NPC ${n.id} is reachable from entry`);
    assert(n.text || typeof n.talk === 'function', `${spec.id} NPC ${n.id} is talkable`);
    if (n.text) {
      assert(ASCII.test(n.text), `${n.id} dialogue is ASCII`);
      assert(!commercialRe.test(n.text), `${n.id} dialogue uses original IP`);
    }
    if (n.trainer) {
      assert(!seenTrainerIds.has(n.trainer.id), `unique trainer id: ${n.trainer.id}`);
      seenTrainerIds.add(n.trainer.id);
      assert(typeof n.talk === 'function', `${n.id} is wired as trainer`);
      for (const [spId, lv] of n.trainer.party) {
        assert(C.species.get(spId), `${n.id} species ${spId} exists`);
        assert(Number.isInteger(lv) && lv >= 1 && lv <= 100, `${n.id} level ${lv} is valid`);
      }
      const delta = W.DV[n.dir];
      const sight = n.trainer.sight || 4;
      for (let step = 1; step <= sight; step++) {
        const sc = W.cellAt(m, n.x + delta[0] * step, n.y + delta[1] * step);
        assert(sc && sc.map === m && !sc.cell.solid, `${n.id} sightline clear at step ${step}`);
      }
    }
  }

  // Verify reciprocal link back to parent
  const parent = W.get(spec.parent);
  if (spec.kind === 'edge') {
    const opp = { east: 'west', west: 'east' };
    assert.strictEqual(parent.connections[spec.side].map, spec.id, `${spec.parent}.${spec.side} -> ${spec.id}`);
    assert.strictEqual(m.connections[opp[spec.side]].map, spec.parent, `${spec.id}.${opp[spec.side]} -> ${spec.parent}`);
    const edgeX = spec.side === 'east' ? 19 : 0;
    const edgeY = spec.entry[1];
    assert(!W.cellAt(parent, edgeX, edgeY).cell.solid, `${spec.parent} edge opening (${edgeX},${edgeY}) is walkable`);
    assert(!W.cellAt(m, spec.entry[0], edgeY).cell.solid, `${spec.id} edge opening (${spec.entry[0]},${edgeY}) is walkable`);
  } else {
    const toSpecial = (parent.warps || []).find(w => w.to === spec.id);
    assert(toSpecial, `${spec.parent} has warp to ${spec.id}`);
    const parentReach = walkableReachable(parent, 9, 9);
    assert(parentReach.has(toSpecial.x + ',' + toSpecial.y), `${spec.parent} warp to ${spec.id} is walkable from main path`);
    const back = (m.warps || []).find(w => w.to === spec.parent);
    assert(back, `${spec.id} has warp back to ${spec.parent}`);
    assert(!(back.x === toSpecial.tx && back.y === toSpecial.ty), `${spec.id} arrival does not bounce straight back`);
    assert(!(toSpecial.x === back.tx && toSpecial.y === back.ty), `${spec.parent} return does not bounce straight back`);
  }
}

// 2. CAVE_DUNGEONS species (#83 GOLDRUSHER and #133 BELLRINGER) are reachable on RadioactiveCaves & SummitSwitchbacks.
{
  const caveSpecies = new Set(C.encounterConfig.ENCOUNTER_TABLES.CAVE_DUNGEONS.map(s => s.species));
  assert(caveSpecies.has(83), 'CAVE_DUNGEONS includes #83 GOLDRUSHER');
  assert(caveSpecies.has(133), 'CAVE_DUNGEONS includes #133 BELLRINGER');
  assert.strictEqual(C.species.get(83).name, 'GOLDRUSHER');
  assert.strictEqual(C.species.get(133).name, 'BELLRINGER');
  for (const mapId of ['RadioactiveCaves', 'SummitSwitchbacks']) {
    const slots = W.get(mapId).encounters.grass.slots.map(s => s[0]);
    assert(slots.includes(83), `${mapId} spawns #83 GOLDRUSHER`);
    assert(slots.includes(133), `${mapId} spawns #133 BELLRINGER`);
  }
}

// 3. MaglevInstitute uses original display title SKYLINE OBSERVATORY.
assert.strictEqual(W.get('MaglevInstitute').name, 'SKYLINE OBSERVATORY');

// 4. HotSprings healing attendant restores HP, clears status, and updates lastHeal via CD.town.nurse.
{
  enterClean('HotSprings', 9, 7, 'up');
  const lead = C.state.party[0];
  lead.hp = 1;
  lead.status = 'brn';
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), 'HotSprings attendant prompts to heal');
  h.press('a', 4); // YES
  assert(h.until(() => C.ow.locked === 0 && h.top() === C.overworld.scene, 1200, 'a'), 'HotSprings attendant finishes healing');
  assert.strictEqual(lead.hp, lead.stats.hp, 'HotSprings attendant restores full HP');
  assert.strictEqual(lead.status, null, 'HotSprings attendant clears status');
  assert.strictEqual(C.state.lastHeal.map, 'HotSprings', 'HotSprings attendant updates lastHeal.map');
  assert.strictEqual(C.state.lastHeal.x, 9, 'HotSprings attendant updates lastHeal.x');
  assert.strictEqual(C.state.lastHeal.y, 7, 'HotSprings attendant updates lastHeal.y');
}

// 5. SteamspringHomeA and SteamspringHomeB have distinct furnished interiors and talkable residents.
{
  const homeA = W.get('SteamspringHomeA');
  const homeB = W.get('SteamspringHomeB');
  assert.notStrictEqual(homeA.rows.join('\n'), homeB.rows.join('\n'), 'Steamspring homes have distinct layouts');

  // Talk to West House resident (stands at 3,2; player stands at 3,3 facing up? 3,3 is 't' table, so stand at 4,2 facing left)
  enterClean('SteamspringHomeA', 4, 2, 'left');
  h.press('a', 4);
  assert(h.until(() => h.top() !== C.overworld.scene, 120), 'SteamspringHomeA resident opens dialogue');
  assert(h.settle(), 'SteamspringHomeA resident dialogue closes cleanly');

  // Talk to East House resident (stands at 4,3; player stands at 5,3 facing left)
  enterClean('SteamspringHomeB', 5, 3, 'left');
  h.press('a', 4);
  assert(h.until(() => h.top() !== C.overworld.scene, 120), 'SteamspringHomeB resident opens dialogue');
  assert(h.settle(), 'SteamspringHomeB resident dialogue closes cleanly');
}

// 6. Runtime warp round-trip for a landmark (NuclearStation <-> RadioactiveCaves) without bounce-back.
{
  const ns = W.get('NuclearStation');
  const caveWarp = ns.warps.find(w => w.to === 'RadioactiveCaves');
  enterClean('NuclearStation', caveWarp.x, caveWarp.y + 1, 'up');
  h.walk('up', 1);
  h.step(40);
  assert.strictEqual(C.state.map, 'RadioactiveCaves', 'stepping onto portal enters RadioactiveCaves');
  assert.strictEqual(C.state.x, 9, 'lands at expected x inside RadioactiveCaves');
  assert.strictEqual(C.state.y, 16, 'lands at expected y inside RadioactiveCaves without bouncing');
  h.walk('down', 1);
  h.step(40);
  assert.strictEqual(C.state.map, 'NuclearStation', 'stepping south exits back to NuclearStation');
  assert.strictEqual(C.state.x, caveWarp.x, 'returns to portal column');
  assert.strictEqual(C.state.y, caveWarp.y + 1, 'returns one tile south of portal without bouncing');
}

// 7. Defensive CD.save.deserialize remap & unknown-map fallback with STATE_VERSION === 2.
{
  assert.strictEqual(C.STATE_VERSION, 2, 'CD.STATE_VERSION remains 2');
  const remaps = [
    ['VictoryRoad', 'SummitSwitchbacks'],
    ['MysteryTower', 'SignalSpire'],
    ['PowerPlant', 'TurbinePowerhouse'],
    ['SpaceStation', 'OrbitalRailport'],
    ['WeatherInstitute', 'MaglevInstitute'],
    ['TrainMuseum', 'SteamspringMuseum'],
  ];
  for (const [oldId, newId] of remaps) {
    const st = C.freshState();
    st.map = oldId;
    st.x = 19; // out of bounds for smaller interiors like MaglevInstitute / SteamspringMuseum
    st.y = 17;
    st.lastHeal = { map: oldId, x: 5, y: 5 };
    const loaded = C.save.deserialize(C.save.serialize(st));
    assert.strictEqual(loaded.version, 2, `${oldId} save stays version 2`);
    assert.strictEqual(loaded.map, newId, `${oldId} remaps to ${newId}`);
    assert.strictEqual(loaded.lastHeal.map, newId, `${oldId} lastHeal remaps to ${newId}`);
    const dest = W.get(newId);
    const cell = W.cellAt(dest, loaded.x, loaded.y);
    assert(cell && cell.map === dest && !cell.cell.solid, `${oldId} -> ${newId} lands on valid walkable tile (${loaded.x},${loaded.y})`);
  }

  // Unknown map ID falls back cleanly to a walkable tile on PistonTown
  const badState = C.freshState();
  badState.map = 'NonExistentStation';
  badState.x = 99;
  badState.y = 99;
  badState.lastHeal = { map: 'GhostDepotRemoved', x: 1, y: 1 };
  const recovered = C.save.deserialize(C.save.serialize(badState));
  assert.strictEqual(recovered.map, 'PistonTown', 'unknown map falls back to PistonTown');
  const ptCell = W.cellAt(W.get('PistonTown'), recovered.x, recovered.y);
  assert(ptCell && ptCell.map === W.get('PistonTown') && !ptCell.cell.solid, 'fallback position on PistonTown is walkable');
  assert(W.maps[recovered.lastHeal.map], 'unknown lastHeal map falls back to a registered map');
}

// 8. End-to-end validation of all 11 special-area interactive errands: decline, retry, B-cancel, completion, save/load, idempotency, width <= 180px.
{
  function drainErrandDialogue(inst, captured) {
    const CI = inst.CD;
    const seen = new Set();
    let guard = 0;
    while ((CI.ow.locked > 0 || inst.top() !== CI.overworld.scene) && guard++ < 4000) {
      const top = inst.top();
      assert(!(top instanceof CI.ui.Choice), 'unexpected Choice menu while draining errand dialogue');
      const t = inst.topText();
      if (t && !seen.has(t)) {
        seen.add(t);
        captured.push(t);
      }
      inst.press('a', 3);
    }
    assert(CI.ow.locked === 0 && inst.top() === CI.overworld.scene, 'errand dialogue settled cleanly');
    return Array.from(seen);
  }

  function advanceErrandChoice(inst, captured) {
    const CI = inst.CD;
    const seen = new Set();
    let guard = 0;
    while (!(inst.top() instanceof CI.ui.Choice) && guard++ < 2000) {
      const t = inst.topText();
      if (t && !seen.has(t)) {
        seen.add(t);
        captured.push(t);
      }
      inst.press('a', 3);
    }
    assert(inst.top() instanceof CI.ui.Choice, 'reached errand Choice menu');
    return inst.top();
  }

  function resetSpecial(inst, mapId, x, y, dir) {
    const CI = inst.CD;
    while (CI.engine.top() && CI.engine.top() !== CI.overworld.scene) CI.engine.remove(CI.engine.top());
    CI.overworld.enterMap(mapId, x, y, dir || 'up', { quiet: true });
    if (CI.engine.top() !== CI.overworld.scene) CI.engine.push(CI.overworld.scene);
    inst.step(2);
  }

  const seenFlags = new Set();
  const errandDialogue = [];
  const errandChoiceLabels = [];

  for (let i = 0; i < SPECIAL_AREAS.length; i++) {
    const spec = SPECIAL_AREAS[i];
    assert(!seenFlags.has(spec.flag), 'unique special-area errand flag: ' + spec.flag);
    seenFlags.add(spec.flag);

    const store = new Map();
    const hErr = H.load({ seed: 800 + i, store });
    const CE = hErr.CD;
    const itemDef = CE.items.get(spec.item);
    assert(itemDef, `${spec.id} errand item ${spec.item} exists`);

    CE.newState();
    CE.state.flags.gotStarter = true;
    CE.state.party.push(CE.train.make(1, 35));
    resetSpecial(hErr, spec.id, spec.talkPos[0], spec.talkPos[1], spec.talkPos[2]);

    // Step 1 decline
    hErr.press('a', 3);
    const c1 = advanceErrandChoice(hErr, errandDialogue);
    for (const lbl of c1.items) errandChoiceLabels.push(lbl);
    hErr.press('down', 2);
    hErr.press('a', 3);
    drainErrandDialogue(hErr, errandDialogue);
    assert(!CE.state.flags[spec.flag], `${spec.id} step-1 decline leaves flag unset`);
    assert.strictEqual(CE.state.bag[spec.item] || 0, 0, `${spec.id} step-1 decline grants nothing`);

    // Step 2 retry
    hErr.press('a', 3);
    advanceErrandChoice(hErr, errandDialogue);
    hErr.press('a', 3);
    const c2 = advanceErrandChoice(hErr, errandDialogue);
    for (const lbl of c2.items) errandChoiceLabels.push(lbl);
    hErr.press('down', 2);
    hErr.press('a', 3);
    drainErrandDialogue(hErr, errandDialogue);
    assert(!CE.state.flags[spec.flag], `${spec.id} step-2 retry leaves flag unset`);
    assert.strictEqual(CE.state.bag[spec.item] || 0, 0, `${spec.id} step-2 retry grants nothing`);

    // B-cancel
    hErr.press('a', 3);
    advanceErrandChoice(hErr, errandDialogue);
    hErr.press('b', 4);
    drainErrandDialogue(hErr, errandDialogue);
    assert(!CE.state.flags[spec.flag], `${spec.id} B-cancel leaves flag unset`);

    // Complete errand
    hErr.press('a', 3);
    advanceErrandChoice(hErr, errandDialogue);
    hErr.press('a', 3);
    advanceErrandChoice(hErr, errandDialogue);
    hErr.press('a', 3);
    const completionLines = drainErrandDialogue(hErr, errandDialogue);
    assert.strictEqual(CE.state.flags[spec.flag], true, `${spec.id} errand sets ${spec.flag}`);
    assert.strictEqual(CE.state.bag[spec.item], spec.qty, `${spec.id} errand grants ${spec.qty} ${spec.item}`);
    assert(completionLines.some(l => l.includes(itemDef.name)), `${spec.id} reward text names ${itemDef.name}`);

    // Save/load persistence and idempotency
    assert.strictEqual(CE.save.save(1).ok, true, `${spec.id} errand save succeeds`);
    const hErr2 = H.load({ seed: 900 + i, store });
    const CE2 = hErr2.CD;
    assert.strictEqual(CE2.save.load(1).ok, true, `${spec.id} errand reload succeeds`);
    assert.strictEqual(CE2.state.flags[spec.flag], true, `${spec.flag} persists across save/load`);
    assert.strictEqual(CE2.state.bag[spec.item], spec.qty, `${spec.id} reward persists across save/load`);
    resetSpecial(hErr2, spec.id, spec.talkPos[0], spec.talkPos[1], spec.talkPos[2]);
    hErr2.press('a', 3);
    const repeatLines = drainErrandDialogue(hErr2, errandDialogue);
    assert(repeatLines.length >= 1, `${spec.id} post-completion talk produces dialogue`);
    assert.strictEqual(CE2.state.bag[spec.item], spec.qty, `${spec.id} repeat talk does not duplicate reward`);
  }

  for (const line of errandDialogue) {
    assert(ASCII.test(line), 'special errand dialogue is ASCII: ' + line);
    assert(!commercialRe.test(line), 'special errand dialogue uses original IP: ' + line);
  }
  for (const label of errandChoiceLabels) {
    assert(ASCII.test(label), 'special errand choice label is ASCII: ' + label);
    assert(!commercialRe.test(label), 'special errand choice label uses original IP: ' + label);
    assert(C.font.measure(label) <= 180, `special errand choice label "${label}" fits within 180px`);
  }

  // Defensive guard: makeSpecialErrandTalk with missing or malformed errand config must not throw
  assert.strictEqual(typeof C.story.makeSpecialErrandTalk, 'function', 'CD.story.makeSpecialErrandTalk is exposed');
  for (const badErrand of [undefined, null, {}, { flag: 'onlyFlag' }]) {
    const noopTalk = C.story.makeSpecialErrandTalk(badErrand);
    assert.strictEqual(typeof noopTalk, 'function', 'makeSpecialErrandTalk returns a generator for invalid input');
    const res = noopTalk().next();
    assert.strictEqual(res.done, true, 'invalid errand talk generator exits cleanly without throwing');
  }
}

console.log('special-areas.test: ok');
