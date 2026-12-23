// Settings › All workspaces › Overview on the real markup (#1583): what can
// be switched per workspace, sorted by the kinds of the workspace page
// (#1681), against the base kit and every workspace, each cell switchable, the column header leading to the
// workspace's page. Main is faked — preferences, catalogues and the security
// overview held in memory that every change updates; what main decides is
// tested in workspace-scope-handlers.test.js and tool-security-handlers.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush, focusFixup } = require('./helpers/dom.js');

const OPEN = '/Users/u/garden-planner';
const OTHER = '/Users/u/invoice-tool';
const GONE = '/Users/u/old-project';
const clone = (value) => JSON.parse(JSON.stringify(value));
const settle = async () => { for (let i = 0; i < 8; i += 1) await flush(); };

function sources() {
  return {
    prefs: {
      disabledTools: [],
      activeSkills: ['release-notes'],
      workspaceScopes: {
        [OPEN]: { tools: { on: [], off: ['find_files'] } },
        [OTHER]: { mcpServers: { on: ['gitlab'], off: [] } },
      },
    },
    config: {
      tools: [
        { name: 'find_files', group: 'read' },
        { name: 'read_file', group: 'read' },
        { name: 'edit_file', group: 'write' },
        { name: 'read_chats', group: 'other', otherWorkspaces: true },
      ],
    },
    catalog: { servers: [{ id: 'gitlab', label: 'GitLab', enabled: false, transport: 'stdio', command: 'glab', args: [], env: [] }] },
    skills: { skills: [{ name: 'release-notes', status: 'active', source: 'user-snotra' }, { name: 'folder-only', status: 'available', source: 'workspace-agents' }] },
    overview: {
      homeDir: '/Users/u',
      global: { hosts: ['pypi.org'] },
      workspaces: [
        { root: OPEN, open: true, missing: false, hosts: ['huggingface.co'] },
        { root: OTHER, open: false, missing: false, hosts: [] },
        { root: GONE, open: false, missing: true, hosts: [] },
      ],
    },
  };
}

async function mount({ data = sources(), answers = {} } = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { initWorkspacesOverview } = await importRenderer('components', 'WorkspacesOverview.js');
  const contracts = (await importRenderer('generated', 'contracts.js')).default;
  dom.document.getElementById('panel-settings-workspaces').hidden = false;
  const state = clone(data);
  const sent = [];
  const opened = [];
  const answer = (kind) => (answers[kind] || []).shift() || { ok: true };
  const api = {
    getUIPrefs: async () => clone(state.prefs),
    getChatConfiguration: async () => clone(state.config),
    getMcpCatalog: async () => clone(state.catalog),
    getSkillCatalog: async () => clone(state.skills),
    getSandboxOverview: async () => clone(state.overview),
    async setWorkspaceScope(request) {
      sent.push(['scope', request]);
      const result = answer('scope');
      if (result.ok) state.prefs.workspaceScopes = contracts.applyWorkspaceScope(state.prefs.workspaceScopes, request.root, request.kind, request.names, request.scope);
      return result;
    },
    async setUIPrefs(patch) {
      sent.push(['prefs', patch]);
      Object.assign(state.prefs, patch);
      if (patch.activeSkills) {
        for (const skill of state.skills.skills) {
          if (skill.source !== 'workspace-agents') skill.status = patch.activeSkills.includes(skill.name) ? 'active' : 'available';
        }
      }
      return clone(state.prefs);
    },
    async saveMcpServer(payload) {
      sent.push(['mcp', payload]);
      state.catalog.servers[0].enabled = payload.enabled;
      return { ok: true };
    },
    async addSandboxHosts(payload) {
      sent.push(['add-host', payload]);
      const result = answer('hosts');
      if (!result.ok) return result;
      if (payload.scope === 'global') state.overview.global.hosts.push(...payload.hosts);
      else state.overview.workspaces.find((ws) => ws.root === payload.root).hosts.push(...payload.hosts);
      return result;
    },
    async removeWorkspaceToolHost(host, root) {
      sent.push(['remove-host', host, root]);
      const ws = state.overview.workspaces.find((entry) => entry.root === root);
      ws.hosts = ws.hosts.filter((entry) => entry !== host);
      return { ok: true };
    },
    async removeGlobalToolHost(host) {
      sent.push(['remove-global-host', host]);
      state.overview.global.hosts = state.overview.global.hosts.filter((entry) => entry !== host);
      return { ok: true };
    },
    async resetWorkspaceSandbox(root) {
      sent.push(['forget', root]);
      const result = answer('forget');
      if (result.ok) state.overview.workspaces = state.overview.workspaces.filter((ws) => ws.root !== root);
      return result;
    },
  };
  const overview = initWorkspacesOverview({ api, openWorkspace: (root) => opened.push(root) });
  await overview.open();
  await settle();
  const doc = dom.document;
  const host = doc.getElementById('settings-workspaces-overview');
  const cell = (row, column) => host.querySelector(`[data-cell="${CSS.escape(`${row}|${column}`)}"]`);
  const textOf = (row, column) => {
    const tr = [...host.querySelectorAll('tr.wso-row')].find((node) => node.querySelector('.wso-row__name')?.id === `wso-row-${row.replace(/[^A-Za-z0-9_-]/g, (c) => `_${c.charCodeAt(0).toString(16)}`)}`);
    const columns = ['base', OPEN, OTHER, GONE].slice(0, tr.cells.length - 1);
    return tr.cells[columns.indexOf(column) + 1].textContent;
  };
  const CSS = dom.window.CSS;
  return { dom, doc, host, sent, opened, overview, cell, textOf, state };
}

test('the base kit and every workspace as columns; the kinds of the workspace page as rows, in its order (#1681)', async (t) => {
  const page = await mount();
  t.after(page.dom.cleanup);
  const heads = [...page.host.querySelectorAll('thead th')].map((th) => th.textContent);
  assert.deepEqual(heads.slice(1), ['Base kitEverywhere', 'garden-planneropen now', 'invoice-tool', 'old-projectfolder goneRemove settings']);
  assert.deepEqual([...page.host.querySelectorAll('.wso-section__label')].map((th) => th.textContent),
    ['Procedures', 'Files', 'Commands', 'MCP servers', 'Earlier chats']);
  assert.equal([...page.host.querySelectorAll('.wso-section__label')].every((th) => th.querySelector('.ws-symbol')), true, 'each with its symbol');
  // A folder's own skills belong to it alone; hosts are what commands may reach.
  assert.equal(page.host.textContent.includes('folder-only'), false);
  assert.deepEqual([...page.host.querySelectorAll('.wso-row__name')].map((node) => node.textContent),
    ['release-notes', 'Read & search', 'Write', 'huggingface.co', 'pypi.org', 'GitLab', 'Read chats of other workspaces']);
  assert.equal(page.host.querySelector('table').getAttribute('role'), 'grid');

  // What applies where, in words.
  assert.equal(page.textOf('tools:read', 'base'), 'on');
  assert.equal(page.textOf('tools:read', OPEN), '1 of 2');
  assert.equal(page.cell('tools:read', OPEN).getAttribute('aria-checked'), 'mixed');
  assert.equal(page.textOf('mcp:gitlab', 'base'), 'off');
  assert.equal(page.textOf('mcp:gitlab', OTHER), 'only here');
  assert.equal(page.textOf('host:huggingface.co', OPEN), 'only here');
  assert.equal(page.textOf('host:pypi.org', OTHER), 'on');
  // A cell names its row, its column and its state.
  const labelled = page.cell('mcp:gitlab', OTHER).getAttribute('aria-labelledby').split(' ').map((id) => page.doc.getElementById(id).textContent);
  assert.deepEqual(labelled, ['GitLab', 'invoice-tool', 'only here']);
});

test('the column header opens the workspace page; a folder that is gone has none and switches nothing', async (t) => {
  const page = await mount();
  t.after(page.dom.cleanup);
  const open = page.cell('#head', OTHER);
  assert.equal(open.getAttribute('aria-label'), 'invoice-tool – open its page');
  assert.equal(open.title, '~/invoice-tool');
  open.click();
  assert.deepEqual(page.opened, [OTHER]);
  assert.equal(page.cell('#head', GONE), null);
  assert.equal(page.cell('tools:read', GONE), null, 'a cell of a folder that is gone is only shown');
});

test('a workspace cell switches what is missing back on, in one step per kind of change', async (t) => {
  const page = await mount();
  t.after(page.dom.cleanup);
  page.cell('tools:read', OPEN).click();
  await settle();
  assert.deepEqual(page.sent, [['scope', { root: OPEN, kind: 'tools', names: ['find_files'], scope: 'inherit' }]]);
  assert.equal(page.textOf('tools:read', OPEN), 'on');
  assert.equal(page.doc.getElementById('settings-workspaces-announcer').textContent, 'Read & search in garden-planner: on');
  // And off again: left out here, since the base kit has it.
  page.cell('tools:write', OPEN).click();
  await settle();
  assert.deepEqual(page.sent.at(-1), ['scope', { root: OPEN, kind: 'tools', names: ['edit_file'], scope: 'offHere' }]);
  assert.equal(page.textOf('tools:write', OPEN), 'off here');
  // Added only here: taken back to the base kit's state.
  page.cell('mcp:gitlab', OTHER).click();
  await settle();
  assert.deepEqual(page.sent.at(-1), ['scope', { root: OTHER, kind: 'mcpServers', names: ['gitlab'], scope: 'inherit' }]);
  assert.equal(page.textOf('mcp:gitlab', OTHER), 'off');
});

test('a base-kit cell switches the base kit: tools, an MCP server, a skill', async (t) => {
  const page = await mount();
  t.after(page.dom.cleanup);
  page.cell('tools:write', 'base').click();
  await settle();
  assert.deepEqual(page.sent.at(-1), ['prefs', { disabledTools: ['edit_file'] }]);
  assert.equal(page.textOf('tools:write', 'base'), 'off');
  assert.equal(page.textOf('tools:write', OTHER), 'off', 'every workspace follows the base kit');

  page.cell('mcp:gitlab', 'base').click();
  await settle();
  const [kind, payload] = page.sent.at(-1);
  assert.equal(kind, 'mcp');
  assert.equal(payload.enabled, true);
  assert.equal(page.textOf('mcp:gitlab', 'base'), 'on');

  page.cell('skill:release-notes', 'base').click();
  await settle();
  assert.deepEqual(page.sent.at(-1), ['prefs', { activeSkills: [] }]);
  assert.equal(page.textOf('skill:release-notes', 'base'), 'off');
});

test('hosts add up: one open everywhere cannot be left out of a workspace; one of a workspace is closed there', async (t) => {
  const page = await mount();
  t.after(page.dom.cleanup);
  assert.equal(page.cell('host:pypi.org', OPEN), null, 'open everywhere: nothing to switch in a workspace');
  page.cell('host:huggingface.co', OPEN).click();
  await settle();
  assert.deepEqual(page.sent.at(-1), ['remove-host', 'huggingface.co', OPEN]);
  page.cell('host:huggingface.co', OTHER).click();
  await settle();
  assert.deepEqual(page.sent.at(-1), ['add-host', { hosts: ['huggingface.co'], scope: 'workspace', root: OTHER }]);
  page.cell('host:pypi.org', 'base').click();
  await settle();
  assert.deepEqual(page.sent.at(-1), ['remove-global-host', 'pypi.org']);
});

test('a cancelled confirmation changes nothing and says nothing; a refusal says why', async (t) => {
  const refusal = { ok: false, error: { key: 'permissions.hosts.error.invalid' } };
  const page = await mount({ answers: { scope: [{ ok: false, code: 'cancelled' }], hosts: [refusal] } });
  t.after(page.dom.cleanup);
  page.cell('tools:read', OPEN).click();
  await settle();
  assert.equal(page.textOf('tools:read', OPEN), '1 of 2');
  assert.equal(page.doc.getElementById('settings-workspaces-error').classList.contains('hidden'), true);
  assert.equal(page.cell('tools:read', OPEN).hasAttribute('aria-disabled'), false);
  page.cell('host:huggingface.co', OTHER).click();
  await settle();
  const error = page.doc.getElementById('settings-workspaces-error');
  assert.equal(error.classList.contains('hidden'), false);
  assert.match(error.textContent, /^huggingface\.co in invoice-tool: /);
});

test('the settings of a folder that is gone are removed from its column header', async (t) => {
  const page = await mount({ answers: { forget: [{ ok: false, code: 'cancelled' }] } });
  t.after(page.dom.cleanup);
  const forget = () => page.cell('#forget', GONE);
  assert.equal(forget().getAttribute('aria-label'), 'Remove the sandbox settings of ~/old-project');
  forget().click();
  await settle();
  assert.ok(forget(), 'cancelled: the column stays');
  forget().click();
  await settle();
  assert.deepEqual(page.sent.at(-1), ['forget', GONE]);
  assert.equal(forget(), null);
  assert.equal(page.doc.getElementById('settings-workspaces-announcer').textContent, 'Settings removed.');
});

test('one cell takes Tab; the arrow keys, Home and End move through the grid', async (t) => {
  const page = await mount();
  t.after(page.dom.cleanup);
  const tabbable = () => [...page.host.querySelectorAll('[data-cell]')].filter((node) => node.tabIndex === 0);
  assert.equal(tabbable().length, 1);
  assert.equal(tabbable()[0], page.cell('#head', OPEN), 'the first cell that takes the keyboard');
  const press = (key, options = {}) => {
    page.doc.activeElement.dispatchEvent(new page.dom.window.KeyboardEvent('keydown', { key, bubbles: true, ...options }));
    focusFixup(page.doc);
  };
  tabbable()[0].focus();
  press('ArrowDown');
  assert.equal(page.doc.activeElement === page.cell('skill:release-notes', OPEN), true);
  press('ArrowDown');
  assert.equal(page.doc.activeElement === page.cell('tools:read', OPEN), true);
  press('ArrowLeft');
  assert.equal(page.doc.activeElement, page.cell('tools:read', 'base'));
  press('End');
  assert.equal(page.doc.activeElement, page.cell('tools:read', OTHER), 'the last cell that can be switched');
  press('ArrowDown');
  assert.equal(page.doc.activeElement, page.cell('tools:write', OTHER));
  assert.equal(tabbable().length, 1);
  assert.equal(tabbable()[0], page.cell('tools:write', OTHER));
  press('Home', { ctrlKey: true });
  assert.equal(page.doc.activeElement, page.cell('#head', OPEN));
});

test('without a workspace: the base kit alone, and a line that says how one comes', async (t) => {
  const data = sources();
  data.overview.workspaces = [];
  data.prefs.workspaceScopes = {};
  const page = await mount({ data });
  t.after(page.dom.cleanup);
  assert.equal(page.host.querySelector('.wso-empty').textContent, 'No workspace yet. Open a folder; it shows up here with what applies in it.');
  assert.equal(page.host.querySelectorAll('thead th').length, 2);
  assert.ok(page.cell('tools:read', 'base'));
});
