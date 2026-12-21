// The dialog of a moved workspace (#1585) on the real markup. Main is faked:
// what may move, and only after the user's confirmation, is tested in
// workspace-move.test.js.
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const ROOT = '/Users/u/Projects/customer-portal';
const FROM = '/Users/u/Projects/old-portal';

function offer(patch = {}, summary = {}) {
  return {
    ok: true,
    state: 'moved',
    root: ROOT,
    from: FROM,
    name: 'customer-portal',
    carries: true,
    sameId: true,
    summary: {
      policy: {
        hosts: ['gitlab.example.com'],
        programs: [{ path: '/opt/homebrew/bin/glab', domains: ['gitlab.example.com'], writePaths: ['/Users/u/out'], readPaths: [], trustd: false, credentials: [{ name: 'TOK' }], variables: [] }],
        folders: [{ path: '/Users/u/shared', write: false, file: false }],
        sandboxOff: true, mode: 'ask-all', allowRules: 1, allowed: [{ tool: 'shell_execute', command: 'make', networkDomains: ['b.example'] }], denyRules: 2, variables: [{ name: 'TZ', value: 'UTC' }], setupListId: 'ws_1',
      },
      items: {
        tools: { on: [], off: ['web_search'] }, mcpServers: { on: ['GitLab'], off: [] }, skills: { on: ['docx'], off: [] },
        folderSkills: [], settings: ['defaultPresetId'],
      },
      chats: 12,
      phoneAccess: false,
      ...summary,
    },
    ...patch,
  };
}

const NOTHING = { ok: true, state: 'none', root: ROOT };

async function setup(t, { offers = offer(), found = offer({ sameId: null }), move = { ok: true, chats: 12 }, locale = 'en' } = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  const { initWorkspaceMovePrompt } = await importRenderer('components', 'WorkspaceMoveDialog.js');
  const moves = [];
  let moved = 0;
  const prompt = initWorkspaceMovePrompt({
    api: {
      offerWorkspaceMove: async () => offers,
      describeWorkspaceMove: async () => found,
      moveWorkspace: async (request) => {
        moves.push(request);
        return move;
      },
    },
    getRoot: () => ROOT,
    getHomeDir: () => '/Users/u',
    onMoved: () => { moved += 1; },
  });
  const { document } = dom;
  const settle = async () => { for (let i = 0; i < 6; i += 1) await flush(); };
  const dialog = () => document.querySelector('.workspace-move-dialog');
  const texts = (selector) => [...document.querySelectorAll(selector)].map((node) => node.textContent);
  return { document, prompt, moves, movedCount: () => moved, settle, dialog, texts };
}

test('a moved workspace names everything that comes along and asks', async (t) => {
  const { prompt, settle, dialog, texts, moves } = await setup(t);
  const answered = prompt.check(ROOT);
  await settle();
  assert.equal(Boolean(dialog()), true);
  assert.deepEqual(texts('.setup-list-dialog__title'), ['Carry over the setup of customer-portal?']);
  assert.match(texts('.setup-list-dialog__purpose')[0], /~\/Projects\/old-portal/);
  assert.deepEqual(texts('.setup-list-dialog__section'), ['Comes along · 9']);
  assert.deepEqual(texts('.setup-list-row__name'), [
    'Connection to gitlab.example.com',
    'Program glab with gitlab.example.com',
    'Read ~/shared',
    'Sandbox off',
    'Always ask as the default mode',
    '3 rules',
    'Environment variables',
    'Its own tools, skills and settings',
    '12 chats',
  ]);
  const details = texts('.setup-list-row__why').join('\n');
  for (const named of ['Writes in ~/out.', 'Gets your keys TOK.', 'make → b.example', 'TZ=UTC']) assert.equal(details.includes(named), true, named);
  assert.match(texts('.setup-list-dialog__note')[0], /copy of a folder carries the same id/);
  assert.equal(moves.length, 0, 'nothing moves by showing it');

  dialog().querySelector('.workspace-move-dialog__carry').click();
  assert.equal(await answered, true);
  assert.deepEqual(moves, [{ root: ROOT, from: FROM }]);
  assert.equal(Boolean(dialog()), false);
});

test('Not now leaves everything, and does not ask again in this run', async (t) => {
  const { document, prompt, settle, dialog, moves, movedCount } = await setup(t);
  const answered = prompt.check(ROOT);
  await settle();
  dialog().querySelector('.modal-actions .btn-secondary').click();
  assert.equal(await answered, false);
  assert.equal(await prompt.check(ROOT), false);
  assert.equal(Boolean(document.querySelector('.workspace-move-dialog')), false);
  assert.equal(moves.length, 0);
  assert.equal(movedCount(), 0);
});

test('a cancelled system dialog keeps the dialog open; an error is said in it', async (t) => {
  const cancelled = await setup(t, { move: { ok: false, code: 'cancelled', error: { key: 'workspaceMove.error.notConfirmed' } } });
  void cancelled.prompt.check(ROOT);
  await cancelled.settle();
  cancelled.dialog().querySelector('.workspace-move-dialog__carry').click();
  await cancelled.settle();
  assert.equal(Boolean(cancelled.dialog()), true);
  assert.equal(cancelled.movedCount(), 0);
  cancelled.prompt.close();
});

test('phone access is named as what stays behind, a tool not confirmed is said', async (t) => {
  const { prompt, settle, dialog, texts } = await setup(t, {
    offers: offer({}, { phoneAccess: true }),
    move: { ok: true, chats: 0, notConfirmed: ['shell_execute'] },
  });
  const answered = prompt.check(ROOT);
  await settle();
  assert.equal(texts('.setup-list-dialog__section')[1], 'Stays behind · 1');
  dialog().querySelector('.workspace-move-dialog__carry').click();
  await settle();
  assert.match(texts('.setup-list-dialog__outcome')[0], /Not switched on: shell_execute/);
  dialog().querySelector('.modal-actions .btn-primary').click();
  assert.equal(await answered, true);
});

test('Find…: a different id is said; a folder nothing is kept for is replaced without asking', async (t) => {
  const other = await setup(t, { found: offer({ sameId: false }) });
  void other.prompt.found(FROM);
  await other.settle();
  assert.match(other.texts('.setup-list-dialog__problem')[0], /different id/);
  other.prompt.close();

  const empty = await setup(t, { found: offer({ sameId: null, carries: false }) });
  assert.equal(await empty.prompt.found(FROM), true);
  assert.equal(Boolean(empty.dialog()), false);
  assert.equal(empty.moves.length, 1);
});

test('no offer, no dialog; German speaks German', async (t) => {
  const none = await setup(t, { offers: NOTHING });
  assert.equal(await none.prompt.check(ROOT), false);
  assert.equal(Boolean(none.dialog()), false);

  const german = await setup(t, { locale: 'de' });
  void german.prompt.check(ROOT);
  await german.settle();
  assert.deepEqual(german.texts('.setup-list-dialog__title'), ['Einrichtung von customer-portal mitnehmen?']);
  german.prompt.close();
});
