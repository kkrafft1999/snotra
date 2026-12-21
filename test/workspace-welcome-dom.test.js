// The welcome of a new workspace (#1585) on the real markup. Main is faked:
// when it comes and what may be taken over is tested in
// workspace-arrival.test.js.
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');

const ROOT = '/Users/u/OneDrive/proposal';
const SKILL = { id: 'skill:docx', kind: 'skill', name: 'docx', preselected: true, reason: 'word', count: 14 };
const MODE = { id: 'mode:ask-all', kind: 'mode', name: 'ask-all', preselected: true, reason: 'shared' };
const FOLDER = { id: 'folder:/Users/u/Templates', kind: 'folder', name: '/Users/u/Templates', preselected: false, reason: 'agents' };

function review(patch = {}) {
  return {
    ok: true, root: ROOT, name: 'proposal', due: true,
    there: { commands: true, python: true, web: false, images: false, mcpServers: ['Atlassian'], skills: ['a', 'b'], agents: true },
    suggestions: [SKILL, MODE, FOLDER],
    ...patch,
  };
}

async function setup(t, { reviews = [review()], accept = { ok: true, root: ROOT, taken: ['skill:docx'], failed: [] }, presented = true, locale = 'en' } = {}) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  const { initWorkspaceWelcome } = await importRenderer('components', 'WorkspaceWelcome.js');
  const calls = [];
  let reads = 0;
  const { document } = dom;
  const host = document.getElementById('workspace-welcome');
  const welcome = initWorkspaceWelcome({
    api: {
      reviewWorkspaceArrival: async () => reviews[Math.min(reads++, reviews.length - 1)],
      noteWorkspaceWelcomed: async (root) => { calls.push(['shown', root]); return { ok: true }; },
      acceptWorkspaceSuggestions: async (request) => { calls.push(['accept', request.ids]); return accept; },
    },
    host,
    getRoot: () => ROOT,
    getHomeDir: () => '/Users/u',
    ticket: () => 7,
    present: async (since) => { calls.push(['present', since]); return presented; },
    leave: () => calls.push(['leave']),
    openPage: () => calls.push(['page']),
    onTaken: () => calls.push(['taken']),
  });
  const texts = (selector) => [...host.querySelectorAll(selector)].map((node) => node.textContent);
  const settle = async () => { for (let i = 0; i < 6; i += 1) await flush(); };
  return { host, welcome, calls, texts, settle };
}

test('a new folder shows what is there and what is suggested, each with its reason', async (t) => {
  const { welcome, calls, texts, host } = await setup(t);
  assert.equal(await welcome.showIfDue(ROOT), true);
  assert.deepEqual(texts('.setup-list-chip'), ['Files', 'Commands', 'Python', 'MCP: Atlassian', '2 skills', 'AGENTS.md']);
  assert.deepEqual(texts('.setup-list-dialog__section'), ['Already there', 'Suggested for this folder · 3']);
  assert.deepEqual(texts('.setup-list-row__name'), ['Switch on the skill docx here', 'Always ask as the default mode', 'Read ~/Templates']);
  assert.match(texts('.setup-list-row__why')[0], /^14 Word files/);
  assert.deepEqual([...host.querySelectorAll('.setup-list-row__check')].map((box) => box.checked), [true, true, false]);
  assert.deepEqual(texts('.ws-welcome__take'), ['Take over 2']);
  assert.deepEqual(calls, [['present', 7], ['shown', ROOT]], 'remembered as shown, nothing taken over');
});

test('not due, or an editor kept the pane: no welcome, and not remembered as shown', async (t) => {
  const known = await setup(t, { reviews: [review({ due: false })] });
  assert.equal(await known.welcome.showIfDue(ROOT), false);
  assert.equal(known.host.childElementCount, 0);
  const kept = await setup(t, { presented: false });
  assert.equal(await kept.welcome.showIfDue(ROOT), false);
  assert.deepEqual(kept.calls, [['present', 7]]);
});

test('taking over sends the ticks, says what was taken and shows what is left', async (t) => {
  const { welcome, calls, texts, host, settle } = await setup(t, { reviews: [review(), review({ due: false, suggestions: [MODE] })] });
  await welcome.showIfDue(ROOT);
  host.querySelector('[data-id="mode:ask-all"]').click();
  assert.deepEqual(texts('.ws-welcome__take'), ['Take over 1']);
  host.querySelector('.ws-welcome__take').click();
  await settle();
  assert.deepEqual(calls.slice(2), [['accept', ['skill:docx']], ['taken']]);
  assert.match(texts('.ws-welcome__status')[0], /Taken over: Switch on the skill docx here/);
  assert.deepEqual(texts('.setup-list-row__name'), ['Always ask as the default mode']);
  assert.equal(host.querySelector('[data-id="mode:ask-all"]').checked, false, 'a tick taken away stays away');
  assert.deepEqual(texts('.ws-welcome__take'), ['Take over 0']);
  assert.equal(host.querySelector('.ws-welcome__take').disabled, true);

  host.querySelector('.ws-welcome__start').click();
  assert.deepEqual(calls.at(-1), ['leave']);
  assert.equal(host.childElementCount, 0);
});

test('a cancelled system dialog changes nothing; an error is said', async (t) => {
  const cancelled = await setup(t, { accept: { ok: false, code: 'cancelled', error: { key: 'permissions.readFolders.error.notAdded' } } });
  await cancelled.welcome.showIfDue(ROOT);
  cancelled.host.querySelector('.ws-welcome__take').click();
  await cancelled.settle();
  assert.equal(cancelled.texts('[role="alert"]')[0], '');
  assert.equal(cancelled.texts('.setup-list-row').length, 3);

  const changed = await setup(t, { accept: { ok: false, error: { key: 'workspaceWelcome.error.changed' } } });
  await changed.welcome.showIfDue(ROOT);
  changed.host.querySelector('.ws-welcome__take').click();
  await changed.settle();
  assert.match(changed.texts('[role="alert"]')[0], /changed while you looked/);
});

test('nothing to suggest leaves Just start as the one primary button; German speaks German', async (t) => {
  const { welcome, texts, host } = await setup(t, { reviews: [review({ suggestions: [], due: false })], locale: 'de' });
  assert.equal(await welcome.open(), true, 'the workspace page brings it back, due or not');
  assert.equal(Boolean(host.querySelector('.ws-welcome__take')), false);
  assert.deepEqual(texts('.btn-primary'), ['Einfach loslegen']);
  assert.deepEqual(texts('.ws-welcome__kicker'), ['Arbeitsraum']);
  assert.match(texts('.ws-welcome__quiet')[0], /Nichts in diesem Ordner/);
});
