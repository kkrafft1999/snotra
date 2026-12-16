// Look instead of trust (#1554): starts the real app with shell_execute on and
//  1. gives `printenv` an allowance with TMPDIR=./.agents/tmp through Settings ›
//     Tools › Security — the dialog with a redirect row, refusing PATH, the
//     native confirmation and the settings row — photographing each state,
//     light and dark,
//  2. runs `printenv TMPDIR` through the approval card and reports what the
//     run saw: the project folder means the variable reached the run inside
//     the sandbox, after the sandbox's own TMPDIR, and the folder was made.
//     (Not `mktemp`: macOS's mktemp takes _CS_DARWIN_USER_TEMP_DIR before
//     TMPDIR and writes to /var/folders whatever TMPDIR says.)
// Not a test — a look. Run it outside the Claude Code sandbox, or the app's
// own sandbox cannot start (macOS does not nest them).
//
//   node e2e/manual-allowance-variables.mjs [en|de]
//
// Result: out/mockup/variables-<locale>-*.png

import { mkdir, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat } from './helpers/app.mjs';

const locale = process.argv[2] === 'de' ? 'de' : 'en';
const SHOTS = path.resolve('out/mockup');
const RUN = 'Where does the temporary folder point?';

const model = await startFakeModel();
const workspace = await makeTempDir('snotra-variables-');
const userDataDir = await makeTempDir('snotra-variables-userdata-');
await mkdir(SHOTS, { recursive: true });
await writeFile(path.join(workspace, 'README.md'), '# Example\n', 'utf8');
await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
await writeFile(
  path.join(userDataDir, 'ui-preferences.json'),
  JSON.stringify({ appLocale: locale, shellExecutionEnabled: true }),
  'utf8',
);
const snotra = await launchApp({ userDataDir, home: false });
const { app, page } = snotra;
// Test windows must not take the focus from whoever runs this.
if (process.platform === 'darwin') await app.evaluate(({ app: electronApp }) => electronApp.hide()).catch(() => {});
const shot = (name) => path.join(SHOTS, `variables-${locale}-${name}.png`);
const pause = (ms = 350) => new Promise((r) => setTimeout(r, ms));

async function themed(name, take) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => {
      if (value === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
      else document.documentElement.removeAttribute('data-theme');
      for (const animation of document.getAnimations()) {
        try { animation.finish(); } catch { /* an endless one keeps running */ }
      }
    }, theme);
    await pause();
    await take(shot(`${name}-${theme}`));
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
}

const dialogShot = async (name) => {
  await page.evaluate(() => {
    const group = document.getElementById('allowance-variables-group');
    group.scrollIntoView({ block: 'center' });
  });
  await themed(name, (file) => page.locator('#dialog-program-allowance').screenshot({ path: file }));
};

async function type(selector, value) {
  await page.evaluate(({ selector: target, value: text }) => {
    const input = document.querySelector(target);
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, { selector, value });
}
const click = (selector) => page.evaluate((target) => document.querySelector(target).click(), selector);
const focused = () => page.evaluate(() => {
  const node = document.activeElement;
  return `${node?.tagName?.toLowerCase()}[${node?.dataset?.field || node?.getAttribute('aria-label') || node?.id || ''}]`;
});
const pendingCard = () => page.locator('#chat-messages .chat-approval-card[data-state="pending"]').last();

try {
  await app.evaluate(({ dialog }) => {
    globalThis.__dialogs = [];
    dialog.showMessageBox = async (win, options) => {
      globalThis.__dialogs.push(options || win);
      return { response: 0 };
    };
  });
  await poll(async () => (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
    { what: 'drawn tree' });

  // 1. The dialog.
  await poll(() => page.evaluate(() => !document.getElementById('btn-tree-sandbox').hidden), { what: 'the folder shield', timeoutMs: 30_000 });
  await page.evaluate(() => document.getElementById('btn-tree-sandbox').click());
  await poll(() => page.evaluate(() => !!document.querySelector('#settings-sandbox-detail [data-action="add-program"]')), { what: 'add program' });
  await click('#settings-sandbox-detail [data-action="add-program"]');
  await poll(() => page.evaluate(() => !document.getElementById('program-allowance-overlay').classList.contains('hidden')), { what: 'allowance dialog' });
  await type('#allowance-field-program', 'printenv');
  console.log('program field:', await poll(() => page.evaluate(() => {
    const text = document.getElementById('allowance-program-status').textContent;
    return /…|\.\.\./.test(text) ? null : text;
  }), { what: 'program looked up' }));

  await click('#btn-allowance-variable-add');
  await pause();
  console.log('new row → focus:', await focused());
  await type('#allowance-variable-list [data-field="name"]', 'TMPDIR');
  await type('#allowance-variable-list [data-field="value"]', './.agents/tmp');
  console.log('note:', await page.evaluate(() => document.querySelector('#allowance-variable-list [data-field="note"]')?.textContent));
  await dialogShot('dialog-redirect');

  await click('#btn-allowance-variable-add');
  await pause();
  await page.evaluate(() => {
    const rows = document.querySelectorAll('#allowance-variable-list .allowance-credential');
    const last = rows[rows.length - 1];
    last.querySelector('[data-field="name"]').value = 'PATH';
    last.querySelector('[data-field="name"]').dispatchEvent(new Event('input', { bubbles: true }));
    last.querySelector('[data-field="value"]').value = '/evil';
    last.querySelector('[data-field="value"]').dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click('#btn-program-allowance-save');
  await pause(150);
  console.log('refused PATH:', await page.evaluate(() => document.getElementById('allowance-variables-error').textContent), '| focus:', await focused());
  await dialogShot('dialog-refused');
  await page.evaluate(() => {
    const rows = document.querySelectorAll('#allowance-variable-list .allowance-credential');
    rows[rows.length - 1].querySelector('[data-field="remove"]').click();
  });

  await click('#btn-program-allowance-save');
  await poll(() => page.evaluate(() => document.getElementById('program-allowance-overlay').classList.contains('hidden')), { what: 'saved allowance', timeoutMs: 20_000 });
  const confirm = await app.evaluate(() => globalThis.__dialogs.at(-1));
  console.log('native dialog:', JSON.stringify({ message: confirm?.message, detail: confirm?.detail }));
  await pause(500);
  const row = page.locator('.allowance-row').first();
  console.log('row:', await row.evaluate((el) => el.textContent.replace(/\s+/g, ' ')));
  await themed('row', (file) => row.screenshot({ path: file }));
  // Opened again, the allowance is an overview (#1558): the rows closed, each saying what is set.
  await page.evaluate(() => document.querySelector('[data-focus^="program-edit:"]').click());
  await poll(() => page.evaluate(() => !document.getElementById('program-allowance-overlay').classList.contains('hidden')), { what: 'dialog open again' });
  await pause(300);
  console.log('summary:', await page.evaluate(() => document.getElementById('allowance-summary-variables').textContent),
    '| open:', await page.evaluate(() => document.getElementById('allowance-variables-group').open));
  await themed('overview', (file) => page.locator('#dialog-program-allowance').screenshot({ path: file }));
  await page.evaluate(() => document.getElementById('btn-program-allowance-cancel')?.click());
  await poll(() => page.evaluate(() => document.getElementById('program-allowance-overlay').classList.contains('hidden')), { what: 'dialog closed' });
  await page.evaluate(() => document.getElementById('btn-settings-close')?.click());
  await poll(() => page.evaluate(() => document.getElementById('modal-settings').classList.contains('hidden')), { what: 'settings closed' });

  // 2. The run.
  model.queueAnswer({ match: RUN, toolCalls: [{ name: 'shell_execute', arguments: { command: 'printenv TMPDIR' } }] });
  await sendChat(page, RUN);
  await poll(() => page.evaluate(() => !!document.querySelector('#chat-messages .chat-approval-card[data-state="pending"]')),
    { what: 'card for printenv', timeoutMs: 30_000 });
  console.log('card:', await pendingCard().evaluate((el) => el.querySelector('.chat-approval-card__allowance')?.textContent?.replace(/\s+/g, ' ') || '(no allowance line)'));
  await themed('card', (file) => pendingCard().screenshot({ path: file }));
  await pendingCard().evaluate((el) => el.querySelector('button[data-response="allow-once"]').click());
  try {
    await poll(() => page.evaluate(() => !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')),
      { what: 'run finished', timeoutMs: 90_000 });
  } catch (error) {
    console.log('still running; the chat shows:', await page.evaluate(() => document.getElementById('chat-messages').innerText.slice(-1500)));
    throw error;
  }
  const result = model.requests
    .filter((r) => !r.isTitleRequest)
    .flatMap((r) => r.body?.messages || [])
    .filter((m) => m.role === 'tool')
    .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
    .at(-1) || '';
  const parsed = JSON.parse(result);
  const seen = String(parsed.stdout || '').trim();
  const expected = path.join(await realpath(workspace), '.agents', 'tmp');
  console.log('printenv TMPDIR:', JSON.stringify({ exit: parsed.exit_code, stdout: seen, stderr: parsed.stderr, isolated: parsed.sandbox?.isolated }));
  console.log('the run saw the project folder:', seen === expected || seen === path.join(workspace, '.agents', 'tmp'),
    '| folder made:', await stat(expected).then((s) => s.isDirectory(), () => false));
  console.log('Screenshots in', SHOTS);
} finally {
  await snotra.stop().catch(() => {});
  await model.close();
}
