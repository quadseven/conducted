// Unit tests for Grand Transit Battle screen-reader announcements (js/battle.js):
// - WCAG 2.2 SC 4.1.3 (Status Messages), ARIA22 (role="status", polite) for battle
//   messages, MENU/FIGHT/ITEM/LEARN_MOVE cursor navigation, and victory status.
// - WCAG 2.2 SC 4.1.3, ARIA19 (role="alert", assertive) for defeat / whiteout alerts.
// - Defensive delegation to game.announce with fallback to ConductedA11yAnnouncer,
//   no-throw when absent/throwing, and zero per-frame spam during update/render ticks.
// Run with: node --test tests/grand-transit-battle-a11y.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const CONSTANTS = require('../js/constants.js');
global.CONSTANTS = CONSTANTS;
global.Utils = require('../js/utils.js');
const moveData = require('../js/moves.js');
Object.assign(global, moveData);
global.Items = require('../js/items.js').Items;
global.TRAIN_SPECIES = require('../js/train-data.js');
const Train = require('../js/train.js');
const Battle = require('../js/battle.js');

const S = CONSTANTS.BATTLE_STATES;

function createFixture({ items = {}, moves = ['Ram', 'Steam Jet'], isWild = true, withGameAnnounce = true } = {}) {
    const log = [];
    const playerTrain = new Train(1, 10, moves);
    const foeTrain = new Train(10, 5);
    const player = {
        items: { ...items },
        party: [playerTrain],
        storage: [],
        registerSeen() {},
        addTrain() { return true; }
    };
    const game = { player };
    if (withGameAnnounce) {
        game.announce = (text, priority) => {
            log.push({ text, priority });
        };
    }
    const battle = new Battle(game, [playerTrain], [foeTrain], isWild);
    return { battle, playerTrain, foeTrain, player, game, log };
}

function makeStubCtx() {
    const noop = () => {};
    return {
        canvas: { width: 768, height: 672 },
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
        arc: noop,
        arcTo: noop,
        ellipse: noop,
        fill: noop,
        stroke: noop,
        fillRect: noop,
        strokeRect: noop,
        fillText: noop,
        translate: noop,
        scale: noop,
        roundRect: noop,
        measureText: (t) => ({ width: String(t).length * 8 }),
        createLinearGradient: () => ({ addColorStop: noop })
    };
}

test('announces intro messages on display and advancement, then announces MENU focus', () => {
    const { battle, playerTrain, foeTrain, log } = createFixture();

    assert.equal(log.length, 1, 'constructor announces first intro message once');
    assert.ok(log[0].text.includes(foeTrain.species.name), 'first intro message names enemy species');
    assert.equal(log[0].priority, 'polite');

    battle.handleInput('a');
    assert.equal(log.length, 2, 'advancing intro announces second message once');
    assert.ok(log[1].text.includes(playerTrain.species.name), 'second intro message names lead train');

    battle.handleInput('a');
    assert.equal(battle.state, S.MENU);
    assert.equal(log.length, 3, 'entering MENU announces turn prompt and focused option');
    assert.equal(log[2].text, `What will ${playerTrain.species.name} do? FIGHT`);
    assert.equal(log[2].priority, 'polite');
});

test('announces queued battle messages on display and advancement without duplicates', () => {
    const { battle, playerTrain, log } = createFixture();
    log.length = 0;

    battle.messages = ['First battle status.', 'Second battle status.'];
    battle.enterMessageState();
    assert.equal(battle.state, S.MESSAGE);
    assert.equal(log.length, 1);
    assert.equal(log[0].text, 'First battle status.');

    // Calling enterMessageState again while already showing index 0 does not double-announce.
    battle.enterMessageState();
    assert.equal(log.length, 1, 'duplicate enterMessageState at index 0 does not re-announce');

    battle.handleInput('a');
    assert.equal(log.length, 2);
    assert.equal(log[1].text, 'Second battle status.');

    battle.handleInput('a');
    assert.equal(battle.state, S.MENU);
    assert.equal(log.length, 3);
    assert.equal(log[2].text, `What will ${playerTrain.species.name} do? FIGHT`);
});

test('enterMessageState at MESSAGE index 0 does not re-announce index 0 and announces appended message on advance', () => {
    const { battle, log } = createFixture();
    log.length = 0;

    battle.messages = ['Initial status message.'];
    battle.enterMessageState();
    assert.equal(battle.state, S.MESSAGE);
    assert.equal(battle.currentMessage, 0);
    assert.equal(log.length, 1);
    assert.equal(log[0].text, 'Initial status message.');

    battle.addMessage('Appended follow-up message.');
    battle.enterMessageState();
    assert.equal(log.length, 1, 'index 0 is not re-announced when already in MESSAGE at index 0');

    battle.handleInput('a');
    assert.equal(battle.currentMessage, 1);
    assert.equal(log.length, 2, 'appended message announces on advance');
    assert.equal(log[1].text, 'Appended follow-up message.');
});

test('announces MENU cursor movement concisely and matches rendered canvas menu label order', () => {
    const { battle, log } = createFixture();
    const prevAtlas = global.spriteAtlas;
    global.spriteAtlas = { draw() {} };

    try {
        battle.state = S.MENU;
        battle.menuSelection = 0;
        log.length = 0;

        // Cursor navigation stays concise without repeating the turn prompt.
        battle.handleInput('right');
        assert.equal(battle.menuSelection, 1);
        assert.equal(log.at(-1).text, 'ITEM');

        battle.handleInput('down');
        assert.equal(battle.menuSelection, 3);
        assert.equal(log.at(-1).text, 'RUN');

        battle.handleInput('left');
        assert.equal(battle.menuSelection, 2);
        assert.equal(log.at(-1).text, 'TRAIN');

        battle.handleInput('up');
        assert.equal(battle.menuSelection, 0);
        assert.equal(log.at(-1).text, 'FIGHT');
        assert.equal(log.length, 4);

        // Canvas MENU labels match handleMenuInput and announcer order: FIGHT, ITEM, TRAIN, RUN.
        const drawnTexts = [];
        const ctx = makeStubCtx();
        ctx.fillText = (text) => { drawnTexts.push(String(text)); };
        battle.render(ctx);
        const menuLabels = drawnTexts.filter(t => ['FIGHT', 'ITEM', 'TRAIN', 'RUN'].includes(t));
        assert.deepEqual(menuLabels, ['FIGHT', 'ITEM', 'TRAIN', 'RUN']);

        // Entry prompt falls back to bare label when playerActive is missing.
        log.length = 0;
        battle.playerActive = null;
        battle.announceMenuOption(true);
        assert.equal(log.length, 1);
        assert.equal(log[0].text, 'FIGHT');
    } finally {
        if (prevAtlas === undefined) delete global.spriteAtlas;
        else global.spriteAtlas = prevAtlas;
    }
});

test('announces FIGHT move name, type, remaining PP, and No PP feedback', () => {
    const moves = ['Ram', 'Steam Jet'];
    const { battle, playerTrain, log } = createFixture({ moves });
    battle.state = S.MENU;
    battle.messages = [];
    battle.currentMessage = 0;
    battle.menuSelection = 0;
    log.length = 0;

    // Enter FIGHT submenu
    battle.handleInput('a');
    assert.equal(battle.state, S.FIGHT);
    assert.equal(log.length, 1);
    const ramData = MOVES_DB.Ram;
    assert.ok(log[0].text.includes('Ram'), 'includes focused move name');
    assert.ok(log[0].text.includes(ramData.type), 'includes focused move type');
    assert.ok(log[0].text.includes(String(playerTrain.movePP.Ram)), 'includes remaining PP');

    // Move cursor right to second move
    battle.handleInput('right');
    assert.equal(battle.moveSelection, 1);
    assert.equal(log.length, 2);
    const jetData = MOVES_DB['Steam Jet'];
    assert.ok(log[1].text.includes('Steam Jet'), 'includes second move name');
    assert.ok(log[1].text.includes(jetData.type), 'includes second move type');
    assert.ok(log[1].text.includes(String(playerTrain.movePP['Steam Jet'])), 'includes second move PP');

    // Deplete first move and try navigating left onto it: announces No PP feedback
    playerTrain.movePP.Ram = 0;
    battle.handleInput('left');
    assert.equal(battle.moveSelection, 1, 'cursor stays on move with PP');
    assert.equal(log.length, 3);
    assert.match(log[2].text, /no pp left/i);
    assert.ok(log[2].text.includes('Ram'));

    // Confirming a 0-PP move when another move has PP announces No PP message
    battle.moveSelection = 0;
    battle.handleInput('a');
    assert.equal(battle.state, S.MESSAGE);
    assert.equal(log.length, 4);
    assert.match(log[3].text, /no pp left for Ram/i);

    // Returning from FIGHT to MENU via B announces turn prompt and focused menu option
    battle.state = S.FIGHT;
    battle.handleInput('b');
    assert.equal(battle.state, S.MENU);
    assert.equal(log.at(-1).text, `What will ${playerTrain.species.name} do? FIGHT`);
});

test('announces ITEM entry and cursor navigation with name, count, and description', () => {
    const { battle, playerTrain, log } = createFixture({ items: { potion: 3, antidote: 2 } });
    battle.state = S.MENU;
    battle.menuSelection = 1;
    log.length = 0;

    battle.handleInput('a');
    assert.equal(battle.state, S.ITEM);
    const usable = battle.getUsableItems();
    assert.equal(log.length, 1);
    assert.ok(log[0].text.includes(usable[0].displayName), 'includes first item display name');
    assert.ok(log[0].text.includes(`${usable[0].quantity} left`), 'includes natural first item quantity wording');
    assert.ok(!log[0].text.includes(`x${usable[0].quantity}`), 'does not use raw xN notation in speech');
    assert.ok(log[0].text.includes(usable[0].description), 'includes first item description');

    battle.handleInput('right');
    assert.equal(battle.itemSelection, 1);
    assert.equal(log.length, 2);
    assert.ok(log[1].text.includes(usable[1].displayName), 'includes second item display name');
    assert.ok(log[1].text.includes(`${usable[1].quantity} left`), 'includes natural second item quantity wording');
    assert.ok(!log[1].text.includes(`x${usable[1].quantity}`), 'does not use raw xN notation in speech');
    assert.ok(log[1].text.includes(usable[1].description), 'includes second item description');

    // Moving past last item does not change selection or spam announcements
    battle.handleInput('down');
    assert.equal(battle.itemSelection, 1);
    assert.equal(log.length, 2, 'no-op item boundary press does not spam announcer');

    // Back to MENU announces turn prompt and focused option
    battle.handleInput('b');
    assert.equal(battle.state, S.MENU);
    assert.equal(log.at(-1).text, `What will ${playerTrain.species.name} do? ITEM`);
});

test('announceItemOption guards missing item name/displayName and undefined quantity', () => {
    const { battle, log } = createFixture();
    battle.itemSelection = 0;
    log.length = 0;

    // Item lacking both displayName and name does not announce "undefined"
    battle.announceItemOption([{ quantity: 2, description: 'Mystery item' }]);
    assert.equal(log.length, 0, 'skips announcement when item has neither displayName nor name');

    // Item with valid name and description but missing quantity omits "undefined left"
    battle.announceItemOption([{ name: 'Potion', description: 'Restores 20 HP' }]);
    assert.equal(log.length, 1);
    assert.equal(log[0].text, 'Potion. Restores 20 HP');
    assert.equal(log[0].priority, 'polite');
    assert.ok(!log[0].text.includes('undefined'), 'does not speak undefined when quantity is missing');

    // Item with displayName and explicit undefined quantity omits quantity clause cleanly
    battle.announceItemOption([{ displayName: 'Super Potion', quantity: undefined }]);
    assert.equal(log.length, 2);
    assert.equal(log[1].text, 'Super Potion');
    assert.ok(!log[1].text.includes('undefined'), 'does not speak undefined when quantity is undefined');
    assert.ok(!log[1].text.includes('left'), 'omits quantity clause when quantity is undefined');
});

test('announces LEARN_MOVE entry prompt, cursor changes, and resolution message', () => {
    const { battle, playerTrain, log } = createFixture({ moves: ['Ram', 'Steam Jet'] });
    battle.pendingMoves.push({ train: playerTrain, move: 'Boiler Blast' });
    battle.state = S.MESSAGE;
    battle.messages = ['Level up!'];
    battle.currentMessage = 0;
    log.length = 0;

    // Advancing past final message enters LEARN_MOVE
    battle.handleInput('a');
    assert.equal(battle.state, S.LEARN_MOVE);
    assert.equal(log.length, 1);
    assert.ok(log[0].text.includes('Boiler Blast'), 'prompt names new move');
    assert.ok(log[0].text.includes('Ram'), 'prompt names initially focused move');
    assert.match(log[0].text, /B to skip/i, 'prompt mentions skip option');

    // Move cursor down to second move
    battle.handleInput('down');
    assert.equal(battle.moveSelection, 1);
    assert.equal(log.length, 2);
    assert.ok(log[1].text.includes('Steam Jet'), 'cursor move names focused move to replace');
    assert.ok(log[1].text.includes('Boiler Blast'), 'cursor move names new move');

    // Boundary press does not spam
    battle.handleInput('down');
    assert.equal(log.length, 2, 'boundary press in LEARN_MOVE does not re-announce');

    // Press B to skip learning
    battle.handleInput('b');
    assert.equal(battle.state, S.MESSAGE);
    assert.equal(log.length, 3);
    assert.ok(log[2].text.includes('did not learn Boiler Blast'));
});

test('announces handleVictory (polite) and handleDefeat (assertive) outcomes once', () => {
    const winFixture = createFixture({ isWild: true });
    winFixture.log.length = 0;

    winFixture.battle.handleVictory();
    assert.equal(winFixture.battle.state, S.VICTORY);
    assert.equal(winFixture.log.length, 1);
    assert.match(winFixture.log[0].text, /Victory!/);
    assert.ok(winFixture.log[0].text.includes(`$${winFixture.battle.moneyEarned}`), 'includes reward amount');
    assert.equal(winFixture.log[0].priority, 'polite', 'victory uses polite status channel (ARIA22)');

    // Second call is a no-op because battleEnded is true
    winFixture.battle.handleVictory();
    assert.equal(winFixture.log.length, 1);

    const loseFixture = createFixture({ isWild: true });
    loseFixture.log.length = 0;

    loseFixture.battle.handleDefeat();
    assert.equal(loseFixture.battle.state, S.DEFEAT);
    assert.equal(loseFixture.log.length, 1);
    assert.match(loseFixture.log[0].text, /Defeat!/);
    assert.match(loseFixture.log[0].text, /blacked out/i);
    assert.equal(loseFixture.log[0].priority, 'assertive', 'defeat uses assertive alert channel (ARIA19)');

    // Second call is a no-op because battleEnded is true
    loseFixture.battle.handleDefeat();
    assert.equal(loseFixture.log.length, 1);
});

test('falls back defensively to ConductedA11yAnnouncer when game.announce is missing, and never throws when absent', () => {
    const prevGlobal = globalThis.ConductedA11yAnnouncer;
    const politeCalls = [];
    const assertiveCalls = [];

    try {
        globalThis.ConductedA11yAnnouncer = {
            announcePolite(text) { politeCalls.push(text); },
            announceAssertive(text) { assertiveCalls.push(text); }
        };

        const { battle } = createFixture({ withGameAnnounce: false });
        assert.equal(politeCalls.length, 1, 'constructor intro falls back to ConductedA11yAnnouncer.announcePolite');

        battle.state = S.MENU;
        battle.menuSelection = 0;
        battle.handleInput('right');
        assert.equal(politeCalls.at(-1), 'ITEM');

        battle.handleDefeat();
        assert.equal(assertiveCalls.length, 1, 'defeat falls back to ConductedA11yAnnouncer.announceAssertive');
        assert.match(assertiveCalls[0], /blacked out/i);

        // When game.announce exists and throws, falls through to ConductedA11yAnnouncer
        const throwingGame = {
            player: { items: {}, party: [], storage: [], registerSeen() {} },
            announce() { throw new Error('game.announce failed'); }
        };
        const fallbackBattle = new Battle(throwingGame, [new Train(1, 5)], [new Train(10, 5)]);
        const politeBefore = politeCalls.length;
        const assertiveBefore = assertiveCalls.length;
        assert.doesNotThrow(() => {
            fallbackBattle.announce('Polite fallback', 'polite');
            fallbackBattle.announce('Assertive fallback', 'assertive');
        }, 'throwing game.announce falls through to ConductedA11yAnnouncer without throwing');
        assert.equal(politeCalls.length, politeBefore + 1);
        assert.equal(politeCalls.at(-1), 'Polite fallback');
        assert.equal(assertiveCalls.length, assertiveBefore + 1);
        assert.equal(assertiveCalls.at(-1), 'Assertive fallback');

        // Neither game.announce nor ConductedA11yAnnouncer present: must never throw
        delete globalThis.ConductedA11yAnnouncer;
        assert.doesNotThrow(() => {
            const silent = new Battle(null, [new Train(1, 5)], [new Train(10, 5)]);
            silent.state = S.MENU;
            silent.handleInput('right');
            silent.handleVictory();
        }, 'absent game and ConductedA11yAnnouncer never throw');

        // Throwing announcer must never break battle flow
        globalThis.ConductedA11yAnnouncer = {
            announcePolite() { throw new Error('DOM unavailable'); },
            announceAssertive() { throw new Error('DOM unavailable'); }
        };
        assert.doesNotThrow(() => {
            const resilient = new Battle({}, [new Train(1, 5)], [new Train(10, 5)]);
            resilient.handleDefeat();
        }, 'throwing ConductedA11yAnnouncer never escapes Battle');
    } finally {
        if (prevGlobal === undefined) delete globalThis.ConductedA11yAnnouncer;
        else globalThis.ConductedA11yAnnouncer = prevGlobal;
    }
});

test('does not spam announcements during repeated update() and render() ticks without state or cursor changes', () => {
    const { battle, log } = createFixture({ items: { potion: 1 } });
    const prevAtlas = global.spriteAtlas;
    global.spriteAtlas = { draw() {} };

    try {
        const ctx = makeStubCtx();
        for (const state of [S.INTRO, S.MENU, S.FIGHT, S.ITEM, S.MESSAGE]) {
            battle.state = state;
            log.length = 0;
            for (let i = 0; i < 30; i++) {
                battle.update(1 / 60);
                battle.render(ctx);
            }
            assert.equal(log.length, 0, `no per-frame announcement spam in ${state} during update/render`);
        }
    } finally {
        if (prevAtlas === undefined) delete global.spriteAtlas;
        else global.spriteAtlas = prevAtlas;
    }
});
