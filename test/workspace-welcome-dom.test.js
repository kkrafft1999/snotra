// The welcome of a new workspace (#1585, #1683) on the real markup. Main is
// faked: when it comes and what may be taken over is tested in
// workspace-arrival.test.js, what is ticked and undone in
// workspace-selection.test.js.
//
// Nodes are compared as booleans: a failing `assert.equal` on a happy-dom node
// formats the whole DOM graph and hangs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom, flush } = require('./helpers/dom.js');
const { sources } = require('./helpers/workspace-page.js');

const ROOT = '/Users/u/OneDrive/proposal';
const SKILL = { id: 'skill:docx', kind: 'skill', name: 'docx', preselected: true, reason: 'word', count: 14 };
const MODE = { id: 'mode:ask-all', kind: 'mode', name: 'ask-all', preselected: true, reason: 'shared' };
const FOLDER = { id: 'folder:/Users/u/Templates', kind: 'folder', name: '/Users/u/Templates', preselected: false, reason: 'agents' };
const CANCELLED = { ok: false, code: 'cancelled', error: { key: 'permissions.readFolders.error.notAdded' } };

function review(patch = {}) {
  return {
    ok: true, root: ROOT, name: 'proposal', due: true,
    there: { commands: true, python: true, web: false, images: false, mcpServers: ['Atlassian'], skills: ['a', 'b'], agents: true },
    suggestions: [MODE, SKILL, FOLDER],
    ...patch,
  };
}

/** What the workspace has, with a scope on each item, as main sends it. `here`: names switched on or off for this folder. */
function furnished(here = {}) {
  const data = sources();
  const scopeOf = (name, on) => here[name] || (on ? 'everywhere' : 'off');
  const runs = (scope) => scope === 'everywhere' || scope === 'here';
  data.config.skills = data.config.skills.map((skill) => {
    const scope = scopeOf(skill.name, skill.state === 'on');
    return { ...skill, scope, state: runs(scope) ? 'on' : 'off' };
  });
  data.config.tools = data.config.tools.map((tool) => {
    const scope = here[tool.name] || (tool.on || tool.reason === 'notConfigured' ? 'everywhere' : 'offHere');
    return { ...tool, scope, on: tool.reason !== 'notConfigured' && runs(scope) };
  });
  data.catalog.servers = data.catalog.servers.map((server) => ({ ...server, scope: scopeOf(server.id, server.enabled) }));
  data.overview.workspaces[0] = { root: ROOT, open: true, sandboxOff: false, programs: [], hosts: [], readFolders: [] };
  return data;
}

async function setup(t, {
  reviews = [review()], accept = (request) => ({ ok: true, root: ROOT, taken: request.ids, failed: [] }), presented = true, locale = 'en', extra = {},
} = {}) {
  const dom = setupRendererDom();
  t.after(() => dom.window.happyDOM.close());
  t.after(dom.cleanup);
  const { setLocale } = await importRenderer('i18n.js');
  setLocale(locale, { force: true });
  const { initWorkspaceWelcome } = await importRenderer('components', 'WorkspaceWelcome.js');
  const calls = [];
  const here = {};
  let reads = 0;
  const { document } = dom;
  const host = document.getElementById('workspace-welcome');
  const app = document.getElementById('app');
  host.classList.remove('hidden');
  const welcome = initWorkspaceWelcome({
    api: {
      reviewWorkspaceArrival: async () => reviews[Math.min(reads++, reviews.length - 1)],
      noteWorkspaceWelcomed: async (root) => { calls.push(['shown', root]); return { ok: true }; },
      acceptWorkspaceSuggestions: async (request) => { calls.push(['accept', request.ids]); return accept(request); },
      removeReadFolder: async (folder, scope) => { calls.push(['removeFolder', folder, scope]); return { ok: true }; },
      setToolPermissionMode: async (mode) => { calls.push(['mode', mode]); return { ok: true }; },
      setWorkspaceScope: async (request) => {
        calls.push(['scope', request.names[0], request.scope]);
        for (const name of request.names) here[name] = request.scope === 'inherit' ? 'everywhere' : request.scope;
        return { ok: true, root: ROOT };
      },
      getChatConfiguration: async () => furnished(here).config,
      getMcpCatalog: async () => furnished(here).catalog,
      getPythonState: async () => furnished(here).python,
      getSandboxOverview: async () => ({ ...furnished(here).overview, activeRoot: ROOT }),
      getToolPermissionState: async () => ({ workspaceMode: 'smart' }),
      ...extra,
    },
    host,
    getRoot: () => ROOT,
    getHomeDir: () => '/Users/u',
    ticket: () => 7,
    present: async (since) => { calls.push(['present', since]); return presented; },
    leave: () => calls.push(['leave']),
    openKit: () => calls.push(['kit']),
    openList: (kind) => calls.push(['list', kind]),
    onTaken: () => calls.push(['taken']),
    wayBack: { sidebarSlot: document.getElementById('way-back-sidebar'), wideSlot: document.getElementById('way-back-wide'), app },
  });
  const $ = (selector) => host.querySelector(selector);
  const settle = async () => { for (let i = 0; i < 12; i += 1) await flush(); };
  return {
    dom, document, host, app, welcome, calls, settle, $,
    texts: (selector) => [...host.querySelectorAll(selector)].map((node) => node.textContent),
    names: () => [...host.querySelectorAll('.setup-list-row__name')].map((node) => node.textContent),
    ticks: () => [...host.querySelectorAll('.setup-list-row__check')].map((box) => box.checked),
    buttons: () => ['.ws-welcome__enter', '.ws-welcome__start'].map($).filter((node) => node && !node.hidden).map((node) => node.textContent),
    did: (...names) => calls.filter(([name]) => names.includes(name)),
    async show() { await welcome.showIfDue(ROOT); await settle(); },
    async click(selector) { $(selector).click(); await settle(); },
    async tick(id) { await this.click(`[data-id="${id}"]`); },
    type(value) {
      const input = $('.ws-find__input');
      input.focus();
      input.value = value;
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    },
    async press(key) {
      document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      await settle();
    },
    back: () => {
      const node = document.querySelector('.way-back');
      return node.classList.contains('way-back--empty') ? null : node.querySelector('.way-back__text').textContent;
    },
    async goBack() { document.querySelector('.way-back__link').click(); await settle(); },
  };
}

test('a new folder: what fits with a tick and a reason, the base kit in a line, one button that says what happens', async (t) => {
  const s = await setup(t);
  assert.equal(await s.welcome.showIfDue(ROOT), true);
  await s.settle();
  assert.deepEqual(s.texts('.ws-welcome__title'), ['How Snotra would set up proposal']);
  assert.deepEqual(s.texts('.ws-welcome__kicker'), ['New workspace · ~/OneDrive/proposal']);
  assert.deepEqual(s.names(), ['Ask before every step', 'Work with Word files', 'Read Templates']);
  assert.equal(s.texts('.setup-list-row__why')[1], 'Skill docx. 14 Word files in the folder.');
  assert.match(s.texts('.setup-list-row__why')[2], /^~\/Templates\. .*outside this folder/);
  assert.deepEqual(s.ticks(), [true, true, false], 'what lies outside is never ticked beforehand');
  assert.equal(s.texts('.ws-welcome__there')[0], 'Already there: Files, Commands, Python, MCP: Atlassian, 2 skills, AGENTS.md.');
  assert.deepEqual(s.buttons(), ['Enter with 2 things', 'Just start']);
  assert.deepEqual(s.calls, [['present', 7], ['shown', ROOT]], 'remembered as shown, nothing changed');
});

test('not due, or an editor kept the pane: no welcome, and not remembered as shown', async (t) => {
  const known = await setup(t, { reviews: [review({ due: false })] });
  assert.equal(await known.welcome.showIfDue(ROOT), false);
  assert.equal(known.host.childElementCount, 0);
  const kept = await setup(t, { presented: false });
  assert.equal(await kept.welcome.showIfDue(ROOT), false);
  assert.deepEqual(kept.calls, [['present', 7]]);
});

test('the button follows the ticks; with none it is Just start alone', async (t) => {
  const s = await setup(t);
  await s.show();
  await s.tick('folder:/Users/u/Templates');
  assert.deepEqual(s.buttons(), ['Enter with 3 things', 'Just start']);
  assert.match(s.$('.ws-welcome__hint').textContent, /your system asks you to confirm: Templates\./);
  assert.equal(s.$('.ws-welcome__enter').getAttribute('aria-describedby'), s.$('.ws-welcome__hint').id);
  await s.tick('folder:/Users/u/Templates');
  await s.tick('mode:ask-all');
  assert.deepEqual(s.buttons(), ['Enter with one thing', 'Just start']);
  await s.tick('skill:docx');
  assert.deepEqual(s.buttons(), ['Just start']);
  assert.equal(s.$('.ws-welcome__enter').classList.contains('btn-primary'), true);
  await s.click('.ws-welcome__enter');
  assert.deepEqual(s.did('accept'), [], 'nothing is taken over');
  assert.deepEqual(s.calls.at(-1), ['leave']);
});

test('entering takes over the ticks, then the way back stands in the sidebar', async (t) => {
  const s = await setup(t);
  await s.show();
  await s.click('.ws-welcome__enter');
  assert.deepEqual(s.calls.slice(2), [['accept', ['mode:ask-all', 'skill:docx']], ['taken'], ['leave']]);
  assert.equal(s.host.childElementCount, 0);
  assert.equal(s.back(), 'Something not right?');
  assert.equal(Boolean(s.document.querySelector('#way-back-sidebar .way-back')), true);
  assert.equal(s.document.querySelector('.way-back__status').getAttribute('role'), 'status');
});

test('Just start changes nothing and still leads back, with the same ticks', async (t) => {
  const s = await setup(t);
  await s.show();
  await s.tick('mode:ask-all');
  await s.click('.ws-welcome__start');
  assert.deepEqual(s.did('accept', 'taken'), []);
  await s.goBack();
  assert.deepEqual(s.ticks(), [false, true, false]);
  assert.equal(s.back(), null);
  assert.equal(s.document.activeElement === s.$('.ws-welcome__title'), true);
});

test('back on the selection: entering again makes the difference, and Leave it as it is makes none', async (t) => {
  const s = await setup(t, { reviews: [review(), review({ due: false, suggestions: [FOLDER] })] });
  await s.show();
  await s.click('.ws-welcome__enter');
  await s.goBack();
  assert.deepEqual(s.names(), ['Ask before every step', 'Work with Word files', 'Read Templates'], 'what came along is still a row');
  assert.deepEqual(s.ticks(), [true, true, false]);
  assert.deepEqual(s.buttons(), ['Enter with 2 things', 'Leave it as it is']);
  await s.tick('mode:ask-all');
  await s.tick('skill:docx');
  assert.deepEqual(s.buttons(), ['Enter without them', 'Leave it as it is']);
  await s.tick('skill:docx');
  s.calls.length = 0;
  await s.click('.ws-welcome__enter');
  assert.deepEqual(s.did('accept', 'mode', 'scope'), [['mode', 'smart']], 'the mode of before, and nothing else');
  await s.goBack();
  s.calls.length = 0;
  await s.click('.ws-welcome__start');
  assert.deepEqual(s.did('accept', 'mode', 'scope', 'taken'), []);
});

test('a no to the system leaves that one thing out, and the line says so', async (t) => {
  const s = await setup(t, { accept: (request) => (request.ids.includes(FOLDER.id) ? CANCELLED : { ok: true, root: ROOT, taken: request.ids, failed: [] }) });
  await s.show();
  await s.tick('folder:/Users/u/Templates');
  await s.click('.ws-welcome__enter');
  assert.deepEqual(s.did('accept'), [['accept', [FOLDER.id]], ['accept', ['mode:ask-all', 'skill:docx']]], 'the question by itself, the rest all the same');
  assert.equal(s.host.childElementCount, 0, 'entered');
  assert.equal(s.back(), 'Without Templates, because you did not allow it.');
  await s.goBack();
  assert.equal(s.$('[data-id="folder:/Users/u/Templates"]').checked, false, 'not asked for again by itself');
});

test('what failed keeps the screen, says what and why', async (t) => {
  const s = await setup(t, { accept: () => ({ ok: false, error: { key: 'workspaceWelcome.error.changed' } }) });
  await s.show();
  await s.click('.ws-welcome__enter');
  assert.match(s.$('[role="alert"]').textContent, /changed while you looked at it.*Not taken over: Always ask, docx\./);
  assert.deepEqual(s.did('leave'), []);
  assert.deepEqual(s.ticks(), [true, true, false], 'to try again');
  assert.equal(s.$('.ws-welcome__enter').hasAttribute('aria-disabled'), false);
});

test('more than three: the rest waits behind a button, without a tick', async (t) => {
  const more = ['a', 'b'].map((name) => ({ id: `folder:/${name}`, kind: 'folder', name: `/${name}`, preselected: false, more: true, reason: 'agents' }));
  const s = await setup(t, { reviews: [review({ suggestions: [MODE, SKILL, FOLDER, ...more] })] });
  await s.show();
  assert.equal(s.names().length, 3);
  assert.deepEqual(s.texts('.ws-welcome__more'), ['2 more suggestions']);
  await s.click('.ws-welcome__more');
  assert.deepEqual(s.names().slice(3), ['Read a', 'Read b']);
  assert.deepEqual(s.ticks(), [true, true, false, false, false]);
  assert.equal(s.$('.ws-welcome__more').hidden, true);
  assert.equal(s.document.activeElement.dataset.id, 'folder:/a', 'the keyboard goes on with them');
});

test('nothing to suggest: no empty list, and Just start is the one button', async (t) => {
  const s = await setup(t, { reviews: [review({ suggestions: [], due: false })] });
  assert.equal(await s.welcome.open(), true, 'the workspace page brings it back, due or not');
  assert.deepEqual(s.texts('.ws-welcome__title'), ['proposal is ready']);
  assert.equal(s.$('.ws-welcome__rows').hidden, true);
  assert.equal(s.$('.ws-welcome__more').hidden, true);
  assert.deepEqual(s.buttons(), ['Just start']);
  assert.deepEqual(s.texts('.ws-welcome__kicker'), ['Workspace · ~/OneDrive/proposal']);
  await s.click('.ws-welcome__enter');
  assert.equal(s.back(), null, 'no selection, no way back to one');
});

test('a hit of the field comes along as a row, and holds when the workspace is entered', async (t) => {
  const s = await setup(t);
  await s.show();
  assert.equal(s.welcome.find(), true, '⌘J leads into the field of the welcome');
  s.type('draw');
  assert.equal(s.$('.ws-hit .btn-primary').textContent.trim(), 'Take along');
  await s.press('Enter');
  assert.deepEqual(s.names().at(-1), 'Create images');
  assert.deepEqual(s.did('scope'), [], 'only collected');
  assert.equal(s.$('.ws-find [role="status"]').textContent, 'Create images comes along.');
  assert.deepEqual(s.buttons(), ['Enter with 3 things', 'Just start']);
  await s.click('.ws-welcome__enter');
  assert.deepEqual(s.did('scope'), [['scope', 'generate_image', 'inherit']]);
  await s.goBack();
  await s.tick('tool:generate_image');
  await s.click('.ws-welcome__enter');
  assert.deepEqual(s.did('scope').at(-1), ['scope', 'generate_image', 'offHere'], 'and back again');
});

test('a workspace that took over the switches of the last one says so (#1696)', async (t) => {
  const s = await setup(t, { reviews: [review({ startedLike: 'customer-portal' })] });
  await s.show();
  assert.match(s.$('.ws-welcome__lead').textContent, /customer-portal/);
  const plain = await setup(t);
  await plain.show();
  assert.equal(/undefined|null/.test(plain.$('.ws-welcome__lead').textContent), false);
});

test('the field adds with the dialog of the kit, at once; what is on already leads to its list', async (t) => {
  const hosts = [];
  const s = await setup(t, { extra: { addSandboxHosts: async ({ hosts: added }) => { hosts.push(...added); return { ok: true }; } } });
  await s.show();
  s.type('docs.example.com');
  await s.press('Enter');
  const dialog = s.document.querySelector('.host-modal [role="dialog"]');
  assert.equal(dialog.querySelector('input').value, 'docs.example.com');
  dialog.querySelector('button[type="submit"]').click();
  await s.settle();
  assert.deepEqual(hosts, ['docs.example.com']);
  assert.deepEqual(s.did('taken'), [['taken']], 'what shows it reads again');
  assert.equal(s.document.activeElement === s.$('.ws-find__input'), true);
  assert.equal(s.$('.ws-find__input').value, '');
  s.type('skills');
  const hit = [...s.host.querySelectorAll('.ws-hit')].find((node) => node.querySelector('.ws-hit__name').textContent === 'Skills');
  hit.querySelector('button').click();
  assert.deepEqual(s.calls.at(-1), ['list', 'skill']);
});

test('See everything opens the kit; a file from the tree keeps the way back', async (t) => {
  const s = await setup(t);
  await s.show();
  await s.click('.ws-find__all');
  assert.deepEqual(s.calls.at(-1), ['kit']);
  s.host.classList.add('hidden');
  await s.settle();
  assert.equal(s.back(), 'Nothing you ticked has been taken over yet.');
  s.welcome.chatStarted();
  assert.equal(s.back(), null, 'the first message ends it');
});

test('the way back moves above the columns without the sidebar, and goes by its cross or with the folder', async (t) => {
  const s = await setup(t);
  await s.show();
  await s.click('.ws-welcome__enter');
  s.app.classList.add('app--no-sidebar');
  await s.settle();
  assert.equal(Boolean(s.document.querySelector('#way-back-wide .way-back')), true);
  s.welcome.folderChanged(ROOT);
  assert.equal(s.back(), 'Something not right?', 'the same folder keeps it');
  s.welcome.folderChanged('/Users/u/other');
  assert.equal(s.back(), null);
  s.app.classList.remove('app--no-sidebar');
  await s.show();
  await s.click('.ws-welcome__enter');
  s.document.querySelector('.way-back__close').click();
  assert.equal(s.back(), null);
});

test('German speaks German', async (t) => {
  const s = await setup(t, { locale: 'de' });
  await s.show();
  assert.deepEqual(s.texts('.ws-welcome__title'), ['So würde Snotra proposal einrichten']);
  assert.deepEqual(s.buttons(), ['Mit 2 Dingen eintreten', 'Einfach loslegen']);
  assert.deepEqual(s.names(), ['Vor jedem Schritt fragen', 'Mit Word-Dateien arbeiten', 'Templates lesen']);
});
