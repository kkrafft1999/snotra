// The MCP servers as two lists in the preview (#1691, #1696), in the real app:
// the switches of this workspace reach what is stored, a server goes out of use
// and back under *Global*, and its name opens its dialog over the window, whose
// change the list shows once it is closed.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, makeTempDir, poll, prepareUserData, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';
import { clickOn, focusKey, openKitList } from './helpers/kit.mjs';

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
  const click = (key) => clickOn(page, focusKey(key));
  /** Below its heading: each server's name, its switch — null without one —, and how far it goes. */
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.memory-view :is(.rule-section__title, .rule-entry)')].map((row) => (row.matches('h3') ? row.textContent : [
    row.querySelector('.rule-entry__name').textContent,
    row.querySelector(':scope > .ds-switch')?.checked ?? null,
    row.querySelector('.rule-entry__access')?.textContent ?? null,
  ])));
  const shows = (what, wanted) => poll(async () => JSON.stringify(await rows()) === JSON.stringify(wanted), { what, explain: async () => JSON.stringify(await rows()) });
  await waitForFolderChat(page);
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });

  // The workspace switches what is global; what is not in use can be added for it alone.
  const [SWITCHES, OWN, LEFT, UNUSED] = ['Switches for this workspace', 'MCP servers of this workspace', 'Set up, not used here', 'Set up, not in every workspace'];
  const old = ['Old one', null, null];
  await openKitList(page, 'mcp');
  await shows('the servers here', [SWITCHES, ['Wiki', true, 'Read & write'], OWN, LEFT, old]);
  await click('access:mcp:wiki');
  await shows('read only', [SWITCHES, ['Wiki', true, 'Read only'], OWN, LEFT, old]);
  await click('switch:mcp:wiki');
  await shows('off here', [SWITCHES, ['Wiki', false, null], OWN, LEFT, old]);
  const scope = async () => Object.values((await stored('ui-preferences.json')).workspaceScopes)[0];
  assert.deepEqual([(await scope()).mcpReadOnly, (await scope()).mcpServers.off], [{ wiki: [] }, ['wiki']], 'off, and only reading stays kept');
  assert.equal((await stored('mcp-servers.json')).servers[0].enabled, true, 'the server itself is untouched');
  await click('switch:mcp:wiki');
  await shows('on again, as it was', [SWITCHES, ['Wiki', true, 'Read only'], OWN, LEFT, old]);
  await click('link:mcp:old:0');
  await shows('the other one for this workspace', [SWITCHES, ['Wiki', true, 'Read only'], OWN, ['Old one', null, 'Read & write']]);
  assert.deepEqual((await scope()).mcpServers.on, ['old']);

  // Under *Global* there is nothing to switch: a server is in use or not.
  await openKitList(page, 'mcp', 'user');
  await shows('the global ones', [['Wiki', null, null], UNUSED, old]);
  await click('link:mcp:old:0');
  await shows('in use', [old, ['Wiki', null, null]]);
  // Out of use asks first, since the other workspaces lose it.
  await click('delete:mcp:wiki');
  await click('yes:mcp:wiki:0');
  await poll(async () => (await stored('mcp-servers.json')).servers.find((entry) => entry.id === 'wiki').enabled === false, { what: 'out of use for every workspace' });
  await shows('not used any more', [old, UNUSED, ['Wiki', null, null]]);

  await click('name:mcp:wiki');
  await poll(() => page.evaluate(() => document.getElementById('mcp-field-id').value === 'wiki' && document.activeElement?.id === 'mcp-field-label'), { what: 'the dialog of the server' });
  assert.equal(await page.evaluate(() => document.getElementById('modal-settings').classList.contains('hidden')), true, 'over the window, not in the settings');
  await page.fill('#mcp-field-label', 'Handbook');
  await clickOn(page, '#btn-mcp-server-save');
  await poll(() => page.evaluate(() => document.getElementById('mcp-server-overlay').classList.contains('hidden')), { what: 'saved' });
  await shows('the new name in the list', [old, UNUSED, ['Handbook', null, null]]);
});
