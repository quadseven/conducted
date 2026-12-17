// Unit tests for remaining Copper canvas scene screen-reader announcements:
// - title screen entry announcement and frame/draw silence
// - NameEntry entry, grid nav, END-row left/right dedup, add, erase, max-length jump & assertive alert, finish, draw silence
// - BoxList entry (title, stored count, train/level), cursor nav, CANCEL, empty box, draw silence
// - ShopList buy & sell modes (money, item, owned count, price, desc, CANCEL), _opened re-push suppression beneath Qty, draw silence
// - Qty entry, value changes (up/down/left/right), max=1 no-op silence, draw silence
// - overworld enterMap area banners (new named map, quiet, same-name, unnamed, draw silence)
// - Empty/malformed/NaN/control-byte sanitization and absent-announcer resilience
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');

const H = require(path.join(__dirname, '..', 'copper', 'tests', 'harness.js'));

const CTRL_RE = /[\x00-\x1f\x7f]/;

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

function assertCleanSpeech(log, label, opts) {
  const allowAssertive = opts && opts.allowAssertive;
  for (let i = 0; i < log.length; i++) {
    const entry = log[i];
    if (!allowAssertive) {
      assert.equal(entry.priority, 'polite', `${label}[${i}] should be polite`);
    }
    assert.ok(!entry.text.includes('undefined'), `${label}[${i}] must not contain "undefined": ${entry.text}`);
    assert.ok(!entry.text.includes('NaN'), `${label}[${i}] must not contain "NaN": ${entry.text}`);
    assert.ok(!CTRL_RE.test(entry.text), `${label}[${i}] must not contain control bytes: ${JSON.stringify(entry.text)}`);
  }
}

// 1. title scene: entry announcement and draw/idle silence
{
  const h = H.load({ seed: 401 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();

  CD.engine.push(CD.title.scene);
  h.step(3);
  assert.equal(log.length, 1, 'title enter emits one polite announcement');
  assert.ok(log[0].text.includes('Conducted: Copper Version'), 'announces game title');
  assert.ok(log[0].text.includes('Press Start'), 'announces start prompt');

  for (let i = 0; i < 6; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 1, 'title tick/update/draw frames emit zero announcements');
  assertCleanSpeech(log, 'title');
  CD.engine.remove(CD.title.scene);
}

// 2. NameEntry: entry, cursor nav, END-row dedup, add, erase, max-length jump & assertive alert, finish, draw silence
{
  const h = H.load({ seed: 402 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();

  const ne = new CD.title.NameEntry('YOUR NAME?', 'ALEX', { animate: false });
  CD.engine.push(ne);
  h.step(2);

  assert.equal(log.length, 1, 'NameEntry enter emits one polite announcement');
  assert.ok(log[0].text.includes('YOUR NAME?'), 'announces prompt');
  assert.ok(log[0].text.includes('Current: empty'), 'announces empty current text');
  assert.ok(log[0].text.includes('Selected: A'), 'announces initial focused key');

  // Move right to B, then down to K
  h.press('right', 2);
  assert.equal(log.length, 2);
  assert.equal(log[1].text, 'B');

  h.press('down', 2);
  assert.equal(log.length, 3);
  assert.equal(log[2].text, 'K');

  // Move to END row (from row 1, up twice wraps to END row 6)
  h.press('up', 2); // row 0 (B)
  h.press('up', 2); // row 6 (END)
  assert.equal(log[log.length - 1].text, 'END', 'announces END when moving onto END row');

  // Pressing left/right while already on END row must NOT repeat END
  const countOnEnd = log.length;
  h.press('right', 2);
  h.press('left', 2);
  assert.equal(log.length, countOnEnd, 'left/right on END row emits zero announcements');

  // Move down wraps back to row 0
  h.press('down', 2);
  assert.equal(log.length, countOnEnd + 1);
  assert.equal(log[log.length - 1].text, 'B');

  // Erase when empty
  h.press('b', 2);
  assert.equal(log[log.length - 1].text, 'Name is empty.');

  // Add a character ('B')
  h.press('a', 2);
  assert.ok(log[log.length - 1].text.includes('Added B'), 'announces added character');
  assert.ok(log[log.length - 1].text.includes('Current: B'), 'announces updated name');

  // Erase the character ('B')
  h.press('b', 2);
  assert.ok(log[log.length - 1].text.includes('Erased B'), 'announces erased character');
  assert.ok(log[log.length - 1].text.includes('Current: empty'), 'announces empty after erase');

  // Fill to max length (8): set 7 chars then press A on 'B' to hit max length and jump to END
  ne.name = 'ABCDEFG';
  h.press('a', 2);
  const maxEntry = log[log.length - 1];
  assert.equal(maxEntry.priority, 'polite', 'hitting max length is polite');
  assert.ok(maxEntry.text.includes('Added B'), 'announces final added character');
  assert.ok(maxEntry.text.includes('Current: ABCDEFGB'), 'announces full name');
  assert.ok(maxEntry.text.includes('Selected: END'), 'announces automatic jump to END');
  assert.equal(ne.cy, ne.rows.length, 'cursor moved to END row');

  // Move back up off END and attempt to add past max length -> assertive alert
  h.press('up', 2);
  assert.equal(log[log.length - 1].priority, 'polite');
  h.press('a', 2);
  const overMax = log[log.length - 1];
  assert.equal(overMax.priority, 'assertive', 'adding past max length uses assertive alert');
  assert.ok(overMax.text.includes('Maximum length'), 'explains max length reached');

  // Draw and idle silence
  const beforeDraw = log.length;
  for (let i = 0; i < 5; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, beforeDraw, 'NameEntry draw/idle frames emit zero announcements');

  // Finish via START
  h.press('start', 2);
  assert.equal(ne.done, true);
  assert.equal(ne.result, 'ABCDEFGB');
  assert.equal(log[log.length - 1].priority, 'polite');
  assert.ok(log[log.length - 1].text.includes('Name confirmed: ABCDEFGB'), 'announces confirmed name');

  assertCleanSpeech(log, 'NameEntry', { allowAssertive: true });
  CD.engine.remove(ne);

  // Empty name falls back to default on finish
  log.length = 0;
  const neDef = new CD.title.NameEntry('TRAIN NAME?', 'STEAMINI', { animate: false });
  CD.engine.push(neDef);
  h.step(2);
  h.press('start', 2);
  assert.equal(neDef.result, 'STEAMINI');
  assert.ok(log[log.length - 1].text.includes('Name confirmed: STEAMINI'), 'announces default fallback name');
  assertCleanSpeech(log, 'NameEntry-default');
  CD.engine.remove(neDef);
}

// 3. BoxList: entry, cursor nav, CANCEL, empty box, draw silence
{
  const h = H.load({ seed: 403 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();

  const t1 = CD.train.make(1, 12);
  const t2 = CD.train.make(4, 9);
  CD.state.box.push(t1, t2);

  const box = new CD.town.BoxList('WITHDRAW', { animate: false });
  CD.engine.push(box);
  h.step(2);

  assert.equal(log.length, 1, 'BoxList enter emits one polite announcement');
  assert.ok(log[0].text.includes('WITHDRAW'), 'includes title on entry');
  assert.ok(log[0].text.includes('2 stored'), 'includes stored count on entry');
  assert.ok(log[0].text.includes(CD.train.name(t1)), 'includes first stored train name');
  assert.ok(log[0].text.includes(`Level ${t1.level}`), 'includes first stored train level');

  h.press('down', 2);
  assert.equal(log.length, 2);
  assert.ok(log[1].text.includes(CD.train.name(t2)), 'announces second stored train');
  assert.ok(log[1].text.includes(`Level ${t2.level}`), 'announces second train level');

  h.press('down', 2);
  assert.equal(log.length, 3);
  assert.ok(log[2].text.includes('CANCEL'), 'announces CANCEL row');

  // Same-frame opposing inputs emit no announcement
  CD.input.script('up', true);
  CD.input.script('down', true);
  h.step(1);
  CD.input.script('up', false);
  CD.input.script('down', false);
  h.step(1);
  assert.equal(log.length, 3, 'same-frame opposing inputs emit zero announcements');

  // Draw/idle silence
  for (let i = 0; i < 5; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 3, 'BoxList draw/idle frames emit zero announcements');
  assertCleanSpeech(log, 'BoxList');
  CD.engine.remove(box);

  // Empty box
  log.length = 0;
  CD.state.box = [];
  const emptyBox = new CD.town.BoxList('WITHDRAW', { animate: false });
  CD.engine.push(emptyBox);
  h.step(2);
  h.draw();
  assert.equal(log.length, 1);
  assert.ok(log[0].text.includes('0 stored'), 'announces 0 stored');
  assert.ok(log[0].text.includes('CANCEL'), 'announces CANCEL for empty box');
  assertCleanSpeech(log, 'BoxList-empty');
  CD.engine.remove(emptyBox);
}

// 4 & 5. ShopList (buy & sell, _opened re-push guard) and Qty
{
  const h = H.load({ seed: 404 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();
  CD.state.money = 1500;
  CD.state.bag = { potion: 4, trainball: 2 };

  const potion = CD.items.get('potion');
  const ball = CD.items.get('trainball');

  // Buy mode
  const buyList = new CD.town.ShopList(['potion', 'trainball'], 'buy', { animate: false });
  CD.engine.push(buyList);
  h.step(2);

  assert.equal(log.length, 1, 'ShopList buy enter emits one polite announcement');
  assert.ok(log[0].text.includes('Buy'), 'announces Buy mode');
  assert.ok(log[0].text.includes('Money 1500'), 'announces player money on entry');
  assert.ok(log[0].text.includes(CD.items.name('potion')), 'announces first item name');
  assert.ok(log[0].text.includes(`price ${potion.price}`), 'announces item price without currency control byte');
  assert.ok(log[0].text.includes(potion.desc), 'announces item description');

  h.press('down', 2);
  assert.equal(log.length, 2);
  assert.ok(log[1].text.includes(CD.items.name('trainball')), 'announces second item');
  assert.ok(log[1].text.includes(`price ${ball.price}`), 'announces second item price');
  assert.ok(log[1].text.includes(ball.desc), 'announces second item description');

  h.press('down', 2);
  assert.equal(log.length, 3);
  assert.ok(log[2].text.includes('CANCEL'), 'announces CANCEL row');

  // Draw/idle silence
  for (let i = 0; i < 5; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 3, 'ShopList draw/idle frames emit zero announcements');
  assertCleanSpeech(log, 'ShopList-buy');
  CD.engine.remove(buyList);

  // Re-push guard beneath Qty: ShopList._opened === true must NOT re-announce or overwrite Qty entry
  log.length = 0;
  assert.equal(buyList._opened, true, 'ShopList marks _opened after first enter');
  const qty = new CD.town.Qty(15, potion.price, { animate: false });
  CD.engine.push(buyList);
  CD.engine.push(qty);
  h.step(2);

  assert.equal(log.length, 1, 're-pushing ShopList beneath Qty emits only Qty entry announcement');
  assert.ok(log[0].text.includes('Quantity 1 of 15'), 'announces initial quantity and max');
  assert.ok(log[0].text.includes(`total ${potion.price}`), 'announces initial total cost');

  // Qty navigation: up (+1), right (+10), down (-1), left (-10)
  h.press('up', 2);
  assert.equal(log.length, 2);
  assert.ok(log[1].text.includes('Quantity 2 of 15'));
  assert.ok(log[1].text.includes(`total ${potion.price * 2}`));

  h.press('right', 2);
  assert.equal(log.length, 3);
  assert.ok(log[2].text.includes('Quantity 12 of 15'));
  assert.ok(log[2].text.includes(`total ${potion.price * 12}`));

  h.press('down', 2);
  assert.equal(log.length, 4);
  assert.ok(log[3].text.includes('Quantity 11 of 15'));

  h.press('left', 2);
  assert.equal(log.length, 5);
  assert.ok(log[4].text.includes('Quantity 1 of 15'));

  // Draw/idle silence on Qty + ShopList background
  for (let i = 0; i < 5; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 5, 'Qty draw/idle frames emit zero announcements');
  assertCleanSpeech(log, 'Qty');
  CD.engine.remove(qty);
  CD.engine.remove(buyList);

  // Qty with max=1 stays silent on directional presses
  log.length = 0;
  const qtyOne = new CD.town.Qty(1, potion.price, { animate: false });
  CD.engine.push(qtyOne);
  h.step(2);
  assert.equal(log.length, 1);
  h.press('up', 2);
  h.press('down', 2);
  h.press('right', 2);
  h.press('left', 2);
  assert.equal(log.length, 1, 'Qty with max=1 emits no duplicate announcements when value does not change');
  CD.engine.remove(qtyOne);

  // Sell mode: announces owned quantity and half price
  log.length = 0;
  const sellList = new CD.town.ShopList(['potion'], 'sell', { animate: false });
  CD.engine.push(sellList);
  h.step(2);
  assert.equal(log.length, 1);
  assert.ok(log[0].text.includes('Sell'), 'announces Sell mode');
  assert.ok(log[0].text.includes('Money 1500'), 'announces money');
  assert.ok(log[0].text.includes('owned 4'), 'announces owned quantity in sell mode');
  assert.ok(log[0].text.includes(`price ${Math.floor(potion.price / 2)}`), 'announces half price in sell mode');
  assertCleanSpeech(log, 'ShopList-sell');
  CD.engine.remove(sellList);
}

// 6. overworld enterMap area banners: new named map, same-name, quiet, unnamed, draw silence
{
  const h = H.load({ seed: 405 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();

  const mapIds = Object.keys(CD.world.maps);
  const namedMaps = mapIds.filter(id => CD.world.maps[id] && CD.world.maps[id].name);
  assert.ok(namedMaps.length >= 2, 'world has at least two named maps');
  const firstId = namedMaps[0];
  const secondId = namedMaps.find(id => CD.world.maps[id].name !== CD.world.maps[firstId].name);
  assert.ok(secondId, 'world has two maps with distinct names');

  // Start from an empty map id so entering firstId triggers a banner
  CD.state.map = '';
  CD.overworld.enterMap(firstId, 2, 2, 'down');
  assert.equal(log.length, 1, 'entering a new named map emits one polite banner announcement');
  assert.equal(log[0].text, CD.world.maps[firstId].name);
  assert.ok(CD.ow.banner && CD.ow.banner.text === CD.world.maps[firstId].name, 'sets ow.banner');

  // Drawing overworld with active banner emits zero announcements
  CD.engine.push(CD.overworld.scene);
  for (let i = 0; i < 6; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 1, 'overworld drawBanner frames emit zero announcements');

  // Re-entering same-name map stays silent
  CD.overworld.enterMap(firstId, 3, 3, 'down');
  assert.equal(log.length, 1, 'same-name transition stays silent');

  // Quiet transition to a different named map stays silent
  CD.overworld.enterMap(secondId, 2, 2, 'down', { quiet: true });
  assert.equal(log.length, 1, 'quiet transition stays silent');

  // Non-quiet transition back to firstId announces firstId name
  CD.overworld.enterMap(firstId, 2, 2, 'down');
  assert.equal(log.length, 2, 'non-quiet transition to newly named map announces banner');
  assert.equal(log[1].text, CD.world.maps[firstId].name);

  // Unnamed map stays silent
  const unnamedId = mapIds.find(id => CD.world.maps[id] && !CD.world.maps[id].name);
  if (unnamedId) {
    CD.overworld.enterMap(unnamedId, 2, 2, 'down');
    assert.equal(log.length, 2, 'unnamed map transition stays silent');
  }

  assertCleanSpeech(log, 'enterMap');
  CD.engine.remove(CD.overworld.scene);
}

// 7. Empty/malformed/NaN/control-byte fallbacks and absent-announcer resilience
{
  const h = H.load({ seed: 406 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();

  // NameEntry with missing/control-byte prompt & undefined default
  const badNe = new CD.title.NameEntry('\x07\x08', undefined, { animate: false });
  badNe.max = NaN;
  badNe.enter();
  badNe.finish();

  // BoxList with malformed train & blank title
  CD.state.box = [{ id: 99999, level: NaN, nick: '\x07\x08' }, null];
  const badBox = new CD.town.BoxList('', { animate: false });
  badBox.enter();
  badBox.i = 1;
  badBox.announceCurrent(false);

  // ShopList with NaN money, unknown item, NaN owned qty
  CD.state.money = NaN;
  CD.state.bag = { mystery_item: NaN };
  const badShop = new CD.town.ShopList(['mystery_item'], 'sell', { animate: false });
  badShop.enter();

  // Qty with NaN max and NaN unit
  const badQty = new CD.town.Qty(NaN, NaN, { animate: false });
  badQty.enter();

  assert.ok(log.length >= 6, 'malformed state paths still emit sanitized announcements');
  assertCleanSpeech(log, 'malformed-state');

  // Absent ConductedA11yAnnouncer and absent CD.ui never throw
  ctx.ConductedA11yAnnouncer = null;
  ctx.window = null;
  ctx.globalThis = null;
  const savedUi = CD.ui;
  assert.doesNotThrow(() => {
    CD.title.scene.enter();
    new CD.title.NameEntry('NAME?', 'ALEX').enter();
    new CD.town.BoxList('WITHDRAW').enter();
    new CD.town.ShopList([], 'buy').enter();
    new CD.town.Qty(5, 100).enter();

    CD.ui = null;
    CD.title.scene.enter();
    const mapIds = Object.keys(CD.world.maps).filter(id => CD.world.maps[id] && CD.world.maps[id].name);
    CD.state.map = '';
    CD.overworld.enterMap(mapIds[0], 2, 2, 'down');
  }, 'absent announcer or CD.ui must never throw');
  CD.ui = savedUi;
}

console.log('copper-scenes-a11y: ok');
