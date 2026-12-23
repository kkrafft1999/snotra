// A new workspace on one screen (#1683) in the running app: without anything
// to suggest, with one, three and many suggestions, with very long names —
// light and dark, in a narrow window, with the field in use, a hit taken along,
// a question of the system answered with no, and the way back. Then the two
// dialogs with the same row: the setup list and *Set up like …*. A look, not a
// test; the assertions are in `workspace-welcome.test.mjs`.
//
//   node e2e/manual-workspace-welcome.mjs [outdir] [en|de] [none|one|three|many|long|list]

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, openWorkspaceList } from './helpers/app.mjs';

const out = path.resolve(process.argv[2] || 'out/workspace-welcome');
const locale = process.argv[3] === 'en' ? 'en' : 'de';
const only = process.argv[4] || null;
await mkdir(out, { recursive: true });
const model = await startFakeModel();
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const files = (ending, count) => Array.from({ length: count }, (_, i) => `papers/paper-${i + 1}.${ending}`);
const skill = (name, description) => `---\nname: ${name}\ndescription: ${description}\n---\nDo it.\n`;
const LONG = 'framework-agreement-draft-with-all-annexes-and-comments-2027';

/** `under`: the folder it lies in; `beside`: folders next to it that its `AGENTS.md` names. */
const ROOMS = {
  none: { name: 'new-room', files: ['README.md'], skills: [] },
  one: { name: 'letters', files: ['README.md', 'letter.docx'], skills: ['docx'] },
  three: { name: 'farm-shop', under: 'OneDrive-SharedLibraries-Example', files: ['README.md', ...files('docx', 6)], beside: ['farm-shop-photos'], skills: ['docx', 'calendar', 'translate'] },
  many: {
    name: 'archive', under: 'OneDrive-SharedLibraries-Example', beside: ['photos', 'templates'], skills: ['docx', 'xlsx', 'pptx', 'pdf', 'calendar'],
    files: ['README.md', ...files('docx', 2), ...files('xlsx', 9), ...files('pptx', 3), ...files('pdf', 40)],
  },
  long: { name: LONG, files: files('docx', 1), beside: [`${LONG}-photos-of-every-single-page`], skills: ['company-word-template-for-letters-minutes-and-offers-with-a-very-long-name', 'calendar'] },
  list: { name: 'shop', files: ['README.md'], skills: [], list: true },
};

async function look(key) {
  const room = ROOMS[key];
  const base = await makeTempDir('snotra-welcome-look-');
  const home = await makeTempDir('snotra-welcome-look-home-');
  const userDataDir = await makeTempDir('snotra-welcome-look-userdata-');
  const parent = room.under ? path.join(base, room.under) : base;
  const root = path.join(parent, room.name);
  const others = [path.join(base, 'garden-2026'), path.join(base, 'archive-old', 'letters'), path.join(base, 'archive-new', 'letters')];
  const put = async (file, text) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text, 'utf8');
  };
  for (const other of others) await put(path.join(other, 'README.md'), `# ${path.basename(other)}\n`);
  for (const file of room.files) await put(path.join(root, file), file.endsWith('.md') ? `# ${room.name}\n` : '');
  for (const folder of room.beside || []) await mkdir(path.join(parent, folder), { recursive: true });
  if (room.beside) await put(path.join(root, 'AGENTS.md'), room.beside.map((folder) => `See \`../${folder}\`.`).join('\n'));
  if (room.list) {
    await mkdir(path.join(parent, 'shop-photos'), { recursive: true });
    await put(path.join(root, '.agents', 'workspace.json'), JSON.stringify({
      version: 1, name: 'shop', purpose: 'Prices, suppliers and notices',
      needs: {
        tools: ['shell_execute'], mcpServers: [{ name: 'Weather station', reason: 'Readings from the greenhouse' }],
        hosts: [{ host: 'api.example.com', reason: 'Frost warnings' }], programs: [{ program: 'curl', hosts: ['api.example.com'], reason: 'Fetch the forecast' }],
        folders: [{ path: '../shop-photos', access: 'read', reason: 'Photos of the goods' }], defaultMode: 'ask-all', sandbox: false, phoneAccess: true,
      },
    }));
  }
  for (const name of room.skills) await put(path.join(home, '.snotra', 'skills', name, 'SKILL.md'), skill(name, name === 'calendar' ? 'Reads appointments and enters new ones.' : `Works with ${name}.`));
  await prepareUserData(userDataDir, { workspace: others[0], modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: locale, shellExecutionEnabled: true, pythonExecutionEnabled: true }), 'utf8');
  await writeFile(path.join(userDataDir, 'folder-history.json'), JSON.stringify({ paths: others }), 'utf8');
  const snotra = await launchApp({ userDataDir, home });
  const { app, page } = snotra;
  const shoot = async (name) => {
    await pause(250);
    await page.screenshot({ path: path.join(out, `${key}-${name}.png`) });
  };
  const theme = (value) => page.evaluate((to) => { document.documentElement.dataset.theme = to; }, value);
  const size = async (width, height) => {
    await app.evaluate(({ BrowserWindow }, [w, h]) => {
      const [window] = BrowserWindow.getAllWindows();
      window.setMinimumSize(400, 400);
      window.setContentSize(w, h);
    }, [width, height]);
    await pause(400);
  };
  const type = async (text) => {
    await page.evaluate((value) => {
      const input = document.querySelector('#workspace-welcome .ws-find__input');
      input.focus();
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, text);
    await pause(200);
  };
  const click = (selector) => page.evaluate((of) => document.querySelector(of).click(), selector);
  const there = (selector) => poll(() => page.evaluate((of) => (document.querySelector(of)?.getClientRects().length || 0) > 0, selector), { what: selector });
  try {
    await size(1360, 860);
    await page.evaluate(async (roots) => {
      for (const other of roots) await window.electronAPI.setWorkspaceScope({ root: other, kind: 'tools', names: ['web_search'], scope: 'offHere' });
    }, others);
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
      // The answer to every question of the system: no.
      dialog.showMessageBox = async (...args) => ({ response: args.at(-1).cancelId ?? 1 });
    }, root);
    await openWorkspaceList(page);
    await page.click('#rooms-open-folder');
    if (room.list) {
      await there('.setup-list-dialog');
      await shoot('dialog');
      await theme('dark'); await shoot('dialog-dark'); await theme('light');
      return;
    }
    await there('.ws-welcome');
    await shoot('start');
    await theme('dark'); await shoot('start-dark'); await theme('light');
    await type(locale === 'de' ? 'termine' : 'calendar');
    await shoot('field');
    await theme('dark'); await shoot('field-dark'); await theme('light');
    if (room.skills.includes('calendar')) {
      await page.keyboard.press('Enter');
      await shoot('taken');
    } else await type('');
    if (await page.evaluate(() => !document.querySelector('.ws-welcome__more').hidden)) {
      await click('.ws-welcome__more');
      await shoot('more');
    }
    await click('.ws-welcome__like-button');
    await shoot('like-menu');
    await click('.ws-welcome__like-option');
    await there('.set-up-like-dialog');
    await shoot('like');
    await page.keyboard.press('Escape');
    await click('.ws-welcome .ws-sign-button');
    await shoot('sign');
    await page.keyboard.press('Escape');
    await size(900, 640);
    await shoot('narrow');
    await type('web');
    await shoot('narrow-field');
    await type('');
    await size(1360, 860);
    await page.evaluate(() => document.querySelectorAll('.ws-welcome .setup-list-row__check').forEach((box) => { if (!box.checked) box.click(); }));
    await shoot('all');
    await page.evaluate(() => document.querySelector('.ws-welcome__enter').click());
    await poll(() => page.evaluate(() => document.querySelector('.ws-welcome') === null), { what: 'entered' });
    await shoot('entered');
    await theme('dark'); await shoot('entered-dark'); await theme('light');
    if (await page.evaluate(() => document.querySelector('.way-back__link')?.getClientRects().length > 0)) {
      await page.click('#btn-toggle-sidebar');
      await pause(500);
      await shoot('entered-no-sidebar');
      await page.click('#btn-toggle-sidebar');
      await click('.way-back__link');
      await there('.ws-welcome');
      await shoot('back');
    }
  } finally {
    await snotra.stop().catch(() => {});
  }
}

try {
  for (const key of only ? [only] : Object.keys(ROOMS)) await look(key);
} finally {
  await model.close();
}
console.log(`Pictures in ${out}`);
