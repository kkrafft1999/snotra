// The setup list's dialog (#1584) on the real markup: put to the user when a
// folder is opened whose `.agents/workspace.json` asks for something new,
// variant B of the mockup — what can be granted with a tick, what needs the
// user and what no list may ask for with a sign, what is there folded away.
// Main is faked: what it decides is tested in workspace-setup-list.test.js.
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const ROOT = '/Users/u/customer-portal';
const HASH = 'a'.repeat(64);

function row(fields) {
  return { reason: '', hosts: [], asks: [fields.id], isNew: true, widened: false, preselected: false, ...fields };
}

function review(patch = {}) {
  return {
    ok: true,
    root: ROOT,
    file: '.agents/workspace.json',
    state: 'present',
    hash: HASH,
    modifiedAt: 1,
    list: { id: 'ws_3f9c2a71b0e4d5c6', name: 'customer-portal', purpose: 'Frontend and merge requests in GitLab' },
    reviewed: null,
    rows: [
      row({ id: 'host:gitlab.example.com', kind: 'host', name: 'gitlab.example.com', reason: 'glab and git push', group: 'grant', preselected: true }),
      row({ id: 'program:glab', kind: 'program', name: 'glab', reason: 'Create merge requests', group: 'grant', preselected: true, hosts: ['gitlab.example.com'], path: '/opt/homebrew/bin/glab' }),
      row({ id: 'folder:../shared/styleguide', kind: 'folder', name: '../shared/styleguide', access: 'read', abs: '/Users/u/shared/styleguide', reason: 'Colours and fonts', group: 'grant' }),
      row({ id: 'mcp:gitlab', kind: 'mcp', name: 'GitLab', reason: 'Issues and merge requests', group: 'you', need: 'not-set-up' }),
      row({ id: 'refused:sandbox-off:needs.sandbox', kind: 'refused', name: '', group: 'refused', refusal: 'sandbox-off', field: 'needs.sandbox' }),
      row({ id: 'tool:shell_execute', kind: 'tool', name: 'shell_execute', group: 'there' }),
      row({ id: 'skill:mr-review', kind: 'skill', name: 'mr-review', group: 'there' }),
    ],
    pending: 5,
    ...patch,
  };
}

async function setup(t, { reviews = [review()], accept = null, locale = 'en' } = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  const { initSetupListPrompt } = await importRenderer('components', 'SetupListDialog.js');
  const calls = [];
  const settings = [];
  let changed = 0;
  let reads = 0;
  const api = {
    reviewSetupList: async (root) => {
      calls.push(['review', root]);
      const answer = reviews[Math.min(reads, reviews.length - 1)];
      reads += 1;
      return answer;
    },
    acceptSetupList: async (request) => {
      calls.push(['accept', request]);
      return accept ? accept(request) : { ok: true, root: request.root, granted: request.grant.length };
    },
  };
  const prompt = initSetupListPrompt({
    api,
    getRoot: () => ROOT,
    openSettings: (request) => settings.push(request),
    onChanged: () => { changed += 1; },
  });
  const { document } = dom;
  const settle = async () => {
    for (let i = 0; i < 6; i += 1) await flush();
  };
  const dialog = () => document.querySelector('.setup-list-dialog');
  const texts = (selector) => [...document.querySelectorAll(selector)].map((node) => node.textContent.replace(/\s+/g, ' ').trim());
  const primary = () => document.querySelector('.setup-list-dialog__grant');
  return { document, prompt, calls, settings, changed: () => changed, settle, dialog, texts, primary };
}

test('a list that asks for something new comes up when its folder is opened, the decisions first', async (t) => {
  const ui = await setup(t);
  assert.equal(await ui.prompt.check(ROOT), true);
  assert.equal(Boolean(ui.dialog()), true);
  assert.equal(ui.dialog().getAttribute('role'), 'dialog');
  assert.equal(ui.dialog().getAttribute('aria-modal'), 'true');
  assert.equal(ui.document.activeElement === ui.dialog(), true, 'the dialog has the keyboard, not a button');
  assert.deepEqual(ui.texts('.setup-list-dialog__kicker'), ['Setup list · .agents/workspace.json']);
  assert.deepEqual(ui.texts('.setup-list-dialog__title'), ['Set up customer-portal?']);
  assert.deepEqual(ui.texts('.setup-list-dialog__section'), ['To grant · 3', 'Needs you · 1', 'Not taken over · 1']);
  assert.deepEqual(ui.texts('.setup-list-row__name'), [
    'Connection to gitlab.example.com',
    'Program glab with gitlab.example.com',
    'Read ../shared/styleguide',
    'MCP server GitLab',
    'Sandbox off',
  ]);
  assert.deepEqual(ui.texts('.setup-list-row__why').slice(0, 3), [
    'glab and git push Commands and Python here may reach this host.',
    'Create merge requests glab may reach it when it runs on its own.',
    'Colours and fonts Outside this folder, so not ticked.',
  ]);
  // Ticked: what stays in the folder's own reach; not ticked: the folder outside.
  const checks = [...ui.document.querySelectorAll('.setup-list-row__check')].map((input) => input.checked);
  assert.deepEqual(checks, [true, true, false]);
  assert.equal(ui.primary().textContent, 'Grant 2');
  assert.deepEqual(ui.texts('.setup-list-dialog__there summary'), ['2 more are already there']);
  assert.deepEqual(ui.texts('.setup-list-chip'), ['shell_execute', 'mr-review']);
  // The program's path and the folder's place on this computer as a hint.
  const titles = [...ui.document.querySelectorAll('.setup-list-row__text')].map((node) => node.title);
  assert.deepEqual(titles.slice(1, 3), ['/opt/homebrew/bin/glab', '/Users/u/shared/styleguide']);
});

test('what a list says is set as text, never as markup', async (t) => {
  const evil = review({
    list: { name: '<img src=x onerror=alert(1)>', purpose: '<b>bold</b>' },
    rows: [row({ id: 'host:a.example', kind: 'host', name: 'a.example', reason: '<script>x</script>', group: 'grant', preselected: true })],
    pending: 1,
  });
  const ui = await setup(t, { reviews: [evil] });
  await ui.prompt.check(ROOT);
  assert.equal(ui.dialog().querySelector('img, b, script') === null, true);
  assert.deepEqual(ui.texts('.setup-list-dialog__title'), ['Set up <img src=x onerror=alert(1)>?']);
  assert.match(ui.texts('.setup-list-row__why')[0], /<script>x<\/script>/);
});

test('granting sends the ticked rows with the hash that was shown, then closes', async (t) => {
  const ui = await setup(t);
  await ui.prompt.check(ROOT);
  const folder = ui.document.querySelectorAll('.setup-list-row__check')[2];
  folder.checked = true;
  folder.dispatchEvent(new folder.ownerDocument.defaultView.Event('change'));
  assert.equal(ui.primary().textContent, 'Grant 3');
  const host = ui.document.querySelectorAll('.setup-list-row__check')[0];
  host.checked = false;
  host.dispatchEvent(new host.ownerDocument.defaultView.Event('change'));
  assert.equal(ui.primary().textContent, 'Grant 2');
  ui.primary().click();
  await ui.settle();
  assert.deepEqual(ui.calls.find((call) => call[0] === 'accept')[1], {
    root: ROOT,
    hash: HASH,
    grant: ['program:glab', 'folder:../shared/styleguide'],
  });
  assert.equal(Boolean(ui.dialog()), false);
  assert.equal(ui.changed(), 1);
});

test('nothing ticked: "Done" answers the list without granting anything', async (t) => {
  const ui = await setup(t);
  await ui.prompt.check(ROOT);
  for (const input of ui.document.querySelectorAll('.setup-list-row__check')) {
    input.checked = false;
    input.dispatchEvent(new input.ownerDocument.defaultView.Event('change'));
  }
  assert.equal(ui.primary().textContent, 'Done');
  ui.primary().click();
  await ui.settle();
  assert.deepEqual(ui.calls.find((call) => call[0] === 'accept')[1].grant, []);
  assert.equal(Boolean(ui.dialog()), false);
});

test('"Later" and Escape leave the list for this run; a changed list comes up again', async (t) => {
  const changedList = review({ hash: 'b'.repeat(64) });
  const ui = await setup(t, { reviews: [review(), review(), changedList] });
  await ui.prompt.check(ROOT);
  [...ui.document.querySelectorAll('.setup-list-dialog button')].find((b) => b.textContent === 'Later').click();
  assert.equal(Boolean(ui.dialog()), false);
  assert.equal(ui.calls.some((call) => call[0] === 'accept'), false, 'nothing answered');
  assert.equal(await ui.prompt.check(ROOT), false, 'the same list stays quiet');
  assert.equal(await ui.prompt.check(ROOT), true, 'a changed list asks again');
  const KeyboardEvent = ui.document.defaultView.KeyboardEvent;
  ui.dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(Boolean(ui.dialog()), false);
});

test('a folder without a list, or one whose list asks nothing new, opens nothing', async (t) => {
  const ui = await setup(t, { reviews: [{ ok: true, root: ROOT, state: 'none' }, review({ pending: 0, reviewed: { at: 1, current: true } })] });
  assert.equal(await ui.prompt.check(ROOT), false);
  assert.equal(await ui.prompt.check(ROOT), false);
  assert.equal(Boolean(ui.dialog()), false);
});

test('a cancelled system dialog keeps the dialog open; a changed file shows what it asks now', async (t) => {
  let answer = { ok: false, code: 'cancelled', error: { key: 'setupList.error.notConfirmed' } };
  const fresh = review({ hash: 'c'.repeat(64), rows: [row({ id: 'host:new.example', kind: 'host', name: 'new.example', group: 'grant', preselected: true })], pending: 1 });
  const ui = await setup(t, { reviews: [review(), fresh], accept: () => answer });
  await ui.prompt.check(ROOT);
  ui.primary().click();
  await ui.settle();
  assert.equal(Boolean(ui.dialog()), true);
  assert.equal(ui.document.activeElement === ui.primary(), true);
  assert.deepEqual(ui.texts('.setup-list-dialog__error'), ['']);
  answer = { ok: false, error: { key: 'setupList.error.changed' } };
  ui.primary().click();
  await ui.settle();
  assert.deepEqual(ui.texts('.setup-list-dialog__error'), ['The setup list changed while you looked at it. Look at it again.']);
  assert.deepEqual(ui.texts('.setup-list-row__name'), ['Connection to new.example']);
  answer = { ok: true, root: ROOT, granted: 1 };
  ui.primary().click();
  await ui.settle();
  assert.equal(ui.calls.filter((call) => call[0] === 'accept').at(-1)[1].hash, 'c'.repeat(64));
});

test('"Set up…" leaves the dialog for the global list', async (t) => {
  const ui = await setup(t);
  await ui.prompt.check(ROOT);
  const button = ui.document.querySelector('.setup-list-row__action');
  assert.equal(button.getAttribute('aria-label'), 'Set up GitLab');
  button.click();
  assert.equal(Boolean(ui.dialog()), false);
  assert.deepEqual(ui.settings, [{ menu: 'kit.global.mcp', list: { kind: 'mcp', source: 'user', name: '' } }]);
});

test('a list that cannot be used says why and grants nothing', async (t) => {
  const broken = { ok: true, root: ROOT, file: '.agents/workspace.json', state: 'invalid', problem: { key: 'setupList.problem.field', params: { field: 'needs.hosts' } } };
  const ui = await setup(t, { reviews: [broken] });
  assert.equal(await ui.prompt.check(ROOT), true);
  assert.deepEqual(ui.texts('.setup-list-dialog__title'), ['This setup list can’t be used']);
  assert.equal(ui.texts('.setup-list-dialog__problem')[0].includes('needs.hosts'), true);
  assert.equal(ui.document.querySelector('.setup-list-row__check') === null, true);
  ui.document.querySelector('.setup-list-dialog .btn-primary').click();
  assert.equal(Boolean(ui.dialog()), false);
  assert.equal(await ui.prompt.check(ROOT), false, 'the same problem is not shown twice in a run');
});

test('from the workspace page every open request shows, the new ones marked', async (t) => {
  const answered = review({
    reviewed: { at: 1, current: false },
    rows: [
      row({ id: 'folder:../shared/styleguide', kind: 'folder', name: '../shared/styleguide', access: 'read', group: 'grant', isNew: false }),
      row({ id: 'host:b.example', kind: 'host', name: 'b.example', group: 'grant', preselected: true }),
      row({ id: 'tool:shell_execute', kind: 'tool', name: 'shell_execute', group: 'there', isNew: false }),
    ],
    pending: 1,
  });
  const ui = await setup(t, { reviews: [answered, review({ rows: [row({ id: 'tool:x', kind: 'tool', name: 'x', group: 'there' })], pending: 0 })] });
  assert.equal(await ui.prompt.open(), true);
  assert.deepEqual(ui.texts('.setup-list-row__name'), ['Read ../shared/styleguide', 'Connection to b.example new']);
  ui.prompt.close();
  await ui.prompt.open();
  assert.deepEqual(ui.texts('.setup-list-dialog__nothing'), ['Everything this list asks for is already there.']);
  assert.equal(ui.primary().textContent, 'Done');
});

test('a grant that switched on less than was ticked says which, and closes on "Done"', async (t) => {
  const ui = await setup(t, { accept: (request) => ({ ok: true, root: request.root, granted: 1, notConfirmed: ['shell_execute'] }) });
  await ui.prompt.check(ROOT);
  ui.primary().click();
  await ui.settle();
  assert.deepEqual(ui.texts('.setup-list-dialog__outcome'), ['Granted. Not switched on: shell_execute. You can switch them on in the workspace’s kit.']);
  ui.document.querySelector('.setup-list-dialog .btn-primary').click();
  assert.equal(Boolean(ui.dialog()), false);
  assert.equal(await ui.prompt.check(ROOT), true, 'answered here, but the fake main still says pending');
});

test('in German the dialog addresses you and keeps the same order', async (t) => {
  const ui = await setup(t, { locale: 'de' });
  await ui.prompt.check(ROOT);
  assert.deepEqual(ui.texts('.setup-list-dialog__title'), ['customer-portal einrichten?']);
  assert.deepEqual(ui.texts('.setup-list-dialog__section'), ['Zu gewähren · 3', 'Braucht dich · 1', 'Nicht übernommen · 1']);
  assert.equal(ui.primary().textContent, '2 gewähren');
  assert.deepEqual(ui.texts('.setup-list-dialog__note'), ['Was du nicht gewährst, erfragt Snotra im Chat.']);
});
