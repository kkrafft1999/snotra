// The MCP servers as two lists in the preview (#1691), in the real app: the
// switches of this workspace and of every one reach what is stored, and a name
// opens its server's dialog in the settings, whose change the list shows once
// the settings are closed.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';

test('the MCP servers of the workspace and the global ones', async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-mcp-list-');
  const userDataDir = await makeTempDir('snotra-mcp-list-userdata-');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en', activeSkills: [] }), 'utf8');
  const server = (id, label, enabled) => ({ id, label, command: process.execPath, args: ['--version'], enabled, knownTools: ['get_page', 'create_page'] });
  await writeFile(path.join(userDataDir, 'mcp-servers.json'), JSON.stringify({ servers: [server('wiki', 'Wiki', true), server('old', 'Old one', false)] }), 'utf8');
  const snotra = await launchApp({ userDataDir, home: await makeTempDir('snotra-mcp-list-home-') });
  t.after(async () => {
    await snotra.stop();
    await model.close();
  });
  const { page } = snotra;
  const stored = async (name) => JSON.parse(await readFile(path.join(userDataDir, name), 'utf8'));
  const click = (selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.memory-view .rule-entry')].map((row) => [
    row.querySelector('.rule-entry__name').textContent,
    row.querySelector(':scope > .ds-switch').checked,
    row.querySelector('.rule-entry__access')?.textContent ?? null,
  ]));
  const shows = (what, wanted) => poll(async () => JSON.stringify(await rows()) === JSON.stringify(wanted), { what, explain: async () => JSON.stringify(await rows()) });
  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await click('#btn-kit-toggle');
  await poll(() => page.evaluate(() => Boolean(document.querySelector('.kit-kind[data-kind="mcp"]'))), { what: 'the kinds' });
  await click('.kit-kind[data-kind="mcp"] .kit-kind__open');

  await click('[data-focus-key="file:mcp:workspace"]');
  await shows('the servers here', [['Old one', false, null], ['Wiki', true, 'Read & write']]);
  await click('[data-focus-key="access:mcp:wiki"]');
  await shows('read only', [['Old one', false, null], ['Wiki', true, 'Read only']]);
  await click('[data-focus-key="switch:mcp:old"]');
  await shows('on here only', [['Old one', true, 'Read & write'], ['Wiki', true, 'Read only']]);
  const [scopes] = Object.values((await stored('ui-preferences.json')).workspaceScopes);
  assert.deepEqual([scopes.mcpReadOnly, scopes.mcpServers.on], [{ wiki: [] }, ['old']]);

  await click('[data-focus-key="file:mcp:user"]');
  await shows('the global ones', [['Old one', false, null], ['Wiki', true, null]]);
  await click('[data-focus-key="switch:mcp:wiki"]');
  // The switch itself moves with the click: what counts is what was stored.
  await poll(async () => (await stored('mcp-servers.json')).servers.every((entry) => entry.enabled === false), { what: 'off for every workspace' });
  await shows('off everywhere', [['Old one', false, null], ['Wiki', false, null]]);

  await click('[data-focus-key="name:mcp:wiki"]');
  await poll(() => page.evaluate(() => document.getElementById('mcp-field-id').value === 'wiki' && document.activeElement?.id === 'mcp-field-label'), { what: 'the dialog of the server' });
  await page.fill('#mcp-field-label', 'Handbook');
  await click('#btn-mcp-server-save');
  await poll(() => page.evaluate(() => document.getElementById('mcp-server-overlay').classList.contains('hidden')), { what: 'saved' });
  await page.keyboard.press('Escape');
  await shows('the new name in the list', [['Handbook', false, null], ['Old one', false, null]]);
});
