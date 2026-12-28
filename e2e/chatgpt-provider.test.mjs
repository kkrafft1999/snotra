// #1449 in the running app: "ChatGPT (your plan)" against a fake OpenAI.
// Sign in through the dialog — the fake authorize page sends the browser
// straight back to the loopback listener — confirm OpenAI's notice, see the
// plan's models; then, after a restart that has to keep the sign-in, chat on
// the plan: the request carries the plan token and `store: false`, and the
// composer says the plan is in use.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForFolderChat, waitForEncryptionKey } from './helpers/app.mjs';

const require = createRequire(import.meta.url);
const { startFakeOpenAiPlan } = require('../test/helpers/fake-openai-plan.js');

const shown = (page, id) => page.evaluate((id) => !document.getElementById(id).classList.contains('hidden'), id);

test('sign in with ChatGPT in the dialog, then chat on the plan', { timeout: 240000 }, async (t) => {
  const model = await startFakeModel();
  const openai = await startFakeOpenAiPlan({ answer: 'Answered on your plan.' });
  const workspace = await makeTempDir('snotra-chatgpt-e2e-');
  const userDataDir = await makeTempDir('snotra-chatgpt-e2e-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');
  const env = { SNOTRA_CHATGPT_AUTH_BASE: openai.authBase, SNOTRA_CHATGPT_API_BASE: openai.apiBase };
  t.after(async () => {
    await model.close();
    await openai.close();
  });

  // ── Sign-in through the dialog ──
  let snotra = await launchApp({ userDataDir, env });
  try {
    const { page, app } = snotra;
    await waitForFolderChat(page);
    await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
    await app.evaluate(({ Menu }) => {
      for (const top of Menu.getApplicationMenu().items) {
        const item = top.submenu?.items.find((i) => /^Settings/.test(i.label ?? ''));
        if (item) { item.click(); return; }
      }
    });
    await poll(() => shown(page, 'modal-settings'), { what: 'open settings dialog' });
    // The dialog finishes loading after it opens and then redraws the provider
    // choice; picking one before that is undone (#1594).
    await poll(() => page.evaluate(() => !document.getElementById('btn-settings-save').disabled),
      { what: 'settings loaded' });
    await page.click('#tab-settings-models');
    await page.click('#btn-open-add-model');
    await poll(() => shown(page, 'add-model-overlay'), { what: 'open add-model dialog' });
    await page.selectOption('#select-provider', 'chatgpt');
    await poll(() => shown(page, 'provider-account-row'), { what: 'account row' });
    assert.equal(await shown(page, 'provider-key-row'), false, 'no API key field');

    await page.click('.chatgpt-account__sign-in');
    const outcome = await poll(() => page.evaluate(() => {
      if (document.querySelector('.chatgpt-account__notice')) return 'signed in';
      const error = document.querySelector('#provider-account-field .modal-hint.error');
      return error ? error.textContent : null;
    }), { what: 'sign-in finished', timeoutMs: 30000 });
    if (/keychain/i.test(outcome)) {
      // A runner without a system keychain cannot keep a sign-in; saying so is all it can do.
      t.skip('no system keychain on this runner');
      return;
    }
    assert.equal(outcome, 'signed in');
    assert.match(await page.textContent('.chatgpt-account__email'), /you@example\.com/);

    // The plan's listed models, loaded without another click.
    await poll(() => page.evaluate(() => [...document.querySelectorAll('#select-model option')].map((o) => o.value).includes('gpt-6.3-astra')),
      { what: 'plan models' });
    const offered = await page.evaluate(() => [...document.querySelectorAll('#select-model option')].map((o) => o.value).filter(Boolean));
    assert.ok(!offered.includes('gpt-reserve'), 'hidden models are not offered');

    await page.click('.chatgpt-account__notice button');
    await poll(() => page.evaluate(() => !document.querySelector('.chatgpt-account__notice')), { what: 'notice confirmed' });

    // Tokens are on disk only as ciphertext.
    const file = await readFile(path.join(userDataDir, 'chatgpt-account.json'), 'utf8');
    assert.ok(!file.includes('fake-access-') && !file.includes('fake-refresh-'));
    assert.equal(JSON.parse(file).noticeSeen, true);
  } finally {
    await snotra.stop().catch(() => {});
  }

  // ── After a restart: a chat on the plan ──
  const presetId = randomUUID();
  const config = JSON.parse(await readFile(path.join(userDataDir, 'llm-config.json'), 'utf8'));
  config.presets = [...(config.presets || []), { id: presetId, providerId: 'chatgpt', model: 'gpt-6.3-astra', menuVisible: true }];
  config.activePresetId = presetId;
  config.activeProvider = 'chatgpt';
  await writeFile(path.join(userDataDir, 'llm-config.json'), JSON.stringify(config), 'utf8');

  snotra = await launchApp({ userDataDir, env });
  try {
    const { page } = snotra;
    await waitForFolderChat(page);
    await poll(() => page.evaluate(() => !document.getElementById('chat-plan-indicator').hidden),
      { what: 'plan indicator next to the input' });
    await sendChat(page, 'Hello plan', { t });
    await poll(() => page.evaluate(() => {
      const bubbles = document.querySelectorAll('#chat-messages .chat-msg.assistant');
      return /Answered on your plan/.test(bubbles[bubbles.length - 1]?.innerText ?? '');
    }), { what: 'answer from the plan', timeoutMs: 60000 });
    const request = openai.state.responses.at(-1);
    assert.match(request.authorization, /^Bearer fake-access-/);
    assert.equal(request.body.store, false);
    assert.equal(typeof request.body.instructions, 'string');
    assert.ok(!request.body.input.some((item) => item.role === 'system'), 'no system item');
    assert.equal(model.requestFor('Hello plan'), null, 'nothing went to the other model');
  } finally {
    await snotra.stop().catch(() => {});
  }
});
