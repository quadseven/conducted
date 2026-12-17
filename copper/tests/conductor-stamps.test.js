'use strict';
const assert = require('assert');
const H = require('./harness.js');

const ALL_BADGES = ['harbor', 'voltage', 'boiler', 'piston', 'levitation', 'specter', 'fusion', 'summit'];
const ASCII = /^[\x20-\x7e]+$/;
const BANNED_IP = /pok[eé]mon|pok[eé]dex|pok[eé]ball|pikachu|ash ketchum|kanto|johto|hoenn|sinnoh|elite four|victory road|indigo plateau|gym badge/i;

function resetOverworld(h, mapId, x, y, dir) {
  const C = h.CD;
  while (C.engine.top() && C.engine.top() !== C.overworld.scene) C.engine.remove(C.engine.top());
  C.overworld.enterMap(mapId, x, y, dir || 'down', { quiet: true });
  if (C.engine.top() !== C.overworld.scene) C.engine.push(C.overworld.scene);
  h.step(2);
}

function diffPixels(a, b) {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
}

// 1. Registry contract: 16 unique stamps, original railway IP, fits 240x160 caption strip
{
  const h = H.load({ seed: 201 });
  const C = h.CD;

  assert.strictEqual(C.STATE_VERSION, 2, 'CD.STATE_VERSION remains unchanged at 2');
  assert(Array.isArray(C.menu.STAMPS), 'CD.menu.STAMPS is exported as an array');
  assert.strictEqual(C.menu.STAMPS.length, 16, 'exactly 16 Conductor Stamps are registered');
  assert.strictEqual(typeof C.menu.evaluateStamps, 'function', 'CD.menu.evaluateStamps is exported');
  assert.strictEqual(typeof C.menu.stampSummary, 'function', 'CD.menu.stampSummary is exported');

  const ids = new Set();
  const codes = new Set();
  const countWidth = C.font.measure('STAMPS 16/16');
  const maxCaptionWidth = 198; // inner caption width (208px) minus 5px padding each side

  for (const s of C.menu.STAMPS) {
    assert(typeof s.id === 'string' && s.id.length > 0, 'stamp has non-empty id');
    assert(!ids.has(s.id), 'stamp id is unique: ' + s.id);
    ids.add(s.id);

    assert(typeof s.code === 'string' && s.code.length >= 2 && s.code.length <= 3, 'stamp code is 2-3 chars: ' + s.id);
    assert(!codes.has(s.code), 'stamp code is unique: ' + s.code);
    codes.add(s.code);

    assert(typeof s.icon === 'string' && s.icon.length > 0, 'stamp has icon descriptor: ' + s.id);
    assert(typeof s.name === 'string' && s.name.length > 0, 'stamp has non-empty name: ' + s.id);
    assert(typeof s.hint === 'string' && s.hint.length > 0, 'stamp has non-empty hint: ' + s.id);

    for (const text of [s.name, s.hint]) {
      assert(ASCII.test(text), 'stamp text is ASCII-only: ' + text);
      assert(!BANNED_IP.test(text), 'stamp text uses original railway IP: ' + text);
    }

    const nameW = C.font.measure(s.name);
    const hintW = C.font.measure(s.hint);
    assert(
      nameW + 6 + countWidth <= maxCaptionWidth,
      `stamp name "${s.name}" (${nameW}px) + counter (${countWidth}px) fits inside ${maxCaptionWidth}px`
    );
    assert(
      hintW <= maxCaptionWidth,
      `stamp hint "${s.hint}" (${hintW}px) fits inside ${maxCaptionWidth}px without clipping`
    );
  }
}

// 2. Fresh state earns 0/12 stamps
{
  const h = H.load({ seed: 202 });
  const C = h.CD;
  const fresh = C.freshState();
  const summary = C.menu.stampSummary(fresh);
  assert.strictEqual(summary.total, C.menu.STAMPS.length, 'summary total matches STAMPS.length');
  assert.strictEqual(summary.earned, 0, 'fresh state earns 0 stamps');
  assert.strictEqual(summary.stamps.length, C.menu.STAMPS.length, 'evaluateStamps returns all stamps');
  for (let i = 0; i < C.menu.STAMPS.length; i++) {
    assert.strictEqual(summary.stamps[i].id, C.menu.STAMPS[i].id, 'stamp order preserved at index ' + i);
    assert.strictEqual(summary.stamps[i].earned, false, 'fresh state does not earn ' + summary.stamps[i].id);
  }
}

// 3. Every stamp flips from false -> true when its real gameplay condition is satisfied
{
  const h = H.load({ seed: 203 });
  const C = h.CD;

  function checkById(st, id) {
    const entry = C.menu.evaluateStamps(st).find(s => s.id === id);
    assert(entry, 'stamp exists: ' + id);
    return entry.earned;
  }

  const scenarios = {
    first_dispatch: st => { st.flags.gotStarter = true; },
    first_victory: st => { st.flags.beatRival1 = true; },
    first_badge: st => { st.badges.push('harbor'); },
    halfway_line: st => { st.badges.push('harbor', 'voltage', 'boiler', 'piston'); },
    full_circuit: st => { st.badges.push(...ALL_BADGES); },
    dex_spotter: st => { for (let i = 1; i <= 10; i++) st.dex.caught[i] = true; },
    dex_archivist: st => { for (let i = 1; i <= 30; i++) st.dex.caught[i] = true; },
    route_veteran: st => { for (let i = 1; i <= 10; i++) st.trainers['r' + i + 'trainer'] = true; },
    supply_forager: st => { for (let i = 1; i <= 5; i++) st.items['Route1:5:' + i] = true; },
    steam_punk_act1: st => { st.flags.steamPunkAct1Complete = true; },
    steam_punk_act2: st => { st.flags.steamPunkAct2Complete = true; },
    grand_champion: st => { st.flags.champion = true; },
    dex_curator: st => { for (let i = 1; i <= 60; i++) st.dex.caught[i] = true; },
    dex_master: st => { for (let i = 1; i <= 100; i++) st.dex.caught[i] = true; },
    dex_complete: st => { for (let i = 1; i <= 151; i++) st.dex.caught[i] = true; },
    rematch_circuit: st => { for (const b of ALL_BADGES) st.flags['rematch_' + b] = true; },
  };

  for (const def of C.menu.STAMPS) {
    const apply = scenarios[def.id];
    assert(typeof apply === 'function', 'scenario covers registered stamp: ' + def.id);
    const st = C.freshState();
    assert.strictEqual(checkById(st, def.id), false, def.id + ' starts unearned');
    apply(st);
    assert.strictEqual(checkById(st, def.id), true, def.id + ' flips to earned when condition is met');
  }

  // Edge cases: losing rival1 does not grant first_victory; winning a route trainer does
  const lostRival = C.freshState();
  lostRival.flags.beatRival1 = false;
  lostRival.trainers.rival1 = true;
  assert.strictEqual(checkById(lostRival, 'first_victory'), false, 'losing rival1 does not earn first_victory');
  lostRival.trainers.r1youngster = true;
  assert.strictEqual(checkById(lostRival, 'first_victory'), true, 'beating a route trainer earns first_victory');

  // Edge case: duplicate badge entries do not inflate badge milestone counts
  const dupBadges = C.freshState();
  dupBadges.badges = ['harbor', 'harbor', 'harbor', 'harbor'];
  assert.strictEqual(checkById(dupBadges, 'first_badge'), true, 'unique harbor badge earns first_badge');
  assert.strictEqual(checkById(dupBadges, 'halfway_line'), false, 'duplicate badges do not earn halfway_line');

  // Edge case: Hall of Conductors induction alone also satisfies grand_champion
  const hallOnly = C.freshState();
  hallOnly.hallOfConductors = [{ party: [], frames: 500, clearCount: 1 }];
  assert.strictEqual(checkById(hallOnly, 'grand_champion'), true, 'hallOfConductors record earns grand_champion');

  // Edge case: 7 of 8 rematches does not earn rematch_circuit
  const sevenRematches = C.freshState();
  for (let i = 0; i < 7; i++) sevenRematches.flags['rematch_' + ALL_BADGES[i]] = true;
  assert.strictEqual(checkById(sevenRematches, 'rematch_circuit'), false, '7 of 8 rematches does not earn rematch_circuit');

  // Combined completion earns all 16/16
  const full = C.freshState();
  for (const def of C.menu.STAMPS) scenarios[def.id](full);
  const fullSummary = C.menu.stampSummary(full);
  assert.strictEqual(fullSummary.earned, C.menu.STAMPS.length, 'full completion earns all 16 stamps');
}

// 4. Malformed and null states never throw in evaluateStamps, stampSummary, or card() on Page 1 & Page 2
{
  const h = H.load({ seed: 204 });
  const C = h.CD;
  resetOverworld(h, 'DieselModShop', 5, 5, 'down');

  const malformedInputs = [
    null,
    undefined,
    {},
    'not-an-object',
    42,
    [],
    { flags: null, badges: null, dex: null, hallOfConductors: null, trainers: null, items: null, party: null },
    { flags: [], badges: 'harbor', dex: { caught: null }, hallOfConductors: [null, 'bad'], trainers: [], items: 123 },
  ];

  for (const bad of malformedInputs) {
    let summary;
    assert.doesNotThrow(() => {
      const list = C.menu.evaluateStamps(bad);
      assert.strictEqual(list.length, C.menu.STAMPS.length, 'malformed state still returns 12 stamp entries');
      summary = C.menu.stampSummary(bad);
    }, 'evaluateStamps/stampSummary handles malformed state without throwing');
    assert.strictEqual(summary.earned, 0, 'malformed state earns 0 stamps');
    assert.strictEqual(summary.total, C.menu.STAMPS.length, 'malformed state keeps total 12');
  }

  // Render CD.menu.card() on Page 1 and Page 2 with corrupted progression fields over the overworld
  C.state.flags = null;
  C.state.badges = null;
  C.state.dex = null;
  C.state.hallOfConductors = null;
  C.state.trainers = null;
  C.state.items = null;
  C.state.party = null;
  assert.doesNotThrow(() => {
    C.engine.spawn(C.menu.card(), 'card-malformed');
    h.step(16);
    h.draw(); // Page 1
    h.press('right', 4);
    h.draw(); // Page 2
    h.press('down', 4);
    h.draw(); // Page 2 after cursor move
    h.press('b', 14);
  }, 'CD.menu.card renders Page 1 and Page 2 safely on malformed state');
  assert.strictEqual(C.menu.championLabel(C.state), '', 'championLabel remains safe on malformed state');
  assert(h.settle(), 'card settles cleanly after malformed-state test');

  // Standalone card render when CD.state itself is null (no overworld scene below)
  while (C.engine.top()) C.engine.remove(C.engine.top());
  C.state = null;
  assert.doesNotThrow(() => {
    C.engine.spawn(C.menu.card(), 'card-null-state');
    h.step(16);
    h.draw();
    h.press('right', 4);
    h.draw();
    h.press('b', 14);
  }, 'CD.menu.card renders Page 1 and Page 2 safely when CD.state is null');
  C.newState();
}

// 5. Two-page CONDUCTOR PASS navigation, cursor wrap, and 240x160 framebuffer rendering
{
  const h = H.load({ seed: 205 });
  const C = h.CD;
  C.newState();
  C.state.name = 'ALEX';
  C.state.flags.gotStarter = true;
  C.state.flags.beatRival1 = true;
  C.state.flags.steamPunkAct1Complete = true;
  C.state.badges = ['harbor', 'voltage', 'boiler', 'piston'];
  for (let i = 1; i <= 12; i++) C.state.dex.caught[i] = true;
  for (let i = 1; i <= 6; i++) C.state.items['Route1:5:' + i] = true;
  C.state.party.push(C.train.make(1, 30));
  resetOverworld(h, 'DieselModShop', 5, 5, 'down');

  const expectedSummary = C.menu.stampSummary(C.state);
  assert.strictEqual(expectedSummary.earned, 7, 'mid-game fixture earns 7/12 stamps');

  let cardDone = false;
  C.engine.spawn(function* () { yield* C.menu.card(); cardDone = true; }(), 'card-nav');
  h.step(16); // finish open animation

  const sc = h.top();
  assert.strictEqual(sc.page, 0, 'card opens on Page 1 (Badges)');
  const page1Pixels = new Uint32Array(h.draw().data);

  // Press Right -> Page 2 (Stamp Sheet)
  h.press('right', 4);
  assert.strictEqual(sc.page, 1, 'Right flips to Page 2 (Stamp Sheet)');
  assert.strictEqual(sc.stampIdx, 0, 'stamp cursor starts at index 0');
  const page2Idx0Pixels = new Uint32Array(h.draw().data);
  assert(diffPixels(page1Pixels, page2Idx0Pixels) > 500, 'Page 2 renders distinct content from Page 1');

  // Press Down -> cursor advances to index 1 and redraws bracket + caption
  h.press('down', 4);
  assert.strictEqual(sc.stampIdx, 1, 'Down moves stamp cursor from 0 to 1');
  const page2Idx1Pixels = new Uint32Array(h.draw().data);
  assert(diffPixels(page2Idx0Pixels, page2Idx1Pixels) > 40, 'moving stamp cursor updates selection bracket and caption');

  // Press Up twice -> wraps from 1 -> 0 -> 15 (jumping to Page 3)
  h.press('up', 4);
  assert.strictEqual(sc.stampIdx, 0, 'Up moves stamp cursor back to 0');
  assert.strictEqual(sc.page, 1, 'cursor 0 stays on Page 2');
  h.press('up', 4);
  assert.strictEqual(sc.stampIdx, C.menu.STAMPS.length - 1, 'Up from 0 wraps to last stamp (15)');
  assert.strictEqual(sc.page, 2, 'wrapping to stamp 15 flips to Page 3');
  const page3Pixels = new Uint32Array(h.draw().data);
  assert(diffPixels(page2Idx0Pixels, page3Pixels) > 200, 'Page 3 renders distinct content from Page 2');

  // Press Down -> wraps from 15 -> 0 (returning to Page 2)
  h.press('down', 4);
  assert.strictEqual(sc.stampIdx, 0, 'Down from 15 wraps back to 0');
  assert.strictEqual(sc.page, 1, 'wrapping to stamp 0 returns to Page 2');

  // Press Right -> advances from Page 2 to Page 3 and clamps cursor to page start (12)
  h.press('right', 4);
  assert.strictEqual(sc.page, 2, 'Right from Page 2 advances to Page 3');
  assert.strictEqual(sc.stampIdx, 12, 'entering Page 3 selects first stamp on Page 3 (index 12)');

  // Press Right -> wraps from Page 3 back to Page 1
  h.press('right', 4);
  assert.strictEqual(sc.page, 0, 'Right from Page 3 wraps back to Page 1');
  const page1ReturnedPixels = new Uint32Array(h.draw().data);
  assert.strictEqual(diffPixels(page1Pixels, page1ReturnedPixels), 0, 'returning to Page 1 matches initial Page 1 render');

  // Press Left from Page 1 -> wraps to Page 3, then press B to close cleanly
  h.press('left', 4);
  assert.strictEqual(sc.page, 2, 'Left from Page 1 wraps to Page 3');
  h.press('b', 14);
  assert.strictEqual(cardDone, true, 'pressing B on Page 3 closes CONDUCTOR PASS cleanly');
}

console.log('conductor-stamps.test: ok');
