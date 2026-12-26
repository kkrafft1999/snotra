// *Read only* for an MCP server (#1685) in the real app: the third answer of
// an approval sets it, the writing tools are gone from the very next request,
// it holds after a restart and for a tool the server only brings then, and the
// control on the workspace page changes it by keyboard. Every "never" is in
// test/workspace-read-only.test.js; here is that the parts meet.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { axeViolations, describeViolations } from './helpers/axe.mjs';
import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspacePage, sendChat, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';

const FAKE = fileURLToPath(new URL('./helpers/many-tools-mcp-server.cjs', import.meta.url));
const deskTools = (request) => (request?.body.tools || []).map((tool) => tool.function?.name).filter((name) => name?.startsWith('mcp__desk__')).sort();

test('read only: the third answer, the next request, a restart with a new tool, and the control by keyboard', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-read-only-');
  const userDataDir = await makeTempDir('snotra-read-only-userdata-');
  const home = await makeTempDir('snotra-read-only-home-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  const toolsFile = path.join(await makeTempDir('snotra-read-only-tools-'), 'tools.json');
  const tools = ['get_ticket', 'search', 'add_comment', 'frobnicate'];
  await writeFile(toolsFile, JSON.stringify(tools), 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en', activeSkills: [] }), 'utf8');
  await writeFile(path.join(userDataDir, 'mcp-servers.json'), JSON.stringify({
    servers: [{ id: 'desk', label: 'Desk', command: process.execPath, args: [FAKE, toolsFile], enabled: true }],
  }), 'utf8');

  let snotra = await launchApp({ userDataDir, home });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const evaluate = (...args) => snotra.page.evaluate(...args);
  const explain = async () => `chat: ${await evaluate(() => document.getElementById('chat-messages')?.innerText.slice(-600))}\n${JSON.stringify(model.describeRequests(), null, 1)}\nmain:\n${snotra.mainOutput()}`;
  const send = (text) => sendChat(snotra.page, text, { explain, t });
  const answered = (text) => poll(() => evaluate((wanted) => [...document.querySelectorAll('#chat-messages .chat-msg.assistant')].at(-1)?.textContent.includes(wanted), text),
    { what: `the answer "${text}"`, explain, timeoutMs: 30000 });
  // By its folder: what holds without one has an entry of its own (#1696).
  const stored = async () => Object.entries(JSON.parse(await readFile(path.join(userDataDir, 'ui-preferences.json'), 'utf8')).workspaceScopes || {})
    .find(([root]) => path.basename(root) === path.basename(workspace))?.[1] ?? null;

  await waitForFolderChat(snotra.page, { explain });
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });

  model.queueAnswer({ match: 'MARK-A', toolCalls: [{ name: 'mcp__desk__add_comment', arguments: { text: 'Hello' } }] });
  model.queueAnswer({ match: 'MARK-A', text: 'Then I only read.' });
  await send('Comment on it MARK-A');
  await poll(() => evaluate(() => Boolean(document.querySelector('.chat-approval-card__lasting button'))), { what: 'the third answer', explain });
  assert.deepEqual(deskTools(model.requestFor('MARK-A')), tools.map((name) => `mcp__desk__${name}`).sort());
  await poll(async () => {
    if (await evaluate(() => document.activeElement?.dataset?.readOnlyHere !== undefined)) return true;
    if (!(await evaluate(() => Boolean(document.activeElement?.closest('.chat-approval-card'))))) await evaluate(() => document.querySelector('.chat-approval-card').focus());
    await snotra.page.keyboard.press('Tab');
    return false;
  }, { what: 'the third answer by Tab', explain });
  await snotra.page.keyboard.press('Enter');
  await answered('Then I only read.');
  const after = model.requests.findLast((request) => !request.isSideRequest);
  assert.deepEqual(deskTools(after), ['mcp__desk__get_ticket', 'mcp__desk__search'], 'gone in the same run, whatever the server says about its tools');
  assert.equal(JSON.stringify(after.body.messages).includes('ran add_comment'), false, 'the call did not run');
  assert.deepEqual((await stored())?.mcpReadOnly, { desk: [] });

  // Started again, and the server has a new tool that says it only reads.
  await snotra.stop();
  await writeFile(toolsFile, JSON.stringify([...tools, 'purge_everything']), 'utf8');
  snotra = await launchApp({ userDataDir, home });
  await waitForFolderChat(snotra.page, { explain });
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  model.queueAnswer({ match: 'MARK-B', toolCalls: [{ name: 'mcp__desk__purge_everything', arguments: {} }] });
  model.queueAnswer({ match: 'MARK-B', text: 'Not possible here.' });
  await send('Tidy up MARK-B');
  await answered('Not possible here.');
  assert.deepEqual(deskTools(model.requestFor('MARK-B')), ['mcp__desk__get_ticket', 'mcp__desk__search']);
  const refused = model.requests.findLast((request) => !request.isSideRequest);
  assert.equal(JSON.stringify(refused.body.messages).includes('ran purge_everything'), false, 'called by its name all the same: it did not run');
  assert.equal(await evaluate(() => Boolean(document.querySelector('.chat-approval-card[data-state="pending"]'))), false, 'and nobody was asked');

  // The page: what is left, one tool corrected, and back to everything with the arrow keys.
  await openWorkspacePage(snotra.page);
  await poll(() => evaluate(() => {
    document.querySelector('.ws-cell__open[data-kind="mcp"]')?.click();
    return Boolean(document.querySelector('[data-row="mcp:desk"]'));
  }), { what: 'the MCP servers of the page', explain });
  const left = () => evaluate(() => document.querySelector('[data-row="mcp:desk"] .ws-reach__left')?.textContent || '');
  await poll(async () => (await left()).startsWith('Reads with 2 of 5 tools.'), { what: 'what is left', explain });
  await evaluate(() => document.querySelector('[data-focus-key="reach-tools:mcp:desk"]').click());
  await evaluate(() => document.querySelector('[data-focus-key="reach-tool:mcp__desk__frobnicate"]').focus());
  await snotra.page.keyboard.press('Space');
  await poll(async () => (await left()).startsWith('Reads with 3 of 5 tools.'), { what: 'the corrected tool', explain });
  assert.deepEqual((await stored()).mcpReadOnly, { desk: ['frobnicate'] });
  for (const theme of ['light', 'dark']) {
    await evaluate(async (name) => {
      document.documentElement.dataset.theme = name;
      await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
      await Promise.allSettled(document.getAnimations().map((animation) => animation.finished));
    }, theme);
    const violations = await axeViolations(snotra.page, { context: '#modal-workspace' });
    assert.equal(violations.length, 0, `${theme}:\n${describeViolations(violations)}`);
  }
  await evaluate(() => document.querySelector('[data-focus-key="reach:mcp:desk:read"]').focus());
  await snotra.page.keyboard.press('ArrowRight');
  await poll(() => evaluate(() => document.activeElement?.dataset.focusKey === 'reach:mcp:desk:all' && document.activeElement.checked), { what: 'as everywhere, with the keyboard still there', explain });
  await poll(async () => (await stored()) === null, { what: 'nothing of its own left', explain: async () => JSON.stringify(await stored()) });
});
