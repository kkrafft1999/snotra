// Look instead of trust: starts the real app with two model entries, opens
// Settings › Models and photographs the "Delegated tasks" card (#1477) in
// English and German, light and dark, with its choice list open in data.
// Not a test — a look.
//
//   node e2e/manual-delegate-model.mjs
//
// Result: out/mockup/delegate-model-<locale>-<theme>.png

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir } from './helpers/app.mjs';

const SHOTS = path.resolve('out/mockup');
await mkdir(SHOTS, { recursive: true });
const model = await startFakeModel();

for (const locale of ['en', 'de']) {
  const workspace = await makeTempDir('snotra-delegate-model-');
  const userDataDir = await makeTempDir('snotra-delegate-model-userdata-');
  await writeFile(path.join(workspace, 'README.md'), '# Example project\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  const configPath = path.join(userDataDir, 'llm-config.json');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  config.presets[0].model = 'gpt-5';
  config.presets[0].connection.displayName = 'OpenAI';
  config.presets.push({ ...structuredClone(config.presets[0]), id: 'mini', model: 'gpt-5-mini' });
  await writeFile(configPath, JSON.stringify(config), 'utf8');
  await writeFile(path.join(userDataDir, 'ui-preferences.json'),
    JSON.stringify({ appLocale: locale, delegatePresetId: 'mini', delegateModelChoice: true }), 'utf8');

  const snotra = await launchApp({ userDataDir });
  const { page, app } = snotra;
  try {
    await poll(async () =>
      (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
    { what: 'drawn tree' });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 900));
    await app.evaluate(({ Menu }) => {
      for (const top of Menu.getApplicationMenu().items) {
        const item = top.submenu?.items.find((i) => /^(Einstellungen|Settings)/.test(i.label ?? ''));
        if (item) { item.click(); return; }
      }
    });
    await poll(() => page.evaluate(() =>
      !document.getElementById('modal-settings').classList.contains('hidden')
      && document.getElementById('select-delegate-model').value === 'mini'),
    { what: 'open settings dialog with the stored choice' });
    const options = await page.evaluate(() =>
      [...document.getElementById('select-delegate-model').options].map((o) => o.textContent));
    console.log(`${locale}: ${options.join(' | ')}`);

    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.evaluate(() => document.getElementById('settings-delegate-model-card').scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(200);
      const box = await page.evaluate(() => {
        const r = document.getElementById('settings-delegate-model-card').getBoundingClientRect();
        return { x: r.x - 12, y: r.y - 12, width: r.width + 24, height: r.height + 24 };
      });
      await page.screenshot({ path: path.join(SHOTS, `delegate-model-${locale}-${theme}.png`), clip: box });
    }
  } finally {
    await snotra.stop().catch(() => {});
  }
}
await model.close();
