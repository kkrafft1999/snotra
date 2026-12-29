// The dialog of an MCP server on the real markup (#109, #1696): it opens from
// the lists of the kit, which are tested in tool-lists-dom.test.js. Checked
// here is what the form sends — and above all that a stored secret neither
// reaches the renderer nor is lost on saving.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush, focusFixup } = require('./helpers/dom.js');

const TOKEN_PLACEHOLDER = '••••••••••••';

function catalogue(overrides = {}) {
  return {
    servers: [
      {
        id: 'github',
        label: 'GitHub',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        cwd: null,
        enabled: true,
        disabledTools: ['delete_repository'],
        env: [
          { key: 'GITHUB_TOKEN', secret: true, hasValue: true },
          { key: 'LANG', secret: false, hasValue: true, value: 'de_DE' },
        ],
      },
      { id: 'files', label: 'Files', command: 'npx', args: [], cwd: null, enabled: false, disabledTools: [], env: [] },
    ],
    connections: [
      { serverId: 'github', state: 'ready', toolCount: 2, toolNames: ['search', 'delete_repository'], error: '', stderr: '' },
      { serverId: 'files', state: 'stopped', toolCount: 0, toolNames: [], error: '', stderr: '' },
    ],
    skippedTools: [],
    ...overrides,
  };
}

async function mount(apiOverrides = {}, data = null) {
  setupRendererDom();
  const { initMcpServerDialogs } = await importRenderer('components', 'McpServerDialogs.js');
  const calls = [];
  const api = {
    getMcpCatalog: async () => data || catalogue(),
    saveMcpServer: async (payload) => { calls.push(['save', payload]); return { ok: true, ...catalogue() }; },
    deleteMcpServer: async (id) => { calls.push(['delete', id]); return { ok: true, ...catalogue() }; },
    setWorkspaceScope: async (request) => { calls.push(['scope', request]); return { ok: true }; },
    testMcpServer: async (id) => { calls.push(['test', id]); return { ok: true, status: { serverId: id, state: 'ready' }, tools: ['search'] }; },
    ...apiOverrides,
  };
  const dialogs = initMcpServerDialogs({ api });
  /** What a name in the list does; without an id, *Set up a server*. */
  const open = async (id = '', more = {}) => { const opened = await dialogs.open({ id, ...more }); await flush(); return opened; };
  return { dialogs, open, api, calls };
}

const byId = (id) => document.getElementById(id);
const isOpen = () => !byId('mcp-server-overlay').classList.contains('hidden');
const envRows = () => [...document.querySelectorAll('#mcp-env-list .mcp-env-row')];
/** The three controls of an environment row. */
const envFields = (row) => ({
  key: row.querySelector('.mcp-env-row__key'),
  value: row.querySelector('.mcp-env-row__value'),
  secret: row.querySelector('.mcp-env-row__secret input[type="checkbox"]'),
});
/** Typing as the browser reports it: the value changes, then `input` fires. */
function type(input, text) {
  input.value = text;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}
async function save() {
  byId('btn-mcp-server-save').click();
  await flush();
}

async function editGithub(apiOverrides) {
  const mounted = await mount(apiOverrides);
  await mounted.open('github');
  return mounted;
}

test('the dialog shows a server without showing its secret', async () => {
  const { open } = await mount();
  assert.equal(isOpen(), false);
  assert.equal(await open('github'), true);
  assert.equal(isOpen(), true);
  assert.equal(byId('dialog-mcp-server-title').textContent, 'Edit MCP server');
  assert.equal(byId('mcp-field-id').value, 'github');
  // The identifier is part of the tools' names and cannot be changed later.
  assert.equal(byId('mcp-field-id').disabled, true);
  assert.equal(byId('mcp-field-args').value, '-y @modelcontextprotocol/server-github');
  assert.equal(envRows().length, 2);
  const { value } = envFields(envRows()[0]);
  assert.equal(value.value, TOKEN_PLACEHOLDER, 'a placeholder only, never the value');
  assert.equal(value.dataset.keep, 'true');
});

test('a server that is gone, or a list that cannot be read, opens nothing and says so to the caller', async () => {
  const { open } = await mount();
  assert.equal(await open('nowhere'), false);
  const broken = await mount({ getMcpCatalog: async () => { throw new Error('EACCES'); } });
  assert.equal(await broken.open('github'), false);
  assert.equal(await broken.open(), false);
  assert.equal(await broken.dialogs.openImport(), false);
  assert.equal(isOpen(), false);
});

test('the opener is told once when the dialog closes, saved or not (#1696)', async () => {
  const { open } = await mount();
  let closed = 0;
  const onClosed = () => { closed += 1; };
  await open('github', { onClosed });
  byId('btn-mcp-server-cancel').click();
  assert.equal(closed, 1);
  await open('github', { onClosed });
  await save();
  assert.equal(closed, 2);
  await open('github', { onClosed });
  byId('btn-mcp-server-delete').click();
  await flush();
  assert.equal(closed, 3);
  assert.equal(isOpen(), false);
});

async function setUpHere(apiOverrides = {}) {
  const mounted = await mount(apiOverrides);
  await mounted.open('', { only: { root: '/ws' } });
  type(byId('mcp-field-id'), 'desk');
  type(byId('mcp-field-command'), 'desk-mcp');
  await save();
  return mounted;
}

test('set up from a workspace, a server is saved unused and switched on there alone (#1696)', async () => {
  const { calls, open } = await setUpHere();
  assert.deepEqual(calls.map(([kind, request]) => [kind, request.enabled ?? request.scope]), [['save', false], ['scope', 'here']]);
  assert.equal(calls[0][1].create, true);
  assert.deepEqual(calls[1][1], { root: '/ws', kind: 'mcpServers', names: ['desk'], scope: 'here' });
  assert.equal(isOpen(), false);
  await open('', { only: { root: '/ws' } });
  const here = byId('dialog-mcp-server-title').textContent;
  await open('');
  assert.notEqual(byId('dialog-mcp-server-title').textContent, here, 'the title says for whom');
  type(byId('mcp-field-id'), 'desk');
  type(byId('mcp-field-command'), 'desk-mcp');
  await save();
  assert.equal(calls.at(-1)[1].enabled, true, 'set up globally it is in every workspace');
});

test('a server that could not be switched on for its workspace goes again, so that saving is a new try (#1696)', async () => {
  const { calls } = await setUpHere({ setWorkspaceScope: async () => ({ ok: false, error: { key: 'settings.error.workspaceScope.unknownRoot' } }) });
  assert.deepEqual(calls.map(([kind]) => kind), ['save', 'delete']);
  assert.equal(calls[1][1], 'desk');
  assert.equal(isOpen(), true);
  assert.match(byId('mcp-form-error').textContent, /does not know this workspace/);
});

test('the same where main gave no answer at all', async () => {
  const { calls } = await setUpHere({ setWorkspaceScope: async () => { throw new Error('gone'); } });
  assert.equal(byId('mcp-form-error').textContent, 'The server could not be saved.');
  assert.deepEqual(calls.map(([kind]) => kind), ['save', 'delete'], 'else the next try is refused: the identifier is taken');
});

test('one that could not be saved is neither switched on nor removed', async () => {
  const { calls } = await setUpHere({ saveMcpServer: async () => ({ ok: false, errors: ['The command is missing.'] }) });
  assert.deepEqual(calls, []);
  assert.equal(byId('mcp-form-error').textContent, 'The command is missing.');
});

test('an untouched secret goes out as keep, never as a value', async () => {
  const { calls, open } = await mount();
  await open('github');

  byId('mcp-field-label').value = 'GitHub (work)';
  await save();

  const [, payload] = calls[0];
  assert.equal(payload.label, 'GitHub (work)');
  assert.deepEqual(payload.env.GITHUB_TOKEN, { secret: true, keep: true });
});

test('typing into the field really replaces the secret', async () => {
  const { calls, open } = await mount();
  await open('github');

  const { value: field } = envFields(envRows()[0]);
  // The focus empties the placeholder: nobody types into the dots.
  field.focus();
  assert.equal(field.value, '');
  type(field, 'ghp_new');

  await save();
  assert.deepEqual(calls[0][1].env.GITHUB_TOKEN, { secret: true, value: 'ghp_new' });
});

test('arguments are read from one line, quotes hold together', async () => {
  const { calls, open } = await mount();
  await open();

  byId('mcp-field-id').value = 'fresh';
  byId('mcp-field-command').value = 'uvx';
  byId('mcp-field-args').value = '--from "my package" server';
  await save();

  assert.deepEqual(calls[0][1].args, ['--from', 'my package', 'server']);
  assert.equal(calls[0][1].enabled, true, 'a new server is in use');
});

test('a new server can neither be tested nor removed', async () => {
  const { open } = await mount();
  await open();
  assert.equal(byId('btn-mcp-server-delete').classList.contains('hidden'), true);
  assert.equal(byId('btn-mcp-server-test').classList.contains('hidden'), true);
  assert.equal(byId('mcp-field-id').disabled, false);
});

// Since #449 a tool has one switch, in the lists. The dialog lists no tools, and
// a save leaves no per-server deselection behind.
test('the dialog has no tool list, and saving stores no per-server deselection (#449)', async () => {
  const { calls, open } = await mount();
  await open('github');
  assert.equal(byId('mcp-tools-list') === null, true);
  await save();
  assert.deepEqual(calls[0][1].disabledTools, []);
});

test('a failure to save keeps the dialog open and names the reason', async () => {
  const { open } = await mount({ saveMcpServer: async () => ({ ok: false, errors: ['The command is missing.'] }) });
  await open();
  await save();

  assert.equal(isOpen(), true);
  const error = byId('mcp-form-error');
  assert.equal(error.classList.contains('hidden'), false);
  assert.equal(error.textContent, 'The command is missing.');
});

test('the connection test shows its result and the tools', async () => {
  const { calls, open } = await mount();
  await open('github');
  byId('btn-mcp-server-test').click();
  await flush();

  assert.deepEqual(calls[0], ['test', 'github']);
  const result = byId('mcp-test-result').textContent;
  assert.match(result, /Connected — 1 tool found\./);
  assert.match(result, /search/);
});

test('a failed test shows the message and what the server wrote', async () => {
  const { open } = await mount({
    testMcpServer: async () => ({
      ok: true,
      status: { state: 'failed', error: 'The server ended (code 3).', stderr: 'JIRA_URL is missing.' },
      tools: [],
    }),
  });
  await open('github');
  byId('btn-mcp-server-test').click();
  await flush();

  const box = byId('mcp-test-result');
  assert.match(box.textContent, /The server ended/);
  assert.match(box.querySelector('pre').textContent, /JIRA_URL is missing/);
});

test('variables can be added and removed', async () => {
  const { calls, open } = await mount();
  await open('github');

  byId('btn-mcp-env-add').click();
  await flush();
  const list = envRows();
  assert.equal(list.length, 3);
  const { key, value } = envFields(list[2]);
  key.value = 'FRESH';
  value.value = 'x';

  // The row in plain text goes again.
  list[1].querySelector('.settings-dialog__icon-close').click();
  await save();

  const env = calls[0][1].env;
  assert.deepEqual(Object.keys(env).sort(), ['FRESH', 'GITHUB_TOKEN']);
  assert.deepEqual(env.FRESH, { secret: true, value: 'x' });
});

test('Escape closes the dialog', async () => {
  const { open } = await mount();
  await open('github');
  assert.equal(isOpen(), true);

  const event = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
  byId('dialog-mcp-server').dispatchEvent(event);
  await flush();
  assert.equal(isOpen(), false);
});

// --- CR-B14-02: a stored secret survives focus, rename and untick ---

test('focus and blur on a stored secret leave it stored (CR-B14-02)', async () => {
  const { calls } = await editGithub();
  const { value } = envFields(envRows()[0]);

  value.focus();
  assert.equal(value.value, '', 'the field empties for typing');
  assert.equal(value.placeholder, 'stored — type to replace');
  value.blur();
  assert.equal(value.value, TOKEN_PLACEHOLDER, 'nothing typed — the placeholder is back');
  assert.equal(value.dataset.keep, 'true');

  // Tab through the field to Save, or click into it and save straight away:
  // both keep the token.
  value.focus();
  await save();
  assert.deepEqual(calls[0][1].env.GITHUB_TOKEN, { secret: true, keep: true });
});

test('typing and erasing again keeps the stored secret as well (CR-B14-02)', async () => {
  const { calls } = await editGithub();
  const { key, value } = envFields(envRows()[0]);
  value.focus();
  type(value, 'g');
  assert.equal(value.dataset.keep, undefined);
  type(value, '');
  value.blur();
  assert.equal(value.dataset.keep, 'true');
  assert.equal(key.value, 'GITHUB_TOKEN');

  await save();
  assert.deepEqual(calls[0][1].env.GITHUB_TOKEN, { secret: true, keep: true });
});

test('a kept row locks its name and its secret box, and says why (CR-B14-02)', async () => {
  await editGithub();
  const { key, value, secret } = envFields(envRows()[0]);
  assert.equal(key.readOnly, true);
  assert.equal(secret.disabled, true);
  assert.equal(secret.checked, true);
  for (const node of [key, secret]) assert.equal(node.getAttribute('aria-describedby'), 'mcp-env-hint');
  assert.match(byId('mcp-env-hint').textContent, /enter the value again/);

  // A new value unlocks both: now there is something to rename or to store
  // in plain text.
  value.focus();
  type(value, 'ghp_new');
  assert.equal(key.readOnly, false);
  assert.equal(secret.disabled, false);
  assert.equal(key.hasAttribute('aria-describedby'), false);
});

test('renaming a row with a new value sends the new name with the value (CR-B14-02)', async () => {
  const { calls } = await editGithub();
  const { key, value, secret } = envFields(envRows()[0]);
  value.focus();
  type(value, 'ghp_new');
  value.blur();
  key.value = 'GITHUB_PERSONAL_ACCESS_TOKEN';
  secret.click();

  await save();
  const { env } = calls[0][1];
  assert.deepEqual(env.GITHUB_PERSONAL_ACCESS_TOKEN, { secret: false, value: 'ghp_new' });
  assert.equal('GITHUB_TOKEN' in env, false);
});

test('a stored row whose name was changed behind its back still keeps its own name (CR-B14-02)', async () => {
  const { calls } = await editGithub();
  // The field is read-only; a programmatic change must not move the keep
  // onto a name main has nothing stored under.
  envFields(envRows()[0]).key.value = 'GITHUB_PAT';
  await save();
  assert.deepEqual(calls[0][1].env, {
    GITHUB_TOKEN: { secret: true, keep: true },
    LANG: { secret: false, value: 'de_DE' },
  });
});

test('the value is masked while "secret" is ticked, and never spell-checked (CR-B14-02)', async () => {
  await editGithub();
  const [stored, plain] = envRows().map(envFields);
  assert.equal(stored.value.type, 'password');
  assert.equal(plain.value.type, 'text', 'a plain value stays readable');

  byId('btn-mcp-env-add').click();
  const fresh = envFields(envRows()[2]);
  assert.equal(fresh.secret.checked, true, 'secret is the default');
  assert.equal(fresh.value.type, 'password');
  fresh.secret.click();
  assert.equal(fresh.value.type, 'text');
  fresh.secret.click();
  assert.equal(fresh.value.type, 'password');

  for (const field of [stored, plain, fresh]) {
    for (const input of [field.key, field.value]) {
      assert.equal(input.spellcheck, false);
      assert.equal(input.getAttribute('autocomplete'), 'off');
    }
  }
});

// --- CR-B14-03: add does not replace, edit does not reshape the arguments ---

test('"Add server" asks main to refuse a taken id and shows the refusal in the form (CR-B14-03)', async () => {
  const calls = [];
  const { open } = await mount({
    saveMcpServer: async (payload) => {
      calls.push(payload);
      const refusal = { key: 'mcp.error.idExists', params: { id: 'github' } };
      return payload.create && payload.id === 'github'
        ? { ok: false, error: refusal, errors: [refusal] }
        : { ok: true, ...catalogue() };
    },
  });
  await open();
  byId('mcp-field-id').value = 'GitHub';
  byId('mcp-field-command').value = 'npx';
  await save();

  assert.equal(calls[0].create, true);
  assert.equal(isOpen(), true);
  assert.equal(byId('mcp-form-error').textContent,
    'A server \u201cgithub\u201d already exists. Choose another identifier, or edit that server.');
});

test('saving an edited server replaces it and sends no create flag (CR-B14-03)', async () => {
  const { calls } = await editGithub();
  await save();
  assert.equal('create' in calls[0][1], false);
});

test('editing only the label leaves the arguments exactly as stored (CR-B14-03)', async () => {
  const args = ['--json', '{"a": 1}', '--prefix', '', 'C:\\srv\\x'];
  const data = catalogue();
  data.servers[0].args = args;
  const calls = [];
  const { open } = await mount({
    getMcpCatalog: async () => data,
    saveMcpServer: async (payload) => { calls.push(['save', payload]); return { ok: true, ...data }; },
  });
  await open('github');
  byId('mcp-field-label').value = 'GitHub (work)';
  await save();
  assert.deepEqual(calls[0][1].args, args);

  // An edited line is read back with the same rules it was written with.
  await open('github');
  const field = byId('mcp-field-args');
  field.value += ' --extra';
  await save();
  assert.deepEqual(calls[1][1].args, [...args, '--extra']);
});

// --- CR-B14-04: busy state, stale answers, rejected calls ---

/** A promise the test settles by hand — a request that is still running. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('a test answer after Cancel does not reach the next dialog (CR-B14-04)', async () => {
  const pending = deferred();
  const { open } = await mount({
    testMcpServer: () => pending.promise,
  });
  await open('github');
  byId('btn-mcp-server-test').click();
  await flush();
  byId('btn-mcp-server-cancel').click();
  await open('files');
  assert.equal(byId('mcp-field-id').value, 'files');
  assert.equal(byId('btn-mcp-server-test').hasAttribute('aria-disabled'), false,
    'the new dialog is not busy with the old test');

  pending.resolve({ ok: true, status: { serverId: 'github', state: 'ready' }, tools: ['a', 'b', 'c'] });
  await flush();
  await flush();
  assert.equal(byId('mcp-test-result').textContent, '', 'the files dialog shows nothing of it');
});

test('a save answer does not close a newer dialog (CR-B14-04)', async () => {
  const pending = deferred();
  const { open } = await mount({ saveMcpServer: () => pending.promise });
  await open('github');
  await save();
  byId('btn-mcp-server-cancel').click();
  await open('files');
  byId('mcp-field-label').value = 'Typed meanwhile';

  pending.resolve({ ok: true, ...catalogue() });
  await flush();
  assert.equal(isOpen(), true, 'the newer dialog stays open');
  assert.equal(byId('mcp-field-label').value, 'Typed meanwhile');
});

test('Test, Save and Remove are inert while a request runs (CR-B14-04)', async () => {
  const pending = deferred();
  const calls = [];
  const { open } = await mount({
    saveMcpServer: (payload) => { calls.push(['save', payload.id]); return pending.promise; },
    testMcpServer: async (id) => { calls.push(['test', id]); return { ok: true, status: { state: 'ready' }, tools: [] }; },
    deleteMcpServer: async (id) => { calls.push(['delete', id]); return { ok: true, ...catalogue() }; },
  });
  await open('github');
  const save = byId('btn-mcp-server-save');
  save.focus();
  save.click();
  await flush();
  for (const id of ['btn-mcp-server-save', 'btn-mcp-server-test', 'btn-mcp-server-delete']) {
    const button = byId(id);
    assert.equal(button.getAttribute('aria-disabled'), 'true', id);
    assert.equal(button.disabled, false, `${id} keeps its focusability`);
    button.click();
  }
  await flush();
  focusFixup(document);
  assert.equal(document.activeElement === save, true, 'the pressed button keeps the focus');
  assert.deepEqual(calls, [['save', 'github']], 'no second request while the first runs');
  assert.equal(byId('btn-mcp-server-cancel').hasAttribute('aria-disabled'), false,
    'Cancel stays live');

  pending.resolve({ ok: false, errors: ['nope'] });
  await flush();
  assert.equal(save.hasAttribute('aria-disabled'), false, 'live again after the answer');
});

test('a rejected save, remove or test shows the failure message (CR-B14-04)', async () => {
  const boom = async () => { throw new Error('EPERM'); };
  const { open } = await mount({ saveMcpServer: boom, deleteMcpServer: boom, testMcpServer: boom });
  await open('github');
  const formError = byId('mcp-form-error');

  await save();
  assert.equal(isOpen(), true);
  assert.equal(formError.textContent, 'The server could not be saved.');

  byId('btn-mcp-server-delete').click();
  await flush();
  assert.equal(formError.textContent, 'The server could not be deleted.');

  byId('btn-mcp-server-test').click();
  await flush();
  const result = byId('mcp-test-result');
  assert.equal(result.textContent, 'The test failed.', 'not left on "Testing …"');
  for (const id of ['btn-mcp-server-save', 'btn-mcp-server-test', 'btn-mcp-server-delete']) {
    assert.equal(byId(id).hasAttribute('aria-disabled'), false, id);
  }
});

// --- CR-B14-07: the focus stays where the user was ---

/** Chromium drops the focus from a removed control; happy-dom does not. */
const fixFocus = () => focusFixup(document, { isLaidOut: (node) => node.isConnected && !node.closest('#mcp-server-overlay.hidden') });

test('removing an environment variable moves the focus to the next, previous or "Add variable" (CR-B14-07)', async () => {
  const { open } = await mount();
  await open('github');
  byId('btn-mcp-env-add').click();
  assert.equal(envRows().length, 3);
  const removeOf = (index) => envRows()[index].querySelector('.settings-dialog__icon-close');

  removeOf(0).focus();
  removeOf(0).click();
  fixFocus();
  assert.equal(document.activeElement === envFields(envRows()[0]).key, true, 'the next row, now first');
  assert.equal(envFields(envRows()[0]).key.value, 'LANG');

  removeOf(1).focus();
  removeOf(1).click();
  fixFocus();
  assert.equal(document.activeElement === envFields(envRows()[0]).key, true, 'no next row — the previous one');

  removeOf(0).focus();
  removeOf(0).click();
  fixFocus();
  assert.equal(envRows().length, 0);
  assert.equal(document.activeElement === byId('btn-mcp-env-add'), true);
});

test('Test connection waits while the form differs from what is saved (CR-B14-09)', async () => {
  const { calls } = await editGithub();
  const btnTest = byId('btn-mcp-server-test');
  const hint = byId('mcp-test-hint');
  const label = byId('mcp-field-label');
  assert.equal(btnTest.hasAttribute('aria-disabled'), false);
  assert.equal(hint.classList.contains('hidden'), true);

  type(label, 'GitHub (work)');
  assert.equal(btnTest.getAttribute('aria-disabled'), 'true');
  assert.equal(btnTest.disabled, false, 'still focusable, so the reason can be read');
  assert.equal(hint.classList.contains('hidden'), false);
  assert.equal(btnTest.getAttribute('aria-describedby'), 'mcp-test-hint');
  assert.match(hint.textContent, /uses the saved configuration/);
  btnTest.click();
  await flush();
  assert.equal(calls.some(([kind]) => kind === 'test'), false, 'nothing is tested against an unsaved form');

  type(label, 'GitHub');
  assert.equal(btnTest.hasAttribute('aria-disabled'), false, 'back to what is saved');
  assert.equal(hint.classList.contains('hidden'), true);

  // A stored secret that is only focused is still what is saved; a new
  // value is not.
  const { value } = envFields(envRows()[0]);
  value.focus();
  assert.equal(btnTest.hasAttribute('aria-disabled'), false);
  type(value, 'ghp_new');
  assert.equal(btnTest.getAttribute('aria-disabled'), 'true');
  // Removing a variable is a change, too.
  type(value, '');
  value.blur();
  envRows()[1].querySelector('.settings-dialog__icon-close').click();
  assert.equal(btnTest.getAttribute('aria-disabled'), 'true');
});

// --- Remote servers (#341) ---------------------------------------------------

function remoteCatalogue() {
  return catalogue({
    servers: [{
      id: 'docs',
      label: 'Docs',
      transport: 'http',
      url: 'https://mcp.example.com/mcp',
      command: '',
      args: [],
      cwd: null,
      enabled: true,
      disabledTools: [],
      knownTools: ['search'],
      env: [],
      headers: [
        { key: 'Authorization', secret: true, hasValue: true },
        { key: 'X-Team', secret: false, hasValue: true, value: 'core' },
      ],
    }],
    connections: [{ serverId: 'docs', state: 'failed', toolCount: 0, toolNames: [], error: { key: 'mcp.http.unauthorized', params: { label: 'Docs' } }, stderr: '' }],
  });
}

const transportInput = (value) => document.querySelector(`#mcp-field-transport input[value="${value}"]`);
const visible = (id) => !byId(id).classList.contains('hidden');
const headerRows = () => [...document.querySelectorAll('#mcp-header-list .mcp-env-row')];

function choose(value) {
  const input = transportInput(value);
  input.checked = true;
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

test('the transport choice is a labelled radio group; Remote shows address and headers instead of the process (#341)', async () => {
  const { open } = await mount();
  await open();
  const group = byId('mcp-field-transport');
  assert.equal(group.getAttribute('role'), 'radiogroup');
  assert.equal(byId(group.getAttribute('aria-labelledby')).textContent, 'Connection');
  assert.equal(transportInput('stdio').checked, true, 'a new server starts as a local process');
  assert.equal(visible('mcp-fields-stdio'), true);
  assert.equal(visible('mcp-fields-http'), false);

  choose('http');
  assert.equal(visible('mcp-fields-stdio'), false);
  assert.equal(visible('mcp-fields-http'), true);
  assert.equal(byId('mcp-field-url').getAttribute('aria-describedby'), 'mcp-url-hint');
});

test('saving a new remote server sends address and headers, secret by default, and no process fields (#341)', async () => {
  const { calls, open } = await mount();
  await open();
  type(byId('mcp-field-id'), 'docs');
  // Typed first, then switched away from: it must not travel along.
  type(byId('mcp-field-command'), 'npx');
  choose('http');
  type(byId('mcp-field-url'), ' https://mcp.example.com/mcp ');
  byId('btn-mcp-header-add').click();
  await flush();
  const [row] = headerRows();
  const fields = envFields(row);
  assert.equal(fields.key.placeholder, 'Authorization');
  assert.equal(fields.key.getAttribute('aria-label'), 'Header name');
  assert.equal(fields.secret.checked, true);
  assert.equal(fields.value.type, 'password');
  type(fields.key, 'Authorization');
  type(fields.value, 'Bearer abc');
  await save();

  const [, payload] = calls.find(([kind]) => kind === 'save');
  assert.equal(payload.transport, 'http');
  assert.equal(payload.url, 'https://mcp.example.com/mcp');
  assert.deepEqual(payload.headers, { Authorization: { secret: true, value: 'Bearer abc' } });
  assert.equal('command' in payload, false);
  assert.equal('env' in payload, false);
  assert.equal(payload.create, true);
});

test('editing a remote server shows it as remote, keeps its secret header and its transport (#341)', async () => {
  const { calls, open } = await mount({}, remoteCatalogue());
  await open('docs');
  assert.equal(transportInput('http').checked, true);
  assert.equal(byId('mcp-field-url').value, 'https://mcp.example.com/mcp');
  const [auth, team] = headerRows().map(envFields);
  assert.equal(auth.value.value, TOKEN_PLACEHOLDER);
  assert.equal(auth.key.readOnly, true);
  assert.equal(auth.key.getAttribute('aria-describedby'), 'mcp-header-hint');
  assert.equal(team.value.value, 'core');
  assert.equal(byId('mcp-endpoint-hint').textContent, '');

  type(byId('mcp-field-label'), 'Documentation');
  await save();
  const [, payload] = calls.find(([kind]) => kind === 'save');
  assert.equal(payload.transport, 'http');
  assert.deepEqual(payload.headers.Authorization, { secret: true, keep: true });
  assert.equal(payload.label, 'Documentation');
});

test('a new address or transport is announced before saving switches the server off (#341)', async () => {
  const { open } = await mount({}, remoteCatalogue());
  await open('docs');
  const hint = byId('mcp-endpoint-hint');
  // A live region that stays in place; what is put into it is said.
  assert.equal(hint.getAttribute('role'), 'status');
  assert.equal(hint.textContent, '');

  type(byId('mcp-field-url'), 'https://other.example.com/mcp');
  assert.match(hint.textContent, /switches the server off/);
  const box = hint.firstElementChild;
  type(byId('mcp-field-url'), 'https://other.example.com/mcp/');
  assert.equal(hint.firstElementChild, box, 'typing on does not say it again');
  type(byId('mcp-field-url'), 'https://mcp.example.com/mcp');
  assert.equal(hint.textContent, '');

  choose('stdio');
  assert.match(hint.textContent, /switches the server off/);
  // Test waits for the save, as for any unsaved change.
  assert.equal(byId('btn-mcp-server-test').getAttribute('aria-disabled'), 'true');
});

// --- The sandbox of a local server (#1272) ---

test('whether a local server is isolated: as its status says, else as it is set up; a remote one has no sandbox (#1272)', async () => {
  const { isolationOf } = await importRenderer('components', 'McpServerDialogs.js');
  const [server] = catalogue().servers;
  const status = { isolated: false, reason: 'off', refusedHosts: [], refusedFiles: [] };
  assert.equal(isolationOf(server, { isolation: status }), status);
  assert.equal(isolationOf(server, null).isolated, true);
  assert.deepEqual([isolationOf({ ...server, command: 'docker' }, null).isolated, isolationOf({ ...server, command: 'docker' }, null).reason], [false, 'container']);
  assert.equal(isolationOf({ ...server, sandbox: { enabled: false } }, null).reason, 'off');
  assert.equal(isolationOf({ id: 'docs', transport: 'http', url: 'https://mcp.example.com' }, null), null);
});

test('"Allow host…" opens the dialog with the refused host in it, unsaved (#1272)', async () => {
  const { calls, open } = await mount();
  await open('github', { addHost: 'api.github.com' });
  const hosts = [...document.querySelectorAll('#mcp-host-list code')].map((c) => c.textContent);
  assert.deepEqual(hosts, ['registry.npmjs.org', 'api.github.com']);
  assert.deepEqual(calls, []);
  await save();
  assert.deepEqual(calls[0][1].sandbox, { enabled: true, hosts: ['api.github.com'], folders: [] });
});

test('switching the sandbox off says what that means; a host that is none is refused by name (#1272)', async () => {
  const { calls, open } = await mount();
  await open('github');
  const state = byId('mcp-sandbox-state');
  assert.doesNotMatch(state.textContent, /Not isolated/);
  const host = byId('mcp-field-host');
  host.value = 'not a host';
  byId('btn-mcp-host-add').click();
  assert.match(byId('mcp-host-error').textContent, /“not a host” is not a host name/);

  const sw = byId('mcp-field-sandbox');
  sw.checked = false;
  sw.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.match(state.textContent, /^Not isolated: the server runs with your full rights/);
  assert.ok(state.querySelector('.mcp-sandbox__warning svg'));
  assert.equal(host.disabled, true);
  await save();
  const [, payload] = calls.find(([kind]) => kind === 'save');
  assert.equal(payload.sandbox.enabled, false);
});

test('a folder comes from the native picker and is checked in main (#1272)', async () => {
  const { calls, open } = await mount({ chooseAllowanceFolder: async () => ({ ok: true, path: '/srv/data' }) });
  await open('github');
  byId('btn-mcp-folder-add').click();
  await flush();
  assert.deepEqual([...document.querySelectorAll('#mcp-folder-list code')].map((c) => c.textContent), ['/srv/data']);
  await save();
  const [, payload] = calls.find(([kind]) => kind === 'save');
  assert.deepEqual(payload.sandbox.folders, ['/srv/data']);
});

// --- What a switch for every workspace sends along ---

test('a server switched on or off keeps all else as stored: secrets, address, headers, sandbox (#341, #1272)', async () => {
  const { mcpServerPayload } = await importRenderer('utils', 'mcp-server-payload.js');
  const local = mcpServerPayload({ ...catalogue().servers[0], sandbox: { enabled: true, hosts: ['api.github.com'], folders: ['/srv/data'] } }, { enabled: false });
  assert.equal(local.enabled, false);
  assert.deepEqual(local.env, { GITHUB_TOKEN: { secret: true, keep: true }, LANG: { secret: false, value: 'de_DE' } }, 'a secret is kept, never sent');
  assert.deepEqual(local.sandbox, { enabled: true, hosts: ['api.github.com'], folders: ['/srv/data'] }, 'never narrowed');
  const remote = mcpServerPayload(remoteCatalogue().servers[0], { enabled: false });
  assert.deepEqual([remote.transport, remote.url, 'command' in remote], ['http', 'https://mcp.example.com/mcp', false]);
  assert.deepEqual(remote.headers, { Authorization: { secret: true, keep: true }, 'X-Team': { secret: false, value: 'core' } });
});
