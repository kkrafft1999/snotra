// Settings › Security (#448) in the real markup: the header, the summary, the
// six disclosure rows with their three questions, the links to where a
// setting is changed today, and the states the issue names — nothing
// configured, many rules, all tools off, sandbox off, Windows without a
// sandbox, no safeStorage, no folder. The overviews are built by main's own
// builder, so the page is tested against what main would really send.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupRendererDom, importRenderer } = require('./helpers/dom.js');
const { describeSecurityOverview } = require('../src/application/permissions/security-overview');

const ROOT = '/work/snotra';

function tool(name, riskClasses, extra = {}) {
  return { name, shortDescription: `${name} does its job.`, riskClasses, available: true, disabled: false, mcpServer: null, ...extra };
}

const TOOLS = [
  tool('read_file_text', ['read']),
  tool('find_files', ['read']),
  tool('write_file_text', ['write'], { mayOverwrite: true }),
  tool('edit_file', ['write']),
  tool('shell_execute', ['execute']),
  tool('run_python', ['execute'], { available: false }),
  tool('web_search', ['external'], { available: false }),
  tool('fetch_url', ['external']),
  tool('mcp__gh__issues', ['execute', 'external'], { mcpServer: 'GitHub', mcpServerId: 'gh' }),
];

const SANDBOX = { status: 'isolated', isolated: true, reason: '', platform: 'darwin' };

function overviewWith(patch = {}) {
  return describeSecurityOverview({
    root: ROOT,
    mode: 'smart',
    tools: TOOLS,
    execution: { sandbox: SANDBOX, programAllowances: [] },
    ...patch,
  });
}

function permissionsState(patch = {}) {
  return { mode: 'smart', workspaceRoot: ROOT, workspaceMode: 'smart', platformCapabilities: { secureStorage: true }, homeDir: '/Users/u', ...patch };
}

/** The renderer's permission state, reduced to what the page uses. */
function fakePermissions(state = permissionsState()) {
  const listeners = new Set();
  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit() {
      for (const listener of listeners) listener(state);
    },
    async setWorkspaceMode() {
      return { ok: true };
    },
  };
}

async function openPage(overview, { state, onNavigate, mcp, onOpenWorkspace } = {}) {
  const { initSecurityPanel } = await importRenderer('components', 'SecurityPanel.js');
  let current = overview;
  let currentMcp = mcp;
  const api = {
    calls: 0,
    async getSecurityOverview() {
      api.calls += 1;
      return current;
    },
  };
  if (mcp !== undefined) {
    api.getMcpCatalog = async () => {
      if (currentMcp instanceof Error) throw currentMcp;
      return currentMcp;
    };
  }
  const toolPermissions = fakePermissions(state);
  const navigations = [];
  const panel = initSecurityPanel({
    api,
    toolPermissions,
    onNavigate: onNavigate || ((...args) => navigations.push(args)),
    onOpenWorkspace: onOpenWorkspace || (() => {}),
  });
  await panel.open();
  return {
    api,
    panel,
    toolPermissions,
    navigations,
    setOverview(next) {
      current = next;
    },
    setMcp(next) {
      currentMcp = next;
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function row(doc, riskClass) {
  return doc.querySelector(`.settings-security-row[data-risk-class="${riskClass}"]`);
}

function pill(doc, riskClass) {
  return [...row(doc, riskClass).querySelectorAll('.settings-security-pill')].map((el) => el.textContent);
}

test('the header names the folder and sums the page up in one sentence', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith({ chats: [{ id: 'a', title: 'Check dependencies', mode: 'ask-all' }] }));
    const doc = dom.document;
    assert.equal(doc.getElementById('settings-security-workspace-name').textContent, 'snotra');
    assert.equal(doc.getElementById('settings-security-workspace-name').title, ROOT);
    // Its default mode is set on its page since #1583; the header leads there.
    assert.equal(doc.getElementById('settings-security-mode-row'), null);
    assert.equal(doc.getElementById('settings-security-workspace-page').hidden, false);
    assert.match(doc.getElementById('settings-security-other-chats').textContent, /“Check dependencies” runs on Always ask/);
    assert.equal(
      doc.getElementById('settings-security-summary').textContent,
      'In this workspace Snotra reads without asking, asks before changing a file, asks before every command (in the sandbox), and asks before using the web or MCP.'
    );
  } finally {
    dom.cleanup();
  }
});

test('six rows, each a closed disclosure button with its status in words', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith());
    const doc = dom.document;
    const toggles = [...doc.querySelectorAll('.settings-security-row__toggle')];
    assert.deepEqual(toggles.map((b) => b.dataset.riskClass), ['read', 'read-sensitive', 'write', 'delete', 'execute', 'external']);
    for (const toggle of toggles) {
      assert.equal(toggle.tagName, 'BUTTON');
      assert.equal(toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(doc.getElementById(toggle.getAttribute('aria-controls')).hidden, true);
    }
    assert.deepEqual(pill(doc, 'read'), ['Runs']);
    assert.deepEqual(pill(doc, 'write'), ['Asks']);
    assert.match(row(doc, 'read').textContent, /2 tools on/);
    assert.match(row(doc, 'execute').textContent, /1 tool on/);

    toggles[4].click();
    assert.equal(toggles[4].getAttribute('aria-expanded'), 'true');
    const body = doc.getElementById(toggles[4].getAttribute('aria-controls'));
    assert.equal(body.hidden, false);
    const questions = [...body.querySelectorAll('.settings-security-q__text')].map((el) => el.textContent);
    assert.deepEqual(questions, ['May Snotra run commands?', 'Does Snotra ask first?', 'What can a command reach?']);
    // The execution switches sit in the row (#449); the sandbox, its
    // programs and hosts are one line leading to Tools › Security (#1119).
    assert.ok(body.querySelector('#input-shell-enabled'));
    assert.ok(body.querySelector('#input-python-enabled'));
    assert.equal(body.querySelector('#input-workspace-sandbox'), null);
    assert.equal(body.querySelector('#btn-add-program-allowance'), null);
    const link = body.querySelector('button.settings-sandbox-link');
    assert.equal(link.dataset.tone, 'on');
    assert.match(link.textContent, /Isolated in the sandbox/);
    assert.match(link.textContent, /Nothing has more room in snotra/);
    assert.match(link.querySelector('.settings-sandbox-link__go').textContent, /^Open workspace page$/);
    toggles[4].click();
    assert.equal(body.hidden, true);
  } finally {
    dom.cleanup();
  }
});

test('what is set up elsewhere is linked: the interpreter, the search key, MCP servers', async () => {
  const dom = setupRendererDom();
  try {
    const { navigations } = await openPage(overviewWith());
    const doc = dom.document;
    row(doc, 'external').querySelector('.settings-security-row__toggle').click();
    const labels = [...row(doc, 'external').querySelectorAll('[data-security-link]')].map((b) => b.textContent);
    assert.deepEqual(labels, ['Add the search key under Setup', 'Manage MCP servers under Setup']);
    row(doc, 'external').querySelector('[data-security-link="mcp"]').click();
    assert.deepEqual(navigations.at(-1), ['tools', 'heading-mcp-servers', null]);
    row(doc, 'execute').querySelector('.settings-security-row__toggle').click();
    row(doc, 'execute').querySelector('[data-security-link="python"]').click();
    assert.deepEqual(navigations.at(-1), ['tools', 'heading-python', null]);
    // Nothing links to a page that no longer has a security control.
    assert.equal(doc.querySelector('[data-security-link="rules"], [data-security-link="sandbox"]'), null);
    // Every link target exists in the markup.
    const { SECURITY_LINK_TARGETS } = await importRenderer('utils', 'security-overview-view.js');
    for (const [key, target] of Object.entries(SECURITY_LINK_TARGETS)) {
      assert.ok(doc.getElementById(target.target), `${key} → #${target.target}`);
      assert.ok(doc.getElementById(`tab-settings-${target.panel}`), `${key} → section ${target.panel}`);
    }
  } finally {
    dom.cleanup();
  }
});

test('nothing configured: allowances and blocks are absent, the patterns built in are shown', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith());
    const doc = dom.document;
    assert.equal(doc.querySelectorAll('.settings-security-row__exceptions').length, 0);
    row(doc, 'read-sensitive').querySelector('.settings-security-row__toggle').click();
    const body = row(doc, 'read-sensitive');
    assert.ok([...body.querySelectorAll('.settings-security-chip')].some((el) => el.textContent === '.env*'));
    assert.match(body.textContent, /No patterns of your own/);
  } finally {
    dom.cleanup();
  }
});

test('many rules: the closed row counts, the open row lists each with its scope', async () => {
  const dom = setupRendererDom();
  try {
    const allow = (id, pathPattern, scope = 'global') => ({ id, effect: 'allow', scope, root: scope === 'workspace' ? ROOT : null, tool: null, riskClass: 'write', pathPattern });
    await openPage(overviewWith({
      globalRules: [allow('a', 'docs/**'), allow('b', '*.md'), { id: 'd', effect: 'deny', scope: 'global', root: null, tool: null, riskClass: 'write', pathPattern: '.git/**' }],
      workspaceRules: [
        allow('c', 'notes/**', 'workspace'),
        { id: 'cmd', effect: 'allow', scope: 'workspace', root: ROOT, tool: 'shell_execute', riskClass: null, pathPattern: '**', command: 'npm test', cwd: '.' },
      ],
    }));
    const doc = dom.document;
    assert.equal(row(doc, 'write').querySelector('.settings-security-row__exceptions').textContent, '3 allowances · blocked on .git/**');
    assert.equal(row(doc, 'execute').querySelector('.settings-security-row__exceptions').textContent, '1 remembered command');
    row(doc, 'write').querySelector('.settings-security-row__toggle').click();
    const text = row(doc, 'write').textContent;
    assert.match(text, /Except these, which you allowed for good/);
    assert.match(text, /notes\/\*\*/);
    assert.match(text, /only this workspace/);
    assert.match(text, /Blocked, in every mode/);
  } finally {
    dom.cleanup();
  }
});

test('what only the open workspace has leads to its page; what applies everywhere keeps its trash button (#1583)', async () => {
  const dom = setupRendererDom();
  try {
    const opened = [];
    const allow = (id, pathPattern, scope) => ({ id, effect: 'allow', scope, root: scope === 'workspace' ? ROOT : null, tool: null, riskClass: 'write', pathPattern });
    await openPage(overviewWith({
      globalRules: [allow('g', 'docs/**', 'global')],
      workspaceRules: [allow('w', 'notes/**', 'workspace')],
    }), { onOpenWorkspace: (target) => opened.push(target) });
    const doc = dom.document;
    row(doc, 'write').querySelector('.settings-security-row__toggle').click();
    const write = row(doc, 'write');
    assert.ok(write.querySelector('button[data-rule-remove="g"]'), 'a rule for every workspace is removed here');
    assert.equal(write.querySelector('button[data-rule-remove="w"]'), null, 'one for this workspace is not');
    const onPage = write.querySelector('button[data-open-rule="w"]');
    assert.equal(onPage.textContent, 'On its page');
    assert.equal(onPage.getAttribute('aria-label'), 'notes/**: change on the workspace page');
    onPage.click();
    assert.deepEqual(opened, [{ kind: 'settings', id: 'rule:w' }]);
    doc.getElementById('btn-security-workspace-page').click();
    assert.deepEqual(opened.at(-1), { kind: 'settings', id: 'add:rule' });
  } finally {
    dom.cleanup();
  }
});

test('hosts and programs: counted on the closed row and in the line that leads to Tools › Security (#946, #1119)', async () => {
  const dom = setupRendererDom();
  try {
    const hosts = ['gitlab.example.com:22', '*.pytorch.org'];
    let opened = 0;
    const { initSecurityPanel } = await importRenderer('components', 'SecurityPanel.js');
    const overview = overviewWith({ execution: {
      sandbox: SANDBOX,
      programAllowances: [{ path: '/opt/bin/terraform', domains: [], writePaths: [], trustd: true }],
      workspacePrograms: [{ path: '/opt/bin/gh', domains: [], writePaths: [], trustd: true }],
      workspaceHosts: hosts,
      globalHosts: ['gitlab.example.com:22'],
    } });
    const panel = initSecurityPanel({
      api: { getSecurityOverview: async () => overview },
      toolPermissions: fakePermissions(),
      onOpenSandbox: () => { opened += 1; },
    });
    await panel.open();
    const doc = dom.document;
    const execute = row(doc, 'execute');
    // Kept open here or everywhere: both reach the run.
    assert.equal(execute.querySelector('.settings-security-row__exceptions').textContent, '3 connections kept open');
    execute.querySelector('.settings-security-row__toggle').click();
    const link = row(doc, 'execute').querySelector('button.settings-sandbox-link');
    assert.match(link.textContent, /In snotra: 1 program · 2 hosts\./);
    assert.match(link.textContent, /In every workspace: 1 program · 1 host\./);
    // Nothing to close here any more: that is on Tools › Security.
    assert.equal(row(doc, 'execute').querySelector('button[data-host-remove]'), null);
    link.click();
    assert.equal(opened, 1);
  } finally {
    dom.cleanup();
  }
});

test('no hosts kept open: neither a count nor a heading (#946)', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith());
    const doc = dom.document;
    assert.doesNotMatch(row(doc, 'execute').querySelector('.settings-security-row__exceptions')?.textContent || '', /kept open/);
    row(doc, 'execute').querySelector('.settings-security-row__toggle').click();
    assert.doesNotMatch(row(doc, 'execute').textContent, /kept open for this workspace/);
  } finally {
    dom.cleanup();
  }
});

test('all tools off: every row is off and the summary says so', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith({ tools: TOOLS.map((entry) => ({ ...entry, disabled: true })) }));
    const doc = dom.document;
    for (const riskClass of ['read', 'read-sensitive', 'write', 'delete', 'execute', 'external']) {
      assert.deepEqual(pill(doc, riskClass), ['Off'], riskClass);
    }
    assert.match(doc.getElementById('settings-security-summary').textContent, /reads nothing, changes no files, runs no commands, and uses no external service/);
    row(doc, 'execute').querySelector('.settings-security-row__toggle').click();
    // The sandbox is described even while execution is off (#448).
    assert.match(row(doc, 'execute').textContent, /Only matters while “Run Python” or “Run shell commands” is on/);
    assert.match(row(doc, 'execute').textContent, /Isolated in the sandbox/);
  } finally {
    dom.cleanup();
  }
});

test('sandbox off for the workspace: amber "No sandbox" next to the status, and the reason', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith({ execution: { sandbox: SANDBOX, workspaceSandboxDisabled: true, unisolated: true } }));
    const doc = dom.document;
    assert.deepEqual(pill(doc, 'execute'), ['No sandbox', 'Asks']);
    assert.ok(row(doc, 'execute').querySelector('.settings-security-pill--warning'));
    assert.match(doc.getElementById('settings-security-summary').textContent, /asks before every command \(without the sandbox\)/);
    row(doc, 'execute').querySelector('.settings-security-row__toggle').click();
    const link = row(doc, 'execute').querySelector('button.settings-sandbox-link');
    // Amber with words and the struck-through shield, never the colour alone.
    assert.equal(link.dataset.tone, 'off');
    assert.match(link.textContent, /Not isolated/);
    assert.match(link.textContent, /The sandbox is off for snotra: every run has your full rights\./);
    assert.equal(link.querySelectorAll('.settings-sandbox-link__shield path').length, 2);
  } finally {
    dom.cleanup();
  }
});

test('Windows without a sandbox: the platform reason, not the workspace switch', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith({
      execution: { sandbox: { status: 'unavailable', isolated: false, reason: 'platform', platform: 'win32' }, workspaceSandboxDisabled: true, unisolated: true },
    }));
    const doc = dom.document;
    assert.deepEqual(pill(doc, 'execute'), ['No sandbox', 'Asks']);
    row(doc, 'execute').querySelector('.settings-security-row__toggle').click();
    const text = row(doc, 'execute').textContent;
    assert.doesNotMatch(text, /The sandbox is off for/);
    assert.match(text, /Windows has no sandbox yet/);
    assert.equal(row(doc, 'execute').querySelector('button.settings-sandbox-link').dataset.tone, 'off');
  } finally {
    dom.cleanup();
  }
});

test('without safeStorage the integrity warning sits in the header', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith({ integrity: 'unsigned', platformCapabilities: { secureStorage: false } }), {
      state: permissionsState({ platformCapabilities: { secureStorage: false } }),
    });
    const doc = dom.document;
    // The warning itself is ToolPermissionsPanel's, in the same header.
    assert.ok(doc.querySelector('#settings-security-header #settings-permissions-integrity'));
  } finally {
    dom.cleanup();
  }
});

test('no folder open: the page says so and has no workspace page to lead to', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith({ root: null }), { state: permissionsState({ workspaceRoot: null, workspaceMode: null }) });
    const doc = dom.document;
    assert.equal(doc.querySelector('#heading-security-workspace > span').textContent, 'No workspace open');
    assert.equal(doc.getElementById('settings-security-workspace-name').hidden, true);
    assert.equal(doc.getElementById('settings-security-workspace-page').hidden, true);
    assert.match(doc.getElementById('settings-security-scope').textContent, /Open a folder to see its settings/);
    assert.match(doc.getElementById('settings-security-summary').textContent, /^Without a folder Snotra/);
    assert.match(row(doc, 'read').textContent, /folders of switched-on skills/);
  } finally {
    dom.cleanup();
  }
});

test('a live change redraws, keeps the open row open and the focus on its button', async () => {
  const dom = setupRendererDom();
  try {
    const page = await openPage(overviewWith());
    const doc = dom.document;
    const toggle = () => row(doc, 'write').querySelector('.settings-security-row__toggle');
    toggle().click();
    toggle().focus();
    page.setOverview(overviewWith({
      sessionGrants: [{ id: 'g', tool: 'edit_file', classes: ['write'], chatId: 'c', chatTitle: 'Release', current: true, scope: null }],
    }));
    const before = page.api.calls;
    page.toolPermissions.emit();
    await settle();
    assert.equal(page.api.calls, before + 1);
    assert.match(row(doc, 'write').querySelector('.settings-security-row__exceptions').textContent, /1 session allowance/);
    assert.equal(toggle().getAttribute('aria-expanded'), 'true');
    assert.equal(doc.activeElement, toggle());
    assert.match(row(doc, 'write').textContent, /open chat “Release”/);

    // Closed, the panel no longer listens.
    page.panel.close();
    page.toolPermissions.emit();
    await settle();
    assert.equal(page.api.calls, before + 1);
  } finally {
    dom.cleanup();
  }
});

test('an unreadable state says so instead of drawing an empty page', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(null);
    const doc = dom.document;
    const error = doc.getElementById('settings-security-error');
    assert.equal(error.classList.contains('hidden'), false);
    assert.match(error.textContent, /could not be read/);
    assert.equal(doc.querySelectorAll('.settings-security-row').length, 0);
  } finally {
    dom.cleanup();
  }
});

test('German: the same page, derived and complete', async () => {
  const dom = setupRendererDom();
  try {
    const { setLocale } = await importRenderer('i18n.js');
    setLocale('de');
    try {
      await openPage(overviewWith());
      const doc = dom.document;
      assert.equal(
        doc.getElementById('settings-security-summary').textContent,
        'In diesem Arbeitsraum gilt: Snotra liest ohne Rückfrage, fragt vor jeder Dateiänderung, fragt vor jedem Befehl (in der Sandbox) und fragt, bevor sie Web oder MCP nutzt.'
      );
      assert.deepEqual(pill(doc, 'read'), ['Läuft']);
      assert.match(row(doc, 'read').textContent, /„Intelligent“ liest/);
      assert.doesNotMatch(doc.getElementById('panel-settings-security').textContent, /security\./, 'no raw key left');
    } finally {
      setLocale('en');
      // Every page opened in this file redraws on the change; let it finish
      // while there is still a document.
      await settle();
    }
  } finally {
    dom.cleanup();
  }
});

test('a press still counts when a live update replaced the row in between', async () => {
  const dom = setupRendererDom();
  try {
    const page = await openPage(overviewWith());
    const doc = dom.document;
    const stale = row(doc, 'write').querySelector('.settings-security-row__toggle');
    page.setOverview(overviewWith({ globalRules: [{ id: 'x', effect: 'deny', scope: 'global', root: null, tool: null, riskClass: 'write', pathPattern: 'x/**' }] }));
    page.toolPermissions.emit();
    await settle();
    assert.notEqual(row(doc, 'write').querySelector('.settings-security-row__toggle'), stale, 'the row was redrawn');
    stale.click();
    const fresh = row(doc, 'write').querySelector('.settings-security-row__toggle');
    assert.equal(fresh.getAttribute('aria-expanded'), 'true');
    assert.equal(doc.getElementById(fresh.getAttribute('aria-controls')).hidden, false);
  } finally {
    dom.cleanup();
  }
});

test('an update that changes nothing leaves the rows as they are', async () => {
  const dom = setupRendererDom();
  try {
    const page = await openPage(overviewWith());
    const doc = dom.document;
    const before = row(doc, 'read').querySelector('.settings-security-row__toggle');
    page.toolPermissions.emit();
    await settle();
    assert.equal(row(doc, 'read').querySelector('.settings-security-row__toggle'), before);
  } finally {
    dom.cleanup();
  }
});

// #462: the MCP tools of the external row, grouped by server with its state.

const MCP_CATALOG = {
  servers: [
    { id: 'gh', label: 'GitHub', enabled: true },
    { id: 'heimat', label: 'Heimat', enabled: true },
    { id: 'jira', label: 'Jira', enabled: false },
  ],
  connections: [
    { serverId: 'gh', state: 'ready', toolCount: 1 },
    { serverId: 'heimat', state: 'failed', error: { key: 'mcp.connection.unreachable', params: {} }, stderr: 'token expired' },
  ],
};

function servers(doc) {
  return [...row(doc, 'external').querySelectorAll('.settings-security-server')];
}

test('the external row groups MCP tools by server and says how each is connected', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith(), { mcp: MCP_CATALOG });
    const doc = dom.document;
    row(doc, 'external').querySelector('.settings-security-row__toggle').click();
    const groups = servers(doc);
    assert.deepEqual(groups.map((group) => group.dataset.mcpServer), ['gh', 'heimat', 'jira']);
    const heads = groups.map((group) => group.querySelector('.settings-security-server__head').textContent);
    assert.deepEqual(heads, ['GitHubconnected · 1 tool', 'Heimat!Failed to start', 'Jiraswitched off']);
    // The shape carries the state: a dot, an exclamation mark, a ring.
    assert.ok(groups[0].querySelector('.mcp-status__dot--on'));
    assert.ok(groups[1].querySelector('.mcp-status__badge'));
    assert.ok(groups[2].querySelector('.mcp-status__dot--off'));
    // Each group is named by its server for assistive technology.
    assert.equal(groups[0].getAttribute('role'), 'group');
    assert.equal(doc.getElementById(groups[0].getAttribute('aria-labelledby')).textContent, 'GitHub');
    // The tool sits with its server and keeps its switch there.
    assert.ok(groups[0].querySelector('[data-tool-switch="mcp__gh__issues"]'));
    // A failed server without tools still explains itself, without its stderr.
    assert.equal(groups[1].querySelectorAll('.settings-security-item').length, 0);
    assert.ok(groups[1].querySelector('.settings-security-server__detail'));
    assert.doesNotMatch(groups[1].textContent, /token expired/);
    // The built-in external tools stay a flat list above the servers.
    const flat = row(doc, 'external').querySelector('.settings-security-q__body > .settings-security-items');
    assert.deepEqual([...flat.querySelectorAll('[data-tool-switch]')].map((input) => input.dataset.toolSwitch), ['fetch_url']);
    assert.equal(row(doc, 'external').querySelectorAll('[data-tool-switch="mcp__gh__issues"]').length, 1);
    // Only the external row groups by server.
    row(doc, 'execute').querySelector('.settings-security-row__toggle').click();
    assert.equal(row(doc, 'execute').querySelector('.settings-security-server'), null);
  } finally {
    dom.cleanup();
  }
});

test('without the MCP catalog the tools are still grouped by server, without a state', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith(), { mcp: new Error('unreadable') });
    const doc = dom.document;
    row(doc, 'external').querySelector('.settings-security-row__toggle').click();
    const groups = servers(doc);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].querySelector('.settings-security-server__head').textContent, 'GitHub');
    assert.equal(groups[0].querySelector('.mcp-status'), null);
    assert.ok(groups[0].querySelector('[data-tool-switch="mcp__gh__issues"]'));
  } finally {
    dom.cleanup();
  }
});

test('a server that is starting is followed until it has settled', async () => {
  const dom = setupRendererDom();
  try {
    const starting = {
      servers: [{ id: 'gh', label: 'GitHub', enabled: true }],
      connections: [{ serverId: 'gh', state: 'starting' }],
    };
    const page = await openPage(overviewWith(), { mcp: starting });
    const doc = dom.document;
    row(doc, 'external').querySelector('.settings-security-row__toggle').click();
    assert.match(servers(doc)[0].textContent, /starting/);
    page.setMcp({ ...starting, connections: [{ serverId: 'gh', state: 'ready', toolCount: 1 }] });
    await poll(() => /connected · 1 tool/.test(servers(doc)[0]?.textContent || ''));
    const calls = page.api.calls;
    await new Promise((resolve) => setTimeout(resolve, 1300));
    // Settled: no more asking.
    assert.equal(page.api.calls, calls);
    // The open row stayed open through the redraw.
    assert.equal(row(doc, 'external').querySelector('.settings-security-row__toggle').getAttribute('aria-expanded'), 'true');
    page.panel.close();
  } finally {
    dom.cleanup();
  }
});

async function poll(check, timeoutMs = 3000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// Which outside service a built-in tool reaches is in its descriptor (#1008):
// the page says it from `externalService`, not from the tool's name.
test('"What leaves your computer?" names the service of each tool that is on', async () => {
  const dom = setupRendererDom();
  try {
    const { describeSecurityRow } = await importRenderer('utils', 'security-overview-view.js');
    const overview = overviewWith({
      tools: [
        tool('web_search', ['external'], { externalService: 'web-search' }),
        tool('fetch_url', ['external'], { externalService: 'fetch-url' }),
        tool('generate_image', ['write', 'external'], { externalService: 'image-generation' }),
        tool('mcp__gh__issues', ['execute', 'external'], { mcpServer: 'GitHub', mcpServerId: 'gh' }),
        tool('brand_new_tool', ['external']),
      ],
    });
    const external = overview.classes.find((entry) => entry.riskClass === 'external');
    const { where } = describeSecurityRow(external, overview);
    assert.deepEqual([...where.facts].sort(), [
      'Fetching a web page loads the address the model names',
      'Image generation sends the image description to OpenAI, which bills every image',
      'Web search sends the search query to Tavily',
      'brand_new_tool contacts a service outside',
      'mcp__gh__issues sends its arguments to the MCP server GitHub',
    ].sort());
  } finally {
    dom.cleanup();
  }
});

test('the web search fact names the provider the user chose (#1470)', async () => {
  const dom = setupRendererDom();
  try {
    const { describeSecurityRow } = await importRenderer('utils', 'security-overview-view.js');
    const overview = overviewWith({
      tools: [tool('web_search', ['external'], { externalService: 'web-search', serviceName: 'Perplexity' })],
    });
    const external = overview.classes.find((entry) => entry.riskClass === 'external');
    assert.deepEqual(describeSecurityRow(external, overview).where.facts, ['Web search sends the search query to Perplexity']);
  } finally {
    dom.cleanup();
  }
});

// ── What each tool takes of the context (#1219) ──────────────────────────

const COSTED = [
  tool('read_file_text', ['read'], { contextTokens: 420 }),
  tool('find_files', ['read'], { contextTokens: 380, disabled: true }),
  tool('write_file_text', ['write'], { mayOverwrite: true, contextTokens: 1240 }),
  tool('fetch_url', ['external'], { contextTokens: 300 }),
  tool('mcp__gh__issues', ['execute', 'external'], { mcpServer: 'GitHub', mcpServerId: 'gh', contextTokens: 2600 }),
  tool('mcp__gh__pulls', ['execute', 'external'], { mcpServer: 'GitHub', mcpServerId: 'gh', contextTokens: null }),
];

test('every tool shows its estimated cost next to its switch, each row and the page their sum (#1219)', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith({ tools: COSTED }), {
      mcp: { ...MCP_CATALOG, connections: [{ serverId: 'gh', state: 'ready', toolCount: 2, contextTokens: 2600 }] },
    });
    const doc = dom.document;
    // The page: every tool that is on, once, and what is not known yet.
    assert.equal(
      doc.getElementById('settings-security-context').textContent,
      'The tools switched on here take about 4.6 K tokens of context in every request — an estimate from the length of their descriptions; the exact count depends on the model. '
        + '1 tool of an MCP server is not counted yet; its size is known once the server has connected.'
    );
    // The closed row: how many are on and what they cost together.
    assert.equal(row(doc, 'read').querySelector('.settings-security-row__sub').textContent, '1 tool on · ~420 tokens');
    assert.equal(row(doc, 'write').querySelector('.settings-security-row__sub').textContent, '1 tool on · ~1.2 K tokens');

    row(doc, 'read').querySelector('.settings-security-row__toggle').click();
    const figure = (name) => {
      const input = doc.querySelector(`[data-tool-switch="${name}"]`);
      return doc.getElementById(input.getAttribute('aria-describedby'));
    };
    // Shown short, said in words, explained on hover.
    const read = figure('read_file_text');
    assert.equal(read.querySelector('[aria-hidden="true"]').textContent, '~420 tokens');
    assert.equal(read.querySelector('.visually-hidden').textContent, 'about 420 tokens of context per request');
    assert.match(read.title, /Estimated from the length/);
    // A switched-off tool keeps its figure: it is what switching it on adds.
    assert.equal(figure('find_files').querySelector('[aria-hidden="true"]').textContent, '~380 tokens');

    // A row that only lists a tool switched elsewhere shows no figure for it.
    row(doc, 'delete').querySelector('.settings-security-row__toggle').click();
    assert.equal(row(doc, 'delete').querySelector('.settings-security-item__tokens'), null);

    // MCP: the server says what its tools take; a tool remembered by name is not known yet.
    row(doc, 'external').querySelector('.settings-security-row__toggle').click();
    const [github] = servers(doc);
    assert.equal(github.querySelector('.settings-security-server__head').textContent, 'GitHubconnected · 2 tools · ~2.6 K tokens');
    const unknown = figure('mcp__gh__pulls');
    assert.ok(unknown.classList.contains('settings-security-item__tokens--unknown'));
    assert.equal(unknown.querySelector('[aria-hidden="true"]').textContent, 'tokens unknown');
    assert.equal(unknown.title, '');
  } finally {
    dom.cleanup();
  }
});

test('nothing on, nothing measured: no total and no figures (#1219)', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith({ tools: TOOLS.map((entry) => ({ ...entry, disabled: true })) }));
    const doc = dom.document;
    assert.equal(doc.getElementById('settings-security-context').textContent, '');
    assert.equal(doc.querySelectorAll('.settings-security-item__tokens').length, 0);
  } finally {
    dom.cleanup();
  }
});

test('German: the figures in German words and separators (#1219)', async () => {
  const dom = setupRendererDom();
  try {
    const { setLocale } = await importRenderer('i18n.js');
    setLocale('de');
    try {
      await openPage(overviewWith({ tools: COSTED }));
      const doc = dom.document;
      assert.match(doc.getElementById('settings-security-context').textContent, /^Die hier eingeschalteten Tools belegen in jeder Anfrage etwa 4,6 K Tokens Kontext/);
      assert.equal(row(doc, 'write').querySelector('.settings-security-row__sub').textContent, '1 Tool an · ~1,2 K Tokens');
      row(doc, 'read').querySelector('.settings-security-row__toggle').click();
      const figure = row(doc, 'read').querySelector('.settings-security-item__tokens');
      assert.equal(figure.querySelector('.visually-hidden').textContent, 'etwa 420 Tokens Kontext je Anfrage');
    } finally {
      setLocale('en');
      await settle();
    }
  } finally {
    dom.cleanup();
  }
});

test('the execution switches carry their tool\'s cost too, and keep only one figure across redraws (#1219)', async () => {
  const dom = setupRendererDom();
  try {
    const tools = [
      tool('shell_execute', ['execute'], { contextTokens: 1300, execution: 'shell' }),
      tool('run_python', ['execute'], { contextTokens: 900, disabled: true, execution: 'python' }),
    ];
    const page = await openPage(overviewWith({ tools }));
    const doc = dom.document;
    row(doc, 'execute').querySelector('.settings-security-row__toggle').click();
    const shellInput = doc.getElementById('input-shell-enabled');
    const figure = doc.getElementById(shellInput.getAttribute('aria-describedby'));
    assert.equal(figure.querySelector('[aria-hidden="true"]').textContent, '~1.3 K tokens');
    assert.ok(doc.getElementById('settings-shell-card').contains(figure));
    const python = doc.getElementById(doc.getElementById('input-python-enabled').getAttribute('aria-describedby'));
    assert.equal(python.querySelector('[aria-hidden="true"]').textContent, '~900 tokens');
    page.setOverview(overviewWith({ tools: tools.map((entry) => ({ ...entry, contextTokens: 1400 })) }));
    page.toolPermissions.emit();
    await settle();
    await settle();
    const figures = doc.querySelectorAll('#settings-shell-card .settings-security-item__tokens');
    assert.equal(figures.length, 1);
    assert.equal(figures[0].querySelector('[aria-hidden="true"]').textContent, '~1.4 K tokens');
  } finally {
    dom.cleanup();
  }
});

test('a tool that is sensitive by itself is switched in the sensitive row, path tools stay above (#1569)', async () => {
  const dom = setupRendererDom();
  try {
    await openPage(overviewWith({ tools: [...TOOLS, tool('read_chats', ['read-sensitive'])] }));
    const doc = dom.document;
    row(doc, 'read-sensitive').querySelector('.settings-security-row__toggle').click();
    const body = row(doc, 'read-sensitive');
    assert.match(body.textContent, /read past a boundary by themselves/);
    assert.ok(body.querySelector('[data-tool="read_chats"], input[role="switch"]'), 'read_chats has its switch');
    assert.match(body.textContent, /read_chats/);
    assert.doesNotMatch(body.textContent, /read_file_text/);
    row(doc, 'read').querySelector('.settings-security-row__toggle').click();
    assert.doesNotMatch(row(doc, 'read').textContent, /read_chats/);
  } finally {
    dom.cleanup();
  }
});

test('a tool, an execution switch and an MCP server the open workspace scopes say so under the base-kit switch (#1581)', async () => {
  const dom = setupRendererDom();
  try {
    const { initSecurityPanel } = await importRenderer('components', 'SecurityPanel.js');
    const requests = [];
    const panel = initSecurityPanel({
      api: {
        getSecurityOverview: async () => overviewWith(),
        getMcpCatalog: async () => ({ servers: [{ id: 'gh', label: 'GitHub', enabled: true }], connections: [] }),
        getChatConfiguration: async (request) => {
          requests.push(request);
          return {
            workspaceOpen: true,
            skills: [],
            tools: [
              { name: 'read_file_text', group: 'read', on: false, scope: 'offHere' },
              { name: 'find_files', group: 'read', on: true, scope: 'everywhere' },
              { name: 'shell_execute', group: 'exec', on: true, scope: 'here', execution: 'shell' },
              { name: 'mcp__gh__issues', group: 'mcp', mcpServer: 'gh', on: false, scope: 'offHere' },
            ],
            mcpServers: [{ id: 'gh', label: 'GitHub', enabled: true, available: false, scope: 'offHere' }],
          };
        },
      },
      toolPermissions: fakePermissions(),
      getRoot: () => '/work/customer-portal',
    });
    await panel.open();
    await settle();
    const doc = dom.document;
    assert.deepEqual(requests[0], { invokedSkills: [], scope: 'workspace' }, 'the settings only, no chat card');
    row(doc, 'read').querySelector('.settings-security-row__toggle').click();
    const item = (name) => [...doc.querySelectorAll('.settings-security-item')]
      .find((li) => li.querySelector('.settings-security-item__code')?.textContent === name);
    const hint = item('read_file_text').querySelector('.settings-scope-hint');
    assert.equal(hint?.textContent, 'Off here in customer-portal');
    assert.equal(hint.dataset.scope, 'offHere');
    assert.match(hint.title, /leaves this out, whatever this switch says/);
    assert.equal(Boolean(item('find_files').querySelector('.settings-scope-hint')), false, 'the base kit holds: nothing to say');

    row(doc, 'execute').querySelector('.settings-security-row__toggle').click();
    const shell = doc.getElementById('settings-shell-card');
    assert.equal(shell.querySelector('.settings-scope-hint')?.textContent, 'Only here in customer-portal');
    assert.equal(doc.getElementById('settings-python-card').querySelector('.settings-scope-hint'), null);

    row(doc, 'external').querySelector('.settings-security-row__toggle').click();
    const server = doc.querySelector('.settings-security-server[data-mcp-server="gh"]');
    assert.equal(server.querySelectorAll(':scope > .settings-scope-hint').length, 1, 'said once, on the server');
    assert.equal(server.querySelector(':scope > .settings-scope-hint').textContent, 'Off here in customer-portal');
    assert.equal(server.querySelector('.settings-security-item .settings-scope-hint'), null, 'not again on each of its tools');
  } finally {
    dom.cleanup();
  }
});

test('without an open folder the settings show no workspace hint (#1581)', async () => {
  const dom = setupRendererDom();
  try {
    const { initSecurityPanel } = await importRenderer('components', 'SecurityPanel.js');
    let asked = 0;
    const panel = initSecurityPanel({
      api: {
        getSecurityOverview: async () => overviewWith(),
        getChatConfiguration: async () => { asked += 1; return { workspaceOpen: false, tools: [], skills: [], mcpServers: [] }; },
      },
      toolPermissions: fakePermissions(),
      getRoot: () => null,
    });
    await panel.open();
    await settle();
    assert.equal(asked, 0);
    assert.equal(dom.document.querySelector('.settings-scope-hint'), null);
  } finally {
    dom.cleanup();
  }
});

test('the read_chats switch in Autonomy says when the open workspace has it on for itself (#1582)', async () => {
  const dom = setupRendererDom();
  try {
    const { initSecurityPanel } = await importRenderer('components', 'SecurityPanel.js');
    const panel = initSecurityPanel({
      api: {
        getSecurityOverview: async () => overviewWith({ tools: [...TOOLS, tool('read_chats', ['read-sensitive'])] }),
        getChatConfiguration: async () => ({
          workspaceOpen: true,
          skills: [],
          mcpServers: [],
          tools: [{ name: 'read_chats', group: 'read', on: true, scope: 'here', otherWorkspaces: true }],
        }),
      },
      toolPermissions: fakePermissions(),
      getRoot: () => '/work/customer-portal',
    });
    await panel.open();
    await settle();
    const doc = dom.document;
    row(doc, 'read-sensitive').querySelector('.settings-security-row__toggle').click();
    const item = [...doc.querySelectorAll('.settings-security-item')]
      .find((li) => li.querySelector('.settings-security-item__code')?.textContent === 'read_chats');
    assert.equal(item.querySelector('.settings-scope-hint')?.textContent, 'Only here in customer-portal');
  } finally {
    dom.cleanup();
  }
});
