'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Mirrors commercialRe from copper/tests/special-areas.test.js plus Grand Transit's
// audited borrowed trainer, healer, building, and item strings.
const commercialRe = /victory road|mystery tower|weather institute|weather research|elite four|youngster joey|nurse joy|ash house|pokeball|pokemon/i;

function loadGrandTransitContext() {
  const ctx = {
    console: { log() {}, warn() {}, error() {} },
    Math,
    Date,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Set,
    Map,
    JSON,
    RegExp,
    Error,
    setTimeout() { return 0; },
    clearTimeout() {},
    requestAnimationFrame() { return 0; },
    InputHandler: class {},
    AudioManager: class { load() {} },
    DialogueBox: class { show() {} },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    document: {
      getElementById() { return null; },
      querySelector() { return null; },
      createElement() { return { getContext() { return null; } }; },
      addEventListener() {}
    },
    window: null
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const file of [
    'js/constants.js', 'js/utils.js', 'js/types.js', 'js/moves.js',
    'js/train-data.js', 'js/trainData.js', 'js/npcData.js', 'js/maps.js',
    'js/story.js', 'js/items.js', 'js/train.js', 'js/player.js',
    'js/map.js', 'js/ui.js', 'js/intro.js', 'js/world-maps.js', 'js/game.js'
  ]) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  }
  return ctx;
}

function collectDialogueLines(value, player) {
  const resolved = typeof value === 'function' ? value(player) : value;
  if (!Array.isArray(resolved)) return [];
  const out = [];
  for (const line of resolved) {
    if (typeof line === 'string') out.push(line);
    else if (line && typeof line === 'object') {
      if (line.speaker) out.push(String(line.speaker));
      if (line.text) out.push(String(line.text));
    }
  }
  return out;
}

const ctx = loadGrandTransitContext();

// 1. World maps: titles, building labels, NPC names, and all dialogue lines.
const mapAudit = vm.runInContext(`(() => {
  const strings = [];
  for (const [mapId, map] of Object.entries(WORLD_MAPS)) {
    if (map.name) strings.push({ where: mapId + '.name', text: String(map.name) });
    for (const dec of map.decorations || []) {
      if (dec && dec.label) strings.push({ where: mapId + '.decoration', text: String(dec.label) });
    }
    for (const npc of map.npcs || []) {
      if (npc.name) strings.push({ where: mapId + '.' + npc.id + '.name', text: String(npc.name) });
      for (const field of ['dialogue', 'defeatDialogue', 'blockedDialogue', 'retryDialogue', 'lossDialogue', 'revisitDialogue']) {
        if (npc[field]) {
          strings.push({ where: mapId + '.' + npc.id + '.' + field, raw: npc[field] });
        }
      }
    }
  }
  return {
    strings,
    hasVictoryRoadKey: Boolean(WORLD_MAPS.VictoryRoad),
    hasPowerPlantKey: Boolean(WORLD_MAPS.VictoryRoadPowerPlant),
    hasWeatherInstituteKey: Boolean(WORLD_MAPS.WeatherInstitute),
    hasRoute1TrainerId: Boolean(WORLD_MAPS.Route1 && WORLD_MAPS.Route1.npcs.some(n => n.id === 'route1_youngster_joey'))
  };
})()`, ctx);

assert.equal(mapAudit.hasVictoryRoadKey, true, 'Internal VictoryRoad map key preserved');
assert.equal(mapAudit.hasPowerPlantKey, true, 'Internal VictoryRoadPowerPlant map key preserved');
assert.equal(mapAudit.hasWeatherInstituteKey, true, 'Internal WeatherInstitute map key preserved');
assert.equal(mapAudit.hasRoute1TrainerId, true, 'Internal route1_youngster_joey NPC id preserved');

const samplePlayers = [{ storyFlags: {} }, { storyFlags: { gameComplete: true } }];
for (const entry of mapAudit.strings) {
  if (entry.text !== undefined) {
    assert.equal(commercialRe.test(entry.text), false, `Borrowed string at ${entry.where}: ${entry.text}`);
  } else {
    for (const samplePlayer of samplePlayers) {
      for (const line of collectDialogueLines(entry.raw, samplePlayer)) {
        assert.equal(commercialRe.test(line), false, `Borrowed dialogue at ${entry.where}: ${line}`);
      }
    }
  }
}

// 2. Game debug menu labels and power-plant warp gate dialogue.
const gameAudit = vm.runInContext(`(() => {
  const fakeGame = {
    player: { storyFlags: {} },
    state: null,
    dialogueShown: [],
    dialogueBox: { show(lines) { fakeGame.dialogueShown = lines; } }
  };
  Game.prototype.transitionToMap.call(fakeGame, { mapId: 'GrandTerminus' });
  const stubGame = Object.create(Game.prototype);
  // Read debugMenuOptions by invoking Game constructor with minimal canvas/audio/UI stubs.
  const prevCanvas = document.getElementById;
  const origInit = Game.prototype.init;
  Game.prototype.init = function() {};
  const instance = new Game({ getContext() { return {}; }, width: 800, height: 600, addEventListener() {} });
  Game.prototype.init = origInit;
  document.getElementById = prevCanvas;
  return {
    debugLabels: instance.debugMenuOptions.map(o => String(o.label)),
    gateLines: fakeGame.dialogueShown.map(l => (l.speaker || '') + ': ' + (l.text || ''))
  };
})()`, ctx);

assert.ok(gameAudit.debugLabels.length > 0, 'Debug menu options collected');
for (const label of gameAudit.debugLabels) {
  assert.equal(commercialRe.test(label), false, `Borrowed debug menu label: ${label}`);
}
assert.ok(gameAudit.gateLines.length > 0, 'GrandTerminus gate dialogue collected');
for (const line of gameAudit.gateLines) {
  assert.equal(commercialRe.test(line), false, `Borrowed gate dialogue: ${line}`);
}

// 3. Starter items, ITEMS registry, and rail mart stock.
const itemAudit = vm.runInContext(`(() => {
  const gameStub = { player: { party: [], items: {}, addTrain(t) { this.party.push(t); } } };
  const intro = new StarterSelection(gameStub);
  intro.phase = 'selection';
  intro.selection = 0;
  intro.confirmSelection();
  intro.confirm();
  const trainballDef = Items.get('trainball');
  const shopIds = Items.shopInventory().map(i => i.id);
  const itemNames = Object.values(ITEMS).map(i => i.name);
  return {
    starterItemKeys: Object.keys(gameStub.player.items),
    trainballCount: gameStub.player.items.trainball,
    hasPokeballKey: Object.prototype.hasOwnProperty.call(gameStub.player.items, 'pokeball'),
    trainballDef: trainballDef ? {
      name: trainballDef.name,
      kind: trainballDef.kind,
      catchMultiplier: trainballDef.catchMultiplier,
      usableInField: trainballDef.usableInField,
      usableInBattle: trainballDef.usableInBattle,
      sold: trainballDef.sold
    } : null,
    shopIds,
    itemNames
  };
})()`, ctx);

assert.equal(itemAudit.trainballCount, 5, 'Starter selection grants 5 trainballs');
assert.equal(itemAudit.hasPokeballKey, false, 'Starter selection does not set pokeball key');
for (const key of itemAudit.starterItemKeys) {
  assert.equal(commercialRe.test(key), false, `Borrowed starter item key: ${key}`);
}
assert.ok(itemAudit.trainballDef, 'Items.get("trainball") exists');
assert.equal(itemAudit.trainballDef.name, 'Trainball');
assert.equal(itemAudit.trainballDef.kind, 'capture');
assert.equal(itemAudit.trainballDef.catchMultiplier, 1);
assert.equal(itemAudit.trainballDef.usableInField, false);
assert.equal(itemAudit.trainballDef.usableInBattle, true);
assert.equal(itemAudit.trainballDef.sold, false);
assert.equal(itemAudit.shopIds.includes('trainball'), false, 'trainball is not sold in rail mart');
for (const name of itemAudit.itemNames) {
  assert.equal(commercialRe.test(name), false, `Borrowed item display name: ${name}`);
}

// 4. Player.fromJSON legacy pokeball -> trainball migration.
const migrationAudit = vm.runInContext(`(() => {
  const legacyOnly = Player.fromJSON({ items: { pokeball: 5, potion: 2 } });
  const bothPresent = Player.fromJSON({ items: { pokeball: 3, trainball: 2 } });
  const zeroLegacy = Player.fromJSON({ items: { pokeball: 0, potion: 1 } });
  return {
    legacyOnlyTrainball: legacyOnly.items.trainball,
    legacyOnlyHasPokeball: Object.prototype.hasOwnProperty.call(legacyOnly.items, 'pokeball'),
    bothPresentTrainball: bothPresent.items.trainball,
    bothPresentHasPokeball: Object.prototype.hasOwnProperty.call(bothPresent.items, 'pokeball'),
    zeroLegacyTrainball: zeroLegacy.items.trainball,
    zeroLegacyHasPokeball: Object.prototype.hasOwnProperty.call(zeroLegacy.items, 'pokeball')
  };
})()`, ctx);

assert.equal(migrationAudit.legacyOnlyTrainball, 5, 'Legacy pokeball count migrates to trainball');
assert.equal(migrationAudit.legacyOnlyHasPokeball, false, 'Legacy pokeball key deleted after migration');
assert.equal(migrationAudit.bothPresentTrainball, 5, 'Legacy pokeball and trainball counts are summed');
assert.equal(migrationAudit.bothPresentHasPokeball, false, 'Legacy pokeball key deleted when summed');
assert.equal(migrationAudit.zeroLegacyTrainball, undefined, 'Zero legacy pokeball does not create trainball');
assert.equal(migrationAudit.zeroLegacyHasPokeball, false, 'Zero legacy pokeball key still deleted');

console.log('Grand Transit original IP tests passed');
