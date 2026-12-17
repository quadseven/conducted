// Post-Champion Station Master rematches across all 8 gyms, Professor Cypress
// Traindex milestone rewards (10/30/60/100/151), and STATE_VERSION 2 save
// compatibility.
'use strict';
const assert = require('assert');
const H = require('./harness.js');

const ALL_BADGES = ['harbor', 'voltage', 'boiler', 'piston', 'levitation', 'specter', 'fusion', 'summit'];
const ASCII = /^[\x20-\x7e]+$/;
const BANNED_IP = /pok[eé]mon|pok[eé]dex|pok[eé]ball|pikachu|ash ketchum|kanto|johto|hoenn|sinnoh|elite four|victory road|indigo plateau|gym badge/i;

function resetOverworld(h, mapId, x, y, dir) {
  const C = h.CD;
  while (C.engine.top() && C.engine.top() !== C.overworld.scene) C.engine.remove(C.engine.top());
  C.overworld.enterMap(mapId, x, y, dir || 'up', { quiet: true });
  if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
  h.step(2);
}

function captureTalk(h) {
  const C = h.CD;
  const lines = [];
  let last = null;
  h.press('a', 3);
  let guard = 0;
  while ((C.ow.locked > 0 || h.top() !== C.overworld.scene) && guard++ < 4000) {
    const t = h.topText();
    if (t && t !== last) { lines.push(t); last = t; }
    h.press('a', 3);
  }
  assert(guard < 4000, 'dialogue settled cleanly');
  return lines;
}

// 1. Rematch data contract for all 8 Station Masters
{
  const h = H.load({ seed: 501 });
  const C = h.CD;
  assert.strictEqual(C.STATE_VERSION, 2, 'STATE_VERSION stays 2');
  assert.strictEqual(C.gyms.LIST.length, 8, '8 gyms registered');

  let prevAce = 0;
  for (const g of C.gyms.LIST) {
    const rm = g.rematch;
    assert(rm && typeof rm === 'object', `${g.badge} defines rematch config`);
    assert(Array.isArray(rm.party) && rm.party.length >= 5 && rm.party.length <= 6, `${g.badge} rematch party has 5-6 trains`);
    const levels = rm.party.map(p => p[1]);
    const minLv = Math.min(...levels);
    const maxLv = Math.max(...levels);
    assert(minLv >= 58 && maxLv <= 68, `${g.badge} rematch levels (${minLv}-${maxLv}) stay in 58-68`);
    assert.strictEqual(levels[levels.length - 1], maxLv, `${g.badge} rematch ace is last`);
    assert(maxLv > prevAce, `${g.badge} rematch ace (L${maxLv}) scales past previous (L${prevAce})`);
    prevAce = maxLv;
    for (const [id] of rm.party) {
      const sp = C.species.get(id);
      assert(sp, `${g.badge} rematch species ${id} exists`);
      assert(sp.types.includes(g.type), `${sp.name} matches ${g.badge} specialty ${g.type}`);
    }
    assert(rm.prize > g.prize, `${g.badge} rematch prize (${rm.prize}) beats campaign prize (${g.prize})`);
    assert(Array.isArray(rm.items) && rm.items.length >= 1, `${g.badge} rematch has battle items`);
    for (const itemId of rm.items) assert(C.items.get(itemId), `${g.badge} battle item ${itemId} exists`);
    assert(rm.gift && C.items.get(rm.gift.item) && rm.gift.count >= 1, `${g.badge} rematch gift item exists`);
    for (const line of [rm.prompt, rm.decline, ...rm.pre, rm.defeat, rm.win]) {
      assert(typeof line === 'string' && line.length > 0 && ASCII.test(line), `${g.badge} rematch line is ASCII: ${line}`);
      assert(!BANNED_IP.test(line), `${g.badge} rematch line uses original IP: ${line}`);
    }
  }
}

// 2. Pre-Champion gating, decline branch, all 8 post-Champion rematches, one-time gift idempotency, no duplicate badges
{
  const h = H.load({ seed: 502 });
  const C = h.CD;
  C.newState();
  C.state.name = 'ALEX';
  C.state.flags.gotStarter = true;
  C.state.flags.gotDex = true;
  C.state.badges = ALL_BADGES.slice();
  C.state.techniques = C.gyms.LIST.map(g => g.effect.technique);
  const ace = C.train.make(9, 100);
  ace.moves = [C.train.moveSlot('Torque Punch'), C.train.moveSlot('Piston Drive')];
  ace.stats = { hp: 999, atk: 600, def: 600, spd: 600, spc: 600 };
  ace.hp = 999;
  C.state.party = [ace];
  C.state.money = 1000;

  // Pre-Champion: talking to Captain Marina shows post-badge dialogue, no prompt, no battle
  const marinaGym = C.gyms.byBadge('harbor');
  const marinaNpc = C.world.get(marinaGym.map).npcs.find(n => n.id === marinaGym.leader.id);
  resetOverworld(h, marinaGym.map, marinaNpc.x, marinaNpc.y + 1, 'up');
  const prevBattle = C.lastBattle;
  const preLines = captureTalk(h);
  assert(preLines.length >= 1, 'pre-Champion post-badge talk shows dialogue');
  assert.strictEqual(C.lastBattle, prevBattle, 'pre-Champion talk starts no rematch battle');
  assert(!C.state.flags.rematch_harbor, 'pre-Champion talk sets no rematch flag');

  // Post-Champion: declining rematch starts no battle
  C.state.flags.champion = true;
  h.press('a', 3);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 800, 'a'), 'post-Champion Station Master prompts rematch via U.ask');
  h.press('down', 2); // NO
  h.press('a', 3);
  assert(h.settle(1000), 'declining rematch settles cleanly');
  assert.strictEqual(C.lastBattle, prevBattle, 'declining rematch starts no battle');
  assert(!C.state.flags.rematch_harbor, 'declining rematch sets no rematch flag');

  // Post-Champion: beat all 8 Station Masters in rematch battles
  for (const g of C.gyms.LIST) {
    const leader = C.world.get(g.map).npcs.find(n => n.id === g.leader.id);
    for (const tr of C.state.party) {
      C.train.heal(tr);
      for (const m of tr.moves) m.pp = 99;
    }
    const bagBefore = C.state.bag[g.rematch.gift.item] || 0;
    const moneyBefore = C.state.money;
    const badgesBefore = C.state.badges.length;
    const techsBefore = C.state.techniques.length;

    resetOverworld(h, g.map, leader.x, leader.y + 1, 'up');
    h.press('a', 3);
    assert(h.until(() => h.top() instanceof C.ui.Choice, 800, 'a'), `${g.badge} prompts rematch`);
    h.press('a', 3); // YES
    let guard = 0;
    while (!C.state.flags['rematch_' + g.badge] && guard++ < 6000) {
      h.press('a', 2);
    }
    assert.strictEqual(C.state.flags['rematch_' + g.badge], true, `${g.badge} rematch victory sets flags.rematch_${g.badge}`);
    assert(h.settle(2000), `${g.badge} rematch post-battle dialogue settles`);
    assert(C.lastBattle && C.lastBattle.trainer.name === g.leader.name, `${g.badge} fought ${g.leader.name}`);
    assert(C.lastBattle.sides[1].party.length === g.rematch.party.length, `${g.badge} used upgraded rematch roster`);
    assert(C.lastBattle.sides[1].party[0].level >= 58, `${g.badge} rematch roster is Level 58+`);
    assert(C.state.money > moneyBefore, `${g.badge} rematch awards prize money`);
    assert.strictEqual(C.state.bag[g.rematch.gift.item], bagBefore + g.rematch.gift.count, `${g.badge} awards one-time rematch gift`);
    assert.strictEqual(C.state.badges.length, badgesBefore, `${g.badge} rematch does not duplicate badges`);
    assert.strictEqual(C.state.techniques.length, techsBefore, `${g.badge} rematch does not duplicate techniques`);
  }

  // Rematch circuit stamp is now earned
  const rematchStamp = C.menu.evaluateStamps(C.state).find(s => s.id === 'rematch_circuit');
  assert.strictEqual(rematchStamp && rematchStamp.earned, true, 'winning all 8 rematches earns rematch_circuit stamp');

  // Second rematch victory with Captain Marina: repeatable battle + prize, but one-time gift is NOT duplicated
  C.train.heal(ace);
  for (const m of ace.moves) m.pp = 99;
  const giftBeforeRepeat = C.state.bag[marinaGym.rematch.gift.item];
  const moneyBeforeRepeat = C.state.money;
  const lastBeforeRepeat = C.lastBattle;
  resetOverworld(h, marinaGym.map, marinaNpc.x, marinaNpc.y + 1, 'up');
  h.press('a', 3);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 800, 'a'), 'repeat rematch still prompts YES/NO');
  h.press('a', 3); // YES
  let guard = 0;
  while ((C.lastBattle === lastBeforeRepeat || C.ow.locked > 0 || h.top() !== C.overworld.scene) && guard++ < 6000) {
    h.press('a', 2);
  }
  assert.notStrictEqual(C.lastBattle, lastBeforeRepeat, 'second rematch ran a fresh battle');
  assert(C.state.money > moneyBeforeRepeat, 'second rematch still awards prize money');
  assert.strictEqual(C.state.bag[marinaGym.rematch.gift.item], giftBeforeRepeat, 'one-time rematch gift is not duplicated');
  assert.strictEqual(C.state.badges.length, 8, 'badge count remains 8 after repeat rematch');
}

// 3. Professor Cypress Traindex milestones (10/30/60/100/151), idempotency, and professor_care_quest preservation
{
  const h = H.load({ seed: 503 });
  const C = h.CD;

  assert(Array.isArray(C.story.TRAINDEX_MILESTONES), 'CD.story.TRAINDEX_MILESTONES is exported');
  assert.deepStrictEqual(Array.from(C.story.TRAINDEX_MILESTONES, m => m.count), [10, 30, 60, 100, 151], 'milestone thresholds are 10/30/60/100/151');
  for (const m of C.story.TRAINDEX_MILESTONES) {
    assert(C.items.get(m.item), `milestone ${m.count} item ${m.item} exists in CD.items`);
    assert(ASCII.test(m.note) && !BANNED_IP.test(m.note), `milestone ${m.count} note is ASCII original IP`);
  }

  // Verify professor_care_quest flow is NOT interrupted even when gotDex is true
  C.newState();
  C.state.flags.escorted = true;
  C.state.flags.labIntro = true;
  C.state.flags.gotStarter = true;
  C.state.flags.gotDex = true;
  C.state.flags.beatRival1 = true;
  C.state.flags.rivalLeftLab = true;
  C.state.dex.caught[1] = true;
  C.state.party.push(C.train.make(1, 8));
  resetOverworld(h, 'CypressLab', 5, 3, 'up');

  h.press('a', 3);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), 'Cypress still offers lesson choices before care quest');
  h.press('down', 2); // Train care
  h.press('a', 3);
  assert(h.settle(2000), 'Train care choice settles');
  assert.strictEqual(C.state.flags.professor_care_quest, true, 'professor_care_quest starts normally');

  // Complete care quest
  C.state.flags.professor_care_checked_in = true;
  captureTalk(h);
  assert.strictEqual(C.state.flags.professor_care_complete, true, 'professor_care_quest completes normally');
  assert.strictEqual(C.state.bag.superpotion, 2, 'care quest reward granted');

  // Now with 5 caught species: reports count, claims 0 milestones, states next threshold (10)
  for (let i = 1; i <= 5; i++) C.state.dex.caught[i] = true;
  const lines5 = captureTalk(h).join(' ');
  assert(lines5.includes('5 of 151'), 'reports caught count (5 of 151)');
  assert(lines5.includes('10 species'), 'states next threshold (10 species)');
  assert(!C.state.flags.dex_reward_10, 'does not claim 10-species milestone at 5 caught');

  // Jump to 60 caught: sequentially claims 10, 30, and 60 milestones in one visit
  for (let i = 1; i <= 60; i++) C.state.dex.caught[i] = true;
  const lines60 = captureTalk(h).join(' ');
  assert(lines60.includes('60 of 151'), 'reports 60 of 151 caught');
  assert(lines60.includes('100 species'), 'states next threshold (100 species)');
  assert.strictEqual(C.state.flags.dex_reward_10, true, 'claims dex_reward_10');
  assert.strictEqual(C.state.flags.dex_reward_30, true, 'claims dex_reward_30');
  assert.strictEqual(C.state.flags.dex_reward_60, true, 'claims dex_reward_60');
  assert(!C.state.flags.dex_reward_100, 'does not claim dex_reward_100 at 60 caught');
  assert.strictEqual(C.state.bag.greatball, 5, '10-species reward grants 5 greatball');
  assert.strictEqual(C.state.bag.ultraball, 5, '30-species reward grants 5 ultraball');
  assert.strictEqual(C.state.bag.heavycouple, 5, '60-species reward grants 5 heavycouple');

  // Repeat visit at 60 caught is strictly idempotent
  captureTalk(h);
  assert.strictEqual(C.state.bag.greatball, 5, 'repeat talk does not duplicate greatball');
  assert.strictEqual(C.state.bag.ultraball, 5, 'repeat talk does not duplicate ultraball');
  assert.strictEqual(C.state.bag.heavycouple, 5, 'repeat talk does not duplicate heavycouple');

  // Reach 100 then 151 caught
  for (let i = 1; i <= 100; i++) C.state.dex.caught[i] = true;
  const lines100 = captureTalk(h).join(' ');
  assert(lines100.includes('151 species'), 'states final threshold (151 species)');
  assert.strictEqual(C.state.flags.dex_reward_100, true, 'claims dex_reward_100');
  assert.strictEqual(C.state.bag.turbocouple, 5, '100-species reward grants 5 turbocouple');

  for (let i = 1; i <= 151; i++) C.state.dex.caught[i] = true;
  const lines151 = captureTalk(h).join(' ');
  assert(lines151.includes('151 of 151'), 'reports 151 of 151 caught');
  assert.strictEqual(C.state.flags.dex_reward_151, true, 'claims dex_reward_151');
  assert.strictEqual(C.state.bag.fulloverhaul, 5, '151-species reward grants 5 fulloverhaul');

  // Repeat visit at 151 caught is idempotent
  captureTalk(h);
  assert.strictEqual(C.state.bag.fulloverhaul, 5, 'repeat talk at 151 does not duplicate fulloverhaul');
}

// 4. STATE_VERSION 2 save/load round-trip compatibility
{
  const h = H.load({ seed: 504 });
  const C = h.CD;

  // Legacy v2 save without any rematch_* or dex_reward_* flags loads cleanly
  const legacyPayload = JSON.stringify({
    v: 2,
    state: {
      name: 'ALEX',
      party: [],
      box: [],
      badges: ALL_BADGES.slice(),
      flags: { gotStarter: true, gotDex: true, champion: true },
      dex: { seen: { 1: true }, caught: { 1: true } },
    },
  });
  const loadedLegacy = C.save.deserialize(legacyPayload);
  assert.strictEqual(loadedLegacy.version, 2, 'deserialized legacy save stays STATE_VERSION 2');
  assert.strictEqual(loadedLegacy.flags.champion, true, 'legacy champion flag preserved');

  // Save/load round-trip retains all rematch_* and dex_reward_* flags
  C.newState();
  C.state.flags.gotStarter = true;
  C.state.flags.gotDex = true;
  C.state.flags.champion = true;
  for (const b of ALL_BADGES) C.state.flags['rematch_' + b] = true;
  for (const m of C.story.TRAINDEX_MILESTONES) C.state.flags[m.flag] = true;
  for (let i = 1; i <= 151; i++) C.state.dex.caught[i] = true;
  C.state.badges = ALL_BADGES.slice();

  assert(C.save.save(1).ok, 'save slot 1 succeeds');
  C.newState();
  assert(C.save.load(1).ok, 'load slot 1 succeeds');
  assert.strictEqual(C.STATE_VERSION, 2, 'STATE_VERSION remains 2');
  for (const b of ALL_BADGES) assert.strictEqual(C.state.flags['rematch_' + b], true, `flags.rematch_${b} survives round-trip`);
  for (const m of C.story.TRAINDEX_MILESTONES) assert.strictEqual(C.state.flags[m.flag], true, `flags.${m.flag} survives round-trip`);
  const summary = C.menu.stampSummary(C.state);
  assert.strictEqual(summary.total, 16, '16 stamps after reload');
  assert.strictEqual(summary.stamps.find(s => s.id === 'dex_complete').earned, true, 'dex_complete earned after reload');
  assert.strictEqual(summary.stamps.find(s => s.id === 'rematch_circuit').earned, true, 'rematch_circuit earned after reload');
}

console.log('postgame-rematch-traindex.test: ok');
