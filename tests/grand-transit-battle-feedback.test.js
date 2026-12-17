// Unit tests for Grand Transit battle feedback director, expanded procedural
// Web Audio SFX, BattleGraphics canvas effects, multi-hit staggering,
// fast-forward cleanup, reduced-motion gating, and headless safety.
// Uses indexOf-based HTML inspection (no HTML tag regexes).
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

const CONSTANTS = require(path.join(ROOT, 'js', 'constants.js'));
global.CONSTANTS = CONSTANTS;
const Utils = require(path.join(ROOT, 'js', 'utils.js'));
global.Utils = Utils;
const moveData = require(path.join(ROOT, 'js', 'moves.js'));
Object.assign(global, moveData);
global.Items = require(path.join(ROOT, 'js', 'items.js')).Items;
global.TRAIN_SPECIES = require(path.join(ROOT, 'js', 'train-data.js'));
const AudioManager = require(path.join(ROOT, 'js', 'audio.js'));
const { BattleGraphics } = require(path.join(ROOT, 'js', 'graphics.js'));
const BattleFeedback = require(path.join(ROOT, 'js', 'battle-feedback.js'));
global.BattleFeedback = BattleFeedback;
const Train = require(path.join(ROOT, 'js', 'train.js'));
const Battle = require(path.join(ROOT, 'js', 'battle.js'));

const S = CONSTANTS.BATTLE_STATES;

function makeMockAudioContext() {
    const events = [];
    const ctx = {
        state: 'running',
        currentTime: 0,
        sampleRate: 44100,
        destination: {},
        createGain() {
            return {
                gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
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
                        osc._t = time;
                    }
                },
                connect() {},
                start(t) { events.push(`tone:${osc.type}:${osc.frequency.value}:${Math.round((t || 0) * 1000)}`); },
                stop() {}
            };
            return osc;
        },
        createBuffer(ch, frames) {
            const data = new Float32Array(frames);
            return { getChannelData: () => data };
        },
        createBufferSource() {
            return {
                buffer: null,
                connect() {},
                start(t) { events.push(`noise:${this.buffer.getChannelData(0).length}:${Math.round((t || 0) * 1000)}`); }
            };
        }
    };
    return { ctx, events };
}

function makeStubCtx() {
    const ops = { fillRect: 0, stroke: 0, arc: 0, rotate: 0, translate: [] };
    const noop = () => {};
    return {
        ops,
        ctx: {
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
            save: noop,
            restore: noop,
            beginPath: noop,
            closePath: noop,
            moveTo: noop,
            lineTo: noop,
            arcTo: noop,
            ellipse: noop,
            fill: noop,
            strokeRect: noop,
            fillText: noop,
            scale: noop,
            roundRect: noop,
            arc() { ops.arc++; },
            stroke() { ops.stroke++; },
            fillRect() { ops.fillRect++; },
            rotate() { ops.rotate++; },
            translate(x, y) { ops.translate.push({ x, y }); },
            measureText: (t) => ({ width: String(t).length * 8 }),
            createLinearGradient: () => ({ addColorStop: noop })
        }
    };
}

function makeFixture({ items = {}, moves = ['Ram', 'Steam Jet'], party = null, enemyParty = null, isWild = true } = {}) {
    const sounds = [];
    const announcements = [];
    const playerTrains = party || [new Train(1, 15, moves)];
    const enemyTrains = enemyParty || [new Train(10, 10, ['Ram'])];
    const player = {
        items: { ...items },
        party: playerTrains,
        storage: [],
        registerSeen() {},
        registerCaught() {},
        addTrain() { return true; }
    };
    const game = {
        player,
        audio: { playSound(name) { sounds.push(name); } },
        announce(text, priority) { announcements.push({ text, priority }); }
    };
    const battle = new Battle(game, playerTrains, enemyTrains, isWild);
    return { battle, playerTrains, enemyTrains, player, game, sounds, announcements };
}

// ---------------------------------------------------------------------------
// 1. grand-transit.html loads js/battle-feedback.js before js/battle.js
// ---------------------------------------------------------------------------
{
    const html = fs.readFileSync(path.join(ROOT, 'grand-transit.html'), 'utf8');
    const feedbackIdx = html.indexOf('js/battle-feedback.js');
    const battleIdx = html.indexOf('js/battle.js');
    assert.notEqual(feedbackIdx, -1, 'grand-transit.html must load js/battle-feedback.js');
    assert.notEqual(battleIdx, -1, 'grand-transit.html must load js/battle.js');
    assert.ok(feedbackIdx < battleIdx, 'js/battle-feedback.js must load before js/battle.js');
}

// ---------------------------------------------------------------------------
// 2. AudioManager.playSound defines distinct procedural SFX for every battle cue
// ---------------------------------------------------------------------------
{
    const battleCues = [
        'superEffective', 'resisted', 'critical', 'miss', 'recoil', 'faint',
        'statusInflict', 'statusTick', 'statUp', 'statDown',
        'itemCure', 'ppRestore', 'switchIn',
        'flee', 'fleeFail', 'cursor',
        'ballThrow', 'ballWobble', 'ballBreakout',
        'hit', 'heal', 'catch', 'cancel'
    ];
    const manager = new AudioManager();
    const recordSig = (name) => {
        const mock = makeMockAudioContext();
        manager.context = mock.ctx;
        manager.master = mock.ctx.createGain();
        manager.playSound(name);
        return mock.events.join('|');
    };

    const selectSig = recordSig('select');
    assert.ok(selectSig.length > 0, 'select produces procedural audio events');

    const seen = new Map();
    for (const cue of battleCues) {
        const sig = recordSig(cue);
        assert.ok(sig.length > 0, `battle cue "${cue}" emits Web Audio nodes`);
        assert.notEqual(sig, selectSig, `battle cue "${cue}" must not fall back to select`);
        assert.ok(!seen.has(sig), `battle cue "${cue}" has a distinct signature (collided with ${seen.get(sig)})`);
        seen.set(sig, cue);
    }
}

// ---------------------------------------------------------------------------
// 3. Menu navigation, confirm, cancel, and flee audio cues + a11y intact
// ---------------------------------------------------------------------------
{
    const { battle, sounds, announcements } = makeFixture({
        items: { potion: 2, antidote: 1 },
        moves: ['Ram', 'Steam Jet']
    });
    const origRandomInt = Utils.randomInt;
    try {
        battle.state = S.MENU;
        battle.menuSelection = 0;
        sounds.length = 0;
        announcements.length = 0;

        battle.handleInput('right');
        assert.equal(sounds.at(-1), 'cursor');
        assert.equal(announcements.at(-1).text, 'ITEM');

        battle.handleInput('a');
        assert.equal(battle.state, S.ITEM);
        assert.equal(sounds.at(-1), 'select');

        battle.handleInput('right');
        assert.equal(sounds.at(-1), 'cursor');

        battle.handleInput('b');
        assert.equal(battle.state, S.MENU);
        assert.equal(sounds.at(-1), 'cancel');

        // FIGHT submenu cursor, cancel, and confirm
        battle.menuSelection = 0;
        battle.handleInput('a');
        assert.equal(battle.state, S.FIGHT);
        assert.equal(sounds.at(-1), 'select');
        battle.handleInput('right');
        assert.equal(sounds.at(-1), 'cursor');
        battle.handleInput('b');
        assert.equal(sounds.at(-1), 'cancel');

        // LEARN_MOVE cursor and cancel
        battle.pendingMoves.push({ train: battle.playerActive, move: 'Boiler Burst' });
        battle.state = S.LEARN_MOVE;
        battle.moveSelection = 0;
        sounds.length = 0;
        battle.handleInput('down');
        assert.equal(sounds.at(-1), 'cursor');
        battle.handleInput('b');
        assert.equal(sounds.at(-1), 'cancel');

        // Flee blocked in trainer battle
        const trainerBattle = makeFixture({ isWild: false });
        trainerBattle.battle.attemptRun();
        assert.equal(trainerBattle.sounds.at(-1), 'cancel');

        // Flee failed in wild battle
        const failRun = makeFixture({ isWild: true });
        failRun.battle.playerActive.speed = 10;
        failRun.battle.enemyActive.speed = 100;
        Utils.randomInt = () => 255;
        failRun.battle.attemptRun();
        assert.equal(failRun.sounds.at(-1), 'fleeFail');

        // Flee succeeded in wild battle
        const okRun = makeFixture({ isWild: true });
        okRun.battle.playerActive.speed = 100;
        okRun.battle.enemyActive.speed = 10;
        Utils.randomInt = () => 0;
        okRun.battle.attemptRun();
        assert.equal(okRun.sounds.at(-1), 'flee');
    } finally {
        Utils.randomInt = origRandomInt;
    }
}

// ---------------------------------------------------------------------------
// 4. Attacks: hit tiers, hit-stop, miss dodge, recoil, confusion, faint collapse
// ---------------------------------------------------------------------------
{
    const origRandomInt = Utils.randomInt;
    const origCalc = global.calculateDamage;
    try {
        const { battle, sounds } = makeFixture({ moves: ['Ram', 'Mega Steam'] });
        battle.state = S.ANIMATION;
        Utils.randomInt = () => 1;

        // Super-effective hit
        global.calculateDamage = () => ({ hit: true, damage: 10, critical: false, effectiveness: 2 });
        sounds.length = 0;
        battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Ram' });
        assert.ok(sounds.includes('superEffective'), 'super-effective hit plays superEffective SFX');
        assert.ok(battle.feedback.hitStop > 0, 'super-effective hit sets hit-stop pause');
        assert.ok(battle.feedback.getImpactScale('enemy') > 1.1, 'super-effective hit scales impact burst up');

        // Resisted hit
        battle.feedback.hitStop = 0;
        global.calculateDamage = () => ({ hit: true, damage: 4, critical: false, effectiveness: 0.5 });
        sounds.length = 0;
        battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Ram' });
        assert.ok(sounds.includes('resisted'), 'resisted hit plays resisted SFX');
        assert.ok(battle.feedback.getImpactScale('enemy') < 1, 'resisted hit scales impact burst down');

        // Critical hit
        battle.feedback.hitStop = 0;
        global.calculateDamage = () => ({ hit: true, damage: 12, critical: true, effectiveness: 1 });
        sounds.length = 0;
        battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Ram' });
        assert.ok(sounds.includes('critical'), 'critical hit plays critical SFX');
        assert.ok(battle.feedback.hitStop >= 0.09, 'critical hit sets longer hit-stop');
        assert.ok(battle.feedback.getImpactScale('enemy') >= 1.4, 'critical hit scales impact burst');

        // Miss triggers dodge sidestep and miss SFX (Mega Steam has accuracy 90)
        Utils.randomInt = () => 100;
        sounds.length = 0;
        battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Mega Steam' });
        assert.ok(sounds.includes('miss'), 'miss plays miss SFX');
        battle.update(0.1);
        const dodgeTx = battle.feedback.getSpriteTransform('enemy', battle.enemyActive);
        assert.notEqual(dodgeTx.dx, 0, 'miss triggers enemy dodge sidestep offset');

        // Recoil + faint collapse
        Utils.randomInt = () => 1;
        battle.enemyActive.currentHP = 5;
        global.calculateDamage = () => ({ hit: true, damage: 20, critical: false, effectiveness: 1 });
        sounds.length = 0;
        battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Mega Steam' });
        assert.ok(sounds.includes('recoil'), 'recoil move plays recoil SFX');
        assert.ok(sounds.includes('faint'), 'lethal hit plays faint SFX');
        assert.equal(battle.feedback.faint.enemy.active, true, 'faint starts collapse animation');
        battle.feedback.hitStop = 0;
        battle.update(0.2);
        const midFaint = battle.feedback.getSpriteTransform('enemy', battle.enemyActive);
        assert.ok(midFaint.dy > 0, 'faint collapse drops sprite vertically');
        assert.ok(midFaint.alpha < 1 && midFaint.alpha > 0.35, 'faint collapse fades alpha progressively');

        // Confusion self-hit
        const confFix = makeFixture();
        confFix.battle.volatile.player.confusedTurns = 2;
        confFix.battle.turnActions = [{ side: 'player', attacker: confFix.battle.playerActive, defender: confFix.battle.enemyActive, move: 'Ram' }];
        Utils.randomInt = () => 1;
        confFix.battle.processNextAction();
        assert.ok(confFix.sounds.includes('recoil'), 'confusion self-hit plays recoil SFX');
        assert.ok(confFix.battle.feedback.particles.length > 0, 'confusion self-hit spawns particles');
    } finally {
        Utils.randomInt = origRandomInt;
        global.calculateDamage = origCalc;
    }
}

// ---------------------------------------------------------------------------
// 5. Multi-hit staggering through animationQueue + fast-forward cleanup
// ---------------------------------------------------------------------------
{
    const origRandomInt = Utils.randomInt;
    const origCalc = global.calculateDamage;
    try {
        const { battle, sounds } = makeFixture({ moves: ['Multi-Track Drift'] });
        battle.enemyActive.maxHP = 200;
        battle.enemyActive.currentHP = 200;
        battle.state = S.ANIMATION;

        // Accuracy roll passes (1 <= 85), hit count roll returns 4 hits
        Utils.randomInt = (min, max) => (min === 2 && max === 5 ? 4 : 1);
        global.calculateDamage = () => ({ hit: true, damage: 10, critical: false, effectiveness: 1 });

        sounds.length = 0;
        battle.performAttack({ side: 'player', attacker: battle.playerActive, defender: battle.enemyActive, move: 'Multi-Track Drift' });
        assert.equal(battle.enemyActive.currentHP, 190, 'only first hit lands immediately');
        assert.equal(battle.animationQueue.length, 1, 'remaining multi-hits are staggered in animationQueue');
        assert.ok(battle.animationQueue[0].delay >= 0.34, 'multi-hit stagger delay stays strictly below 3 Hz');

        // Fast-forward drains remaining 3 hits cleanly and clears transient visuals
        battle.handleInput('a');
        assert.equal(battle.animationQueue.length, 0, 'fast-forward drains all queued multi-hit beats');
        assert.equal(battle.enemyActive.currentHP, 160, 'all 4 hits apply damage after fast-forward');
        assert.equal(sounds.filter(s => s === 'hit').length, 4, 'each staggered hit emits its own hit SFX');
        assert.equal(battle.feedback.hitStop, 0, 'fast-forward clears hit-stop');
        assert.equal(battle.feedback.particles.length, 0, 'fast-forward clears transient particles');
    } finally {
        Utils.randomInt = origRandomInt;
        global.calculateDamage = origCalc;
    }
}

// ---------------------------------------------------------------------------
// 6. Statuses, stat stages, endOfTurn ticks, items, switch-in, and capture arc
// ---------------------------------------------------------------------------
{
    const origRandomInt = Utils.randomInt;
    try {
        Utils.randomInt = () => 1;
        const bench = new Train(4, 12, ['Ram']);
        const { battle, sounds } = makeFixture({
            items: { potion: 1, antidote: 1, ether: 1, boxcar: 2 },
            party: [new Train(1, 15, ['Ram']), bench]
        });

        // Status inflict + stat raise/drop
        sounds.length = 0;
        battle.applyMoveEffect({ side: 'player', defender: battle.enemyActive }, { effect: { burnChance: 100 } });
        assert.equal(sounds.at(-1), 'statusInflict');
        assert.ok(battle.feedback.particles.some(p => p.kind === 'status'));

        battle.applyMoveEffect({ side: 'player', defender: battle.enemyActive }, { effect: { stat: 'attack', stages: 1, target: 'self' } });
        assert.equal(sounds.at(-1), 'statUp');
        assert.ok(battle.feedback.particles.some(p => p.kind === 'statUp'));

        battle.applyMoveEffect({ side: 'player', defender: battle.enemyActive }, { effect: { stat: 'defense', stages: -1, target: 'enemy' } });
        assert.equal(sounds.at(-1), 'statDown');
        assert.ok(battle.feedback.particles.some(p => p.kind === 'statDown'));

        // End of turn burn tick
        sounds.length = 0;
        battle.endOfTurn();
        assert.ok(sounds.includes('statusTick'), 'end-of-turn burn tick plays statusTick SFX');
        assert.ok(battle.enemyShake > 0 && battle.enemyFlash > 0, 'burn tick shakes and flashes affected train');

        // Potion heal, status cure, PP restore, and switch-in
        battle.playerActive.currentHP = Math.max(1, battle.playerActive.maxHP - 20);
        sounds.length = 0;
        battle.usePotion('potion');
        assert.equal(sounds.at(-1), 'heal');
        assert.ok(battle.feedback.particles.some(p => p.kind === 'heal'));

        battle.playerActive.status = 'poison';
        sounds.length = 0;
        battle.useStatusItem(Items.get('antidote'));
        assert.equal(sounds.at(-1), 'itemCure');
        assert.ok(battle.feedback.particles.some(p => p.kind === 'cure'));

        battle.playerActive.movePP.Ram = 1;
        sounds.length = 0;
        battle.usePPItem(Items.get('ether'));
        assert.equal(sounds.at(-1), 'ppRestore');
        assert.ok(battle.feedback.particles.some(p => p.kind === 'pp'));

        sounds.length = 0;
        battle.switchToBenchedTrain();
        assert.equal(sounds.at(-1), 'switchIn');
        assert.ok(battle.feedback.switchIn.player.timer > 0, 'switch-in starts slide animation');
        assert.notEqual(battle.feedback.getSpriteTransform('player', battle.playerActive).dx, 0);

        // Capture throw -> wobble -> breakout -> catch
        const capFix = makeFixture({ items: { boxcar: 2 } });
        Utils.randomInt = () => 255; // force breakout on first check
        capFix.battle.useBoxcar();
        assert.equal(capFix.sounds.at(-1), 'ballThrow');
        assert.equal(capFix.battle.feedback.ball.phase, 'throw');
        capFix.battle.animationTimer = 1;
        capFix.battle.updateAnimation(1);
        assert.ok(capFix.sounds.includes('ballBreakout'), 'failed capture plays ballBreakout SFX');
        assert.equal(capFix.battle.feedback.ball, null, 'breakout clears thrown ball state');

        Utils.randomInt = () => 0; // force 4 wobbles + catch
        capFix.sounds.length = 0;
        capFix.battle.animationQueue = [];
        capFix.battle.useBoxcar();
        assert.equal(capFix.sounds[0], 'ballThrow');
        for (let i = 0; i < 6 && capFix.battle.animationQueue.length; i++) {
            capFix.battle.animationTimer = 1;
            capFix.battle.updateAnimation(1);
        }
        assert.equal(capFix.sounds.filter(s => s === 'ballWobble').length, 4, 'capture plays 4 ballWobble cues');
        assert.ok(capFix.sounds.includes('catch'), 'successful capture plays catch cue');
        assert.equal(capFix.battle.feedback.ball.phase, 'caught');
    } finally {
        Utils.randomInt = origRandomInt;
    }
}

// ---------------------------------------------------------------------------
// 7. Reduced-motion suppression keeps audio active and suppresses rapid motion
// ---------------------------------------------------------------------------
{
    const prevWin = globalThis.window;
    const prevGfx = globalThis.BattleGraphics;
    try {
        globalThis.window = { ConductedMotionSafety: { prefersReducedMotion: () => true } };
        globalThis.BattleGraphics = BattleGraphics;
        const { battle, sounds } = makeFixture({ items: { boxcar: 1, potion: 1 } });

        battle.emitFeedback('attackHit', { defenderSide: 'enemy', effectiveness: 2, critical: true });
        assert.equal(sounds.at(-1), 'critical', 'audio cue still plays under reduced motion');
        assert.equal(battle.feedback.hitStop, 0, 'hit-stop is suppressed under reduced motion');

        battle.emitFeedback('attackMiss', { defenderSide: 'enemy' });
        assert.equal(sounds.at(-1), 'miss', 'miss audio plays under reduced motion');
        assert.equal(battle.feedback.getSpriteTransform('enemy', battle.enemyActive).dx, 0, 'dodge offset suppressed under reduced motion');

        battle.emitFeedback('switchIn', { side: 'player' });
        assert.equal(sounds.at(-1), 'switchIn', 'switchIn audio plays under reduced motion');
        assert.equal(battle.feedback.getSpriteTransform('player', battle.playerActive).dx, 0, 'switch-in slide suppressed under reduced motion');

        battle.enemyActive.fainted = true;
        battle.emitFeedback('faint', { side: 'enemy' });
        assert.equal(sounds.at(-1), 'faint', 'faint audio plays under reduced motion');
        const faintTx = battle.feedback.getSpriteTransform('enemy', battle.enemyActive);
        assert.equal(faintTx.dy, 0, 'faint vertical drop suppressed under reduced motion');
        assert.equal(faintTx.alpha, 0.45, 'fainted train uses static opacity indicator under reduced motion');

        // Trainball skips rapid arc & wobble rotation under reduced motion
        battle.emitFeedback('ballThrow');
        const stub = makeStubCtx();
        battle.feedback.render(stub.ctx);
        assert.equal(stub.ops.rotate, 0, 'Trainball does not spin/tilt under reduced motion');
        assert.deepEqual(stub.ops.translate.at(-1), { x: 574, y: 235 }, 'Trainball renders statically at target under reduced motion');
    } finally {
        if (prevWin === undefined) delete globalThis.window;
        else globalThis.window = prevWin;
        if (prevGfx === undefined) delete globalThis.BattleGraphics;
        else globalThis.BattleGraphics = prevGfx;
    }
}

// ---------------------------------------------------------------------------
// 8. Headless safety when game.audio, BattleGraphics, and DOM are absent
// ---------------------------------------------------------------------------
{
    const prevGfx = globalThis.BattleGraphics;
    const prevAtlas = globalThis.spriteAtlas;
    try {
        delete globalThis.BattleGraphics;
        globalThis.spriteAtlas = { draw() {} };
        const battle = new Battle(null, [new Train(1, 10, ['Ram'])], [new Train(10, 5, ['Ram'])]);
        assert.doesNotThrow(() => {
            battle.state = S.MENU;
            battle.handleInput('right');
            battle.emitFeedback('attackHit', { defenderSide: 'enemy', effectiveness: 2, critical: false });
            battle.emitFeedback('itemHeal', { side: 'player' });
            battle.emitFeedback('ballThrow');
            battle.update(0.05);
            battle.render(makeStubCtx().ctx);
            battle.fastForwardAnimations();
        }, 'Battle runs and renders headlessly without audio, BattleGraphics, or DOM');
    } finally {
        if (prevGfx === undefined) delete globalThis.BattleGraphics;
        else globalThis.BattleGraphics = prevGfx;
        if (prevAtlas === undefined) delete globalThis.spriteAtlas;
        else globalThis.spriteAtlas = prevAtlas;
    }
}

console.log('grand-transit-battle-feedback tests passed');
