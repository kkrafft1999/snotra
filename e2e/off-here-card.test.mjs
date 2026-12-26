// Something is off in this workspace and the work needs it (#1684), in the
// real app: commands, which every workspace starts without (#1696), with the
// system's question refused and confirmed, an MCP server whose tools arrive in
// the same run, a skill the user goes on without — also after a restart — and
// *Undo*. Every "never" is in
// test/workspace-lift.test.js; here is that the parts meet, with the keyboard.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForEncryptionKey, waitForFolderChat } from './helpers/app.mjs';

const FAKE_SERVER = fileURLToPath(new URL('../test/helpers/fake-mcp-server.js', import.meta.url));
const toolNames = (request) => (request?.body.tools || []).map((tool) => tool.function?.name);
const propose = (name, kind = 'tool') => ({ name: 'propose_config_change', arguments: { kind, name, enable: true, reason: 'REASON-OF-THE-MODEL' } });

test('off here: the card in the chat, by keyboard, with the system\'s question, Undo and a restart', { timeout: 240000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-off-here-');
  const userDataDir = await makeTempDir('snotra-off-here-userdata-');
  const home = await makeTempDir('snotra-off-here-home-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  const skillDir = path.join(home, '.snotra', 'skills', 'docx');
  await mkdir(skillDir, { recursive: true });
  await writeFile(path.join(skillDir, 'SKILL.md'), '---\nname: docx\ndescription: TEXT-FROM-THE-FILE\n---\n\nSteps.\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({
    appLocale: 'en', activeSkills: ['snotra-capabilities', 'docx'],
  }), 'utf8');
  await writeFile(path.join(userDataDir, 'mcp-servers.json'), JSON.stringify({
    servers: [{ id: 'tickets', label: 'Tickets', command: process.execPath, args: [FAKE_SERVER, 'ok'], enabled: true }],
  }), 'utf8');

  let snotra = await launchApp({ userDataDir, home });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const evaluate = (...args) => snotra.page.evaluate(...args);
  const explain = async () => `chat: ${await evaluate(() => document.getElementById('chat-messages')?.innerText.slice(-600))}\n${JSON.stringify(model.describeRequests(), null, 1)}\nmain:\n${snotra.mainOutput()}`;
  const send = (text) => sendChat(snotra.page, text, { explain, t });
  const cards = () => evaluate(() => [...document.querySelectorAll('.chat-approval-card--off-here')].map((card) => ({
    state: card.dataset.state,
    title: card.querySelector('.off-here__title')?.textContent || '',
    text: card.textContent,
    status: card.querySelector('.chat-approval-card__status')?.textContent || '',
    line: card.querySelector('.chat-approval-card__toggle')?.textContent || '',
  })));
  const pending = (what) => poll(async () => (await cards()).find((card) => card.state === 'pending') || null, { what, explain });
  const answered = (text) => poll(() => evaluate((wanted) => [...document.querySelectorAll('#chat-messages .chat-msg.assistant')].at(-1)?.textContent.includes(wanted), text),
    { what: `the answer "${text}"`, explain, timeoutMs: 30000 });
  const scopeHere = async (kind) => Object.values((await evaluate(() => window.electronAPI.getUIPrefs())).workspaceScopes || {})[0]?.[kind] || { on: [], off: [] };
  const offHere = async (kind) => (await scopeHere(kind)).off;
  const granted = async () => (await scopeHere('tools')).on;
  /** Tab to the button with this answer, as somebody without a mouse gets there, and press it. */
  const press = async (response, key = 'Enter') => {
    await evaluate(() => document.querySelector('.chat-approval-card--off-here[data-state="pending"]').focus());
    await poll(async () => {
      if (await evaluate((value) => document.activeElement?.dataset?.response === value, response)) return true;
      await snotra.page.keyboard.press('Tab');
      return false;
    }, { what: `the button ${response} by Tab`, explain });
    await snotra.page.keyboard.press(key);
  };
  const systemSays = (yes) => snotra.app.evaluate(({ dialog }, confirm) => {
    globalThis.__asked = globalThis.__asked || 0;
    dialog.showMessageBox = async (...args) => {
      globalThis.__asked += 1;
      return { response: confirm ? 0 : args.at(-1).cancelId ?? 1 };
    };
  }, yes);

  await waitForFolderChat(snotra.page, { explain });
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  const root = await evaluate(() => window.electronAPI.getWorkspaceSignState?.().then((s) => s?.root).catch(() => null)) || workspace;
  await evaluate(async (folder) => {
    for (const [kind, name] of [['mcpServers', 'tickets'], ['skills', 'docx']]) {
      const answer = await window.electronAPI.setWorkspaceScope({ root: folder, kind, names: [name], scope: 'offHere' });
      if (!answer?.ok) throw new Error(JSON.stringify(answer));
    }
  }, root);

  // 1. Commands: the system asks. No leaves the card and nothing granted, yes switches them on.
  await systemSays(false);
  model.queueAnswer({ match: 'MARK-A', toolCalls: [propose('shell_execute')] });
  model.queueAnswer({ match: 'is on in this workspace again', text: 'Commands are there.' });
  await send('Build it MARK-A');
  const shell = await pending('the card about commands');
  assert.match(shell.title, /is off here$/);
  assert.match(shell.text, /Snotra needs it for this chat/);
  assert.match(shell.text, /whole workspace, not only to this chat/);
  assert.doesNotMatch(shell.text, /REASON-OF-THE-MODEL/);
  assert.equal(toolNames(model.requestFor('MARK-A')).includes('shell_execute'), false);
  await press('allow-workspace');
  await poll(async () => (await cards())[0].status.includes('did not confirm'), { what: 'the card saying the system was told no', explain });
  assert.equal((await cards())[0].state, 'pending');
  assert.deepEqual(await granted(), []);
  await systemSays(true);
  await press('allow-workspace', 'Space');
  await answered('Commands are there.');
  assert.equal(await snotra.app.evaluate(() => globalThis.__asked), 2, 'asked once for each click');
  assert.deepEqual(await granted(), ['shell_execute']);
  assert.equal(toolNames(model.requestFor('is on in this workspace again')).includes('shell_execute'), true);

  // Undo takes it back.
  await evaluate(() => document.querySelector('.chat-approval-card--off-here .off-here__undo').click());
  await poll(async () => (await cards())[0].line.includes('Off here again'), { what: 'taken back', explain });
  assert.deepEqual(await granted(), []);

  // 2. An MCP server: its tools are there in the same run.
  model.queueAnswer({ match: 'MARK-B', toolCalls: [propose('tickets', 'mcp_server')] });
  model.queueAnswer({ match: 'The MCP server \\"tickets\\" is on in this workspace again', text: 'Tickets are there.' });
  model.queueAnswer({ match: 'The MCP server \\\\\\"tickets\\\\\\" is on in this workspace again', text: 'Tickets are there.' });
  await send('Look it up MARK-B');
  assert.equal((await pending('the card about the server')).title, 'The MCP server “Tickets” is off here');
  await press('allow-workspace');
  await answered('Tickets are there.');
  assert.deepEqual(await offHere('mcpServers'), []);
  const withServer = model.requests.findLast((request) => !request.isSideRequest);
  assert.equal(toolNames(withServer).includes('mcp__tickets__echo'), true, toolNames(withServer).join(', '));

  // 3. A skill: on without it, and not asked again — by Escape.
  model.queueAnswer({ match: 'MARK-C', toolCalls: [propose('docx', 'skill')] });
  model.queueAnswer({ match: 'The user declined', text: 'Fine, plain text then.' });
  await send('Write a letter MARK-C');
  const skill = await pending('the card about the skill');
  assert.equal(skill.title, 'The skill “docx” is off here');
  assert.doesNotMatch(skill.text, /TEXT-FROM-THE-FILE|REASON-OF-THE-MODEL/);
  await evaluate(() => document.querySelector('.chat-approval-card--off-here[data-state="pending"]').focus());
  await snotra.page.keyboard.press('Escape');
  await answered('Fine, plain text then.');
  assert.deepEqual(await offHere('skills'), ['docx']);

  // The app is started again, the chat is opened again: still answered.
  await snotra.stop();
  snotra = await launchApp({ userDataDir, home });
  await waitForFolderChat(snotra.page, { explain });
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await evaluate(() => {
    if (document.getElementById('app').classList.contains('app--no-history')) document.getElementById('btn-toggle-chat-history').click();
  });
  await poll(() => evaluate(() => {
    if ([...document.querySelectorAll('#chat-messages .chat-msg.user')].some((bubble) => bubble.textContent.includes('MARK-C'))) return true;
    document.querySelector('.chat-history-row[data-chat-id]')?.click();
    return false;
  }), { what: 'the chat open again', explain, intervalMs: 500 });
  model.queueAnswer({ match: 'MARK-D', toolCalls: [propose('docx', 'skill')] });
  model.queueAnswer({ match: 'declined this change earlier', text: 'Still without it.' });
  await send('Once more MARK-D');
  await answered('Still without it.');
  assert.equal((await cards()).some((card) => card.state === 'pending'), false);
  const prefs = JSON.parse(await readFile(path.join(userDataDir, 'ui-preferences.json'), 'utf8'));
  assert.deepEqual(Object.values(prefs.workspaceScopes)[0].skills.off, ['docx']);
});
