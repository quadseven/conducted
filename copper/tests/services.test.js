// Headless tests for Copper town service scripts (copper/src/scripts/services.js)
// and town service logic (copper/src/game/town.js): depot nurses, storage
// terminals, mart clerks (buy/sell/insufficient funds/pricing/inventory/cancel),
// map interact handlers, and service UI rendering.
'use strict';
const assert = require('assert');
const H = require('./harness.js');

const h = H.load({ seed: 23 });
const C = h.CD;
const W = C.world;

const DEPOT_MAPS = [
  'HarborDepot',
  'VoltageDepot',
  'SteamspringDepot',
  'DieselDepot',
  'MaglevDepot',
  'GraveyardDepot',
  'NuclearDepot',
  'SummitDepot',
];

const MART_MAPS = [
  'HarborMart',
  'VoltageMart',
  'SteamspringMart',
  'DieselMart',
  'MaglevMart',
  'GraveyardMart',
  'NuclearMart',
  'SummitMart',
];

function resetStack() {
  while (C.engine.top() && C.engine.top() !== C.overworld.scene) {
    C.engine.remove(C.engine.top());
  }
}

function enterClean(mapId, x, y, dir, opts) {
  opts = opts || {};
  resetStack();
  C.newState();
  C.state.flags.gotStarter = true;
  const party = opts.party || [C.train.make(1, 10)];
  for (const t of party) C.state.party.push(t);
  if (opts.money !== undefined) C.state.money = opts.money;
  if (opts.bag) Object.assign(C.state.bag, opts.bag);
  if (opts.box) for (const t of opts.box) C.state.box.push(t);
  C.overworld.enterMap(mapId, x, y, dir, { quiet: true });
  if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
  h.step(2);
}

function countOpaque(surf) {
  const data = surf.data;
  let n = 0;
  for (let i = 0; i < data.length; i++) if ((data[i] >>> 24) !== 0) n++;
  return n;
}

function runGeneratorAndCaptureText(gen) {
  let sawText = null;
  C.engine.spawn(gen, 'test-interact');
  assert(
    h.until(() => {
      const t = h.topText();
      if (t) { sawText = t; return true; }
      return false;
    }, 300),
    'expected dialogue TextBox to open'
  );
  assert(h.settle(1000), 'dialogue generator should settle cleanly');
  return sawText;
}

// ---- 1. Service registrations and map interact handlers (services.js) ----
{
  for (const mapId of DEPOT_MAPS) {
    const m = W.get(mapId);
    assert(Array.isArray(m.npcs) && m.npcs.length >= 2, `${mapId} defines nurse and staff NPCs`);
    const nurse = m.npcs.find(n => n.sprite === 'nurse');
    assert(nurse && typeof nurse.talk === 'function', `${mapId} has nurse with talk()`);
    const others = m.npcs.filter(n => n !== nurse);
    for (const n of others) {
      assert(typeof n.text === 'string' && n.text.length > 0, `${mapId} NPC ${n.id} has dialogue text`);
    }
    assert.strictEqual(typeof m.interact, 'function', `${mapId} defines interact()`);
    assert.strictEqual(m.interact(0, 0, null), null, `${mapId} interact(null) returns null`);
    assert.strictEqual(m.interact(0, 0, { ch: '.' }), null, `${mapId} interact('.') returns null`);

    const qGen = m.interact(0, 0, { ch: 'Q' });
    assert(qGen && typeof qGen.next === 'function', `${mapId} interact('Q') returns storage generator`);
    const hGen = m.interact(0, 0, { ch: 'H' });
    assert(hGen && typeof hGen.next === 'function', `${mapId} interact('H') returns restoration bay generator`);
  }

  // Exercise HarborDepot and a regional depot 'H' restoration bay dialogue
  enterClean('HarborDepot', 5, 4, 'up');
  const harborBayText = runGeneratorAndCaptureText(W.get('HarborDepot').interact(4, 1, { ch: 'H' }));
  assert(harborBayText.includes('restoration bay'), 'HarborDepot H tile describes restoration bay');
  const voltageBayText = runGeneratorAndCaptureText(W.get('VoltageDepot').interact(4, 1, { ch: 'H' }));
  assert(voltageBayText.includes('restoration bay'), 'VoltageDepot H tile describes restoration bay');

  for (const mapId of MART_MAPS) {
    const m = W.get(mapId);
    assert(Array.isArray(m.npcs) && m.npcs.length >= 2, `${mapId} defines clerk and shopper NPCs`);
    const clerk = m.npcs.find(n => n.sprite === 'clerk');
    assert(clerk && typeof clerk.talk === 'function', `${mapId} has clerk with talk()`);
    const shoppers = m.npcs.filter(n => n !== clerk);
    for (const n of shoppers) {
      assert(typeof n.text === 'string' && n.text.length > 0, `${mapId} NPC ${n.id} has dialogue text`);
    }
    assert.strictEqual(typeof m.interact, 'function', `${mapId} defines interact()`);
    assert.strictEqual(m.interact(0, 0, null), null, `${mapId} interact(null) returns null`);
    assert.strictEqual(m.interact(0, 0, { ch: '.' }), null, `${mapId} interact('.') returns null`);
    const eGen = m.interact(0, 0, { ch: 'E' });
    assert(eGen && typeof eGen.next === 'function', `${mapId} interact('E') returns shelf dialogue generator`);
  }

  // Exercise HarborMart and regional mart 'E' shelf dialogue
  enterClean('HarborMart', 3, 5, 'right');
  const harborShelfText = runGeneratorAndCaptureText(W.get('HarborMart').interact(4, 5, { ch: 'E' }));
  assert(harborShelfText.includes('Shelves'), 'HarborMart E tile describes shelves');
  const summitShelfText = runGeneratorAndCaptureText(W.get('SummitMart').interact(4, 5, { ch: 'E' }));
  assert(summitShelfText.includes('Shelves'), 'SummitMart E tile describes shelves');

  // Every mart clerk opens ShopList with valid, non-key, positive-priced items
  for (const mapId of MART_MAPS) {
    enterClean(mapId, 2, 3, 'left');
    h.press('a', 4);
    assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), `${mapId} clerk opens BUY/SELL/QUIT`);
    h.press('a', 4); // BUY
    assert(h.until(() => h.top() instanceof C.town.ShopList, 300), `${mapId} opens ShopList`);
    const stock = h.top().ids;
    assert(stock.length >= 6, `${mapId} stocks at least 6 items`);
    for (const id of stock) {
      const item = C.items.get(id);
      assert(item, `${mapId} stock item '${id}' exists in CD.items`);
      assert(item.price > 0, `${mapId} stock item '${id}' has positive price`);
      assert.notStrictEqual(item.kind, 'key', `${mapId} stock item '${id}' is not a key item`);
    }
    h.press('b', 4);
    assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), `${mapId} returns to main mart menu`);
    h.press('down', 2); h.press('down', 2); h.press('a', 4); // QUIT
    assert(h.settle(800), `${mapId} closes cleanly`);
  }
}

// ---- 2. Direct CD.town accounting helpers (spend, buy, sell) ----
{
  enterClean('HarborMart', 2, 3, 'left', { money: 500, bag: { pass: 1 } });

  // spend()
  assert.strictEqual(C.town.spend(-10), false, 'spend rejects negative amounts');
  assert.strictEqual(C.state.money, 500, 'money unchanged after negative spend');
  assert.strictEqual(C.town.spend(501), false, 'spend rejects amount exceeding balance');
  assert.strictEqual(C.state.money, 500, 'money unchanged after over-budget spend');
  assert.strictEqual(C.town.spend(200), true, 'spend deducts valid amount');
  assert.strictEqual(C.state.money, 300, 'money updated after spend');
  assert.strictEqual(C.town.spend(300), true, 'spend allows exact balance');
  assert.strictEqual(C.state.money, 0, 'money reaches zero on exact spend');

  // buy()
  C.state.money = 500;
  assert.strictEqual(C.town.buy('__no_such_item__', 1), false, 'buy rejects unknown item');
  assert.strictEqual(C.town.buy('trainball', 0), false, 'buy rejects qty < 1');
  assert.strictEqual(C.town.buy('trainball', 3), false, 'buy rejects insufficient funds atomically');
  assert.strictEqual(C.state.money, 500, 'money unchanged after failed buy');
  assert.strictEqual(C.state.bag.trainball, undefined, 'bag unchanged after failed buy');
  assert.strictEqual(C.town.buy('trainball', 2), true, 'buy succeeds with sufficient funds');
  assert.strictEqual(C.state.money, 100, 'buy deducts price * qty');
  assert.strictEqual(C.state.bag.trainball, 2, 'buy adds qty to bag');

  // sell()
  assert.strictEqual(C.town.sell('__no_such_item__', 1), false, 'sell rejects unknown item');
  assert.strictEqual(C.town.sell('pass', 1), false, 'sell refuses key items');
  assert.strictEqual(C.state.bag.pass, 1, 'key item remains in bag');
  assert.strictEqual(C.town.sell('trainball', 3), false, 'sell rejects qty exceeding owned count');
  assert.strictEqual(C.town.sell('trainball', 1), true, 'partial sell succeeds');
  assert.strictEqual(C.state.bag.trainball, 1, 'partial sell decrements bag count');
  assert.strictEqual(C.state.money, 200, 'partial sell credits half price');
  assert.strictEqual(C.town.sell('trainball', 1), true, 'selling last item succeeds');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(C.state.bag, 'trainball'), false, 'selling all removes key from bag');
  assert.strictEqual(C.state.money, 300, 'full-stack sell credits half price');
}

// ---- 3. Depot nurse flows: decline, heal (HP/PP/status), lastHeal ----
{
  const t1 = C.train.make(1, 10);
  const t2 = C.train.make(4, 10);
  t1.hp = 3;
  t1.status = 'brn';
  t1.moves[0].pp = 1;
  t2.hp = 0; // fainted
  t2.status = 'psn';
  t2.moves[0].pp = 0;

  enterClean('HarborDepot', 5, 3, 'up', { party: [t1, t2] });
  C.state.lastHeal = { map: 'PistonTown', x: 1, y: 1 };

  // Decline service (NO)
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'HarborDepot nurse prompts YES/NO');
  h.press('down', 2); // NO
  h.press('a', 4);
  assert(h.settle(800), 'HarborDepot nurse decline settles cleanly');
  assert.strictEqual(t1.hp, 3, 'declining nurse preserves injured HP');
  assert.strictEqual(t1.status, 'brn', 'declining nurse preserves status');
  assert.strictEqual(t1.moves[0].pp, 1, 'declining nurse preserves drained PP');
  assert.strictEqual(t2.hp, 0, 'declining nurse preserves fainted state');
  assert.strictEqual(C.state.lastHeal.map, 'PistonTown', 'declining nurse does not update lastHeal');

  // Accept service (YES)
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'HarborDepot nurse prompts YES/NO again');
  h.press('a', 4); // YES
  assert(h.until(() => C.ow.locked === 0 && h.top() === C.overworld.scene, 1500, 'a'), 'HarborDepot nurse finishes healing');
  assert.strictEqual(t1.hp, t1.stats.hp, 'nurse restores full HP to injured train');
  assert.strictEqual(t1.status, null, 'nurse clears status on injured train');
  assert.strictEqual(t1.moves[0].pp, t1.moves[0].max, 'nurse restores full PP');
  assert.strictEqual(t2.hp, t2.stats.hp, 'nurse revives and heals fainted train');
  assert.strictEqual(t2.status, null, 'nurse clears status on fainted train');
  assert.strictEqual(t2.moves[0].pp, t2.moves[0].max, 'nurse restores zero PP to max');
  assert.strictEqual(C.state.lastHeal.map, 'HarborDepot', 'HarborDepot nurse sets lastHeal.map');
  assert.strictEqual(C.state.lastHeal.x, 5, 'HarborDepot nurse sets lastHeal.x');
  assert.strictEqual(C.state.lastHeal.y, 4, 'HarborDepot nurse sets lastHeal.y');
  const hdNurse = C.ow.npcs.find(n => n.id === 'hdNurse');
  assert.strictEqual(hdNurse.dir, 'down', 'nurse faces down after healing');

  // Verify regional depot (SummitDepot) also heals and records its own lastHeal coordinates
  const t3 = C.train.make(7, 12);
  t3.hp = 1;
  t3.status = 'par';
  t3.moves[0].pp = 0;
  enterClean('SummitDepot', 5, 3, 'up', { party: [t3] });
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'SummitDepot nurse prompts YES/NO');
  h.press('a', 4); // YES
  assert(h.until(() => C.ow.locked === 0 && h.top() === C.overworld.scene, 1500, 'a'), 'SummitDepot nurse finishes healing');
  assert.strictEqual(t3.hp, t3.stats.hp, 'SummitDepot nurse restores HP');
  assert.strictEqual(t3.status, null, 'SummitDepot nurse clears status');
  assert.strictEqual(t3.moves[0].pp, t3.moves[0].max, 'SummitDepot nurse restores PP');
  assert.strictEqual(C.state.lastHeal.map, 'SummitDepot', 'SummitDepot nurse sets lastHeal.map');
  assert.strictEqual(C.state.lastHeal.x, 5, 'SummitDepot nurse sets lastHeal.x');
  assert.strictEqual(C.state.lastHeal.y, 3, 'SummitDepot nurse sets lastHeal.y');
}

// ---- 4. Depot storage terminal flows (empty, guards, deposit, withdraw, draw, cancel) ----
{
  const lead = C.train.make(1, 10);
  enterClean('HarborDepot', 9, 2, 'up', { party: [lead], box: [] });

  // Open storage terminal via 'Q' tile interaction
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'HarborDepot terminal opens WITHDRAW/DEPOSIT/LOG OFF');

  // WITHDRAW on empty box
  h.press('a', 4);
  let sawEmpty = false;
  assert(h.until(() => {
    const txt = h.topText();
    if (txt && txt.includes('no trains in storage')) sawEmpty = true;
    return h.top() instanceof C.ui.Choice;
  }, 400, 'a'), 'empty box withdraw returns to menu');
  assert(sawEmpty, 'empty box withdraw notifies player');

  // DEPOSIT with only 1 train in party
  h.press('down', 2); h.press('a', 4); // DEPOSIT
  let sawLast = false;
  assert(h.until(() => {
    const txt = h.topText();
    if (txt && txt.includes("can't deposit your last train")) sawLast = true;
    return h.top() instanceof C.ui.Choice;
  }, 400, 'a'), 'single-train deposit guard returns to menu');
  assert(sawLast, 'single-train deposit guard notifies player');

  // Add a fainted second train: trying to deposit the only healthy train must be blocked
  const fainted = C.train.make(4, 10);
  fainted.hp = 0;
  C.state.party.push(fainted);

  h.press('down', 2); h.press('a', 4); // DEPOSIT
  assert(h.until(() => h.top() && h.top() !== C.overworld.scene && !(h.top() instanceof C.ui.Choice), 300), 'party picker opens for deposit');
  // First cancel deposit picker with B
  h.press('b', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'cancelling deposit returns to storage menu');
  assert.strictEqual(C.state.party.length, 2, 'cancelling deposit keeps party intact');
  assert.strictEqual(C.state.box.length, 0, 'cancelling deposit keeps box empty');

  // Try to deposit index 0 (the only able train) -> blocked
  h.press('down', 2); h.press('a', 4); // DEPOSIT
  assert(h.until(() => h.top() && !(h.top() instanceof C.ui.Choice) && !(h.top() instanceof C.ui.TextBox), 300), 'party picker opens');
  h.press('a', 4); // pick index 0 (healthy lead)
  let sawAble = false;
  assert(h.until(() => {
    const txt = h.topText();
    if (txt && txt.includes('at least one train that can run')) sawAble = true;
    return h.top() instanceof C.ui.Choice;
  }, 400, 'a'), 'able-train guard returns to menu');
  assert(sawAble, 'depositing only able train is blocked');
  assert.strictEqual(C.state.party.length, 2, 'blocked deposit leaves party unchanged');

  // Deposit index 1 (the fainted train) -> succeeds
  h.press('down', 2); h.press('a', 4); // DEPOSIT
  assert(h.until(() => h.top() && !(h.top() instanceof C.ui.Choice) && !(h.top() instanceof C.ui.TextBox), 300), 'party picker opens for valid deposit');
  h.press('down', 2); h.press('a', 4); // pick index 1
  assert(h.until(() => h.top() instanceof C.ui.Choice, 500, 'a'), 'valid deposit returns to storage menu');
  assert.strictEqual(C.state.party.length, 1, 'deposited train removed from party');
  assert.strictEqual(C.state.box.length, 1, 'deposited train added to box');
  assert.strictEqual(C.state.box[0].uid, fainted.uid, 'box holds the deposited train');

  // Full party withdraw guard (pad party to 6)
  while (C.state.party.length < 6) C.state.party.push(C.train.make(7, 8));
  h.press('a', 4); // WITHDRAW
  let sawFull = false;
  assert(h.until(() => {
    const txt = h.topText();
    if (txt && txt.includes('party is full')) sawFull = true;
    return h.top() instanceof C.ui.Choice;
  }, 400, 'a'), 'full party withdraw guard returns to menu');
  assert(sawFull, 'full party withdraw notifies player');

  // Make room in party and test BoxList draw, cursor navigation, B cancel, and withdraw
  C.state.party.length = 1;
  h.press('a', 4); // WITHDRAW
  assert(h.until(() => h.top() instanceof C.town.BoxList, 300), 'BoxList opens for withdraw');
  const boxScreen = h.draw();
  assert(countOpaque(boxScreen) > 0, 'BoxList.draw renders non-empty framebuffer');
  h.press('down', 2); // move to CANCEL row
  assert.strictEqual(h.top().i, 1, 'BoxList cursor moves down to CANCEL');
  h.draw(); // draw with CANCEL highlighted
  h.press('up', 2); // back to train 0
  assert.strictEqual(h.top().i, 0, 'BoxList cursor moves back up');
  h.press('b', 4); // cancel withdraw
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'BoxList B cancel returns to storage menu');
  assert.strictEqual(C.state.box.length, 1, 'cancelled withdraw leaves box unchanged');

  // Withdraw the stored train
  h.press('a', 4); // WITHDRAW
  assert(h.until(() => h.top() instanceof C.town.BoxList, 300), 'BoxList re-opens');
  h.press('a', 4); // select train 0
  assert(h.until(() => h.top() instanceof C.ui.Choice, 500, 'a'), 'withdraw returns to storage menu');
  assert.strictEqual(C.state.box.length, 0, 'withdrawn train removed from box');
  assert.strictEqual(C.state.party.length, 2, 'withdrawn train rejoined party');
  assert.strictEqual(C.state.party[1].uid, fainted.uid, 'withdrawn train matches stored uid');

  // LOG OFF
  h.press('down', 2); h.press('down', 2); h.press('a', 4);
  assert(h.settle(800), 'storage terminal logs off cleanly');
}

// ---- 5. Mart flows: buy, insufficient funds, qty controls/limits, sell, prices, cancel, draw ----
{
  enterClean('HarborMart', 2, 3, 'left', { money: 50, bag: { pass: 1 } });

  // Open mart menu
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'HarborMart clerk opens BUY/SELL/QUIT');

  // 5a. BUY with insufficient funds (50 < 200 for trainball)
  h.press('a', 4); // BUY
  assert(h.until(() => h.top() instanceof C.town.ShopList, 300), 'HarborMart opens buy ShopList');
  assert.strictEqual(h.top().price('trainball'), 200, 'ShopList buy price matches item price');
  assert(countOpaque(h.draw()) > 0, 'ShopList.draw (buy mode) renders framebuffer');
  h.press('a', 4); // attempt to buy trainball
  let sawNoMoney = false;
  assert(h.until(() => {
    const txt = h.topText();
    if (txt && txt.includes("don't have enough money")) sawNoMoney = true;
    return h.top() instanceof C.town.ShopList;
  }, 500, 'a'), 'insufficient funds returns to ShopList');
  assert(sawNoMoney, 'insufficient funds message shown');
  assert.strictEqual(C.state.money, 50, 'money unchanged on insufficient funds');
  assert.strictEqual(C.state.bag.trainball, undefined, 'bag unchanged on insufficient funds');

  // 5b. BUY quantity cap at 99, qty navigation (+10/-10/+1/-1), Qty.draw, and B cancel
  C.state.money = 100000;
  h.press('a', 4); // select trainball -> opens Qty
  assert(h.until(() => h.top() && h.top().max === 99, 300), 'Qty caps max purchase at 99');
  assert(countOpaque(h.draw()) > 0, 'Qty.draw renders framebuffer');
  h.press('right', 2);
  assert.strictEqual(h.top().n, 11, 'Qty right adds 10');
  h.press('left', 2);
  assert.strictEqual(h.top().n, 1, 'Qty left subtracts 10 clamped to 1');
  h.press('down', 2);
  assert.strictEqual(h.top().n, 99, 'Qty down from 1 wraps to max');
  h.press('up', 2);
  assert.strictEqual(h.top().n, 1, 'Qty up from max wraps to 1');
  h.press('b', 4); // cancel Qty
  assert(h.until(() => h.top() instanceof C.town.ShopList, 300), 'Qty B cancel returns to ShopList');
  assert.strictEqual(C.state.money, 100000, 'cancelling Qty leaves money unchanged');

  // 5c. BUY affordable max cap, confirm NO, then confirm YES
  C.state.money = 650; // enough for 3 trainballs (200 each)
  h.press('a', 4); // select trainball
  assert(h.until(() => h.top() && h.top().max === 3, 300), 'Qty caps max to floor(money / price)');
  h.press('up', 2); // n = 2
  h.press('a', 4); // confirm qty -> YES/NO prompt
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'buy confirmation prompt opens');
  h.press('down', 2); h.press('a', 4); // NO
  assert(h.until(() => h.top() instanceof C.town.ShopList, 400, 'a'), 'declining buy returns to ShopList');
  assert.strictEqual(C.state.money, 650, 'declining buy preserves money');
  assert.strictEqual(C.state.bag.trainball, undefined, 'declining buy preserves bag');

  h.press('a', 4); // select trainball again
  assert(h.until(() => h.top() && h.top().max === 3, 300), 'Qty re-opens');
  h.press('up', 2); // n = 2
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'buy confirmation opens');
  h.press('a', 4); // YES
  assert(h.until(() => h.top() instanceof C.town.ShopList, 500, 'a'), 'confirmed buy returns to ShopList');
  assert.strictEqual(C.state.money, 250, 'confirmed buy deducts 2 * 200');
  assert.strictEqual(C.state.bag.trainball, 2, 'confirmed buy adds 2 trainballs');

  // Exit BUY back to BUY/SELL/QUIT
  h.press('b', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'B exits buy ShopList to main mart menu');

  // 5d. SELL when bag only has key items (pass)
  delete C.state.bag.trainball;
  h.press('down', 2); h.press('a', 4); // SELL
  let sawNothingToSell = false;
  assert(h.until(() => {
    const txt = h.topText();
    if (txt && txt.includes("don't have anything I can buy")) sawNothingToSell = true;
    return h.top() instanceof C.ui.Choice;
  }, 400, 'a'), 'key-only bag sell returns to main mart menu');
  assert(sawNothingToSell, 'key-only bag notifies player nothing can be sold');

  // 5e. SELL with mixed bag: key item excluded, half pricing, draw, cancel, confirm NO & YES, stack deletion
  C.state.money = 100;
  C.state.bag.trainball = 3;
  C.state.bag.potion = 1;
  h.press('down', 2); h.press('a', 4); // SELL
  assert(h.until(() => h.top() instanceof C.town.ShopList, 300), 'SELL opens ShopList');
  const sellList = h.top();
  assert.strictEqual(sellList.mode, 'sell', 'ShopList is in sell mode');
  assert(!sellList.ids.includes('pass'), 'sell ShopList excludes key item pass');
  assert.deepStrictEqual(Array.from(sellList.ids), ['trainball', 'potion'], 'sell ShopList lists sellable bag items');
  assert.strictEqual(sellList.price('trainball'), 100, 'sell price is half of 200');
  assert.strictEqual(sellList.price('potion'), 150, 'sell price is half of 300');
  assert(countOpaque(h.draw()) > 0, 'ShopList.draw (sell mode) renders framebuffer');

  // Select trainball, cancel Qty with B
  h.press('a', 4);
  assert(h.until(() => h.top() && h.top().max === 3, 300), 'sell Qty opens with bag count as max');
  h.press('b', 4);
  assert(h.until(() => h.top() instanceof C.town.ShopList, 300), 'sell Qty B cancel returns to ShopList');
  assert.strictEqual(C.state.bag.trainball, 3, 'cancelling sell Qty keeps bag intact');

  // Select trainball, qty 2, confirm NO
  h.press('a', 4);
  assert(h.until(() => h.top() && h.top().max === 3, 300), 'sell Qty re-opens');
  h.press('up', 2); // n = 2
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'sell confirmation prompt opens');
  h.press('down', 2); h.press('a', 4); // NO
  assert(h.until(() => h.top() instanceof C.town.ShopList, 400, 'a'), 'declining sell returns to ShopList');
  assert.strictEqual(C.state.bag.trainball, 3, 'declining sell preserves bag');
  assert.strictEqual(C.state.money, 100, 'declining sell preserves money');

  // Select trainball, qty 2, confirm YES (partial sell)
  h.press('a', 4);
  assert(h.until(() => h.top() && h.top().max === 3, 300), 'sell Qty opens for partial sell');
  h.press('up', 2); // n = 2
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'sell confirmation opens');
  h.press('a', 4); // YES
  assert(h.until(() => h.top() instanceof C.town.ShopList, 400, 'a'), 'partial sell returns to ShopList');
  assert.strictEqual(C.state.bag.trainball, 1, 'partial sell decrements trainball count to 1');
  assert.strictEqual(C.state.money, 300, 'partial sell adds 2 * 100 to money');

  // Select potion (second item), qty 1, confirm YES (full-stack sell deletes key)
  h.press('down', 2); // potion
  h.press('a', 4);
  assert(h.until(() => h.top() && h.top().max === 1, 300), 'sell Qty opens for potion');
  h.press('a', 4); // qty 1
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'potion sell confirmation opens');
  h.press('a', 4); // YES
  assert(h.until(() => h.top() instanceof C.town.ShopList, 400, 'a'), 'potion sell returns to ShopList');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(C.state.bag, 'potion'), false, 'selling full stack removes potion from bag');
  assert.strictEqual(C.state.money, 450, 'potion sell adds 150 to money');

  // Exit SELL via CANCEL row and QUIT mart
  h.press('down', 2); // CANCEL row (only trainball left)
  h.press('a', 4);
  assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), 'CANCEL row exits sell ShopList');
  h.press('down', 2); h.press('down', 2); h.press('a', 4); // QUIT
  assert(h.settle(800), 'HarborMart QUIT settles cleanly');
}

// ---- 6. Depot nurse timing (steam before heal, exact jingleSeconds wait) and bay ceremony ----
{
  const runNurseCheck = (reducedMotion, mapId, startX, startY) => {
    const t1 = C.train.make(1, 10);
    const t2 = C.train.make(4, 10);
    t1.hp = 2;
    t2.hp = 1;
    enterClean(mapId, startX, startY, 'up', { party: [t1, t2] });
    h.ctx.matchMedia = q => ({ matches: !!reducedMotion && q === '(prefers-reduced-motion: reduce)', media: q });

    const origSfx = C.audio.sfx;
    const origJingle = C.audio.jingle;
    const steamFrames = [];
    let healJingleFrame = null;
    let turnedDownFrame = null;
    let sawBay = null;
    let maxParticles = 0;
    let maxFlash = 0;
    const healSnapshots = [];
    const nurseNpc = C.ow.npcs.find(n => n.sprite === 'nurse');

    C.audio.sfx = (name, arg) => {
      if (name === 'steam') steamFrames.push(C.frame);
      return origSfx(name, arg);
    };
    C.audio.jingle = (id, resume) => {
      if (id === 'heal') healJingleFrame = C.frame;
      return origJingle(id, resume);
    };

    try {
      h.press('a', 4);
      assert(h.until(() => h.top() instanceof C.ui.Choice, 400, 'a'), `${mapId} nurse prompts YES/NO`);
      h.press('a', 4); // YES
      assert(h.until(() => {
        maxFlash = Math.max(maxFlash, C.fx.flash);
        const top = h.top();
        if (top instanceof C.town.BayCeremony) {
          sawBay = top;
          maxParticles = Math.max(maxParticles, top.particles.length);
          if (top.phase === 'heal' && ((healSnapshots.length === 0 && top.healFrame >= 4) || (healSnapshots.length === 1 && top.healFrame >= 14))) {
            healSnapshots.push(new Uint32Array(h.draw().data));
          }
        }
        if (healJingleFrame !== null && turnedDownFrame === null && nurseNpc.dir === 'down') {
          turnedDownFrame = C.frame;
        }
        return C.ow.locked === 0 && h.top() === C.overworld.scene;
      }, 1500, 'a'), `${mapId} nurse ceremony settles cleanly`);
    } finally {
      C.audio.sfx = origSfx;
      C.audio.jingle = origJingle;
      delete h.ctx.matchMedia;
    }

    assert.strictEqual(steamFrames.length, 2, `${mapId} emits one steam SFX per party train`);
    assert(healJingleFrame !== null, `${mapId} plays heal jingle`);
    assert(steamFrames.every(f => f < healJingleFrame), `${mapId} finishes all steam SFX before heal jingle starts`);
    const expectedWait = Math.max(1, Math.round(C.audio.jingleSeconds('heal') * 60));
    const actualWait = turnedDownFrame - healJingleFrame;
    assert(Math.abs(actualWait - expectedWait) <= 2, `${mapId} post-jingle wait (${actualWait}) matches jingleSeconds('heal') (${expectedWait})`);
    assert(sawBay instanceof C.town.BayCeremony, `${mapId} pushes BayCeremony overlay`);
    assert.strictEqual(sawBay.litCount, 2, `${mapId} lights one bay lamp per party train`);
    assert.strictEqual(maxFlash, 0, `${mapId} never raises CD.fx.flash`);
    assert.strictEqual(healSnapshots.length, 2, `${mapId} captured two heal-phase frames`);
    let diffPx = 0;
    for (let i = 0; i < healSnapshots[0].length; i++) {
      if (healSnapshots[0][i] !== healSnapshots[1][i]) diffPx++;
    }
    if (reducedMotion) {
      assert.strictEqual(maxParticles, 0, `${mapId} reduced motion emits zero steam particles`);
      assert.strictEqual(diffPx, 0, `${mapId} reduced motion keeps bay lamps static during heal`);
    } else {
      assert(maxParticles > 0, `${mapId} normal motion emits steam particles`);
      assert(diffPx > 0, `${mapId} normal motion animates bay lamps during heal`);
    }
  };

  runNurseCheck(false, 'HarborDepot', 5, 3);
  runNurseCheck(true, 'HarborDepot', 5, 3);
  runNurseCheck(false, 'GrandTerminusLobby', 2, 3);

  // Map without an 'H' healer tile skips BayCeremony while keeping audio and healing intact.
  {
    const injured = C.train.make(1, 10);
    injured.hp = 2;
    enterClean('HarborMart', 3, 5, 'up', { party: [injured] });
    const origSfx = C.audio.sfx;
    const origJingle = C.audio.jingle;
    let steamCount = 0;
    let sawHealJingle = false;
    let sawBay = false;
    C.audio.sfx = (name, arg) => {
      if (name === 'steam') steamCount++;
      return origSfx(name, arg);
    };
    C.audio.jingle = (id, resume) => {
      if (id === 'heal') sawHealJingle = true;
      return origJingle(id, resume);
    };
    const fakeNpc = { x: 3, y: 4, dir: 'down' };
    const task = C.engine.spawn(C.town.nurse(fakeNpc, { map: 'HarborMart', x: 3, y: 5 }), 'test-nurse-no-bay');
    try {
      assert(h.until(() => {
        if (C.engine.scenes.some(s => s instanceof C.town.BayCeremony)) sawBay = true;
        return task.done;
      }, 1500, 'a'), 'nurse completes on map without H tile');
    } finally {
      C.audio.sfx = origSfx;
      C.audio.jingle = origJingle;
    }
    assert.strictEqual(sawBay, false, 'nurse does not push BayCeremony when map has no H tile');
    assert.strictEqual(steamCount, 1, 'nurse still plays steam SFX without H tile');
    assert.strictEqual(sawHealJingle, true, 'nurse still plays heal jingle without H tile');
    assert.strictEqual(injured.hp, injured.stats.hp, 'nurse still heals party without H tile');
  }
}

assert.strictEqual(h.errors.length, 0, `unexpected runtime errors: ${h.errors.join('; ')}`);
console.log('services.test: ok');
