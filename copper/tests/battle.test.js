// Battle rules: damage, types, stages, statuses, turn order, fainting, EXP,
// catching, running and the trainer AI; then a whole wild battle through the scene.
'use strict';
const assert = require('assert');
const H = require('./harness.js');
const h = H.load({ seed: 5 });
const CD = h.CD, B = CD.battle, T = CD.train;
const iv = { atk: 8, def: 8, spd: 8, spc: 8 };
const mk = (id, lv, moves) => T.make(id, lv, { iv: Object.assign({}, iv), moves });

// ---- damage formula, worked by hand ----
{
  const a = mk(1, 10, ['Ram']), d = mk(58, 10, ['Ram']);
  const b = B.create([a], [d]);
  const ram = CD.moves.get('Ram');
  const r = B.damage(b, 0, ram, { crit: false, roll: 255 });
  const L = Math.floor(2 * 10 / 5 + 2), expect = Math.floor(Math.floor(L * 40 * a.stats.atk / d.stats.def) / 50) + 2;
  assert.strictEqual(r.dmg, expect, 'no STAB, neutral, max roll');
  const r2 = B.damage(b, 0, ram, { crit: false, roll: 217 });
  assert.strictEqual(r2.dmg, Math.floor(expect * 217 / 255), 'minimum roll');
  const rc = B.damage(b, 0, ram, { crit: true, roll: 255 });
  assert(rc.dmg > r.dmg, 'critical hits hit harder');
  // STAB: Steam Jet from a steam train gets 1.5x
  const sj = CD.moves.get('Steam Jet');
  const rs = B.damage(b, 0, sj, { crit: false, roll: 255 });
  const base = Math.floor(Math.floor(L * 65 * a.stats.spc / d.stats.spc) / 50) + 2;
  assert.strictEqual(rs.dmg, Math.floor(base * 1.5), 'same-type bonus applied');
}
// ---- type chart ----
{
  assert.strictEqual(CD.types.effectiveness('STEAM', ['DIESEL']), 2);
  assert.strictEqual(CD.types.effectiveness('ELECTRIC', ['STEAM']), 2);
  assert.strictEqual(CD.types.effectiveness('DIESEL', ['ELECTRIC']), 2);
  assert.strictEqual(CD.types.effectiveness('STEAM', ['STEAM', 'MAGLEV']), 0.25, 'dual types multiply');
  for (const a of CD.types.TYPES) for (const d of CD.types.TYPES) assert([0.5, 1, 2].includes(CD.types.CHART[a][d]), `${a}->${d} in chart`);
  const a = mk(1, 10, ['Steam Jet']), d = mk(7, 10, ['Ram']);
  const b = B.create([a], [d]);
  assert.strictEqual(B.damage(b, 0, CD.moves.get('Steam Jet'), { roll: 255, crit: false }).eff, 2, 'steam beats diesel');
}
// ---- stages ----
assert.strictEqual(B.stageMult(2), 2); assert.strictEqual(B.stageMult(-2), 0.5); assert.strictEqual(B.stageMult(6), 4);
// ---- turn order: speed, then priority; paralysis quarters speed ----
{
  const fast = mk(4, 20, ['Spark']), slow = mk(43, 20, ['Ram']);
  const b = B.create([slow], [fast]);
  const ev = B.runTurn(b, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  const users = ev.filter(e => e.t === 'move').map(e => e.side);
  assert.strictEqual(users.slice(0, 2).join(','), '1,0', 'faster side moves first');
  const b2 = B.create([mk(43, 20, ['Express Shunt'])], [mk(4, 20, ['Spark'])]);
  const ev2 = B.runTurn(b2, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  assert.strictEqual(ev2.find(e => e.t === 'move').side, 0, 'priority beats speed');
  const b3 = B.create([mk(43, 20, ['Ram'])], [mk(4, 20, ['Spark'])]);
  b3.sides[1].party[0].status = 'par';
  assert(B.effSpeed(b3.sides[1]) < B.effSpeed(b3.sides[0]), 'paralysis quarters speed');
}
// ---- status immunities and effects ----
{
  const b = B.create([mk(1, 10, ['Ram'])], [mk(4, 10, ['Third Rail'])]);
  const ev = B.runTurn(b, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  assert.strictEqual(b.sides[0].party[0].status, 'par', 'Third Rail shorts out a steam train');
  const b2 = B.create([mk(4, 10, ['Spark'])], [mk(4, 10, ['Third Rail'])]);
  B.runTurn(b2, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  assert.notStrictEqual(b2.sides[0].party[0].status, 'par', 'electric trains cannot be shorted out');
  const burned = mk(58, 20, ['Ram']); burned.status = 'brn';
  const b3 = B.create([burned], [mk(58, 20, ['Ram'])]);
  const hp0 = burned.hp;
  B.runTurn(b3, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  assert(burned.hp <= hp0 - Math.floor(burned.stats.hp / 16), 'burn chips HP at end of turn');
}
// ---- fainting, EXP once, battle end ----
{
  const me = mk(1, 30, ['Pressure Blast']), foe = mk(10, 3, ['Ram']);
  const b = B.create([me], [foe]);
  const exp0 = me.exp;
  let ev = [];
  for (let i = 0; i < 6 && !b.over; i++) ev = ev.concat(B.runTurn(b, { kind: 'move', i: 0 }, { kind: 'move', i: 0 }));
  assert.strictEqual(b.outcome, 'win');
  assert.strictEqual(ev.filter(e => e.t === 'exp').length, 1, 'EXP awarded exactly once');
  const sp = CD.species.get(10);
  assert.strictEqual(me.exp - exp0, Math.floor(sp.exp * 3 / 7), 'wild EXP = yield x level / 7');
  assert.strictEqual(foe.hp, 0);
  assert(!ev.some((e, i) => e.t === 'move' && e.side === 1 && i > ev.findIndex(x => x.t === 'faint')), 'a faint stops the turn');
}
// trainer battles pay 1.5x EXP and forbid running and catching
{
  const me = mk(1, 30, ['Pressure Blast']), foe = mk(10, 3, ['Ram']);
  const b = B.create([me], [foe], { kind: 'trainer', trainer: { name: 'X' } });
  const exp0 = me.exp;
  while (!b.over) B.runTurn(b, { kind: 'move', i: 0 });
  assert.strictEqual(me.exp - exp0, Math.floor(Math.floor(CD.species.get(10).exp * 3 / 7) * 1.5));
  assert(!b.canRun && b.noCatch);
}
// ---- catching ----
{
  const b = B.create([mk(1, 10, ['Ram'])], [mk(58, 5, ['Ram'])]);
  const t = b.sides[1].party[0];
  t.hp = 1;
  const easy = B.catchRoll(b, 2);
  assert(easy.caught, 'a nearly stalled common train is caught with a strong ball');
  const hard = B.create([mk(1, 10, ['Ram'])], [mk(150, 60, ['Ram'])]);
  let caught = 0;
  for (let i = 0; i < 200; i++) if (B.catchRoll(hard, 1).caught) caught++;
  assert(caught < 10, 'legendaries at full HP almost never couple on');
  // sleeping helps
  const b2 = B.create([mk(1, 10, ['Ram'])], [mk(58, 20, ['Ram'])]);
  const f = b2.sides[1].party[0]; const a1 = B.catchRoll(b2, 1).a; f.status = 'slp'; const a2 = B.catchRoll(b2, 1).a;
  assert(a2 >= a1 * 2 - 1 && a2 <= a1 * 2 + 1, 'sleep doubles the catch value');
}
// ---- running ----
{
  const b = B.create([mk(4, 30, ['Spark'])], [mk(43, 3, ['Ram'])]);
  const ev = B.runTurn(b, { kind: 'run' });
  assert.strictEqual(b.outcome, 'run', 'a faster train always escapes');
  assert(ev.some(e => e.t === 'run'));
}
// ---- AI prefers the super-effective move ----
{
  const me = mk(7, 20, ['Ram']);
  const foe = mk(4, 20, ['Spark', 'Horn Honk', 'Ram', 'Charge Beam']);
  const b = B.create([me], [foe], { kind: 'trainer', trainer: { name: 'X' } });
  // Diesel resists nothing here; the AI should favour damage over Horn Honk
  const picks = {};
  for (let i = 0; i < 40; i++) { const a = B.aiChoose(b); picks[a.i] = (picks[a.i] || 0) + 1; }
  assert(!picks[1] || picks[1] < 10, 'rarely wastes turns on a stat drop');
  const f2 = mk(4, 20, ['Ram', 'Spark']);
  const b3 = B.create([mk(1, 20, ['Ram'])], [f2], { kind: 'trainer', trainer: { name: 'X' } });
  let spark = 0; for (let i = 0; i < 40; i++) if (B.aiChoose(b3).i === 1) spark++;
  assert(spark > 30, 'picks the super effective ELECTRIC move against STEAM');
}
// ---- PP and Struggle ----
{
  const me = mk(1, 20, ['Ram']); me.moves[0].pp = 0;
  const { move } = B.moveFor(me, 0);
  assert.strictEqual(move.name, 'Struggle');
}

// ---- party switching, forced replacements and trainer post-faint swaps ----
{
  const lead = mk(1, 12, ['Ram']), reserve = mk(58, 12, ['Ram']);
  const foe = mk(10, 12, ['Ram']);
  reserve.status = 'psn';
  const b = B.create([lead, reserve], [foe]);
  const switched = B.runTurn(b, { kind: 'switch', i: 1 }, { kind: 'move', i: 0 });
  assert.strictEqual(B.act(b.sides[0]), reserve, 'player can switch to a living party member');
  assert(switched.some(e => e.t === 'hp' && e.side === 0), 'enemy takes its turn after a voluntary switch');

  reserve.hp = 0;
  const faint = B.runTurn(b, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  assert(faint.some(e => e.t === 'faint' && e.side === 0), 'active train faint is reported');
  assert.strictEqual(b.needPlayerSwitch, true, 'living reserve requires player replacement');
  assert.strictEqual(b.over, false, 'battle continues while a living reserve remains');
  const replacement = B.replace(b, 0, 0);
  assert.strictEqual(B.act(b.sides[0]), lead, 'replacement becomes active');
  assert.strictEqual(b.needPlayerSwitch, false, 'replacement clears forced switch state');
  assert(replacement.some(e => e.t === 'send' && e.side === 0), 'replacement sends out selected train');

  const trainer = B.create([mk(1, 30, ['Pressure Blast'])], [mk(10, 3, ['Ram']), mk(58, 3, ['Ram'])], {
    kind: 'trainer', trainer: { name: 'TRAINER' }
  });
  while (trainer.sides[1].party[0].hp > 0) B.runTurn(trainer, { kind: 'move', i: 0 }, { kind: 'move', i: 0 });
  assert.strictEqual(trainer.needEnemySwitch, true, 'trainer faints prompt a post-faint swap');
  assert.strictEqual(B.nextEnemy(trainer), 1, 'next enemy is next available train');
  B.replace(trainer, 1, B.nextEnemy(trainer));
  assert.strictEqual(B.act(trainer.sides[1]), trainer.sides[1].party[1], 'trainer replacement is active');
  assert.strictEqual(trainer.needEnemySwitch, false, 'trainer replacement clears pending state');
}

const hasNonZero = surf => {
  for (let i = 0; i < surf.data.length; i++) if (surf.data[i] !== 0) return true;
  return false;
};
const topName = g => (g.top() ? g.top().constructor.name : null);

// ---- a whole wild battle through the scene, driven by buttons ----
{
  const g = H.load({ seed: 21 });
  const C = g.CD;
  C.newState();
  const star = C.train.make(1, 12);
  C.state.party.push(star);
  C.overworld.enterMap('Route1', 4, 3, 'down', { quiet: true });
  C.engine.push(C.overworld.scene);
  g.step(2);
  C.overworld.script(C.encounters.wildBattle(10, 3, 'grass'), 'test');
  // mash A: FIGHT, first move, until the battle ends and the map is back
  let frames = 0, drawn = 0, lastPhase = null;
  while (C.ow.locked && frames < 20000) {
    const phase = topName(g);
    if (phase !== lastPhase || frames % 128 === 0) {
      assert(hasNonZero(g.draw()), 'wild battle frame renders pixels');
      drawn++;
      lastPhase = phase;
    }
    if (frames % 5 === 0) g.press('a', 1); else g.step(1);
    frames++;
  }
  assert(drawn > 0, 'wild battle drew live frames');
  assert.strictEqual(g.errors.length, 0, 'wild battle drew with zero runtime errors');
  assert(!C.ow.locked, 'battle finished and returned to the map');
  assert(star.exp > C.train.expAt('mslow', 12), 'the starter earned EXP');
  assert.strictEqual(C.state.dex.seen[10], true, 'wild train registered as seen');
  assert.strictEqual(C.audio.current, 'route1', 'route music resumes');
}
// ---- trainer party replacement completes through the battle scene ----
{
  const g = H.load({ seed: 31 });
  const C = g.CD;
  C.newState();
  C.state.party.push(C.train.make(1, 20, { moves: ['Pressure Blast'] }));
  C.overworld.enterMap('Route1', 4, 3, 'down', { quiet: true });
  C.engine.push(C.overworld.scene);
  g.step(2);
  const enemies = [C.train.make(10, 3), C.train.make(58, 3)];
  let result = null;
  C.overworld.script(function* () {
    result = yield* C.battleScene.battle({ kind: 'trainer', enemy: enemies,
      trainer: { name: 'TRAINER', cls: '', prize: 1 } });
  }(), 'trainer-switch');
  let frames = 0, drawn = 0, lastPhase = null;
  while (C.ow.locked && frames < 20000) {
    const phase = topName(g);
    if (phase !== lastPhase || frames % 128 === 0) {
      assert(hasNonZero(g.draw()), 'trainer battle frame renders pixels');
      drawn++;
      lastPhase = phase;
    }
    if (frames % 5 === 0) g.press('a', 1); else g.step(1);
    frames++;
  }
  assert(drawn > 0, 'trainer battle drew live frames');
  assert.strictEqual(g.errors.length, 0, 'trainer battle drew with zero runtime errors');
  assert(!C.ow.locked, 'trainer battle returns to the map after replacement');
  assert.strictEqual(result, 'win', 'trainer battle finishes with a win');
  assert.strictEqual(enemies[0].hp, 0, 'first trainer train was defeated');
  assert.strictEqual(enemies[1].hp, 0, 'replacement trainer train was defeated');
}
// ---- catching through the scene: BAG -> TRAINBALL -> caught -> no nickname ----
{
  const g = H.load({ seed: 9 });
  const C = g.CD;
  let drawn = 0, lastPhase = null;
  const untilDrawing = (pred, max, btn) => {
    for (let i = 0; i < max; i++) {
      const matched = pred();
      const phase = topName(g);
      if (matched || phase !== lastPhase || i % 128 === 0) {
        assert(hasNonZero(g.draw()), 'catching battle frame renders pixels');
        drawn++;
        lastPhase = phase;
      }
      if (matched) return true;
      if (btn && i % 8 === 0) g.press(btn, 1); else g.step(1);
    }
    if (pred()) {
      assert(hasNonZero(g.draw()), 'catching battle frame renders pixels');
      drawn++;
      lastPhase = topName(g);
      return true;
    }
    return false;
  };
  C.newState();
  C.state.party.push(C.train.make(1, 12));
  C.state.bag = { trainball: 2 };
  C.overworld.enterMap('Route1', 4, 3, 'down', { quiet: true });
  C.engine.push(C.overworld.scene);
  g.step(2);
  const foe = C.train.make(58, 4); foe.hp = 1; foe.status = 'slp';   // guaranteed catch
  let result = null;
  C.overworld.script(function* () { result = yield* C.battleScene.battle({ kind: 'wild', enemy: [foe] }); yield* C.encounters.afterBattle(result); }(), 'catch');
  const top = () => topName(g);
  assert(untilDrawing(() => top() === 'ActionMenu', 4000, 'a'), 'action menu shown');
  g.press('down', 2); g.press('a', 10);                       // BAG
  assert(untilDrawing(() => top() === 'BagList', 200), 'bag open');
  g.press('a', 10);                                           // TRAINBALL
  assert(untilDrawing(() => top() === 'Choice', 3000, 'a'), 'nickname question');
  g.press('b', 10);                                           // NO
  assert(untilDrawing(() => !C.ow.locked, 3000, 'a'));
  assert(drawn > 0, 'catching battle drew live frames');
  assert.strictEqual(g.errors.length, 0, 'catching battle drew with zero runtime errors');
  assert.strictEqual(result, 'caught');
  assert.strictEqual(C.state.party.length, 2, 'caught train joined the party');
  assert.strictEqual(C.state.party[1], foe);
  assert(C.state.dex.caught[58], 'registered as caught');
  assert.strictEqual(C.state.bag.trainball, 1, 'one ball used');
}

// ---- battle items: stat stages in runTurn, direct apply in battleUse, and +6 cap rejection ----
{
  const BOOSTERS = [
    ['torqueboost', 'atk'],
    ['armorplate', 'def'],
    ['turbovalve', 'spd'],
    ['boilerboost', 'spc'],
    ['signalscope', 'acc'],
  ];
  for (const [itemId, stat] of BOOSTERS) {
    const me = mk(1, 20, ['Ram']), foe = mk(58, 10, ['Emergency Brake']);
    const b = B.create([me], [foe]);
    const ev = B.runTurn(b, { kind: 'item', id: itemId }, { kind: 'move', i: 0 });
    assert.strictEqual(b.sides[0].stages[stat], 1, itemId + ' raises ' + stat + ' stage by +1');
    assert(ev.some(e => e.t === 'stat' && e.side === 0 && e.stat === stat && e.n === 1), itemId + ' emits stat event');
    assert(ev.some(e => e.t === 'text' && e.s.includes(CD.items.get(itemId).name)), itemId + ' emits item text');
  }

  // Scene test: battleUse skips PartyList, consumes 1 booster, raises stage, and +6 rejects without consumption
  const g = H.load({ seed: 41 });
  const C = g.CD;
  C.newState();
  C.state.party.push(C.train.make(1, 20, { moves: ['Ram'] }), C.train.make(4, 20, { moves: ['Spark'] }));
  C.state.bag = { torqueboost: 2 };
  C.overworld.enterMap('Route1', 4, 3, 'down', { quiet: true });
  C.engine.push(C.overworld.scene);
  g.step(2);

  const b = C.battle.create(C.state.party, [C.train.make(58, 10, { moves: ['Emergency Brake'] })]);
  let act1 = undefined;
  let sawPartyList = false;
  C.overworld.script(function* () { act1 = yield* C.bagScreen.battleUse(b); }(), 'battle-boost-ok');
  assert(g.until(() => topName(g) === 'BagList', 300), 'battleUse opens BagList for battle booster');
  g.press('a', 6); // select TORQUE BOOST
  assert(g.until(() => {
    if (topName(g) === 'PartyList') sawPartyList = true;
    return !C.ow.locked;
  }, 600, 'a'), 'battleUse resolves battle booster without PartyList');
  assert.strictEqual(sawPartyList, false, 'battle booster skips PartyList');
  assert(act1 && act1.kind === 'item' && act1.id === 'torqueboost' && act1.target === undefined, 'battleUse returns direct item action');
  assert.strictEqual(C.state.bag.torqueboost, 1, 'battle booster consumes 1 item');

  const ev1 = C.battle.runTurn(b, act1, { kind: 'move', i: 0 });
  assert.strictEqual(b.sides[0].stages.atk, 1, 'active train atk stage increased to +1');
  assert(ev1.some(e => e.t === 'stat' && e.side === 0 && e.stat === 'atk' && e.n === 1), 'stat event emitted');

  // At +6 stage, battleUse shows "It won't have any effect.", keeps item, and returns null (no turn spent)
  b.sides[0].stages.atk = 6;
  let actCapped = undefined;
  C.overworld.script(function* () { actCapped = yield* C.bagScreen.battleUse(b); }(), 'battle-boost-cap');
  assert(g.until(() => topName(g) === 'BagList', 300), 'battleUse opens BagList at +6');
  g.press('a', 6); // select TORQUE BOOST
  assert(g.until(() => topName(g) === 'TextBox', 300), 'capped battle booster shows TextBox');
  assert.strictEqual(g.topText(), "It won't have any effect.", 'capped battle booster displays rejection text');
  g.press('a', 6);
  assert(g.until(() => !C.ow.locked, 600, 'a'), 'capped battleUse finishes cleanly');
  assert.strictEqual(actCapped, null, 'capped battle booster returns null without spending turn');
  assert.strictEqual(C.state.bag.torqueboost, 1, 'capped battle booster does not consume item');
}

console.log('battle.test: ok');
