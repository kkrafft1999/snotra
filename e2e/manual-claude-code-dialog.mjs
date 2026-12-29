// Look instead of trust: the "Add model" dialog with the Claude Code provider
// (#428) — the notice, the loaded model aliases, and the
// message for a CLI that is not installed. English and German, light and dark,
// at the window's minimum width. A fake `claude` stands in for the real one.
// Not a test — a look.
//
//   node e2e/manual-claude-code-dialog.mjs
//
// Result: out/mockup/claude-code-<state>-<lang>-<theme>.png

import { chmod, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir } from './helpers/app.mjs';

const SHOTS = path.resolve('out/mockup');
const FAKE = path.resolve('test/helpers/fake-claude-cli.js');

const model = await startFakeModel();
const binDir = await makeTempDir('snotra-claude-code-bin-');
await mkdir(SHOTS, { recursive: true });
const bin = path.join(binDir, process.platform === 'win32' ? 'claude.cmd' : 'claude');
await writeFile(bin, process.platform === 'win32'
  ? `@"${process.execPath}" "${FAKE}" %*\r\n`
  : `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`);
await chmod(bin, 0o755);

for (const lang of ['en', 'de']) {
  const workspace = await makeTempDir('snotra-claude-code-');
  const userDataDir = await makeTempDir('snotra-claude-code-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example project\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: lang }), 'utf8');
  const snotra = await launchApp({ userDataDir, env: { SNOTRA_CLAUDE_CLI: bin } });
  const { page, app } = snotra;

  const shoot = async (name) => {
    const box = await page.evaluate(() => {
      const r = document.getElementById('dialog-add-model').getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    await page.screenshot({ path: path.join(SHOTS, `claude-code-${name}.png`), clip: box });
    console.log(name);
  };

  const chooseClaudeCode = async () => {
    await page.evaluate(() => {
      const select = document.getElementById('select-provider');
      select.value = 'claude-code';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.evaluate(() => document.getElementById('btn-load-models').click());
    await page.waitForTimeout(1500);
  };

  try {
    await poll(async () => (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
      { what: 'drawn tree' });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 860));
    await app.evaluate(({ Menu }) => {
      for (const top of Menu.getApplicationMenu().items) {
        const item = top.submenu?.items.find((i) => /^(Einstellungen|Settings)/.test(i.label ?? ''));
        if (item) { item.click(); return; }
      }
    });
    await poll(() => page.evaluate(() => !document.getElementById('modal-settings').classList.contains('hidden')),
      { what: 'open settings dialog' });
    await page.evaluate(() => document.getElementById('tab-settings-models').click());
    await page.evaluate(() => document.getElementById('btn-open-add-model').click());
    await poll(() => page.evaluate(() => !document.getElementById('add-model-overlay').classList.contains('hidden')),
      { what: 'open add-model dialog' });
    // The dialog draws its first provider after opening; choose after that.
    await page.waitForTimeout(800);
    console.log('provider option:', await page.evaluate(() =>
      document.querySelector('#select-provider option[value="claude-code"]')?.textContent));
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await app.evaluate((_e, cli) => { process.env.SNOTRA_CLAUDE_CLI = cli; }, bin);
      await chooseClaudeCode();
      console.log('status:', await page.evaluate(() => document.getElementById('model-status').textContent));
      await shoot(`ready-${lang}-${theme}`);
      await app.evaluate(() => { process.env.SNOTRA_CLAUDE_CLI = '/nonexistent/claude'; });
      await chooseClaudeCode();
      console.log('status:', await page.evaluate(() => document.getElementById('model-status').textContent));
      await shoot(`missing-${lang}-${theme}`);
    }
  } finally {
    await snotra.stop().catch(() => {});
  }
}
await model.close();
console.log('\nScreenshots in', SHOTS);
