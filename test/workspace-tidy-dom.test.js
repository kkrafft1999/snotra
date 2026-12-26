'use strict';

// Tidying up a workspace (#1686) on the real markup: what is different here
// in at most eight lines, the offer, *Put away*, *Undo* and *Keep*, on the
// page and under the field that stands alone.
//
// Nodes are compared as booleans, as in workspace-page-dom.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');
const { ROOT, GLAB, sources, setup, text } = require('./helpers/workspace-page.js');

const HOST = 'gitlab.example.com';
const FOLDER = '/Users/u/Templates/Styleguide';
const KEYS = [`host:${HOST}`, `folder:${FOLDER}`, 'server:atlassian', 'skill:meeting-protocol'];

/** What `KEYS` name, all of it *Only here*; `away` is what was put away since. */
function data(away = new Set(), { credentials = [], granted = [] } = {}) {
  const out = sources();
  const scope = (key, item, on) => ({ ...item, scope: away.has(key) ? 'off' : on });
  // What runs commands and other workspaces' chats are off until a workspace has them (#1696).
  const needsGrant = new Set(['shell_execute', 'read_chats']);
  out.config.tools = out.config.tools.map((tool) => {
    if (!needsGrant.has(tool.name)) return { ...tool, scope: 'everywhere' };
    const on = granted.includes(tool.name) && !away.has(`tool:${tool.name}`);
    return { ...tool, on, reason: on ? null : 'switchedOff', scope: on ? 'here' : 'offHere' };
  });
  out.config.skills = out.config.skills.map((skill) => (skill.source === 'user-snotra' ? { ...scope('skill:meeting-protocol', skill, 'here'), state: 'on' } : skill));
  out.config.mcpServers = [
    { id: 'gitlab', available: false, scope: 'offHere' },
    { id: 'atlassian', available: !away.has('server:atlassian'), scope: away.has('server:atlassian') ? 'off' : 'here' },
  ];
  const [ws] = out.overview.workspaces;
  ws.programs = ws.programs.map((program) => ({ ...program, credentials }));
  ws.hosts = ws.hosts.filter((host) => !away.has(`host:${host}`));
  ws.readFolders = ws.readFolders.filter((folder) => !away.has(`folder:${folder.path}`));
  return out;
}

async function open(t, { unused = KEYS, counted = 20, answers = {}, alone = false, credentials, granted, files, locale } = {}) {
  const away = new Set();
  const settled = new Set();
  let s = null;
  const change = (keys, on) => {
    for (const key of keys) { if (on) away.add(key); else away.delete(key); }
    const next = data(away, { credentials, granted });
    if (files) next.files = files;
    s.setData(next);
    return { ok: true };
  };
  const scopeKey = { mcpServers: 'server', skills: 'skill', tools: 'tool' };
  const first = data(away, { credentials, granted });
  if (files) first.files = files;
  s = await setup(t, {
    data: first,
    locale,
    setScope: (request) => change(request.names.map((name) => `${scopeKey[request.kind]}:${name}`), request.scope !== 'here'),
    extra: {
      getUnusedInWorkspace: () => ({ ok: true, counted, needed: 20, unused: unused.filter((key) => !settled.has(key)) }),
      settleUnusedInWorkspace: ({ keys, on }) => { for (const key of keys) { if (on) settled.add(key); else settled.delete(key); } return { ok: true }; },
      removeWorkspaceToolHost: (host) => change([`host:${host}`], true),
      removeReadFolder: (folder) => change([`folder:${folder}`], true),
      addSandboxHosts: ({ hosts }) => answers.hosts?.() ?? change(hosts.map((host) => `host:${host}`), false),
      restoreReadFolders: ({ paths }) => answers.folders?.() ?? { ...change(paths.map((p) => `folder:${p}`), false), restored: paths },
      ...answers.extra,
    },
  });
  await s.openFolder();
  if (alone) s.dialog.find();
  else s.dialog.open();
  await s.settle();
  const $ = (selector) => s.document.querySelector(`#modal-workspace ${alone ? '.ws-find' : '.ws-page'} ${selector}`);
  const all = (selector) => [...s.document.querySelectorAll(`#modal-workspace ${alone ? '.ws-find' : '.ws-page'} ${selector}`)];
  return Object.assign(s, {
    $, all, away, settled,
    chips: () => all('.ws-tidy__name').map(text),
    lines: () => all('.ws-tidy__line').map(text),
    button: (key) => $(`[data-focus-key="tidy:${key}"]`),
    async click(key) {
      $(`[data-focus-key="tidy:${key}"]`).click();
      for (let i = 0; i < 6; i += 1) await s.settle();
    },
    focus: () => s.document.activeElement?.dataset.focusKey,
    said: () => text(s.document.querySelector('#modal-workspace .ws-find > [role="status"]')),
    did: (name) => s.calls.filter(([kind]) => kind === name).map(([, ...args]) => args),
  });
}

test('too few chats, or everything used: no offer, and nothing says why', async (t) => {
  for (const options of [{ counted: 19 }, { unused: [] }, { unused: ['host:not-here.example.com', 'tool:write_file', 'nonsense'] }]) {
    const s = await open(t, options);
    assert.equal(s.$('.ws-tidy__offer') === null, true);
    s.dialog.close({ returnFocus: false });
  }
});

test('the offer names what was not used, all ticked, and puts nothing away by itself', async (t) => {
  const s = await open(t);
  assert.equal(text(s.$('.ws-tidy__title')), 'Not used here in the last 20 chats');
  assert.deepEqual(s.chips().sort(), ['Atlassian', 'Styleguide', HOST, 'meeting-protocol'].sort());
  assert.equal(s.all('.ws-tidy__chip input').every((box) => box.checked), true);
  assert.match(text(s.$('.ws-tidy__note')), /asks you again, also with Undo\. An MCP server/);
  assert.equal(s.all('.ws-tidy__chip').find((chip) => text(chip) === 'Styleguide').title, FOLDER);
  for (const name of ['setScope', 'removeWorkspaceToolHost', 'removeReadFolder', 'settleUnusedInWorkspace']) assert.equal(s.did(name).length, 0, name);
  assert.equal(/\d{4}|yesterday|ago|January|days/.test(text(s.$('.ws-tidy'))), false, 'no date');
});

test('Put away makes the calls of the rows\' own menus, says so and gives the keyboard to Undo', async (t) => {
  const s = await open(t);
  s.button('put-away').focus();
  await s.click('put-away');
  assert.deepEqual(s.did('removeWorkspaceToolHost'), [[HOST, ROOT]]);
  assert.deepEqual(s.did('removeReadFolder'), [[FOLDER, { scope: 'workspace', root: ROOT }]]);
  assert.deepEqual(s.did('setScope').map(([request]) => [request.kind, request.names, request.scope]).sort(), [
    ['mcpServers', ['atlassian'], 'follow'], ['skills', ['meeting-protocol'], 'inherit'],
  ].sort(), 'a server by follow, which keeps what was chosen about reading');
  assert.equal(s.focus(), 'tidy:undo');
  assert.match(s.said(), /^Put away: .+ and 1 more\.$/);
  assert.equal(s.$('.ws-tidy__chips') === null, true);
  assert.deepEqual([...s.settled].sort(), [...KEYS].sort());
});

test('the shell and other workspaces\' chats, granted here and not used, are offered as well (#1696)', async (t) => {
  const granted = ['shell_execute', 'read_chats'];
  const s = await open(t, { granted, unused: granted.map((name) => `tool:${name}`) });
  assert.deepEqual(s.chips(), ['Run commands', 'Read chats of other workspaces']);
  await s.click('put-away');
  assert.deepEqual(s.did('setScope').flatMap(([request]) => request.names).sort(), [...granted].sort());
  assert.deepEqual([...s.away].sort(), ['tool:read_chats', 'tool:shell_execute']);
  await s.click('undo');
  assert.equal(s.away.size, 0);
});

test('what is unticked stays and is not asked about again; nothing ticked, nothing to put away', async (t) => {
  const s = await open(t);
  for (const key of KEYS) s.button(`thing:${key}`).click();
  assert.equal(s.button('put-away').getAttribute('aria-disabled'), 'true');
  assert.equal(s.$('.ws-tidy__note').hidden, true, 'nothing ticked needs a confirmation');
  await s.click('put-away');
  assert.equal(s.away.size, 0);
  s.button('thing:skill:meeting-protocol').click();
  await s.click('put-away');
  assert.deepEqual([...s.away], ['skill:meeting-protocol']);
  assert.equal(s.settled.size, KEYS.length);
});

test('Undo brings everything back the way it was granted, and the offer with it', async (t) => {
  const s = await open(t);
  await s.click('put-away');
  await s.click('undo');
  assert.deepEqual(s.did('addSandboxHosts'), [[{ hosts: [HOST], scope: 'workspace', root: ROOT }]]);
  assert.deepEqual(s.did('restoreReadFolders'), [[{ root: ROOT, paths: [FOLDER] }]]);
  assert.equal(s.did('setScope').slice(2).every(([request]) => request.scope === 'here'), true);
  assert.equal(s.away.size, 0);
  assert.equal(s.chips().length, KEYS.length);
  assert.equal(s.focus(), 'tidy:put-away');
  assert.match(s.said(), /^Back again: /);
});

test('a refused confirmation leaves the thing away, says so and keeps Undo for it', async (t) => {
  let refuse = true;
  const s = await open(t, { answers: { hosts: () => (refuse ? { ok: false, code: 'cancelled' } : null) } });
  await s.click('put-away');
  await s.click('undo');
  assert.equal(text(s.$('.ws-tidy__title')), `Still put away: ${HOST}.`);
  assert.match(s.said(), /It was not confirmed\./);
  assert.deepEqual([...s.away], [`host:${HOST}`]);
  assert.equal(s.focus(), 'tidy:undo');
  refuse = false;
  await s.click('undo');
  assert.equal(s.away.size, 0);
  assert.equal(s.did('restoreReadFolders').length, 1, 'what is back is not asked for again');
});

test('Keep changes nothing here and ends the offer; Undo opens it again', async (t) => {
  const s = await open(t);
  await s.click('keep');
  assert.equal(s.away.size, 0);
  assert.match(text(s.$('.ws-tidy__title')), /after 20 more chats at the earliest/);
  assert.equal(s.focus(), 'tidy:undo');
  await s.click('undo');
  assert.equal(s.settled.size, 0);
  assert.equal(s.chips().length, KEYS.length);
});

test('a thing main refuses to take away is named, the rest is put away', async (t) => {
  const s = await open(t, { answers: { extra: { removeReadFolder: () => ({ ok: false }) } } });
  await s.click('put-away');
  assert.match(text(s.$('.ws-tidy__said')), /^Put away: .*This could not be put away: Styleguide\.$/);
  assert.equal(s.settled.has(`folder:${FOLDER}`), false);
});

test('a program is offered only when Undo could bring it back', async (t) => {
  const unused = [`program:${GLAB}`];
  const chips = async (options) => {
    const s = await open(t, { unused, ...options });
    const names = s.chips();
    s.dialog.close({ returnFocus: false });
    return names;
  };
  assert.deepEqual(await chips({ files: { [GLAB]: 'executable' } }), ['glab']);
  assert.deepEqual(await chips({ files: { [GLAB]: 'missing' } }), [], 'not installed: main would refuse it');
  assert.deepEqual(await chips({ files: { [GLAB]: 'executable' }, credentials: [{ name: 'GITLAB_TOKEN', id: 'abcdefgh' }] }), [], 'its credential would be gone');
});

test('the overview unfolds in place, names both halves and leads to the rows', async (t) => {
  const s = await open(t);
  const toggle = () => s.button('start');
  assert.equal(toggle().getAttribute('aria-expanded'), 'false');
  assert.match(text(toggle()), /^What is different here /);
  toggle().focus();
  await s.click('start');
  assert.equal(toggle().getAttribute('aria-expanded'), 'true');
  assert.equal(s.focus(), 'tidy:start');
  assert.deepEqual(s.all('.ws-tidy__group-title').map(text), ['Different from everywhere', 'Added here']);
  assert.ok(s.lines().length > 0 && s.lines().length <= 8);
  s.all('.ws-tidy__line').at(-1).click();
  await s.settle();
  assert.equal(s.$('.ws-kind') !== null, true, 'its kind is open');
  assert.equal(s.$('.ws-tidy') === null, true, 'and the overview steps aside');
});

test('under the field alone it is the same, and what is typed takes its place', async (t) => {
  const s = await open(t, { alone: true });
  assert.equal(s.chips().length, KEYS.length);
  await s.click('put-away');
  assert.equal(s.focus(), 'tidy:undo');
  s.$('.ws-find__input').value = 'web';
  s.$('.ws-find__input').dispatchEvent(new s.dom.window.Event('input', { bubbles: true }));
  assert.equal(s.$('.ws-tidy') === null, true);
});

test('German speaks to the user as du', async (t) => {
  const s = await open(t, { locale: 'de' });
  assert.equal(text(s.$('.ws-tidy__title')), 'In den letzten 20 Chats hier nicht benutzt');
  assert.match(text(s.$('.ws-tidy__note')), /fragt dich das System noch einmal/);
});

test('never more than eight lines, and nothing left out', async () => {
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { describeDifferences, MAX_DIFFERENCES } = await importRenderer('utils', 'workspace-tidy-view.js');
  const kind = (id, what) => ({ id, name: id, symbol: id, column: 'demand', cell: { what: { here: `${id}-added`, offHere: `${id}-off`, readOnly: '' }, here: 'x', readOnly: '', offHere: `Off here: ${id}-off`, ...what } });
  const kinds = [
    ...['memory', 'rules', 'skill', 'agents', 'files', 'shell', 'web', 'mcp', 'image', 'chats'].map((id) => kind(id)),
    { id: 'settings', name: 'Settings', symbol: 'mode', column: 'settings', cell: { what: { here: '2 blocks' }, values: ['mode', 'model', 'sandbox'].map((id) => ({ id, symbol: id, label: id, text: `${id}-own`, differs: true })) } },
  ];
  const groups = describeDifferences(kinds);
  const lines = groups.flatMap((group) => group.lines);
  assert.ok(lines.length <= MAX_DIFFERENCES, `${lines.length} lines`);
  const said = lines.map((line) => `${line.text} ${line.detail}`).join('\n');
  for (const { id } of kinds.slice(0, 10)) {
    assert.ok(said.includes(`${id}-off`), `${id} off`);
    assert.ok(said.includes(id === 'agents' ? 'agents' : `${id}-added`), `${id} added`);
  }
  for (const part of ['mode-own', 'model-own', 'sandbox-own', '2 blocks']) assert.ok(said.includes(part), part);
  const few = describeDifferences(kinds.slice(0, 1));
  assert.deepEqual(few.flatMap((group) => group.lines.map((line) => line.text)), ['Off here: memory-off', 'memory-added'], 'little stays apart');
});
