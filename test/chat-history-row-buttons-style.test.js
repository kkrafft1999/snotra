// The three buttons of a history row behave as one set (#1516).
//
// *Keep*, *Archive* and *Delete* sit next to each other on a chat row. They
// come up together when the pointer enters the row, and each of them paints
// the same round patch the icon buttons in the title bar do. Both properties
// live in CSS alone, so they are checked against the stylesheet: a DOM test
// under happy-dom computes no cascade, and the Electron smoke test would only
// notice the difference by eye.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const BUTTONS = ['keep', 'archive', 'delete'];

/** The declarations of the one rule whose selector is exactly `selector`. */
function ruleBody(selector) {
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const names = selectors.split(',').map((s) => s.trim().replace(/\s+/g, ' '));
    if (names.length === 1 && names[0] === selector) return body;
  }
  return null;
}

/** Every selector of the rule set that carries `declaration`. */
function selectorsDeclaring(declaration) {
  const found = [];
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!body.split(';').some((d) => d.trim() === declaration)) continue;
    for (const name of selectors.split(',')) found.push(name.trim().replace(/\s+/g, ' '));
  }
  return found;
}

test('all three row buttons are hidden until the pointer is on the row', () => {
  for (const name of BUTTONS) {
    const body = ruleBody(`.chat-history-row-${name}`);
    assert.ok(body, `.chat-history-row-${name} has a rule of its own`);
    assert.match(body, /\bopacity:\s*0;/, `.chat-history-row-${name} starts hidden`);
    assert.match(body, /transition:[^;]*\bopacity\b/, `.chat-history-row-${name} fades`);
  }

  const shown = selectorsDeclaring('opacity: 1');
  for (const name of BUTTONS) {
    assert.ok(shown.includes(`.chat-history-row:hover .chat-history-row-${name}`),
      `.chat-history-row-${name} shows on hover`);
    assert.ok(shown.includes(`.chat-history-row:focus-within .chat-history-row-${name}`),
      `.chat-history-row-${name} shows on focus`);
  }
});

test('a kept chat keeps its bookmark in sight', () => {
  assert.ok(selectorsDeclaring('opacity: 1').includes(".chat-history-row-keep[aria-pressed='true']"),
    'the filled bookmark stays visible at rest');
});

test('the round patch stands out from the hovered row', () => {
  // --bg-hover is what the row itself turns into on hover, so a button using
  // it would paint nothing visible exactly when the pointer is there.
  for (const name of BUTTONS) {
    for (const [state, token] of [['hover', 'hover'], ['active', 'active']]) {
      const body = ruleBody(`.chat-history-row-${name}:${state}`);
      assert.ok(body, `.chat-history-row-${name}:${state} has a rule`);
      assert.match(body, new RegExp(`background:\\s*var\\(--icon-btn-overlay-${token}\\);`),
        `.chat-history-row-${name}:${state} uses the translucent patch`);
    }
  }
});

test('the title bar paints its icon buttons with the same patch', () => {
  for (const [state, token] of [['hover', 'hover'], ['active', 'active']]) {
    const painted = selectorsDeclaring(`background: var(--icon-btn-overlay-${token})`);
    assert.ok(painted.includes(`#btn-toggle-chat-history:${state}`),
      `the title bar's own icon buttons use --icon-btn-overlay-${token}`);
  }
});
