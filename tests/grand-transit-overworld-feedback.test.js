// Unit tests for Grand Transit overworld overlays, direct audio cues,
// mute/audio-context recovery, and reduced-motion transition gating.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function makeMockAudioContext(initialState = 'running') {
  const tones = [];
  const noises = [];
  let resumeCalls = 0;
  const ctx = {
    state: initialState,
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    resume() {
      resumeCalls++;
      ctx.state = 'running';
      return Promise.resolve();
    },
    createGain() {
      return {
        gain: {
          value: 1,
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    },
    createOscillator() {
      const osc = {
        type: 'square',
        frequency: {
          value: 0,
          setValueAtTime(freq, time) {
            osc.frequency.value = freq;
            osc._startTime = time;
          },
        },
        connect() {},
        start(t) { tones.push({ freq: osc.frequency.value, wave: osc.type, start: t }); },
        stop() {},
      };
      return osc;
    },
    createBuffer(channels, frames) {
      const data = new Float32Array(frames);
      return { getChannelData: () => data };
    },
    createBufferSource() {
      return {
        buffer: null,
        connect() {},
        start() { noises.push({ frames: this.buffer ? this.buffer.getChannelData(0).length : 0 }); },
      };
    },
  };
  return { ctx, tones, noises, getResumeCalls: () => resumeCalls };
}

function makeMockCanvas() {
  const fillRects = [];
  const fillTexts = [];
  const strokeRects = [];
  const canvas = { width: 768, height: 672 };
  const ctx2d = {
    canvas,
    imageSmoothingEnabled: false,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '16px monospace',
    textAlign: 'left',
    globalAlpha: 1,
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    arcTo() {},
    ellipse() {},
    fill() {},
    stroke() {},
    drawImage() {},
    measureText: (text) => ({ width: String(text || '').length * 8 }),
    fillRect(x, y, w, h) {
      fillRects.push({ x, y, w, h, fillStyle: this.fillStyle, globalAlpha: this.globalAlpha });
    },
    strokeRect(x, y, w, h) {
      strokeRects.push({ x, y, w, h, strokeStyle: this.strokeStyle, globalAlpha: this.globalAlpha });
    },
    fillText(text, x, y) {
      fillTexts.push({ text: String(text), x, y, globalAlpha: this.globalAlpha });
    },
  };
  canvas.getContext = () => ctx2d;
  return { canvas, ctx2d, fillRects, fillTexts, strokeRects };
}

function createSandbox(opts = {}) {
  const store = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const byId = opts.elementsById || {};

  const doc = {
    activeElement: null,
    body: { addEventListener() {} },
    getElementById: (id) => byId[id] || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };

  const win = {
    innerWidth: 1024,
    innerHeight: 768,
    document: doc,
    ConductedMotionSafety: opts.motionSafety || { prefersReducedMotion: () => false },
    ConductedA11yAnnouncer: opts.announcer || null,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener() {},
  };

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    Math, Date, Object, Array, String, Number, Boolean, Set, Map, JSON, Promise,
    Uint32Array, Uint8Array, Int16Array, Float32Array, Error, RangeError,
    setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
    window: win,
    document: doc,
    navigator: { userAgent: 'Node' },
    Image: class { constructor() { this.src = ''; } },
    module: { exports: {} },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const scripts = [
    'js/constants.js',
    'js/utils.js',
    'js/types.js',
    'js/train-data.js',
    'js/trainData.js',
    'js/npcData.js',
    'js/maps.js',
    'js/story.js',
    'js/items.js',
    'js/moves.js',
    'js/train.js',
    'js/battle.js',
    'js/player.js',
    'js/map.js',
    'js/ui.js',
    'js/world-maps.js',
    'js/input.js',
    'js/audio.js',
    'js/game.js',
  ];
  if (opts.includeMain) scripts.push('js/main.js');

  for (const rel of scripts) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, sandbox, { filename: rel });
  }

  return {
    sandbox,
    win,
    doc,
    emitWindow(type, ev) {
      for (const fn of (winListeners.get(type) || [])) fn(ev);
    },
    Game: vm.runInContext('Game', sandbox),
    AudioManager: vm.runInContext('AudioManager', sandbox),
    DialogueBox: vm.runInContext('DialogueBox', sandbox),
    Train: vm.runInContext('Train', sandbox),
    Player: vm.runInContext('Player', sandbox),
    CONSTANTS: vm.runInContext('CONSTANTS', sandbox),
    WORLD_MAPS: vm.runInContext('WORLD_MAPS', sandbox),
  };
}

async function runTests() {
  // 1. AudioManager new cues (cursor, blip, warp, encounter) + existing step & chug
  {
    const { AudioManager } = createSandbox();
    const audio = new AudioManager();
    const mock = makeMockAudioContext('running');
    audio.context = mock.ctx;
    audio.master = mock.ctx.createGain();

    const playAndMeasure = (name) => {
      const prevT = mock.tones.length;
      const prevN = mock.noises.length;
      audio.playSound(name);
      return {
        tones: mock.tones.slice(prevT),
        noises: mock.noises.slice(prevN),
      };
    };

    const cursor = playAndMeasure('cursor');
    assert.equal(cursor.tones.length, 1, 'cursor emits 1 tone');
    assert.equal(cursor.tones[0].freq, 523, 'cursor uses distinct 523Hz frequency');

    const blip = playAndMeasure('blip');
    assert.equal(blip.tones.length, 1, 'blip emits 1 tone');
    assert.equal(blip.tones[0].wave, 'triangle', 'blip uses soft triangle wave');

    const warp = playAndMeasure('warp');
    assert.ok(warp.tones.length >= 2 && warp.noises.length >= 1, 'warp emits tones and noise');

    const encounter = playAndMeasure('encounter');
    assert.equal(encounter.tones.length, 4, 'encounter emits 4-note sting');

    const step = playAndMeasure('step');
    assert.equal(step.noises.length, 1, 'step emits footstep noise');

    const chug = playAndMeasure('chug');
    assert.ok(chug.tones.length >= 1 && chug.noises.length >= 1, 'chug remains available');
  }

  // 2. AudioManager.toggleMute preserves and resumes lastMusic (running + suspended AudioContext)
  {
    const { AudioManager } = createSandbox();
    const audio = new AudioManager();
    const mock = makeMockAudioContext('running');
    audio.context = mock.ctx;
    audio.master = mock.ctx.createGain();

    audio.playMusic('overworld');
    assert.equal(audio.currentMusic, 'overworld');
    assert.equal(audio.lastMusic, 'overworld');

    // Mute stops playback but remembers track
    assert.equal(audio.toggleMute(), true);
    assert.equal(audio.currentMusic, null);
    assert.equal(audio.lastMusic, 'overworld');

    // Unmute immediately restores previous track
    assert.equal(audio.toggleMute(), false);
    assert.equal(audio.currentMusic, 'overworld');

    // Track requested while muted is remembered and played on unmute
    assert.equal(audio.toggleMute(), true);
    audio.playMusic('battle');
    assert.equal(audio.currentMusic, null);
    assert.equal(audio.lastMusic, 'battle');
    assert.equal(audio.toggleMute(), false);
    assert.equal(audio.currentMusic, 'battle');

    audio.stopMusic();

    // Suspended AudioContext recovery on unmute
    const suspendedMock = makeMockAudioContext('suspended');
    const suspendedAudio = new AudioManager();
    suspendedAudio.context = suspendedMock.ctx;
    suspendedAudio.master = suspendedMock.ctx.createGain();

    suspendedAudio.playMusic('title');
    assert.equal(suspendedAudio.pendingMusic, 'title');
    assert.equal(suspendedAudio.lastMusic, 'title');
    suspendedAudio.toggleMute(); // mute
    assert.equal(suspendedAudio.muted, true);
    assert.equal(suspendedAudio.lastMusic, 'title');
    suspendedAudio.toggleMute(); // unmute triggers unlock() and resumes 'title'
    await Promise.resolve();
    assert.equal(suspendedMock.getResumeCalls(), 1, 'unmuting suspended context calls resume()');
    assert.equal(suspendedAudio.currentMusic, 'title', 'pending track resumes once unlocked');
    suspendedAudio.stopMusic();
  }

  // 3. setupMuteControl (header button & U key) + Options menu resume music in ALL 9 states
  {
    const attrs = new Map();
    const btnListeners = [];
    const muteBtn = {
      id: 'header-mute-btn',
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) || null,
      addEventListener: (t, fn) => { if (t === 'click') btnListeners.push(fn); },
      blur() {},
    };
    const muteLabel = { id: 'header-mute-label', textContent: 'Mute audio' };
    const { sandbox, emitWindow, Game, CONSTANTS } = createSandbox({
      includeMain: true,
      elementsById: { 'header-mute-btn': muteBtn, 'header-mute-label': muteLabel },
    });

    const { canvas } = makeMockCanvas();
    const game = new Game(canvas);
    const mock = makeMockAudioContext('running');
    game.audio.context = mock.ctx;
    game.audio.master = mock.ctx.createGain();

    sandbox.setupMuteControl(game);

    const allStates = [
      [CONSTANTS.STATES.TITLE, 'title'],
      [CONSTANTS.STATES.INTRO, 'title'],
      [CONSTANTS.STATES.STARTER_SELECTION, 'title'],
      [CONSTANTS.STATES.OVERWORLD, 'overworld'],
      [CONSTANTS.STATES.MENU, 'overworld'],
      [CONSTANTS.STATES.DIALOGUE, 'overworld'],
      [CONSTANTS.STATES.FAST_TRAVEL, 'overworld'],
      [CONSTANTS.STATES.BATTLE, 'battle'],
      [CONSTANTS.STATES.BATTLE_SUMMARY, 'victory'],
    ];

    for (const [state, track] of allStates) {
      game.audio.playMusic(track);
      game.state = state;

      // Mute & unmute via header button
      btnListeners.forEach((fn) => fn({ detail: 1 }));
      assert.equal(game.audio.muted, true, `header button mutes in ${state}`);
      assert.equal(game.audio.currentMusic, null);
      btnListeners.forEach((fn) => fn({ detail: 1 }));
      assert.equal(game.audio.muted, false, `header button unmutes in ${state}`);
      assert.equal(game.audio.currentMusic, track, `header button resumes ${track} in ${state}`);

      // Mute & unmute via U key
      emitWindow('keydown', { key: 'u', repeat: false, target: null });
      assert.equal(game.audio.muted, true, `U key mutes in ${state}`);
      emitWindow('keydown', { key: 'U', repeat: false, target: null });
      assert.equal(game.audio.muted, false, `U key unmutes in ${state}`);
      assert.equal(game.audio.currentMusic, track, `U key resumes ${track} in ${state}`);
    }

    // Options menu toggle resumes the PREVIOUS track (e.g. 'battle'), not hardcoded 'overworld'
    game.audio.playMusic('battle');
    game.state = CONSTANTS.STATES.MENU;
    game.menuOverlay = 'OPTIONS';
    game.optionsSelection = 0;
    game.input.keyJustPressed.Enter = true;
    game.updateMenuOptions();
    assert.equal(game.audio.muted, true, 'Options menu mutes audio');
    assert.equal(attrs.get('aria-pressed'), 'true', 'Options menu syncs header mute button');
    game.input.reset();

    game.input.keyJustPressed.Enter = true;
    game.updateMenuOptions();
    assert.equal(game.audio.muted, false, 'Options menu unmutes audio');
    assert.equal(game.audio.currentMusic, 'battle', 'Options menu resumes previous active track instead of hardcoding overworld');
    assert.equal(attrs.get('aria-pressed'), 'false');
    game.audio.stopMusic();
  }

  // 4. transitionToMap synchronous update + warp sound + fade overlay + destination banner
  {
    const { Game, CONSTANTS } = createSandbox();
    const { canvas, fillRects, fillTexts } = makeMockCanvas();
    const game = new Game(canvas);
    game.state = CONSTANTS.STATES.OVERWORLD;
    const played = [];
    game.audio.playSound = (name) => played.push(name);

    const ok = game.transitionToMap({ mapId: 'CoalHarbor', x: 5, y: 5, dir: 'down' });
    assert.equal(ok, true);
    assert.equal(game.currentMap.id, 'CoalHarbor', 'synchronous currentMap update');
    assert.equal(game.player.currentMap, 'CoalHarbor', 'synchronous player.currentMap update');
    assert.ok(played.includes('warp'), 'transitionToMap plays warp cue');
    assert.ok(game.transitionEffect && game.transitionEffect.type === 'warp', 'warp transition effect started');
    assert.ok(game.locationBanner && game.locationBanner.text === (game.currentMap.name || 'CoalHarbor'), 'destination banner set');

    // Render shows banner text and fade overlay
    fillRects.length = 0;
    fillTexts.length = 0;
    game.update(0.05);
    game.render();
    assert.ok(fillTexts.some((t) => t.text === game.locationBanner.text), 'destination banner renders on overworld');
    assert.ok(fillRects.some((r) => r.x === 0 && r.y === 0 && r.w === canvas.width && r.h === canvas.height && String(r.fillStyle).startsWith('rgba(24, 24, 24,')), 'warp fade curtain renders');

    // Advancing time clears both overlays cleanly
    game.update(0.5);
    assert.equal(game.transitionEffect, null, 'warp transition expires');
    assert.ok(game.locationBanner !== null, 'location banner remains visible after brief fade');
    game.update(2.5);
    assert.equal(game.locationBanner, null, 'location banner expires cleanly');
  }

  // 5. startBattle & startTrainerBattle synchronous BATTLE state + encounter cue + wipe overlay
  {
    const { Game, Train, CONSTANTS } = createSandbox();
    const { canvas, fillRects } = makeMockCanvas();
    const game = new Game(canvas);
    game.player.party = [new Train(1, 10)];
    const played = [];
    game.audio.playSound = (name) => played.push(name);

    game.startBattle(new Train(10, 8), false);
    assert.equal(game.state, CONSTANTS.STATES.BATTLE, 'startBattle synchronously enters BATTLE');
    assert.ok(played.includes('encounter'), 'startBattle plays encounter cue');
    assert.ok(game.transitionEffect && game.transitionEffect.type === 'encounter', 'encounter wipe overlay started');

    // Under default motion, encounter wipe renders top/bottom curtains with 0 Hz strobing (< 3 Hz)
    const alphas = [];
    for (let f = 0; f < 30; f++) {
      fillRects.length = 0;
      game.renderTransitionOverlay(game.ctx);
      const curtain = fillRects.find((r) => r.x === 0 && r.y === 0 && r.w === canvas.width && r.h > 0 && r.h < canvas.height);
      if (curtain) alphas.push(curtain.h);
      game.update(1 / 60);
    }
    assert.ok(alphas.length > 0, 'encounter wipe draws parting curtains under full motion');
    for (let i = 1; i < alphas.length; i++) {
      assert.ok(alphas[i] <= alphas[i - 1], 'encounter curtain opens monotonically with zero strobing (< 3 Hz)');
    }

    // startTrainerBattle also sets BATTLE synchronously, plays encounter, and starts transition
    played.length = 0;
    game.transitionEffect = null;
    game.startTrainerBattle({
      id: 'test_trainer',
      name: 'Conductor Test',
      type: 'trainer',
      party: [{ speciesId: 2, level: 7 }],
    });
    assert.equal(game.state, CONSTANTS.STATES.BATTLE, 'startTrainerBattle synchronously enters BATTLE');
    assert.ok(played.includes('encounter'), 'startTrainerBattle plays encounter cue');
    assert.ok(game.transitionEffect && game.transitionEffect.type === 'encounter', 'trainer encounter overlay started');
  }

  // 6. Reduced motion suppresses animated encounter curtains while keeping destination banner visible
  {
    const { Game, Train, CONSTANTS } = createSandbox({
      motionSafety: { prefersReducedMotion: () => true },
    });
    const { canvas, fillRects, fillTexts } = makeMockCanvas();
    const game = new Game(canvas);
    game.player.party = [new Train(1, 10)];

    game.startBattle(new Train(10, 8), false);
    assert.equal(game.transitionEffect.reducedMotion, true);
    fillRects.length = 0;
    game.renderTransitionOverlay(game.ctx);
    assert.equal(fillRects.length, 1, 'reduced-motion encounter renders only a single static fade rect (no parting curtains or seam flash)');
    assert.equal(fillRects[0].h, canvas.height, 'reduced-motion encounter fade covers canvas uniformly');

    // Destination banner remains visible at full opacity under reduced motion
    game.state = CONSTANTS.STATES.OVERWORLD;
    game.transitionToMap({ mapId: 'CoalHarbor', x: 5, y: 5 });
    fillTexts.length = 0;
    game.renderOverworld(game.ctx);
    const bannerDraw = fillTexts.find((t) => t.text === (game.currentMap.name || 'CoalHarbor'));
    assert.ok(bannerDraw, 'destination banner remains visible under reduced motion');
    assert.equal(bannerDraw.globalAlpha, 1, 'reduced-motion destination banner renders at full static opacity');
  }

  // 7. Walking step cue, DialogueBox throttled blips, and menu cursor cues (keyboard + virtual touch)
  {
    const { Game, DialogueBox, Train, CONSTANTS } = createSandbox();
    const { canvas } = makeMockCanvas();
    const game = new Game(canvas);
    const played = [];
    game.audio.playSound = (name) => played.push(name);

    // 7a. Overworld step cue
    game.currentMap = {
      id: 'TestMap',
      getTile: () => 1,
      isWalkable: () => true,
      warps: [],
    };
    game.player.move = () => true;
    assert.equal(game.tryMovePlayer(CONSTANTS.DIRECTIONS.RIGHT), true);
    assert.deepEqual(played, ['step'], 'successful tile step emits step sound');

    played.length = 0;
    game.player.move = () => false;
    assert.equal(game.tryMovePlayer(CONSTANTS.DIRECTIONS.RIGHT), false);
    assert.deepEqual(played, [], 'blocked movement does not emit step sound');

    // 7b. DialogueBox throttled blip every 3rd non-whitespace character
    played.length = 0;
    const dlg = new DialogueBox(game.audio);
    dlg.show([{ speaker: 'Guide', text: 'ab c de f' }]); // non-whitespace chars: a(1), b(2), c(3->blip), d(4), e(5), f(6->blip)
    dlg.textSpeed = 10;
    for (let i = 0; i < 9; i++) dlg.update(0.1); // reveals 1 char per tick
    assert.deepEqual(played, ['blip', 'blip'], 'DialogueBox emits blip on every 3rd non-whitespace char');

    // onBlip callback also works and unattached DialogueBox does not throw
    let callbackBlips = 0;
    const cbDlg = new DialogueBox();
    cbDlg.onBlip = () => { callbackBlips++; };
    cbDlg.show([{ text: '123456' }]);
    cbDlg.textSpeed = 10;
    for (let i = 0; i < 6; i++) cbDlg.update(0.1);
    assert.equal(callbackBlips, 2, 'DialogueBox supports onBlip callback');

    const silentDlg = new DialogueBox();
    silentDlg.show([{ text: 'hello world' }]);
    assert.doesNotThrow(() => silentDlg.update(1), 'DialogueBox without audio/callback is safe');

    // 7c. Menu cursor cues across all 7 handlers for both keyboard and virtual touch inputs
    game.player.party = [new Train(1, 10), new Train(2, 12)];
    game.player.storage = [new Train(3, 8)];
    game.player.items = { potion: 2, super_potion: 1 };

    const expectCursor = (label, fn) => {
      played.length = 0;
      fn();
      game.input.reset();
      assert.ok(played.includes('cursor'), `${label} emits cursor sound`);
    };

    // Main menu (keyboard + virtual touch)
    game.state = CONSTANTS.STATES.MENU;
    game.menuOverlay = null;
    game.menuSelection = 0;
    expectCursor('main menu keyboard down', () => {
      game.input.keyJustPressed.ArrowDown = true;
      game.updateMainMenu();
    });
    expectCursor('main menu virtual up', () => {
      game.input.simulateKeyRelease('up');
      game.input.simulateKeyPress('up');
      game.updateMainMenu();
    });

    // Bag list & use_on_train
    game.menuOverlay = 'BAG';
    game.bagMode = 'list';
    game.bagSelection = 0;
    expectCursor('bag list keyboard down', () => {
      game.input.keyJustPressed.ArrowDown = true;
      game.updateMenuBag();
    });
    game.bagMode = 'use_on_train';
    game.trainSelection = 0;
    expectCursor('bag use_on_train virtual down', () => {
      game.input.simulateKeyRelease('down');
      game.input.simulateKeyPress('down');
      game.updateMenuBag();
    });

    // Trains menu
    game.menuOverlay = 'TRAINS';
    game.trainSelection = 0;
    expectCursor('trains menu keyboard down', () => {
      game.input.keyJustPressed.ArrowDown = true;
      game.updateMenuTrains();
    });

    // Traindex filter & list
    game.menuOverlay = 'TRAINDEX';
    game.traindexSelection = 0;
    expectCursor('traindex filter virtual right', () => {
      game.input.simulateKeyRelease('right');
      game.input.simulateKeyPress('right');
      game.updateMenuTraindex();
    });
    game.traindexFilter = { status: 'ALL', letter: '' };
    expectCursor('traindex list keyboard down', () => {
      game.input.keyJustPressed.ArrowDown = true;
      game.updateMenuTraindex();
    });

    // Save menu
    game.menuOverlay = 'SAVE';
    game.saveSelection = 0;
    game.saveMessage = '';
    expectCursor('save menu virtual right', () => {
      game.input.simulateKeyRelease('right');
      game.input.simulateKeyPress('right');
      game.updateMenuSave();
    });

    // Options menu
    game.menuOverlay = 'OPTIONS';
    game.optionsSelection = 0;
    expectCursor('options menu keyboard down', () => {
      game.input.keyJustPressed.ArrowDown = true;
      game.updateMenuOptions();
    });

    // Depot menu
    game.bagMode = 'depot';
    game.trainSelection = 0;
    expectCursor('depot menu virtual down', () => {
      game.input.simulateKeyRelease('down');
      game.input.simulateKeyPress('down');
      game.updateDepotMenu();
    });
  }

  // 8. Object.create(Game.prototype) + minimal audio stub compatibility
  {
    const { Game, Player, Train, WORLD_MAPS } = createSandbox();
    const stubGame = Object.create(Game.prototype);
    stubGame.maps = WORLD_MAPS;
    stubGame.currentMap = WORLD_MAPS.PistonTown;
    stubGame.player = new Player();
    stubGame.player.party = [new Train(1, 10)];
    stubGame.audio = { playMusic() {} };
    stubGame.state = 'loading';

    assert.doesNotThrow(() => stubGame.update(0.016), 'Object.create(Game.prototype) update does not throw');
    assert.doesNotThrow(() => stubGame.transitionToMap({ mapId: 'CoalHarbor', x: 5, y: 5 }), 'minimal audio stub transitionToMap does not throw');
    assert.doesNotThrow(() => stubGame.startBattle(new Train(10, 5), false), 'minimal audio stub startBattle does not throw');
  }

  console.log('grand-transit-overworld-feedback.test: ok');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
