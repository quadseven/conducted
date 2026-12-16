// Runaway Junction: tests for the data-driven YARDS registry, generalized pond
// and culling bounds in art.js, dynamic switch/gate controls, 3-tab yard
// switcher, and per-yard endless best score storage (rj-yard-best-v1 + rj-best).
// Run with: node --test tests/dispatch-yard-pack.test.js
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

function mountDynamicDispatchShell(opts) {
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
                if (sel === '[data-state]') return children.find(c => c.getAttribute('data-state') !== null) || null;
                if (sel === '[data-yard-best]') return children.find(c => c.getAttribute('data-yard-best') !== null) || null;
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
    const hudIds = ['rj-round', 'rj-score', 'rj-best', 'rj-ontime', 'rj-engine', 'rj-engine-bar', 'rj-runaway', 'rj-runaway-bar', 'rj-msg'];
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
        const bestEl = makeElement('small', { 'data-yard-best': y.id });
        bestEl.textContent = 'Best 0';
        b.appendChild(bestEl);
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
        canvas,
        body,
        panelEl,
        yardButtons,
        byId,
        storageMap,
        btn: sel => document.querySelector(sel),
        stepFrames
    };
}

test('YARDS registry exposes 3 validated 20x12 yards with distinct switch/gate counts and preserves YARD default', () => {
    assert.ok(Array.isArray(L.YARDS), 'L.YARDS is exported as an array');
    assert.equal(L.YARDS.length, 3, 'YARDS contains 3 yards');
    assert.equal(L.YARD, L.YARDS[0], 'YARD remains Copper Junction Yard for backward compatibility');

    const expected = [
        { id: 'copper-junction', name: 'Copper Junction Yard', switches: 3, gates: 3 },
        { id: 'ironbridge-crossing', name: 'Ironbridge Freight Crossing', switches: 4, gates: 3 },
        { id: 'harbor-causeway', name: 'Harbor Causeway Depot', switches: 3, gates: 4 }
    ];

    for (let i = 0; i < expected.length; i++) {
        const def = L.YARDS[i];
        const exp = expected[i];
        assert.equal(def.id, exp.id);
        assert.equal(def.name, exp.name);
        assert.equal(def.width, 20);
        assert.equal(def.height, 12);

        const layout = L.buildLayout(def);
        assert.deepEqual(L.validateLayout(layout), [], `${def.name} passes validateLayout with zero errors`);
        assert.equal(layout.switches.length, exp.switches, `${def.name} has ${exp.switches} switches`);
        assert.equal(layout.gates.length, exp.gates, `${def.name} has ${exp.gates} gates`);

        // Deterministic background & full frame rendering
        const bg1 = A.buildBackground(layout, 5);
        const bg2 = A.buildBackground(layout, 5);
        assert.deepEqual(bg1.surface.data, bg2.surface.data, `${def.name} buildBackground is deterministic`);
        assert.ok(bg1.deco.pond.length > 100, `${def.name} renders water features`);

        const w = L.createWorld({ layout: def, seed: 7, round: 1 });
        for (let step = 0; step < 60; step++) L.step(w, 1 / 60);
        const renderer = new A.Renderer(w.layout, 5);
        const frame = renderer.draw({ time: 1, trains: w.trains });
        assert.equal(frame.w, 320);
        assert.equal(frame.h, 192);
        assert.ok(!new Set(frame.data).has(0), `${def.name} paints every pixel`);
    }
});

test('buildBackground reads ponds from layout metadata and preserves default pond when omitted', () => {
    const omitted = L.buildLayout({
        name: 'Default Pond Layout',
        width: 20,
        height: 12,
        lines: [[[2, 1], [17, 1]]]
    });
    const bgDefault = A.buildBackground(omitted, 5);
    assert.ok(bgDefault.deco.pond.length > 200, 'omitting ponds preserves Copper Junction default pond');

    const pondless = L.buildLayout({
        name: 'Dry Yard',
        width: 20,
        height: 12,
        lines: [[[2, 1], [17, 1]]],
        ponds: []
    });
    const bgDry = A.buildBackground(pondless, 5);
    assert.equal(bgDry.deco.pond.length, 0, 'ponds: [] renders zero pond cells');

    const harbor = L.buildLayout(L.YARDS[2]);
    const bgHarbor = A.buildBackground(harbor, 5);
    assert.ok(bgHarbor.deco.pond.length > bgDefault.deco.pond.length * 1.5, 'Harbor Causeway renders both water basins');
});

test('paintTrain derives culling bounds from layout.width + 1 and layout.height + 1', () => {
    const wideDef = {
        name: 'Wide Test Yard',
        width: 26,
        height: 12,
        lines: [[[0, 5], [25, 5]]],
        portals: [
            { x: 0, y: 5, side: L.W, line: 'east', role: 'in' },
            { x: 25, y: 5, side: L.E, line: 'east', role: 'out' }
        ],
        ponds: []
    };
    const w = L.createWorld({ layout: wideDef, player: false, runaway: false, autoServices: false });
    const renderer = new A.Renderer(w.layout, 5);
    const emptyFrame = renderer.draw({ time: 0, trains: [] }).data.slice();

    // Train at x = 23 (car center ~22.53, beyond hardcoded 21, but inside layout.width + 1 = 27) MUST be painted.
    const visibleTrain = L.addTrain(w, { kind: 'player', x: 23, y: 5, dir: L.E, cars: 1, speed: 0 });
    const pose = L.carPoses(visibleTrain)[0];
    assert.ok(pose.x > 21 && pose.x < 26, 'car center is beyond hardcoded 21 and inside 26-wide layout');
    const withTrain = renderer.draw({ time: 0, trains: [visibleTrain] }).data;
    const sampleIdx = Math.floor(pose.y * A.T) * (26 * A.T) + Math.floor(pose.x * A.T);
    assert.notEqual(withTrain[sampleIdx], emptyFrame[sampleIdx], 'train at x=23 on a 26-wide layout is not culled');
});

test('loadYardBests and saveYardBest persist rj-yard-best-v1 and keep rj-best synced with Copper Junction', () => {
    const map = new Map([['rj-best', '450']]);
    const store = {
        get(k, d) { return map.has(k) ? map.get(k) : d; },
        set(k, v) { map.set(k, String(v)); }
    };

    const bests = M.loadYardBests(store, L.YARDS);
    assert.equal(bests['copper-junction'], 450, 'migrates legacy rj-best into Copper Junction');
    assert.equal(bests['ironbridge-crossing'], 0);
    assert.equal(bests['harbor-causeway'], 0);

    // Saving Harbor Causeway score updates rj-yard-best-v1 without altering rj-best
    assert.equal(M.saveYardBest(store, bests, 'harbor-causeway', 720, 'copper-junction'), true);
    assert.equal(map.get('rj-best'), '450', 'non-default yard does not overwrite rj-best');
    assert.equal(JSON.parse(map.get('rj-yard-best-v1'))['harbor-causeway'], 720);

    // Lower score does not overwrite
    assert.equal(M.saveYardBest(store, bests, 'harbor-causeway', 300, 'copper-junction'), false);
    assert.equal(bests['harbor-causeway'], 720);

    // Higher Copper Junction score updates both rj-yard-best-v1 and rj-best
    assert.equal(M.saveYardBest(store, bests, 'copper-junction', 980, 'copper-junction'), true);
    assert.equal(map.get('rj-best'), '980', 'Copper Junction stays synced with rj-best');
    assert.equal(JSON.parse(map.get('rj-yard-best-v1'))['copper-junction'], 980);

    // Malformed JSON recovers safely
    const brokenMap = new Map([['rj-yard-best-v1', '{bad-json'], ['rj-best', '120']]);
    const brokenStore = { get: (k, d) => (brokenMap.has(k) ? brokenMap.get(k) : d), set() {} };
    const recovered = M.loadYardBests(brokenStore, L.YARDS);
    assert.equal(recovered['copper-junction'], 120);
    assert.equal(recovered['ironbridge-crossing'], 0);
});

test('runaway.html places 3-tab #rj-yards switcher directly above .screen inside .bezel', () => {
    const html = fs.readFileSync(path.join(ROOT, 'runaway.html'), 'utf8');
    const bezelPos = html.indexOf('class="bezel"');
    const yardsPos = html.indexOf('id="rj-yards"');
    const screenPos = html.indexOf('class="screen"');
    const panelPos = html.indexOf('id="rj-panel"');
    assert.ok(bezelPos > 0 && bezelPos < yardsPos && yardsPos < screenPos, '#rj-yards sits inside .bezel directly above .screen');
    assert.ok(panelPos > screenPos, '#rj-panel sits below .screen');
    for (const y of L.YARDS) {
        assert.ok(html.includes(`data-yard="${y.id}"`), `runaway.html includes tab for ${y.id}`);
        assert.ok(html.includes(`data-yard-best="${y.id}"`), `runaway.html includes best readout for ${y.id}`);
    }
});

test('dynamic panel controls, 1-4 / A-D shortcuts, yard switcher, and per-yard persistence work end-to-end', () => {
    const env = mountDynamicDispatchShell({
        storage: {
            'rj-best': '300',
            'rj-yard-best-v1': JSON.stringify({ 'copper-junction': 300, 'ironbridge-crossing': 520, 'harbor-causeway': 0 })
        }
    });

    // Initial Copper Junction state: 6 buttons (3 switches + 3 gates), best = 300
    assert.equal(env.api.mounted.getState().yardId, 'copper-junction');
    assert.equal(env.panelEl.children.length, 6);
    assert.equal(env.byId.get('rj-best').textContent, '');
    env.stepFrames(1);
    assert.equal(env.byId.get('rj-best').textContent, '300');
    assert.equal(env.yardButtons[0].getAttribute('aria-pressed'), 'true');
    assert.equal(env.yardButtons[1].getAttribute('aria-pressed'), 'false');
    assert.equal(env.yardButtons[1].querySelector('[data-yard-best]').textContent, 'Best 520');

    // Keyboard focus guard: Enter on focused yard tab does not start the game
    env.document.activeElement = env.yardButtons[1];
    const guardedEv = env.window.dispatchEvent({ type: 'keydown', key: 'Enter', target: env.yardButtons[1] });
    assert.equal(guardedEv.defaultPrevented, false);
    assert.equal(env.api.mounted.getState().mode, 'title');

    // Click Ironbridge tab: 4 switches + 3 gates = 7 buttons, best = 520
    env.yardButtons[1].dispatchEvent({ type: 'click', detail: 1 });
    env.stepFrames(1);
    assert.equal(env.api.mounted.getState().yardId, 'ironbridge-crossing');
    assert.equal(env.yardButtons[0].getAttribute('aria-pressed'), 'false');
    assert.equal(env.yardButtons[1].getAttribute('aria-pressed'), 'true');
    assert.equal(env.byId.get('rj-best').textContent, '520');
    assert.equal(env.panelEl.children.length, 7);
    assert.ok(env.btn('[data-act="points-4"]'), 'Ironbridge renders Points 4 button');
    assert.equal(env.btn('[data-act="gate-D"]'), null, 'Ironbridge has no Gate D button');

    // Start round on Ironbridge and press key '4' to throw P4
    env.btn('[data-act="start"]').dispatchEvent({ type: 'click', detail: 1 });
    env.stepFrames(1);
    env.document.activeElement = env.body;
    env.window.dispatchEvent({ type: 'keydown', key: '4', target: env.body });
    env.stepFrames(1);
    const p4Btn = env.btn('[data-act="points-4"]');
    assert.equal(p4Btn.getAttribute('aria-pressed'), 'true');
    assert.equal(p4Btn.querySelector('[data-state]').textContent, 'DIV');

    // Switch to Harbor Causeway tab: 3 switches + 4 gates = 7 buttons, best = 0
    env.yardButtons[2].dispatchEvent({ type: 'click', detail: 1 });
    env.stepFrames(1);
    assert.equal(env.api.mounted.getState().yardId, 'harbor-causeway');
    assert.equal(env.yardButtons[2].getAttribute('aria-pressed'), 'true');
    assert.equal(env.byId.get('rj-best').textContent, '0');
    assert.equal(env.panelEl.children.length, 7);
    assert.equal(env.btn('[data-act="points-4"]'), null, 'Harbor Causeway has no Points 4 button');
    const gateDBtn = env.btn('[data-act="gate-D"]');
    assert.ok(gateDBtn, 'Harbor Causeway renders Gate D button');

    // Start round on Harbor Causeway and toggle Gate D via keyboard 'd' and pointerdown
    env.btn('[data-act="start"]').dispatchEvent({ type: 'click', detail: 1 });
    env.stepFrames(1);
    env.window.dispatchEvent({ type: 'keydown', key: 'd', target: env.body });
    env.stepFrames(1);
    assert.equal(gateDBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(gateDBtn.querySelector('[data-state]').textContent, 'SHUT');

    gateDBtn.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'touch', button: 0 });
    gateDBtn.dispatchEvent({ type: 'pointerup', pointerId: 1 });
    env.stepFrames(1);
    assert.equal(gateDBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(gateDBtn.querySelector('[data-state]').textContent, 'OPEN');

    // Ending a run on Harbor Causeway persists only Harbor Causeway's best and leaves rj-best untouched
    const world = env.api.mounted.getWorld();
    world.score = 640;
    world.events.push({ type: 'crash', x: 7, y: 5, why: 'collision' });
    env.stepFrames(1);
    assert.equal(env.api.mounted.getState().mode, 'over');
    assert.equal(env.storageMap.get('rj-best'), '300', 'Copper Junction rj-best is untouched');
    assert.equal(JSON.parse(env.storageMap.get('rj-yard-best-v1'))['harbor-causeway'], 640);
    assert.equal(env.yardButtons[2].querySelector('[data-yard-best]').textContent, 'Best 640');
});
