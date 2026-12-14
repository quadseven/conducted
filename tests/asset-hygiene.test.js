// Verifies repository asset and git-tracking hygiene without external dependencies:
// 1. HTML comment stripping uses an indexOf-based fixed-point loop.
// 2. No tracked files in Git match .gitignore rules (outside deferred .playwright-mcp/).
// 3. No dead tileset declarations remain in js/world-maps.js.
// 4. Every assets/ path referenced by runtime code exists on disk, and no
//    unreferenced images exist under active asset directories.
// Note: Full binary pruning of unused PNGs under assets/out/, legacy unused
// assets/ subdirectories, and tracked .playwright-mcp/*.png is deferred to a
// follow-up PR so this code/test PR carries no deleted binary diffs.
'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const IMAGE_EXTENSIONS = new Set([
    '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp', '.avif'
]);

// Legacy unused binary directories whose deletion is deferred to a follow-up PR.
const DEFERRED_PRUNE_PREFIXES = [
    'assets/art-direction/',
    'assets/out/',
    'assets/sprites/characters/',
    'assets/sprites/npcs/',
    'assets/sprites/player/',
    'assets/sprites/recycling-bin/',
    'assets/sprites/trainers/',
    'assets/sprites/trains/',
    'assets/tiles/'
];

function walkFiles(dir, predicate) {
    const results = [];
    if (!fs.existsSync(dir)) return results;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...walkFiles(full, predicate));
        } else if (entry.isFile() && (!predicate || predicate(full))) {
            results.push(full);
        }
    }
    return results;
}

function toPosixRel(absPath) {
    return path.relative(ROOT, absPath).split(path.sep).join('/');
}

function stripHtmlComments(source) {
    let current = source;
    while (true) {
        const start = current.indexOf('<!--');
        if (start === -1) return current;
        const end = current.indexOf('-->', start + 4);
        if (end === -1) {
            current = current.slice(0, start) + current.slice(start + 4);
            continue;
        }
        current = current.slice(0, start) + current.slice(end + 3);
    }
}

function stripComments(source, ext) {
    if (ext === '.html') {
        return stripHtmlComments(source);
    }
    if (ext === '.css') {
        return source.replace(/\/\*[\s\S]*?\*\//g, '');
    }
    // Strip block comments and line comments outside string literals in JS.
    return source.replace(
        /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
        (match) => (match.startsWith('//') || match.startsWith('/*') ? '' : match)
    );
}

function collectStaticAssetRefs() {
    const runtimeFiles = [];
    for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
        if (entry.isFile() && (entry.name.endsWith('.html') || entry.name.endsWith('.css'))) {
            runtimeFiles.push(path.join(ROOT, entry.name));
        }
    }
    const copperIndex = path.join(ROOT, 'copper', 'index.html');
    if (fs.existsSync(copperIndex)) runtimeFiles.push(copperIndex);

    runtimeFiles.push(...walkFiles(path.join(ROOT, 'copper', 'src'), f => f.endsWith('.js')));
    runtimeFiles.push(...walkFiles(path.join(ROOT, 'js'), f => f.endsWith('.js')));

    const refs = new Set();
    const quotedAssetPattern = /(['"`])(assets\/[^'"`\s?#$]+)\1/g;
    const cssUrlPattern = /url\(\s*['"]?(assets\/[^'")\s?#]+)['"]?\s*\)/g;

    for (const file of runtimeFiles) {
        const ext = path.extname(file).toLowerCase();
        const cleaned = stripComments(fs.readFileSync(file, 'utf8'), ext);
        for (const match of cleaned.matchAll(quotedAssetPattern)) {
            refs.add(match[2]);
        }
        if (ext === '.css' || ext === '.html') {
            for (const match of cleaned.matchAll(cssUrlPattern)) {
                refs.add(match[1]);
            }
        }
    }
    return refs;
}

function collectPreloadedAssets() {
    const loaded = new Set();
    class StubImage {
        set src(value) {
            this._src = value;
            if (typeof value === 'string' && value.startsWith('assets/')) {
                loaded.add(value);
            }
        }
        get src() {
            return this._src;
        }
    }

    const context = {
        console: { log() {}, warn() {}, error() {} },
        Image: StubImage,
        module: undefined
    };
    vm.createContext(context);
    for (const file of ['js/constants.js', 'js/game.js']) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
    }
    const Game = vm.runInContext('Game', context);
    const stubGame = { images: {} };
    Game.prototype.preloadAssets.call(stubGame);
    return loaded;
}

// 0. Verify HTML comment stripping leaves no residual comment markers.
assert.equal(
    stripComments('<div><!-- <img src="assets/unused.png"> --><img src="assets/active.png"></div>', '.html'),
    '<div><img src="assets/active.png"></div>'
);
// Two-pass fixed-point reduction: pass 1 strips the inner `<!-- -->`, joining `<!` with
// `-- <img ...> -->` into `<!-- <img ...> -->`, and pass 2 strips that outer comment to `''`.
assert.equal(
    stripComments('<!<!-- -->-- <img src="assets/unused.png"> -->', '.html'),
    ''
);
assert.equal(
    stripComments('<div><!-- broken <img src="assets/active.png">', '.html'),
    '<div> broken <img src="assets/active.png">'
);

// 1. No tracked files in Git should match .gitignore rules outside deferred .playwright-mcp/.
//    (Untracking .playwright-mcp/*.png is deferred to a follow-up binary-cleanup PR.)
const trackedIgnored = execFileSync(
    'git',
    ['ls-files', '-i', '-c', '--exclude-standard'],
    { cwd: ROOT, encoding: 'utf8' }
)
    .trim()
    .split('\n')
    .filter(Boolean)
    .filter(rel => !rel.startsWith('.playwright-mcp/'));

assert.deepEqual(
    trackedIgnored,
    [],
    `Tracked files match .gitignore rules: ${trackedIgnored.join(', ')}`
);

// 2. No dead tileset property declarations should remain in js/world-maps.js
//    (installWorldArtDirection() deletes map.tileset on load).
const worldMapsCleaned = stripComments(
    fs.readFileSync(path.join(ROOT, 'js', 'world-maps.js'), 'utf8'),
    '.js'
);
assert.equal(
    /\btileset\s*:/m.test(worldMapsCleaned),
    false,
    'js/world-maps.js must not declare dead tileset properties'
);

// 3. Collect all runtime-referenced assets/ paths (static + preloadAssets).
const referencedAssets = new Set([
    ...collectStaticAssetRefs(),
    ...collectPreloadedAssets()
]);

assert.ok(
    referencedAssets.size > 0,
    'Expected runtime code to reference at least one asset under assets/'
);

// 4. Every assets/ path referenced by runtime code must exist on disk.
const missingAssets = [...referencedAssets]
    .filter(rel => !fs.existsSync(path.join(ROOT, rel)))
    .sort();

assert.deepEqual(
    missingAssets,
    [],
    `Runtime code references missing assets: ${missingAssets.join(', ')}`
);

// 5. No unreferenced image files should exist under active assets/ directories.
//    (Full pruning of assets/out/ and other legacy unused binary directories is deferred.)
const activeDiskImages = walkFiles(
    path.join(ROOT, 'assets'),
    f => IMAGE_EXTENSIONS.has(path.extname(f).toLowerCase())
)
    .map(toPosixRel)
    .filter(rel => !DEFERRED_PRUNE_PREFIXES.some(prefix => rel.startsWith(prefix)))
    .sort();

const unreferencedImages = activeDiskImages.filter(rel => !referencedAssets.has(rel));

assert.deepEqual(
    unreferencedImages,
    [],
    `Unreferenced image files in active assets/ paths: ${unreferencedImages.join(', ')}`
);

console.log(
    `Asset hygiene tests passed (${activeDiskImages.length} active assets verified, 0 non-deferred ignored tracked files)`
);
