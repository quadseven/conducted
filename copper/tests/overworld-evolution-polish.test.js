'use strict';
const assert = require('assert');
const H = require('./harness.js');

const shared = H.load();

function boot(h, map, x, y, dir, seed) {
  const CD = h.CD;
  while (CD.engine.top()) CD.engine.remove(CD.engine.top());
  CD.engine.tasks.length = 0;
  for (const b of CD.input.BTNS) CD.input.script(b, false);
  CD.input.clearTouch();
  CD.input.clear();
  CD.input.update();
  CD.input.swallow();
  h.store.clear();
  h.errors.length = 0;
  CD.fx.a = 0;
  CD.fx.color = '#000000';
  CD.fx.flash = 0;
  CD.fx.flashColor = '#ffffff';
  CD.ow.locked = 0;
  CD.ow.banner = null;
  CD.ow.emotes.length = 0;
  CD.ow.particles.length = 0;
  CD.ow.queuedDir = null;
  CD.ow.queuedAction = null;
  CD.ow.npcs = [];
  CD.ow.trainState = null;
  if (seed !== undefined) h.reseed(seed);
  CD.newState();
  CD.state.flags.runningShoes = true;
  CD.overworld.enterMap(map, x, y, dir || 'down', { quiet: true });
  CD.ow.npcs = [];
  CD.engine.push(CD.overworld.scene);
  h.step(2);
}

// 1. Running speed: 2px/frame crosses a 16px tile in 8 frames (vs 16 frames walking)
(function testRunningSpeed() {
  const h = shared;
  const CD = h.CD, I = CD.input;
  boot(h, 'PistonTown', 4, 6, 'right', 11);
  const p = CD.ow.player;

  // Walk 1 tile right
  I.script('right', true);
  h.step(1);
  I.script('right', false);
  assert(p.moving, 'walk started');
  let walkFrames = 0;
  while (p.moving && walkFrames < 30) { h.step(1); walkFrames++; }
  assert.strictEqual(walkFrames, 16, `walking 16px tile should take 16 frames, got ${walkFrames}`);
  assert.strictEqual(p.x, 5, 'walk moved 1 tile right');

  // Run 1 tile right with B held
  I.script('b', true);
  I.script('right', true);
  h.step(1);
  I.script('right', false);
  assert(p.moving, 'run started');
  let runFrames = 0;
  while (p.moving && runFrames < 30) {
    h.step(1);
    runFrames++;
    if (p.moving) assert.strictEqual(p.speed, 2, 'running speed must be 2 px/frame');
  }
  I.script('b', false);
  assert.strictEqual(runFrames, 8, `running 16px tile should take 8 frames, got ${runFrames}`);
  assert.strictEqual(p.x, 6, 'run moved 1 tile right');
})();

// 2. Tap-to-turn: 1-4 frame tap turns without stepping; 5-frame hold steps; same-dir & queuedDir step immediately
(function testTapToTurn() {
  const h = shared;
  const CD = h.CD, I = CD.input;
  boot(h, 'PistonTown', 5, 6, 'down', 12);
  const p = CD.ow.player;

  // Test 1-, 2-, 3-, and 4-frame taps in new directions: turn only, never move
  const dirs = ['right', 'up', 'left', 'down'];
  for (let holdLen = 1; holdLen <= 4; holdLen++) {
    const targetDir = dirs[holdLen - 1];
    assert.notStrictEqual(p.dir, targetDir, 'choose a new direction');
    const sx = p.x, sy = p.y;
    I.script(targetDir, true);
    h.step(1);
    assert.strictEqual(p.dir, targetDir, `turns to ${targetDir} on frame 1`);
    assert.strictEqual(p.moving, false, `does not step on frame 1 of ${holdLen}-frame tap`);
    if (holdLen > 1) {
      h.step(holdLen - 1);
      assert.strictEqual(p.moving, false, `still not moving after ${holdLen} frames`);
    }
    I.script(targetDir, false);
    h.step(2);
    assert.strictEqual(p.moving, false, `does not step after releasing ${holdLen}-frame tap`);
    assert.strictEqual(p.x, sx, `x unchanged after ${holdLen}-frame tap`);
    assert.strictEqual(p.y, sy, `y unchanged after ${holdLen}-frame tap`);
  }

  // Releasing after turning and pressing the same direction steps immediately on frame 1
  assert.strictEqual(p.dir, 'down');
  I.script('down', true);
  h.step(1);
  I.script('down', false);
  assert.strictEqual(p.moving, true, 'pressing already-faced direction steps immediately');
  assert(h.until(() => !p.moving, 30), 'finished step down');
  assert.strictEqual(p.y, 7);

  // Holding a new direction for 5 frames turns on frame 1, waits frames 2-4, and steps on frame 5
  I.script('right', true);
  for (let f = 1; f <= 4; f++) {
    h.step(1);
    assert.strictEqual(p.dir, 'right', `facing right on frame ${f}`);
    assert.strictEqual(p.moving, false, `still waiting on frame ${f}`);
  }
  h.step(1); // frame 5
  assert.strictEqual(p.moving, true, 'starts stepping on frame 5');
  I.script('right', false);
  assert(h.until(() => !p.moving, 30), 'finished 5-frame hold step');
  assert.strictEqual(p.x, 6);

  // Queued direction during a step executes immediately on arrival without waiting 5 frames
  I.script('right', true);
  h.step(1);
  I.script('right', false);
  assert(p.moving, 'started step right');
  I.script('up', true);
  h.step(1);
  I.script('up', false);
  assert.strictEqual(CD.ow.queuedDir, 'up', 'queued up during step');
  assert(h.until(() => p.x === 7 && p.y === 6 && !p.moving, 60), 'queued direction stepped immediately');
})();

// 3. Traversal audio: surface-matched footsteps every 3rd step, doorOpen/doorClose warps, and Web Audio SFX synthesis
(function testTraversalAudio() {
  const h = shared;
  const CD = h.CD;
  const sfxLog = [];
  const origSfx = CD.audio.sfx;
  CD.audio.sfx = function (name, arg) {
    sfxLog.push(name);
    return origSfx(name, arg);
  };
  try {
    // Grass footsteps on every 3rd step
    boot(h, 'PistonTown', 1, 1, 'right', 13);
    CD.state.stepCount = 0;
    sfxLog.length = 0;
    h.walk('right', 1);
    assert.deepStrictEqual(sfxLog, [], 'step 1 plays no footstep');
    h.walk('right', 1);
    assert.deepStrictEqual(sfxLog, [], 'step 2 plays no footstep');
    h.walk('right', 1);
    assert.deepStrictEqual(sfxLog, ['footGrass'], 'step 3 on grass plays footGrass');

    // Path footsteps on every 3rd step
    boot(h, 'PistonTown', 4, 6, 'right');
    CD.state.stepCount = 0;
    sfxLog.length = 0;
    h.walk('right', 3);
    assert.deepStrictEqual(sfxLog, ['footPath'], 'step 3 on path plays footPath');

    // Indoor footsteps on every 3rd step
    boot(h, 'PlayerHouse1F', 2, 5, 'right');
    CD.state.stepCount = 0;
    sfxLog.length = 0;
    h.walk('right', 3);
    assert.deepStrictEqual(sfxLog, ['footIndoor'], 'step 3 indoors plays footIndoor');

    // Entering an indoor map via warp plays doorOpen (and skips footstep even when stepCount % 3 === 0)
    boot(h, 'PistonTown', 4, 5, 'up');
    CD.state.stepCount = 2; // next step makes stepCount === 3 on warp tile
    sfxLog.length = 0;
    h.walk('up', 1);
    assert(h.until(() => CD.state.map === 'PlayerHouse1F' && !CD.ow.locked, 120), 'warped into PlayerHouse1F');
    assert.deepStrictEqual(sfxLog, ['doorOpen'], 'entering indoor warp plays doorOpen without footstep');

    // Exiting an indoor map via doormat warp plays doorClose
    CD.ow.npcs = [];
    CD.overworld.enterMap('PlayerHouse1F', 3, 6, 'down', { quiet: true });
    CD.state.stepCount = 2;
    sfxLog.length = 0;
    h.walk('down', 1);
    assert(h.until(() => CD.state.map === 'PistonTown' && !CD.ow.locked, 120), 'warped out to PistonTown');
    assert.deepStrictEqual(sfxLog, ['doorClose'], 'exiting indoor warp plays doorClose without footstep');
  } finally {
    CD.audio.sfx = origSfx;
  }

  // Web Audio mock verification for footGrass, footPath, footIndoor, doorOpen, doorClose, and door alias
  const audio = H.load();
  audio.ctx.setInterval = () => 0;
  audio.ctx.setTimeout = () => 0;
  let oscCount = 0, bufCount = 0;
  const makeParam = v => ({
    value: v,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
  });
  audio.ctx.AudioContext = class {
    constructor() { this.currentTime = 1; this.destination = {}; this.sampleRate = 32; this.state = 'running'; }
    createGain() { return { gain: makeParam(1), connect() {}, disconnect() {} }; }
    createBiquadFilter() { return { type: '', frequency: makeParam(350), connect() {} }; }
    createPeriodicWave() { return {}; }
    createBuffer(c, len) { return { getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { bufCount++; return { buffer: null, loop: false, connect() {}, start() {}, stop() {} }; }
    createOscillator() { oscCount++; return { type: '', frequency: makeParam(440), setPeriodicWave() {}, connect() {}, start() {}, stop() {} }; }
  };

  // Before unlock (headless), all SFX calls are safely ignored
  for (const name of ['footGrass', 'footPath', 'footIndoor', 'doorOpen', 'doorClose', 'door']) {
    audio.CD.audio.sfx(name);
  }
  assert.strictEqual(oscCount + bufCount, 0, 'sfx is a no-op before audio unlock');

  audio.CD.audio.unlock();
  const checkSfx = (name, expectOsc, expectBuf) => {
    const o0 = oscCount, b0 = bufCount;
    audio.CD.audio.sfx(name);
    if (expectOsc) assert(oscCount > o0, `${name} creates oscillator voice`);
    if (expectBuf) assert(bufCount > b0, `${name} creates noise buffer voice`);
  };
  checkSfx('footGrass', false, true);
  checkSfx('footPath', true, false);
  checkSfx('footIndoor', true, false);
  checkSfx('doorOpen', true, true);
  checkSfx('door', true, true);
  checkSfx('doorClose', true, true);

  // Muted mode suppresses all new SFX cleanly
  audio.CD.audio.setMuted(true);
  const oMuted = oscCount, bMuted = bufCount;
  for (const name of ['footGrass', 'footPath', 'footIndoor', 'doorOpen', 'doorClose', 'door']) {
    audio.CD.audio.sfx(name);
  }
  assert.strictEqual(oscCount, oMuted, 'muted suppresses oscillator SFX');
  assert.strictEqual(bufCount, bMuted, 'muted suppresses noise SFX');
})();

// 4. Evolution silhouette climax holds safe >= 20-frame swap gap (<= 1.5 Hz) with no full-screen flash
(function testEvolutionFlickerClimax() {
  const h = shared;
  const CD = h.CD;
  boot(h, 'PistonTown', 4, 5, 'down', 14);
  const train = CD.train.make(1, 16); // evolves 1 -> 2
  CD.state.party = [train];

  CD.fx.a = 1;
  const task = CD.engine.spawn(CD.evolution.run(train, 2, false), 'evo-climax');

  // Advance past the initial "What? ... is evolving!" text box
  assert(h.until(() => CD.audio.current === 'evolve', 200, 'a'), 'entered evolution flicker phase');

  // Count frames and sprite swaps during silhouette transition until reveal spark triggers
  const startFrame = CD.frame;
  const sc = CD.engine.top();
  let lastSprite = sc.spriteId;
  const swapFrames = [];
  let maxFlash = 0;
  assert(h.until(() => {
    maxFlash = Math.max(maxFlash, CD.fx.flash);
    if (sc.spriteId !== lastSprite) {
      swapFrames.push(CD.frame);
      lastSprite = sc.spriteId;
    }
    return sc.spark > 0;
  }, 400), 'evolution reached reveal spark climax');

  const flickerTotal = CD.frame - startFrame;
  // Spec: 20-frame silhouette tween + swap loop capped at >= 20 frames (<= 1.5 Hz) until elapsed > 200
  const flickerElapsed = flickerTotal - 20;
  assert(flickerElapsed > 200, `expected evolution transition elapsed > 200 frames, got ${flickerElapsed}`);
  assert.strictEqual(maxFlash, 0, 'evolution must not emit a full-screen CD.fx.flash strobe');
  const gaps = swapFrames.slice(1).map((f, idx) => f - swapFrames[idx]);
  assert(gaps.length >= 9, `expected multiple safe silhouette swaps, got ${gaps.length}`);
  assert(
    gaps.every(g => g >= 20),
    `expected all evolution silhouette swap gaps >= 20 frames (<= 1.5 Hz), got ${JSON.stringify(gaps)}`
  );

  // Finish evolution
  assert(h.until(() => task.done, 400, 'a'), 'evolution completed');
  assert.strictEqual(train.id, 2, 'train evolved into species 2');
  assert.strictEqual(CD.fx.a, 0, 'standalone evolution fades back in');
  assert.strictEqual(CD.audio.current, 'piston', 'standalone evolution restores overworld music');
})();

// 5. Evolution B-cancel fades out cleanly and restores overworld music
(function testEvolutionCancelFade() {
  const h = shared;
  const CD = h.CD;
  boot(h, 'PistonTown', 4, 5, 'down', 15);
  const train = CD.train.make(1, 16);
  CD.state.party = [train];

  CD.fx.a = 1;
  const task = CD.engine.spawn(CD.evolution.run(train, 2, false), 'evo-cancel');
  assert(h.until(() => CD.audio.current === 'evolve', 200, 'a'), 'entered flicker phase');
  h.step(30);
  // Press B to cancel
  h.press('b', 1);
  // Wait for cancel message
  assert(h.until(() => h.topText() && h.topText().includes('stopped evolving'), 100), 'cancel dialogue shown');
  // Dismiss cancel message and observe fade-out (fx.a reaches 1) before fading back in
  let sawFullBlack = false;
  h.press('a', 1);
  assert(h.until(() => {
    if (CD.fx.a >= 1) sawFullBlack = true;
    return task.done;
  }, 150, 'a'), 'cancel task finished');

  assert.strictEqual(task.value, false, 'cancelled evolution returns false');
  assert.strictEqual(train.id, 1, 'train did not evolve on cancel');
  assert(sawFullBlack, 'cancel branch performed fade-out to solid black');
  assert.strictEqual(CD.fx.a, 0, 'standalone cancel faded back into overworld');
  assert.strictEqual(CD.audio.current, 'piston', 'standalone cancel restored overworld music');
})();

// 6. Chained post-battle evolutions with deferResume never flash overworld between trains
(function testChainedPostBattleDeferResume() {
  const h = shared;
  const CD = h.CD;
  boot(h, 'PistonTown', 4, 5, 'down', 16);
  const t1 = CD.train.make(1, 16);
  const t2 = CD.train.make(4, 16);
  CD.state.party = [t1, t2];

  const resumeCalls = [];
  const origResume = CD.overworld.resume;
  CD.overworld.resume = function () { resumeCalls.push(CD.frame); return origResume(); };
  try {
    // Simulate post-battle solid-black state and two chained deferred evolutions followed by encounters.afterBattle
    CD.fx.a = 1;
    let overworldVisibleBetween = false;
    const task = CD.engine.spawn((function* () {
      yield* CD.evolution.run(t1, 2, false, { deferResume: true });
      if (CD.fx.a < 1) overworldVisibleBetween = true;
      yield* CD.evolution.run(t2, 5, false, { deferResume: true });
      if (CD.fx.a < 1) overworldVisibleBetween = true;
      yield* CD.encounters.afterBattle('win');
    })(), 'chained-evo');

    assert(h.until(() => task.done, 1500, 'a'), 'chained evolutions and afterBattle completed');
    assert.strictEqual(t1.id, 2, 'first train evolved');
    assert.strictEqual(t2.id, 5, 'second train evolved');
    assert.strictEqual(overworldVisibleBetween, false, 'screen stayed black between chained evolutions');
    assert.strictEqual(resumeCalls.length, 1, 'overworld.resume called exactly once by encounters.afterBattle');
    assert.strictEqual(CD.fx.a, 0, 'encounters.afterBattle faded back in');
  } finally {
    CD.overworld.resume = origResume;
  }
})();

// 7. Item-triggered evolution in partyui.js fades out before evolution and resumes afterward
(function testItemEvolutionFade() {
  const h = shared;
  const CD = h.CD;
  boot(h, 'PistonTown', 4, 5, 'down', 17);
  const amp = CD.train.make(29, 20); // AMPEROAD evolves with thunderstone -> 30
  CD.state.party = [amp];
  CD.state.bag.thunderstone = 1;

  let sawFadeOutBeforeEvo = false;
  const origRun = CD.evolution.run;
  CD.evolution.run = function* (t, into, forced, opts) {
    if (CD.fx.a >= 1) sawFadeOutBeforeEvo = true;
    return yield* origRun(t, into, forced, opts);
  };
  try {
    const task = CD.engine.spawn(CD.bagScreen.useOn('thunderstone'), 'item-evo');
    // Select the first train in the party list, then advance through evolution
    assert(h.until(() => task.done, 1200, 'a'), 'item evolution completed');
    assert(sawFadeOutBeforeEvo, 'partyui.useOn faded out to black before starting evolution');
    assert.strictEqual(amp.id, 30, 'AMPEROAD evolved into species 30');
    assert.strictEqual(CD.fx.a, 0, 'screen faded back in after item evolution');
    assert.strictEqual(CD.audio.current, 'piston', 'overworld music resumed after item evolution');
  } finally {
    CD.evolution.run = origRun;
  }
})();

// 8. Branching evolution (LAMPLIGHT) displays visible U.ask prompt + choices over evolution backdrop
(function testBranchingEvolutionChoiceVisibility() {
  const h = shared;
  const CD = h.CD;
  boot(h, 'PistonTown', 4, 5, 'down', 18);
  const lamp = CD.train.make(134, 27); // LAMPLIGHT evolves at 28 -> [135 SEMAFOR, 127 FLAGMAN]
  lamp.moves = [CD.train.moveSlot('Charge Beam')];
  lamp.exp = CD.train.expAt(CD.species.get(134).growth, 28) - 1;
  CD.state.party = [lamp];

  // Start a real wild battle where LAMPLIGHT defeats a low-level foe and levels to 28
  const foe = CD.train.make(10, 2);
  foe.hp = 1;
  const task = CD.engine.spawn((function* () {
    const res = yield* CD.battleScene.battle({ kind: 'wild', enemy: [foe], terrain: 'grass' });
    yield* CD.encounters.afterBattle(res);
  })(), 'branch-battle');

  // Advance until the branching evolution Choice scene appears
  assert(h.until(() => {
    const top = CD.engine.top();
    return top && top.items && top.items.includes('SEMAFOR') && top.items.includes('FLAGMAN') && top.items.includes('CANCEL');
  }, 1200, 'a'), 'branching evolution U.ask choice appeared');

  const choice = CD.engine.top();
  assert.strictEqual(CD.fx.a, 0, 'screen faded into evolution backdrop before showing branching choice');
  assert(choice.under && choice.under.lines.join(' ').includes('LAMPLIGHT'), 'U.ask prompt text stays visible beneath choice');
  assert.deepStrictEqual(Array.from(choice.items), ['SEMAFOR', 'FLAGMAN', 'CANCEL'], 'choice lists branch names and CANCEL');

  // Let menu open animation finish and render framebuffer to verify non-black visible menu/backdrop pixels
  h.step(15);
  const screen = h.draw();
  const black = CD.gfx.hex('#000000');
  let nonBlack = 0;
  for (let i = 0; i < screen.data.length; i++) if (screen.data[i] !== black) nonBlack++;
  assert(nonBlack > screen.data.length * 0.5, `branching evolution screen must be visible, not black (${nonBlack}/${screen.data.length})`);

  // Select the second branch (FLAGMAN = 127)
  h.press('down', 4);
  h.press('a', 4);
  assert(h.until(() => task.done, 1500, 'a'), 'branching evolution and afterBattle completed');
  assert.strictEqual(lamp.id, 127, 'LAMPLIGHT evolved into selected branch FLAGMAN (127)');
  assert.strictEqual(CD.fx.a, 0, 'screen faded back into overworld');
  assert.strictEqual(CD.audio.current, 'piston', 'overworld music restored after branching evolution');

  // Verify selecting CANCEL on branching evolution leaves LAMPLIGHT unchanged and restores overworld cleanly
  const lamp2 = CD.train.make(134, 27);
  lamp2.moves = [CD.train.moveSlot('Charge Beam')];
  lamp2.exp = CD.train.expAt(CD.species.get(134).growth, 28) - 1;
  CD.state.party = [lamp2];
  const foe2 = CD.train.make(10, 2);
  foe2.hp = 1;
  const task2 = CD.engine.spawn((function* () {
    const res = yield* CD.battleScene.battle({ kind: 'wild', enemy: [foe2], terrain: 'grass' });
    yield* CD.encounters.afterBattle(res);
  })(), 'branch-cancel');

  assert(h.until(() => {
    const top = CD.engine.top();
    return top && top.items && top.items.includes('SEMAFOR') && top.items.includes('CANCEL');
  }, 1200, 'a'), 'second branching evolution choice appeared');
  h.press('b', 4); // B selects CANCEL
  assert(h.until(() => task2.done, 400, 'a'), 'cancelled branching evolution and afterBattle completed');
  assert.strictEqual(lamp2.id, 134, 'LAMPLIGHT remained unevolved after CANCEL');
  assert.strictEqual(CD.fx.a, 0, 'screen faded back into overworld after branching CANCEL');
  assert.strictEqual(CD.audio.current, 'piston', 'overworld music restored after branching CANCEL');
})();

console.log('overworld-evolution-polish.test: ok');
