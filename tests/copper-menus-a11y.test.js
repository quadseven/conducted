// Unit tests for Copper Division secondary menu screen-reader announcements:
// - PartyList entry, cursor nav, status/fainted/HP, swap context, empty party, draw silence
// - summary stats & moves pages on entry, page toggle, train switch, draw silence
// - BagList entry, cursor nav (name, qty, desc), empty bag, draw silence
// - card Conductor Pass details on entry, stamps page toggle & nav, draw silence
// - DexList entry, cursor nav (caught/seen/unseen), diagonal dedup, draw silence
// - entry detail screen (caught & seen-only), draw silence
// - Missing/partial/NaN data and absent announcer never throw or emit "undefined"/"NaN"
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

function assertCleanSpeech(log, label) {
  for (let i = 0; i < log.length; i++) {
    const entry = log[i];
    assert.equal(entry.priority, 'polite', `${label}[${i}] should be polite`);
    assert.ok(!entry.text.includes('undefined'), `${label}[${i}] must not contain "undefined": ${entry.text}`);
    assert.ok(!entry.text.includes('NaN'), `${label}[${i}] must not contain "NaN": ${entry.text}`);
  }
}

// 1. PartyList: entry, cursor nav, status/fainted/HP, swap context, empty party, draw silence
{
  const h = H.load({ seed: 301 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();

  const t1 = CD.train.make(1, 12);
  const t2 = CD.train.make(4, 10);
  t2.hp = Math.max(1, t2.stats.hp - 5);
  t2.status = 'brn';
  const t3 = CD.train.make(7, 8);
  t3.hp = 0;
  CD.state.party.push(t1, t2, t3);

  const list = new CD.partyScreen.PartyList({ title: 'Choose a train.' });
  CD.engine.push(list);
  h.step(2);

  assert.equal(log.length, 1, 'PartyList enter emits one polite announcement');
  assert.ok(log[0].text.includes('Choose a train.'), 'includes title on entry');
  assert.ok(log[0].text.includes(CD.train.name(t1)), 'includes first train name');
  assert.ok(log[0].text.includes(`Level ${t1.level}`), 'includes level');
  assert.ok(log[0].text.includes(`HP ${t1.hp} of ${t1.stats.hp}`), 'includes HP/max HP');

  // Move to status-afflicted train
  h.press('down', 2);
  assert.equal(log.length, 2);
  assert.ok(log[1].text.includes(CD.train.name(t2)), 'announces second train');
  assert.ok(log[1].text.includes(`HP ${t2.hp} of ${t2.stats.hp}`), 'announces damaged HP');
  assert.ok(log[1].text.includes('overheating'), 'announces burn status');

  // Move to fainted train
  h.press('down', 2);
  assert.equal(log.length, 3);
  assert.ok(log[2].text.includes(CD.train.name(t3)), 'announces third train');
  assert.ok(log[2].text.includes(`HP 0 of ${t3.stats.hp}`), 'announces 0 HP');
  assert.ok(log[2].text.includes('fainted'), 'announces fainted state');

  // Move to CANCEL row
  h.press('down', 2);
  assert.equal(log.length, 4);
  assert.equal(log[3].text, 'CANCEL');

  // Simultaneous up + down in same frame cancels out -> 0 announcements
  CD.input.script('up', true);
  CD.input.script('down', true);
  h.step(1);
  CD.input.script('up', false);
  CD.input.script('down', false);
  h.step(1);
  assert.equal(log.length, 4, 'same-frame opposing inputs emit no announcement');

  // Swap context announcement
  h.press('down', 2); // wrap to index 0
  list.swapFrom = 0;
  list.opts.title = 'Move to where?';
  list.announceCurrent(true);
  assert.ok(log[log.length - 1].text.includes('Move to where?'), 'announces swap prompt');
  assert.ok(log[log.length - 1].text.includes('selected to move'), 'announces swap source context');
  h.press('down', 2);
  assert.ok(log[log.length - 1].text.includes(`swap with ${CD.train.name(t1)}`), 'announces swap target context');

  // Drawing and idle frames emit zero announcements
  const beforeDraw = log.length;
  for (let i = 0; i < 5; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, beforeDraw, 'PartyList draw/idle frames emit zero announcements');
  assertCleanSpeech(log, 'PartyList');
  CD.engine.remove(list);

  // Empty party handling (cancel enabled and cancel disabled)
  log.length = 0;
  CD.state.party = [];
  const emptyWithCancel = new CD.partyScreen.PartyList();
  CD.engine.push(emptyWithCancel);
  h.step(2);
  h.draw();
  assert.equal(log.length, 1);
  assert.equal(log[0].text, 'Party is empty. CANCEL');
  CD.engine.remove(emptyWithCancel);

  log.length = 0;
  const emptyNoCancel = new CD.partyScreen.PartyList({ cancel: false });
  CD.engine.push(emptyNoCancel);
  h.step(2);
  h.press('down', 2);
  assert.equal(log.length, 1);
  assert.equal(log[0].text, 'Party is empty.');
  CD.engine.remove(emptyNoCancel);
  assertCleanSpeech(log, 'PartyList-empty');
}

// 2. summary: stats & moves pages on entry, page toggle, train switch, dedup, draw silence
{
  const h = H.load({ seed: 302 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();

  const t1 = CD.train.make(1, 15, { moves: ['Steam Jet', 'Ram'] });
  t1.status = 'par';
  const t2 = CD.train.make(4, 14, { moves: ['Spark'] });
  CD.state.party.push(t1, t2);

  const task = CD.engine.spawn(CD.partyScreen.summary(0), 'summary-test');
  h.step(3);

  assert.equal(log.length, 1, 'summary enter announces stats page');
  const sp1 = CD.species.get(t1.id);
  assert.ok(log[0].text.includes(`${CD.train.name(t1)} Stats`), 'announces train name and Stats page');
  assert.ok(log[0].text.includes(`Level ${t1.level}`), 'announces level');
  assert.ok(log[0].text.includes(sp1.types[0]), 'announces type');
  assert.ok(log[0].text.includes(`HP ${t1.hp} of ${t1.stats.hp}`), 'announces HP');
  assert.ok(log[0].text.includes(`Attack ${t1.stats.atk}`), 'announces Attack stat');
  assert.ok(log[0].text.includes(`EXP ${t1.exp}`), 'announces EXP');
  assert.ok(log[0].text.includes('Status shorted out'), 'announces status');

  // Toggle to moves page
  h.press('right', 2);
  assert.equal(log.length, 2, 'page toggle announces moves page');
  const mv0 = CD.moves.get(t1.moves[0].name);
  assert.ok(log[1].text.includes(`${CD.train.name(t1)} Moves:`), 'announces Moves page header');
  assert.ok(log[1].text.includes(t1.moves[0].name), 'announces first move name');
  assert.ok(log[1].text.includes(`${mv0.type} type`), 'announces move type');
  assert.ok(log[1].text.includes(`PP ${t1.moves[0].pp} of ${t1.moves[0].max}`), 'announces move PP');

  // Same-frame down + left switches train AND page in one announcement
  CD.input.script('down', true);
  CD.input.script('left', true);
  h.step(1);
  CD.input.script('down', false);
  CD.input.script('left', false);
  h.step(2);
  assert.equal(log.length, 3, 'same-frame train + page input emits one announcement');
  assert.ok(log[2].text.includes(`${CD.train.name(t2)} Stats`), 'announces second train stats page');

  // Draw/idle silence
  for (let i = 0; i < 5; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 3, 'summary draw/idle frames emit zero announcements');
  assertCleanSpeech(log, 'summary');

  h.press('b', 15);
  assert.ok(task.done, 'summary closes cleanly on B');
}

// 3. BagList: entry, cursor nav (name, quantity, description), empty bag, draw silence
{
  const h = H.load({ seed: 303 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();
  CD.state.bag = { potion: 3, trainball: 5 };

  const ids = CD.bagScreen.owned();
  const bag = new CD.bagScreen.BagList(ids);
  CD.engine.push(bag);
  h.step(2);

  assert.equal(log.length, 1, 'BagList enter emits one polite announcement');
  const firstItem = CD.items.get(ids[0]);
  assert.ok(log[0].text.includes(CD.items.name(ids[0])), 'announces first item name');
  assert.ok(log[0].text.includes(`x${CD.state.bag[ids[0]]}`), 'announces first item quantity');
  assert.ok(log[0].text.includes(firstItem.desc), 'announces first item description');

  // Move to second item
  h.press('down', 2);
  assert.equal(log.length, 2);
  const secondItem = CD.items.get(ids[1]);
  assert.ok(log[1].text.includes(CD.items.name(ids[1])), 'announces second item name');
  assert.ok(log[1].text.includes(`x${CD.state.bag[ids[1]]}`), 'announces second item quantity');
  assert.ok(log[1].text.includes(secondItem.desc), 'announces second item description');

  // Move to Close bag row
  h.press('down', 2);
  assert.equal(log.length, 3);
  assert.equal(log[2].text, 'Close bag.');

  // Draw/idle silence
  for (let i = 0; i < 5; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 3, 'BagList draw/idle frames emit zero announcements');
  assertCleanSpeech(log, 'BagList');
  CD.engine.remove(bag);

  // Empty bag
  log.length = 0;
  const emptyBag = new CD.bagScreen.BagList([]);
  CD.engine.push(emptyBag);
  h.step(2);
  h.draw();
  assert.equal(log.length, 1);
  assert.equal(log[0].text, 'Bag is empty. Close bag.');
  CD.engine.remove(emptyBag);
  assertCleanSpeech(log, 'BagList-empty');
}

// 4. card (Conductor Pass): entry details, stamps page toggle & nav, draw silence
{
  const h = H.load({ seed: 304 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();
  CD.state.name = 'RILEY';
  CD.state.money = 4250;
  CD.state.frames = 3600 * 65; // 1:05
  CD.state.badges = ['CINDER', 'TIDE'];
  CD.state.dex.caught = { 1: true, 4: true, 7: true };
  CD.state.flags.gotStarter = true;

  const task = CD.engine.spawn(CD.menu.card(), 'card-test');
  h.step(3);

  assert.equal(log.length, 1, 'card enter announces Conductor Pass details');
  assert.ok(log[0].text.includes('Conductor Pass: RILEY'), 'includes conductor name');
  assert.ok(log[0].text.includes('Money 4250'), 'includes money');
  assert.ok(log[0].text.includes('Traindex 3 caught'), 'includes Traindex count');
  assert.ok(log[0].text.includes('Time 1:05'), 'includes playtime');
  assert.ok(log[0].text.includes('2 of 8 Rail Badges (CINDER, TIDE)'), 'includes badge count and names');
  assert.ok(log[0].text.includes('Stamps '), 'includes stamps summary');

  // Switch to page 2 (Stamps)
  h.press('right', 2);
  assert.equal(log.length, 2, 'switching to stamps page announces selected stamp');
  assert.ok(log[1].text.includes('Conductor Pass Stamps'), 'announces stamps header');
  assert.ok(log[1].text.includes('FIRST DISPATCH'), 'announces first stamp name');
  assert.ok(log[1].text.includes('earned'), 'announces earned status');

  // Navigate to next stamp
  h.press('down', 2);
  assert.equal(log.length, 3);
  assert.ok(log[2].text.includes('FIRST VICTORY'), 'announces second stamp name');
  assert.ok(log[2].text.includes('locked'), 'announces locked status');

  // Draw/idle silence
  for (let i = 0; i < 5; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 3, 'card draw/idle frames emit zero announcements');
  assertCleanSpeech(log, 'card');

  h.press('b', 15);
  assert.ok(task.done, 'card closes cleanly on B');
}

// 5. DexList & entry: caught/seen/unseen navigation, diagonal dedup, entry details, draw silence
{
  const h = H.load({ seed: 305 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();
  CD.state.dex.seen = { 1: true, 2: true };
  CD.state.dex.caught = { 1: true };
  CD.dexScreen.DexList.last = 0;

  const sp1 = CD.species.get(1);
  const sp2 = CD.species.get(2);

  const dex = new CD.dexScreen.DexList();
  CD.engine.push(dex);
  h.step(2);

  assert.equal(log.length, 1, 'DexList enter emits one polite announcement');
  assert.ok(log[0].text.includes('Traindex, 2 seen, 1 owned'), 'includes seen/owned totals on entry');
  assert.ok(log[0].text.includes('No. 001'), 'includes entry number');
  assert.ok(log[0].text.includes(sp1.name), 'includes species name');
  assert.ok(log[0].text.includes('caught'), 'includes caught status');

  // Down to seen-only species #2
  h.press('down', 2);
  assert.equal(log.length, 2);
  assert.equal(log[1].text, `No. 002, ${sp2.name}, seen`);

  // Down to unseen species #3
  h.press('down', 2);
  assert.equal(log.length, 3);
  assert.equal(log[2].text, 'No. 003, Unseen');

  // Same-frame diagonal (down + right) emits exactly one announcement
  CD.input.script('down', true);
  CD.input.script('right', true);
  h.step(1);
  CD.input.script('down', false);
  CD.input.script('right', false);
  h.step(2);
  assert.equal(log.length, 4, 'same-frame diagonal input emits one announcement');
  assert.equal(log[3].text, 'No. 012, Unseen');

  // Draw/idle silence on DexList
  for (let i = 0; i < 5; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 4, 'DexList draw/idle frames emit zero announcements');
  CD.engine.remove(dex);
  assertCleanSpeech(log, 'DexList');

  // entry() for caught species #1
  log.length = 0;
  const caughtTask = CD.engine.spawn(CD.dexScreen.entry(1), 'dex-entry-caught');
  h.step(3);
  for (let i = 0; i < 4; i++) {
    h.step(1);
    h.draw();
  }
  assert.equal(log.length, 1, 'entry emits one announcement and stays silent during draw');
  assert.ok(log[0].text.includes('No. 001'), 'includes entry number');
  assert.ok(log[0].text.includes(sp1.name), 'includes species name');
  assert.ok(log[0].text.includes(sp1.types[0]), 'includes species type');
  assert.ok(log[0].text.includes('caught'), 'includes caught status');
  if (sp1.dex && sp1.dex.cls) assert.ok(log[0].text.includes(sp1.dex.cls), 'includes classification');
  if (sp1.dex && sp1.dex.text) assert.ok(log[0].text.includes(sp1.dex.text), 'includes description');
  assertCleanSpeech(log, 'dex-entry-caught');
  h.press('b', 3);
  assert.ok(caughtTask.done);

  // entry() for seen-only species #2
  log.length = 0;
  const seenTask = CD.engine.spawn(CD.dexScreen.entry(2), 'dex-entry-seen');
  h.step(3);
  h.draw();
  assert.equal(log.length, 1);
  assert.ok(log[0].text.includes('No. 002'));
  assert.ok(log[0].text.includes(sp2.name));
  assert.ok(log[0].text.includes('seen'));
  assert.ok(log[0].text.includes('Catch this train to learn more about it.'));
  assertCleanSpeech(log, 'dex-entry-seen');
  h.press('a', 3);
  assert.ok(seenTask.done);
}

// 6. Missing/partial/NaN data and absent announcer never throw or emit "undefined"/"NaN"
{
  const h = H.load({ seed: 306 });
  const { CD, ctx } = h;
  const log = installMockAnnouncer(ctx);
  CD.newState();

  // Partial train with NaN fields & unknown move
  CD.state.party = [{
    id: 9999,
    level: NaN,
    hp: NaN,
    exp: undefined,
    stats: { hp: undefined, atk: NaN },
    moves: [{ name: 'Mystery Move', pp: NaN, max: undefined }],
  }];

  const list = new CD.partyScreen.PartyList();
  list.enter();
  CD.engine.remove(list);

  const sumTask = CD.engine.spawn(CD.partyScreen.summary(0), 'summary-partial');
  h.step(2);
  h.press('right', 2);
  h.press('b', 15);
  assert.ok(sumTask.done);

  // Partial bag item
  CD.state.bag = { mystery_item: NaN };
  const bag = new CD.bagScreen.BagList(['mystery_item']);
  bag.enter();

  // Partial state for card
  CD.state = { name: '', money: NaN, frames: undefined, badges: [null, '', 42], dex: {} };
  const cardTask = CD.engine.spawn(CD.menu.card(), 'card-partial');
  h.step(2);
  h.press('b', 15);
  assert.ok(cardTask.done);

  // Unknown species in dex entry
  const dexTask = CD.engine.spawn(CD.dexScreen.entry(9999), 'dex-partial');
  h.step(2);
  h.press('b', 3);
  assert.ok(dexTask.done);

  assert.ok(log.length >= 5, 'partial data paths still emit sanitized announcements');
  assertCleanSpeech(log, 'partial-data');

  // Absent announcer never throws
  ctx.window = null;
  ctx.globalThis = null;
  assert.doesNotThrow(() => {
    const p = new CD.partyScreen.PartyList();
    p.enter();
    const b = new CD.bagScreen.BagList([]);
    b.enter();
    const d = new CD.dexScreen.DexList();
    d.enter();
  }, 'missing ConductedA11yAnnouncer must never throw');
}

console.log('copper-menus-a11y: ok');
