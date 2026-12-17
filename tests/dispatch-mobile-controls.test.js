// Guards Runaway Junction mobile layout, header utility bar placement,
// touch target sizing, immediate pointerdown gameplay switches, keyboard
// click fallback without double-firing, and hold-state cleanup on blur,
// visibilitychange, pagehide, and mode transitions.
//
// Uses indexOf-based HTML/CSS scanning (no HTML tag regexes).
// Run with: node --test tests/dispatch-mobile-controls.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const L = require('../js/dispatch/logic.js');
const A = require('../js/dispatch/art.js');
const S = require('../js/dispatch/sound.js');

function extractInlineStyles(html) {
    const lower = html.toLowerCase();
    const blocks = [];
    let pos = 0;
    while (pos < lower.length) {
        const openStart = lower.indexOf('<style', pos);
        if (openStart === -1) break;
        const openEnd = lower.indexOf('>', openStart + 6);
        if (openEnd === -1) break;
        const closeStart = lower.indexOf('</style', openEnd + 1);
        if (closeStart === -1) break;
        blocks.push(html.slice(openEnd + 1, closeStart));
        const closeEnd = lower.indexOf('>', closeStart + 7);
        pos = closeEnd === -1 ? lower.length : closeEnd + 1;
    }
    return blocks.join('\n');
}

function extractBalancedAtRule(css, header) {
    const start = css.indexOf(header);
    if (start === -1) return null;
    const open = css.indexOf('{', start + header.length);
    if (open === -1) return null;
    let depth = 1;
    let cursor = open + 1;
    while (cursor < css.length && depth > 0) {
        if (css[cursor] === '{') depth++;
        else if (css[cursor] === '}') depth--;
        cursor++;
    }
    return depth === 0 ? css.slice(open + 1, cursor - 1) : null;
}

function extractSection(html, openTag, closeTag) {
    const start = html.indexOf(openTag);
    if (start === -1) return null;
    const end = html.indexOf(closeTag, start);
    if (end === -1) return null;
    return html.slice(start, end + closeTag.length);
}

// Lightweight DOM stub sufficient to mount js/dispatch/main.js in Node.
function mountDispatchShell() {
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

    function makeElement(tag, attrs) {
        const listeners = new Map();
        const attrMap = new Map(Object.entries(attrs || {}));
        const el = {
            tagName: tag.toUpperCase(),
            id: attrMap.get('id') || '',
            textContent: '',
            style: {},
            classList: makeClassList(),
            width: 320,
            height: 192,
            capturedPointers: [],
            getAttribute(name) { return attrMap.has(name) ? attrMap.get(name) : null; },
            setAttribute(name, val) { attrMap.set(name, String(val)); },
            addEventListener(type, fn) {
                if (!listeners.has(type)) listeners.set(type, []);
                listeners.get(type).push(fn);
            },
            dispatchEvent(ev) {
                const event = Object.assign({
                    defaultPrevented: false,
                    preventDefault() { this.defaultPrevented = true; }
                }, ev);
                for (const fn of listeners.get(event.type) || []) fn(event);
                return event;
            },
            setPointerCapture(pointerId) { el.capturedPointers.push(pointerId); },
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
    const register = (el) => { if (el.id) byId.set(el.id, el); return el; };

    const canvas = register(makeElement('canvas', { id: 'rj-canvas' }));
    const hudIds = ['rj-round', 'rj-score', 'rj-best', 'rj-ontime', 'rj-engine', 'rj-engine-bar', 'rj-runaway', 'rj-runaway-bar', 'rj-msg'];
    for (const id of hudIds) register(makeElement('span', { id }));

    const holdButtons = [
        makeElement('button', { 'data-hold': 'brake' }),
        makeElement('button', { 'data-hold': 'power' })
    ];
    const actSpecs = [
        { 'data-act': 'start' },
        { 'data-act': 'pause' },
        { 'data-act': 'mute', id: 'rj-mute', 'aria-pressed': 'false' },
        { 'data-act': 'next' },
        { 'data-act': 'reverse' },
        { 'data-act': 'points-1' },
        { 'data-act': 'points-2' },
        { 'data-act': 'points-3' },
        { 'data-act': 'gate-A' },
        { 'data-act': 'gate-B' },
        { 'data-act': 'gate-C' }
    ];
    const actButtons = actSpecs.map(attrs => register(makeElement('button', attrs)));
    const allButtons = holdButtons.concat(actButtons);

    const docListeners = new Map();
    const winListeners = new Map();
    const rafQueue = [];

    const document = {
        hidden: false,
        getElementById(id) { return byId.get(id) || null; },
        querySelectorAll(sel) {
            if (sel === '[data-hold]') return holdButtons;
            if (sel === '[data-act]') return actButtons;
            return [];
        },
        querySelector(sel) {
            const match = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
            if (!match) return null;
            return allButtons.find(b => b.getAttribute(match[1]) === match[2]) || null;
        },
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        dispatchEvent(ev) {
            const event = Object.assign({ defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, ev);
            for (const fn of docListeners.get(event.type) || []) fn(event);
            return event;
        }
    };

    let nowMs = 0;
    const windowObj = {
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        addEventListener(type, fn) {
            if (!winListeners.has(type)) winListeners.set(type, []);
            winListeners.get(type).push(fn);
        },
        dispatchEvent(ev) {
            const event = Object.assign({ defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, ev);
            for (const fn of winListeners.get(event.type) || []) fn(event);
            return event;
        }
    };

    const storage = new Map();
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
        Uint8ClampedArray,
        performance: { now: () => nowMs },
        requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length; },
        setTimeout() { return 0; },
        localStorage: {
            getItem(k) { return storage.has(k) ? storage.get(k) : null; },
            setItem(k, v) { storage.set(k, String(v)); }
        },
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
            nowMs += 1000 / 60;
            const fn = rafQueue.shift();
            if (fn) fn(nowMs);
        }
    }

    return {
        api: windowObj.DispatchMain,
        window: windowObj,
        document,
        canvas,
        byId,
        btn: (sel) => document.querySelector(sel),
        stepFrames
    };
}

test('runaway.html places .utility in <header> above .bezel and keeps .guide below .controls', () => {
    const html = fs.readFileSync(path.join(ROOT, 'runaway.html'), 'utf8');
    const header = extractSection(html, '<header>', '</header>');
    const guide = extractSection(html, '<section class="guide">', '</section>');

    assert.ok(header, 'runaway.html must contain <header>');
    assert.ok(guide, 'runaway.html must contain .guide section');
    assert.ok(header.includes('class="utility"'), '.utility bar must live inside <header>');
    assert.ok(header.includes('data-act="start"'), '<header> must contain Start / retry button');
    assert.ok(header.includes('data-act="pause"'), '<header> must contain Pause button');
    assert.ok(header.includes('data-act="mute"'), '<header> must contain Sound toggle button');
    assert.ok(!guide.includes('class="utility"'), '.utility bar must be removed from .guide');
    assert.ok(guide.includes('HOW TO PLAY'), '.guide must retain HOW TO PLAY instructions');

    const utilityPos = html.indexOf('class="utility"');
    const bezelPos = html.indexOf('class="bezel"');
    const controlsPos = html.indexOf('class="controls"');
    const guidePos = html.indexOf('class="guide"');
    assert.ok(utilityPos > 0 && utilityPos < bezelPos, '.utility must appear before .bezel');
    assert.ok(bezelPos < controlsPos && controlsPos < guidePos, '.guide must remain below .bezel and .controls');
});

test('runaway.html CSS enforces >=44px utility targets, safe-area padding, and two-column landscape constraints', () => {
    const html = fs.readFileSync(path.join(ROOT, 'runaway.html'), 'utf8');
    const css = extractInlineStyles(html);

    // Utility button minimum touch target >= 44px, and 48px on coarse pointers.
    const utilMatch = css.match(/\.utility\s+button\s*\{([^}]*)\}/);
    assert.ok(utilMatch, 'CSS must define .utility button rule');
    const minHeightMatch = utilMatch[1].match(/min-height\s*:\s*(\d+)px/);
    assert.ok(minHeightMatch && Number(minHeightMatch[1]) >= 44, '.utility button min-height must be >= 44px');

    const coarseBlock = extractBalancedAtRule(css, '@media (pointer: coarse)');
    assert.ok(coarseBlock, 'CSS must define @media (pointer: coarse) rule');
    const coarseHeightMatch = coarseBlock.match(/\.utility\s+button\s*\{[^}]*min-height\s*:\s*(\d+)px/);
    assert.ok(coarseHeightMatch && Number(coarseHeightMatch[1]) >= 48, '.utility button min-height on coarse pointers must be >= 48px');

    // Touch action manipulation and safe-area insets.
    assert.match(css, /touch-action\s*:\s*manipulation/, 'buttons must preserve touch-action: manipulation');
    for (const inset of ['safe-area-inset-top', 'safe-area-inset-right', 'safe-area-inset-bottom', 'safe-area-inset-left']) {
        assert.ok(css.includes('env(' + inset + ')'), 'CSS must include env(' + inset + ') safe-area padding');
    }

    // Narrow-viewport reflow (WCAG 2.2 SC 1.4.10): no overflow-x: hidden on body, and portrait <=720px collapses .panel to 3 columns.
    const bodyMatch = css.match(/(?:^|\n)\s*body\s*\{([^}]*)\}/);
    assert.ok(bodyMatch, 'CSS must define body rule');
    assert.doesNotMatch(bodyMatch[1], /overflow-x\s*:\s*hidden/, 'body must not clip horizontal overflow with overflow-x: hidden');
    const portraitBlock = extractBalancedAtRule(css, '@media (max-width: 720px)');
    assert.ok(portraitBlock, 'CSS must define @media (max-width: 720px)');
    assert.match(portraitBlock, /\.panel\s*\{[^}]*grid-template-columns\s*:\s*repeat\(\s*3\s*,\s*minmax\(\s*44px\s*,\s*1fr\s*\)\s*\)/, 'portrait <=720px .panel must use a 3-column grid with >=44px tracks');

    // Landscape mobile media query fits active play area inside 100dvh with two-column console and 20 / 12 canvas.
    const landscapeBlock = extractBalancedAtRule(css, '@media (orientation: landscape) and (max-height: 520px)');
    assert.ok(landscapeBlock, 'CSS must define @media (orientation: landscape) and (max-height: 520px)');
    assert.ok(landscapeBlock.includes('100dvh'), 'landscape media query must constrain play area to 100dvh');
    assert.match(landscapeBlock, /\.console\s*\{[^}]*grid-template-columns\s*:/, 'landscape media query must lay out .console as two columns');
    assert.match(landscapeBlock, /aspect-ratio\s*:\s*20\s*\/\s*12/, 'landscape canvas must preserve 20 / 12 aspect ratio');
    assert.match(css, /image-rendering\s*:\s*pixelated/, 'canvas must keep image-rendering: pixelated');
});

test('gameplay [data-act] buttons fire immediately on pointerdown and allow keyboard click without double-firing', () => {
    const env = mountDispatchShell();
    const startBtn = env.btn('[data-act="start"]');
    const muteBtn = env.btn('[data-act="mute"]');
    const gateABtn = env.btn('[data-act="gate-A"]');
    const points1Btn = env.btn('[data-act="points-1"]');

    // Utility buttons stay on click: pointerdown alone does not start or mute.
    startBtn.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'touch', button: 0 });
    env.stepFrames(1);
    assert.equal(env.byId.get('rj-round').textContent, '-', 'start utility button must not fire on pointerdown');

    const muteBefore = muteBtn.getAttribute('aria-pressed');
    muteBtn.dispatchEvent({ type: 'pointerdown', pointerId: 2, pointerType: 'touch', button: 0 });
    assert.equal(muteBtn.getAttribute('aria-pressed'), muteBefore, 'mute utility button must not fire on pointerdown');
    muteBtn.dispatchEvent({ type: 'click', detail: 1 });
    assert.notEqual(muteBtn.getAttribute('aria-pressed'), muteBefore, 'mute utility button toggles on click');

    // Start round via click.
    startBtn.dispatchEvent({ type: 'click', detail: 1 });
    env.stepFrames(1);
    assert.equal(env.byId.get('rj-round').textContent, '1', 'start button starts round 1 on click');

    // Dispatch pointerdown alone on Gate A: toggles immediately and sets .down feedback.
    assert.equal(gateABtn.classList.contains('red'), false);
    const pd = gateABtn.dispatchEvent({ type: 'pointerdown', pointerId: 3, pointerType: 'touch', button: 0 });
    assert.equal(pd.defaultPrevented, true, 'gameplay pointerdown must call preventDefault()');
    assert.equal(gateABtn.classList.contains('down'), true, 'gameplay button shows .down while pressed');
    env.stepFrames(1);
    assert.equal(gateABtn.classList.contains('red'), true, 'Gate A closes immediately on pointerdown');

    // Release clears .down, and a subsequent pointer click (detail >= 1) must not double-toggle.
    gateABtn.dispatchEvent({ type: 'pointerup', pointerId: 3 });
    assert.equal(gateABtn.classList.contains('down'), false, 'pointerup clears .down feedback');
    gateABtn.dispatchEvent({ type: 'click', detail: 1 });
    env.stepFrames(1);
    assert.equal(gateABtn.classList.contains('red'), true, 'pointer click after pointerdown must not double-fire Gate A');

    // Keyboard activation (Enter/Space -> click with detail === 0) triggers Gate A once.
    gateABtn.dispatchEvent({ type: 'click', detail: 0 });
    env.stepFrames(1);
    assert.equal(gateABtn.classList.contains('red'), false, 'keyboard click (detail === 0) toggles Gate A open');

    // Points 1 fires immediately on pointerdown, clears .down on pointercancel, and works via keyboard click.
    assert.equal(points1Btn.classList.contains('diverge'), false);
    points1Btn.dispatchEvent({ type: 'pointerdown', pointerId: 4, pointerType: 'touch', button: 0 });
    assert.equal(points1Btn.classList.contains('down'), true);
    env.stepFrames(1);
    assert.equal(points1Btn.classList.contains('diverge'), true, 'Points 1 diverges immediately on pointerdown');
    points1Btn.dispatchEvent({ type: 'pointercancel', pointerId: 4 });
    assert.equal(points1Btn.classList.contains('down'), false, 'pointercancel clears .down feedback');

    points1Btn.dispatchEvent({ type: 'click', detail: 0 });
    env.stepFrames(1);
    assert.equal(points1Btn.classList.contains('diverge'), false, 'keyboard click toggles Points 1 back');
});

test('releaseAllHolds() clears held throttles and .down classes on blur, visibilitychange, pagehide, and pause', () => {
    const env = mountDispatchShell();
    const startBtn = env.btn('[data-act="start"]');
    const pauseBtn = env.btn('[data-act="pause"]');
    const powerBtn = env.btn('[data-hold="power"]');
    const brakeBtn = env.btn('[data-hold="brake"]');
    const gateABtn = env.btn('[data-act="gate-A"]');

    startBtn.dispatchEvent({ type: 'click', detail: 1 });
    env.stepFrames(1);

    // 1. blur clears held.power and .down on hold + act buttons.
    powerBtn.dispatchEvent({ type: 'pointerdown', pointerId: 10, pointerType: 'touch', button: 0 });
    gateABtn.dispatchEvent({ type: 'pointerdown', pointerId: 11, pointerType: 'touch', button: 0 });
    assert.equal(env.api.mounted.held.power, true);
    assert.equal(powerBtn.classList.contains('down'), true);
    assert.equal(gateABtn.classList.contains('down'), true);

    env.window.dispatchEvent({ type: 'blur' });
    assert.equal(env.api.mounted.held.power, false, 'blur clears held.power');
    assert.equal(env.api.mounted.held.brake, false, 'blur clears held.brake');
    assert.equal(powerBtn.classList.contains('down'), false, 'blur clears .down on power button');
    assert.equal(gateABtn.classList.contains('down'), false, 'blur clears .down on act button');

    // 2. pagehide clears held.brake and .down.
    brakeBtn.dispatchEvent({ type: 'pointerdown', pointerId: 12, pointerType: 'touch', button: 0 });
    assert.equal(env.api.mounted.held.brake, true);
    assert.equal(brakeBtn.classList.contains('down'), true);
    env.window.dispatchEvent({ type: 'pagehide' });
    assert.equal(env.api.mounted.held.brake, false, 'pagehide clears held.brake');
    assert.equal(brakeBtn.classList.contains('down'), false, 'pagehide clears .down on brake button');

    // 3. visibilitychange (hidden) clears held.power, pauses, and leaves engine at 0 km/h after resume.
    powerBtn.dispatchEvent({ type: 'pointerdown', pointerId: 13, pointerType: 'touch', button: 0 });
    assert.equal(env.api.mounted.held.power, true);
    assert.equal(powerBtn.classList.contains('down'), true);

    env.document.hidden = true;
    env.document.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(env.api.mounted.held.power, false, 'visibilitychange(hidden) clears held.power');
    assert.equal(powerBtn.classList.contains('down'), false, 'visibilitychange(hidden) clears .down');

    // Resume play and advance 10 frames without pressing POWER: engine remains at 0 km/h.
    env.document.hidden = false;
    pauseBtn.dispatchEvent({ type: 'click', detail: 1 });
    env.stepFrames(10);
    assert.equal(env.byId.get('rj-engine').textContent, '0 km/h', 'engine remains at 0 km/h after visibilitychange pause and resume');

    // 4. Pausing via button also releases active holds.
    powerBtn.dispatchEvent({ type: 'pointerdown', pointerId: 14, pointerType: 'touch', button: 0 });
    assert.equal(env.api.mounted.held.power, true);
    pauseBtn.dispatchEvent({ type: 'click', detail: 1 });
    assert.equal(env.api.mounted.held.power, false, 'togglePause clears held.power');
    assert.equal(powerBtn.classList.contains('down'), false, 'togglePause clears .down');
});
