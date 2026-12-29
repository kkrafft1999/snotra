// The default mode per workspace in the renderer (#413): the tag on the option
// that is the default — every pick in the menu writes it since #1337, so there
// is no checkbox any more. The control in the header of Settings › Security
// (#448) moved to the workspace page with #1583. Main is faked; what it
// decides is tested in tool-permission-handlers.test.js and
// chat-session-settings.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupRendererDom, importRenderer } = require('./helpers/dom.js');

const ROOT = '/Users/me/Projects/snotra';

function baseState(patch = {}) {
  return {
    mode: 'smart',
    workspaceRoot: ROOT,
    workspaceMode: 'smart',
    platformCapabilities: { secureStorage: true },
    executionIsolation: { unisolated: false, tools: [], reason: '', pending: false },
    ...patch,
  };
}

/** Stand-in for initToolPermissionState: main's answers are scripted. */
function fakePermissions(initial, { answer = async () => ({ ok: true }) } = {}) {
  let state = initial;
  const listeners = new Set();
  const calls = [];
  return {
    calls,
    get: () => state,
    mode: () => state?.mode || 'smart',
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    push(next) {
      state = next;
      for (const fn of listeners) fn(state);
    },
    async setMode(mode) {
      // Main writes the pick as the folder's default as well (#1337).
      this.push({ ...state, mode, workspaceMode: state?.workspaceRoot ? mode : state?.workspaceMode });
      return { ok: true };
    },
    async setWorkspaceMode(mode) {
      calls.push(mode);
      const result = await answer(mode);
      if (result?.ok) this.push({ ...state, workspaceMode: mode });
      return result;
    },
  };
}

async function withLocale(locale, fn) {
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  try {
    await fn();
  } finally {
    setLocale('en', { force: true });
  }
}

test('view: no tag without a workspace', async () => {
  const { describeWorkspaceDefault } = await importRenderer('utils', 'tool-approval-view.js');
  assert.equal(describeWorkspaceDefault(null).tagMode, null);
  const none = describeWorkspaceDefault(baseState({ workspaceRoot: null, mode: 'auto' }));
  assert.equal(none.tagMode, null);
  assert.equal(none.tag, '');
  assert.equal(none.isDefault, false);
});

test('view: the tag names the folder\'s default, "Smart" included', async () => {
  const { describeWorkspaceDefault } = await importRenderer('utils', 'tool-approval-view.js');
  const fresh = describeWorkspaceDefault(baseState());
  assert.equal(fresh.folder, 'snotra');
  assert.equal(fresh.tagMode, 'smart');
  assert.equal(fresh.tag, 'Default in snotra');
  assert.equal(fresh.isDefault, true);

  const auto = describeWorkspaceDefault(baseState({ mode: 'auto', workspaceMode: 'auto' }));
  assert.equal(auto.tagMode, 'auto');
  assert.equal(auto.isDefault, true);

  // A chat from the history with a mode of its own: the tag stays where new chats start.
  const differs = describeWorkspaceDefault(baseState({ mode: 'smart', workspaceMode: 'ask-all' }));
  assert.equal(differs.tagMode, 'ask-all');
  assert.equal(differs.isDefault, false);
});

test('view: the folder name comes from either kind of path', async () => {
  const { workspaceFolderName } = await importRenderer('utils', 'tool-approval-view.js');
  assert.equal(workspaceFolderName('/Users/me/snotra'), 'snotra');
  assert.equal(workspaceFolderName('/Users/me/snotra/'), 'snotra');
  assert.equal(workspaceFolderName('C:\\work\\Projekt'), 'Projekt');
  assert.equal(workspaceFolderName(''), '');
  assert.equal(workspaceFolderName(null), '');
});

test('menu: a pick moves the tag and says it holds for new chats in the folder', async () => {
  const dom = setupRendererDom();
  try {
    const { initToolModePicker } = await importRenderer('components', 'ToolModePicker.js');
    const permissions = fakePermissions(baseState());
    initToolModePicker({ toolPermissions: permissions });
    const doc = dom.document;
    const tagOn = () => [...doc.querySelectorAll('.chat-tool-mode-default-tag')]
      .map((tag) => tag.closest('.chat-tool-mode-option').dataset.mode);

    assert.equal(doc.getElementById('chat-tool-mode-footer'), null, 'no checkbox any more');
    doc.getElementById('btn-chat-tool-mode').click();
    assert.deepEqual(tagOn(), ['smart']);

    doc.querySelector('.chat-tool-mode-option[data-mode="ask-all"]').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(doc.getElementById('chat-tool-mode-status').textContent, 'Permission mode: Always ask, also for new chats in snotra');
    assert.equal(doc.getElementById('btn-chat-tool-mode').title, 'Tool permissions: Always ask, the default in snotra. Click to switch.');
    doc.getElementById('btn-chat-tool-mode').click();
    assert.deepEqual(tagOn(), ['ask-all']);
    assert.equal(doc.querySelector('.chat-tool-mode-default-tag').textContent, 'Default in snotra');
  } finally {
    dom.cleanup();
  }
});

test('pill: without isolation it shows the mode alone; tooltip, accessible name and menu keep the words', async () => {
  const dom = setupRendererDom();
  try {
    const { initToolModePicker } = await importRenderer('components', 'ToolModePicker.js');
    const permissions = fakePermissions(baseState({
      mode: 'auto',
      workspaceMode: 'auto',
      executionIsolation: { unisolated: true, tools: ['shell_execute'], reason: 'workspace', pending: false },
    }));
    initToolModePicker({ toolPermissions: permissions });
    const doc = dom.document;
    const btn = doc.getElementById('btn-chat-tool-mode');
    const warning = 'No sandbox for shell_execute in this workspace, and every run happens without asking.';

    assert.equal(doc.getElementById('chat-tool-mode-label').textContent, 'Auto');
    // Amber and the struck-through shield hang on this attribute (styles.css).
    assert.equal(doc.getElementById('chat-tool-mode-wrap').dataset.unisolated, 'true');
    assert.equal(btn.title, `Tool permissions: Auto. ${warning} Click to switch.`);
    assert.equal(btn.getAttribute('aria-label'), `Permission mode Auto, warning: ${warning} Switch mode`);
    assert.equal(doc.getElementById('chat-tool-mode-notice').hidden, false);
    assert.equal(doc.getElementById('chat-tool-mode-notice-heading').textContent, 'Not isolated');
    assert.equal(doc.getElementById('chat-tool-mode-notice-text').textContent, warning);
  } finally {
    dom.cleanup();
  }
});

test('menu: without a folder the status names no folder, and German reads the same', async () => {
  const dom = setupRendererDom();
  try {
    const { initToolModePicker } = await importRenderer('components', 'ToolModePicker.js');
    const permissions = fakePermissions(baseState({ workspaceRoot: null, workspaceMode: null }));
    initToolModePicker({ toolPermissions: permissions });
    const doc = dom.document;
    doc.getElementById('btn-chat-tool-mode').click();
    assert.equal(doc.querySelector('.chat-tool-mode-default-tag'), null);
    doc.querySelector('.chat-tool-mode-option[data-mode="ask-all"]').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(doc.getElementById('chat-tool-mode-status').textContent, 'Permission mode: Always ask');

    await withLocale('de', async () => {
      permissions.push(baseState({ mode: 'ask-all' }));
      doc.querySelector('.chat-tool-mode-option[data-mode="smart"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(doc.getElementById('chat-tool-mode-status').textContent, 'Berechtigungsmodus: Intelligent, auch für neue Chats in snotra');
      doc.getElementById('btn-chat-tool-mode').click();
      assert.equal(doc.querySelector('.chat-tool-mode-default-tag').textContent, 'Standard in snotra');
    });
  } finally {
    dom.cleanup();
  }
});
