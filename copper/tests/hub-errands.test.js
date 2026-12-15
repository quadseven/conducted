'use strict';
const assert = require('assert');
const H = require('./harness.js');

const ASCII = /^[\x20-\x7e\n]+$/;
const BANNED_IP = /pok[eé]mon|pok[eé]dex|pok[eé]ball|pikachu|ash ketchum|kanto|johto|hoenn|sinnoh|elite four|victory road|indigo plateau|gym badge/i;

function resetOverworld(h, mapId, x, y, dir) {
  const C = h.CD;
  while (C.engine.top() && C.engine.top() !== C.overworld.scene) {
    C.engine.remove(C.engine.top());
  }
  C.overworld.enterMap(mapId, x, y, dir || 'down', { quiet: true });
  if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
  h.step(2);
}

function reachable(W, map, sx, sy) {
  const c = W.compile(map);
  const seen = new Set([sx + ',' + sy]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const nx = x + dx, ny = y + dy, key = nx + ',' + ny;
      if (nx < 0 || ny < 0 || nx >= c.w || ny >= c.h || seen.has(key)) continue;
      if (c.cells[ny * c.w + nx].solid) continue;
      seen.add(key);
      queue.push([nx, ny]);
    }
  }
  return seen;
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

const HUB_SPECS = [
  {
    mapId: 'SteamspringMuseum',
    npcId: 'ssCurator',
    talkPos: [4, 6, 'up'],
    propPos: [2, 8, 'up'],
    flag: 'hubErrandSteamspringComplete',
    item: 'burnheal',
    qty: 2,
  },
  {
    mapId: 'DieselModShop',
    npcId: 'ddTuner',
    talkPos: [4, 5, 'up'],
    propPos: [2, 4, 'up'],
    flag: 'hubErrandDieselComplete',
    item: 'boilertonic',
    qty: 2,
    requiresParty: true,
  },
  {
    mapId: 'MaglevInstitute',
    npcId: 'mhScientist',
    talkPos: [4, 6, 'up'],
    propPos: [2, 4, 'up'],
    flag: 'hubErrandMaglevComplete',
    item: 'thunderstone',
    qty: 1,
  },
  {
    mapId: 'GhostSanctuary',
    npcId: 'ggKeeper',
    talkPos: [4, 6, 'up'],
    propPos: [2, 4, 'up'],
    flag: 'hubErrandGhostComplete',
    item: 'fullheal',
    qty: 2,
  },
  {
    mapId: 'NuclearLab',
    npcId: 'nsScientist',
    talkPos: [4, 6, 'up'],
    propPos: [5, 4, 'up'],
    flag: 'hubErrandNuclearComplete',
    item: 'steamelixir',
    qty: 1,
  },
  {
    mapId: 'SummitStation',
    npcId: 'mtMonk',
    talkPos: [4, 6, 'up'],
    propPos: [2, 4, 'up'],
    flag: 'hubErrandSummitComplete',
    item: 'maxjumpstart',
    qty: 1,
  },
];

const allDialogue = [];
const allChoiceLabels = [];

// 1. State version, item registry contract, NPC walkability/reachability/non-overlap, and room props
{
  const h = H.load({ seed: 501 });
  const C = h.CD;
  const W = C.world;

  assert.strictEqual(C.STATE_VERSION, 2, 'CD.STATE_VERSION remains 2');
  assert.strictEqual(HUB_SPECS.length, 6, 'all 6 town story hubs are covered');

  const flags = new Set();
  for (const spec of HUB_SPECS) {
    assert(!flags.has(spec.flag), 'unique completion flag: ' + spec.flag);
    flags.add(spec.flag);

    const itemDef = C.items.get(spec.item);
    assert(itemDef, `${spec.mapId} reward item ${spec.item} exists in CD.items`);
    assert(Number.isInteger(spec.qty) && spec.qty > 0, `${spec.mapId} reward qty is positive integer`);

    const m = W.get(spec.mapId);
    assert(m && m.indoor, `${spec.mapId} exists as an indoor hub map`);
    assert(Array.isArray(m.warps) && m.warps.length > 0, `${spec.mapId} has an exit warp`);
    const entry = m.warps[0];
    const reach = reachable(W, m, entry.x, entry.y);

    const npcs = m.npcs || [];
    assert(npcs.length >= 2, `${spec.mapId} preserves its hub NPCs`);
    const targetNpc = npcs.find(n => n.id === spec.npcId);
    assert(targetNpc, `${spec.mapId} contains errand NPC ${spec.npcId}`);
    assert.strictEqual(typeof targetNpc.talk, 'function', `${spec.npcId} has an interactive talk script`);

    // Check every NPC in the hub for walkability, reachability, and zero overlap
    for (const npc of npcs) {
      const cellInfo = W.cellAt(m, npc.x, npc.y);
      assert(cellInfo && !cellInfo.cell.solid, `${spec.mapId}:${npc.id} stands on a walkable tile`);
      assert(!cellInfo.cell.door && !cellInfo.cell.exit, `${spec.mapId}:${npc.id} is not on a door or exit mat`);
      assert(reach.has(npc.x + ',' + npc.y), `${spec.mapId}:${npc.id} is reachable from the entrance`);

      for (const w of m.warps || []) {
        assert(!(w.x === npc.x && w.y === npc.y), `${spec.mapId}:${npc.id} does not overlap warp`);
      }
      for (const s of m.signs || []) {
        assert(!(s.x === npc.x && s.y === npc.y), `${spec.mapId}:${npc.id} does not overlap sign`);
      }
      for (const tr of m.triggers || []) {
        assert(!(tr.x === npc.x && tr.y === npc.y), `${spec.mapId}:${npc.id} does not overlap trigger`);
      }
      for (const other of npcs) {
        if (other === npc) continue;
        assert(!(other.x === npc.x && other.y === npc.y), `${spec.mapId}:${npc.id} does not overlap ${other.id}`);
      }
    }

    // Verify player talk spot and prop inspection spot are reachable
    assert(reach.has(spec.talkPos[0] + ',' + spec.talkPos[1]), `${spec.mapId} talk spot is reachable`);
    assert(reach.has(spec.propPos[0] + ',' + spec.propPos[1]), `${spec.mapId} prop spot is reachable`);

    // Verify existing room prop still responds cleanly
    C.newState();
    C.state.flags.gotStarter = true;
    resetOverworld(h, spec.mapId, spec.propPos[0], spec.propPos[1], spec.propPos[2]);
    h.press('a', 4);
    assert(h.until(() => h.top() instanceof C.ui.TextBox, 300), `${spec.mapId} room prop still opens dialogue`);
    drainDialogue(h, allDialogue);
  }
}

// 2. End-to-end tests for all 6 hub errands: prerequisites, decline/retry/cancel, completion, save/load, idempotency
for (let idx = 0; idx < HUB_SPECS.length; idx++) {
  const spec = HUB_SPECS[idx];
  const store = new Map();
  const h = H.load({ seed: 510 + idx, store });
  const C = h.CD;
  const itemDef = C.items.get(spec.item);

  C.newState();
  C.state.flags.gotStarter = true;
  resetOverworld(h, spec.mapId, spec.talkPos[0], spec.talkPos[1], spec.talkPos[2]);

  // 2a. Prerequisite guard (DieselModShop requires at least one train in party)
  if (spec.requiresParty) {
    assert.strictEqual(C.state.party.length, 0, `${spec.mapId} prerequisite check starts with empty party`);
    h.press('a', 3);
    drainDialogue(h, allDialogue);
    assert(!C.state.flags[spec.flag], `${spec.mapId} does not complete when prerequisite is unmet`);
    assert.strictEqual(C.state.bag[spec.item] || 0, 0, `${spec.mapId} grants no item when prerequisite is unmet`);
  }

  // Provide a party train for normal gameplay
  C.state.party.push(C.train.make(1, 25));

  // 2b. Step 1 decline leaves flag unset and grants nothing
  h.press('a', 3);
  const c1 = advanceToChoice(h, allDialogue);
  for (const lbl of c1.items) allChoiceLabels.push(lbl);
  h.press('down', 2);
  h.press('a', 3);
  drainDialogue(h, allDialogue);
  assert(!C.state.flags[spec.flag], `${spec.mapId} step-1 decline does not set ${spec.flag}`);
  assert.strictEqual(C.state.bag[spec.item] || 0, 0, `${spec.mapId} step-1 decline grants no reward`);

  // 2c. Step 1 accept -> Step 2 retry/decline leaves flag unset and grants nothing
  h.press('a', 3);
  advanceToChoice(h, allDialogue);
  h.press('a', 3); // accept step 1
  const c2 = advanceToChoice(h, allDialogue);
  for (const lbl of c2.items) allChoiceLabels.push(lbl);
  h.press('down', 2); // decline/retry step 2
  h.press('a', 3);
  drainDialogue(h, allDialogue);
  assert(!C.state.flags[spec.flag], `${spec.mapId} step-2 retry does not set ${spec.flag}`);
  assert.strictEqual(C.state.bag[spec.item] || 0, 0, `${spec.mapId} step-2 retry grants no reward`);

  // 2d. Cancelling Choice with B exits cleanly without setting flag or granting reward
  h.press('a', 3);
  advanceToChoice(h, allDialogue);
  h.press('b', 4);
  drainDialogue(h, allDialogue);
  assert(!C.state.flags[spec.flag], `${spec.mapId} B-cancel does not set ${spec.flag}`);
  assert.strictEqual(C.state.bag[spec.item] || 0, 0, `${spec.mapId} B-cancel grants no reward`);

  // 2e. Complete errand: Step 1 accept -> Step 2 confirm
  h.press('a', 3);
  advanceToChoice(h, allDialogue);
  h.press('a', 3);
  advanceToChoice(h, allDialogue);
  h.press('a', 3);
  const completionLines = drainDialogue(h, allDialogue);

  assert.strictEqual(C.state.flags[spec.flag], true, `${spec.mapId} completion sets ${spec.flag}`);
  assert.strictEqual(C.state.bag[spec.item], spec.qty, `${spec.mapId} grants ${spec.qty} ${spec.item}`);
  assert(
    completionLines.some(line => line.includes(itemDef.name)),
    `${spec.mapId} reward text names ${itemDef.name}`
  );

  // 2f. Save/load persistence across a fresh harness instance (STATE_VERSION === 2)
  assert.strictEqual(C.STATE_VERSION, 2, `${spec.mapId} preserves STATE_VERSION 2`);
  assert.strictEqual(C.save.save(1).ok, true, `${spec.mapId} save succeeds`);

  const h2 = H.load({ seed: 610 + idx, store });
  const C2 = h2.CD;
  assert.strictEqual(C2.STATE_VERSION, 2, `${spec.mapId} reload preserves STATE_VERSION 2`);
  assert.strictEqual(C2.save.load(1).ok, true, `${spec.mapId} load succeeds`);
  assert.strictEqual(C2.state.flags[spec.flag], true, `${spec.flag} persists across save/load`);
  assert.strictEqual(C2.state.bag[spec.item], spec.qty, `${spec.mapId} reward persists across save/load`);

  // 2g. Idempotent repeat talk after reload: no choices, no duplicate reward
  resetOverworld(h2, spec.mapId, spec.talkPos[0], spec.talkPos[1], spec.talkPos[2]);
  h2.press('a', 3);
  const postLines = drainDialogue(h2, allDialogue);
  assert(postLines.length >= 1, `${spec.mapId} post-completion talk produces dialogue`);
  assert.strictEqual(C2.state.bag[spec.item], spec.qty, `${spec.mapId} repeat talk does not duplicate reward`);
}

// 3. Resilience when CD.state.flags and CD.state.bag start undefined
{
  const h = H.load({ seed: 700 });
  const C = h.CD;
  const spec = HUB_SPECS[0];
  C.newState();
  resetOverworld(h, spec.mapId, spec.talkPos[0], spec.talkPos[1], spec.talkPos[2]);
  C.state.flags = undefined;
  C.state.bag = undefined;
  h.press('a', 3);
  advanceToChoice(h, allDialogue);
  h.press('a', 3);
  advanceToChoice(h, allDialogue);
  h.press('a', 3);
  drainDialogue(h, allDialogue);
  assert.strictEqual(C.state.flags[spec.flag], true, 'errand initializes missing flags object');
  assert.strictEqual(C.state.bag[spec.item], spec.qty, 'errand initializes missing bag object');
}

// 4. ASCII-only dialogue, zero banned commercial IP, and 240x160 choice label width checks
{
  const h = H.load({ seed: 701 });
  const C = h.CD;
  assert(allDialogue.length >= 24, 'captured dialogue lines across all 6 hub errands');
  assert(allChoiceLabels.length >= 24, 'captured choice labels across all 6 hub errands');

  for (const line of allDialogue) {
    assert(ASCII.test(line), 'dialogue line is ASCII-only: ' + line);
    assert(!BANNED_IP.test(line), 'dialogue line uses original railway IP: ' + line);
  }
  for (const label of allChoiceLabels) {
    assert(ASCII.test(label), 'choice label is ASCII-only: ' + label);
    assert(!BANNED_IP.test(label), 'choice label uses original railway IP: ' + label);
    assert(C.font.measure(label) <= 180, `choice label "${label}" fits within 240px canvas`);
  }
}

console.log('hub-errands.test: ok');
