// The switches of each workspace (#1696), in the running app. A profile from
// before, with switches for every workspace, comes up with the same things on
// in each one it knows, the file from before beside it, and the system prompt
// in the global AGENTS.md — said in a notice with the way back. A folder opened
// for the first time starts with the switches of the last one, and never with
// what runs commands. The rules themselves are in test/workspace-kit.test.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspaceList, sendChat, switchWorkspace, waitForEncryptionKey, waitForFolderChat, waitForWorkspace } from './helpers/app.mjs';
import { clickOn, focusKey, openKitList, waitForRow } from './helpers/kit.mjs';

const PROMPT = 'Always answer in metric units.';

/** Two folders with a file each, the first one open, and a home of their own. */
async function start(t, { prefs = {}, known = ['garden', 'letters'], also = [] } = {}) {
  const model = await startFakeModel();
  const base = await makeTempDir('snotra-switches-');
  const home = await makeTempDir('snotra-switches-home-');
  const userDataDir = await makeTempDir('snotra-switches-userdata-');
  const folder = (name) => path.join(base, name);
  for (const name of [...known, ...also]) {
    await mkdir(folder(name));
    await writeFile(path.join(folder(name), 'README.md'), `# ${name}\n`, 'utf8');
  }
  await prepareUserData(userDataDir, { workspace: folder(known[0]), modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'folder-history.json'), JSON.stringify({ paths: known.map(folder) }), 'utf8');
  const before = { appLocale: 'en', ...(typeof prefs === 'function' ? prefs(folder) : prefs) };
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify(before), 'utf8');
  const session = { model, home, folder, before, userDataDir };
  const launch = async () => {
    session.snotra = await launchApp({ userDataDir, home });
    session.page = session.snotra.page;
    // The system's questions are answered with yes.
    await session.snotra.app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async (...args) => ({ response: args.at(-1).buttons.findIndex((_, i) => i !== args.at(-1).cancelId) });
    });
    await waitForFolderChat(session.page);
    await waitForEncryptionKey({ userDataDir, mainOutput: session.snotra.mainOutput });
  };
  await launch();
  t.after(async () => {
    await session.snotra.stop().catch(() => {});
    await model.close();
  });
  return Object.assign(session, {
    restart: async () => { await session.snotra.stop(); await launch(); },
    kept: async (name = 'ui-preferences.json') => JSON.parse(await readFile(path.join(userDataDir, name), 'utf8')),
    /** The switches of the open workspace, as main has them. */
    scopes: () => session.page.evaluate(async () => {
      const config = await window.electronAPI.getChatConfiguration({ invokedSkills: [], scope: 'workspace' });
      return Object.fromEntries(config.tools.map((tool) => [tool.name, tool.scope]));
    }),
    goTo: async (name) => {
      await switchWorkspace(session.page, folder(name));
      await waitForWorkspace(session.page, name);
    },
    /** What the model was sent with a question. */
    ask: async (mark) => {
      model.queueAnswer({ match: mark, text: 'Fine.' });
      await sendChat(session.page, `Is this fine? ${mark}`, { t });
      const request = await poll(() => model.requestFor(mark), { what: `the request ${mark}`, explain: () => model.describeRequests() });
      await poll(() => session.page.evaluate(() => !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')), { what: 'run finished' });
      return {
        tools: request.body.tools.map((tool) => tool.function.name),
        said: request.body.messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n'),
      };
    },
  });
}

test('a profile from before: the same things are on, the old file stays, and the system prompt moves with a way back', { timeout: 240000 }, async (t) => {
  const s = await start(t, {
    prefs: (folder) => ({
      baseSystemPrompt: PROMPT,
      pythonExecutionEnabled: true,
      shellExecutionEnabled: false,
      disabledTools: ['fetch_url', 'delegate_task', 'read_chats'],
      memoryUserEnabled: false,
      // Reading web pages was off for everyone and on in this one.
      workspaceScopes: { [folder('letters')]: { tools: { on: ['fetch_url'], off: [] } } },
    }),
  });
  const { page } = s;

  // The list says it as the settings did before: Python on, the shell and reading pages off.
  await openKitList(page, 'shell');
  assert.equal((await waitForRow(page, 'Python')).on, true);
  assert.equal((await waitForRow(page, 'Shell')).on, false);
  await openKitList(page, 'web');
  assert.equal((await waitForRow(page, 'Read web pages')).on, false);
  await openKitList(page, 'memory');
  await poll(() => page.evaluate((key) => document.querySelector(key)?.checked === false, focusKey('switch:global:memory')), { what: 'the global memory not used here' });
  const here = await s.scopes();
  assert.deepEqual([here.run_python, here.shell_execute, here.fetch_url, here.delegate_task, here.read_file_text], ['here', 'offHere', 'offHere', 'offHere', 'everywhere']);
  const first = await s.ask('MARK-A');
  assert.equal(first.tools.includes('fetch_url') || first.tools.includes('delegate_task') || first.tools.includes('shell_execute'), false, first.tools.join(', '));
  assert.equal(first.tools.includes('edit_file'), true);

  // What was there before lies beside it, word for word.
  assert.deepEqual(Object.fromEntries(Object.entries(await s.kept('ui-preferences.json.before-workspace-kit')).filter(([key]) => key in s.before)), s.before);

  // The other one keeps its own difference.
  await s.goTo('letters');
  const there = await s.scopes();
  assert.deepEqual([there.run_python, there.shell_execute, there.fetch_url, there.delegate_task], ['here', 'offHere', 'everywhere', 'offHere']);
  await s.goTo('garden');

  // The system prompt is in AGENTS.md now, the notice says so, and the model gets it as before.
  const file = path.join(s.home, '.snotra', 'AGENTS.md');
  assert.equal(await readFile(file, 'utf8'), `${PROMPT}\n`);
  assert.equal((await s.kept()).baseSystemPrompt, '');
  assert.ok(first.said.includes(PROMPT));
  const NOTICE = '.app-notice[data-notice-id="system-prompt-moved"]';
  assert.match(await page.textContent(NOTICE), /Your system prompt is now in the global AGENTS\.md/);
  assert.ok((await page.textContent(NOTICE)).includes(file), 'with where it is');

  // *Undo*: the file is gone, the prompt works as before.
  await page.click(`${NOTICE} [data-action="undo"]`);
  await poll(async () => (await page.$(NOTICE)) === null, { what: 'the notice gone', explain: () => page.textContent(NOTICE) });
  assert.equal(await readFile(file, 'utf8').catch((error) => error.code), 'ENOENT');
  assert.equal((await s.kept()).baseSystemPrompt, PROMPT);
  assert.ok((await s.ask('MARK-B')).said.includes(PROMPT));

  // The next start moves nothing again; the global rules offer it.
  await s.restart();
  assert.equal(await s.page.$(NOTICE), null);
  assert.deepEqual(await s.scopes(), here, 'the switches stay as they are');
  await openKitList(s.page, 'rules', 'user');
  assert.ok((await waitForRow(s.page, 'Your former system prompt')).text.includes(PROMPT));
  await clickOn(s.page, focusKey('link:system-prompt:0'));
  await poll(async () => (await readFile(file, 'utf8').catch(() => '')) === `${PROMPT}\n`, { what: 'moved after all' });
  await waitForRow(s.page, 'AGENTS.md');
});

test('a new folder starts with the switches of the last one, and with Python and the shell off', { timeout: 180000 }, async (t) => {
  const s = await start(t, { known: ['garden'], also: ['orchard'] });
  const { page, snotra } = s;
  const flip = async (kind, key, on) => {
    await openKitList(page, kind);
    await poll(() => page.evaluate((selector) => Boolean(document.querySelector(selector)), focusKey(`switch:${key}`)), { what: `the switch ${key}` });
    await clickOn(page, focusKey(`switch:${key}`));
    await poll(() => page.evaluate(([selector, value]) => document.querySelector(selector)?.checked === value, [focusKey(`switch:${key}`), on]), { what: `${key} ${on ? 'on' : 'off'}` });
  };
  await flip('web', 'tools:fetch_url', false);
  await flip('rules', 'global:rules', false);
  await flip('shell', 'tools:run_python', true);
  await flip('shell', 'tools:shell_execute', true);
  await poll(async () => (await s.scopes()).shell_execute === 'here', { what: 'commands on in the first' });

  // Opened the way a user does: the list, *New workspace…*, the native dialog.
  await snotra.app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] }); }, s.folder('orchard'));
  await openWorkspaceList(page);
  await page.click('#rooms-open-folder');
  await waitForWorkspace(page, 'orchard');

  await openKitList(page, 'web');
  assert.equal((await waitForRow(page, 'Read web pages')).on, false, 'left out as in the last one');
  assert.equal((await waitForRow(page, 'Search the web')).on, true);
  await openKitList(page, 'rules');
  assert.equal((await waitForRow(page, 'Use the global rules')).on, false);
  await openKitList(page, 'shell');
  assert.deepEqual([(await waitForRow(page, 'Python')).on, (await waitForRow(page, 'Shell')).on], [false, false], 'never passed on');
  const sent = await s.ask('MARK-A');
  assert.deepEqual(['run_python', 'shell_execute', 'fetch_url'].filter((name) => sent.tools.includes(name)), []);

  // From here on each goes its own way.
  await flip('web', 'tools:fetch_url', true);
  await s.goTo('garden');
  const before = await s.scopes();
  assert.deepEqual([before.fetch_url, before.run_python, before.shell_execute], ['offHere', 'here', 'here'], 'the first is as it was');
});
