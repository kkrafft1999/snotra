// A helper script as a program allowance (#1418), in the real app: the dialog
// recognises a skill script, names its interpreter and what the allowance
// means, the native confirmation names the script and its fingerprint, its
// row on the workspace page shows it (#1583) — and a changed script is said
// in the dialog before saving. Light and dark pass axe.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspaceKind } from './helpers/app.mjs';
import { axeViolations, describeViolations } from './helpers/axe.mjs';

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

const visible = (page, id) => page.evaluate((target) => {
  const node = document.getElementById(target);
  return !!node && getComputedStyle(node).display !== 'none' && node.getClientRects().length > 0;
}, id);

test('Program allowances: a skill\'s helper script is allowed with its interpreter and fingerprint', {
  timeout: 240000,
  skip: process.platform === 'win32' ? 'no sandbox, no allowances on Windows' : false,
}, async (t) => {
  const model = await startFakeModel();
  t.after(() => model.close?.());
  const base = await makeTempDir('snotra-e2e-helper-');
  const workspace = path.join(base, 'briefing');
  const skill = path.join(workspace, '.agents', 'skills', 'morning');
  await mkdir(skill, { recursive: true });
  const script = path.join(skill, 'lauf.py');
  await writeFile(script, '#!/usr/bin/env python3\nprint("fetch")\n', { encoding: 'utf8', mode: 0o644 });
  const userDataDir = await makeTempDir('snotra-e2e-helper-userdata-');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en', shellExecutionEnabled: true }), 'utf8');
  const { app, page } = await launchApp({ userDataDir });
  t.after(() => app.close().catch(() => {}));

  await app.evaluate(({ dialog }) => {
    globalThis.__dialogs = [];
    dialog.showMessageBox = async (win, options) => {
      globalThis.__dialogs.push(options || win);
      return { response: 0 };
    };
  });
  const api = (name, ...args) => page.evaluate(([n, a]) => window.electronAPI[n](...a), [name, args]);
  await poll(async () => path.basename((await api('getSandboxOverview')).activeRoot || '') === 'briefing', { what: 'the folder open', timeoutMs: 30000 });
  const encrypted = (await api('getSandboxOverview')).platformCapabilities?.secureStorage === true;

  // main resolves the script: interpreter from its first line, fingerprint of its content.
  const resolved = await api('resolveAllowanceProgram', script);
  if (!resolved.ok) {
    assert.equal(resolved.error?.key, 'permissions.allowance.error.scriptInterpreter', JSON.stringify(resolved));
    t.skip('no python3 in the login shell here');
    return;
  }
  assert.equal(resolved.name, 'lauf.py');
  assert.equal(path.basename(resolved.script.interpreter), 'python3');
  assert.match(resolved.script.sha256, /^[0-9a-f]{64}$/);

  await poll(() => page.evaluate(() => !document.getElementById('btn-tree-sandbox').hidden), { what: 'the folder shield', timeoutMs: 30000 });
  await page.click('#btn-tree-sandbox');
  // Since #1583 the shield opens the workspace page; Add program… is there,
  // with the commands (#1681).
  await openWorkspaceKind(page, 'shell');
  await poll(() => page.evaluate(() => !!document.querySelector('#modal-workspace .ws-group__add[data-add="program"]')), { what: 'the workspace page' });
  await page.evaluate(() => document.querySelector('#modal-workspace .ws-group__add[data-add="program"]').click());
  await poll(() => page.evaluate(() => !document.getElementById('program-allowance-overlay').classList.contains('hidden')), { what: 'the program dialog' });

  await page.fill('#allowance-field-program', script);
  await poll(() => page.evaluate(() => /^Helper script, run by python3/.test(document.getElementById('allowance-program-status').textContent)),
    { what: 'the script recognised' });
  assert.equal(await visible(page, 'allowance-script-warning'), true, 'what a helper script allowance means stands under the field');
  assert.equal(await visible(page, 'allowance-script-row'), false, 'a file that cannot be executed is a script without a switch');
  const findings = [];
  await checkScreen(page, 'the program dialog with a helper script', findings, '#dialog-program-allowance');
  assert.equal(findings.length, 0, describeViolations(findings));
  if (!encrypted) {
    t.diagnostic('no encrypted storage here: the dialog is checked, nothing is saved');
    return;
  }

  await page.fill('#allowance-field-domains', 'graph.microsoft.com');
  await page.click('#btn-program-allowance-save');
  await poll(() => page.evaluate(() => document.getElementById('program-allowance-overlay').classList.contains('hidden')), { what: 'saved' });
  const confirmation = await app.evaluate(() => globalThis.__dialogs.at(-1));
  assert.equal(confirmation.message, 'Give lauf.py extra rights in the sandbox?');
  assert.match(confirmation.detail, /helper script .*lauf\.py through .*python3 in workspace/);
  assert.match(confirmation.detail, new RegExp(`fingerprint ${resolved.script.sha256.slice(0, 12)}`));
  assert.match(confirmation.detail, /every program the script starts gets these rights/);

  // The list is drawn again after the save, a moment after the overlay closes:
  // the row is waited for, not read once (#1469).
  const row = await poll(() => page.evaluate(() => [...document.querySelectorAll('#modal-workspace .ws-row')]
    .find((node) => node.textContent.includes('lauf.py') && /Helper script/.test(node.textContent))?.textContent || ''),
  { what: 'the helper script row on the workspace page' });
  assert.match(row, /Helper script/);
  assert.match(row, new RegExp(`run by python3 · fingerprint ${resolved.script.sha256.slice(0, 12)}`));
  await checkScreen(page, 'the workspace page with a helper script', findings, '#modal-workspace');

  // The script changes: editing says so before anything is saved.
  await writeFile(script, '#!/usr/bin/env python3\nprint("fetch more")\n', 'utf8');
  await page.evaluate(() => {
    const node = [...document.querySelectorAll('#modal-workspace .ws-row')].find((entry) => entry.textContent.includes('lauf.py'));
    node.querySelector('.ws-row__menu-btn').click();
    node.querySelector('[data-choice="edit"]').click();
  });
  await poll(() => visible(page, 'allowance-script-changed'), { what: 'the changed script noted' });
  assert.match(await page.evaluate(() => document.getElementById('allowance-script-changed').textContent), /changed since you confirmed it/);
  await checkScreen(page, 'the program dialog with a changed script', findings, '#dialog-program-allowance');
  assert.equal(findings.length, 0, describeViolations(findings));
});
