// #464 in the running app: before any chat run the global list of the MCP
// servers names the tools a server reported last time, a tool the user takes
// out of what it offers is not offered in the first run, and stays out once
// the server is connected and its real definitions are there.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForEncryptionKey } from './helpers/app.mjs';
import { clickOn, focusKey, openKitList, waitForRow } from './helpers/kit.mjs';

const FAKE_SERVER = path.resolve('test/helpers/fake-mcp-server.js');

/** The server's tools as its row lists them, unfolded: each with its switch, or null where it has none. */
const offered = (page) => page.evaluate(() => [...document.querySelectorAll('#file-preview .ws-reach__tools > li')]
  .map((tool) => [tool.textContent.trim(), tool.querySelector('input')?.checked ?? null]));

test('an MCP tool switched off before the first run is not offered in it', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-mcp-first-run-');
  const userDataDir = await makeTempDir('snotra-mcp-first-run-userdata-');
  await writeFile(path.join(workspace, 'README.md'), 'one\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');
  // Connected in an earlier session: the server remembers what it reported.
  await writeFile(path.join(userDataDir, 'mcp-servers.json'), JSON.stringify({
    servers: [{
      id: 'github', label: 'GitHub', command: process.execPath, args: [FAKE_SERVER, 'ok'],
      enabled: true, knownTools: ['echo', 'add'],
    }],
  }), 'utf8');

  const snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { page } = snotra;
  await poll(async () =>
    (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
  { what: 'drawn tree' });

  // Before any run: not connected, and both tools listed with their switches.
  await openKitList(page, 'mcp');
  assert.match((await waitForRow(page, 'GitHub')).text, /Starts when a chat needs it/);
  await openKitList(page, 'mcp', 'user');
  await clickOn(page, focusKey('reach-tools:mcp:github'));
  assert.deepEqual(await offered(page), [['add', true], ['echo', true]]);

  // Taken out here, it applies at once — no run needed.
  await clickOn(page, focusKey('reach-tool:mcp__github__echo'));
  await poll(() => page.evaluate(async () =>
    (await window.electronAPI.getUIPrefs()).disabledTools?.includes('mcp__github__echo') === true),
  { what: 'switch saved' });

  // The first run offers the tool that stayed on, not the one switched off.
  // On a fresh Windows profile the first request is held until the encryption
  // key has reached Local State (#1060); without this wait the send produces no
  // request in time and the test fails as a flake (#1561).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await sendChat(page, 'Hello');
  await poll(() => model.requests.some((r) => !r.isSideRequest && Array.isArray(r.body.tools)),
    { what: 'model asked', timeoutMs: 60_000 });
  const sent = model.requests.find((r) => !r.isSideRequest && Array.isArray(r.body.tools))
    .body.tools.map((tool) => tool.function?.name);
  assert.ok(sent.includes('mcp__github__add'), `offered: ${sent.join(', ')}`);
  assert.ok(!sent.includes('mcp__github__echo'), `offered: ${sent.join(', ')}`);
  await poll(() => page.evaluate(() => !!document.querySelector('#chat-messages .chat-msg.assistant')
    && !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')),
  { what: 'run finished', timeoutMs: 60_000 });

  // After the run the server is connected; what it does not offer stays out.
  await waitForRow(page, 'GitHub', (row) => /1 of 2 tools offered/.test(row.text));
  assert.deepEqual(await offered(page), [['add', true], ['echo', false]]);
  await openKitList(page, 'mcp');
  await waitForRow(page, 'GitHub', (row) => /Connected/.test(row.text) && /1 of 2 tools on/.test(row.text));
  await clickOn(page, focusKey('reach-tools:mcp:github'));
  assert.deepEqual(await offered(page), [['add', true], ['echo', null]], 'nothing to switch in the workspace');
});
