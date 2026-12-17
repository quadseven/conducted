// Verifies documentation hygiene without external dependencies:
// 1. Required canonical Markdown files exist.
// 2. Repo root exposes only allowlisted canonical Markdown files.
// 3. Canonical docs contain no broken local relative file/path references.
// 4. Negative self-checks prove the path checker and root/budget guards catch failures.
// 5. Tracked Markdown file count and total line count stay within budget.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

const REQUIRED_CANONICAL_DOCS = [
    'README.md',
    'AGENTS.md',
    'CLAUDE.md',
    'specs/DESIGN.md',
    'copper/AUDIO_ASSET_MAP.md',
    'STORY.md',
    'WORLDBUILDING.md',
    'TRAIN_NAMES.md',
    'ART_DIRECTION_SPECS.md',
    'AUDIO_SPECIFICATIONS.md'
];

const ALLOWED_ROOT_MD = new Set([
    'AGENTS.md',
    'ART_DIRECTION_SPECS.md',
    'AUDIO_SPECIFICATIONS.md',
    'CLAUDE.md',
    'README.md',
    'STORY.md',
    'TRAIN_NAMES.md',
    'WORLDBUILDING.md'
]);

const SKIP_DIRS = new Set([
    '.git',
    'node_modules',
    '.playwright-mcp',
    '.agents',
    '_leak-scanner'
]);

// Budget ratchet set tightly above post-cleanup counts (11 files, ~5358 lines).
const MAX_MD_FILES = 12;
const MAX_MD_LINES = 5600;

const REPO_PREFIXES = [
    'copper/',
    'js/',
    'specs/',
    'tools/',
    'tests/',
    'DOCS/',
    'agents/',
    '.claude/',
    '.github/workflows/'
];

const LOCAL_FILE_EXT_RE = /\.(?:md|js|html|css|json|yml|py)$/i;
const EXTERNAL_DOC_TOKENS = new Set([
    'FLEET.md',
    '.github/scripts/check_private_leaks.py'
]);

function walkMarkdownFiles(dir) {
    const found = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (SKIP_DIRS.has(entry.name)) continue;
            found.push(...walkMarkdownFiles(path.join(dir, entry.name)));
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
            const rel = path.relative(ROOT, path.join(dir, entry.name)).split(path.sep).join('/');
            found.push(rel);
        }
    }
    return found.sort();
}

function stripFencedCodeBlocks(markdown) {
    const out = [];
    let inFence = false;
    for (const line of markdown.split(/\r?\n/)) {
        const trimmed = line.trimStart();
        if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
            inFence = !inFence;
            continue;
        }
        if (!inFence) out.push(line);
    }
    return out.join('\n');
}

function normalizeLocalTarget(raw) {
    const stripped = raw.trim().replace(/^<|>$/g, '');
    const noFragment = stripped.split('#')[0].split('?')[0].trim();
    return noFragment;
}

function isExternalOrIgnoredTarget(target) {
    if (!target) return true;
    if (target.startsWith('#') || target.startsWith('/') || target.startsWith('../')) return true;
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return true;
    if (target.includes('*') || target.includes('<') || target.includes('{')) return true;
    if (EXTERNAL_DOC_TOKENS.has(target)) return true;
    return false;
}

function looksLikeLocalRepoPath(token, docRelPath) {
    if (isExternalOrIgnoredTarget(token) || /\s/.test(token)) return false;
    if (REPO_PREFIXES.some(prefix => token.startsWith(prefix))) return true;
    if (docRelPath.startsWith('copper/') && token.startsWith('src/')) return true;
    if (!token.includes('/') && LOCAL_FILE_EXT_RE.test(token)) {
        // Basename-only workflow filenames in prose live under .github/workflows/.
        if (token.endsWith('.yml')) return false;
        return true;
    }
    return false;
}

function extractLocalPathRefs(markdown, docRelPath) {
    const prose = stripFencedCodeBlocks(markdown);
    const refs = new Set();

    for (const match of prose.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
        const target = normalizeLocalTarget(match[1]);
        if (!isExternalOrIgnoredTarget(target)) refs.add(target);
    }

    for (const match of prose.matchAll(/`([^`\n]+)`/g)) {
        const token = normalizeLocalTarget(match[1]);
        if (looksLikeLocalRepoPath(token, docRelPath)) refs.add(token);
    }

    return [...refs].sort();
}

function findBrokenLocalRefs(markdown, docRelPath, rootDir) {
    const docDir = path.dirname(path.join(rootDir, docRelPath));
    const broken = [];
    for (const ref of extractLocalPathRefs(markdown, docRelPath)) {
        const fromDoc = path.resolve(docDir, ref);
        const fromRoot = path.resolve(rootDir, ref);
        if (!fs.existsSync(fromDoc) && !fs.existsSync(fromRoot)) {
            broken.push(ref);
        }
    }
    return broken;
}

function findUnexpectedRootMarkdown(mdFiles) {
    return mdFiles.filter(rel => !rel.includes('/') && !ALLOWED_ROOT_MD.has(rel));
}

function countLines(relPath) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    if (content.length === 0) return 0;
    return content.split(/\r?\n/).length - (content.endsWith('\n') ? 1 : 0);
}

// 1. Negative self-checks: prove the detectors catch missing local paths and unbudgeted root reports.
const syntheticDoc = [
    'See [missing guide](docs/does-not-exist.md) and `copper/src/missing-module.js`.',
    'Valid external link: [repo](https://example.com/path) and anchor [top](#top).'
].join('\n');
assert.deepEqual(
    findBrokenLocalRefs(syntheticDoc, 'README.md', ROOT),
    ['copper/src/missing-module.js', 'docs/does-not-exist.md'],
    'broken-path detector must report missing Markdown links and backticked repo paths'
);
assert.deepEqual(
    findUnexpectedRootMarkdown(['README.md', 'UNBUDGETED-REPORT.md']),
    ['UNBUDGETED-REPORT.md'],
    'root allowlist check must reject unbudgeted root Markdown reports'
);

// 2. Required canonical Markdown files must exist.
const missingCanonical = REQUIRED_CANONICAL_DOCS.filter(
    rel => !fs.existsSync(path.join(ROOT, rel))
);
assert.deepEqual(
    missingCanonical,
    [],
    `Missing required canonical Markdown files: ${missingCanonical.join(', ')}`
);

// 3. Canonical docs must not contain broken local relative file/path references.
const brokenByDoc = [];
for (const docRelPath of REQUIRED_CANONICAL_DOCS) {
    let content = fs.readFileSync(path.join(ROOT, docRelPath), 'utf8');
    if (docRelPath === 'AGENTS.md') {
        const endFleetMarker = '<!-- END fleet-rules -->';
        const markerIdx = content.indexOf(endFleetMarker);
        if (markerIdx !== -1) {
            content = content.slice(markerIdx + endFleetMarker.length);
        }
    }
    const broken = findBrokenLocalRefs(content, docRelPath, ROOT);
    for (const ref of broken) brokenByDoc.push(`${docRelPath} -> ${ref}`);
}
assert.deepEqual(
    brokenByDoc,
    [],
    `Broken local path references in canonical docs: ${brokenByDoc.join(', ')}`
);

// 4. Root Markdown allowlist and repository-wide Markdown budget ratchet.
const mdFiles = walkMarkdownFiles(ROOT);
const unexpectedRoot = findUnexpectedRootMarkdown(mdFiles);
assert.deepEqual(
    unexpectedRoot,
    [],
    `Unbudgeted root Markdown files exposed to GitHub Pages: ${unexpectedRoot.join(', ')}`
);

assert.ok(
    mdFiles.length <= MAX_MD_FILES,
    `Markdown file count (${mdFiles.length}) exceeds budget (${MAX_MD_FILES}): ${mdFiles.join(', ')}`
);

const totalLines = mdFiles.reduce((sum, rel) => sum + countLines(rel), 0);
assert.ok(
    totalLines <= MAX_MD_LINES,
    `Total Markdown line count (${totalLines}) exceeds budget (${MAX_MD_LINES})`
);

console.log(
    `Doc hygiene tests passed (${mdFiles.length}/${MAX_MD_FILES} md files, ${totalLines}/${MAX_MD_LINES} lines, 0 broken refs)`
);
