// Look instead of trust (#1471): "Always for this workspace" on the sandbox
// card after a run, with the real app, shell_execute and the real sandbox, in
// "Auto". A helper script in the open folder writes into a cache outside it
// and gets a card; the card is photographed as it comes, then with the
// folder one level up and "Always for this workspace" picked — the note
// under the durations says what is kept and where — and, once confirmed, the
// box under the tool log says where the grant went.
// Not a test — a look.
//
//   node e2e/manual-sandbox-keep.mjs [en|de]
//
// macOS does not nest sandboxes: run it outside of one (a Claude Code session
// needs the sandbox bypass for it). Needs encrypted storage.
//
// Result: out/mockup/sandbox-keep-<locale>-{card,picked,box}-{light,dark}.png

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat } from './helpers/app.mjs';

const locale = process.argv[2] === 'de' ? 'de' : 'en';
const SHOTS = path.resolve('out/mockup');
const ASK = 'Build it please.';

const model = await startFakeModel();
const workspace = await makeTempDir('snotra-sandbox-keep-');
const userDataDir = await makeTempDir('snotra-sandbox-keep-userdata-');
await mkdir(SHOTS, { recursive: true });
await writeFile(path.join(workspace, 'build.sh'), '#!/bin/sh\nmkdir -p "$1/5.22.0" && echo engine > "$1/5.22.0/query-engine" || exit 1\necho built\n', { mode: 0o755 });
await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale, shellExecutionEnabled: true }), 'utf8');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const snotra = await launchApp({ userDataDir });
const { page, app } = snotra;

async function shoot(locator, state) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await pause(300);
    await locator.screenshot({ path: path.join(SHOTS, `sandbox-keep-${locale}-${state}-${theme}.png`) });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
}

try {
  await poll(() => page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length > 0), { what: 'drawn tree' });
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  await page.evaluate(() => window.electronAPI.setToolPermissionMode('auto'));
  await poll(() => page.evaluate(() => document.getElementById('chat-tool-mode-wrap').dataset.mode === 'auto'), { what: 'Auto mode' });
  const home = await app.evaluate(() => process.env.HOME);
  const engines = path.join(home, 'Library', 'Caches', 'snotra-keep', 'engines');
  await mkdir(engines, { recursive: true });

  model.queueAnswer({ match: ASK, toolCalls: [{ name: 'shell_execute', arguments: { command: `./build.sh "${engines}"` } }] });
  await sendChat(page, ASK);
  await poll(() => page.evaluate(() => {
    const card = document.querySelector('#chat-messages .chat-approval-card--sandbox[data-state="pending"]');
    return card && !card.querySelector('button[data-response="allow-once"]').disabled;
  }), { what: 'sandbox card', timeoutMs: 60_000 });
  const card = page.locator('#chat-messages .chat-approval-card--sandbox').last();
  await shoot(card, 'card');
  await page.evaluate(() => {
    const open = document.querySelector('#chat-messages .chat-approval-card--sandbox[data-state="pending"]');
    open.querySelectorAll('.chat-approval-card__choice')[0].querySelectorAll('input')[1]?.click();
    open.querySelector('input[value="workspace"]').click();
  });
  console.log('note:', await page.evaluate(() => document.querySelector('.chat-approval-card__keep')?.textContent));
  await shoot(card, 'picked');
  await page.evaluate(() => document.querySelector('#chat-messages .chat-approval-card--sandbox[data-state="pending"] button[data-response="allow-once"]').click());
  await poll(() => page.evaluate(() => !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')), { what: 'run finished', timeoutMs: 60_000 });
  await page.evaluate(() => [...document.querySelectorAll('#chat-messages button.chat-sandbox-blocked-title')].at(-1)?.click());
  await pause(400);
  console.log('box:', await page.evaluate(() => [...document.querySelectorAll('#chat-messages .chat-sandbox-blocked')].at(-1)?.textContent.replace(/\s+/g, ' ')));
  await shoot(page.locator('#chat-messages .chat-sandbox-blocked').last(), 'box');
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
