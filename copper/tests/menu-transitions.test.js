// The option list opens with a motion instead of a snap: it fades up and slides
// the last few pixels into place, the cursor travels between rows rather than
// jumping, and each motion starts on the frame its sound does.
'use strict';
const assert = require('assert');
const H = require('./harness.js');

const h = H.load();
const CD = h.CD;
const ANIM = CD.ui.MENU_ANIM;

// Draw the scene stack onto a fresh surface, so a sample is one frame and nothing else
function render() {
  const s = new CD.gfx.Surface(CD.gfx.W, CD.gfx.H);
  CD.engine.draw(s);
  return s;
}
const at = (s, x, y) => s.data[y * s.w + x];
// a composited pixel comes back opaque; an untouched one keeps the surface's own zero
const painted = c => (c >>> 24) !== 0;

// the window's top ink edge, found by scanning a column that carries no label glyphs
function topEdge(s, col) {
  for (let y = 0; y < s.h; y++) if (painted(at(s, col, y))) return y;
  return -1;
}
// the first row in a column that the window has reached
function frontEdge(s, col, bg) {
  for (let y = 0; y < s.h; y++) if (at(s, col, y) !== bg) return y;
  return -1;
}
// the cursor glyph \x01 opens with '#...', so its top row is ink at x and paper at x+1
function cursorRow(s, col) {
  const ink = CD.gfx.hex(CD.pal.ink);
  for (let y = 0; y < s.h; y++) if (at(s, col, y) === ink && at(s, col + 1, y) !== ink) return y;
  return -1;
}
function open(items, opts) {
  const c = new CD.ui.Choice(items, opts);
  CD.engine.push(c);
  return c;
}
const PAPER = () => CD.gfx.hex(CD.pal.paper);

// 1. the window fades up from nothing to full paper, over about 200ms
{
  const x = 60, y = 30;
  const c = open(['BAG', 'SAVE', 'EXIT'], { x, y, w: 90 });
  assert.strictEqual(Math.round(ANIM.openFrames * 1000 / 60), 200, 'the fade is pitched at about 200ms');
  const full = PAPER();
  // a spot clear of the labels that stays on paper at every point of the slide
  const probe = [x + 50, y + 8 + ANIM.openSlide];
  const px = [];
  let arrived = -1;
  for (let f = 1; f <= ANIM.openFrames + 2; f++) {
    h.step(1);
    const v = at(render(), probe[0], probe[1]);
    px.push(v);
    if (arrived < 0 && v === full) arrived = f;
  }
  assert.notStrictEqual(px[0], full, 'the window starts transparent, not already drawn');
  assert(CD.gfx.R(px[0]) < CD.gfx.R(full), 'the first frame is only part faded in');
  for (let i = 1; i < ANIM.openFrames; i++) {
    assert(CD.gfx.R(px[i]) > CD.gfx.R(px[i - 1]), 'frame ' + i + ' is darker than the one before it');
  }
  assert.strictEqual(arrived, ANIM.openFrames, 'the fade reaches full opacity on schedule');
  assert.strictEqual(px[ANIM.openFrames + 1], full, 'and stays there');
  CD.engine.remove(c);
}

// 2. the window slides the last few pixels down as it fades, and stops exactly on its mark
{
  const x = 60, y = 30;
  const c = open(['BAG', 'SAVE', 'EXIT'], { x, y, w: 90 });
  const edges = [];
  for (let f = 1; f <= ANIM.openFrames + 1; f++) { h.step(1); edges.push(topEdge(render(), x + 50)); }
  const drop = edges[0] - y;
  assert(drop >= 5 && drop <= 10, 'the window starts 5 to 10px below its resting place, got ' + drop);
  assert(drop <= ANIM.openSlide, 'and never further than the slide it is given');
  for (let i = 1; i < edges.length; i++) assert(edges[i] <= edges[i - 1], 'the slide never runs backwards');
  assert.strictEqual(edges[edges.length - 1], y, 'the window lands exactly where it belongs');
  CD.engine.remove(c);
}

// 3. the fade dissolves with the scene beneath it rather than coming out of black
{
  const x = 60, y = 30;
  const sky = '#204080';
  const backdrop = { draw(s) { s.fill(0, 0, s.w, s.h, sky); } };
  CD.engine.push(backdrop);
  const c = open(['BAG', 'SAVE', 'EXIT'], { x, y, w: 90 });
  const probe = [x + 50, y + 8 + ANIM.openSlide];
  const bg = CD.gfx.hex(sky);
  h.step(1);
  const s = render();
  const mid = at(s, probe[0], probe[1]);
  assert(CD.gfx.B(mid) > CD.gfx.B(bg), 'the blue behind the window still shows through');
  assert(CD.gfx.R(mid) > CD.gfx.R(bg), 'and the paper is coming through too');
  assert.notStrictEqual(mid, PAPER(), 'the window is not opaque yet');
  // frame() paints every pixel of the window but its four corners, so the corners
  // have to come back out as the scene left them
  const corner = frontEdge(s, x + 50, bg);
  assert.notStrictEqual(at(s, x + 50, corner), bg, 'the window has a leading edge to find');
  assert.strictEqual(at(s, x, corner), bg, 'and the corner beside it is left exactly as the scene found it');
  h.step(ANIM.openFrames + 1);
  assert.strictEqual(at(render(), probe[0], probe[1]), PAPER(), 'and it arrives fully paper');
  CD.engine.remove(c);
  CD.engine.remove(backdrop);
}

// 4. the cursor travels between rows instead of teleporting
{
  const x = 60, y = 30;
  const c = open(['BAG', 'TRAINS', 'SAVE', 'EXIT'], { x, y, w: 90 });
  h.step(ANIM.openFrames + 1);
  const rest = cursorRow(render(), x + 7);
  assert.strictEqual(rest, y + 7, 'the cursor waits on the first row');
  CD.input.script('down', true);
  h.step(1);
  CD.input.script('down', false);
  assert.strictEqual(c.i, 1, 'the selection is on the second row');
  assert.strictEqual(cursorRow(render(), x + 7), rest, 'the cursor has not jumped on the frame it sets off');
  const rows = [];
  for (let f = 0; f < ANIM.cursorFrames + 2; f++) { h.step(1); rows.push(cursorRow(render(), x + 7)); }
  const between = rows.filter(r => r > rest && r < rest + 13);
  assert(between.length >= 2, 'the cursor is drawn in between the rows on the way, got ' + JSON.stringify(rows));
  for (let i = 1; i < rows.length; i++) assert(rows[i] >= rows[i - 1], 'the cursor only ever moves down');
  assert.strictEqual(rows[rows.length - 1], rest + 13, 'the cursor comes to rest on the second row');
  CD.engine.remove(c);
}

// 5. wrapping round the ends is a jump, not a sweep through every row
{
  const x = 60, y = 30;
  const c = open(['BAG', 'TRAINS', 'SAVE'], { x, y, w: 90 });
  h.step(ANIM.openFrames + 1);
  CD.input.script('up', true);
  h.step(1);
  CD.input.script('up', false);
  assert.strictEqual(c.i, 2, 'up from the first row wraps to the last');
  h.step(1);
  assert.strictEqual(cursorRow(render(), x + 7), y + 7 + 2 * 13, 'the cursor lands on the last row at once');
  CD.engine.remove(c);
}

// 6. a settled menu costs nothing: the same frames, the same pixels
{
  const x = 60, y = 30;
  const c = open(['BAG', 'SAVE', 'EXIT'], { x, y, w: 90 });
  h.step(ANIM.openFrames + 1);
  // only the window's own rectangle is repainted while it moves
  let prev = render();
  for (let f = 0; f < 4; f++) {
    h.step(1);
    const s = render();
    for (let yy = 0; yy < s.h; yy++) {
      for (let xx = 0; xx < s.w; xx++) {
        if (at(prev, xx, yy) === at(s, xx, yy)) continue;
        assert(xx >= x && xx < x + 90, 'column ' + xx + ' is inside the window');
        assert(yy >= y && yy < y + c.h + ANIM.openSlide, 'row ' + yy + ' is inside the window');
      }
    }
    prev = s;
  }
  const settled = render();
  h.step(1);
  const after = render();
  let moved = 0;
  for (let i = 0; i < settled.data.length; i++) if (settled.data[i] !== after.data[i]) moved++;
  assert.strictEqual(moved, 0, 'a settled menu redraws nothing that changes');
  CD.engine.remove(c);
}

// 7. every motion starts on the frame its sound does
{
  CD.newState();
  const real = CD.audio.sfx;
  const log = [];
  CD.audio.sfx = name => log.push([CD.frame, name]);
  try {
    CD.engine.spawn(CD.menu.open(), 'menu-open');
    h.step(1);
    const c = h.top();
    assert(c instanceof CD.ui.Choice, 'the START menu is an option list');
    assert(log.some(([f, n]) => n === 'select' && f === c.bornAt), 'the open sound starts on the frame the window starts fading');
    h.step(ANIM.openFrames + 1);
    log.length = 0;
    CD.input.script('down', true);
    h.step(1);
    CD.input.script('down', false);
    const movedAt = CD.frame;
    assert.strictEqual(c.i, 1, 'the cursor moved a row');
    assert(log.some(([f, n]) => n === 'cursor' && f === movedAt), 'the cursor sound starts on the frame the cursor sets off');
    assert.strictEqual(c.t, 0, 'and the travel starts there too');
    CD.engine.remove(c);
  } finally {
    CD.audio.sfx = real;
  }
}

// 8. WindowMotion & CursorTrack exports and MENU_ANIM.closeFrames
{
  assert.strictEqual(typeof CD.ui.WindowMotion, 'function', 'WindowMotion is exported on CD.ui');
  assert.strictEqual(typeof CD.ui.CursorTrack, 'function', 'CursorTrack is exported on CD.ui');
  assert.strictEqual(ANIM.closeFrames, 9, 'closeFrames is 9 frames (150ms at 60fps)');
}

// Helper: find the leftmost column in a row where the pixel differs from bg
function leftEdge(s, row, bg, xMin) {
  for (let x = xMin || 0; x < s.w; x++) if (at(s, x, row) !== bg) return x;
  return s.w;
}
// Helper: find cursor (x, y) inside a bounding box by matching the \x01 4x7 triangle glyph
function findCursor(s, x0, y0, x1, y1) {
  const ink = CD.gfx.hex(CD.pal.ink);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (at(s, x, y) === ink && at(s, x + 1, y) !== ink
        && at(s, x, y + 1) === ink && at(s, x + 1, y + 1) === ink && at(s, x + 2, y + 1) !== ink
        && at(s, x, y + 2) === ink && at(s, x + 2, y + 2) === ink && at(s, x + 3, y + 2) !== ink
        && at(s, x, y + 3) === ink && at(s, x + 3, y + 3) === ink
        && at(s, x, y + 6) === ink && at(s, x + 1, y + 6) !== ink) {
        return { x, y };
      }
    }
  }
  return null;
}

// 9. ActionMenu slides in from right over 12f, eases 2D cursor over 6f, slides out over 9f on non-FIGHT, and swaps instantly on FIGHT
{
  CD.battleScene.ActionMenu.last = 0;
  const am = new CD.battleScene.ActionMenu(null, 'STEAMINI');
  CD.engine.push(am);
  const paper = PAPER();
  const edges = [];
  for (let f = 1; f <= ANIM.openFrames + 1; f++) {
    h.step(1);
    edges.push(leftEdge(render(), 116, paper, 120));
  }
  assert(edges[0] > 124, 'ActionMenu starts sliding in from the right, got x=' + edges[0]);
  for (let i = 1; i < edges.length; i++) assert(edges[i] <= edges[i - 1], 'ActionMenu slides monotonically left');
  assert.strictEqual(edges[ANIM.openFrames - 1], 124, 'ActionMenu lands at x=124 on frame ' + ANIM.openFrames);
  assert.strictEqual(edges[ANIM.openFrames], 124, 'and stays settled at x=124');

  // 2D cursor travel: right (0 -> 1) then down (1 -> 3)
  const c0 = findCursor(render(), 126, 118, 234, 154);
  assert.deepStrictEqual(c0, { x: 132, y: 123 }, 'cursor starts at FIGHT (132, 123)');
  CD.input.script('right', true); h.step(1); CD.input.script('right', false);
  assert.strictEqual(am.i, 1, 'selection moved right to TRAINS');
  const xs = [];
  for (let f = 0; f < ANIM.cursorFrames + 1; f++) {
    h.step(1);
    const hit = findCursor(render(), 126, 118, 234, 154);
    xs.push(hit ? hit.x : Math.round(132 + am.cursor.x * 50));
  }
  assert(xs.some(x => x > 132 && x < 182), '2D cursor eases horizontally across columns: ' + JSON.stringify(xs));
  assert.strictEqual(findCursor(render(), 126, 118, 234, 154).x, 182, 'cursor lands on TRAINS column');

  CD.input.script('down', true); h.step(1); CD.input.script('down', false);
  assert.strictEqual(am.i, 3, 'selection moved down to RUN');
  const ys = [];
  for (let f = 0; f < ANIM.cursorFrames + 1; f++) { h.step(1); ys.push(cursorRow(render(), 182)); }
  assert(ys.some(y => y > 123 && y < 139), '2D cursor eases vertically across rows: ' + JSON.stringify(ys));
  assert.strictEqual(ys[ys.length - 1], 139, 'cursor lands on RUN row');

  // Non-FIGHT exit (RUN, i=3) slides out to right over 9 frames
  CD.input.script('a', true); h.step(1); CD.input.script('a', false);
  assert(!am.done, 'ActionMenu does not finish immediately on non-FIGHT exit');
  assert(am.motion.closing, 'ActionMenu starts slide-out close animation');
  const outEdges = [];
  for (let f = 1; f < ANIM.closeFrames; f++) {
    h.step(1);
    assert(!am.done, 'still sliding out on close frame ' + f);
    outEdges.push(leftEdge(render(), 116, paper, 120));
  }
  assert(outEdges[0] > 124, 'slide-out moves right past x=124, got ' + outEdges[0]);
  for (let i = 1; i < outEdges.length; i++) assert(outEdges[i] >= outEdges[i - 1], 'slide-out moves monotonically right');
  h.step(1); // frame 9
  assert.strictEqual(am.done, true, 'ActionMenu finishes on close frame ' + ANIM.closeFrames);
  CD.engine.remove(am);

  // FIGHT exit (i=0) swaps instantly without slide-out
  CD.battleScene.ActionMenu.last = 0;
  const amFight = new CD.battleScene.ActionMenu(null, 'STEAMINI');
  CD.engine.push(amFight);
  h.step(ANIM.openFrames + 1);
  CD.input.script('a', true); h.step(1); CD.input.script('a', false);
  assert.strictEqual(amFight.result, 0, 'FIGHT selected');
  assert.strictEqual(amFight.done, true, 'FIGHT swaps instantly without slide-out');
  assert(!amFight.motion.closing, 'close animation skipped for MoveMenu handoff');
  CD.engine.remove(amFight);
}

// 10. MoveMenu slides in/out and eases its 2D cursor
{
  CD.battleScene.MoveMenu.last = 0;
  const t = CD.train.make(1, 25);
  const moveNames = Object.keys(CD.moves.ALL || CD.moves.MOVES || {}).slice(0, 4);
  if (moveNames.length >= 4) t.moves = moveNames.map(n => CD.train.moveSlot(n));
  while (t.moves.length < 4) t.moves.push(CD.train.moveSlot(t.moves[0].name));
  const mm = new CD.battleScene.MoveMenu(t);
  CD.engine.push(mm);
  const edges = [];
  for (let f = 1; f <= ANIM.openFrames + 1; f++) {
    h.step(1);
    edges.push(leftEdge(render(), 116, 0, 0));
  }
  assert(edges[0] > 4, 'MoveMenu slides in from the right, got x=' + edges[0]);
  assert.strictEqual(edges[ANIM.openFrames - 1], 4, 'MoveMenu lands at x=4 on frame ' + ANIM.openFrames);

  const c0 = findCursor(render(), 6, 118, 160, 154);
  assert.deepStrictEqual(c0, { x: 8, y: 122 }, 'MoveMenu cursor starts at move 0');
  CD.input.script('right', true); h.step(1); CD.input.script('right', false);
  const xs = [];
  for (let f = 0; f < ANIM.cursorFrames + 1; f++) {
    h.step(1);
    const hit = findCursor(render(), 6, 118, 160, 154);
    xs.push(hit ? hit.x : Math.round(8 + mm.cursor.x * 74));
  }
  assert(xs.some(x => x > 8 && x < 82), 'MoveMenu cursor eases horizontally: ' + JSON.stringify(xs));
  assert.strictEqual(findCursor(render(), 6, 118, 160, 154).x, 82, 'MoveMenu cursor lands on move 1');

  CD.input.script('b', true); h.step(1); CD.input.script('b', false);
  assert(!mm.done && mm.motion.closing, 'MoveMenu animates slide-out on cancel');
  h.step(ANIM.closeFrames);
  assert.strictEqual(mm.done, true, 'MoveMenu finishes close on frame ' + ANIM.closeFrames);
  CD.engine.remove(mm);
}

// 11. statBox opens and closes with WindowMotion fadeSlide
{
  const sky = '#204080';
  const bg = CD.gfx.hex(sky);
  const backdrop = { draw(s) { s.fill(0, 0, s.w, s.h, sky); } };
  CD.engine.push(backdrop);
  let finished = false;
  CD.engine.spawn(function* () {
    yield* CD.battleScene.statBox({ hp: 20, atk: 10, def: 10, spd: 10, spc: 10 }, { hp: 22, atk: 11, def: 11, spd: 11, spc: 11 });
    finished = true;
  }(), 'statbox-test');
  h.step(2); // frame 1 of open
  const mid = render();
  const lead = frontEdge(mid, 180, bg);
  assert(lead > 30, 'statBox starts below resting y=30 while sliding in, got ' + lead);
  assert.strictEqual(at(mid, 132, lead), bg, 'statBox corner stays transparent during fade');
  h.step(ANIM.openFrames);
  assert.strictEqual(frontEdge(render(), 180, bg), 30, 'statBox lands at y=30');
  CD.input.script('a', true); h.step(1); CD.input.script('a', false);
  assert(!finished, 'statBox animates close before finishing');
  h.step(ANIM.closeFrames + 2);
  assert.strictEqual(finished, true, 'statBox completes after close animation');
  CD.engine.remove(backdrop);
}

// 12. PartyList, BagList, summary, and card motions and cursor tracking
{
  CD.newState();
  CD.state.party.push(CD.train.make(1, 8), CD.train.make(4, 8), CD.train.make(7, 8));
  CD.state.bag = { potion: 2, trainball: 3, antidote: 1 };
  CD.overworld.enterMap('Route1', 4, 3, 'down', { quiet: true });

  // PartyList: fadeSlide open/close, dynamic opaque, 6-frame cursor travel, wrap snap
  const sky = '#204080';
  const bg = CD.gfx.hex(sky);
  const backdrop = { draw(s) { s.fill(0, 0, s.w, s.h, sky); } };
  CD.engine.push(backdrop);
  const pl = new CD.partyScreen.PartyList({ title: 'Choose a train.' });
  CD.engine.push(pl);
  h.step(1);
  assert.strictEqual(pl.opaque, false, 'PartyList is non-opaque while fading in');
  assert.notStrictEqual(at(render(), 2, 2), CD.gfx.hex('#d8c8a8'), 'PartyList blends over backdrop on frame 1');
  h.step(ANIM.openFrames);
  assert.strictEqual(pl.opaque, true, 'PartyList becomes opaque once settled');
  assert.strictEqual(cursorRow(render(), 8), 9, 'PartyList cursor rests on row 0');

  CD.input.script('down', true); h.step(1); CD.input.script('down', false);
  const pRows = [];
  for (let f = 0; f < ANIM.cursorFrames + 1; f++) { h.step(1); pRows.push(cursorRow(render(), 8)); }
  assert(pRows.some(r => r > 9 && r < 28), 'PartyList cursor eases between rows: ' + JSON.stringify(pRows));
  assert.strictEqual(pRows[pRows.length - 1], 28, 'PartyList cursor lands on row 1');

  // Wrap from row 0 up to CANCEL (index 3) snaps immediately
  CD.input.script('up', true); h.step(1); CD.input.script('up', false);
  h.step(ANIM.cursorFrames + 1);
  CD.input.script('up', true); h.step(1); CD.input.script('up', false);
  assert.strictEqual(pl.i, 3, 'PartyList wraps from 0 to CANCEL');
  assert.strictEqual(pl.cursor.t, 1, 'PartyList wrap snaps cursor immediately');

  CD.input.script('b', true); h.step(1); CD.input.script('b', false);
  assert(!pl.done && pl.motion.closing, 'PartyList plays close animation on cancel');
  assert.strictEqual(pl.opaque, false, 'PartyList becomes non-opaque during close fade');
  h.step(ANIM.closeFrames);
  assert.strictEqual(pl.done, true, 'PartyList finishes close on frame ' + ANIM.closeFrames);
  CD.engine.remove(pl);

  // BagList: fadeSlide open/close, transparent corners, 6-frame cursor travel, wrap snap
  const bl = new CD.bagScreen.BagList(['potion', 'trainball', 'antidote']);
  CD.engine.push(bl);
  h.step(1);
  const bMid = render();
  const bLead = frontEdge(bMid, 120, bg);
  assert(bLead > 4, 'BagList slides in from below y=4, got ' + bLead);
  assert.strictEqual(at(bMid, 70, bLead), bg, 'BagList frame corner stays transparent during fade');
  h.step(ANIM.openFrames);
  assert.strictEqual(frontEdge(render(), 120, bg), 4, 'BagList lands at y=4');
  assert.strictEqual(cursorRow(render(), 82), 24, 'BagList cursor rests on row 0');

  CD.input.script('down', true); h.step(1); CD.input.script('down', false);
  const bRows = [];
  for (let f = 0; f < ANIM.cursorFrames + 1; f++) { h.step(1); bRows.push(cursorRow(render(), 82)); }
  assert(bRows.some(r => r > 24 && r < 37), 'BagList cursor eases between rows: ' + JSON.stringify(bRows));
  assert.strictEqual(bRows[bRows.length - 1], 37, 'BagList cursor lands on row 1');

  // Wrap from row 0 up to CLOSE BAG (index 3) snaps immediately
  CD.input.script('up', true); h.step(1); CD.input.script('up', false);
  h.step(ANIM.cursorFrames + 1);
  CD.input.script('up', true); h.step(1); CD.input.script('up', false);
  assert.strictEqual(bl.i, 3, 'BagList wraps to CLOSE BAG');
  assert.strictEqual(bl.cursor.t, 1, 'BagList wrap snaps cursor immediately');

  CD.input.script('b', true); h.step(1); CD.input.script('b', false);
  assert(!bl.done && bl.motion.closing, 'BagList plays close animation on exit');
  h.step(ANIM.closeFrames);
  assert.strictEqual(bl.done, true, 'BagList finishes close on frame ' + ANIM.closeFrames);
  CD.engine.remove(bl);

  // summary: fadeSlide open/close
  let sumDone = false;
  CD.engine.spawn(function* () { yield* CD.partyScreen.summary(0); sumDone = true; }(), 'summary-test');
  h.step(2);
  assert.strictEqual(h.top().opaque, false, 'summary is non-opaque while fading in');
  h.step(ANIM.openFrames);
  assert.strictEqual(h.top().opaque, true, 'summary becomes opaque once settled');
  CD.input.script('b', true); h.step(1); CD.input.script('b', false);
  assert(!sumDone, 'summary animates close before exiting');
  h.step(ANIM.closeFrames + 2);
  assert.strictEqual(sumDone, true, 'summary completes after close animation');

  // card: fadeSlide open/close
  let cardDone = false;
  CD.engine.spawn(function* () { yield* CD.menu.card(); cardDone = true; }(), 'card-test');
  h.step(2);
  const cTop = h.top();
  assert(cTop && cTop.motion && cTop.motion.arrived(cTop.bornAt) < 1, 'card fades in on open');
  h.step(ANIM.openFrames);
  assert.strictEqual(cTop.motion.arrived(cTop.bornAt), 1, 'card settles at full opacity');
  CD.input.script('b', true); h.step(1); CD.input.script('b', false);
  assert(!cardDone && cTop.motion.closing, 'card plays close animation before exiting');
  h.step(ANIM.closeFrames + 2);
  assert.strictEqual(cardDone, true, 'card completes after close animation');

  CD.engine.remove(backdrop);
}

// 13. options() preserves cursor position across edits without replaying the open fade
{
  CD.newState();
  CD.state.options.musicVolume = 5;
  CD.engine.spawn(CD.menu.options(), 'options-preserve');
  h.step(2);
  const firstMenu = h.top();
  assert(firstMenu instanceof CD.ui.Choice, 'options opens as a Choice');
  assert(firstMenu.arrived() < 1, 'options fades in on first open');
  h.step(ANIM.openFrames);
  assert.strictEqual(firstMenu.arrived(), 1, 'first open settles');

  // Move to MUSIC (row 1) and press A
  h.press('down', 2);
  assert.strictEqual(h.top().i, 1, 'cursor moved to MUSIC');
  h.press('a', 1);
  const refreshed = h.top();
  assert(refreshed instanceof CD.ui.Choice, 'options stays open after toggling MUSIC');
  assert.strictEqual(CD.state.options.musicVolume, 6, 'MUSIC volume incremented');
  assert.strictEqual(refreshed.i, 1, 'cursor stays on MUSIC (index 1) after toggle');
  assert.strictEqual(refreshed.arrived(), 1, 'in-place refresh skips open fade');
  // Verify rendered at full paper opacity immediately (no fade replay)
  const full = PAPER();
  assert.strictEqual(at(render(), 60 + 135, 30 + 10), full, 'refreshed options window renders at full opacity immediately');
  // Exit options cleanly
  h.press('b', 2);
}

console.log('menu-transitions.test: ok');