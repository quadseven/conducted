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
  { id: 'VoltageValley', kind: 'edge', parent: 'Route3', side: 'east', entry: [0, 8] },
  { id: 'WhistlestopForest', kind: 'edge', parent: 'Route4', side: 'west', entry: [19, 8] },
  { id: 'HotSprings', kind: 'edge', parent: 'SteamspringVillage', side: 'west', entry: [19, 9] },
  { id: 'IronMountainRange', kind: 'edge', parent: 'Route5', side: 'east', entry: [0, 8] },
  { id: 'OrbitalRailport', kind: 'warp', parent: 'MaglevHeights', entry: [9, 16] },
  { id: 'SignalSpire', kind: 'warp', parent: 'GhostRailGraveyard', entry: [9, 16] },
  { id: 'SunsetDesert', kind: 'edge', parent: 'Route7', side: 'east', entry: [0, 8] },
  { id: 'TurbinePowerhouse', kind: 'warp', parent: 'NuclearStation', entry: [9, 16] },
  { id: 'RadioactiveCaves', kind: 'warp', parent: 'NuclearStation', entry: [9, 16] },
  { id: 'FrozenTundra', kind: 'edge', parent: 'Route8', side: 'west', entry: [19, 8] },
  { id: 'SummitSwitchbacks', kind: 'warp', parent: 'MonorailMountaintop', entry: [9, 16] },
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

// 1. Every special area has a distinct layout, reachable NPCs/trainers, wild grass, and clean links.
const seenLayouts = new Set();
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

  // Non-empty NPC and trainer content, all standing on reachable walkable cells
  const npcs = m.npcs || [];
  const trainers = npcs.filter(n => n.trainer);
  assert(npcs.length >= 2, `${spec.id} has at least 2 NPCs (guide/healer + trainer)`);
  assert(trainers.length >= 1, `${spec.id} has at least 1 trainer`);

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

console.log('special-areas.test: ok');
