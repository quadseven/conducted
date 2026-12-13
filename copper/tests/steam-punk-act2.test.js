'use strict';
const assert = require('assert');
const H = require('./harness.js');

const REQUIRED_BADGES = ['harbor', 'voltage', 'boiler', 'piston', 'levitation'];

const h = H.load({ seed: 33 });
const C = h.CD;
C.newState();
C.state.party.push(C.train.make(1, 45));
C.overworld.enterMap('GhostSanctuary', 6, 3, 'up', { quiet: true });
C.engine.push(C.overworld.scene);
h.step(3);

let result = 'lose';
let battles = [];
C.battleScene.battle = function* (options) { battles.push(options); return result; };
function interact() {
  C.ow.player.dir = 'up';
  h.press('a', 3);
  assert(h.settle(), 'interaction finishes');
}

// Gated with neither Act 1 nor badges.
interact();
assert.strictEqual(battles.length, 0, 'Act 1 and five badges are required');

// Gated when Act 1 is incomplete even with all five badges.
C.state.badges = REQUIRED_BADGES.slice();
interact();
assert.strictEqual(battles.length, 0, 'Act 1 completion is required even with five badges');

// Gated when Act 1 is complete but any one of the five badges is missing.
C.state.flags.steamPunkAct1Complete = true;
for (const missing of REQUIRED_BADGES) {
  C.state.badges = REQUIRED_BADGES.filter(b => b !== missing);
  interact();
  assert.strictEqual(battles.length, 0, `missing ${missing} keeps Act 2 gated`);
}

// Starts battle when Act 1 and all five badges are present; loss stays retryable.
C.state.badges = REQUIRED_BADGES.slice();
interact();
assert.strictEqual(battles.length, 1, 'Act 2 encounter starts a battle when prerequisites are met');
assert.strictEqual(battles[0].trainer.name, 'BOSS GREASE');
assert(!C.state.flags.steamPunkAct2Complete, 'a loss does not set steamPunkAct2Complete');

// Retry and win: sets flag, survives save/load, and prevents repeat battles.
result = 'win';
interact();
assert.strictEqual(battles.length, 2, 'a loss permits a retry');
assert(C.state.flags.steamPunkAct2Complete, 'victory sets steamPunkAct2Complete');
assert(C.save.save().ok, 'save succeeds');
C.newState();
assert(C.save.load().ok, 'load succeeds');
assert(C.state.flags.steamPunkAct2Complete, 'steamPunkAct2Complete survives save/load');
C.overworld.enterMap('GhostSanctuary', 6, 3, 'up', { quiet: true });
interact();
assert.strictEqual(battles.length, 2, 'victory prevents a repeat battle with Boss Grease');
C.ow.player.x = 7;
interact();
assert.strictEqual(battles.length, 2, 'victory prevents a repeat battle with Cinder');

// Exercise the live battle scene and confirm it awards steamPunkAct2Complete.
const live = H.load({ seed: 37 });
const game = live.CD;
game.newState();
game.state.flags.steamPunkAct1Complete = true;
game.state.badges.push(...REQUIRED_BADGES);
const train = game.train.make(9, 85);
train.moves = [game.train.moveSlot('Torque Punch')];
game.state.party.push(train);
game.overworld.enterMap('GhostSanctuary', 6, 3, 'up', { quiet: true });
game.engine.push(game.overworld.scene);
live.step(3);
live.press('a', 3);
assert(live.until(() => game.state.flags.steamPunkAct2Complete, 20000, 'a'), 'live battle awards steamPunkAct2Complete');
assert.strictEqual(game.lastBattle.trainer.name, 'BOSS GREASE');
console.log('steam-punk-act2.test: ok');
