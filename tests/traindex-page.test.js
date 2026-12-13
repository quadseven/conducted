// Verifies traindex.html accessibility markup (explicit filter labels, semantic
// landmarks, dedicated polite status region) and script bootstrap rendering all
// 151 species via Battle.prototype.paintLoco with zero runtime errors.
//
// Run with: node tests/traindex-page.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'traindex.html'), 'utf8');

function test(name, fn) {
    fn();
    console.log(`ok - ${name}`);
}

function createCanvasStub() {
    let drawCalls = 0;
    const ctx = {
        imageSmoothingEnabled: true,
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineJoin: 'miter',
        shadowColor: '',
        shadowBlur: 0,
        globalAlpha: 1,
        save() {},
        restore() {},
        translate() {},
        scale() {},
        clearRect() {},
        fillRect() { drawCalls++; },
        strokeRect() { drawCalls++; },
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        arc() { drawCalls++; },
        ellipse() { drawCalls++; },
        rect() {},
        clip() {},
        fill() { drawCalls++; },
        stroke() { drawCalls++; },
        drawImage() { drawCalls++; },
        getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {}
    };
    return {
        width: 120,
        height: 120,
        getContext: () => ctx,
        toDataURL: () => `data:image/png;base64,sprite-${drawCalls}`,
        get drawCalls() { return drawCalls; }
    };
}

function createElementStub(tagName) {
    const listeners = new Map();
    const el = {
        tagName: String(tagName || 'div').toUpperCase(),
        className: '',
        dataset: {},
        value: '',
        children: [],
        _innerHTML: '',
        _textContent: '',
        get innerHTML() { return this._innerHTML; },
        set innerHTML(val) {
            this._innerHTML = String(val);
            if (val === '') this.children = [];
        },
        get textContent() { return this._textContent; },
        set textContent(val) { this._textContent = String(val); },
        appendChild(child) {
            this.children.push(child);
            return child;
        },
        addEventListener(event, handler) {
            if (!listeners.has(event)) listeners.set(event, []);
            listeners.get(event).push(handler);
        },
        dispatchEvent(event) {
            const list = listeners.get(event) || [];
            for (const handler of list) handler({ target: this });
        }
    };
    return el;
}

function extractScripts(source) {
    const external = [];
    const inline = [];
    const lower = source.toLowerCase();
    const openMarker = '<script';
    const closeMarker = '</script';
    let pos = 0;

    while (pos < source.length) {
        const openStart = lower.indexOf(openMarker, pos);
        if (openStart === -1) break;

        const afterOpen = lower[openStart + openMarker.length];
        if (afterOpen && !/[\s/>]/.test(afterOpen)) {
            pos = openStart + openMarker.length;
            continue;
        }

        const openEnd = source.indexOf('>', openStart + openMarker.length);
        if (openEnd === -1) break;

        let searchFrom = openEnd + 1;
        let closeStart = -1;
        let closeEnd = -1;
        while (searchFrom < source.length) {
            const candidate = lower.indexOf(closeMarker, searchFrom);
            if (candidate === -1) break;
            const afterClose = lower[candidate + closeMarker.length];
            if (!afterClose || /[\s/>]/.test(afterClose)) {
                const endIdx = source.indexOf('>', candidate + closeMarker.length);
                if (endIdx !== -1) {
                    closeStart = candidate;
                    closeEnd = endIdx;
                }
                break;
            }
            searchFrom = candidate + closeMarker.length;
        }
        if (closeStart === -1 || closeEnd === -1) break;

        const openTag = source.slice(openStart, openEnd + 1);
        const srcMatch = openTag.match(/\bsrc\s*=\s*"([^"]+)"/i);
        const body = source.slice(openEnd + 1, closeStart);
        if (srcMatch) {
            external.push(srcMatch[1]);
        } else if (body.trim()) {
            inline.push(body);
        }

        pos = closeEnd + 1;
    }

    return { external, inline };
}

function runTraindexPage({ includeTrainData = true } = {}) {
    const elements = {
        searchBox: createElementStub('input'),
        typeFilter: createElementStub('select'),
        trainGrid: createElementStub('div'),
        catalogStatus: createElementStub('div')
    };
    const canvases = [];
    const loadHandlers = [];
    const timers = [];

    const sandbox = {
        console,
        Math,
        Date,
        Object,
        Array,
        String,
        Number,
        Boolean,
        Set,
        Map,
        JSON,
        Uint8ClampedArray,
        setTimeout: (fn) => { timers.push(fn); return timers.length; },
        clearTimeout: () => {},
        window: {
            addEventListener(event, handler) {
                if (event === 'load') loadHandlers.push(handler);
            },
            removeEventListener() {},
            innerWidth: 1280,
            innerHeight: 800
        },
        document: {
            getElementById: (id) => elements[id] || null,
            createElement: (tag) => {
                if (tag === 'canvas') {
                    const canvas = createCanvasStub();
                    canvases.push(canvas);
                    return canvas;
                }
                return createElementStub(tag);
            }
        },
        navigator: { userAgent: 'Node' },
        Image: class { constructor() { this.src = ''; } },
        module: { exports: {} }
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);

    const { external, inline } = extractScripts(html);
    for (const file of external) {
        if (!includeTrainData && file === 'js/train-data.js') continue;
        const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
        vm.runInContext(code, sandbox, { filename: file });
    }
    assert.equal(inline.length, 1, 'traindex.html contains one inline bootstrap script');
    vm.runInContext(inline[0], sandbox, { filename: 'traindex.html' });

    for (const handler of loadHandlers) handler();
    while (timers.length > 0) {
        const fn = timers.shift();
        fn();
    }

    return { elements, canvases, sandbox };
}

test('explicit visible labels are bound to #searchBox and #typeFilter', () => {
    assert.match(html, /<label\s+for="searchBox"[^>]*>[^<]+<\/label>/i, 'explicit label for #searchBox');
    assert.match(html, /<input\b[^>]*\bid="searchBox"/i, '#searchBox input exists');
    assert.match(html, /<label\s+for="typeFilter"[^>]*>[^<]+<\/label>/i, 'explicit label for #typeFilter');
    assert.match(html, /<select\b[^>]*\bid="typeFilter"/i, '#typeFilter select exists');
});

test('semantic landmarks and dedicated polite status region are present', () => {
    assert.match(html, /<nav\b[^>]*aria-label="Breadcrumb"[^>]*>[\s\S]*?<a\b[^>]*href="grand-transit\.html"[\s\S]*?<\/nav>/i,
        'back link is wrapped in breadcrumb nav landmark');
    assert.match(html, /<header\b[^>]*class="header"[^>]*>[\s\S]*?<\/header>/i,
        'header uses semantic <header> landmark');
    assert.doesNotMatch(html, /<div\b[^>]*class="header"/i,
        'generic div.header is replaced by <header>');

    const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    assert.ok(mainMatch, '<main> landmark exists');
    const mainBody = mainMatch[1];

    assert.match(mainBody, /<div\b[^>]*class="controls"[^>]*role="search"/i,
        '.controls has role="search" inside <main>');
    assert.match(mainBody, /<div\b[^>]*id="catalogStatus"[^>]*role="status"[^>]*aria-live="polite"/i,
        '#catalogStatus has role="status" and aria-live="polite" inside <main>');
    assert.match(mainBody, /<div\b[^>]*id="trainGrid"/i,
        '#trainGrid is inside <main>');

    const gridTagMatch = mainBody.match(/<div\b[^>]*id="trainGrid"[^>]*>/i);
    assert.ok(gridTagMatch, 'found #trainGrid opening tag');
    assert.doesNotMatch(gridTagMatch[0], /role="status"/i,
        'role="status" is not placed on #trainGrid itself');

    assert.ok(
        mainBody.indexOf('id="catalogStatus"') < mainBody.indexOf('id="trainGrid"'),
        '#catalogStatus sits above #trainGrid'
    );
});

test('script dependencies load battle sprite renderer and omit broken scripts', () => {
    const { external } = extractScripts(html);
    assert.deepEqual(external, [
        'js/constants.js',
        'js/utils.js',
        'js/sprite-atlas.js',
        'js/train-data.js',
        'js/battle.js'
    ]);
    assert.doesNotMatch(html, /new\s+Graphics\s*\(/, 'legacy new Graphics() call removed');
    assert.doesNotMatch(html, /drawCuteTrainSprite/, 'legacy drawCuteTrainSprite call removed');
    assert.match(html, /Battle\.prototype\.paintLoco/, 'uses Battle.prototype.paintLoco');
});

test('script bootstrap renders all 151 species with zero runtime errors', () => {
    const { elements, canvases } = runTraindexPage();

    assert.equal(elements.trainGrid.children.length, 151, 'renders all 151 train species cards');
    assert.equal(elements.catalogStatus.textContent, 'Showing all 151 train species.');
    assert.ok(canvases.length >= 1 && canvases[0].drawCalls > 0, 'paints sprites via 2D canvas');

    const railgeotCard = elements.trainGrid.children.find(c => Number(c.dataset.id) === 18);
    assert.ok(railgeotCard, 'renders form-based evolution species #18 Railgeot');
    assert.ok(!railgeotCard.innerHTML.includes('undefined'), '#18 card contains no undefined text');
    assert.match(railgeotCard.innerHTML, /Freightgeot/, '#18 card lists form evolution target Freightgeot');
    assert.match(railgeotCard.innerHTML, /Passengergeot/, '#18 card lists form evolution target Passengergeot');

    const railcateCard = elements.trainGrid.children.find(c => Number(c.dataset.id) === 20);
    assert.ok(railcateCard, 'renders branching evolution species #20 Railcate');
    assert.ok(!railcateCard.innerHTML.includes('undefined'), '#20 card contains no undefined text');
    assert.match(railcateCard.innerHTML, /Railcater/, '#20 card lists branch evolution target Railcater');
    assert.match(railcateCard.innerHTML, /Delaycate/, '#20 card lists branch evolution target Delaycate');

    const zaptramCard = elements.trainGrid.children.find(c => Number(c.dataset.id) === 25);
    assert.ok(zaptramCard && !zaptramCard.innerHTML.includes('undefined'), '#25 item evolution has no undefined');

    const raitramCard = elements.trainGrid.children.find(c => Number(c.dataset.id) === 26);
    assert.ok(raitramCard && !raitramCard.innerHTML.includes('undefined'), '#26 trade evolution has no undefined');
});

test('search and type filters update grid and #catalogStatus including empty state', () => {
    const { elements } = runTraindexPage();

    elements.searchBox.value = 'Steamini';
    elements.searchBox.dispatchEvent('input');
    assert.equal(elements.trainGrid.children.length, 1, 'search narrows grid to matching species');
    assert.equal(elements.catalogStatus.textContent, 'Showing 1 of 151 train species.');

    elements.searchBox.value = '';
    elements.typeFilter.value = 'NUCLEAR';
    elements.typeFilter.dispatchEvent('change');
    assert.ok(elements.trainGrid.children.length > 0 && elements.trainGrid.children.length < 151,
        'type filter narrows grid');
    assert.equal(
        elements.catalogStatus.textContent,
        `Showing ${elements.trainGrid.children.length} of 151 train species.`
    );

    elements.searchBox.value = 'no-such-locomotive-xyz';
    elements.searchBox.dispatchEvent('input');
    assert.equal(elements.trainGrid.children.length, 0, 'empty match clears card grid');
    assert.equal(elements.catalogStatus.textContent, 'No train species found matching your filter.');
});

test('extractScripts handles whitespace in closing script tags', () => {
    const sample = '<script src="js/constants.js"></script ><script>window.__ok = true;</script \t>';
    const parsed = extractScripts(sample);
    assert.deepEqual(parsed.external, ['js/constants.js']);
    assert.deepEqual(parsed.inline, ['window.__ok = true;']);
});

test('getEvolutionChain normalizes mixed string and numeric species IDs', () => {
    const { sandbox } = runTraindexPage({ includeTrainData: false });
    vm.runInContext(`
        TRAIN_SPECIES = {
            '101': { id: '101', name: 'BabyLoco', types: ['STEAM'], evolution: { evolvesTo: '102', level: 12 } },
            102: { id: 102, name: 'TeenLoco', types: ['STEAM'], evolution: { choices: [{ evolvesTo: '103' }, { evolvesTo: 104 }, { evolvesTo: 'bad' }] } },
            '103': { id: '103', name: 'AdultAlpha', types: ['STEAM'], evolution: null },
            104: { id: 104, name: 'AdultBeta', types: ['STEAM'], evolution: null }
        };
    `, sandbox);

    const fromAdult = vm.runInContext('getEvolutionChain(TRAIN_SPECIES["103"])', sandbox);
    assert.deepEqual(
        Array.from(fromAdult, entry => ({ id: entry.id, name: entry.name, stage: entry.stage })),
        [
            { id: 101, name: 'BabyLoco', stage: 'Baby' },
            { id: 102, name: 'TeenLoco', stage: 'Teen' },
            { id: 103, name: 'AdultAlpha', stage: 'Adult' },
            { id: 104, name: 'AdultBeta', stage: 'Adult' }
        ],
        'traces backward from string-ID adult to string-ID baby and builds full normalized chain'
    );

    const fromNumericAdult = vm.runInContext('getEvolutionChain(TRAIN_SPECIES[104])', sandbox);
    assert.deepEqual(
        Array.from(fromNumericAdult, entry => entry.id),
        [101, 102, 103, 104],
        'traces backward from numeric-ID adult through mixed string/number IDs'
    );

    const card = vm.runInContext(`
        createTrainCard({
            id: '103',
            name: 'AdultAlpha',
            types: undefined,
            baseStats: { hp: 50, attack: 50, defense: 50, speed: 50, special: 50 },
            evolution: null
        })
    `, sandbox);
    assert.match(card.innerHTML, /Evolved form of TeenLoco/, 'formatEvolutionText matches string IDs');
    assert.match(card.innerHTML, /class="train-types"><\/div>/, 'createTrainCard guards missing species.types');
});

test('missing TRAIN_SPECIES shows a fallback status message without throwing', () => {
    const { elements } = runTraindexPage({ includeTrainData: false });
    assert.equal(elements.trainGrid.children.length, 0, 'no cards rendered when data is missing');
    assert.match(elements.catalogStatus.textContent, /Unable to load train catalog data/i,
        '#catalogStatus reports fallback message');
});

console.log('All traindex page tests passed!');
