'use strict';

// File size: large files may only shrink (#1712, stage 0 of #1711).
//
// `src/` doubled between 2026-10-16 and 2026-12-29, and the largest modules
// grew the most, because nothing stopped them. This guard is the brake:
//
//  - A file under `src/` (JS and CSS) has at most LIMIT lines.
//  - A file that was longer when the guard came in has a ceiling of its own in
//    CEILINGS, and may not grow past it.
//  - When such a file has become clearly smaller, the ceiling comes down in the
//    same change. TOLERANCE keeps a few deleted lines from turning the build red.
//
// When it fails
//
//  - "too long": move code out, into a module next to its topic with tests of
//    its own. Do not squeeze lines together or cut comments to fit; the lines
//    are only a stand-in for "this file does too much".
//  - If the code really belongs where it is, raise the ceiling (or add an
//    entry) and write the reason and the issue in a comment next to it, as
//    LINE_BUDGET in `composition-root-wiring.test.js` does.
//  - "ceiling too high": good, the file shrank. Put in the number the message
//    names, or take the entry out.
//
// Not counted: the message catalogues, which grow with every feature; generated
// and vendored files; the two composition roots, which have LINE_BUDGET.
//
// Every line counts, comments and blank ones included. The length of a single
// function is not looked at: that needs a parser, and there is none in the
// dependency set.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SRC_DIR, GENERATED_DIRS } = require('../scripts/source-files.js');

const LIMIT = 1000;
const TOLERANCE = 50;

/** Measured on 2026-12-29 at `cff5b573`. A raised number says why, next to it. */
const CEILINGS = {
  'renderer/styles.css': 19216,
  'application/chat/chat-engine.js': 5284,
  'main/services/fs-service.js': 4616,
  'application/tools/workspace-tool-registry.js': 2754,
  'renderer/components/ChatStream.js': 2730,
  'renderer/components/FileTree.js': 2551,
  'renderer/components/SettingsModal.js': 2480,
  'main/services/storage-service.js': 2092,
  'main/services/sandbox-service.js': 1950,
  'renderer/utils/workspace-page-view.js': 1619,
  'main/services/tool-permission-service.js': 1610,
  'shared/contracts/settings.js': 1602,
  'renderer/components/ToolApprovalCard.js': 1523,
  'shared/contracts/tool-permissions.js': 1500,
  'main/services/tool-policy-store.js': 1377,
  'main/services/update-installer.js': 1312,
  'renderer/file-views/markdown-view.js': 1273,
  'shared/contracts/mcp.js': 1214,
  'renderer/utils/tool-approval-view.js': 1203,
  'main/services/chat-history-store.js': 1172,
  'application/tools/tool-call-planner.js': 1166,
  'main/electron/html-preview-service.js': 1142,
  'renderer/components/McpServerDialogs.js': 1138,
  'renderer/app.js': 1060,
  'renderer/components/UsageReportDialog.js': 1046,
  'renderer/components/ProgramAllowanceDialog.js': 1044,
  'renderer/file-views/pdf-view.js': 1026,
};

const SKIPPED_DIRS = [...GENERATED_DIRS, 'manual', 'shared/i18n/messages'];
const SKIPPED_FILES = new Set([
  'preload/bundle.js',
  'preload/manual-bundle.js',
  'main/composition/create-core.js',
  'main/composition/create-application.js',
]);

/** Lines as an editor counts them: the newline at the end opens no new one. CRLF counts once. */
function countLines(text) {
  if (text === '') return 0;
  const newlines = text.split('\n').length - 1;
  return text.endsWith('\n') ? newlines : newlines + 1;
}

/** Every counted file under src/ with its length, as { 'main/index.js': 123 }. */
function measure() {
  const sizes = {};
  for (const entry of fs.readdirSync(SRC_DIR, { recursive: true })) {
    const file = entry.split(path.sep).join('/');
    if (!/\.(js|css)$/.test(file) || SKIPPED_FILES.has(file)) continue;
    if (SKIPPED_DIRS.some((dir) => file.startsWith(`${dir}/`))) continue;
    sizes[file] = countLines(fs.readFileSync(path.join(SRC_DIR, entry), 'utf8'));
  }
  return sizes;
}

/** Files past their ceiling, or past LIMIT where they have none. */
function findTooLong(sizes, ceilings) {
  return Object.entries(sizes)
    .filter(([file, lines]) => lines > (ceilings[file] ?? LIMIT))
    .map(([file, lines]) => `${file}: ${lines} lines, ${ceilings[file] ?? LIMIT} allowed`);
}

/** Ceilings that a file has left clearly behind, and those whose file is gone. */
function findTooHigh(sizes, ceilings) {
  const findings = [];
  for (const [file, ceiling] of Object.entries(ceilings)) {
    const lines = sizes[file];
    if (lines === undefined) findings.push(`${file}: no such file, take the entry out`);
    else if (ceiling - lines > TOLERANCE) {
      findings.push(`${file}: ${lines} lines, ceiling ${ceiling} — ${lines > LIMIT ? `lower it to ${lines}` : 'take the entry out'}`);
    }
  }
  return findings;
}

const sizes = measure();

test('no file under src/ outgrows its limit (#1712)', () => {
  const findings = findTooLong(sizes, CEILINGS);
  assert.deepEqual(
    findings,
    [],
    `Too long:\n${findings.map((line) => `  ${line}`).join('\n')}\n`
      + 'Move code out into a module of its own, or raise the ceiling in test/file-size.test.js with a reason next to it.',
  );
});

test('the ceilings follow the files down (#1712)', () => {
  const findings = findTooHigh(sizes, CEILINGS);
  assert.deepEqual(
    findings,
    [],
    `These files shrank — adjust CEILINGS in test/file-size.test.js:\n${findings.map((line) => `  ${line}`).join('\n')}`,
  );
});

// ---------------------------------------------------------------------------
// The guard itself
// ---------------------------------------------------------------------------

test('the guard catches a file that is too long', () => {
  assert.deepEqual(findTooLong({ 'new.js': LIMIT }, {}), []);
  assert.deepEqual(findTooLong({ 'new.js': LIMIT + 1 }, {}), ['new.js: 1001 lines, 1000 allowed']);
  assert.deepEqual(findTooLong({ 'big.js': 2000 }, { 'big.js': 2000 }), []);
  assert.deepEqual(findTooLong({ 'big.js': 2001 }, { 'big.js': 2000 }), ['big.js: 2001 lines, 2000 allowed']);
});

test('the guard asks for a lower ceiling only once a file is clearly smaller', () => {
  const ceilings = { 'big.js': 2000 };
  assert.deepEqual(findTooHigh({ 'big.js': 2000 - TOLERANCE }, ceilings), []);
  assert.deepEqual(findTooHigh({ 'big.js': 1949 }, ceilings), ['big.js: 1949 lines, ceiling 2000 — lower it to 1949']);
  assert.deepEqual(findTooHigh({ 'big.js': 900 }, ceilings), ['big.js: 900 lines, ceiling 2000 — take the entry out']);
  assert.deepEqual(findTooHigh({}, ceilings), ['big.js: no such file, take the entry out']);
});

test('lines are counted the same with LF and CRLF', () => {
  assert.equal(countLines(''), 0);
  assert.equal(countLines('a'), 1);
  assert.equal(countLines('a\nb\n'), 2);
  assert.equal(countLines('a\r\nb\r\n'), 2);
  assert.equal(countLines('a\n\nb'), 3);
});

test('the scan sees scripts and styles, and leaves out what is exempt', () => {
  // A scan that found nothing would be green for the wrong reason.
  assert.ok(sizes['application/chat/chat-engine.js'] > 0);
  assert.ok(sizes['renderer/styles.css'] > 0);
  const exempt = Object.keys(sizes).filter((file) => /^(renderer\/(vendor|generated)|shared\/i18n\/messages|manual)\//.test(file));
  assert.deepEqual(exempt, []);
});
