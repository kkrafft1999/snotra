// Without encrypted storage (#419) "Auto" cannot be stored: the mode pill
// shows it, says why, and does not offer it — unless it is the mode
// already set, so that it can be left. "Always ask" stays available.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupRendererDom, importRenderer } = require('./helpers/dom.js');

function permissions(state) {
  return {
    get: () => state,
    mode: () => state.mode,
    subscribe() {
      return () => {};
    },
    async refresh() {
      return state;
    },
    async setMode() {
      return { ok: true };
    },
    async setWorkspaceMode() {
      return { ok: true };
    },
  };
}

function stateWith(patch) {
  return {
    mode: 'smart',
    workspaceRoot: '/work/projekt',
    workspaceMode: 'smart',
    platformCapabilities: { secureStorage: false },
    integrity: 'unsigned',
    globalRules: [],
    workspaceRules: [],
    sensitivePathPatterns: [],
    executionIsolation: { unisolated: false, tools: [], reason: '', pending: false },
    ...patch,
  };
}

test('view: "Auto" is unavailable without encrypted storage, unless it is the mode already set', async () => {
  const { toolModeOptions } = await importRenderer('utils', 'tool-approval-view.js');
  const blocked = toolModeOptions(stateWith({}));
  assert.deepEqual(blocked.map((o) => [o.value, o.unavailable]), [['smart', false], ['ask-all', false], ['auto', true]]);
  assert.equal(blocked[2].description, 'Not available: this system offers no encrypted storage.');
  assert.equal(toolModeOptions(stateWith({ mode: 'auto' }))[2].unavailable, false);
  assert.equal(toolModeOptions(stateWith({ platformCapabilities: { secureStorage: true } }))[2].unavailable, false);
  assert.equal(toolModeOptions()[2].unavailable, false, 'without a state nothing is marked');
});

test('mode pill: "Auto" is shown but disabled, and the arrow keys pass over it', async () => {
  const dom = setupRendererDom();
  try {
    const { initToolModePicker } = await importRenderer('components', 'ToolModePicker.js');
    initToolModePicker({ toolPermissions: permissions(stateWith({ mode: 'ask-all' })) });
    const doc = dom.document;
    doc.getElementById('btn-chat-tool-mode').click();
    const auto = doc.querySelector('.chat-tool-mode-option[data-mode="auto"]');
    assert.equal(auto.disabled, true);
    assert.equal(auto.getAttribute('aria-disabled'), 'true');
    assert.match(auto.textContent, /Not available: this system offers no encrypted storage\./);
    assert.equal(doc.querySelector('.chat-tool-mode-option[data-mode="ask-all"]').disabled, false);

    const menu = doc.getElementById('chat-tool-mode-menu');
    assert.equal(doc.activeElement?.dataset.mode, 'ask-all');
    menu.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    assert.equal(doc.activeElement?.dataset.mode, 'smart', 'from "Always ask" down wraps past "Auto"');
  } finally {
    dom.cleanup();
  }
});
