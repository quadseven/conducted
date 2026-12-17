// Runaway Junction: automated tests for deterministic shift modifiers
// (wet-rails, stiff-points, rush-hour, heavy-consist), per-yard medal
// evaluation, monotonic rj-yard-medals-v1 persistence, and HUD/yard-tab
// rendering. Run with: node --test tests/dispatch-shift-medals.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const L = require(path.join(ROOT, 'js', 'dispatch', 'logic.js'));
const A = require(path.join(ROOT, 'js', 'dispatch', 'art.js'));
const S = require(path.join(ROOT, 'js', 'dispatch', 'sound.js'));
const M = require(path.join(ROOT, 'js', 'dispatch', 'main.js'));
const A11y = require(path.join(ROOT, 'js', 'shared', 'a11y-controls.js'));
const InputGuard = require(path.join(ROOT, 'js', 'input-guard.js'));

function runSteps(world, seconds, each) {
    const total = Math.round(seconds * 60);
    for (let i = 0; i < total; i++) {
        if (each) each(world, i);
        L.step(world, 1 / 60);
        if (world.status === 'crashed') break;
    }
    return world;
}

function mountShellWithMedals(opts) {
    const cfg = opts || {};
    function makeClassList() {
        const set = new Set();
        return {
            add(c) { set.add(c); },
            remove(c) { set.delete(c); },
            toggle(c, force) {
                if (force === undefined) {
                    if (set.has(c)) { set.delete(c); return false; }
                    set.add(c); return true;
                }
                if (force) { set.add(c); return true; }
                set.delete(c); return false;
            },
            contains(c) { return set.has(c); }
        };
    }

    let docRef = null;
    function makeElement(tag, attrs) {
        const listeners = new Map();
        const attrMap = new Map(Object.entries(attrs || {}));
        const children = [];
        const styleProps = new Map();
        const el = {
            tagName: tag.toUpperCase(),
            id: attrMap.get('id') || '',
            textContent: '',
            children,
            style: {
                setProperty(k, v) { styleProps.set(k, String(v)); },
                getPropertyValue(k) { return styleProps.get(k) || ''; }
            },
            classList: makeClassList(),
            width: 320,
            height: 192,
            get ownerDocument() { return docRef; },
            getAttribute(name) { return attrMap.has(name) ? attrMap.get(name) : null; },
            setAttribute(name, val) {
                attrMap.set(name, String(val));
                if (name === 'id') el.id = String(val);
            },
            appendChild(child) { children.push(child); return child; },
            replaceChildren(...nodes) { children.length = 0; for (const n of nodes) children.push(n); },
            querySelector(sel) {
                const match = sel.match(/^\[([^\]]+)\]$/);
                if (!match) return null;
                const attr = match[1];
                const stack = children.slice();
                while (stack.length) {
                    const node = stack.shift();
                    if (node && typeof node.getAttribute === 'function' && node.getAttribute(attr) !== null) {
                        return node;
                    }
                    if (node && Array.isArray(node.children)) {
                        for (const c of node.children) stack.push(c);
                    }
                }
                return null;
            },
            addEventListener(type, fn) {
                if (!listeners.has(type)) listeners.set(type, []);
                listeners.get(type).push(fn);
            },
            removeEventListener(type, fn) {
                const list = listeners.get(type);
                if (!list) return;
                const idx = list.indexOf(fn);
                if (idx !== -1) list.splice(idx, 1);
            },
            dispatchEvent(ev) {
                const event = Object.assign({
                    target: el,
                    defaultPrevented: false,
                    propagationStopped: false,
                    preventDefault() { this.defaultPrevented = true; },
                    stopPropagation() { this.propagationStopped = true; }
                }, ev);
                for (const fn of (listeners.get(event.type) || []).slice()) fn(event);
                return event;
            },
            getBoundingClientRect() { return { left: 0, top: 0, width: 320, height: 192 }; }
        };
        if (tag === 'canvas') {
            el.getContext = () => ({
                createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
                putImageData() {}
            });
        }
        return el;
    }

    const byId = new Map();
    const register = el => { if (el.id) byId.set(el.id, el); return el; };

    const canvas = register(makeElement('canvas', { id: 'rj-canvas' }));
    const body = makeElement('body', {});
    const panelEl = register(makeElement('div', { id: 'rj-panel' }));
    const hudIds = ['rj-round', 'rj-score', 'rj-best', 'rj-ontime', 'rj-engine', 'rj-engine-bar', 'rj-runaway', 'rj-runaway-bar', 'rj-msg', 'rj-shift'];
    for (const id of hudIds) register(makeElement('span', { id }));

    const holdButtons = [
        makeElement('button', { type: 'button', 'data-hold': 'brake' }),
        makeElement('button', { type: 'button', 'data-hold': 'power' })
    ];
    const staticActButtons = [
        makeElement('button', { type: 'button', 'data-act': 'start' }),
        makeElement('button', { type: 'button', 'data-act': 'pause', 'aria-pressed': 'false' }),
        register(makeElement('button', { type: 'button', 'data-act': 'mute', id: 'rj-mute', 'aria-pressed': 'false' })),
        makeElement('button', { type: 'button', 'data-act': 'next' }),
        makeElement('button', { type: 'button', 'data-act': 'reverse' })
    ];
    const yardButtons = L.YARDS.map((y, idx) => {
        const b = makeElement('button', { type: 'button', 'data-yard': y.id, 'aria-pressed': idx === 0 ? 'true' : 'false' });
        const meta = makeElement('span', { class: 'yard-meta' });
        const medalEl = makeElement('span', { 'data-yard-medal': y.id, 'data-medal': 'none' });
        const bestEl = makeElement('small', { 'data-yard-best': y.id });
        bestEl.textContent = 'Best 0';
        meta.appendChild(medalEl);
        meta.appendChild(bestEl);
        b.appendChild(meta);
        return b;
    });

    const docListeners = new Map();
    const winListeners = new Map();
    const rafQueue = [];

    const document = {
        hidden: false,
        body,
        activeElement: body,
        createElement(tag) { return makeElement(tag, {}); },
        getElementById(id) { return byId.get(id) || null; },
        querySelectorAll(sel) {
            if (sel === '[data-hold]') return holdButtons;
            if (sel === '[data-act]') return staticActButtons.concat(panelEl.children);
            if (sel === '[data-yard]') return yardButtons;
            return [];
        },
        querySelector(sel) {
            const match = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
            if (!match) return null;
            const pool = holdButtons.concat(staticActButtons, panelEl.children, yardButtons);
            return pool.find(b => b.getAttribute(match[1]) === match[2]) || null;
        },
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        dispatchEvent(ev) {
            const event = Object.assign({ defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, ev);
            for (const fn of (docListeners.get(event.type) || []).slice()) fn(event);
            return event;
        }
    };
    docRef = document;

    let nowMs = 0;
    const storageMap = new Map(Object.entries(cfg.storage || {}));
    const localStorageStub = {
        getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
        setItem(k, v) { storageMap.set(k, String(v)); }
    };
    const windowObj = {
        ConductedA11y: A11y,
        ConductedInputGuard: InputGuard,
        localStorage: localStorageStub,
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        addEventListener(type, fn) {
            if (!winListeners.has(type)) winListeners.set(type, []);
            winListeners.get(type).push(fn);
        },
        dispatchEvent(ev) {
            const event = Object.assign({ defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, ev);
            for (const fn of (winListeners.get(event.type) || []).slice()) fn(event);
            return event;
        }
    };

    const context = {
        window: windowObj,
        self: windowObj,
        document,
        console,
        Math,
        Set,
        Map,
        Array,
        Object,
        Number,
        String,
        Boolean,
        JSON,
        Uint8ClampedArray,
        performance: { now: () => nowMs },
        requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length; },
        setTimeout() { return 0; },
        clearTimeout() {},
        localStorage: localStorageStub,
        DispatchLogic: L,
        DispatchArt: A,
        DispatchSound: S
    };
    windowObj.window = windowObj;
    windowObj.document = document;
    windowObj.DispatchLogic = L;
    windowObj.DispatchArt = A;
    windowObj.DispatchSound = S;

    const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'dispatch', 'main.js'), 'utf8');
    vm.runInNewContext(mainSrc, context, { filename: 'js/dispatch/main.js' });

    function stepFrames(count) {
        for (let i = 0; i < count; i++) {
            nowMs += 17;
            const fn = rafQueue.shift();
            if (fn) fn(nowMs);
        }
    }

    return {
        api: windowObj.DispatchMain,
        window: windowObj,
        document,
        panelEl,
        yardButtons,
        byId,
        storageMap,
        btn: sel => document.querySelector(sel),
        stepFrames
    };
}

test('selectShiftModifier is deterministic, returns null on round 1, and selects all 4 modifiers from round 2 onward', () => {
    for (const yard of L.YARDS) {
        for (let seed = 1; seed <= 10; seed++) {
            assert.equal(L.selectShiftModifier(1, seed, yard), null, 'round 1 always has no modifier');
        }
    }

    const w1 = L.createWorld({ round: 1, seed: 42, layout: L.YARD });
    assert.equal(w1.shiftModifier, null);
    assert.equal(w1.runaway.cars, 2, 'round 1 spawns standard 2-car runaway');
    assert.equal(L.takeEvents(w1).some(e => e.type === 'shift-start'), false, 'round 1 emits no shift-start modifier event');

    const seen = new Set();
    for (const yard of L.YARDS) {
        for (let round = 2; round <= 8; round++) {
            for (let seed = 1; seed <= 15; seed++) {
                const a = L.selectShiftModifier(round, seed, yard);
                const b = L.selectShiftModifier(round, seed, yard);
                assert.equal(a, b, 'same (round, seed, layout) yields identical modifier');
                assert.ok(L.SHIFT_MODIFIER_IDS.includes(a), 'modifier is one of the 4 known IDs');
                seen.add(a);
            }
        }
    }
    assert.deepEqual([...seen].sort(), [...L.SHIFT_MODIFIER_IDS].sort(), 'all 4 modifiers are reachable');

    // createWorld exposes identical shiftModifier and emits shift-start
    const wa = L.createWorld({ round: 3, seed: 77, layout: L.YARDS[1] });
    const wb = L.createWorld({ round: 3, seed: 77, layout: L.YARDS[1] });
    assert.equal(wa.shiftModifier, wb.shiftModifier);
    assert.ok(wa.shiftModifier !== null);
    const startEv = L.takeEvents(wa).find(e => e.type === 'shift-start');
    assert.ok(startEv, 'createWorld emits shift-start on modifier rounds');
    assert.equal(startEv.modifier, wa.shiftModifier);
    assert.equal(startEv.round, 3);
});

test('stiff-points jams an unoccupied switch, refuses toggleSwitch with jammed event, and auto-unlocks with jam-clear', () => {
    const w = L.createWorld({ round: 2, seed: 12, layout: L.YARD, shiftModifier: 'stiff-points', autoServices: false, player: false, runaway: false });
    L.takeEvents(w); // drain shift-start

    // No switch is jammed at t=0
    assert.equal(w.layout.switches.some(s => s.sw.jammed), false);

    // Advance past firstJamDelay (3.0s)
    runSteps(w, 3.2);
    const jamEvents = L.takeEvents(w).filter(e => e.type === 'jammed');
    assert.equal(jamEvents.length, 1, 'one switch jams after delay');
    const jammedTile = w.layout.switches.find(s => s.sw.jammed);
    assert.ok(jammedTile, 'exactly one switch is marked jammed');
    assert.equal(jammedTile.sw.id, jamEvents[0].id);
    assert.ok(jammedTile.sw.jamTimer > 0);

    // Refuses toggleSwitch while jammed and emits jammed event without changing diverge
    const beforeDiverge = jammedTile.sw.diverge;
    assert.equal(L.toggleSwitch(w, jammedTile.x, jammedTile.y), false);
    assert.equal(jammedTile.sw.diverge, beforeDiverge);
    const refusal = L.takeEvents(w).find(e => e.type === 'jammed' && e.reason === 'toggle');
    assert.ok(refusal, 'toggleSwitch emits jammed event when refused');
    assert.equal(refusal.id, jammedTile.sw.id);

    // Advance past jamDuration (4.5s) -> auto-unlocks and emits jam-clear
    runSteps(w, 4.7);
    const clearEv = L.takeEvents(w).find(e => e.type === 'jam-clear');
    assert.ok(clearEv, 'auto-unlock emits jam-clear event');
    assert.equal(clearEv.id, jammedTile.sw.id);
    assert.equal(jammedTile.sw.jammed, false);
    assert.equal(jammedTile.sw.jamTimer, 0);

    // Switch can be thrown again after clearing
    assert.equal(L.toggleSwitch(w, jammedTile.x, jammedTile.y), true);
    assert.equal(jammedTile.sw.diverge, !beforeDiverge);
});

test('stiff-points skips occupied switches when selecting a switch to jam', () => {
    const w = L.createWorld({ round: 2, seed: 5, layout: L.YARD, shiftModifier: 'stiff-points', autoServices: false, player: false, runaway: false });
    // Park stationary trains on P1 and P2, leaving only P3 unoccupied
    const [p1, p2, p3] = w.layout.switches;
    L.addTrain(w, { kind: 'player', x: p1.x, y: p1.y, dir: L.E, cars: 1, speed: 0 });
    L.addTrain(w, { kind: 'player', x: p2.x, y: p2.y, dir: L.E, cars: 1, speed: 0 });
    L.takeEvents(w);

    runSteps(w, 3.2);
    assert.equal(p1.sw.jammed, false, 'occupied switch P1 is not jammed');
    assert.equal(p2.sw.jammed, false, 'occupied switch P2 is not jammed');
    assert.equal(p3.sw.jammed, true, 'only unoccupied switch P3 is jammed');
});

test('wet-rails reduces braking and sand-drag deceleration within safe bounds and awards round-clear bonus', () => {
    // Compare player braking distance/speed under normal vs wet-rails
    const dry = L.createWorld({ round: 2, seed: 1, shiftModifier: null, autoServices: false, runaway: false });
    const wet = L.createWorld({ round: 2, seed: 1, shiftModifier: 'wet-rails', autoServices: false, runaway: false });
    dry.player.speed = 4.0;
    wet.player.speed = 4.0;
    dry.player.throttle = -1;
    wet.player.throttle = -1;
    runSteps(dry, 0.5);
    runSteps(wet, 0.5);
    assert.ok(wet.player.speed > dry.player.speed, 'wet-rails slows player braking deceleration');
    assert.ok(wet.player.speed < 4.0, 'wet-rails braking still decelerates');

    // Sand drag at max runaway cap still secures without crashing and awards bonus
    const dragDry = L.createWorld({ round: 8, seed: 1, shiftModifier: null, autoServices: false, player: false, runaway: false });
    const dragWet = L.createWorld({ round: 8, seed: 1, shiftModifier: 'wet-rails', autoServices: false, player: false, runaway: false });
    const cap = L.roundSettings(8).runawayCap;
    dragDry.runaway = L.addTrain(dragDry, { kind: 'runaway', x: 16, y: 10, dir: L.W, cars: 2, speed: cap, maxSpeed: cap, accel: 0.1 });
    dragWet.runaway = L.addTrain(dragWet, { kind: 'runaway', x: 16, y: 10, dir: L.W, cars: 2, speed: cap, maxSpeed: cap, accel: 0.1 });
    L.toggleSwitch(dragDry, 13, 10);
    L.toggleSwitch(dragWet, 13, 10);
    runSteps(dragDry, 6);
    runSteps(dragWet, 6);
    assert.equal(dragDry.status, 'secured');
    assert.equal(dragWet.status, 'secured', 'wet-rails sand drag still safely secures max-speed runaway');
    assert.equal(dragWet.score - dragDry.score, L.SHIFT_MODIFIERS['wet-rails'].clearBonus, 'wet-rails awards clear bonus');
});

test('rush-hour tightens serviceGap, marks express runs with tighter lateSlack and higher on-time payouts', () => {
    const baseSched = L.buildSchedule(3, 19, 600, null);
    const rushSched = L.buildSchedule(3, 19, 600, 'rush-hour');
    const avgGap = s => (s[s.length - 1].at - s[0].at) / (s.length - 1);
    assert.ok(avgGap(rushSched) < avgGap(baseSched), 'rush-hour tightens average service gap');
    assert.ok(rushSched.some(s => s.express === true), 'rush-hour marks express services');
    for (const svc of rushSched) {
        assert.ok(svc.speed < L.TUNING.playerMax, 'rush-hour service speed stays below TUNING.playerMax');
    }

    // Verify tighter lateSlack and higher payout on express service arrival
    const w = L.createWorld({
        round: 3,
        seed: 19,
        shiftModifier: 'rush-hour',
        player: false,
        runaway: false,
        schedule: [{ at: 0.1, line: 'east', cars: 2, speed: 3.0, express: true }]
    });
    runSteps(w, 0.2);
    assert.equal(w.trains.length, 1);
    const svc = w.trains[0];
    assert.equal(svc.express, true);
    const expectedStandardDue = 0.1 + (w.layout.width + 2) / 3.0 + L.TUNING.stationDwell + L.TUNING.lateSlack;
    assert.ok(svc.due < expectedStandardDue - 1.5, 'express service has tighter lateSlack');

    runSteps(w, 25);
    assert.equal(w.onTime, 1);
    assert.equal(w.score, L.SHIFT_MODIFIERS['rush-hour'].expressOnTimeScore, 'express on-time awards higher payout');
});

test('heavy-consist spawns 3-car runaway with stronger accel, speed cap below playerMax, and larger bonuses', () => {
    const base = L.createWorld({ round: 4, seed: 7, shiftModifier: null, autoServices: false });
    const heavy = L.createWorld({ round: 4, seed: 7, shiftModifier: 'heavy-consist', autoServices: false });
    assert.equal(base.runaway.cars, 2);
    assert.equal(heavy.runaway.cars, 3);
    assert.ok(heavy.runaway.accel > base.runaway.accel, 'heavy-consist increases runaway acceleration');
    assert.ok(heavy.runaway.maxSpeed < L.TUNING.playerMax, 'heavy-consist maxSpeed stays below TUNING.playerMax');

    // Verify larger catch bonus
    const catchBase = L.createWorld({ round: 4, seed: 7, shiftModifier: null, autoServices: false, player: false, runaway: false });
    const catchHeavy = L.createWorld({ round: 4, seed: 7, shiftModifier: 'heavy-consist', autoServices: false, player: false, runaway: false });
    for (const ww of [catchBase, catchHeavy]) {
        ww.runaway = L.addTrain(ww, { kind: 'runaway', x: 9, y: 1, dir: L.E, cars: ww.shiftModifier === 'heavy-consist' ? 3 : 2, speed: 2.0, maxSpeed: 2.0 });
        ww.player = L.addTrain(ww, { kind: 'player', x: 5, y: 1, dir: L.E, cars: 1, speed: 2.8, maxSpeed: L.TUNING.playerMax });
        runSteps(ww, 10, w => {
            w.player.throttle = w.runaway.coupled ? -1 : (w.player.speed < 2.8 ? 1 : 0);
        });
        assert.equal(wStatus(ww), 'caught');
    }
    assert.equal(catchHeavy.score - catchBase.score, L.SHIFT_MODIFIERS['heavy-consist'].catchBonus);

    // Verify larger secure bonus
    const secBase = L.createWorld({ round: 4, seed: 7, shiftModifier: null, autoServices: false, player: false, runaway: false });
    const secHeavy = L.createWorld({ round: 4, seed: 7, shiftModifier: 'heavy-consist', autoServices: false, player: false, runaway: false });
    for (const ww of [secBase, secHeavy]) {
        ww.runaway = L.addTrain(ww, { kind: 'runaway', x: 16, y: 10, dir: L.W, cars: ww.shiftModifier === 'heavy-consist' ? 3 : 2, speed: 3.0, maxSpeed: 3.0 });
        L.toggleSwitch(ww, 13, 10);
        runSteps(ww, 6);
        assert.equal(wStatus(ww), 'secured');
    }
    assert.equal(secHeavy.score - secBase.score, L.SHIFT_MODIFIERS['heavy-consist'].secureBonus);
});

function wStatus(w) { return w.status; }

test('90-second seeded fuzz simulation across all four modifiers stays finite and within TUNING.playerMax', () => {
    for (let mIdx = 0; mIdx < L.SHIFT_MODIFIER_IDS.length; mIdx++) {
        const mod = L.SHIFT_MODIFIER_IDS[mIdx];
        const layoutDef = L.YARDS[mIdx % L.YARDS.length];
        const w = L.createWorld({ round: 3 + mIdx, seed: 101 + mIdx, layout: layoutDef, shiftModifier: mod });
        const r = L.rng(500 + mIdx);
        runSteps(w, 90, ww => {
            if (!ww.player) return;
            if (r() < 0.025) ww.player.throttle = [-1, 0, 1][Math.floor(r() * 3)];
            if (r() < 0.005) {
                const g = ww.layout.gates[Math.floor(r() * ww.layout.gates.length)];
                L.toggleGate(ww, g.id);
            }
            if (r() < 0.005) {
                const s = ww.layout.switches[Math.floor(r() * ww.layout.switches.length)];
                L.toggleSwitch(ww, s.x, s.y);
            }
            if (r() < 0.003) L.reversePlayer(ww);
        });
        assert.ok(['running', 'crashed', 'caught', 'secured'].includes(w.status));
        for (const t of w.trains) {
            for (const p of L.trainPoints(t)) {
                assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `${mod}: finite train coordinates`);
            }
            assert.ok(t.speed >= 0 && t.speed <= L.TUNING.playerMax + 1e-9, `${mod}: train speed ${t.speed} within playerMax`);
        }
    }
});

test('evaluateYardMedal maps per-yard scores to none, bronze, silver, and gold tiers', () => {
    assert.equal(L.evaluateYardMedal('copper-junction', 0), 'none');
    assert.equal(L.evaluateYardMedal('copper-junction', 799), 'none');
    assert.equal(L.evaluateYardMedal('copper-junction', 800), 'bronze');
    assert.equal(L.evaluateYardMedal('copper-junction', 1800), 'silver');
    assert.equal(L.evaluateYardMedal('copper-junction', 3200), 'gold');

    assert.equal(L.evaluateYardMedal('ironbridge-crossing', 850), 'none');
    assert.equal(L.evaluateYardMedal('ironbridge-crossing', 900), 'bronze');
    assert.equal(L.evaluateYardMedal('ironbridge-crossing', 2000), 'silver');
    assert.equal(L.evaluateYardMedal('ironbridge-crossing', 3600), 'gold');

    assert.equal(L.evaluateYardMedal('harbor-causeway', 950), 'none');
    assert.equal(L.evaluateYardMedal('harbor-causeway', 1000), 'bronze');
    assert.equal(L.evaluateYardMedal('harbor-causeway', 2200), 'silver');
    assert.equal(L.evaluateYardMedal('harbor-causeway', 4000), 'gold');

    // Invalid inputs and fallback yard
    assert.equal(L.evaluateYardMedal('copper-junction', -50), 'none');
    assert.equal(L.evaluateYardMedal('copper-junction', NaN), 'none');
    assert.equal(L.evaluateYardMedal('unknown-yard', 1800), 'silver');
    assert.equal(L.evaluateYardMedal('copper-junction', undefined, { score: 850 }), 'bronze');
});

test('loadYardMedals and saveYardMedal upgrade monotonically, recover from corrupt JSON, and never alter best score keys', () => {
    const map = new Map([
        ['rj-best', '450'],
        ['rj-yard-best-v1', JSON.stringify({ 'copper-junction': 450, 'ironbridge-crossing': 0, 'harbor-causeway': 0 })]
    ]);
    const store = {
        get(k, d) { return map.has(k) ? map.get(k) : d; },
        set(k, v) { map.set(k, String(v)); }
    };

    const medals = M.loadYardMedals(store, L.YARDS);
    assert.deepEqual(medals, {
        'copper-junction': 'none',
        'ironbridge-crossing': 'none',
        'harbor-causeway': 'none'
    });

    // Monotonic upgrades: none -> bronze -> silver -> gold
    assert.equal(M.saveYardMedal(store, medals, 'copper-junction', 'none'), false);
    assert.equal(M.saveYardMedal(store, medals, 'copper-junction', 'bronze'), true);
    assert.equal(M.saveYardMedal(store, medals, 'copper-junction', 'bronze'), false);
    assert.equal(M.saveYardMedal(store, medals, 'copper-junction', 'silver'), true);
    assert.equal(M.saveYardMedal(store, medals, 'copper-junction', 'bronze'), false, 'cannot downgrade silver to bronze');
    assert.equal(M.saveYardMedal(store, medals, 'copper-junction', 'gold'), true);
    assert.equal(M.saveYardMedal(store, medals, 'copper-junction', 'silver'), false, 'cannot downgrade gold to silver');

    assert.equal(JSON.parse(map.get('rj-yard-medals-v1'))['copper-junction'], 'gold');
    assert.equal(map.get('rj-best'), '450', 'rj-best is untouched');
    assert.equal(JSON.parse(map.get('rj-yard-best-v1'))['copper-junction'], 450, 'rj-yard-best-v1 is untouched');

    // Corrupt JSON recovers safely
    const corruptMap = new Map([['rj-yard-medals-v1', '{not-valid-json']]);
    const corruptStore = { get: (k, d) => (corruptMap.has(k) ? corruptMap.get(k) : d), set() {} };
    const recovered = M.loadYardMedals(corruptStore, L.YARDS);
    assert.deepEqual(recovered, {
        'copper-junction': 'none',
        'ironbridge-crossing': 'none',
        'harbor-causeway': 'none'
    });
});

test('runaway.html and mounted shell render active shift modifier in bezel status and medal badges on #rj-yards tabs', () => {
    const html = fs.readFileSync(path.join(ROOT, 'runaway.html'), 'utf8');
    assert.ok(html.includes('id="rj-shift"'), 'runaway.html includes #rj-shift status indicator');
    for (const y of L.YARDS) {
        assert.ok(html.includes(`data-yard-medal="${y.id}"`), `runaway.html includes medal badge for ${y.id}`);
    }

    const env = mountShellWithMedals({
        storage: {
            'rj-best': '900',
            'rj-yard-best-v1': JSON.stringify({ 'copper-junction': 900, 'ironbridge-crossing': 0, 'harbor-causeway': 0 }),
            'rj-yard-medals-v1': JSON.stringify({ 'copper-junction': 'bronze', 'ironbridge-crossing': 'silver', 'harbor-causeway': 'none' })
        }
    });

    env.stepFrames(1);
    // Yard tab badges reflect persisted medals
    assert.equal(env.yardButtons[0].querySelector('[data-yard-medal]').textContent, 'Bronze');
    assert.equal(env.yardButtons[0].querySelector('[data-yard-medal]').getAttribute('data-medal'), 'bronze');
    assert.equal(env.yardButtons[1].querySelector('[data-yard-medal]').textContent, 'Silver');
    assert.equal(env.yardButtons[2].querySelector('[data-yard-medal]').getAttribute('data-medal'), 'none');
    assert.equal(env.byId.get('rj-shift').textContent, 'Shift: Standard');

    // Start play: round 1 has standard shift
    env.btn('[data-act="start"]').dispatchEvent({ type: 'click', detail: 1 });
    env.stepFrames(1);
    assert.equal(env.byId.get('rj-shift').textContent, 'Shift: Standard');

    // Simulate active shift modifier and jammed switch on the world
    const w = env.api.mounted.getWorld();
    w.shiftModifier = 'stiff-points';
    w.layout.switches[0].sw.jammed = true;
    env.stepFrames(1);
    assert.equal(env.byId.get('rj-shift').textContent, 'Shift: Stiff Points');
    assert.equal(env.byId.get('rj-shift').getAttribute('data-shift-modifier'), 'stiff-points');
    const p1Btn = env.btn('[data-act="points-1"]');
    assert.equal(p1Btn.querySelector('[data-state]').textContent, 'JAM');
    assert.equal(p1Btn.classList.contains('jammed'), true);

    // Crossing Gold threshold on round clear upgrades Copper Junction medal monotonically
    w.score = 3300;
    w.events.push({ type: 'caught' });
    env.stepFrames(1);
    assert.equal(env.yardButtons[0].querySelector('[data-yard-medal]').textContent, 'Gold');
    assert.equal(env.yardButtons[0].querySelector('[data-yard-medal]').getAttribute('data-medal'), 'gold');
    assert.equal(JSON.parse(env.storageMap.get('rj-yard-medals-v1'))['copper-junction'], 'gold');
    assert.equal(env.storageMap.get('rj-best'), '900', 'caught medal save does not overwrite rj-best');
});
