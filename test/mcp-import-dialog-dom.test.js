// The import of MCP servers on the real markup (#110, #1696); it opens from the
// global list. The parser has its own tests (contracts-mcp-import). Checked
// here: what the preview shows, what unticking does, and above all what is
// really stored and what is not.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const BLOCK = JSON.stringify({
  mcpServers: {
    'Atlassian Jira': {
      command: 'docker',
      args: ['run', '--rm', '-i', 'mcp-atlassian:latest'],
      env: { JIRA_TOKEN: '<your-token>' },
    },
    heise: { command: 'npx', args: ['-y', 'server-heise'], env: { LANG: 'de_DE' } },
    'remote-docs': { type: 'sse', url: 'https://example.com/sse' },
  },
});

function catalogue(overrides = {}) {
  return {
    servers: [
      {
        id: 'github',
        label: 'GitHub',
        command: 'npx',
        args: [],
        cwd: null,
        enabled: true,
        disabledTools: [],
        env: [],
      },
    ],
    connections: [],
    skippedTools: [],
    ...overrides,
  };
}

let dialogs = null;

async function mount(apiOverrides = {}) {
  setupRendererDom();
  const { initMcpServerDialogs } = await importRenderer('components', 'McpServerDialogs.js');
  const saved = [];
  const api = {
    getMcpCatalog: async () => catalogue(),
    saveMcpServer: async (payload) => {
      saved.push(payload);
      return { ok: true, ...catalogue() };
    },
    deleteMcpServer: async () => ({ ok: true, ...catalogue() }),
    testMcpServer: async () => ({ ok: true, status: { state: 'ready' }, tools: [] }),
    ...apiOverrides,
  };
  dialogs = initMcpServerDialogs({ api });
  return { saved };
}

const isOpen = () => !document.getElementById('mcp-import-overlay').classList.contains('hidden');
const rows = () => [...document.querySelectorAll('#mcp-import-list .mcp-import__row')];
const applyButton = () => document.getElementById('btn-mcp-import-apply');
const field = () => document.getElementById('mcp-import-input');
const errorLine = () => document.getElementById('mcp-import-error');

/** Text in the field, as if it was typed or pasted. */
async function paste(text) {
  field().value = text;
  field().dispatchEvent(new Event('input', { bubbles: true }));
  await flush();
}

async function openImport(more = {}) {
  assert.equal(await dialogs.openImport(more), true);
  await flush();
}

test('the dialog opens empty and takes nothing over yet', async () => {
  await mount();
  assert.equal(isOpen(), false);
  await openImport();
  assert.equal(isOpen(), true);
  assert.equal(field().value, '');
  assert.deepEqual(rows(), []);
  assert.equal(applyButton().disabled, true, 'nothing picked, nothing to import');
});

test('a pasted block shows as a preview at once', async () => {
  await mount();
  await openImport();
  await paste(BLOCK);

  const names = rows().map((row) => row.querySelector('.mcp-import__name').textContent);
  assert.deepEqual(names, ['Atlassian Jira', 'heise']);
  assert.equal(rows()[0].querySelector('.mcp-import__id').textContent, 'atlassian-jira');
  assert.equal(
    rows()[0].querySelector('.mcp-import__cmd').textContent,
    'docker run --rm -i mcp-atlassian:latest'
  );
  assert.match(document.getElementById('mcp-import-count').textContent, /2 of 3/);
});

test('an entry that is skipped is named with its reason', async () => {
  await mount();
  await openImport();
  await paste(BLOCK);

  const block = document.getElementById('mcp-import-skipped');
  assert.equal(block.classList.contains('hidden'), false);
  assert.match(block.textContent, /remote-docs/);
  assert.match(block.textContent, /HTTP\+SSE/);
});

test('secrets and placeholders are named in the row', async () => {
  await mount();
  await openImport();
  await paste(BLOCK);

  const notes = rows()[0].querySelector('.mcp-import__notes').textContent;
  assert.match(notes, /JIRA_TOKEN/);
  assert.match(notes, /stored encrypted/);
  assert.match(notes, /still contains a placeholder/);
  const badges = [...rows()[0].querySelectorAll('.mcp-import__badge')].map((b) => b.textContent);
  assert.ok(badges.includes('secret'));
});

test('an identifier that is taken is marked as replacing', async () => {
  await mount();
  await openImport();
  await paste(JSON.stringify({ mcpServers: { github: { command: 'npx' } } }));

  const [row] = rows();
  assert.match(row.textContent, /replaces it/);
  const warn = row.querySelector('.mcp-import__badge--warn');
  assert.equal(warn.textContent, 'replaces');
});

test('the button names the number and follows the ticks', async () => {
  await mount();
  await openImport();
  await paste(BLOCK);
  assert.equal(applyButton().textContent, 'Import 2 servers');

  rows()[0].querySelector('.mcp-import__check').click();
  await flush();
  assert.equal(applyButton().textContent, 'Import 1 server');
  assert.equal(applyButton().disabled, false);

  rows()[1].querySelector('.mcp-import__check').click();
  await flush();
  assert.equal(applyButton().disabled, true, 'nothing picked, nothing to do');
});

test('only what is ticked is taken over, and not in use yet', async () => {
  const { saved } = await mount();
  await openImport();
  await paste(BLOCK);
  rows()[0].querySelector('.mcp-import__check').click(); // Atlassian stays out
  await flush();

  applyButton().click();
  await flush();

  assert.equal(saved.length, 1, 'only the ticked server is saved');
  assert.equal(saved[0].id, 'heise');
  assert.equal(saved[0].enabled, false, 'an import allows nothing');
  assert.deepEqual(saved[0].args, ['-y', 'server-heise']);
  assert.deepEqual(saved[0].env, { LANG: { value: 'de_DE', secret: false } });
  assert.equal(isOpen(), false, 'all went through: the dialog closes');
});

test('a value that looks like a token is stored as a secret', async () => {
  const { saved } = await mount();
  await openImport();
  await paste(BLOCK);
  applyButton().click();
  await flush();

  const jira = saved.find((payload) => payload.id === 'atlassian-jira');
  assert.deepEqual(jira.env, { JIRA_TOKEN: { value: '<your-token>', secret: true } });
});

test('broken JSON is said at the field, and the preview goes', async () => {
  await mount();
  await openImport();
  await paste(BLOCK);
  assert.equal(rows().length, 2);

  await paste('{ "mcpServers": { ');
  assert.deepEqual(rows(), [], 'the old preview must not stay');
  assert.equal(errorLine().classList.contains('hidden'), false);
  assert.match(errorLine().textContent, /not valid JSON/);
  assert.equal(applyButton().disabled, true);
});

test('an empty field is no error, but how it starts', async () => {
  await mount();
  await openImport();
  await paste('{ broken');
  assert.equal(errorLine().classList.contains('hidden'), false);

  await paste('   ');
  assert.equal(errorLine().classList.contains('hidden'), true, 'emptied is not failed');
});

test('when a server fails the dialog stays open and names it', async () => {
  const attempts = [];
  await mount({
    saveMcpServer: async (payload) => {
      attempts.push(payload);
      // The first one fails, the second goes through.
      return attempts.length === 1
        ? { ok: false, errors: ['Encrypted storage is not available.'] }
        : { ok: true, ...catalogue() };
    },
  });

  await openImport();
  await paste(BLOCK);
  applyButton().click();
  await flush();

  assert.equal(attempts.length, 2, 'one failure does not stop the others');
  assert.equal(isOpen(), true, 'the dialog stays open, or the rest would be lost unnoticed');
  assert.match(errorLine().textContent, /Atlassian Jira/);
  assert.match(errorLine().textContent, /Encrypted storage/);
});

test('Escape closes the dialog', async () => {
  await mount();
  await openImport();
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
  document.getElementById('dialog-mcp-import').dispatchEvent(event);
  await flush();
  assert.equal(isOpen(), false);
});

test('opened again it starts empty', async () => {
  await mount();
  await openImport();
  await paste(BLOCK);
  assert.equal(rows().length, 2);

  document.getElementById('btn-mcp-import-cancel').click();
  await flush();
  await openImport();

  assert.equal(field().value, '', 'the old block must not stay');
  assert.deepEqual(rows(), []);
  assert.equal(applyButton().disabled, true);
});

test('the partial count follows the number, in German as well (CR-B14-09)', async () => {
  const { setLocale } = await importRenderer('i18n.js');
  await mount();
  try {
    setLocale('de');
    await openImport();
    const remote = { type: 'sse', url: 'https://example.com/sse' };
    await paste(JSON.stringify({ mcpServers: { a: { command: 'npx' }, b: remote, c: remote } }));
    assert.equal(document.getElementById('mcp-import-count').textContent,
      '1 von 3 Einträgen kann übernommen werden.');
    await paste(JSON.stringify({ mcpServers: { a: { command: 'npx' }, b: { command: 'npx' }, c: remote } }));
    assert.equal(document.getElementById('mcp-import-count').textContent,
      '2 von 3 Einträgen können übernommen werden.');
  } finally {
    setLocale('en');
  }
});

test('an import error is shown on every keystroke but said only when its kind changes (CR-B14-09)', async () => {
  let fail = false;
  await mount({
    saveMcpServer: async () => (fail ? { ok: false, errors: ['broken'] } : { ok: true, ...catalogue() }),
  });
  await openImport();
  const announcer = document.getElementById('mcp-import-announcer');
  assert.equal(errorLine().hasAttribute('role'), false, 'the rewritten line is no live region');
  assert.equal(announcer.getAttribute('role'), 'status');
  assert.equal(field().getAttribute('aria-describedby'), 'mcp-import-error');

  await paste('{ "mcpServers": ');
  const first = errorLine().textContent;
  assert.match(first, /not valid JSON/);
  assert.equal(announcer.textContent, first);
  assert.equal(field().getAttribute('aria-invalid'), 'true');

  await paste('{ "mcpServers": { "a"');
  assert.notEqual(errorLine().textContent, first, 'the line shows the current position');
  assert.equal(announcer.textContent, first, 'the same kind of error is not said again');

  await paste('[]');
  assert.match(announcer.textContent, /JSON object/, 'a different kind is said');

  await paste(BLOCK);
  assert.equal(announcer.textContent, '');
  assert.equal(field().getAttribute('aria-invalid'), 'false');

  fail = true;
  applyButton().click();
  await flush();
  assert.match(announcer.textContent, /^Not imported/, 'a failed import is said once');
});

test('an import closed while it saves leaves the reopened dialog alone (CR-B14-04)', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const saved = [];
  await mount({
    saveMcpServer: async (payload) => {
      saved.push(payload.id);
      await gate;
      return { ok: false, errors: ['broken'] };
    },
  });
  await openImport();
  await paste(BLOCK);
  applyButton().focus();
  applyButton().click();
  await flush();
  // Saving: inert, but the button keeps the focus.
  assert.equal(applyButton().getAttribute('aria-disabled'), 'true');
  assert.equal(document.activeElement === applyButton(), true);
  applyButton().click();
  await flush();
  assert.deepEqual(saved, ['atlassian-jira'], 'a second press starts nothing');

  document.getElementById('btn-mcp-import-cancel').click();
  await openImport();
  release();
  await flush();
  await flush();
  assert.equal(isOpen(), true);
  assert.equal(errorLine().classList.contains('hidden'), true, 'the old report does not land here');
  assert.equal(applyButton().hasAttribute('aria-disabled'), false);
});

// Encrypted is the default — what is stored readable has to be said, and so
// does the folder the server will start in (CR-B14-02).
test('the preview lists the plain-text variables and the working directory', async () => {
  await mount();
  await openImport();
  await paste(JSON.stringify({
    mcpServers: {
      db: {
        command: 'npx',
        args: ['-y', 'server-postgres'],
        cwd: '/srv/db',
        env: { DATABASE_URL: 'postgres://admin:hunter2@db/prod', LOG: 'debug', DB_TOKEN: '', API_TOKEN: 'abc' },
      },
    },
  }));

  const notes = [...rows()[0].querySelectorAll('.mcp-import__note')].map((note) => note.textContent);
  const said = notes.join(' | ');
  assert.ok(notes.includes('plain textDATABASE_URL, LOG will be stored in plain text.'), said);
  assert.ok(notes.includes('secretAPI_TOKEN will be stored encrypted.'), said);
  assert.ok(notes.includes('Working directory: /srv/db'), said);
  // An empty value is neither a secret nor plain text worth naming — it has
  // its own note.
  assert.ok(notes.some((note) => note.includes('DB_TOKEN') && note.includes('has no value')), said);
  assert.equal(notes.some((note) => note.includes('DB_TOKEN') && note.includes('stored')), false, said);
});

test('the preview shows a remote server by its address and flags its secret header (#341)', async () => {
  await mount();
  await openImport();
  await paste(JSON.stringify({ mcpServers: { docs: { type: 'http', url: 'https://mcp.example.com/mcp', headers: { Authorization: 'Bearer abc' } } } }));
  const [row] = rows();
  assert.equal(row.querySelector('.mcp-import__cmd').textContent, 'https://mcp.example.com/mcp');
  assert.match(row.textContent, /Authorization will be stored encrypted/);
});

test('the opener is told when the import closes, so that the list shows what came (#1696)', async () => {
  await mount();
  let closed = 0;
  await openImport({ onClosed: () => { closed += 1; } });
  await paste(BLOCK);
  applyButton().click();
  await flush();
  assert.equal(isOpen(), false);
  assert.equal(closed, 1);
});
