// Focused tests for the 24-item catalog, obtainability, ESCAPE TICKET warp
// guards, SPARK COIL evolution, FULL OVERHAUL, MAX JUMP START, tonics, horns,
// coupling spheres, and RAIL MAP field use.
'use strict';
const assert = require('assert');
const H = require('./harness.js');

const ALLOWED_KINDS = new Set(['ball', 'heal', 'status', 'revive', 'field', 'evo', 'key']);
const LEGACY_IDS = [
  'trainball', 'greatball', 'ultraball', 'potion', 'superpotion',
  'antidote', 'burnheal', 'parlyzheal', 'awakening', 'fullheal',
  'revive', 'repel', 'escape', 'thunderstone', 'mapcase', 'pass',
];
const NEW_IDS = [
  'heavycouple', 'turbocouple', 'boilertonic', 'steamelixir',
  'fulloverhaul', 'maxjumpstart', 'superhorn', 'maxhorn',
];
const ALL_MARTS = [
  'HarborMart', 'VoltageMart', 'SteamspringMart', 'DieselMart',
  'MaglevMart', 'GraveyardMart', 'NuclearMart', 'SummitMart',
];

const shared = H.load();

function resetVm(h, seed) {
  const C = h.CD;
  while (C.engine.top()) C.engine.remove(C.engine.top());
  C.engine.tasks.length = 0;
  for (const b of C.input.BTNS) C.input.script(b, false);
  C.input.clearTouch();
  C.input.clear();
  C.input.update();
  C.input.swallow();
  h.store.clear();
  h.errors.length = 0;
  C.fx.a = 0;
  C.fx.color = '#000000';
  C.fx.flash = 0;
  C.fx.flashColor = '#ffffff';
  C.ow.locked = 0;
  C.ow.banner = null;
  C.ow.emotes.length = 0;
  C.ow.particles.length = 0;
  C.ow.queuedDir = null;
  C.ow.queuedAction = null;
  C.ow.npcs = [];
  C.ow.trainState = null;
  if (seed !== undefined) h.reseed(seed);
  return h;
}

function resetOverworld(h, mapId, x, y, dir, seed) {
  const C = h.CD;
  resetVm(h, seed);
  C.newState();
  C.state.flags.gotStarter = true;
  C.state.flags.gotDex = true;
  C.overworld.enterMap(mapId, x, y, dir || 'down', { quiet: true });
  C.engine.push(C.overworld.scene);
  h.step(2);
}

function readMartStock(h, martId) {
  const C = h.CD;
  resetOverworld(h, martId, 2, 3, 'left');
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), martId + ' opens BUY/SELL/QUIT menu');
  h.press('a', 4); // BUY
  assert(h.until(() => h.top() instanceof C.town.ShopList, 300), martId + ' opens ShopList');
  const stock = Array.from(h.top().ids);
  h.press('b', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 600, 'a'), martId + ' returns to menu');
  h.press('down', 2); h.press('down', 2); h.press('a', 4); // QUIT
  assert(h.settle(), martId + ' closes cleanly');
  return stock;
}

// 1. Catalog defines 24 valid, original railway-themed items and preserves all 16 legacy IDs
{
  const h = resetVm(shared, 11);
  const I = h.CD.items.I;
  const ids = Object.keys(I);
  assert.strictEqual(ids.length, 24, 'item catalog has 24 items');

  for (const id of LEGACY_IDS) assert(I[id], 'legacy item id preserved: ' + id);
  for (const id of NEW_IDS) assert(I[id], 'new item id present: ' + id);

  const EXPECTED_NAMES = {
    trainball: 'TRAINBALL', greatball: 'EXPRESSBALL', ultraball: 'FREIGHTBALL',
    heavycouple: 'HEAVY COUPLE', turbocouple: 'TURBO COUPLE',
    potion: 'POTION', superpotion: 'SUPER POTION', boilertonic: 'BOILER TONIC',
    steamelixir: 'STEAM ELIXIR', fulloverhaul: 'FULL OVERHAUL',
    antidote: 'DESCALER', burnheal: 'COOLANT', parlyzheal: 'RESET FUSE',
    awakening: 'WAKE BELL', fullheal: 'FULL SERVICE',
    revive: 'JUMP START', maxjumpstart: 'MAX JUMP START',
    repel: 'TRACK HORN', superhorn: 'SUPER HORN', maxhorn: 'MAX HORN',
    escape: 'ESCAPE TICKET', thunderstone: 'SPARK COIL',
    mapcase: 'RAIL MAP', pass: 'CONDUCTOR PASS',
  };
  const ASCII = /^[\x20-\x7e]+$/;
  for (const id of ids) {
    const it = I[id];
    assert.strictEqual(it.id, id);
    assert.strictEqual(it.name, EXPECTED_NAMES[id], id + ' has expected original railway-themed name');
    assert(ALLOWED_KINDS.has(it.kind), id + ' uses allowed kind ' + it.kind);
    assert(Number.isInteger(it.price) && it.price >= 0, id + ' has non-negative integer price');
    assert.strictEqual(typeof it.desc, 'string');
    assert(it.desc.length > 0 && ASCII.test(it.desc), id + ' has non-empty ASCII description');
  }
  assert.strictEqual(I.escape.fx.escape, true, 'ESCAPE TICKET has fx.escape = true');
}

// 2. All 24 items are obtainable through town marts or starter registration
{
  const h = resetVm(shared, 12);
  const C = h.CD;
  const obtainable = new Set();

  for (const martId of ALL_MARTS) {
    for (const id of readMartStock(h, martId)) {
      assert(C.items.get(id), martId + ' stocks known item ' + id);
      obtainable.add(id);
    }
  }

  // Exercise starter registration in CypressLab to verify key item grants
  resetVm(h);
  C.newState();
  C.state.flags.escorted = true;
  C.state.flags.labIntro = true;
  C.overworld.enterMap('CypressLab', 6, 4, 'up', { quiet: true });
  C.engine.push(C.overworld.scene);
  h.step(2);
  h.press('a', 8);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 1000, 'a'), 'starter confirm prompt shown');
  h.press('a', 8); // YES
  assert(h.settle(8000), 'starter sequence completes');
  assert.strictEqual(C.state.bag.pass, 1, 'starter registration grants CONDUCTOR PASS');
  assert.strictEqual(C.state.bag.mapcase, 1, 'starter registration grants RAIL MAP');
  for (const id of Object.keys(C.state.bag)) {
    if (C.state.bag[id] > 0) obtainable.add(id);
  }

  const allIds = Object.keys(C.items.I);
  const missing = allIds.filter(id => !obtainable.has(id));
  assert.strictEqual(missing.length, 0, 'every catalog item is obtainable; missing: ' + missing.join(', '));
}

// 3. ESCAPE TICKET warps to lastHeal from outdoor routes and rejects indoor or invalid locations
{
  const h = resetVm(shared, 13);
  const C = h.CD;

  // Valid outdoor use from Route1 via START -> BAG -> ESCAPE TICKET -> USE
  resetOverworld(h, 'Route1', 9, 20, 'up');
  C.state.party.push(C.train.make(1, 10));
  C.state.lastHeal = { map: 'HarborDepot', x: 5, y: 4 };
  C.state.bag = { escape: 2 };

  h.press('start', 6);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 300), 'START menu opens');
  const bagIdx = h.top().items.indexOf('BAG');
  assert(bagIdx >= 0, 'START menu lists BAG');
  for (let i = 0; i < bagIdx; i++) h.press('down', 2);
  h.press('a', 6); // open BAG
  assert(h.until(() => h.top() instanceof C.bagScreen.BagList, 300), 'BagList opens');
  h.press('a', 6); // select ESCAPE TICKET
  assert(h.until(() => h.top() instanceof C.ui.Choice, 300), 'USE/TOSS/CANCEL opens');
  h.press('a', 6); // USE
  assert(h.until(() => C.state.map === 'HarborDepot' && h.top() === C.overworld.scene && !C.ow.locked, 1500, 'a'), 'warped to lastHeal and closed menu cleanly');
  assert.strictEqual(C.state.x, 5, 'warped to lastHeal x');
  assert.strictEqual(C.state.y, 4, 'warped to lastHeal y');
  assert.strictEqual(C.state.bag.escape, 1, 'consumed 1 ESCAPE TICKET');

  // Rejected safely in indoor locations (starter house and depot) without consuming a ticket
  for (const [indoorMap, x, y] of [['PlayerHouse1F', 3, 5], ['PlayerHouse2F', 3, 4], ['HarborDepot', 5, 4]]) {
    resetOverworld(h, indoorMap, x, y, 'down');
    C.state.party.push(C.train.make(1, 10));
    C.state.lastHeal = { map: 'HarborDepot', x: 5, y: 4 };
    C.state.bag = { escape: 2 };
    C.overworld.script(C.bagScreen.fieldBag(), 'bag-indoor');
    assert(h.until(() => h.top() instanceof C.bagScreen.BagList, 300), indoorMap + ' BagList opens');
    h.press('a', 6); // select ESCAPE TICKET
    assert(h.until(() => h.top() instanceof C.ui.Choice, 300), indoorMap + ' item options open');
    h.press('a', 6); // USE
    assert(h.until(() => h.top() instanceof C.ui.TextBox, 300), indoorMap + ' shows rejection message');
    assert(h.topText().includes("isn't the time"), indoorMap + ' explains item cannot be used indoors');
    h.press('a', 6);
    assert(h.until(() => h.top() instanceof C.bagScreen.BagList, 300, 'a'), indoorMap + ' returns to BagList');
    h.press('b', 6);
    assert(h.settle(), indoorMap + ' closes bag cleanly');
    assert.strictEqual(C.state.map, indoorMap, indoorMap + ' did not warp');
    assert.strictEqual(C.state.bag.escape, 2, indoorMap + ' did not consume ESCAPE TICKET');
  }

  // Rejected safely when lastHeal points to a missing map (no uncaught exception)
  resetOverworld(h, 'Route1', 9, 20, 'up');
  C.state.party.push(C.train.make(1, 10));
  C.state.lastHeal = { map: 'NonExistentDepot', x: 1, y: 1 };
  C.state.bag = { escape: 1 };
  C.overworld.script(C.bagScreen.fieldBag(), 'bag-bad-heal');
  assert(h.until(() => h.top() instanceof C.bagScreen.BagList, 300));
  h.press('a', 6);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 300));
  h.press('a', 6);
  assert(h.until(() => h.top() instanceof C.ui.TextBox, 300));
  assert(h.topText().includes("isn't the time"), 'rejects invalid lastHeal safely');
  h.press('a', 6);
  assert(h.until(() => h.top() instanceof C.bagScreen.BagList, 300, 'a'));
  h.press('b', 6);
  assert(h.settle());
  assert.strictEqual(C.state.map, 'Route1');
  assert.strictEqual(C.state.bag.escape, 1);
}

// 4. SPARK COIL is stocked in MaglevMart and NuclearMart and evolves AMPEROAD into MEGAWATTAGE
{
  const h = resetVm(shared, 14);
  const C = h.CD;

  for (const martId of ['MaglevMart', 'NuclearMart']) {
    const stock = readMartStock(h, martId);
    assert(stock.includes('thunderstone'), martId + ' stocks thunderstone (SPARK COIL)');
  }

  resetOverworld(h, 'MaglevHeights', 9, 9, 'down');
  const amp = C.train.make(29, 25);
  assert.strictEqual(C.species.get(amp.id).name, 'AMPEROAD');
  assert.strictEqual(C.train.evolveTarget(amp, 'thunderstone'), 30, 'thunderstone targets MEGAWATTAGE');
  C.state.party.push(amp);
  C.state.bag = { thunderstone: 1 };

  C.overworld.script(C.bagScreen.useOn('thunderstone'), 'evo-use');
  assert(h.until(() => h.top() instanceof C.partyScreen.PartyList, 300), 'PartyList opens for SPARK COIL');
  h.press('a', 6); // choose AMPEROAD
  assert(h.until(() => C.state.party[0].id === 30 && !C.ow.locked && h.top() === C.overworld.scene, 2500, 'a'), 'AMPEROAD evolves into MEGAWATTAGE');
  assert.strictEqual(C.species.get(C.state.party[0].id).name, 'MEGAWATTAGE');
  assert(!C.state.bag.thunderstone, 'SPARK COIL is consumed on evolution');
}

// 5. FULL OVERHAUL heals full HP and clears status in one action in both field and battle
{
  const h = resetVm(shared, 15);
  const C = h.CD;

  // Field use: damaged + burned -> full HP and status cleared
  resetOverworld(h, 'Route1', 9, 20, 'up');
  const tr = C.train.make(1, 30);
  tr.hp = 5;
  tr.status = 'brn';
  C.state.party.push(tr);
  C.state.bag = { fulloverhaul: 3 };

  C.overworld.script(C.bagScreen.useOn('fulloverhaul'), 'field-overhaul-both');
  assert(h.until(() => h.top() instanceof C.partyScreen.PartyList, 300));
  h.press('a', 6);
  assert(h.settle(1000));
  assert.strictEqual(tr.hp, tr.stats.hp, 'FULL OVERHAUL restores full HP in field');
  assert.strictEqual(tr.status, null, 'FULL OVERHAUL clears status in field');
  assert.strictEqual(C.state.bag.fulloverhaul, 2, 'FULL OVERHAUL consumes 1 item');

  // Field use: full HP + paralyzed -> clears status
  tr.status = 'par';
  C.overworld.script(C.bagScreen.useOn('fulloverhaul'), 'field-overhaul-status');
  assert(h.until(() => h.top() instanceof C.partyScreen.PartyList, 300));
  h.press('a', 6);
  assert(h.settle(1000));
  assert.strictEqual(tr.status, null, 'FULL OVERHAUL clears status even at full HP');
  assert.strictEqual(C.state.bag.fulloverhaul, 1);

  // Field use: already healthy -> rejected without consuming
  C.overworld.script(C.bagScreen.useOn('fulloverhaul'), 'field-overhaul-noop');
  assert(h.until(() => h.top() instanceof C.partyScreen.PartyList, 300));
  h.press('a', 6);
  assert(h.until(() => h.top() instanceof C.ui.TextBox, 300));
  assert(h.topText().includes("won't have any effect"), 'FULL OVERHAUL rejects healthy train');
  h.press('a', 6);
  assert(h.until(() => h.top() instanceof C.partyScreen.PartyList, 300, 'a'));
  h.press('b', 6);
  assert(h.settle());
  assert.strictEqual(C.state.bag.fulloverhaul, 1, 'healthy rejection does not consume FULL OVERHAUL');

  // Battle use: heals full HP and clears status in one turn
  const me = C.train.make(1, 35, { moves: ['Ram'] });
  const foe = C.train.make(58, 5, { moves: ['Horn Honk'] });
  me.hp = 10;
  me.status = 'psn';
  const b = C.battle.create([me], [foe]);
  const ev = C.battle.runTurn(b, { kind: 'item', id: 'fulloverhaul', target: 0 }, { kind: 'move', i: 0 });
  assert.strictEqual(me.hp, me.stats.hp, 'FULL OVERHAUL restores full HP in battle');
  assert.strictEqual(me.status, null, 'FULL OVERHAUL clears status in battle');
  assert(ev.some(e => e.t === 'hp' && e.to === me.stats.hp), 'battle emits HP recovery event');
  assert(ev.some(e => e.t === 'status' && e.st === null), 'battle emits status clear event');
}

// 6. MAX JUMP START revives stalled trains to full HP in field and battle
{
  const h = resetVm(shared, 16);
  const C = h.CD;

  resetOverworld(h, 'Route1', 9, 20, 'up');
  const stalled = C.train.make(7, 30);
  stalled.hp = 0;
  stalled.status = 'brn';
  C.state.party.push(stalled);
  C.state.bag = { maxjumpstart: 2 };

  C.overworld.script(C.bagScreen.useOn('maxjumpstart'), 'field-maxjump');
  assert(h.until(() => h.top() instanceof C.partyScreen.PartyList, 300));
  h.press('a', 6);
  assert(h.settle(1000));
  assert.strictEqual(stalled.hp, stalled.stats.hp, 'MAX JUMP START revives to full HP in field');
  assert.strictEqual(stalled.status, null, 'MAX JUMP START clears lingering status');
  assert.strictEqual(C.state.bag.maxjumpstart, 1);

  // Battle use on a fainted reserve train
  const lead = C.train.make(1, 30, { moves: ['Ram'] });
  const reserve = C.train.make(4, 30, { moves: ['Spark'] });
  reserve.hp = 0;
  reserve.status = 'par';
  const foe = C.train.make(58, 5, { moves: ['Horn Honk'] });
  const b = C.battle.create([lead, reserve], [foe]);
  C.battle.runTurn(b, { kind: 'item', id: 'maxjumpstart', target: 1 }, { kind: 'move', i: 0 });
  assert.strictEqual(reserve.hp, reserve.stats.hp, 'MAX JUMP START revives reserve to full HP in battle');
  assert.strictEqual(reserve.status, null, 'MAX JUMP START clears reserve status in battle');
  // Battle use with an out-of-bounds target index is ignored safely without throwing TypeError
  {
    const solo = C.train.make(1, 30, { moves: ['Ram'] });
    const foe = C.train.make(58, 5, { moves: ['Horn Honk'] });
    const b = C.battle.create([solo], [foe]);
    const evHeal = C.battle.runTurn(b, { kind: 'item', id: 'fulloverhaul', target: 5 }, { kind: 'move', i: 0 });
    assert(!evHeal.some(e => e.t === 'text' && e.s.includes('FULL OVERHAUL')), 'missing target emits no FULL OVERHAUL text');
    const evRev = C.battle.runTurn(b, { kind: 'item', id: 'maxjumpstart', target: 5 }, { kind: 'move', i: 0 });
    assert(!evRev.some(e => e.t === 'text' && e.s.includes('MAX JUMP START')), 'missing target emits no MAX JUMP START text');
  }
}

// 7. BOILER TONIC, STEAM ELIXIR, SUPER HORN, MAX HORN, coupling spheres, and RAIL MAP
{
  const h = resetVm(shared, 17);
  const C = h.CD;

  // Mid/late-tier healing deltas: POTION (20) < SUPER POTION (50) < BOILER TONIC (100) < STEAM ELIXIR (200).
  // Use a high-HP train solely so neither heal clamps at max HP before the full delta is observed.
  resetOverworld(h, 'Route1', 9, 20, 'up');
  const tank = C.train.make(36, 100);
  const startHp = 10;
  assert(tank.stats.hp > startHp + 100 + 200, 'test train has enough max HP headroom to observe unclamped deltas');
  tank.hp = startHp;
  C.state.party.push(tank);
  C.state.bag = { boilertonic: 1, steamelixir: 1, repel: 1, superhorn: 1, maxhorn: 1, mapcase: 1 };

  C.overworld.script(C.bagScreen.useOn('boilertonic'), 'use-tonic');
  assert(h.until(() => h.top() instanceof C.partyScreen.PartyList, 300));
  h.press('a', 6);
  assert(h.settle(1000));
  const afterTonic = tank.hp;
  assert.strictEqual(afterTonic - startHp, 100, 'BOILER TONIC restores exactly +100 HP');
  assert(!C.state.bag.boilertonic);

  C.overworld.script(C.bagScreen.useOn('steamelixir'), 'use-elixir');
  assert(h.until(() => h.top() instanceof C.partyScreen.PartyList, 300));
  h.press('a', 6);
  assert(h.settle(1000));
  assert.strictEqual(tank.hp - afterTonic, 200, 'STEAM ELIXIR restores exactly +200 HP');
  assert(!C.state.bag.steamelixir);

  // Repel progression via fieldBag: TRACK HORN (100) < SUPER HORN (200) < MAX HORN (250) steps.
  const useFieldItem = (id) => {
    C.overworld.script(C.bagScreen.fieldBag(), 'bag-' + id);
    assert(h.until(() => h.top() instanceof C.bagScreen.BagList, 300));
    const idx = h.top().ids.indexOf(id);
    assert(idx >= 0, id + ' appears in BagList');
    for (let i = 0; i < idx; i++) h.press('down', 2);
    h.press('a', 6); // select item
    assert(h.until(() => h.top() instanceof C.ui.Choice, 300));
    h.press('a', 6); // USE
    assert(h.until(() => h.top() instanceof C.ui.TextBox, 300));
    const msg = h.topText();
    h.press('a', 6);
    assert(h.until(() => h.top() instanceof C.bagScreen.BagList, 300, 'a'));
    h.press('b', 6);
    assert(h.settle());
    return msg;
  };

  useFieldItem('repel');
  const baseSteps = C.state.repel;
  assert.strictEqual(baseSteps, 100, 'TRACK HORN sets base 100-step repel window');
  assert(!C.state.bag.repel);

  useFieldItem('superhorn');
  const superSteps = C.state.repel;
  assert.strictEqual(superSteps, 200, 'SUPER HORN doubles repel window to 200 steps');
  assert(superSteps > baseSteps, 'SUPER HORN lasts longer than TRACK HORN');
  assert(!C.state.bag.superhorn);

  useFieldItem('maxhorn');
  const maxSteps = C.state.repel;
  assert.strictEqual(maxSteps, 250, 'MAX HORN extends repel window to 250 steps');
  assert(maxSteps > superSteps, 'MAX HORN lasts longer than SUPER HORN');
  assert(!C.state.bag.maxhorn);

  // Repel suppresses lower-level wild encounters on Route1 tall grass
  const r1 = C.world.get('Route1');
  assert.strictEqual(C.encounters.check(r1, { g: 'tall' }), false, 'active MAX HORN blocks weaker wild trains');
  assert.strictEqual(C.state.repel, maxSteps - 1, 'encounter check decrements repel counter by 1');

  // RAIL MAP reports current stop without rejection and is not consumed
  const mapMsg = useFieldItem('mapcase');
  assert(mapMsg.includes('RAIL MAP'), 'RAIL MAP displays location info');
  assert.strictEqual(C.state.bag.mapcase, 1, 'RAIL MAP is a reusable key item');

  // Coupling sphere progression at full HP (catch formula: floor(catchRate * rate / 3)):
  // TRAINBALL (1.0x) < EXPRESSBALL (1.5x) < FREIGHTBALL (2.0x) < HEAVY COUPLE (2.5x) < TURBO COUPLE (3.5x).
  const wild = C.train.make(58, 20);
  const cr = C.species.get(wild.id).catchRate;
  const b = C.battle.create([C.train.make(1, 30)], [wild]);
  const expectedA = (mult) => Math.floor(cr * mult / 3);
  const ultraA = C.battle.catchRoll(b, C.items.get('ultraball').fx.rate).a;
  const heavyA = C.battle.catchRoll(b, C.items.get('heavycouple').fx.rate).a;
  const turboA = C.battle.catchRoll(b, C.items.get('turbocouple').fx.rate).a;
  assert.strictEqual(ultraA, expectedA(2), 'FREIGHTBALL uses 2.0x catch multiplier');
  assert.strictEqual(heavyA, expectedA(2.5), 'HEAVY COUPLE uses 2.5x catch multiplier');
  assert.strictEqual(turboA, expectedA(3.5), 'TURBO COUPLE uses 3.5x catch multiplier');
  assert(heavyA > ultraA, 'HEAVY COUPLE yields higher catch value than FREIGHTBALL');
  assert(turboA > heavyA, 'TURBO COUPLE yields higher catch value than HEAVY COUPLE');
}

console.log('items-mechanics.test: ok');
