// #428 in the running app: a chat on the Claude Code provider. A fake `claude`
// binary calls Snotra's read_file_text over the provider's MCP endpoint; the
// call runs through the chat engine like any tool call, its result goes back
// to the CLI, and the answer built from it lands in the chat.

import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { launchApp, poll, makeTempDir, sendChat, storedChats, waitForEncryptionKey } from './helpers/app.mjs';

const FAKE = path.resolve('test/helpers/fake-claude-cli.js');

test('a chat on Claude Code reads a file through Snotra\'s tool and answers with it', { timeout: 180000 }, async (t) => {
  const workspace = await makeTempDir('snotra-claude-code-e2e-');
  const userDataDir = await makeTempDir('snotra-claude-code-e2e-userdata-');
  const binDir = await makeTempDir('snotra-claude-code-e2e-bin-');
  await writeFile(path.join(workspace, 'notes.txt'), 'The secret word is pumpernickel.\n', 'utf8');
  const bin = path.join(binDir, process.platform === 'win32' ? 'claude.cmd' : 'claude');
  await writeFile(bin, process.platform === 'win32'
    ? `@"${process.execPath}" "${FAKE}" %*\r\n`
    : `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`);
  await chmod(bin, 0o755);

  const presetId = randomUUID();
  const write = (name, data) => writeFile(path.join(userDataDir, name), JSON.stringify(data), 'utf8');
  await write('last-folder.json', { path: workspace });
  await write('folder-history.json', { paths: [workspace] });
  await write('llm-config.json', {
    version: 6,
    activeProvider: 'claude-code',
    activePresetId: presetId,
    presets: [{ id: presetId, providerId: 'claude-code', model: 'sonnet', menuVisible: true }],
    providers: {},
  });
  await write('ui-preferences.json', { appLocale: 'en' });

  const snotra = await launchApp({
    userDataDir,
    env: {
      SNOTRA_CLAUDE_CLI: bin,
      FAKE_CLAUDE_TOOL: 'read_file_text',
      FAKE_CLAUDE_TOOL_ARGS: JSON.stringify({ relative_path: 'notes.txt' }),
    },
  });
  t.after(async () => {
    await snotra.stop().catch(() => {});
  });
  const { page } = snotra;
  await poll(async () => (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
    { what: 'drawn tree' });

  // On a fresh Windows profile the first request is held until the encryption
  // key has reached Local State (#1060); without this wait the send produces no
  // request in time and the test fails as a flake (#1561).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await sendChat(page, 'TOOL: what is the secret word?', { t });
  await poll(() => page.evaluate(() => {
    const bubbles = document.querySelectorAll('#chat-messages .chat-msg.assistant');
    return /pumpernickel/.test(bubbles[bubbles.length - 1]?.innerText ?? '');
  }), { what: 'answer with the file content', timeoutMs: 60000 });

  const chats = await poll(async () => {
    const list = await storedChats(page);
    const answer = list[0]?.messages?.find((m) => m.role === 'assistant');
    return answer && !answer.interrupted ? list : null;
  }, { what: 'stored chat' });
  const answer = chats[0].messages.find((m) => m.role === 'assistant');
  assert.match(answer.content, /^Result: .*pumpernickel/s);
  assert.ok(answer.toolTrace?.some((entry) => entry.tool === 'read_file_text'), 'the call is in the tool trace');
});
