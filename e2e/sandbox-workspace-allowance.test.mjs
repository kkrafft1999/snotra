// "Always for this workspace" on the sandbox card after a run (#1471), end to
// end: the real app, shell_execute, the real sandbox, and a fake model that
// calls the tool.
//
//  1. A helper script in the open folder writes into a cache folder outside
//     it and is refused. The card after the run offers "Always for this
//     workspace" and says the grant becomes a program allowance for the
//     script; it is picked, the native dialog is confirmed, and the command
//     runs a second time.
//  2. The allowance is stored for this workspace, bound to the script.
//  3. The same script again, writing another file in the same folder: no
//     card — the allowance gives it the room.
//
// Runs in "Auto": keeping anything for the workspace needs encrypted
// storage, and so does "Auto". Without it (a Linux runner without a keyring)
// the option is not offered at all, and the test says so and stops. No
// sandbox on Windows: skipped. Where the sandbox is missing elsewhere —
// skipped as well, except on CI or with SNOTRA_REQUIRE_SANDBOX=1.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, rendererToolEvents, sendChat, waitForEncryptionKey } from './helpers/app.mjs';

const REQUIRED = process.env.SNOTRA_REQUIRE_SANDBOX === '1' || process.env.CI === 'true';

/** The open sandbox card after a run, or null; whether the run is still going. */
function lookAtChat(page) {
  return page.evaluate(() => {
    const card = [...document.querySelectorAll('#chat-messages .chat-approval-card--sandbox[data-state="pending"]')]
      .find((c) => {
        const button = c.querySelector('button[data-response="allow-once"]');
        return button && !button.disabled;
      });
    return {
      running: document.getElementById('btn-chat-send').classList.contains('chat-send--stop'),
      card: card
        ? {
          text: card.textContent.replace(/\s+/g, ' ').trim(),
          durations: [...card.querySelectorAll('input')].filter((i) => /-duration$/.test(i.name)).map((i) => i.value),
        }
        : null,
    };
  });
}

test('"Always for this workspace" keeps a program allowance, and the next run needs no card (#1471)', {
  timeout: 300_000,
  skip: process.platform === 'win32' && 'no sandbox on Windows',
}, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-e2e-keep-');
  const userDataDir = await makeTempDir('snotra-e2e-keep-userdata-');
  // A helper script in the open folder that writes into a cache of its own.
  const script = path.join(workspace, 'build.sh');
  await writeFile(script, '#!/bin/sh\necho engine > "$1/engine-$2" || exit 1\necho built\n', { mode: 0o755 });
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(
    path.join(userDataDir, 'ui-preferences.json'),
    JSON.stringify({ appLocale: 'en', shellExecutionEnabled: true }),
    'utf8',
  );

  const snotra = await launchApp({ userDataDir });
  const { page, app } = snotra;
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });

  const toolResult = () => JSON.parse(model.requests
    .map((r) => r.body?.messages?.findLast?.((m) => m.role === 'tool')?.content)
    .filter(Boolean).at(-1) || '{}');
  const explain = async () => ({
    toolResult: toolResult(),
    renderer: (await rendererToolEvents(page)).split('\n').slice(-25).join('\n'),
    main: snotra.mainOutput().slice(-2000),
  });
  const started = () => poll(async () => (await lookAtChat(page)).running, { what: 'run started', explain });
  const nextCard = (what) => poll(async () => {
    const seen = await lookAtChat(page);
    if (seen.card) return seen.card;
    return seen.running === false ? { ended: true } : null;
  }, { what, timeoutMs: 90_000, explain });
  const finished = () => poll(async () => (await lookAtChat(page)).running === false,
    { what: 'run finished', timeoutMs: 90_000, explain });
  // On a fresh Windows profile the first request is held until the encryption
  // key has reached Local State (#1060); without this wait the send produces no
  // request in time and the test fails as a flake (#1561).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  async function run(prompt, command) {
    model.queueAnswer({ match: prompt, toolCalls: [{ name: 'shell_execute', arguments: { command } }] });
    await sendChat(page, prompt);
    await started();
  }

  await poll(() => page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length > 0),
    { what: 'drawn tree' });
  const isolation = await poll(async () => {
    const state = await page.evaluate(() => window.electronAPI.getToolPermissionState());
    const described = state?.executionIsolation;
    return described && !described.pending ? { ...described, encryptionAvailable: state.platformCapabilities?.secureStorage === true } : null;
  }, { what: 'sandbox detection', timeoutMs: 60_000 });
  if (isolation.unisolated) {
    const why = `sandbox not available: ${isolation.reason || 'unknown reason'}`;
    if (REQUIRED) assert.fail(why);
    t.skip(why);
    return;
  }
  if (isolation.encryptionAvailable !== true) {
    t.skip('no encrypted storage here: nothing can be kept for the workspace, so the card does not offer it');
    return;
  }
  // Every native confirmation — "Auto", then the allowance — is answered with its first button.
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  await page.evaluate(() => window.electronAPI.setToolPermissionMode('auto'));
  await poll(() => page.evaluate(() => document.getElementById('chat-tool-mode-wrap').dataset.mode === 'auto'),
    { what: 'Auto mode' });

  const home = await app.evaluate(() => process.env.HOME);
  const cache = process.platform === 'darwin'
    ? path.join(home, 'Library', 'Caches', 'snotra-e2e-1471')
    : path.join(home, '.cache', 'snotra-e2e-1471');
  await mkdir(cache, { recursive: true });

  // 1. The card after the run offers to keep it as an allowance for the script.
  await run('Build it please.', `./build.sh "${cache}" one`);
  const card = await nextCard('card after the run');
  assert.ok(!card.ended, 'a card after the refused write');
  assert.deepEqual(card.durations, ['run', 'session', 'workspace'], card.text);
  assert.match(card.text, /Always for this workspace/);
  const note = await page.evaluate(() => {
    const open = document.querySelector('#chat-messages .chat-approval-card--sandbox[data-state="pending"]');
    // The folder of the file, where the card offers it as a choice; on Linux it is the only one.
    const scope = [...open.querySelectorAll('.chat-approval-card__choice')]
      .find((group) => ![...group.querySelectorAll('input')].some((i) => i.value === 'session'));
    const paths = scope ? [...scope.querySelectorAll('input')] : [];
    paths.at(-1)?.click();
    open.querySelector('input[value="workspace"]').click();
    const text = open.querySelector('.chat-approval-card__keep')?.textContent.replace(/\s+/g, ' ').trim() || '';
    open.querySelector('button[data-response="allow-once"]').click();
    return text;
  });
  assert.match(note, /Kept as an allowance for the helper script build\.sh, in this workspace only/);
  assert.match(note, /snotra-e2e-1471/);
  assert.match(note, /Settings › Tools › Security/);
  await finished();
  assert.equal(await readFile(path.join(cache, 'engine-one'), 'utf8'), 'engine\n', 'the second run wrote the file');
  assert.match(toolResult().sandbox_decision, /for every run of build\.sh in this workspace \(kept as a program allowance\)/);

  // 2. Stored for this workspace, bound to the script.
  const state = await page.evaluate(() => window.electronAPI.getToolPermissionState());
  const kept = (state.workspacePrograms || []).find((entry) => entry.path.endsWith('/build.sh'));
  assert.ok(kept, JSON.stringify(state.workspacePrograms));
  assert.ok(kept.script?.sha256, 'bound to the script\'s content');
  assert.ok(kept.writePaths.some((folder) => folder.endsWith('snotra-e2e-1471')), JSON.stringify(kept));
  assert.deepEqual(state.programAllowances, [], 'not for every workspace');

  // 3. The same script again: the allowance gives it the room, no card.
  await run('And once more.', `./build.sh "${cache}" two`);
  const again = await nextCard('no card with the allowance');
  assert.equal(again.ended, true, `expected no card: ${again.text}`);
  assert.equal(await readFile(path.join(cache, 'engine-two'), 'utf8'), 'engine\n');
  assert.equal(toolResult().exit_code, 0, JSON.stringify(toolResult()));
});
