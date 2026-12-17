// Overworld life pack for all seven post-CoalHarbor Copper towns:
// street characters, progression-matched pickups, and outdoor street errands.
'use strict';
const assert = require('node:assert/strict');
const H = require('./harness.js');

const ASCII = /^[\x20-\x7e\n]+$/;
const BANNED_IP = /pok[eé]mon|pok[eé]dex|pok[eé]ball|pikachu|ash ketchum|kanto|johto|hoenn|sinnoh|elite four|victory road|indigo plateau|gym badge|mystery tower|weather institute/i;

const TOWN_SPECS = [
  {
    id: 'VoltageCity',
    errandNpc: 'vcLineman',
    talkPos: [15, 9, 'right'],
    flag: 'townErrandVoltageComplete',
    item: 'greatball',
    qty: 2,
    pickupPos: [2, 2, 'up'],
    pickupKey: 'VoltageCity:2:1',
    pickupItem: 'parlyzheal',
    pickupQty: 2,
  },
  {
    id: 'SteamspringVillage',
    errandNpc: 'ssStoker',
    talkPos: [9, 13, 'left'],
    flag: 'townErrandSteamspringComplete',
    item: 'boilercore',
    qty: 1,
    pickupPos: [2, 2, 'up'],
    pickupKey: 'SteamspringVillage:2:1',
    pickupItem: 'burnheal',
    pickupQty: 2,
  },
  {
    id: 'DieselDen',
    errandNpc: 'ddMechanic',
    talkPos: [15, 9, 'right'],
    flag: 'townErrandDieselComplete',
    item: 'turbocell',
    qty: 1,
    pickupPos: [2, 2, 'up'],
    pickupKey: 'DieselDen:2:1',
    pickupItem: 'torqueboost',
    pickupQty: 2,
  },
  {
    id: 'MaglevHeights',
    errandNpc: 'mhEngineer',
    talkPos: [15, 9, 'right'],
    flag: 'townErrandMaglevComplete',
    item: 'fluxmagnet',
    qty: 1,
    pickupPos: [16, 1, 'right'],
    pickupKey: 'MaglevHeights:17:1',
    pickupItem: 'turbovalve',
    pickupQty: 1,
  },
  {
    id: 'GhostRailGraveyard',
    errandNpc: 'ggLampkeeper',
    talkPos: [15, 9, 'right'],
    flag: 'townErrandGhostComplete',
    item: 'revive',
    qty: 2,
    pickupPos: [16, 1, 'right'],
    pickupKey: 'GhostRailGraveyard:17:1',
    pickupItem: 'fullheal',
    pickupQty: 2,
  },
  {
    id: 'NuclearStation',
    errandNpc: 'nsInspector',
    talkPos: [9, 13, 'left'],
    flag: 'townErrandNuclearComplete',
    item: 'fulloverhaul',
    qty: 1,
    pickupPos: [16, 1, 'right'],
    pickupKey: 'NuclearStation:17:1',
    pickupItem: 'steamelixir',
    pickupQty: 1,
  },
  {
    id: 'MonorailMountaintop',
    errandNpc: 'mtBeamwright',
    talkPos: [15, 9, 'right'],
    flag: 'townErrandSummitComplete',
    item: 'beamprism',
    qty: 1,
    pickupPos: [16, 1, 'right'],
    pickupKey: 'MonorailMountaintop:17:1',
    pickupItem: 'maxjumpstart',
    pickupQty: 1,
  },
];

function reachable(W, map, sx, sy, blocked) {
  const c = W.compile(map);
  const seen = new Set([sx + ',' + sy]);
  const q = [[sx, sy]];
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const nx = x + dx, ny = y + dy, key = nx + ',' + ny;
      if (nx < 0 || ny < 0 || nx >= c.w || ny >= c.h || seen.has(key)) continue;
      if (blocked && blocked.has(key)) continue;
      if (c.cells[ny * c.w + nx].solid) continue;
      seen.add(key);
      q.push([nx, ny]);
    }
  }
  return seen;
}

function resetOverworld(h, mapId, x, y, dir) {
  const C = h.CD;
  while (C.engine.top() && C.engine.top() !== C.overworld.scene) C.engine.remove(C.engine.top());
  C.overworld.enterMap(mapId, x, y, dir || 'down', { quiet: true });
  if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
  h.step(2);
}

function drainDialogue(h, captured) {
  const C = h.CD;
  const seen = new Set();
  let guard = 0;
  while ((C.ow.locked > 0 || h.top() !== C.overworld.scene) && guard++ < 4000) {
    const top = h.top();
    assert(!(top instanceof C.ui.Choice), 'unexpected Choice menu while draining dialogue');
    const t = h.topText();
    if (t && !seen.has(t)) {
      seen.add(t);
      captured.push(t);
    }
    h.press('a', 3);
  }
  assert(C.ow.locked === 0 && h.top() === C.overworld.scene, 'dialogue settled cleanly');
  return Array.from(seen);
}

function advanceToChoice(h, captured) {
  const C = h.CD;
  const seen = new Set();
  let guard = 0;
  while (!(h.top() instanceof C.ui.Choice) && guard++ < 2000) {
    const t = h.topText();
    if (t && !seen.has(t)) {
      seen.add(t);
      captured.push(t);
    }
    h.press('a', 3);
  }
  assert(h.top() instanceof C.ui.Choice, 'reached Choice menu');
  return h.top();
}

// 1. Map structure, walkability, reachability, unique IDs, sprites, items, and clear door/warp/gate tiles.
{
  const h = H.load({ seed: 601 });
  const C = h.CD;
  const W = C.world;

  assert.strictEqual(C.STATE_VERSION, 2, 'CD.STATE_VERSION remains 2');
  const seenNpcIds = new Set();
  const seenFlags = new Set();

  for (const spec of TOWN_SPECS) {
    assert(!seenFlags.has(spec.flag), 'unique errand flag: ' + spec.flag);
    seenFlags.add(spec.flag);

    const m = W.get(spec.id);
    assert(m && !m.indoor, `${spec.id} is an outdoor town map`);

    const npcs = m.npcs || [];
    const pickups = m.pickups || [];
    assert(npcs.length >= 3, `${spec.id} has at least 3 overworld characters`);
    assert(pickups.length >= 1, `${spec.id} has at least 1 overworld pickup`);

    const warpTiles = new Set();
    const doorApproachTiles = new Set();
    for (const w of m.warps || []) {
      warpTiles.add(w.x + ',' + w.y);
      doorApproachTiles.add(w.x + ',' + (w.y + 1));
    }
    const signTiles = new Set((m.signs || []).map(s => s.x + ',' + s.y));
    const triggerTiles = new Set((m.triggers || []).map(t => t.x + ',' + t.y));
    if (spec.id === 'MonorailMountaintop') {
      for (const coord of ['9,0', '10,0', '9,1', '10,1']) triggerTiles.add(coord);
    }

    const occupied = new Set();
    const reachOpen = reachable(W, m, 9, 17);
    assert(reachOpen.has('9,0'), `${spec.id} is traversable south-to-north`);

    // Check every NPC
    for (const n of npcs) {
      assert(!seenNpcIds.has(n.id), `unique NPC id: ${n.id}`);
      seenNpcIds.add(n.id);
      assert(C.chars.CAST[n.sprite], `${spec.id}:${n.id} uses valid sprite ${n.sprite}`);
      const key = n.x + ',' + n.y;
      assert(!occupied.has(key), `${spec.id}:${n.id} does not overlap another entity at ${key}`);
      occupied.add(key);

      const cellInfo = W.cellAt(m, n.x, n.y);
      assert(cellInfo && cellInfo.map === m && !cellInfo.cell.solid, `${spec.id}:${n.id} stands on walkable cell`);
      assert(!cellInfo.cell.door && !cellInfo.cell.exit, `${spec.id}:${n.id} does not stand on a door`);
      assert(!warpTiles.has(key), `${spec.id}:${n.id} does not overlap a warp`);
      assert(!doorApproachTiles.has(key), `${spec.id}:${n.id} does not block a door/warp landing tile`);
      assert(!signTiles.has(key), `${spec.id}:${n.id} does not overlap a signpost`);
      assert(!triggerTiles.has(key), `${spec.id}:${n.id} does not overlap a gate trigger`);
      assert(reachOpen.has(key), `${spec.id}:${n.id} is reachable from the south entrance`);
      assert(n.text || typeof n.talk === 'function', `${spec.id}:${n.id} is talkable`);
      if (n.text) {
        assert(ASCII.test(n.text), `${spec.id}:${n.id} dialogue is ASCII`);
        assert(!BANNED_IP.test(n.text), `${spec.id}:${n.id} dialogue uses original IP`);
      }
    }

    const errandNpc = npcs.find(n => n.id === spec.errandNpc);
    assert(errandNpc && typeof errandNpc.talk === 'function', `${spec.id} has interactive errand NPC ${spec.errandNpc}`);
    assert(reachOpen.has(spec.talkPos[0] + ',' + spec.talkPos[1]), `${spec.id} errand talk spot is reachable`);

    // Check every pickup
    const pickupTiles = new Set();
    for (const pk of pickups) {
      const key = pk.x + ',' + pk.y;
      assert(!occupied.has(key), `${spec.id} pickup at ${key} does not overlap NPC or pickup`);
      occupied.add(key);
      pickupTiles.add(key);

      assert(C.items.get(pk.item), `${spec.id} pickup ${pk.item} exists in CD.items`);
      assert(Number.isInteger(pk.qty || 1) && (pk.qty || 1) > 0, `${spec.id} pickup qty is positive integer`);

      const cellInfo = W.cellAt(m, pk.x, pk.y);
      assert(cellInfo && cellInfo.map === m && !cellInfo.cell.solid, `${spec.id} pickup at ${key} is walkable`);
      assert(!cellInfo.cell.door && !cellInfo.cell.exit && !cellInfo.cell.ledge, `${spec.id} pickup at ${key} avoids door/ledge`);
      assert.notStrictEqual(cellInfo.cell.g, 'path', `${spec.id} pickup at ${key} stays off == path`);
      assert(!warpTiles.has(key), `${spec.id} pickup at ${key} does not overlap a warp`);
      assert(!doorApproachTiles.has(key), `${spec.id} pickup at ${key} does not block a door/warp landing tile`);
      assert(!signTiles.has(key), `${spec.id} pickup at ${key} does not overlap a signpost`);
      assert(!triggerTiles.has(key), `${spec.id} pickup at ${key} does not overlap a gate trigger`);
    }

    const reachWithSolid = reachable(W, m, 9, 17, new Set([...occupied]));
    assert(reachWithSolid.has('9,0'), `${spec.id} remains traversable south-to-north with NPCs and pickups placed`);
    for (const pk of pickups) {
      const adj = [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => reachWithSolid.has((pk.x + dx) + ',' + (pk.y + dy)));
      assert(adj, `${spec.id} pickup at ${pk.x},${pk.y} has a reachable interaction tile`);
    }
  }
}

// 2. End-to-end pickup collection and outdoor errand lifecycle across all seven towns.
{
  const capturedDialogue = [];
  const capturedChoices = [];

  for (let i = 0; i < TOWN_SPECS.length; i++) {
    const spec = TOWN_SPECS[i];
    const store = new Map();
    const h = H.load({ seed: 620 + i, store });
    const C = h.CD;
    const rewardDef = C.items.get(spec.item);
    assert(rewardDef, `${spec.id} errand reward ${spec.item} exists in CD.items`);

    C.newState();
    C.state.flags.gotStarter = true;
    C.state.party.push(C.train.make(1, 30));

    // 2a. Collect overworld pickup and verify one-time grant
    resetOverworld(h, spec.id, spec.pickupPos[0], spec.pickupPos[1], spec.pickupPos[2]);
    assert(!C.state.items[spec.pickupKey], `${spec.pickupKey} starts uncollected`);
    h.press('a', 6);
    assert(h.until(() => h.top() instanceof C.ui.TextBox, 300), `${spec.pickupKey} shows pickup dialogue`);
    drainDialogue(h, capturedDialogue);
    assert.strictEqual(C.state.items[spec.pickupKey], true, `${spec.pickupKey} recorded in CD.state.items`);
    assert.strictEqual(C.state.bag[spec.pickupItem], spec.pickupQty, `${spec.pickupKey} credits ${spec.pickupQty} ${spec.pickupItem}`);
    h.press('a', 4);
    assert.strictEqual(C.state.bag[spec.pickupItem], spec.pickupQty, `${spec.pickupKey} does not duplicate on repeat A`);

    // 2b. Outdoor errand: step-1 decline, step-2 retry, B-cancel, then completion
    resetOverworld(h, spec.id, spec.talkPos[0], spec.talkPos[1], spec.talkPos[2]);
    const bagBeforeErrand = C.state.bag[spec.item] || 0;

    // Step 1 decline
    h.press('a', 3);
    const c1 = advanceToChoice(h, capturedDialogue);
    for (const lbl of c1.items) capturedChoices.push(lbl);
    h.press('down', 2);
    h.press('a', 3);
    drainDialogue(h, capturedDialogue);
    assert(!C.state.flags[spec.flag], `${spec.id} step-1 decline leaves ${spec.flag} unset`);
    assert.strictEqual(C.state.bag[spec.item] || 0, bagBeforeErrand, `${spec.id} step-1 decline grants nothing`);

    // Step 2 retry
    h.press('a', 3);
    advanceToChoice(h, capturedDialogue);
    h.press('a', 3);
    const c2 = advanceToChoice(h, capturedDialogue);
    for (const lbl of c2.items) capturedChoices.push(lbl);
    h.press('down', 2);
    h.press('a', 3);
    drainDialogue(h, capturedDialogue);
    assert(!C.state.flags[spec.flag], `${spec.id} step-2 retry leaves ${spec.flag} unset`);
    assert.strictEqual(C.state.bag[spec.item] || 0, bagBeforeErrand, `${spec.id} step-2 retry grants nothing`);

    // B-cancel
    h.press('a', 3);
    advanceToChoice(h, capturedDialogue);
    h.press('b', 4);
    drainDialogue(h, capturedDialogue);
    assert(!C.state.flags[spec.flag], `${spec.id} B-cancel leaves ${spec.flag} unset`);
    assert.strictEqual(C.state.bag[spec.item] || 0, bagBeforeErrand, `${spec.id} B-cancel grants nothing`);

    // Complete errand
    h.press('a', 3);
    advanceToChoice(h, capturedDialogue);
    h.press('a', 3);
    advanceToChoice(h, capturedDialogue);
    h.press('a', 3);
    const completionLines = drainDialogue(h, capturedDialogue);
    assert.strictEqual(C.state.flags[spec.flag], true, `${spec.id} sets ${spec.flag}`);
    assert.strictEqual(C.state.bag[spec.item], bagBeforeErrand + spec.qty, `${spec.id} grants ${spec.qty} ${spec.item}`);
    assert(completionLines.some(l => l.includes(rewardDef.name)), `${spec.id} reward text names ${rewardDef.name}`);

    // 2c. Save/load persistence and post-completion idempotency
    assert.strictEqual(C.save.save(1).ok, true, `${spec.id} save succeeds`);
    const h2 = H.load({ seed: 720 + i, store });
    const C2 = h2.CD;
    assert.strictEqual(C2.save.load(1).ok, true, `${spec.id} reload succeeds`);
    assert.strictEqual(C2.state.items[spec.pickupKey], true, `${spec.pickupKey} persists across save/load`);
    assert.strictEqual(C2.state.flags[spec.flag], true, `${spec.flag} persists across save/load`);
    assert.strictEqual(C2.state.bag[spec.item], bagBeforeErrand + spec.qty, `${spec.id} errand reward persists`);

    resetOverworld(h2, spec.id, spec.talkPos[0], spec.talkPos[1], spec.talkPos[2]);
    h2.press('a', 3);
    const repeatLines = drainDialogue(h2, capturedDialogue);
    assert(repeatLines.length >= 1, `${spec.id} post-completion talk produces dialogue`);
    assert.strictEqual(C2.state.bag[spec.item], bagBeforeErrand + spec.qty, `${spec.id} repeat talk does not duplicate reward`);
  }

  // 3. ASCII, original-IP, and 180-pixel choice width checks across all captured dialogue
  const hFont = H.load({ seed: 799 });
  for (const line of capturedDialogue) {
    assert(ASCII.test(line), 'town errand dialogue is ASCII: ' + line);
    assert(!BANNED_IP.test(line), 'town errand dialogue uses original IP: ' + line);
  }
  for (const label of capturedChoices) {
    assert(ASCII.test(label), 'town errand choice is ASCII: ' + label);
    assert(!BANNED_IP.test(label), 'town errand choice uses original IP: ' + label);
    assert(hFont.CD.font.measure(label) <= 180, `choice "${label}" fits within 180px`);
  }
}

console.log('town-overworld-life.test: ok');
