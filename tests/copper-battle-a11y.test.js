// Unit tests for Copper Division battle screen-reader announcements:
// - CD.ui.announce / announcePolite / announceAssertive defensive delegation
// - ActionMenu entry & cursor movement
// - MoveMenu entry, cursor movement, and 0-PP warning
// - Settled HP / low-HP transitions after hpTo (zero per-frame chatter)
// - Status changes (infliction & clear)
// - statBox level-up deltas
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');

const H = require(path.join(__dirname, '..', 'copper', 'tests', 'harness.js'));

function installMockAnnouncer(ctx) {
  const log = [];
  ctx.ConductedA11yAnnouncer = {
    announcePolite(text) {
      log.push({ priority: 'polite', text });
      return true;
    },
    announceAssertive(text) {
      log.push({ priority: 'assertive', text });
      return true;
    },
  };
  return log;
}

function makeBattleScene(h) {
  const CD = h.CD;
  CD.newState();
  const player = CD.train.make(1, 20, { moves: ['Steam Jet', 'Ram', 'Charge Beam'] });
  const enemy = CD.train.make(7, 20, { moves: ['Ram'] });
  CD.state.party.push(player);
  const sc = new CD.battleScene.Scene({ kind: 'wild', enemy: [enemy], terrain: 'grass' });
  sc.shown[0] = { t: player, hp: player.stats.hp, exp: 0, level: player.level };
  sc.shown[1] = { t: enemy, hp: enemy.stats.hp, exp: 0, level: enemy.level };
  sc.spr[0].vis = true;
  sc.spr[1].vis = true;
  sc.hudOn[0] = true;
  sc.hudOn[1] = true;
  sc.trainerSpr[0].vis = false;
  sc.trainerSpr[1].vis = false;
  return { sc, player, enemy };
}

function runGen(gen, onFrame) {
  let frames = 0;
  for (;;) {
    const r = gen.next();
    if (r.done) break;
    frames++;
    if (onFrame) onFrame(frames);
    if (frames > 800) throw new Error('generator did not terminate');
  }
  return frames;
}

// 1. CD.ui announcer helpers: delegation, fallback, empty/falsy guard, throwing safety
{
  const h = H.load({ seed: 201 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);

  assert.equal(typeof CD.ui.announce, 'function', 'CD.ui.announce is exported');
  assert.equal(typeof CD.ui.announcePolite, 'function', 'CD.ui.announcePolite is exported');
  assert.equal(typeof CD.ui.announceAssertive, 'function', 'CD.ui.announceAssertive is exported');

  assert.equal(CD.ui.announcePolite('Boiler ready'), true);
  assert.equal(CD.ui.announceAssertive('Low HP!'), true);
  assert.equal(CD.ui.announce('Status update', 'polite'), true);
  assert.equal(CD.ui.announce('Urgent alert', 'assertive'), true);

  assert.equal(log.length, 4);
  assert.equal(log[0].priority, 'polite');
  assert.equal(log[0].text, 'Boiler ready');
  assert.equal(log[1].priority, 'assertive');
  assert.equal(log[1].text, 'Low HP!');
  assert.equal(log[2].priority, 'polite');
  assert.equal(log[2].text, 'Status update');
  assert.equal(log[3].priority, 'assertive');
  assert.equal(log[3].text, 'Urgent alert');

  // Empty, whitespace-only, and falsy values are ignored
  for (const blank of ['', '   ', '\t\n', null, undefined, false]) {
    assert.equal(CD.ui.announcePolite(blank), false);
    assert.equal(CD.ui.announceAssertive(blank), false);
  }
  assert.equal(log.length, 4, 'empty/falsy messages emit nothing');

  // Fallback to announcer.announce when announcePolite/announceAssertive are absent
  const fallbackLog = [];
  ctx.ConductedA11yAnnouncer = {
    announce(text, priority) {
      fallbackLog.push({ text, priority });
      return true;
    },
  };
  assert.equal(CD.ui.announcePolite('Generic polite'), true);
  assert.equal(CD.ui.announceAssertive('Generic assertive'), true);
  assert.equal(fallbackLog.length, 2);
  assert.equal(fallbackLog[0].priority, 'polite');
  assert.equal(fallbackLog[1].priority, 'assertive');

  // Fallback to globalThis.ConductedA11yAnnouncer when window lacks it
  const globalLog = [];
  ctx.window = {};
  ctx.globalThis = {
    ConductedA11yAnnouncer: {
      announcePolite(text) { globalLog.push(text); return true; },
    },
  };
  assert.equal(CD.ui.announcePolite('Global fallback'), true);
  assert.equal(globalLog.length, 1);
  assert.equal(globalLog[0], 'Global fallback');

  // Throwing announcer never throws
  ctx.window = {
    ConductedA11yAnnouncer: {
      announcePolite() { throw new Error('dom boom'); },
      announceAssertive() { throw new Error('dom boom'); },
    },
  };
  assert.equal(CD.ui.announcePolite('Safe polite'), false);
  assert.equal(CD.ui.announceAssertive('Safe assertive'), false);

  // Missing window and globalThis announcers never throw
  ctx.window = null;
  ctx.globalThis = null;
  assert.equal(CD.ui.announcePolite('Missing announcer'), false);
  assert.equal(CD.ui.announceAssertive('Missing announcer'), false);
}

// 2. ActionMenu entry and cursor movement announcements
{
  const h = H.load({ seed: 202 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  const { sc, player } = makeBattleScene(h);
  const name = CD.train.name(player);

  const menu = new CD.battleScene.ActionMenu(sc, name);
  CD.engine.push(sc);
  CD.engine.push(menu);
  h.step(2);

  assert.equal(log.length, 1, 'ActionMenu enter emits one announcement');
  assert.equal(log[0].priority, 'polite');
  assert.equal(log[0].text, `What will ${name} do? FIGHT`);

  h.press('right', 2);
  assert.equal(log.length, 2);
  assert.equal(log[1].priority, 'polite');
  assert.equal(log[1].text, 'TRAINS');

  h.press('down', 2);
  assert.equal(log.length, 3);
  assert.equal(log[2].text, 'RUN');

  h.press('left', 2);
  assert.equal(log.length, 4);
  assert.equal(log[3].text, 'BAG');

  h.press('up', 2);
  assert.equal(log.length, 5);
  assert.equal(log[4].text, 'FIGHT');

  // Simultaneous horizontal + vertical input on the same frame emits one announcement
  CD.input.script('right', true);
  CD.input.script('down', true);
  h.step(1);
  CD.input.script('right', false);
  CD.input.script('down', false);
  h.step(2);
  assert.equal(log.length, 6, 'simultaneous diagonal input emits a single announcement');
  assert.equal(log[5].priority, 'polite');
  assert.equal(log[5].text, 'RUN');

  // Drawing frames must never emit additional announcements
  for (let i = 0; i < 5; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 6, 'ActionMenu draw/idle frames do not emit announcements');

  // Missing train name never emits "undefined"
  log.length = 0;
  const namelessMenu = new CD.battleScene.ActionMenu(sc, undefined);
  namelessMenu.enter();
  assert.equal(log.length, 1);
  assert.equal(log[0].text, 'FIGHT');
  assert.ok(!log[0].text.includes('undefined'), 'no undefined in ActionMenu speech');
}

// 3. MoveMenu entry, cursor movement, 0-PP warning, and missing-field guards
{
  const h = H.load({ seed: 203 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  const { sc, player } = makeBattleScene(h);

  // Set move 0 to 0 PP while move 1 still has PP > 0
  player.moves[0].pp = 0;
  const m0 = CD.moves.get(player.moves[0].name);
  const m1 = CD.moves.get(player.moves[1].name);
  const m2 = CD.moves.get(player.moves[2].name);

  const mm = new CD.battleScene.MoveMenu(player);
  CD.engine.push(sc);
  CD.engine.push(mm);
  h.step(2);

  assert.equal(log.length, 1, 'MoveMenu enter announces focused move');
  assert.equal(log[0].priority, 'polite');
  assert.equal(log[0].text, `${player.moves[0].name}, ${m0.type} type, 0 of ${player.moves[0].max} PP`);

  // Selecting a 0-PP move announces "No PP left!" once
  h.press('a', 1);
  assert.equal(log.length, 2, '0-PP selection announces warning once');
  assert.equal(log[1].priority, 'polite');
  assert.equal(log[1].text, 'No PP left!');

  // Subsequent update/draw frames while noPP banner is visible do not re-announce
  for (let i = 0; i < 10; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 2, 'noPP countdown and draw do not spam announcements');

  // Cursor movement announces move name, type, and PP
  h.press('right', 2);
  assert.equal(log.length, 3);
  assert.equal(log[2].text, `${player.moves[1].name}, ${m1.type} type, ${player.moves[1].pp} of ${player.moves[1].max} PP`);

  h.press('left', 2);
  h.press('down', 2);
  assert.equal(log.length, 5);
  assert.equal(log[4].text, `${player.moves[2].name}, ${m2.type} type, ${player.moves[2].pp} of ${player.moves[2].max} PP`);

  // Missing move metadata and non-finite PP never emit "undefined" or "NaN"
  log.length = 0;
  const oddTrain = { moves: [{ name: 'Mystery Move', pp: NaN, max: undefined }] };
  const oddMenu = new CD.battleScene.MoveMenu(oddTrain);
  oddMenu.enter();
  assert.equal(log.length, 1);
  assert.equal(log[0].text, 'Mystery Move');
  assert.ok(!log[0].text.includes('undefined') && !log[0].text.includes('NaN'));
}

// 4. Settled HP and low-HP transitions after hpTo (zero per-frame chatter)
{
  const h = H.load({ seed: 204 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  const { sc, player, enemy } = makeBattleScene(h);
  const playerName = CD.train.name(player);
  const enemyName = CD.train.name(enemy);
  const maxHp = player.stats.hp;

  // Normal damage on player -> polite settled HP, zero calls during ticks
  const midHp = Math.ceil(maxHp * 0.6);
  let tickCalls = 0;
  const frames = runGen(CD.battleScene.hpTo(sc, 0, midHp), () => {
    tickCalls += log.length;
  });
  assert.ok(frames >= 10, 'hpTo runs multi-frame drain animation');
  assert.equal(tickCalls, 0, 'hpTo emits zero announcements during per-frame animation ticks');
  assert.equal(log.length, 1, 'hpTo emits exactly one settled HP announcement');
  assert.equal(log[0].priority, 'polite');
  assert.equal(log[0].text, `${playerName} HP ${midHp} of ${maxHp}`);

  // Drain into low HP (<= 20% and > 0) -> assertive low-HP warning once
  log.length = 0;
  const lowHp = Math.max(1, Math.floor(maxHp / 5));
  let lowTickCalls = 0;
  runGen(CD.battleScene.hpTo(sc, 0, lowHp), () => {
    lowTickCalls += log.length;
  });
  assert.equal(lowTickCalls, 0, 'zero announcements during low-HP drain ticks');
  assert.equal(log.length, 1);
  assert.equal(log[0].priority, 'assertive');
  assert.equal(log[0].text, `Low HP! ${playerName} HP ${lowHp} of ${maxHp}`);

  // Player HP to 0 -> polite settled HP (not low-HP alert)
  log.length = 0;
  runGen(CD.battleScene.hpTo(sc, 0, 0));
  assert.equal(log.length, 1);
  assert.equal(log[0].priority, 'polite');
  assert.equal(log[0].text, `${playerName} HP 0 of ${maxHp}`);

  // Enemy HP drain -> polite settled percentage once, zero calls during ticks
  log.length = 0;
  const enemyTarget = Math.floor(enemy.stats.hp / 2);
  let enemyTickCalls = 0;
  runGen(CD.battleScene.hpTo(sc, 1, enemyTarget), () => {
    enemyTickCalls += log.length;
  });
  assert.equal(enemyTickCalls, 0, 'zero announcements during enemy hpTo ticks');
  assert.equal(log.length, 1);
  assert.equal(log[0].priority, 'polite');
  const expectedPct = Math.round((enemyTarget / enemy.stats.hp) * 100);
  assert.equal(log[0].text, `${enemyName} HP ${expectedPct}%`);

  // No-op drain (delta <= 0.01) emits nothing
  log.length = 0;
  runGen(CD.battleScene.hpTo(sc, 1, enemyTarget));
  assert.equal(log.length, 0, 'no-op hpTo emits nothing');
}

// 5. Status changes (playStatus and status clear via play)
{
  const h = H.load({ seed: 205 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  const { sc, player } = makeBattleScene(h);
  const playerName = CD.train.name(player);

  let midAnimCalls = 0;
  runGen(CD.battleScene.playStatus(sc, 0, 'brn'), frame => {
    if (frame > 1 && log.length > 1) midAnimCalls++;
  });
  assert.equal(midAnimCalls, 0, 'playStatus does not spam during VFX animation frames');
  assert.equal(log.length, 1);
  assert.equal(log[0].priority, 'polite');
  assert.equal(log[0].text, `${playerName} status: overheating`);

  // Status clear event via play()
  log.length = 0;
  const b = CD.battle.create([player], [sc.shown[1].t]);
  runGen(CD.battleScene.play(sc, b, [{ t: 'status', side: 0, st: null }]));
  assert.equal(log.length, 1);
  assert.equal(log[0].priority, 'polite');
  assert.equal(log[0].text, `${playerName} status cleared`);

  // Falsy status in playStatus emits nothing
  log.length = 0;
  runGen(CD.battleScene.playStatus(sc, 0, null));
  assert.equal(log.length, 0);
}

// 6. statBox level-up deltas (polite, zero draw chatter, guarded against missing fields)
{
  const h = H.load({ seed: 206 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  const { sc } = makeBattleScene(h);
  CD.engine.push(sc);

  const before = { hp: 32, atk: 16, def: 15, spd: 13, spc: 13 };
  const after = { hp: 35, atk: 18, def: 16, spd: 14, spc: 15 };
  const task = CD.engine.spawn(CD.battleScene.statBox(before, after), 'statbox-test');
  h.step(3);
  h.draw();
  h.draw();

  assert.equal(log.length, 1, 'statBox emits exactly one polite announcement on entry');
  assert.equal(log[0].priority, 'polite');
  assert.equal(
    log[0].text,
    'Level up stats: MAX HP 35 (+3), ATTACK 18 (+2), DEFENSE 16 (+1), SPEED 14 (+1), SPECIAL 15 (+2)'
  );

  // Dismiss statBox cleanly
  h.press('a', 15);
  assert.ok(task.done, 'statBox closes on A press');
  assert.equal(log.length, 1, 'dismissing statBox does not re-announce');

  // Partial/missing stats never emit "undefined" or "NaN"
  log.length = 0;
  const partialTask = CD.engine.spawn(CD.battleScene.statBox({ hp: 20 }, { hp: 23, atk: 10, def: NaN }), 'statbox-partial');
  h.step(2);
  assert.equal(log.length, 1);
  assert.equal(log[0].text, 'Level up stats: MAX HP 23 (+3), ATTACK 10');
  assert.ok(!log[0].text.includes('undefined') && !log[0].text.includes('NaN'));
  h.press('a', 15);
  assert.ok(partialTask.done);
}

console.log('copper-battle-a11y: ok');
