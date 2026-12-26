// The dialog of a program allowance (#1119, #1558) as the global list of the
// commands opens it (#1696): "Applies to", folders, hosts, credentials,
// variables, and what goes to main. Main is faked — an overview held in memory
// that every change updates; what main decides is in
// test/tool-security-handlers.test.js and test/tool-policy-scopes.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush, focusFixup } = require('./helpers/dom.js');

const OPEN = '/Users/u/garden-planner';
const TOOL = '/Users/u/.ai-workplace/bin/ms-todo-cli';
const CACHE = '/Users/u/Library/Application Support/ms-todo';
const TODO = { path: TOOL, domains: ['graph.microsoft.com'], writePaths: [CACHE], trustd: true };
const TERRAFORM = { path: '/opt/homebrew/bin/terraform', domains: ['registry.terraform.io'], writePaths: [], trustd: true };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clone = (value) => JSON.parse(JSON.stringify(value));

function overviewWith(patch = {}) {
  return {
    platform: 'darwin',
    homeDir: '/Users/u',
    platformCapabilities: { secureStorage: true, executionSandbox: true },
    sandbox: { isolated: true, status: 'isolated', reason: '', platform: 'darwin' },
    activeRoot: OPEN,
    global: { programs: [TERRAFORM, TODO], hosts: [], environment: [] },
    workspaces: [{ root: OPEN, open: true, sandboxOff: false, programs: [], hosts: [] }],
    ...patch,
  };
}

async function mount(t, { overview = overviewWith(), answers = [], root = OPEN } = {}) {
  const dom = setupRendererDom();
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createFileViewHost } = await importRenderer('file-views', 'host.js');
  const { initProgramAllowanceDialog } = await importRenderer('components', 'ProgramAllowanceDialog.js');
  let current = clone(overview);
  const listeners = new Set();
  const notify = () => listeners.forEach((fn) => fn({}));
  const sent = [];
  const listOf = (scopeRoot) => (scopeRoot ? current.workspaces.find((ws) => ws.root === scopeRoot).programs : current.global.programs);
  const toolPermissions = {
    get: () => ({ platform: current.platform, homeDir: current.homeDir }),
    subscribe: () => () => {},
    async setProgramAllowance(payload) {
      sent.push(payload);
      const result = answers.shift() || { ok: true };
      if (!result.ok) return result;
      const entry = { path: TOOL, domains: payload.domains, writePaths: payload.writePaths, trustd: payload.trustd };
      if (payload.previousPath) {
        const list = listOf(payload.previousScope === 'workspace' ? payload.previousRoot : null);
        list.splice(list.findIndex((other) => other.path === payload.previousPath), 1);
      }
      listOf(payload.root).push(entry);
      return { ...result, entry, root: payload.root };
    },
  };
  const api = {
    getSandboxOverview: async () => clone(current),
    getChatConfiguration: async () => ({ tools: [], workspaceSettings: {} }),
    getPythonState: async () => ({ available: true, found: true, command: 'python3', version: '3.13' }),
    onToolPermissionsChanged: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    checkProgramFiles: async () => ({ ok: true, files: {} }),
    async resolveAllowanceProgram(text) {
      return text === 'ms-todo-cli' ? { ok: true, path: TOOL, name: 'ms-todo-cli' } : { ok: false, error: { key: 'permissions.allowance.error.programNotFound', params: { program: text } } };
    },
    chooseAllowanceFolder: async () => ({ ok: true, path: CACHE }),
    readFile: async () => ({ content: '' }),
    writeFile: async () => ({ ok: true }),
    readKnowledgeFile: async () => ({ content: '', size: 0, path: '/x/commands-user', location: '' }),
    writeKnowledgeFile: async () => ({ ok: true }),
  };
  const dialog = initProgramAllowanceDialog({ api, toolPermissions });
  const host = createFileViewHost({
    api, getWorkspaceRoot: () => root, openFile: async () => ({ ok: true }), openSettings: () => {}, dialogs: { programAllowance: () => dialog },
  });
  t.after(async () => {
    host.dispose();
    dom.cleanup();
    await dom.window.happyDOM.close();
  });
  const doc = dom.document;
  const $ = (id) => doc.getElementById(id);
  const settle = async () => { for (let i = 0; i < 5; i += 1) await wait(2); };
  await host.openKnowledge({ kind: 'commands', source: 'user', name: '' });
  await settle();
  return {
    dom, doc, sent, $,
    row: () => [...doc.querySelectorAll('.rule-entry')].find((node) => node.querySelector('.rule-entry__name').textContent === 'ms-todo-cli'),
    async add() { doc.querySelector('[data-focus-key="add:programs"]').focus(); doc.querySelector('[data-focus-key="add:programs"]').click(); await settle(); },
    async edit() { doc.querySelector(`[data-focus-key="name:global:${TOOL}"]`).click(); await settle(); },
    overlayOpen: () => !$('program-allowance-overlay').classList.contains('hidden'),
    async setOverview(next) { current = clone(next); notify(); await settle(); },
  };
}

test('adding: every workspace is preselected; the program is looked up, bad hosts are named, main gets the whole entry', async (t) => {
  const page = await mount(t, { answers: [{ ok: false, code: 'cancelled' }, { ok: true }] });
  const { $, dom } = page;
  await page.add();
  assert.equal(page.overlayOpen(), true);
  assert.equal($('dialog-program-allowance-title').textContent, 'Add program');
  assert.equal(dom.document.activeElement, $('allowance-field-program'));
  // Opened from the global list: every workspace is preselected (#1583).
  assert.equal($('allowance-scope-global').checked, true);
  assert.equal($('allowance-trustd-group').hidden, false, 'macOS offers the certificate check');

  $('allowance-field-program').value = 'ms-todo-cli';
  $('allowance-field-program').dispatchEvent(new dom.window.Event('input'));
  assert.equal($('allowance-program-status').textContent, 'Looking in your shell…');
  await wait(350);
  await flush();
  assert.equal($('allowance-program-status').textContent, 'Found in your shell: ~/.ai-workplace/bin/ms-todo-cli');

  $('allowance-field-domains').value = 'graph.microsoft.com bad_host';
  $('btn-program-allowance-save').click();
  await flush();
  assert.equal($('allowance-domains-invalid').textContent, 'Not a host name: bad_host');
  assert.equal(page.sent.length, 0);

  $('allowance-field-domains').value = 'graph.microsoft.com\nlogin.microsoftonline.com';
  $('allowance-field-domains').dispatchEvent(new dom.window.Event('input'));
  assert.equal($('allowance-domains-invalid').classList.contains('hidden'), true, 'a fix clears the complaint at once');
  $('btn-allowance-folder-add').click();
  await flush();
  assert.equal($('allowance-folder-list').querySelector('.allowance-folder__path').textContent, '~/Library/Application Support/ms-todo');
  $('allowance-field-trustd').checked = true;

  // The native dialog was cancelled: the form stays as it was.
  $('btn-program-allowance-save').click();
  await flush();
  assert.equal(page.overlayOpen(), true);
  assert.equal($('allowance-form-error').classList.contains('hidden'), true);
  assert.deepEqual(page.sent[0], {
    program: 'ms-todo-cli',
    domains: ['graph.microsoft.com', 'login.microsoftonline.com'],
    writePaths: [CACHE],
    readPaths: [],
    trustd: true,
    credentials: [],
    variables: [],
    script: false,
    scope: 'global',
    root: null,
    previousPath: null,
    previousScope: undefined,
    previousRoot: null,
  });

  // The open folder can still be chosen in the dialog.
  $('allowance-scope-workspace').checked = true;
  $('btn-program-allowance-save').click();
  await wait(5);
  await flush();
  assert.equal(page.sent[1].scope, 'workspace');
  assert.equal(page.sent[1].root, OPEN);
  assert.equal(page.overlayOpen(), false);
});

test('closed or saved, the dialog hands the keyboard back to the list', async (t) => {
  const page = await mount(t);
  const inList = () => page.doc.querySelector('.memory-view').contains(page.doc.activeElement);
  await page.add();
  page.$('dialog-program-allowance').dispatchEvent(new page.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await wait(5);
  const cancelled = inList();
  await page.add();
  page.$('allowance-field-program').value = 'ms-todo-cli';
  page.$('btn-program-allowance-save').click();
  await wait(20);
  assert.equal(page.overlayOpen(), false);
  assert.deepEqual({ cancelled, saved: inList() }, { cancelled: true, saved: true });
});

test('from the global list the dialog preselects every workspace; without a folder it offers nothing else', async (t) => {
  const page = await mount(t, { overview: overviewWith({ activeRoot: null, workspaces: [] }), root: null });
  const { $ } = page;
  await page.add();
  assert.equal($('allowance-scope-global').checked, true);
  assert.equal($('allowance-scope-workspace').disabled, true);
  assert.equal($('allowance-scope-desc').textContent, 'Open a folder to choose it.');
  assert.equal($('allowance-scope-root').hidden, true);
});

test('editing starts from the entry in its scope; a refusal from main is shown in the dialog', async (t) => {
  const refusal = { ok: false, error: { key: 'permissions.allowance.error.folderTooBroad', params: { folder: '/Users/u' } } };
  const page = await mount(t, { answers: [refusal] });
  const { $, dom } = page;
  await page.edit();
  assert.equal($('dialog-program-allowance-title').textContent, 'Allowance for ms-todo-cli');
  assert.equal($('allowance-field-program').value, TOOL);
  assert.equal($('allowance-field-domains').value, 'graph.microsoft.com');
  assert.equal($('allowance-field-trustd').checked, true);
  assert.equal($('allowance-scope-global').checked, true);
  // #1558: editing opens the overview, so the focus lands on its first row,
  // not in a field that stands behind a closed one.
  assert.equal(dom.document.activeElement, $('allowance-perm-domains').querySelector('summary'));

  $('allowance-perm-folders').open = true;
  $('allowance-folder-list').querySelector('.allowance-folder__remove').click();
  assert.equal($('allowance-folders-none').hidden, false);
  $('btn-program-allowance-save').focus();
  $('btn-program-allowance-save').click();
  focusFixup(dom.document);
  await flush();
  assert.equal(page.sent[0].previousPath, TOOL);
  assert.equal(page.sent[0].previousScope, 'global');
  assert.equal(page.sent[0].previousRoot, null);
  assert.deepEqual(page.sent[0].writePaths, []);
  assert.equal(page.overlayOpen(), true);
  assert.equal($('allowance-form-error').textContent, '/Users/u is too broad: your home folder and everything above it stay closed.');
  // CR-B13-03: the refused save leaves the focus on Save, inside the dialog.
  assert.equal(dom.document.activeElement, $('btn-program-allowance-save'));

  // Escape closes the dialog only.
  $('dialog-program-allowance').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(page.overlayOpen(), false);
  await wait(5);
});

test('editing opens as an overview: every row closed, each saying what is set (#1558)', async (t) => {
  const page = await mount(t);
  const { $ } = page;
  await page.edit();
  const rows = ['allowance-perm-domains', 'allowance-perm-folders', 'allowance-perm-reads',
    'allowance-trustd-group', 'allowance-credentials-group'];
  assert.deepEqual(rows.map((id) => $(id).open), [false, false, false, false, false]);
  // The first entry in full, so the row says which one — not just how many.
  assert.equal($('allowance-summary-domains').textContent, 'graph.microsoft.com');
  assert.equal($('allowance-summary-folders').textContent, '~/Library/Application Support/ms-todo');
  assert.equal($('allowance-summary-reads').textContent, 'None');
  assert.equal($('allowance-summary-credentials').textContent, 'None');
  // Weaker isolation carries the warning colour, and the words with it.
  assert.equal($('allowance-summary-trustd').textContent, 'Through macOS');
  assert.equal($('allowance-summary-trustd').querySelector('.allowance-perm__badge') !== null, true);

  // A second domain is counted, and switching the check off says so at once.
  $('allowance-perm-domains').open = true;
  $('allowance-field-domains').value = 'graph.microsoft.com\nlogin.microsoftonline.com';
  $('allowance-field-domains').dispatchEvent(new page.dom.window.Event('input', { bubbles: true }));
  assert.equal($('allowance-summary-domains').textContent, 'graph.microsoft.com+1');
  $('allowance-field-trustd').checked = false;
  $('allowance-field-trustd').dispatchEvent(new page.dom.window.Event('change', { bubbles: true }));
  assert.equal($('allowance-summary-trustd').textContent, 'Off');
});

test('adding opens every row: there is nothing to summarise yet (#1558)', async (t) => {
  const page = await mount(t);
  const { $ } = page;
  await page.add();
  assert.deepEqual(
    ['allowance-perm-domains', 'allowance-perm-folders', 'allowance-perm-reads', 'allowance-credentials-group']
      .map((id) => $(id).open),
    [true, true, true, true],
  );
});

test('credentials: proposed for the program, refused at the field, sent as typed — and never read back once saved (#1262)', async (t) => {
  const page = await mount(t);
  const { $, dom } = page;
  const doc = dom.document;
  const rows = () => [...$('allowance-credential-list').querySelectorAll('.allowance-credential')];
  const field = (row, name) => row.querySelector(`[data-field="${name}"]`);
  const typeInto = (input, value) => {
    input.value = value;
    input.dispatchEvent(new dom.window.Event('input'));
  };

  await page.add();
  assert.equal(rows().length, 0);
  assert.equal($('allowance-credentials-head').hidden, true);
  assert.equal($('allowance-credentials-warning').hidden, true, 'the guidance comes with the first token');
  typeInto($('allowance-field-program'), 'gh');
  $('allowance-field-domains').value = 'api.github.com';

  $('btn-allowance-credential-add').click();
  const [row] = rows();
  assert.equal(field(row, 'name').value, 'GH_TOKEN', 'the variable gh reads');
  assert.equal(field(row, 'value').type, 'password');
  assert.equal(doc.activeElement, field(row, 'value'), 'what is left to type is the token');
  assert.equal($('allowance-credentials-head').hidden, false);
  assert.equal($('allowance-credentials-warning').hidden, false);
  assert.equal(field(row, 'remove').getAttribute('aria-label'), 'Remove GH_TOKEN');

  // Refused: said under the rows, the field marked and focused; nothing goes to main.
  typeInto(field(row, 'name'), 'PATH');
  $('btn-program-allowance-save').click();
  await flush();
  assert.equal(page.sent.length, 0);
  assert.equal($('allowance-credentials-error').textContent, 'PATH is set by the shell or the sandbox and cannot carry a credential.');
  assert.equal(doc.activeElement, field(rows()[0], 'name'));
  assert.equal(field(rows()[0], 'name').getAttribute('aria-invalid'), 'true');
  assert.equal(field(rows()[0], 'name').getAttribute('aria-describedby'), 'allowance-credentials-error');
  typeInto(field(rows()[0], 'name'), 'GH_TOKEN');
  assert.equal($('allowance-credentials-error').classList.contains('hidden'), true, 'a fix clears the complaint');
  $('btn-program-allowance-save').click();
  await flush();
  assert.equal($('allowance-credentials-error').textContent, 'Enter the token for GH_TOKEN.');
  assert.equal(doc.activeElement, field(rows()[0], 'value'));

  typeInto(field(rows()[0], 'value'), ' ghp_new_token_value \n');
  $('btn-program-allowance-save').click();
  await wait(5);
  await flush();
  assert.deepEqual(page.sent[0].credentials, [{ name: 'GH_TOKEN', value: 'ghp_new_token_value' }]);
  assert.equal(page.overlayOpen(), false);
  assert.equal(doc.body.innerHTML.includes('ghp_new_token_value'), false, 'a typed token stays nowhere once the dialog is gone');
});

test('credentials: a saved one is masked; it can be renamed, replaced, kept or removed (#1262)', async (t) => {
  const saved = { ...TODO, credentials: [{ name: 'TODO_TOKEN', id: '11111111-aaaa-4aaa-8aaa-111111111111' }] };
  const page = await mount(t, { overview: overviewWith({ global: { programs: [saved], hosts: [] } }) });
  const { $, dom } = page;
  const doc = dom.document;
  const rows = () => [...$('allowance-credential-list').querySelectorAll('.allowance-credential')];
  const field = (row, name) => row.querySelector(`[data-field="${name}"]`);

  assert.match(page.row().textContent, /1 secret/, 'the row says that there is one');
  await page.edit();
  const [row] = rows();
  assert.equal(field(row, 'name').value, 'TODO_TOKEN');
  assert.equal(field(row, 'value'), null, 'no field holds the saved value');
  assert.equal(row.querySelector('.allowance-credential__masked').getAttribute('aria-hidden'), 'true');
  assert.equal(row.querySelector('.allowance-credential__note').textContent, 'Stored encrypted, not shown again');
  assert.equal(field(row, 'replace').getAttribute('aria-label'), 'Replace the token in TODO_TOKEN');

  field(row, 'replace').click();
  assert.equal(doc.activeElement, field(rows()[0], 'value'));
  assert.equal(field(rows()[0], 'keep').getAttribute('aria-label'), 'Keep the saved token in TODO_TOKEN');
  field(rows()[0], 'keep').click();
  assert.equal(doc.activeElement, field(rows()[0], 'replace'));

  // Removing one moves the focus to the next row, the last one to Add.
  $('btn-allowance-credential-add').click();
  assert.equal(field(rows()[1], 'name').value, 'MS_TODO_CLI_TOKEN', 'a program without a known variable gets <PROGRAM>_TOKEN');
  field(rows()[0], 'remove').click();
  assert.equal(rows().length, 1);
  assert.equal(doc.activeElement, field(rows()[0], 'remove'));
  field(rows()[0], 'remove').click();
  assert.equal(doc.activeElement, $('btn-allowance-credential-add'));
  assert.equal($('allowance-credentials-warning').hidden, true);
  $('btn-program-allowance-save').click();
  await wait(5);
  await flush();
  assert.deepEqual(page.sent[0].credentials, [], 'removed: main stores none and drops the secret');

  // Renamed, value kept: main gets the id, not a value.
  await page.setOverview(overviewWith({ global: { programs: [saved], hosts: [] } }));
  await page.edit();
  field(rows()[0], 'name').value = 'MS_TODO_TOKEN';
  field(rows()[0], 'name').dispatchEvent(new dom.window.Event('input'));
  assert.equal(field(rows()[0], 'remove').getAttribute('aria-label'), 'Remove MS_TODO_TOKEN', 'the buttons follow the new name');
  $('btn-program-allowance-save').click();
  await wait(5);
  await flush();
  assert.deepEqual(page.sent[1].credentials, [{ name: 'MS_TODO_TOKEN', id: '11111111-aaaa-4aaa-8aaa-111111111111' }]);
});

test('off macOS the dialog does not offer the certificate check', async (t) => {
  const overview = overviewWith({ platform: 'linux' });
  const page = await mount(t, { overview });
  await page.add();
  assert.equal(page.$('allowance-trustd-group').hidden, true);
});

test('variables: a redirect is explained at its row, a refused name is pointed at, both sent as typed (#1554)', async (t) => {
  const page = await mount(t);
  const { $, dom } = page;
  const doc = dom.document;
  const rows = () => [...$('allowance-variable-list').querySelectorAll('.allowance-credential')];
  const field = (row, name) => row.querySelector(`[data-field="${name}"]`);
  const typeInto = (input, value) => {
    input.value = value;
    input.dispatchEvent(new dom.window.Event('input'));
  };

  await page.add();
  assert.equal(rows().length, 0);
  assert.equal($('allowance-variables-head').hidden, true);
  typeInto($('allowance-field-program'), 'glab');

  $('btn-allowance-variable-add').click();
  const [row] = rows();
  assert.equal(doc.activeElement, field(row, 'name'), 'a new row starts at its name');
  assert.equal(field(row, 'value').type, 'text', 'a value is no secret and stays readable');
  assert.equal($('allowance-variables-head').hidden, false);
  assert.equal(field(row, 'note'), null);

  // What the sandbox sets itself gets a note under the row, tied to the value.
  typeInto(field(row, 'name'), 'TMPDIR');
  assert.match(field(row, 'note').textContent, /^TMPDIR is set by the sandbox for every run\./);
  assert.equal(field(row, 'value').getAttribute('aria-describedby'), field(row, 'note').id);
  assert.equal(field(row, 'remove').getAttribute('aria-label'), 'Remove TMPDIR');

  // Refused: said under the rows, the field marked and focused; nothing goes to main.
  typeInto(field(row, 'name'), 'PATH');
  assert.equal(field(row, 'note'), null, 'the note follows the name');
  typeInto(field(row, 'value'), '/evil');
  $('btn-program-allowance-save').click();
  await flush();
  assert.equal(page.sent.length, 0);
  assert.equal($('allowance-variables-error').textContent, 'PATH decides how a program starts and cannot be set here.');
  assert.equal(doc.activeElement, field(rows()[0], 'name'));
  assert.equal(field(rows()[0], 'name').getAttribute('aria-invalid'), 'true');
  typeInto(field(rows()[0], 'name'), 'TMPDIR');
  assert.equal($('allowance-variables-error').classList.contains('hidden'), true, 'a fix clears the complaint');
  typeInto(field(rows()[0], 'value'), ' ');
  $('btn-program-allowance-save').click();
  await flush();
  assert.equal($('allowance-variables-error').textContent, 'Enter the value for TMPDIR.');
  assert.equal(doc.activeElement, field(rows()[0], 'value'));

  typeInto(field(rows()[0], 'value'), ' ./.agents/tmp ');
  $('btn-program-allowance-save').click();
  await wait(5);
  await flush();
  assert.deepEqual(page.sent[0].variables, [{ name: 'TMPDIR', value: './.agents/tmp' }]);
});

test('variables: a saved one comes back editable and is summed up in its row (#1554)', async (t) => {
  const saved = { ...TODO, variables: [{ name: 'TMPDIR', value: './.agents/tmp' }] };
  const page = await mount(t, { overview: overviewWith({ global: { programs: [saved], hosts: [] } }) });
  const { $, dom } = page;
  const rows = () => [...$('allowance-variable-list').querySelectorAll('.allowance-credential')];
  const field = (row, name) => row.querySelector(`[data-field="${name}"]`);

  await page.edit();
  assert.equal(field(rows()[0], 'name').value, 'TMPDIR');
  assert.equal(field(rows()[0], 'value').value, './.agents/tmp');
  // Closed on edit, the row says what is set (#1558).
  assert.equal($('allowance-variables-group').open, false);
  assert.equal($('allowance-summary-variables').textContent, 'TMPDIR=./.agents/tmp');
  $('allowance-variables-group').open = true;
  field(rows()[0], 'remove').click();
  assert.equal(rows().length, 0);
  assert.equal($('allowance-summary-variables').textContent, 'None');
  assert.equal(dom.document.activeElement, $('btn-allowance-variable-add'));
  $('btn-program-allowance-save').click();
  await wait(5);
  await flush();
  assert.deepEqual(page.sent[0].variables, []);
});
