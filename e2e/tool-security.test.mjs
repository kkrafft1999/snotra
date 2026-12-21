// The sandbox in the real app since #1583: the shield next to the folder
// name opens the workspace page at its sandbox row; Settings › All
// workspaces › Overview switches a host of a workspace that is not open, and
// the system dialog names that folder; without encrypted storage (the Linux
// runner has no keyring) every loosening is refused; on Windows, which has no
// sandbox, the page offers nothing to switch; and the workspace page, the
// overview, the base kit's Security page and the program dialog — also with a
// credential row (#1262) — pass axe in both themes. The logic of the pages is
// tested on the markup in test/workspaces-overview-dom.test.js,
// test/tool-security-panel-dom.test.js and test/workspace-page-dom.test.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir } from './helpers/app.mjs';
import { axeViolations, describeViolations } from './helpers/axe.mjs';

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

test('the sandbox: the shield opens the workspace page, the overview changes a workspace that is not open, all pass axe', { timeout: 240000 }, async (t) => {
  const model = await startFakeModel();
  t.after(() => model.close?.());
  const base = await makeTempDir('snotra-e2e-toolsec-');
  const open = path.join(base, 'garden-planner');
  const other = path.join(base, 'invoice-tool');
  for (const dir of [open, other]) {
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'README.md'), '# Example\n', 'utf8');
  }
  const userDataDir = await makeTempDir('snotra-e2e-toolsec-userdata-');
  await prepareUserData(userDataDir, { workspace: other, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'folder-history.json'), JSON.stringify({ paths: [other, open] }), 'utf8');
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en', shellExecutionEnabled: true }), 'utf8');
  const { app, page } = await launchApp({ userDataDir });
  t.after(() => app.close().catch(() => {}));

  // The native dialogs answer "yes" and keep what they said.
  await app.evaluate(({ dialog }) => {
    globalThis.__dialogs = [];
    dialog.showMessageBox = async (win, options) => {
      globalThis.__dialogs.push(options || win);
      return { response: 0 };
    };
  });
  const api = (name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);

  // invoice-tool gets a host of its own where it can be kept. It is listed
  // while another folder is open either way: it is in the folder menu (#1247).
  // By name: on Windows the root may come back in another spelling of the same path.
  const openNow = async () => path.basename((await api('getSandboxOverview')).activeRoot || '');
  await poll(async () => (await openNow()) === 'invoice-tool', { what: 'invoice-tool open', timeoutMs: 30000 });
  const windows = process.platform === 'win32';
  const encrypted = !windows && (await api('getSandboxOverview')).platformCapabilities?.secureStorage === true;
  const kept = windows ? null : await api('addSandboxHosts', { hosts: ['pypi.org:443'], scope: 'workspace' });
  if (windows) {
    t.diagnostic('Windows has no sandbox: the page is checked without a switch or allowances');
  } else if (encrypted) {
    assert.equal(kept.ok, true, JSON.stringify(kept));
  } else {
    // Without encrypted storage nothing that loosens can be kept — and none is asked about.
    assert.deepEqual(kept.error, { key: 'permissions.workspaceHosts.error.needsEncryption' });
    assert.equal((await app.evaluate(() => globalThis.__dialogs.length)), 0);
    t.diagnostic('no encrypted storage here: the page is checked without allowances');
  }
  await api('activateFolder', open);
  await poll(async () => (await openNow()) === 'garden-planner', { what: 'garden-planner open' });
  if (encrypted) {
    assert.equal((await api('addSandboxHosts', { hosts: ['gitlab.example.com:22'], scope: 'global' })).ok, true);
    const root = (await api('getSandboxOverview')).activeRoot;
    assert.equal((await api('setProgramAllowance', { program: 'git', domains: ['github.com'], writePaths: [], trustd: false, scope: 'workspace', root })).ok, true);
  }

  // The shield next to the folder name: the workspace page at its sandbox
  // row — on Windows, where there is none, at the area it would be in.
  await poll(() => page.evaluate(() => !document.getElementById('btn-tree-sandbox').hidden), { what: 'the folder shield', timeoutMs: 30000 });
  await page.click('#btn-tree-sandbox');
  await poll(() => page.evaluate((win) => !document.getElementById('modal-workspace').classList.contains('hidden')
    && (win
      ? Boolean(document.activeElement?.closest?.('#modal-workspace'))
      : document.activeElement === document.querySelector('#modal-workspace .ws-row[data-row="sandbox"] .ws-row__menu-btn')), windows),
  { what: 'the sandbox row of the open workspace focused' });

  const findings = [];
  await checkScreen(page, 'the workspace page at its sandbox', findings, '#modal-workspace');
  await page.evaluate(() => document.getElementById('modal-workspace-close').click());
  await poll(() => page.evaluate(() => document.getElementById('modal-workspace').classList.contains('hidden')), { what: 'the workspace page closed' });

  // Settings › All workspaces › Overview: the base kit and both workspaces.
  await poll(async () => {
    if (await page.evaluate(() => !document.getElementById('modal-settings').classList.contains('hidden'))) return true;
    await app.evaluate(({ Menu }) => {
      for (const top of Menu.getApplicationMenu().items) {
        const item = top.submenu?.items.find((entry) => /^(Settings|Einstellungen)…$/.test(entry.label ?? ''));
        if (item) { item.click(); return; }
      }
    });
    return false;
  }, { what: 'the settings' });
  await page.evaluate(() => document.getElementById('tab-settings-workspaces').click());
  await poll(() => page.evaluate(() => document.querySelectorAll('#settings-workspaces-overview thead th').length === 4), { what: 'the overview with two workspaces' });
  const landed = await page.evaluate(() => ({
    heading: document.getElementById('settings-panel-heading').textContent,
    columns: [...document.querySelectorAll('#settings-workspaces-overview thead .wso-col__name')].map((node) => node.textContent),
  }));
  assert.deepEqual(landed, { heading: 'All workspaces › Overview', columns: ['Base kit', 'garden-planner', 'invoice-tool'] }, 'the open one first');
  await checkScreen(page, 'All workspaces › Overview', findings, '#modal-settings');

  if (encrypted) {
    // invoice-tool is not open: its host is closed from here, and opened again
    // through the system dialog, which names that folder.
    const cellOf = (row, name) => page.evaluate(([r, n]) => {
      const heads = [...document.querySelectorAll('#settings-workspaces-overview thead th')];
      const index = heads.findIndex((th) => th.querySelector('.wso-col__name')?.textContent === n);
      const tr = [...document.querySelectorAll('#settings-workspaces-overview tr.wso-row')]
        .find((node) => node.querySelector('.wso-row__name')?.textContent === r);
      const cell = tr?.cells[index]?.querySelector('[data-cell]');
      return cell ? { text: cell.textContent, key: cell.dataset.cell } : null;
    }, [row, name]);
    const click = (key) => page.evaluate((k) => document.querySelector(`[data-cell="${CSS.escape(k)}"]`).click(), key);
    const host = await cellOf('pypi.org:443', 'invoice-tool');
    assert.equal(host.text, 'only here');
    await click(host.key);
    await poll(async () => (await cellOf('pypi.org:443', 'invoice-tool'))?.text === 'off', { what: 'the host closed in invoice-tool' });
    await click(host.key);
    await poll(async () => (await cellOf('pypi.org:443', 'invoice-tool'))?.text === 'only here', { what: 'the host open again in invoice-tool' });
    const dialog = await app.evaluate(() => globalThis.__dialogs.at(-1));
    assert.equal(dialog.message, 'Allow these connections for this workspace?');
    assert.match(dialog.detail, /invoice-tool/, 'the dialog names the folder that is not open');
    const overview = await api('getSandboxOverview');
    const byName = (name) => overview.workspaces.find((ws) => path.basename(ws.root) === name);
    assert.deepEqual(byName('invoice-tool').hosts, ['pypi.org:443']);
    // `hosts` is a list of host:port entries; each is compared whole.
    assert.equal(byName('garden-planner').hosts.some((host) => host === 'pypi.org:443'), false, 'the open one is untouched');
    await checkScreen(page, 'All workspaces › Overview after a change', findings, '#modal-settings');
  }

  // All workspaces › Security: the base kit, and the program dialog with "Applies to".
  await page.evaluate(() => document.getElementById('tab-settings-sandbox').click());
  await poll(() => page.evaluate(() => document.getElementById('settings-sandbox-detail-title')?.textContent === 'All workspaces'), { what: 'All workspaces' });
  assert.equal(await page.evaluate(() => document.querySelector('.settings-sandbox-ws')), null, 'no workspace list');
  await checkScreen(page, 'All workspaces › Security', findings, '#modal-settings');
  if (windows) {
    const detail = await page.evaluate(() => document.getElementById('settings-sandbox-detail').textContent);
    assert.match(detail, /Windows — no sandbox yet\./);
    assert.equal(findings.length, 0, describeViolations(findings));
    return;
  }
  await page.evaluate(() => document.querySelector('#settings-sandbox-detail [data-action="add-program"]').click());
  await poll(() => page.evaluate(() => !document.getElementById('program-allowance-overlay').classList.contains('hidden')), { what: 'the program dialog' });
  assert.equal(await page.evaluate(() => document.getElementById('allowance-scope-global').checked), true, 'the base kit preselects every workspace');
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

  assert.equal(findings.length, 0, describeViolations(findings));
});
