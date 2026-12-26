// The sandbox in the kit, in the running app (#1583, #1691, #1696): the link in
// a card or under an answer opens Autonomy & safety of the open workspace,
// whose switch takes the sandbox away only after the system's question; what a
// workspace was let reach stands under Commands, goes to every workspace and
// back, and never touches another one; a reset takes all of it away, also
// from a workspace that is not open. Without encrypted storage (the Linux
// runner has no keyring) every loosening is refused; on Windows, which has no
// sandbox, the lists offer nothing to switch. The lists and the program
// dialog — also with a credential row (#1262) — pass axe in both themes.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openSandboxSetting, switchWorkspace, waitForWorkspace } from './helpers/app.mjs';
import { axeViolations, describeViolations } from './helpers/axe.mjs';
import { clickOn, focusKey, kitRows, openKitList, waitForKitList, waitForRow } from './helpers/kit.mjs';

/** Sets the theme as ThemeManager.js does and ends its colour transitions (#1118). */
function useTheme(page, theme) {
  return page.evaluate((value) => {
    if (value === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    void document.body.offsetHeight;
    for (const animation of document.getAnimations()) animation.finish();
  }, theme);
}

async function checkScreen(page, name, findings, context) {
  for (const theme of ['light', 'dark']) {
    await useTheme(page, theme);
    for (const violation of await axeViolations(page, { context })) findings.push({ screen: `${name} (${theme})`, ...violation });
  }
  await useTheme(page, 'light');
}

test('the sandbox in the kit: its switch, what a workspace may reach, every workspace, and the reset', { timeout: 240000 }, async (t) => {
  const model = await startFakeModel();
  t.after(() => model.close?.());
  const base = await makeTempDir('snotra-e2e-toolsec-');
  const open = path.join(base, 'garden-planner');
  const other = path.join(base, 'invoice-tool');
  for (const dir of [open, other]) {
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'README.md'), `# ${path.basename(dir)}\n`, 'utf8');
  }
  const userDataDir = await makeTempDir('snotra-e2e-toolsec-userdata-');
  await prepareUserData(userDataDir, { workspace: other, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'folder-history.json'), JSON.stringify({ paths: [other, open] }), 'utf8');
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');
  const { app, page } = await launchApp({ userDataDir });
  t.after(() => app.close().catch(() => {}));

  // The native dialogs keep what they said, and answer as the test says.
  await app.evaluate(({ dialog }) => {
    globalThis.__dialogs = [];
    globalThis.__answer = 'yes';
    dialog.showMessageBox = async (...args) => {
      const options = args.at(-1);
      globalThis.__dialogs.push(options);
      return { response: globalThis.__answer === 'yes' ? options.buttons.findIndex((_, i) => i !== options.cancelId) : options.cancelId };
    };
  });
  const answerWith = (value) => app.evaluate((_electron, next) => { globalThis.__answer = next; globalThis.__dialogs.length = 0; }, value);
  const dialogs = () => app.evaluate(() => globalThis.__dialogs.map(({ message, detail }) => ({ message, detail })));
  const api = (name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);

  // invoice-tool gets a host of its own where it can be kept.
  // By name: on Windows the root may come back in another spelling of the same path.
  const openNow = async () => path.basename((await api('getSandboxOverview')).activeRoot || '');
  const workspaceOf = async (name) => (await api('getSandboxOverview')).workspaces.find((ws) => path.basename(ws.root) === name);
  await poll(async () => (await openNow()) === 'invoice-tool', { what: 'invoice-tool open', timeoutMs: 30000 });
  const windows = process.platform === 'win32';
  const encrypted = !windows && (await api('getSandboxOverview')).platformCapabilities?.secureStorage === true;
  const kept = windows ? null : await api('addSandboxHosts', { hosts: ['pypi.org:443'], scope: 'workspace' });
  if (windows) {
    t.diagnostic('Windows has no sandbox: the lists are checked without a switch or allowances');
  } else if (encrypted) {
    assert.equal(kept.ok, true, JSON.stringify(kept));
  } else {
    // Without encrypted storage nothing that loosens can be kept — and none is asked about.
    assert.deepEqual(kept.error, { key: 'permissions.workspaceHosts.error.needsEncryption' });
    assert.deepEqual(await dialogs(), []);
    t.diagnostic('no encrypted storage here: the lists are checked without allowances');
  }
  await switchWorkspace(page, open);
  await waitForWorkspace(page, 'garden-planner');
  assert.equal(await openNow(), 'garden-planner');

  // The link in a card or under an answer: Autonomy & safety of this workspace, with the sandbox in it.
  await openSandboxSetting(page);
  await waitForKitList(page, 'settings');
  const findings = [];
  const sandbox = await waitForRow(page, 'Sandbox');
  if (windows) {
    assert.equal(sandbox.on, null, 'nothing to switch');
    assert.match(sandbox.text, /This system has no sandbox for Snotra/);
  } else assert.equal(sandbox.on, true, 'on in every new workspace');
  await checkScreen(page, 'Autonomy & safety', findings, '#file-preview');

  if (encrypted) {
    // Off only after the system's question; a no leaves the switch where it was.
    await answerWith('no');
    await page.click(focusKey('switch:sandbox'));
    await poll(async () => (await dialogs()).length === 1, { what: 'the question before the sandbox goes' });
    const [question] = await dialogs();
    assert.equal(question.message, 'Run without sandbox in this workspace?');
    assert.match(question.detail, /garden-planner/);
    await waitForRow(page, 'Sandbox', (row) => row.on === true);
    assert.equal((await workspaceOf('garden-planner')).sandboxOff, false);
    await answerWith('yes');
    await page.click(focusKey('switch:sandbox'));
    await waitForRow(page, 'Sandbox', (row) => row.on === false && /run with your full rights/.test(row.text));
    assert.equal((await workspaceOf('garden-planner')).sandboxOff, true);
    // The kind says so in the sidebar, and it is back on without a question.
    await openKitList(page, 'settings');
    await poll(() => page.evaluate(() => document.querySelector('.kit-kind[data-kind="settings"] .kit-kind__state')?.textContent === 'Sandbox off here'), { what: 'the kind that says so' });
    await answerWith('no');
    await page.click(focusKey('switch:sandbox'));
    await waitForRow(page, 'Sandbox', (row) => row.on === true);
    assert.deepEqual(await dialogs(), []);
  } else if (!windows) {
    assert.match(sandbox.text, /It cannot be switched off here/);
    assert.equal(await page.isDisabled(focusKey('switch:sandbox')), true);
  }

  // Commands: a host of this workspace, for every one and back. The other workspace has none of it.
  await openKitList(page, 'shell');
  if (windows) {
    assert.equal(await page.evaluate((selectors) => selectors.some((selector) => document.querySelector(selector)), [focusKey('add:programs'), focusKey('add:hosts')]), false, 'nothing to give more room to');
    await checkScreen(page, 'Commands', findings, '#file-preview');
    assert.equal(findings.length, 0, describeViolations(findings));
    return;
  }
  if (encrypted) {
    await answerWith('yes');
    const root = (await api('getSandboxOverview')).activeRoot;
    assert.equal((await api('addSandboxHosts', { hosts: ['gitlab.example.com:22'], scope: 'workspace' })).ok, true);
    assert.equal((await api('setProgramAllowance', { program: 'git', domains: ['github.com'], writePaths: [], trustd: false, scope: 'workspace', root })).ok, true);
    await waitForRow(page, 'git', (row) => /github\.com/.test(row.text));
    await waitForRow(page, 'gitlab.example.com:22');
    assert.equal((await kitRows(page)).some((row) => row.name === 'pypi.org:443'), false, 'the host of the other workspace');
    await answerWith('yes');
    await clickOn(page, focusKey('tool:workspace:gitlab.example.com:22:0'));
    await waitForRow(page, 'Global grants hold here as well', (row) => /1 host/.test(row.text));
    assert.equal((await dialogs()).length, 1, 'every workspace is asked about by the system');
    await openKitList(page, 'shell', 'user');
    await waitForRow(page, 'gitlab.example.com:22');
    // Back into this one: asked about in its row, since the others lose it.
    await clickOn(page, focusKey('tool:global:gitlab.example.com:22:0'));
    await clickOn(page, focusKey('yes:global:gitlab.example.com:22:0'));
    await poll(async () => (await workspaceOf('garden-planner')).hosts.join() === 'gitlab.example.com:22', { what: 'the host kept here only' });
    assert.deepEqual((await api('getSandboxOverview')).global.hosts, []);
    assert.deepEqual((await workspaceOf('invoice-tool')).hosts, ['pypi.org:443'], 'the one that is not open is untouched');
  }
  await openKitList(page, 'shell', 'user');
  await checkScreen(page, 'Global commands', findings, '#file-preview');

  // The program dialog, from the global list: for every workspace unless said otherwise.
  await clickOn(page, focusKey('add:programs'));
  await poll(() => page.evaluate(() => !document.getElementById('program-allowance-overlay').classList.contains('hidden')), { what: 'the program dialog' });
  assert.equal(await page.evaluate(() => document.getElementById('allowance-scope-global').checked), true, 'the global list preselects every workspace');
  await checkScreen(page, 'the program dialog', findings, '#dialog-program-allowance');
  // With a credential row, its refusal and the guidance under it (#1262).
  await page.evaluate(() => {
    // A program first: the form refuses a missing one before it looks at the rows.
    document.getElementById('allowance-field-program').value = 'git';
    document.getElementById('btn-allowance-credential-add').click();
    const name = document.querySelector('#allowance-credential-list [data-field="name"]');
    name.value = '1BAD';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btn-program-allowance-save').click();
  });
  await poll(() => page.evaluate(() => document.getElementById('allowance-credentials-error').textContent !== ''), { what: 'the refused variable' });
  await checkScreen(page, 'the program dialog with a credential', findings, '#dialog-program-allowance');
  await page.keyboard.press('Escape');
  await poll(() => page.evaluate(() => document.getElementById('program-allowance-overlay').classList.contains('hidden')), { what: 'the program dialog closed' });

  // The reset under Global › Autonomy & safety: asked about once, and it reaches every workspace.
  await openKitList(page, 'settings', 'user');
  await checkScreen(page, 'Autonomy & safety in every workspace', findings, '#file-preview');
  if (encrypted) {
    await answerWith('no');
    await clickOn(page, focusKey('link:reset:sandbox:0'));
    await poll(async () => (await dialogs())[0]?.message === 'Reset the sandbox everywhere?', { what: 'the question before the reset' });
    assert.deepEqual((await workspaceOf('invoice-tool')).hosts, ['pypi.org:443'], 'a no leaves it all');
    await answerWith('yes');
    await clickOn(page, focusKey('link:reset:sandbox:0'));
    await poll(async () => (await workspaceOf('invoice-tool'))?.hosts?.length !== 1, { what: 'the reset' });
    const overview = await api('getSandboxOverview');
    assert.deepEqual(overview.workspaces.flatMap((ws) => [...(ws.hosts ?? []), ...(ws.programs ?? [])]), [], 'nothing is left in any workspace');
  }
  assert.equal(findings.length, 0, describeViolations(findings));
});
