// Look instead of trust: the "Add model" dialog with "ChatGPT (your plan)"
// (#1449) — signed out, right after the first sign-in with OpenAI's notice,
// and signed in with the models loaded. English and German, light and dark,
// at the window's minimum width. A fake OpenAI stands in for the real one.
// Not a test — a look.
//
//   node e2e/manual-chatgpt-dialog.mjs
//
// Result: out/mockup/chatgpt-<state>-<lang>-<theme>.png

import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir } from './helpers/app.mjs';

const require = createRequire(import.meta.url);
const { startFakeOpenAiPlan } = require('../test/helpers/fake-openai-plan.js');

const SHOTS = path.resolve('out/mockup');
const model = await startFakeModel();
const openai = await startFakeOpenAiPlan();
await mkdir(SHOTS, { recursive: true });

for (const lang of ['en', 'de']) {
  for (const theme of ['light', 'dark']) {
    const workspace = await makeTempDir('snotra-chatgpt-');
    const userDataDir = await makeTempDir('snotra-chatgpt-userdata-');
    await writeFile(path.join(workspace, 'README.md'), '# Example project\n', 'utf8');
    await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
    await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: lang, appTheme: theme }), 'utf8');
    const snotra = await launchApp({
      userDataDir,
      env: { SNOTRA_CHATGPT_AUTH_BASE: openai.authBase, SNOTRA_CHATGPT_API_BASE: openai.apiBase },
    });
    const { page, app } = snotra;

    const shoot = async (name) => {
      await page.waitForTimeout(400);
      const box = await page.evaluate(() => {
        const r = document.getElementById('dialog-add-model').getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      await page.screenshot({ path: path.join(SHOTS, `chatgpt-${name}-${lang}-${theme}.png`), clip: box });
      console.log(name, lang, theme);
    };

    try {
      await poll(async () => (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
        { what: 'drawn tree' });
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 860));
      await app.evaluate(({ Menu }) => {
        for (const top of Menu.getApplicationMenu().items) {
          const item = top.submenu?.items.find((i) => /^(Einstellungen|Settings)/.test(i.label ?? ''));
          if (item) { item.click(); return; }
        }
      });
      await poll(() => page.evaluate(() => !document.getElementById('modal-settings').classList.contains('hidden')),
        { what: 'open settings dialog' });
      // The dialog finishes loading after it opens and then redraws the provider
      // choice; picking one before that is undone (#1594).
      await poll(() => page.evaluate(() => !document.getElementById('btn-settings-save').disabled),
        { what: 'settings loaded' });
      await page.evaluate(() => document.getElementById('tab-settings-models').click());
      await page.evaluate(() => document.getElementById('btn-open-add-model').click());
      await poll(() => page.evaluate(() => !document.getElementById('add-model-overlay').classList.contains('hidden')),
        { what: 'open add-model dialog' });
      await page.waitForTimeout(800);
      await page.evaluate(() => {
        const select = document.getElementById('select-provider');
        select.value = 'chatgpt';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await poll(() => page.evaluate(() => !!document.querySelector('.chatgpt-account__sign-in')),
        { what: 'sign-in button' });
      await shoot('signed-out');

      await page.evaluate(() => document.querySelector('.chatgpt-account__sign-in').click());
      await poll(() => page.evaluate(() => !!document.querySelector('.chatgpt-account__notice')),
        { what: 'first-use notice' });
      await poll(() => page.evaluate(() => document.getElementById('select-model')?.options.length > 1
        || /\d/.test(document.getElementById('model-status')?.textContent || '')), { what: 'models loaded' });
      await shoot('notice');

      await page.evaluate(() => document.querySelector('.chatgpt-account__notice button').click());
      await poll(() => page.evaluate(() => !document.querySelector('.chatgpt-account__notice')),
        { what: 'notice confirmed' });
      await shoot('signed-in');
    } finally {
      await snotra.stop().catch(() => {});
    }
  }
}
await model.close();
await openai.close();
console.log('\nScreenshots in', SHOTS);
