// Comprehensive unit tests for Grand Transit Battle Feedback Director,
// expanded procedural Web Audio SFX, BattleGraphics canvas helpers,
// multi-hit staggering, fast-forward cleanup, reduced-motion gating,
// and headless Node safety.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

const CONSTANTS = require(path.join(ROOT, 'js', 'constants.js'));
global.CONSTANTS = CONSTANTS;
global.Utils = require(path.join(ROOT, 'js', 'utils.js'));
const moveData = require(path.join(ROOT, 'js', 'moves.js'));
Object.assign(global, moveData);
global.Items = require(path.join(ROOT, 'js', 'items.js')).Items;
global.TRAIN_SPECIES = require(path.join(ROOT, 'js', 'train-data.js'));

const AudioManager = require(path.join(ROOT, 'js', 'audio.js'));
const { BattleGraphics } = require(path.join(ROOT, 'js', 'graphics.js'));
const BattleFeedback = require(path.join(ROOT, 'js', 'battle-feedback.js'));
const Train = require(path.join(ROOT, 'js', 'train.js'));
const Battle = require(path.join(ROOT, 'js', 'battle.js'));

const S = CONSTANTS.BATTLE_STATES;

function makeMockAudioContext() {
    const tones = [];
    const noises = [];
    const ctx = {
        state: 'running',
        currentTime: 0,
        sampleRate: 44100,
        destination: {},
        resume: () => Promise.resolve(),
        createGain() {
            return {
                gain: {
                    value: 1,
                    setValueAtTime() {},
                    exponentialRampToValueAtTime() {}
                },
                connect() {}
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
                    }
                },
                connect() {},
                start(t) { tones.push({ freq: osc.frequency.value, wave: osc.type, start: t }); },
                stop() {}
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
                start() { noises.push({ frames: this.buffer ? this.buffer.getChannelData(0).length : 0 }); }
            };
        }
    };
    return { ctx, tones, noises };
}

function makeMockCtx({ withRotate = false } = {}) {
    const ops = { fillRects: [], arcs: [], strokes: [], rotates: [], fillTexts: [] };
    const ctx = {
        canvas: { width: CONSTANTS.CANVAS_WIDTH, height: CONSTANTS.CANVAS_HEIGHT },
        imageSmoothingEnabled: false,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        globalAlpha: 1,
        shadowColor: '',
        shadowBlur: 0,
        lineJoin: 'miter',
        save() {},
        restore() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        arcTo() {},
        ellipse() {},
        fill() {},
        stroke() { ops.strokes.push({ strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, alpha: this.globalAlpha }); },
        strokeRect() {},
        translate() {},
        scale() {},
        roundRect() {},
        createLinearGradient() { return { addColorStop() {} }; },
        measureText(t) { return { width: String(t).length * 8 }; },
        arc(x, y, r) { ops.arcs.push({ x, y, r, fillStyle: this.fillStyle, alpha: this.globalAlpha }); },
        fillRect(x, y, w, h) { ops.fillRects.push({ x, y, w, h, fillStyle: this.fillStyle, alpha: this.globalAlpha }); },
        fillText(text, x, y) { ops.fillTexts.push({ text: String(text), x, y }); }
    };
    if (withRotate) {
        ctx.rotate = (angle) => { ops.rotates.push(angle); };
    }
    return { ctx, ops };
}

function makeFixture({
    playerTrains,
    enemyTrains,
    isWild = true,
    items = { potion: 2, antidote: 2, ether: 2, boxcar: 3 }
} = {}) {
    const sounds = [];
    const announcements = [];
    const pTrains = playerTrains || [new Train(1, 12, ['Ram', 'Steam Jet', 'Multi-Track Drift', 'Mega Steam'])];
    const eTrains = enemyTrains || [new Train(10, 10, ['Ram'])];
    const player = {
        items: { ...items },
        party: pTrains,
        storage: [],
        registerSeen() {},
        registerCaught() {},
        addTrain(t) { this.party.push(t); return true; }
    };
    const game = {
        player,
        audio: { playSound(name) { sounds.push(name); } },
        announce(text, priority) { announcements.push({ text, priority }); }
    };
    const battle = new Battle(game, pTrains, eTrains, isWild);
    return { battle, sounds, announcements, player, game };
}

test('grand-transit.html loads js/battle-feedback.js before js/battle.js', () => {
    const html = fs.readFileSync(path.join(ROOT, 'grand-transit.html'), 'utf8');
    const feedbackIdx = html.indexOf('js/battle-feedback.js');
    const battleIdx = html.indexOf('js/battle.js');
    const motionIdx = html.indexOf('js/shared/motion-safety.js');
    assert.notEqual(feedbackIdx, -1, 'grand-transit.html must load js/battle-feedback.js');
    assert.notEqual(battleIdx, -1, 'grand-transit.html must load js/battle.js');
    assert.ok(motionIdx < feedbackIdx, 'battle-feedback.js loads after motion-safety.js');
    assert.ok(feedbackIdx < battleIdx, 'battle-feedback.js loads before battle.js');
});

test('AudioManager.playSound defines distinct procedural SFX for every battle cue without falling back to select', () => {
    const audio = new AudioManager();
    const mock = makeMockAudioContext();
    audio.context = mock.ctx;
    audio.master = mock.ctx.createGain();

    const measure = (name) => {
        const prevT = mock.tones.length;
        const prevN = mock.noises.length;
        audio.playSound(name);
        return {
            tones: mock.tones.slice(prevT),
            noises: mock.noises.slice(prevN)
        };
    };

    const selectSig = JSON.stringify(measure('select'));
    const battleKeys = [
        'hit', 'hit_super', 'hit_resist', 'hit_crit',
        'miss', 'recoil', 'faint',
        'status_inflict', 'status_tick',
        'stat_up', 'stat_down',
        'item_cure', 'pp_restore', 'heal',
        'switch_in', 'flee',
        'cursor', 'cancel',
        'ball_throw', 'ball_wobble', 'ball_breakout', 'catch'
    ];

    const signatures = new Set();
    for (const key of battleKeys) {
        assert.equal(audio.hasSound(key), true, `AudioManager must define dedicated sound "${key}"`);
        const res = measure(key);
        assert.ok(res.tones.length + res.noises.length > 0, `sound "${key}" must emit tones or noise`);
        const sig = JSON.stringify(res);
        assert.notEqual(sig, selectSig, `sound "${key}" must not fall back to select`);
        signatures.add(sig);
    }
    assert.equal(signatures.size, battleKeys.length, 'every battle sound cue produces a distinct procedural signature');
});

test('menu navigation, confirmation, cancellation, and flee emit expected SFX without breaking a11y', () => {
    const { battle, sounds, announcements } = makeFixture({ isWild: true });
    battle.state = S.MENU;
    battle.menuSelection = 0;
    sounds.length = 0;
    announcements.length = 0;

    // Main battle menu cursor + confirm into FIGHT
    battle.handleInput('right');
    assert.deepEqual(sounds, ['cursor']);
    assert.equal(announcements.at(-1).text, 'ITEM');

    battle.handleInput('down');
    battle.handleInput('left');
    battle.handleInput('up');
    assert.equal(battle.menuSelection, 0);
    assert.deepEqual(sounds, ['cursor', 'cursor', 'cursor', 'cursor']);
    battle.handleInput('a');
    assert.equal(battle.state, S.FIGHT);
    assert.equal(sounds.at(-1), 'select');

    // FIGHT cursor + cancel back to MENU
    sounds.length = 0;
    battle.handleInput('right');
    assert.equal(sounds.at(-1), 'cursor');
    battle.handleInput('b');
    assert.equal(battle.state, S.MENU);
    assert.equal(sounds.at(-1), 'cancel');

    // ITEM menu open, cursor, cancel
    sounds.length = 0;
    battle.menuSelection = 1;
    battle.handleInput('a');
    assert.equal(battle.state, S.ITEM);
    assert.equal(sounds.at(-1), 'select');
    battle.handleInput('right');
    assert.equal(sounds.at(-1), 'cursor');
    battle.handleInput('b');
    assert.equal(battle.state, S.MENU);
    assert.equal(sounds.at(-1), 'cancel');

    // LEARN_MOVE cursor + cancel
    sounds.length = 0;
    battle.pendingMoves.push({ train: battle.playerActive, move: 'Boiler Burst' });
    battle.state = S.LEARN_MOVE;
    battle.moveSelection = 0;
    battle.handleInput('down');
    assert.equal(sounds.at(-1), 'cursor');
    battle.handleInput('b');
    assert.equal(sounds.at(-1), 'cancel');

    // Wild flee attempt emits flee SFX
    sounds.length = 0;
    const origRand = Utils.randomInt;
    Utils.randomInt = () => 0;
    try {
        battle.attemptRun();
        assert.equal(sounds.at(-1), 'flee');
        assert.equal(battle.battleEnded, true);
    } finally {
        Utils.randomInt = origRand;
    }

    // Trainer battle blocked flee emits cancel SFX
    const trainerFix = makeFixture({ isWild: false });
    trainerFix.sounds.length = 0;
    trainerFix.battle.attemptRun();
    assert.equal(trainerFix.sounds.at(-1), 'cancel');
});

test('attacks differentiate normal, super-effective, resisted, critical, miss, confusion, and recoil feedback', () => {
    const origCalc = global.calculateDamage;
    const origRand = Utils.randomInt;

    try {
        Utils.randomInt = () => 1; // guaranteed accuracy hit

        const scenarios = [
            { name: 'normal', result: { hit: true, damage: 5, critical: false, effectiveness: 1 }, expectedSound: 'hit', expectedTier: 'normal' },
            { name: 'super', result: { hit: true, damage: 5, critical: false, effectiveness: 2 }, expectedSound: 'hit_super', expectedTier: 'super' },
            { name: 'resist', result: { hit: true, damage: 5, critical: false, effectiveness: 0.5 }, expectedSound: 'hit_resist', expectedTier: 'resist' },
            { name: 'crit', result: { hit: true, damage: 5, critical: true, effectiveness: 1 }, expectedSound: 'hit_crit', expectedTier: 'crit' }
        ];

        for (const sc of scenarios) {
            const { battle, sounds } = makeFixture();
            sounds.length = 0;
            global.calculateDamage = () => ({ ...sc.result });
            battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Ram' });
            assert.ok(sounds.includes(sc.expectedSound), `${sc.name} hit emits ${sc.expectedSound}`);
            assert.ok(battle.feedback.impactRings.some(r => r.tier === sc.expectedTier), `${sc.name} hit spawns ${sc.expectedTier} impact ring`);
            assert.ok(battle.feedback.isHitStopped(), `${sc.name} hit triggers hit-stop under default motion`);
        }

        // Miss emits miss SFX and starts dodge sidestep
        {
            const { battle, sounds } = makeFixture();
            sounds.length = 0;
            Utils.randomInt = () => 100; // force miss on 95-acc move
            battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Coal Throw' });
            assert.ok(sounds.includes('miss'), 'missed attack emits miss SFX');
            assert.equal(battle.feedback.dodge.enemy.active, true, 'missed attack starts defender dodge sidestep');
            battle.update(0.16);
            const tx = battle.feedback.getSpriteTransform('enemy', battle.enemyActive, false);
            assert.notEqual(tx.offsetX, 0, 'dodge sidestep translates defender sprite horizontally');
        }

        // Recoil emits recoil SFX and particles
        {
            const { battle, sounds } = makeFixture();
            sounds.length = 0;
            Utils.randomInt = () => 1;
            global.calculateDamage = () => ({ hit: true, damage: 12, critical: false, effectiveness: 1 });
            battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Mega Steam' });
            assert.ok(sounds.includes('recoil'), 'recoil move emits recoil SFX');
            assert.ok(battle.feedback.particles.length > 0, 'recoil spawns particles');
        }

        // Confusion self-hit emits hit SFX (and faint SFX if fatal)
        {
            const { battle, sounds } = makeFixture();
            sounds.length = 0;
            battle.volatile.player.confusedTurns = 2;
            battle.playerActive.currentHP = 1;
            battle.turnActions = [{ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Ram' }];
            Utils.randomInt = () => 1; // <= 50 triggers confusion self-hit
            battle.processNextAction();
            assert.ok(sounds.includes('hit'), 'confusion self-hit emits hit SFX');
            assert.ok(sounds.includes('faint'), 'fatal confusion self-hit emits faint SFX');
        }
    } finally {
        global.calculateDamage = origCalc;
        Utils.randomInt = origRand;
    }
});

test('multi-hit attacks stagger through animationQueue (< 3 Hz) and drain cleanly on fastForwardAnimations', () => {
    const origCalc = global.calculateDamage;
    const origRand = Utils.randomInt;
    try {
        const { battle, sounds } = makeFixture();
        sounds.length = 0;
        battle.enemyActive.maxHP = 200;
        battle.enemyActive.currentHP = 200;

        // First call is accuracy (<= 85), second call is hit count (3)
        let call = 0;
        Utils.randomInt = (min, max) => {
            call++;
            if (call === 1) return 10; // accuracy pass
            return Math.min(max, Math.max(min, 3)); // 3 hits
        };
        global.calculateDamage = () => ({ hit: true, damage: 10, critical: false, effectiveness: 1 });

        battle.state = S.ANIMATION;
        battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Multi-Track Drift' });

        // Hit 1 landed immediately; hit 2 is queued with WCAG-safe delay (> 1/3s)
        assert.equal(battle.enemyActive.currentHP, 190, 'first hit applies immediately');
        assert.equal(battle.animationQueue.length, 1, 'remaining multi-hit beat is queued');
        assert.ok(battle.animationQueue[0].delay > 1 / 3, `multi-hit delay stays < 3 Hz (got ${battle.animationQueue[0].delay}s)`);

        // Fast-forward drains all remaining hits cleanly with no stuck transient visuals
        battle.handleInput('a');
        assert.equal(battle.enemyActive.currentHP, 170, 'all 3 hits resolve after fast-forward');
        assert.equal(battle.animationQueue.length, 0, 'animationQueue is empty after fast-forward');
        assert.equal(battle.feedback.isHitStopped(), false, 'hit-stop cleared by fast-forward');
        assert.equal(battle.feedback.particles.length, 0, 'transient particles cleared by fast-forward');
        assert.equal(battle.feedback.impactRings.length, 0, 'transient impact rings cleared by fast-forward');
        assert.equal(sounds.filter(s => s === 'hit').length, 3, 'all 3 multi-hit beats emitted hit SFX');
        assert.ok(battle.messages.some(m => /Hit 3 times!/i.test(m)), 'logs total hit count');
    } finally {
        global.calculateDamage = origCalc;
        Utils.randomInt = origRand;
    }
});

test('fainting plays faint SFX and animates collapse smoothly instead of snapping directly to 0.45', () => {
    const origCalc = global.calculateDamage;
    const origRand = Utils.randomInt;
    try {
        const { battle, sounds } = makeFixture();
        sounds.length = 0;
        Utils.randomInt = () => 1;
        global.calculateDamage = () => ({ hit: true, damage: 999, critical: false, effectiveness: 1 });

        battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Ram' });
        assert.equal(battle.enemyActive.fainted, true);
        assert.ok(sounds.includes('faint'), 'fainting plays faint SFX');
        assert.equal(battle.feedback.collapse.enemy.active, true, 'collapse animation starts');

        const startTx = battle.feedback.getSpriteTransform('enemy', battle.enemyActive, false);
        assert.equal(startTx.offsetY, 0, 'collapse starts at platform height');
        assert.equal(startTx.alpha, 1, 'collapse starts at full opacity before sinking');

        battle.update(0.28);
        const midTx = battle.feedback.getSpriteTransform('enemy', battle.enemyActive, false);
        assert.ok(midTx.offsetY > 0, 'collapse sinks sprite downward mid-animation');
        assert.ok(midTx.alpha < 1 && midTx.alpha > 0.35, 'collapse fades progressively');

        battle.update(0.5);
        const endTx = battle.feedback.getSpriteTransform('enemy', battle.enemyActive, false);
        assert.ok(endTx.offsetY >= 40, 'collapse finishes sunk off platform');
        assert.equal(battle.feedback.collapse.enemy.active, false);
    } finally {
        global.calculateDamage = origCalc;
        Utils.randomInt = origRand;
    }
});

test('statuses, stat stages, endOfTurn ticks, items, switches, and captures trigger audio and visual cues', () => {
    const origRand = Utils.randomInt;
    try {
        Utils.randomInt = () => 1;

        // Status infliction + stat raise + stat drop
        {
            const { battle, sounds } = makeFixture();
            sounds.length = 0;
            battle.applyMoveEffect(
                { side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'High Beams' },
                MOVES_DB['High Beams']
            );
            assert.ok(sounds.includes('status_inflict'), 'status application emits status_inflict SFX');
            assert.ok(battle.feedback.particles.length > 0, 'status application spawns particles');

            sounds.length = 0;
            battle.applyMoveEffect(
                { side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Emergency Brake' },
                MOVES_DB['Emergency Brake']
            );
            assert.ok(sounds.includes('stat_up'), 'stat raise emits stat_up SFX');

            sounds.length = 0;
            battle.applyMoveEffect(
                { side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Whistle Blast' },
                MOVES_DB['Whistle Blast']
            );
            assert.ok(sounds.includes('stat_down'), 'stat drop emits stat_down SFX');
        }

        // End-of-turn burn/poison residual tick + faint
        {
            const { battle, sounds } = makeFixture();
            sounds.length = 0;
            battle.enemyActive.status = 'burn';
            battle.enemyActive.currentHP = 1;
            battle.endOfTurn();
            assert.ok(sounds.includes('status_tick'), 'residual burn damage emits status_tick SFX');
            assert.ok(sounds.includes('faint'), 'fatal residual burn emits faint SFX');
        }

        // Items (Potion, Status Cure, PP Restore) & Switch-in
        {
            const bench = new Train(2, 10, ['Ram']);
            const { battle, sounds } = makeFixture({
                playerTrains: [new Train(1, 10, ['Ram', 'Steam Jet']), bench]
            });

            // Potion
            sounds.length = 0;
            battle.playerActive.currentHP = Math.max(1, battle.playerActive.maxHP - 10);
            battle.usePotion('potion');
            assert.ok(sounds.includes('heal'), 'usePotion emits heal SFX');
            assert.ok(battle.feedback.particles.length > 0, 'usePotion spawns heal sparkles');

            // Status item
            sounds.length = 0;
            battle.feedback.particles.length = 0;
            battle.playerActive.status = 'poison';
            battle.useStatusItem(Items.get('antidote'));
            assert.ok(sounds.includes('item_cure'), 'useStatusItem emits item_cure SFX');
            assert.ok(battle.feedback.particles.length > 0, 'useStatusItem spawns cure sparkles');

            // PP item
            sounds.length = 0;
            battle.feedback.particles.length = 0;
            battle.playerActive.movePP.Ram = 1;
            battle.usePPItem(Items.get('ether'));
            assert.ok(sounds.includes('pp_restore'), 'usePPItem emits pp_restore SFX');
            assert.ok(battle.feedback.particles.length > 0, 'usePPItem spawns PP sparkles');

            // Switch-in
            sounds.length = 0;
            battle.switchToBenchedTrain();
            assert.ok(sounds.includes('switch_in'), 'switchToBenchedTrain emits switch_in SFX');
            assert.equal(battle.feedback.slide.player.active, true, 'switch-in starts slide animation');
        }

        // Capture throw, wobble, catch, and breakout
        {
            const { battle, sounds } = makeFixture();
            sounds.length = 0;
            Utils.randomInt = () => 0; // guaranteed catch
            battle.useBoxcar();
            assert.ok(sounds.includes('ball_throw'), 'useBoxcar emits ball_throw SFX');
            assert.ok(battle.feedback.captureBall && battle.feedback.captureBall.phase === 'throw', 'Trainball throw arc starts');

            // Mid-arc rises parabolically above straight line
            battle.update(0.225);
            assert.ok(battle.feedback.captureBall.y < 290, 'Trainball follows parabolic arc');

            // Drain wobble stages -> catch
            for (let i = 0; i < 6 && battle.animationQueue.length; i++) {
                battle.animationTimer = 1;
                battle.updateAnimation(1);
            }
            assert.ok(sounds.includes('ball_wobble'), 'capture shakes emit ball_wobble SFX');
            assert.ok(sounds.includes('catch'), 'successful capture emits catch SFX');
            assert.equal(battle.feedback.captureBall.phase, 'caught');

            // Breakout scenario
            const failFix = makeFixture();
            failFix.sounds.length = 0;
            Utils.randomInt = () => 255; // guaranteed breakout
            failFix.battle.useBoxcar();
            failFix.battle.animationTimer = 1;
            failFix.battle.updateAnimation(1);
            assert.ok(failFix.sounds.includes('ball_breakout'), 'failed capture emits ball_breakout SFX');
            assert.equal(failFix.battle.feedback.captureBall, null, 'captureBall clears on breakout');
            assert.ok(failFix.battle.feedback.particles.length > 0, 'breakout spawns burst particles');
        }
    } finally {
        Utils.randomInt = origRand;
    }
});

test('reduced motion suppresses hit-stop, shakes, dodge/slide/collapse offsets, and Trainball arc while keeping audio active', () => {
    const prevWin = globalThis.window;
    const prevGfx = globalThis.BattleGraphics;
    const prevAtlas = globalThis.spriteAtlas;
    try {
        globalThis.window = { ConductedMotionSafety: { prefersReducedMotion: () => true } };
        globalThis.BattleGraphics = BattleGraphics;
        globalThis.spriteAtlas = { draw() {} };

        const { battle, sounds } = makeFixture();
        sounds.length = 0;

        // Hit: audio plays, hit-stop and shakes suppressed
        battle.emitFeedback('hit', { targetSide: 'enemy', effectiveness: 2, critical: true });
        assert.ok(sounds.includes('hit_crit'), 'audio still plays under reduced motion');
        assert.equal(battle.feedback.isHitStopped(), false, 'hit-stop suppressed under reduced motion');
        assert.equal(battle.enemyShake, 0, 'shake suppressed under reduced motion');

        // Miss: audio plays, dodge offset suppressed
        battle.emitFeedback('miss', { targetSide: 'enemy' });
        assert.ok(sounds.includes('miss'), 'miss audio plays under reduced motion');
        battle.update(0.16);
        assert.equal(battle.feedback.getSpriteTransform('enemy', battle.enemyActive, true).offsetX, 0, 'dodge offset suppressed under reduced motion');

        // Switch-in: audio plays, slide suppressed
        battle.emitFeedback('switch_in', { side: 'player' });
        assert.ok(sounds.includes('switch_in'), 'switch_in audio plays under reduced motion');
        assert.equal(battle.feedback.getSpriteTransform('player', battle.playerActive, true).offsetX, 0, 'slide offset suppressed under reduced motion');

        // Faint: audio plays, collapse sinks 0px and uses gentle 0.45 opacity
        battle.enemyActive.fainted = true;
        battle.emitFeedback('faint', { side: 'enemy' });
        assert.ok(sounds.includes('faint'), 'faint audio plays under reduced motion');
        const faintTx = battle.feedback.getSpriteTransform('enemy', battle.enemyActive, true);
        assert.equal(faintTx.offsetY, 0, 'collapse vertical motion suppressed under reduced motion');
        assert.equal(faintTx.alpha, 0.45, 'fainted train shows static 0.45 opacity under reduced motion');

        // Trainball throw + wobble: audio plays, no rapid arc or rotation
        battle.emitFeedback('ball_throw', { blocked: false });
        battle.emitFeedback('ball_wobble', { shakes: 1 });
        battle.update(0.1);
        assert.ok(sounds.includes('ball_throw') && sounds.includes('ball_wobble'), 'capture audio plays under reduced motion');
        assert.equal(battle.feedback.captureBall.wobbleAngle, 0, 'wobble rotation suppressed under reduced motion');

        const { ctx, ops } = makeMockCtx({ withRotate: true });
        battle.render(ctx);
        assert.equal(ops.rotates.length, 0, 'no canvas rotate calls during reduced-motion Trainball render');
    } finally {
        if (prevWin === undefined) delete globalThis.window;
        else globalThis.window = prevWin;
        if (prevGfx === undefined) delete globalThis.BattleGraphics;
        else globalThis.BattleGraphics = prevGfx;
        if (prevAtlas === undefined) delete globalThis.spriteAtlas;
        else globalThis.spriteAtlas = prevAtlas;
    }
});

test('Battle and BattleFeedback remain headless-safe when game.audio, BattleGraphics, or DOM APIs are absent', () => {
    const prevGfx = globalThis.BattleGraphics;
    const prevAtlas = globalThis.spriteAtlas;
    try {
        delete globalThis.BattleGraphics;
        globalThis.spriteAtlas = { draw() {} };

        const battle = new Battle(null, [new Train(1, 8, ['Ram'])], [new Train(10, 8, ['Ram'])], true);
        assert.doesNotThrow(() => {
            battle.emitFeedback('hit', { targetSide: 'enemy', effectiveness: 2, critical: true });
            battle.emitFeedback('status_inflict', { targetSide: 'enemy', status: 'burn' });
            battle.emitFeedback('ball_throw', { blocked: false });
            battle.update(0.1);
            const { ctx } = makeMockCtx({ withRotate: false });
            battle.render(ctx);
            battle.fastForwardAnimations();
        }, 'battle feedback and rendering never throw without audio, BattleGraphics, or rotate()');
    } finally {
        if (prevGfx === undefined) delete globalThis.BattleGraphics;
        else globalThis.BattleGraphics = prevGfx;
        if (prevAtlas === undefined) delete globalThis.spriteAtlas;
        else globalThis.spriteAtlas = prevAtlas;
    }
});
