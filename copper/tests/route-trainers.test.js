'use strict';
const assert = require('node:assert/strict');
const H = require('./harness.js');

const h = H.load({ seed: 42 });
const C = h.CD;
const W = C.world;

const ROUTES = ['Route2', 'Route3', 'Route4', 'Route5', 'Route6', 'Route7', 'Route8'];

// 1. Validate trainer presence, uniqueness, sprites, species, levels, dialogue, and wiring.
const seenNpcIds = new Set();
const seenTrainerIds = new Set();
let prevMaxLevel = 0;

for (const routeId of ROUTES) {
  const map = W.get(routeId);
  assert(map, routeId + ' exists in world');
  const size = W.size(map);
  const trainers = (map.npcs || []).filter(n => n.trainer);
  assert(trainers.length >= 2, routeId + ' has at least 2 route trainers');

  let routeMinLevel = Infinity;
  let routeMaxLevel = 0;

  for (const npc of trainers) {
    assert(npc.id && typeof npc.id === 'string', routeId + ' trainer has string npc.id');
    assert(!seenNpcIds.has(npc.id), 'npc.id ' + npc.id + ' is unique');
    seenNpcIds.add(npc.id);

    const tr = npc.trainer;
    assert(tr.id && typeof tr.id === 'string', npc.id + ' has string trainer.id');
    assert(!seenTrainerIds.has(tr.id), 'trainer.id ' + tr.id + ' is unique');
    seenTrainerIds.add(tr.id);

    assert(C.chars.CAST[npc.sprite], npc.id + ' uses valid sprite ' + npc.sprite);
    assert(typeof npc.talk === 'function', npc.id + ' is wired by CD.encounters.wireTrainers()');
    assert(tr.cls && typeof tr.cls === 'string', npc.id + ' has a trainer class');
    assert(tr.name && typeof tr.name === 'string', npc.id + ' has a trainer name');
    assert(tr.intro && typeof tr.intro === 'string', npc.id + ' has intro dialogue');
    assert(tr.defeat && typeof tr.defeat === 'string', npc.id + ' has defeat dialogue');
    assert(tr.post && typeof tr.post === 'string', npc.id + ' has post-battle dialogue');
    assert(Number.isInteger(tr.prize) && tr.prize > 0, npc.id + ' has positive integer prize');

    assert(Array.isArray(tr.party) && tr.party.length > 0, npc.id + ' has a non-empty party');
    for (const [speciesId, level] of tr.party) {
      assert(C.species.get(speciesId), npc.id + ' uses valid species ID ' + speciesId);
      assert(Number.isInteger(level) && level > 0 && level <= 100, npc.id + ' uses valid positive level ' + level);
      routeMinLevel = Math.min(routeMinLevel, level);
      routeMaxLevel = Math.max(routeMaxLevel, level);
    }

    // 2. Verify walkable, non-solid tile, off the main path and edge transitions, with clear sightline.
    assert(npc.x >= 0 && npc.x < size.w && npc.y > 0 && npc.y < size.h - 1, npc.id + ' is in bounds and off edge transitions');
    const standing = W.cellAt(map, npc.x, npc.y);
    assert(standing && standing.cell && !standing.cell.solid, npc.id + ' stands on a walkable non-solid tile');
    assert.notEqual(standing.cell.g, 'path', npc.id + ' does not stand on the main == rail-side corridor');

    const sight = tr.sight || 4;
    const delta = W.DV[npc.dir];
    assert(delta, npc.id + ' has valid facing direction ' + npc.dir);
    for (let step = 1; step <= sight; step++) {
      const sx = npc.x + delta[0] * step;
      const sy = npc.y + delta[1] * step;
      const cell = W.cellAt(map, sx, sy);
      assert(cell && cell.cell && !cell.cell.solid, npc.id + ' has unobstructed sightline at step ' + step);
      const blocker = trainers.find(other => other !== npc && other.x === sx && other.y === sy);
      assert(!blocker, npc.id + ' sightline is not blocked by another trainer');
    }
  }

  assert(routeMaxLevel > prevMaxLevel, routeId + ' scales party levels progressively above previous route');
  prevMaxLevel = routeMaxLevel;

  // 3. Verify trainers do not block edge-to-edge route traversal (south exit to north exit).
  const occupied = new Set(trainers.map(n => n.x + ',' + n.y));
  const southX = map.rows[size.h - 1].indexOf('=');
  const northX = map.rows[0].indexOf('=');
  assert(southX >= 0 && northX >= 0, routeId + ' has north and south corridor exits');

  const queue = [[southX, size.h - 1]];
  const visited = new Set([southX + ',' + (size.h - 1)]);
  for (let i = 0; i < queue.length; i++) {
    const [cx, cy] = queue[i];
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= size.w || ny < 0 || ny >= size.h) continue;
      const key = nx + ',' + ny;
      if (visited.has(key) || occupied.has(key)) continue;
      const cell = W.cellAt(map, nx, ny);
      if (!cell || cell.map !== map || cell.cell.solid) continue;
      visited.add(key);
      queue.push([nx, ny]);
    }
  }
  assert(visited.has(northX + ',0'), routeId + ' remains traversable from south exit to north exit with trainers placed');
}

// 4. Verify CoalHarbor -> SteamspringVillage corridor remains reachable even treating route trainers as solid.
{
  const startMap = W.get('CoalHarbor');
  const start = [startMap, 11, W.size(startMap).h - 1];
  const queue = [start];
  const visited = new Set([start[0].id + ':' + start[1] + ',' + start[2]]);
  for (let i = 0; i < queue.length; i++) {
    const [m, cx, cy] = queue[i];
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const cell = W.cellAt(m, cx + dx, cy + dy);
      if (!cell || cell.cell.solid) continue;
      const blockedByTrainer = (cell.map.npcs || []).some(n => n.trainer && n.x === cell.x && n.y === cell.y);
      if (blockedByTrainer) continue;
      const key = cell.map.id + ':' + cell.x + ',' + cell.y;
      if (!visited.has(key)) {
        visited.add(key);
        queue.push([cell.map, cell.x, cell.y]);
      }
    }
  }
  assert(visited.has('SteamspringVillage:9,9'), 'Coal Harbor to Steamspring Village corridor remains reachable with route trainers');
}

// 5. Trigger and win a real route trainer battle and verify trainer defeat state and prize payout.
C.newState();
C.state.party.push(C.train.make(9, 45));
C.overworld.enterMap('Route2', 8, 14, 'left', { quiet: true });
C.engine.push(C.overworld.scene);
h.step(2);

const npc = C.ow.npcs.find(n => n.id === 'r2deckhand');
assert(npc && npc.trainer, 'r2deckhand spawns on Route2');
assert(!C.state.trainers[npc.trainer.id], 'r2deckhand starts undefeated');

const moneyBefore = C.state.money;
const topLevel = Math.max(...npc.trainer.party.map(p => p[1]));
const expectedPrize = npc.trainer.prize * topLevel;

C.overworld.interact();
let frames = 0;
while (C.ow.locked && frames < 25000) {
  if (frames % 5 === 0) h.press('a', 1); else h.step(1);
  frames++;
}

assert(!C.ow.locked, 'Route2 trainer battle completes cleanly');
assert(C.state.trainers[npc.trainer.id], 'r2deckhand is marked defeated in state');
assert.equal(C.state.money - moneyBefore, expectedPrize, 'r2deckhand awards expected prize money');

// Talking again after defeat should deliver post-battle dialogue without starting another battle.
const moneyAfter = C.state.money;
C.overworld.interact();
assert(h.settle(2000), 'post-battle dialogue settles cleanly');
assert.equal(C.state.money, moneyAfter, 'defeated trainer does not re-trigger battle or prize');

console.log('route-trainers.test: ok');
