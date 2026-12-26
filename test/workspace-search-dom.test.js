'use strict';

// The field *What do you need here?* (#1682) on the real markup: on the
// workspace page and alone in its small dialog. What it finds is tested in
// workspace-search.test.js; here it is what happens then — the call main
// gets, what the field says afterwards, and where the keyboard is.
//
// Nodes are compared as booleans, as in workspace-page-dom.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer } = require('./helpers/dom.js');
const { ROOT, OTHER, sources, setup, text } = require('./helpers/workspace-page.js');

/** The sources with a scope on every tool, skill and server, as main sends them. */
function scoped({ tools = {}, skills = {}, servers = {}, patch = {} } = {}) {
  const data = sources(patch);
  const scopeOf = (item, given) => given[item.name || item.id] || (item.on ?? (item.state === 'on' || item.enabled) ? 'everywhere' : 'off');
  data.config.tools = data.config.tools.map((tool) => {
    // Nothing is off for every workspace any more (#1696): a tool that is off is off here.
    const scope = tools[tool.name] || (tool.on || tool.reason === 'notConfigured' ? 'everywhere' : 'offHere');
    return { ...tool, scope, on: tool.reason === 'notConfigured' ? false : scope === 'everywhere' || scope === 'here' };
  });
  data.config.skills = data.config.skills.map((skill) => {
    const scope = scopeOf(skill, skills);
    return { ...skill, scope, state: scope === 'everywhere' || scope === 'here' ? 'on' : 'off' };
  });
  data.catalog.servers = data.catalog.servers.map((server) => ({ ...server, scope: scopeOf(server, servers) }));
  return data;
}

/** The field alone, as ⌘J opens it. */
async function openField(t, options = {}) {
  const s = await setup(t, { data: scoped(), ...options });
  await s.openFolder();
  s.dialog.find();
  await s.settle();
  return withField(s);
}

function withField(s) {
  const $ = (selector) => s.document.querySelector(`#modal-workspace ${selector}`);
  const press = (key, options = {}, target = s.document.activeElement) => {
    const event = new s.dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    target.dispatchEvent(event);
    return event;
  };
  return Object.assign(s, {
    $,
    press,
    input: () => $('.ws-find__input'),
    type(value) {
      $('.ws-find__input').value = value;
      $('.ws-find__input').dispatchEvent(new s.dom.window.Event('input', { bubbles: true }));
    },
    hits: () => [...s.document.querySelectorAll('#modal-workspace .ws-hit')],
    names: () => [...s.document.querySelectorAll('#modal-workspace .ws-hit__name')].map(text),
    chosen: () => $('.ws-hit[aria-current="true"]'),
    said: () => text($('.ws-find [role="status"]')),
    sent: (name) => s.calls.filter(([kind]) => kind === name).map(([, request]) => request),
    small: () => $('.ws-dialog--field') !== null,
    inField: () => s.document.activeElement === $('.ws-find__input'),
    async enter() {
      const event = press('Enter');
      await s.settle();
      return event;
    },
  });
}

/** Main answers a change by carrying it out, as the real one does. */
const carryOut = (state) => (request, { setData }) => {
  const list = { tools: 'tools', skills: 'skills', mcpServers: 'servers' }[request.kind];
  for (const name of request.names) state[list] = { ...state[list], [name]: request.scope === 'inherit' ? 'everywhere' : request.scope };
  setData(scoped(state));
  return { ok: true, root: request.root };
};

test('⌘J opens the field alone, in the workspace\'s name, with the keyboard in it', async (t) => {
  const s = await openField(t);
  assert.equal(s.shown(), true);
  assert.equal(s.small(), true);
  assert.equal(s.inField(), true);
  assert.equal(s.input().getAttribute('aria-label'), 'What do you need here?');
  assert.equal(s.$('.ws-dialog').getAttribute('aria-label'), 'Get what you need for customer-portal');
  assert.equal(s.$('.ws-page').hidden, true, 'the page waits behind it');
  assert.equal(text(s.document.getElementById('modal-workspace-note')), 'What you change here applies only in customer-portal.');
  assert.equal(s.document.getElementById('modal-workspace-note').hidden, false);
  assert.equal(s.hits().length, 0);
  assert.match(text(s.$('.ws-find__start')), /^What is different here /);
});

test('⌘J again keeps the field and marks what is typed; without a folder there is none', async (t) => {
  const s = await openField(t);
  s.type('minutes');
  s.document.getElementById('modal-workspace-done').focus();
  s.dialog.find();
  assert.equal(s.inField(), true);
  assert.deepEqual([s.input().selectionStart, s.input().selectionEnd], [0, 7]);
  s.dialog.close();
  s.appStore.rootPath = null;
  assert.equal(s.dialog.find(), false);
  assert.equal(s.shown(), false);
});

test('Return switches the first hit on here, with the call of the row\'s own menu, and says so', async (t) => {
  const state = {};
  const s = await openField(t, { setScope: carryOut(state) });
  s.type('draw');
  assert.equal(s.names()[0], 'Create images');
  assert.equal(text(s.chosen().querySelector('.btn-primary')), 'Switch on here');
  const event = await s.enter();
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(s.sent('setScope'), [{ root: ROOT, kind: 'tools', names: ['generate_image'], scope: 'inherit' }]);
  assert.equal(text(s.chosen().querySelector('.ws-hit__said')), 'Create images is on here now.');
  assert.equal(s.said(), 'Create images is on here now.');
  assert.match(text(s.chosen()), /On, as everywhere/);
  assert.equal(s.inField(), true, 'the next word can be typed at once');

  // The same as on the page: the menu of the row makes the same request.
  const [fromField] = s.sent('setScope');
  s.setData(scoped());
  for (const fn of s.listeners.permissions) fn({});
  await s.settle();
  s.$('.ws-find__all').click();
  await s.settle();
  s.row('tool:generate_image').querySelector('.ws-row__menu-btn').click();
  s.row('tool:generate_image').querySelector('.ws-menu [data-choice="inherit"]').click();
  await s.settle();
  assert.deepEqual(s.sent('setScope').at(-1), fromField);
});

test('what is on already says so; Return changes nothing, a second one after switching on neither', async (t) => {
  const state = {};
  const s = await openField(t, { setScope: carryOut(state) });
  s.type('mr-review');
  await s.enter();
  assert.deepEqual(s.sent('setScope'), []);
  assert.equal(text(s.chosen().querySelector('.ws-hit__said')), 'Already on. Nothing changed.');
  s.type('draw');
  await s.enter();
  await s.enter();
  assert.equal(s.sent('setScope').length, 1);
});

test('Undo takes the change back to exactly what it was', async (t) => {
  const state = {};
  const s = await openField(t, { setScope: carryOut(state) });
  s.type('draw');
  await s.enter();
  const undo = [...s.chosen().querySelectorAll('button')].find((button) => text(button) === 'Undo');
  assert.equal(undo.getAttribute('aria-label'), 'Undo: Create images');
  undo.focus();
  undo.click();
  await s.settle();
  assert.deepEqual(s.sent('setScope').at(-1), { root: ROOT, kind: 'tools', names: ['generate_image'], scope: 'offHere' });
  assert.equal(s.said(), 'Undone: Create images.');
  assert.equal(text(s.chosen().querySelector('.btn-primary')), 'Switch on here', 'it can be switched on again');
  assert.equal(s.$('.ws-find').contains(s.document.activeElement), true, 'the keyboard is not lost with the button');
});

test('what was changed stands under the empty field, each with its Undo', async (t) => {
  const state = {};
  const s = await openField(t, { setScope: carryOut(state) });
  s.type('draw');
  await s.enter();
  s.press('Escape');
  assert.equal(s.shown(), true, 'the first Escape empties the field');
  assert.equal(s.input().value, '');
  assert.equal(text(s.$('.ws-find__label')), 'Just changed');
  assert.deepEqual(s.names(), ['Create images']);
  await s.enter();
  assert.equal(s.sent('setScope').length, 1, 'Return acts on hits only');
  s.press('Escape');
  await s.settle();
  assert.equal(s.shown(), false, 'the second one closes');
});

test('the system\'s question is announced; a no leaves everything as it was', async (t) => {
  // As main answers a no to one of its own questions: nothing failed, nothing was stored.
  const s = await openField(t, {
    data: scoped({ tools: { shell_execute: 'offHere' } }), setScope: ({ root, names }) => ({ ok: true, root, notConfirmed: names }),
  });
  s.type('commands');
  assert.equal(s.names()[0], 'Run commands');
  assert.match(text(s.chosen()), /Your system asks you first\./);
  await s.enter();
  assert.deepEqual(s.sent('setScope'), [{ root: ROOT, kind: 'tools', names: ['shell_execute'], scope: 'here' }]);
  assert.equal(text(s.chosen().querySelector('.ws-hit__said')), 'Not confirmed. Nothing changed.');
  assert.equal(text(s.chosen().querySelector('.btn-primary')), 'Switch on here');
});

test('a refusal is said under the hit, a call that throws as well', async (t) => {
  let answer = () => ({ ok: false, error: { key: 'permissions.error.notConfirmed' } });
  const s = await openField(t, { setScope: () => answer() });
  const { t: translate } = await importRenderer('i18n.js');
  t.mock.method(console, 'warn', () => {});
  s.type('draw');
  await s.enter();
  assert.equal(text(s.chosen().querySelector('.ws-hit__said')), translate('permissions.error.notConfirmed'));
  answer = () => { throw new Error('gone'); };
  await s.enter();
  assert.equal(text(s.chosen().querySelector('.ws-hit__said')), translate('workspacePage.menu.failed'));
  assert.equal(s.$('[aria-disabled="true"]'), null, 'the field is free again');
});

test('while one change is under way, another Return does nothing', async (t) => {
  let done;
  const s = await openField(t, { setScope: () => new Promise((resolve) => { done = resolve; }) });
  s.type('draw');
  await s.enter();
  await s.enter();
  assert.equal(s.chosen().querySelector('.btn-primary').getAttribute('aria-disabled'), 'true');
  assert.equal(s.sent('setScope').length, 1);
  done({ ok: true, root: ROOT });
  await s.settle();
});

test('a held Return, a word still being composed and a Return with a modifier switch nothing on', async (t) => {
  const s = await openField(t);
  s.type('draw');
  s.press('Enter', { repeat: true });
  s.press('Enter', { isComposing: true });
  s.press('Enter', { shiftKey: true });
  await s.settle();
  assert.deepEqual(s.sent('setScope'), []);
});

test('Up and Down choose, round the ends, and the choice is read out', async (t) => {
  const s = await openField(t);
  s.type('files');
  const count = s.hits().length;
  assert.ok(count > 1, s.names().join(', '));
  const at = () => s.hits().indexOf(s.chosen());
  assert.equal(at(), 0);
  assert.equal(s.press('ArrowDown').defaultPrevented, true);
  assert.equal(at(), 1);
  assert.equal(s.said().startsWith(s.names()[1]), true);
  s.press('ArrowUp');
  s.press('ArrowUp');
  assert.equal(at(), count - 1);
  assert.equal(s.hits().filter((hit) => hit.hasAttribute('aria-current')).length, 1);
  assert.equal(s.inField(), true);
});

test('nothing found says so and leads to the complete view', async (t) => {
  const s = await openField(t);
  s.type('zeppelin');
  assert.equal(text(s.$('.ws-find__none-title')), 'Nothing here for “zeppelin”');
  await s.enter();
  assert.equal(s.shown(), true);
  s.$('.ws-find__none button').click();
  await s.settle();
  assert.equal(s.small(), false, 'the sheet has grown into the page');
  assert.equal(s.$('.ws-page').hidden, false);
  assert.equal(s.input().value, '');
  assert.equal(s.document.activeElement.classList.contains('ws-page__name'), true);
  assert.equal(s.document.getElementById('modal-workspace-note').hidden, true);
  assert.equal(s.$('.ws-dialog').getAttribute('aria-label'), 'Kit of customer-portal');
});

test('on the page the hits take its place and give it back', async (t) => {
  const s = withField(await setup(t, { data: scoped() }));
  await s.openFolder();
  await s.openPage();
  assert.equal(s.small(), false);
  assert.equal(s.$('.ws-find__all').hidden, true, 'the complete view is right below');
  assert.equal(s.$('.ws-page').hidden, false);
  assert.equal(s.$('.ws-find__panel').hidden, true);
  s.input().focus();
  s.type('minutes');
  assert.equal(s.$('.ws-page').hidden, true);
  assert.equal(s.names()[0], 'meeting-protocol');
  s.$('.ws-find__clear').click();
  assert.equal(s.$('.ws-page').hidden, false);
  assert.equal(s.inField(), true);
});

test('a tool without its key leads to where the key goes in', async (t) => {
  const s = await openField(t);
  s.type('internet');
  assert.equal(s.names()[0], 'Search the web');
  assert.equal(text(s.chosen().querySelector('.btn-primary')), 'Set up…');
  await s.enter();
  assert.equal(s.settings.length, 1);
  assert.deepEqual(s.sent('setScope'), []);
});

test('a global skill that is not used leads to its list: it is added there for every workspace (#1696)', async (t) => {
  const s = await openField(t);
  s.type('minutes');
  assert.equal(s.names()[0], 'meeting-protocol');
  await s.enter();
  assert.deepEqual(s.settings, [{ menu: 'kit.global.skill', list: { kind: 'skills', source: 'user', name: '' } }]);
  assert.deepEqual(s.sent('setScope'), []);
});

test('a kind is shown on the page, opened', async (t) => {
  const s = await openField(t);
  s.type('procedures');
  const at = s.names().indexOf('Procedures');
  s.hits()[at].querySelector('button').click();
  await s.settle();
  assert.equal(s.small(), false);
  assert.equal(Boolean(s.$('.ws-kind[data-kind="skill"]')), true);
});

test('an address written out goes into the host dialog; what was added stands on top with its Undo', async (t) => {
  const data = scoped();
  const withHost = scoped();
  withHost.overview.workspaces[0].hosts = ['gitlab.example.com', 'docs.example.com'];
  let s = null;
  s = await openField(t, {
    data,
    extra: {
      addSandboxHosts: async () => { s.setData(withHost); return { ok: true }; },
      removeWorkspaceToolHost: async () => { s.setData(data); return { ok: true }; },
    },
  });
  s.type('docs.example.com');
  assert.deepEqual(s.names(), ['docs.example.com']);
  await s.enter();
  const field = s.document.querySelector('.host-dialog input');
  assert.equal(field.value, 'docs.example.com', 'typed once is enough');
  field.closest('form').querySelector('button[type="submit"]').click();
  await s.settle();
  assert.equal(s.calls.filter(([name]) => name === 'addSandboxHosts').length, 1);
  assert.equal(s.names()[0], 'docs.example.com');
  assert.match(text(s.hits()[0]), /docs\.example\.com was added here\./);
  assert.equal(s.inField(), true);
  [...s.hits()[0].querySelectorAll('button')].find((button) => text(button) === 'Undo').click();
  await s.settle();
  assert.deepEqual(s.calls.find(([name]) => name === 'removeWorkspaceToolHost').slice(1), ['docs.example.com', ROOT]);
});

test('another workspace starts with an empty field', async (t) => {
  const s = await openField(t, { setScope: carryOut({}) });
  s.type('draw');
  await s.enter();
  s.appStore.rootPath = OTHER;
  await s.dialog.refresh();
  await s.settle();
  assert.equal(s.input().value, '');
  assert.equal(s.hits().length, 0, 'the change was made in the other one');
  assert.equal(text(s.document.getElementById('modal-workspace-note')), 'What you change here applies only in proposal-utilities.');
});

test('another language: the words change, and what is typed is looked for in them', async (t) => {
  const s = await openField(t);
  const { setLocale } = await importRenderer('i18n.js');
  s.type('internet');
  setLocale('de');
  await s.settle();
  assert.equal(s.input().getAttribute('aria-label'), 'Was brauchst du hier?');
  assert.equal(s.names()[0], 'Im Web suchen');
  s.type('bilder');
  assert.equal(s.names()[0], 'Bilder erzeugen');
  setLocale('en');
});

test('what a skill says about itself is text', async (t) => {
  const data = scoped();
  data.config.skills[1].description = 'Writes minutes <img src=x onerror=alert(1)>';
  const s = await openField(t, { data });
  s.type('minutes');
  assert.equal(s.$('.ws-hit img'), null);
  assert.match(text(s.chosen()), /<img src=x/);
});

test('closing gives the keyboard back to where it was', async (t) => {
  const s = withField(await setup(t, { data: scoped() }));
  await s.openFolder();
  const chat = s.document.getElementById('chat-input');
  chat.focus();
  s.dialog.find();
  await s.settle();
  s.press('Escape');
  assert.equal(s.shown(), false);
  assert.equal(s.document.activeElement === chat, true);
});

test('taking a change back: for every sort of item the way it came from', async (t) => {
  await setup(t);
  const { itemThatUndoes } = await importRenderer('utils', 'workspace-changes.js');
  const scope = (own, choice, scopeNow, names = ['a', 'b']) => itemThatUndoes(
    { scope: scopeNow, menu: { kind: 'tools', items: [{ choice, names }, ...(own ? [{ choice: 'inherit', names }] : [])] } }, { choice, names },
  );
  assert.deepEqual(scope(false, 'here', 'offHere'), { choice: 'inherit', names: ['a', 'b'] });
  assert.deepEqual(scope(false, 'offHere', 'everywhere'), { choice: 'inherit', names: ['a', 'b'] });
  assert.deepEqual(scope(true, 'inherit', 'offHere'), { choice: 'offHere', names: ['a', 'b'] });
  assert.deepEqual(scope(true, 'inherit', 'here'), { choice: 'here', names: ['a', 'b'] });
  const mode = { menu: { kind: 'mode', items: [{ action: 'mode', value: 'smart', checked: true }, { action: 'mode', value: 'auto', checked: false }] } };
  assert.equal(itemThatUndoes(mode, mode.menu.items[1]), mode.menu.items[0]);
});
