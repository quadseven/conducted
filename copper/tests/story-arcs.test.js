'use strict';
const assert = require('assert');
const H = require('./harness.js');

const ASCII = /^[\x20-\x7e\n]+$/;
const BANNED_IP = /pok[eé]mon|pok[eé]dex|pok[eé]ball|pikachu|ash ketchum|kanto|johto|hoenn|sinnoh|elite four|victory road|indigo plateau|gym badge/i;
const ACT3_BADGES = ['harbor', 'voltage', 'boiler', 'piston', 'levitation', 'specter'];
const SEVEN_BADGES = ['harbor', 'voltage', 'boiler', 'piston', 'levitation', 'specter', 'fusion'];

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

function captureTalk(h, captured) {
  const C = h.CD;
  const seen = new Set();
  h.press('a', 3);
  let guard = 0;
  while ((C.ow.locked > 0 || h.top() !== C.overworld.scene) && guard++ < 4000) {
    const t = h.topText();
    if (t && !seen.has(t)) {
      seen.add(t);
      captured.push(t);
    }
    h.press('a', 3);
  }
  assert(C.ow.locked === 0 && h.top() === C.overworld.scene, 'dialogue interaction settled cleanly');
}

function finalEvolutionId(C, baseId) {
  let id = baseId;
  const seen = new Set();
  while (!seen.has(id)) {
    seen.add(id);
    const sp = C.species.get(id);
    assert(sp, `species ${id} exists in CD.species`);
    const next = sp.evo && sp.evo.into;
    if (typeof next !== 'number') break;
    id = next;
  }
  return id;
}

function assertValidScalingParty(C, enemy, expectedCount, label) {
  assert.strictEqual(enemy.length, expectedCount, `${label} has ${expectedCount} trains`);
  for (let i = 0; i < enemy.length; i++) {
    assert(C.species.get(enemy[i].id), `${label} slot ${i} species ${enemy[i].id} exists in CD.species`);
    if (i > 0) {
      assert(enemy[i].level >= enemy[i - 1].level, `${label} levels are non-decreasing`);
    }
  }
}

const allDialogue = [];
let coalHarborMaxLevel = 0;

// 1. State version & map placement / collision checks
{
  const h = H.load({ seed: 401 });
  const C = h.CD;
  const W = C.world;
  assert.strictEqual(C.STATE_VERSION, 2, 'CD.STATE_VERSION remains 2');

  const placements = [
    { mapId: 'CoalHarbor', id: 'rivalCoalHarbor', start: [11, 22] },
    { mapId: 'MonorailMountaintop', id: 'rivalSummit', start: [9, 15] },
    { mapId: 'NuclearLab', id: 'bossGreaseAct3', start: [5, 9] },
    { mapId: 'NuclearLab', id: 'ashAct3', start: [5, 9] },
  ];

  for (const spec of placements) {
    const m = W.get(spec.mapId);
    const npcs = m.npcs || [];
    const npc = npcs.find(n => n.id === spec.id);
    assert(npc, `${spec.mapId} contains NPC ${spec.id}`);
    const cellInfo = W.cellAt(m, npc.x, npc.y);
    assert(cellInfo && !cellInfo.cell.solid, `${spec.id} stands on a walkable tile`);
    assert(!cellInfo.cell.door && !cellInfo.cell.exit, `${spec.id} does not sit on a door or exit mat`);

    const reach = reachable(W, m, spec.start[0], spec.start[1]);
    assert(reach.has(npc.x + ',' + npc.y), `${spec.id} is reachable from map entrance`);

    // Must not overlap any warp, sign, trigger, or another NPC
    for (const w of m.warps || []) {
      assert(!(w.x === npc.x && w.y === npc.y), `${spec.id} does not overlap warp at (${w.x},${w.y})`);
    }
    for (const s of m.signs || []) {
      assert(!(s.x === npc.x && s.y === npc.y), `${spec.id} does not overlap sign at (${s.x},${s.y})`);
    }
    for (const tr of m.triggers || []) {
      assert(!(tr.x === npc.x && tr.y === npc.y), `${spec.id} does not overlap trigger at (${tr.x},${tr.y})`);
    }
    for (const other of npcs) {
      if (other === npc) continue;
      assert(!(other.x === npc.x && other.y === npc.y), `${spec.id} does not overlap NPC ${other.id}`);
    }
  }
}

// 2. professor_care_quest end-to-end (start -> HarborDepot check-in -> CypressLab reward -> idempotent)
{
  const h = H.load({ seed: 402 });
  const C = h.CD;
  C.newState();
  C.state.flags.escorted = true;
  C.state.flags.labIntro = true;
  C.state.flags.gotStarter = true;
  C.state.flags.beatRival1 = true;
  C.state.flags.rivalLeftLab = true;
  C.state.party.push(C.train.make(1, 8));

  // Start quest from Professor Cypress in CypressLab
  resetOverworld(h, 'CypressLab', 5, 3, 'up');
  h.press('a', 3);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), 'Cypress presents lesson choices');
  h.press('down', 2); // 'Train care'
  h.press('a', 3);
  let guard = 0;
  while ((C.ow.locked > 0 || h.top() !== C.overworld.scene) && guard++ < 2000) {
    const t = h.topText();
    if (t) allDialogue.push(t);
    h.press('a', 3);
  }
  assert.strictEqual(C.state.flags.professor_care_quest, true, 'choosing Train care sets professor_care_quest');
  assert.strictEqual(C.state.bag.potion, 1, 'starting Train care grants 1 potion');
  assert(!C.state.flags.professor_care_checked_in, 'check-in flag starts unset');
  assert(!C.state.flags.professor_care_complete, 'completion flag starts unset');

  // Talking to Cypress before HarborDepot check-in reminds player without awarding superpotion
  captureTalk(h, allDialogue);
  assert(!C.state.flags.professor_care_complete, 'Cypress does not complete quest before HarborDepot check-in');
  assert.strictEqual(C.state.bag.superpotion, undefined, 'no superpotion awarded before check-in');

  // Check in with HarborDepot nurse
  resetOverworld(h, 'HarborDepot', 5, 3, 'up');
  h.press('a', 3);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), 'HarborDepot nurse prompts YES/NO');
  h.press('down', 2); // decline healing, still checks in for maintenance log
  h.press('a', 3);
  guard = 0;
  while ((C.ow.locked > 0 || h.top() !== C.overworld.scene) && guard++ < 2000) {
    const t = h.topText();
    if (t) allDialogue.push(t);
    h.press('a', 3);
  }
  assert.strictEqual(C.state.flags.professor_care_checked_in, true, 'HarborDepot nurse sets professor_care_checked_in');
  assert(!C.state.flags.professor_care_complete, 'HarborDepot check-in alone does not complete quest');

  // Return to CypressLab (even after earning Harbor Badge) -> completes quest and awards 2 superpotion
  C.state.badges.push('harbor');
  resetOverworld(h, 'CypressLab', 5, 3, 'up');
  captureTalk(h, allDialogue);
  assert.strictEqual(C.state.flags.professor_care_complete, true, 'Cypress completes professor_care_quest after check-in');
  assert.strictEqual(C.state.bag.superpotion, 2, 'completing professor_care_quest grants 2 superpotion');

  // Save/load persistence and idempotent repeat talk
  assert(C.save.save().ok, 'save succeeds after professor_care_quest');
  C.newState();
  assert(C.save.load().ok, 'load succeeds after professor_care_quest');
  assert.strictEqual(C.state.flags.professor_care_complete, true, 'professor_care_complete survives save/load');
  assert.strictEqual(C.state.bag.superpotion, 2, 'superpotion reward survives save/load');

  resetOverworld(h, 'CypressLab', 5, 3, 'up');
  captureTalk(h, allDialogue);
  assert.strictEqual(C.state.bag.superpotion, 2, 'repeat talk to Cypress does not duplicate superpotion');
  assert.strictEqual(C.state.bag.potion, 1, 'repeat talk to Cypress does not duplicate potion');
}

// 3. Rival Blake rematch #1 in CoalHarbor
{
  const h = H.load({ seed: 403 });
  const C = h.CD;
  C.newState();
  C.state.rivalStarter = 4; // SPARKART
  const lead = C.train.make(1, 16);
  C.state.party.push(lead);
  C.state.money = 2500;
  C.state.lastHeal = { map: 'HarborDepot', x: 5, y: 4 };
  resetOverworld(h, 'CoalHarbor', 15, 4, 'down');

  let outcome = 'lose';
  const battles = [];
  C.battleScene.battle = function* (opts) {
    battles.push(opts);
    if (outcome === 'lose') {
      for (const t of C.state.party) t.hp = 0;
    }
    return outcome;
  };

  // Gated without rivalLeftLab even if badge exists
  C.state.badges = ['harbor'];
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 0, 'CoalHarbor Blake requires rivalLeftLab');

  // Gated with rivalLeftLab but 0 badges
  C.state.flags.rivalLeftLab = true;
  C.state.badges = [];
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 0, 'CoalHarbor Blake requires at least 1 badge');

  // Unlocked with rivalLeftLab + 1 badge; loss uses noBlackout: true (stays on map, heals party, keeps money, retryable)
  C.state.badges = ['harbor'];
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 1, 'CoalHarbor Blake battle starts when prerequisites are met');
  assert.strictEqual(battles[0].trainer.name, 'BLAKE');
  const coalEnemy = battles[0].enemy;
  assertValidScalingParty(C, coalEnemy, 3, 'CoalHarbor Blake party');
  assert(coalEnemy[0].level > 5, 'CoalHarbor Blake levels scale strictly above Lv 5 lab intro battle');
  assert(coalEnemy[coalEnemy.length - 1].level < 30, 'CoalHarbor Blake levels stay in post-Gym-1 early-game tier');
  const coalAce = coalEnemy[coalEnemy.length - 1];
  assert.strictEqual(coalAce.id, C.state.rivalStarter, 'CoalHarbor Blake ace matches stage-1 rivalStarter');
  assert(C.species.get(coalAce.id).evo, 'CoalHarbor Blake ace is stage-1 starter with evolution in CD.species');
  coalHarborMaxLevel = coalAce.level;
  assert.strictEqual(C.state.map, 'CoalHarbor', 'losing CoalHarbor Blake does not blackout/warp player');
  assert.strictEqual(C.state.money, 2500, 'losing CoalHarbor Blake does not deduct money');
  assert.strictEqual(lead.hp, lead.stats.hp, 'losing CoalHarbor Blake heals party via noBlackout');
  assert(!C.state.flags.rivalCoalHarborComplete, 'losing CoalHarbor Blake does not set completion flag');
  assert.strictEqual(C.state.bag.greatball, undefined, 'losing CoalHarbor Blake does not grant reward');

  // Retry and win
  outcome = 'win';
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 2, 'CoalHarbor Blake is retryable after loss');
  assert.strictEqual(C.state.flags.rivalCoalHarborComplete, true, 'winning sets rivalCoalHarborComplete');
  assert.strictEqual(C.state.trainers.rivalCoalHarbor, true, 'winning marks trainer beaten');
  assert.strictEqual(C.state.bag.greatball, 2, 'winning grants 2 greatball (EXPRESSBALL)');

  // Save/load + idempotent repeat talk
  assert(C.save.save().ok, 'save succeeds after CoalHarbor Blake');
  C.newState();
  assert(C.save.load().ok, 'load succeeds after CoalHarbor Blake');
  assert.strictEqual(C.state.flags.rivalCoalHarborComplete, true, 'rivalCoalHarborComplete survives save/load');
  resetOverworld(h, 'CoalHarbor', 15, 4, 'down');
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 2, 'repeat talk to CoalHarbor Blake does not re-trigger battle');
  assert.strictEqual(C.state.bag.greatball, 2, 'repeat talk to CoalHarbor Blake does not duplicate greatball');
}

// 4. Rival Blake rematch #2 in MonorailMountaintop
{
  const h = H.load({ seed: 404 });
  const C = h.CD;
  C.newState();
  C.state.rivalStarter = 7; // DIESLING starter
  const lead = C.train.make(4, 55);
  C.state.party.push(lead);
  C.state.money = 4000;
  C.state.lastHeal = { map: 'SummitDepot', x: 5, y: 3 };
  resetOverworld(h, 'MonorailMountaintop', 13, 8, 'up');

  let outcome = 'lose';
  const battles = [];
  C.battleScene.battle = function* (opts) {
    battles.push(opts);
    if (outcome === 'lose') {
      for (const t of C.state.party) t.hp = 0;
    }
    return outcome;
  };

  // Gated without rivalLeftLab
  C.state.badges = SEVEN_BADGES.slice();
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 0, 'Summit Blake requires rivalLeftLab');

  // Gated with rivalLeftLab, no CoalHarbor rematch, and < 7 unique badges (duplicates must not bypass)
  C.state.flags.rivalLeftLab = true;
  C.state.badges = ['harbor', 'harbor', 'harbor', 'harbor', 'harbor', 'harbor', 'harbor'];
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 0, 'duplicate badges do not bypass 7-badge requirement');

  // Unlocked via 7 badges; loss stays retryable with noBlackout: true
  C.state.badges = SEVEN_BADGES.slice();
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 1, 'Summit Blake battle starts with 7 badges');
  const summitEnemy = battles[0].enemy;
  assertValidScalingParty(C, summitEnemy, 4, 'Summit Blake party');
  assert(coalHarborMaxLevel > 0 && summitEnemy[0].level > coalHarborMaxLevel, 'Summit Blake levels scale strictly above CoalHarbor rematch');
  assert(summitEnemy[0].level >= 40, 'Summit Blake levels are in the late-game Summit tier');
  const expectedFinal7 = finalEvolutionId(C, C.state.rivalStarter);
  assert.notStrictEqual(expectedFinal7, C.state.rivalStarter, 'starter evolution chain advances from base starter');
  assert.strictEqual(summitEnemy[summitEnemy.length - 1].id, expectedFinal7, 'Summit Blake ace matches canonical final evolution in CD.species');
  assert.strictEqual(C.state.map, 'MonorailMountaintop', 'losing Summit Blake does not blackout/warp');
  assert.strictEqual(C.state.money, 4000, 'losing Summit Blake does not deduct money');
  assert.strictEqual(lead.hp, lead.stats.hp, 'losing Summit Blake heals party via noBlackout');
  assert(!C.state.flags.rivalSummitComplete, 'losing Summit Blake does not set completion flag');

  // Retry and win
  outcome = 'win';
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 2, 'Summit Blake is retryable after loss');
  assert.strictEqual(C.state.flags.rivalSummitComplete, true, 'winning sets rivalSummitComplete');
  assert.strictEqual(C.state.bag.fulloverhaul, 1, 'winning grants 1 fulloverhaul');

  // Repeat talk is idempotent
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 2, 'repeat talk to Summit Blake does not re-trigger battle');
  assert.strictEqual(C.state.bag.fulloverhaul, 1, 'repeat talk does not duplicate fulloverhaul');

  // Also verify unlocking Summit Blake via rivalCoalHarborComplete
  C.newState();
  C.state.rivalStarter = 1; // STEAMINI starter
  C.state.flags.rivalLeftLab = true;
  C.state.flags.rivalCoalHarborComplete = true;
  C.state.party.push(C.train.make(7, 55));
  resetOverworld(h, 'MonorailMountaintop', 13, 8, 'up');
  outcome = 'win';
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 3, 'Summit Blake also unlocks after rivalCoalHarborComplete');
  const summitEnemy2 = battles[2].enemy;
  assertValidScalingParty(C, summitEnemy2, 4, 'Summit Blake party (CoalHarbor unlock)');
  const expectedFinal1 = finalEvolutionId(C, C.state.rivalStarter);
  assert.notStrictEqual(expectedFinal1, C.state.rivalStarter, 'alternate starter evolution chain advances from base starter');
  assert.notStrictEqual(expectedFinal1, expectedFinal7, 'distinct starters resolve to distinct final evolutions in CD.species');
  assert.strictEqual(summitEnemy2[summitEnemy2.length - 1].id, expectedFinal1, 'Summit Blake ace tracks canonical final evolution for alternate rivalStarter');
}

// 5. Team Steam Punk Act 3 finale in NuclearLab
{
  const h = H.load({ seed: 405 });
  const C = h.CD;
  C.newState();
  const lead = C.train.make(1, 55);
  C.state.party.push(lead);
  C.state.money = 5000;
  C.state.lastHeal = { map: 'NuclearDepot', x: 5, y: 3 };
  resetOverworld(h, 'NuclearLab', 6, 3, 'up');

  let outcome = 'lose';
  const battles = [];
  C.battleScene.battle = function* (opts) {
    battles.push(opts);
    if (outcome === 'lose') {
      for (const t of C.state.party) t.hp = 0;
    }
    return outcome;
  };

  // Gated with neither Act 2 nor badges
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 0, 'Act 3 requires Act 2 and six badges');

  // Gated when Act 2 is incomplete even with all six badges
  C.state.badges = ACT3_BADGES.slice();
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 0, 'Act 3 requires steamPunkAct2Complete even with six badges');

  // Gated when Act 2 is complete but any one of the six badges is missing
  C.state.flags.steamPunkAct2Complete = true;
  for (const missing of ACT3_BADGES) {
    C.state.badges = ACT3_BADGES.filter(b => b !== missing);
    captureTalk(h, allDialogue);
    assert.strictEqual(battles.length, 0, `missing ${missing} keeps Act 3 gated`);
  }

  // Unlocked with Act 2 + all six badges; loss stays retryable with noBlackout: true
  C.state.badges = ACT3_BADGES.slice();
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 1, 'Act 3 starts when prerequisites are met');
  assert.strictEqual(battles[0].trainer.name, 'BOSS GREASE');
  const act3Enemy = battles[0].enemy;
  assertValidScalingParty(C, act3Enemy, 4, 'Act 3 Boss Grease party');
  assert(coalHarborMaxLevel > 0 && act3Enemy[0].level > coalHarborMaxLevel, 'Act 3 levels scale strictly above early-game encounters');
  assert(act3Enemy[0].level >= 40, 'Act 3 levels are in the post-6-badge NuclearLab finale tier');
  assert.strictEqual(C.state.map, 'NuclearLab', 'losing Act 3 does not blackout/warp');
  assert.strictEqual(C.state.money, 5000, 'losing Act 3 does not deduct money');
  assert.strictEqual(lead.hp, lead.stats.hp, 'losing Act 3 heals party via noBlackout');
  assert(!C.state.flags.steamPunkAct3Complete, 'losing Act 3 does not set steamPunkAct3Complete');
  assert.strictEqual(C.state.bag.turbocouple, undefined, 'losing Act 3 does not grant turbocouple');

  // Retry and win
  outcome = 'win';
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 2, 'Act 3 is retryable after loss');
  assert.strictEqual(C.state.flags.steamPunkAct3Complete, true, 'winning sets steamPunkAct3Complete');
  assert.strictEqual(C.state.bag.turbocouple, 1, 'winning grants 1 turbocouple');

  // Save/load + idempotent repeat talk from both Boss Grease and Ash
  assert(C.save.save().ok, 'save succeeds after Act 3');
  C.newState();
  assert(C.save.load().ok, 'load succeeds after Act 3');
  assert.strictEqual(C.state.flags.steamPunkAct3Complete, true, 'steamPunkAct3Complete survives save/load');

  resetOverworld(h, 'NuclearLab', 6, 3, 'up');
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 2, 'repeat talk to Boss Grease does not re-trigger Act 3');
  assert.strictEqual(C.state.bag.turbocouple, 1, 'repeat talk does not duplicate turbocouple');

  C.ow.player.x = 7;
  captureTalk(h, allDialogue);
  assert.strictEqual(battles.length, 2, 'repeat talk to Ash does not re-trigger Act 3');
  assert.strictEqual(C.state.bag.turbocouple, 1, 'repeat talk to Ash does not duplicate turbocouple');

  // Live battle scene exercise for Act 3
  const live = H.load({ seed: 406 });
  const game = live.CD;
  game.newState();
  game.state.flags.steamPunkAct2Complete = true;
  game.state.badges.push(...ACT3_BADGES);
  const ace = game.train.make(9, 95);
  ace.moves = [game.train.moveSlot('Torque Punch')];
  game.state.party.push(ace);
  game.overworld.enterMap('NuclearLab', 6, 3, 'up', { quiet: true });
  game.engine.push(game.overworld.scene);
  live.step(3);
  live.press('a', 3);
  assert(live.until(() => game.state.flags.steamPunkAct3Complete && !game.ow.locked, 25000, 'a'), 'live Act 3 battle sets steamPunkAct3Complete');
  assert.strictEqual(game.state.bag.turbocouple, 1, 'live Act 3 battle awards turbocouple');
  assert.strictEqual(game.lastBattle.trainer.name, 'BOSS GREASE');
}

// 6. Verify all captured dialogue is ASCII-only and 100% original railway terminology
assert(allDialogue.length >= 10, 'captured dialogue lines across all story arcs');
for (const line of allDialogue) {
  assert(ASCII.test(line), 'dialogue line is ASCII-only: ' + line);
  assert(!BANNED_IP.test(line), 'dialogue line uses original railway IP: ' + line);
}

console.log('story-arcs.test: ok');
