// Tidying up a workspace (#1686) in the running app, with the real main
// process behind it: a chat is counted, the twentieth makes the offer, *Put
// away* takes away what it names, *Undo* brings it back only past the
// system's question. By keyboard alone.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { axeViolations, describeViolations } from './helpers/axe.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';
import { openKit } from './helpers/kit.mjs';
import { seedCountedChats } from './helpers/workspaces.mjs';

const HOST = 'fonts.example.com:443';
const KEYS = [`host:${HOST}`, 'skill:planting-plan', 'tool:read_chats'];

test('the twentieth chat without a use makes the offer; Put away and Undo', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-tidy-');
  const home = await makeTempDir('snotra-tidy-home-');
  const userDataDir = await makeTempDir('snotra-tidy-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  for (const name of ['planting-plan', 'just-fetched']) {
    const skill = path.join(home, '.agents', 'skills', name);
    await mkdir(skill, { recursive: true });
    await writeFile(path.join(skill, 'SKILL.md'), `---\nname: ${name}\ndescription: Draws a ${name}.\n---\nDo it.\n`, 'utf8');
  }
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en', shellExecutionEnabled: true, activeSkills: [], disabledTools: ['read_chats'] }), 'utf8');
  await seedCountedChats({ userDataDir, root: workspace, count: 19, idle: KEYS });
  const snotra = await launchApp({ userDataDir, home });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { app, page } = snotra;
  await app.evaluate(({ dialog }) => {
    globalThis.__asked = [];
    globalThis.__answer = 'yes';
    dialog.showMessageBox = async (...args) => {
      const options = args.at(-1);
      globalThis.__asked.push(options.message);
      const no = options.cancelId ?? 0;
      return { response: globalThis.__answer === 'yes' ? options.buttons.findIndex((_, i) => i !== no) : no };
    };
  });
  const answerWith = (value) => app.evaluate((_electron, next) => { globalThis.__answer = next; globalThis.__asked.length = 0; }, value);
  const asked = () => app.evaluate(() => globalThis.__asked.length);
  const call = (method, ...args) => page.evaluate(([name, list]) => window.electronAPI[name](...list), [method, args]);
  const focused = () => page.evaluate(() => document.activeElement?.dataset.focusKey ?? null);
  const said = () => page.evaluate(() => document.querySelector('#kit-panel .ws-find > [role="status"]').textContent);
  const names = () => page.evaluate(() => [...document.querySelectorAll('#kit-panel .ws-tidy__name')].map((el) => el.textContent));

  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  const overview = await poll(async () => { const o = await call('getSandboxOverview'); return o?.activeRoot ? o : null; }, { what: 'the folder open' });
  if (overview.platformCapabilities?.secureStorage !== true) {
    t.skip('no encrypted storage here (a Linux runner without a keyring): no host can be allowed for the workspace');
    return;
  }
  const root = overview.activeRoot;
  assert.equal((await call('addSandboxHosts', { hosts: [HOST], scope: 'workspace' })).ok, true);
  await call('setWorkspaceScope', { root, kind: 'skills', names: ['planting-plan', 'just-fetched'], scope: 'here' });
  await call('setWorkspaceScope', { root, kind: 'tools', names: ['read_chats'], scope: 'here' });
  const own = async () => {
    const config = await call('getChatConfiguration', { invokedSkills: [], scope: 'workspace' });
    const policy = await call('getSandboxOverview');
    return {
      here: [...config.skills, ...config.tools].filter((entry) => entry.scope === 'here').map((entry) => entry.name).sort(),
      hosts: policy.workspaces.find((entry) => entry.root === root)?.hosts ?? [],
    };
  };
  const before = await own();
  assert.deepEqual(before, { here: ['just-fetched', 'planting-plan', 'read_chats', 'shell_execute'], hosts: [HOST] });

  await t.test('19 counted chats are too few; a real one is the twentieth', async () => {
    assert.deepEqual(await call('getUnusedInWorkspace', root), { ok: true, counted: 19, needed: 20, unused: [] });
    model.queueAnswer({ match: 'E2E-TIDY', text: 'Fine.' });
    await page.evaluate(() => document.getElementById('btn-chat-new').click());
    await sendChat(page, 'E2E-TIDY is this fine?');
    const unused = await poll(async () => { const answer = await call('getUnusedInWorkspace', root); return answer.counted === 20 ? answer.unused : null; }, { what: 'the twentieth chat, counted' });
    assert.deepEqual([...unused].sort(), [...KEYS].sort(), 'what was fetched just now had no chance yet');
  });

  await t.test('on disk it is protected like the titles beside it, and the window never gets it', async () => {
    const raw = await poll(async () => {
      const text = await readFile(path.join(userDataDir, 'chat-history', 'index.json'), 'utf8').catch(() => null);
      return text;
    }, { what: 'the index' });
    assert.equal(raw.includes('"idle"'), raw.includes('Question 1'), 'in the one envelope the index has');
    assert.equal(JSON.stringify(await call('getChatHistory')).includes('"idle"'), false);
  });

  await openKit(page);
  await poll(async () => (await names()).length === 3, { what: 'the offer', explain: names });

  await t.test('the offer passes axe, light and dark, and fits the sidebar', async () => {
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
        void document.body.offsetHeight;
        for (const animation of document.getAnimations()) if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
      }, theme);
      const found = await axeViolations(page, { context: '#kit-panel' });
      assert.equal(found.length, 0, describeViolations(found));
    }
    await page.evaluate(() => { delete document.documentElement.dataset.theme; });
    assert.equal(await page.evaluate(() => { const offer = document.querySelector('.ws-page'); return offer.scrollWidth <= offer.clientWidth; }), true);
    await page.focus('#kit-panel [data-focus-key="kind:settings"]');
  });

  await t.test('Put away by keyboard: without a question, and Undo has the keyboard', async () => {
    await answerWith('no');
    for (let i = 0; i < 8 && (await focused()) !== 'tidy:put-away'; i += 1) await page.keyboard.press('Tab');
    assert.equal(await focused(), 'tidy:put-away', 'reached with Tab');
    await page.keyboard.press('Enter');
    await poll(async () => (await focused()) === 'tidy:undo', { what: 'Undo with the keyboard' });
    assert.equal(await asked(), 0);
    assert.match(await said(), /^Put away: /);
    assert.deepEqual(await own(), { here: ['just-fetched', 'shell_execute'], hosts: [] });
  });

  await t.test('Undo: a no leaves the host away, a yes brings it back', async () => {
    await page.keyboard.press('Enter');
    await poll(async () => /It was not confirmed/.test(await said()), { what: 'the refusal, said' });
    assert.equal(await asked(), 1);
    assert.deepEqual(await own(), { here: before.here, hosts: [] });
    await answerWith('yes');
    // On a busy machine the press can get lost while the page draws itself anew:
    // pressed again until the question was there, which is asked once all the same.
    await poll(async () => {
      if ((await focused()) === 'tidy:undo' && (await asked()) === 0) await page.keyboard.press('Enter');
      return (await focused()) === 'tidy:put-away';
    }, { what: 'the offer is back' });
    assert.equal(await asked(), 1);
    assert.deepEqual(await own(), before);
  });
});
