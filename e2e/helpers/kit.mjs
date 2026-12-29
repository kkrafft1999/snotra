// Drives the kit above the file tree (#1696) as a user does: open it, choose
// *This workspace* or *Global*, open a kind, and read or use the list the
// preview then shows.

import de from '../../src/shared/i18n/messages/de.js';
import en from '../../src/shared/i18n/messages/en.js';
import { poll } from './app.mjs';

/** The kinds of the kit, and the catalogue prefix of the list each opens. */
const LISTS = {
  memory: 'memory', rules: 'rules', skill: 'skills', files: 'folders', shell: 'commands',
  web: 'web', mcp: 'mcp', image: 'images', chats: 'chats', settings: 'settings',
};

/** The kinds in the order the sidebar shows them; under *Global* only those with something to look after. */
export const KIT_KINDS = { workspace: Object.keys(LISTS), user: ['memory', 'rules', 'skill', 'files', 'shell', 'mcp', 'settings'] };

/** A list's row by its key, and what stands on it: `switch`, `access`, `name`, `delete`, `add`, `yes`, … */
export const focusKey = (key) => `#file-preview [data-focus-key="${key}"]`;

/** Clicks what is there, wherever it is scrolled to; an element that is missing is named. */
export const clickOn = (page, selector) => page.evaluate((s) => {
  const node = document.querySelector(s);
  if (!node) throw new Error(`not there: ${s}`);
  node.click();
}, selector);

/** Opens the kit in the sidebar, if it is closed. */
export async function openKit(page) {
  if (await page.evaluate(() => document.getElementById('sidebar').dataset.kit !== 'open')) await clickOn(page, '#btn-kit-toggle');
  await poll(() => page.evaluate(() => document.querySelectorAll('#kit-panel .kit-kind').length > 0), { what: 'the kinds of the kit' });
}

/** Waits until the preview shows a kind's list, read. */
export async function waitForKitList(page, kind, level = 'workspace') {
  const key = `fileView.${LISTS[kind]}.title.${level}`;
  const titles = [en[key], de[key]];
  await poll(() => page.evaluate((wanted) => wanted.includes(document.querySelector('#file-preview .memory-view__title')?.textContent.trim())
    && Boolean(document.querySelector('#file-preview .memory-view :is(ul, .memory-view__empty, .memory-view__add, .memory-view__blocked)')), titles), {
    what: `the list ${kind} (${level}) in the preview`,
    explain: () => page.evaluate(() => document.getElementById('file-preview').innerText.slice(0, 400)),
  });
}

/**
 * Opens a kind's list in the preview.
 *
 * @param {import('playwright-core').Page} page
 * @param {string} kind  one of KIT_KINDS
 * @param {'workspace'|'user'} [level]  `user`: the global list
 */
export async function openKitList(page, kind, level = 'workspace') {
  await openKit(page);
  if (!(await page.evaluate((value) => document.querySelector(`[name="kit-level"][value="${value}"]`).checked, level))) {
    await clickOn(page, `[name="kit-level"][value="${level}"]`);
  }
  await clickOn(page, `#kit-panel .kit-kind[data-kind="${kind}"] .kit-kind__open`);
  await waitForKitList(page, kind, level);
}

/**
 * The rows of the list on show: `name`, all its words as `text`, and `on` —
 * null for a row without a switch in front.
 */
export const kitRows = (page) => page.evaluate(() => [...document.querySelectorAll('#file-preview .memory-view .rule-entry')].map((row) => ({
  name: row.querySelector('.rule-entry__name').textContent.trim(),
  text: row.textContent.replace(/\s+/g, ' ').trim(),
  on: row.querySelector(':scope > .ds-switch')?.checked ?? null,
})));

/** Waits until the list's row `name` is as `check` wants it, and returns it. */
export const waitForRow = (page, name, check = () => true) => poll(async () => {
  const row = (await kitRows(page)).find((candidate) => candidate.name === name);
  return row && check(row) ? row : null;
}, { what: `the row "${name}"`, explain: () => kitRows(page) });
