// Settings › Security in the running app (#448, #449): the page reads main's
// overview, shows six rows, follows a session approval granted on a card and a
// new workspace default, opens the rule form in place and switches a tool at
// once.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForEncryptionKey } from './helpers/app.mjs';

const PENDING = '#chat-messages .chat-approval-card[data-state="pending"]';

async function openSecurityPage(app, page) {
  await app.evaluate(({ Menu }) => {
    for (const top of Menu.getApplicationMenu().items) {
      const item = top.submenu?.items.find((i) => /Einstellungen|Settings/.test(i.label ?? ''));
      if (item) { item.click(); return; }
    }
  });
  await poll(() => page.evaluate(() => !document.getElementById('modal-settings').classList.contains('hidden')),
    { what: 'settings dialog' });
  await page.evaluate(() => document.getElementById('tab-settings-security').click());
  await poll(() => page.evaluate(() => document.querySelectorAll('#settings-security-rows .settings-security-row').length === 6),
    { what: 'six rows' });
}

/** Where the keyboard is, for a failure message that says more than "false". */
const focusInfo = (page) => page.evaluate(() => {
  const el = document.activeElement;
  return el ? `${el.tagName.toLowerCase()}#${el.id || ''}.${el.className || ''}[${el.dataset?.riskClass || el.dataset?.securityLink || ''}]` : 'none';
});

/**
 * Focus an element, make sure it has the focus, then press Enter on it. The
 * page redraws its rows after a change, so every attempt focuses the element
 * that is there now — a button replaced in between would never get it (#469).
 */
async function pressEnterOn(page, selector) {
  try {
    await poll(() => page.evaluate((sel) => {
      const target = document.querySelector(sel);
      if (!target) return false;
      if (document.activeElement !== target) target.focus();
      return document.activeElement === target;
    }, selector), { what: `focus on ${selector}` });
  } catch (error) {
    throw new Error(`${error.message}; ${await focusBlocker(page, selector)}`);
  }
  await page.keyboard.press('Enter');
}

/** Why an element does not take the focus, for the failure message. */
const focusBlocker = (page, selector) => page.evaluate((sel) => {
  const target = document.querySelector(sel);
  const active = document.activeElement;
  const describe = (el) => (el ? `${el.tagName.toLowerCase()}#${el.id || ''}.${String(el.className || '').split(' ')[0]}` : 'none');
  if (!target) return 'target missing';
  const hiddenBy = target.closest('[hidden], .hidden, [inert], [aria-hidden="true"]');
  return JSON.stringify({
    connected: target.isConnected,
    disabled: target.disabled === true,
    rects: target.getClientRects().length,
    hiddenBy: describe(hiddenBy),
    settingsHidden: document.getElementById('modal-settings')?.classList.contains('hidden'),
    panelHidden: document.getElementById('panel-settings-security')?.hidden,
    hasFocus: document.hasFocus(),
    active: describe(active),
  });
}, selector);

const rowText = (page, riskClass) => page.evaluate((cls) =>
  document.querySelector(`.settings-security-row[data-risk-class="${cls}"] .settings-security-row__toggle`)?.textContent ?? '', riskClass);

test('the Security page shows main\'s state and follows it', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-security-');
  const userDataDir = await makeTempDir('snotra-security-userdata-');
  await writeFile(path.join(workspace, 'README.md'), 'one\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  const snotra = await launchApp({ userDataDir });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { app, page } = snotra;
  await poll(async () =>
    (await page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length)) > 0,
  { what: 'drawn tree' });

  // A change allowed for the session shows up as an exception of its row.
  model.queueAnswer({ match: 'README', toolCalls: [{ name: 'edit_file', arguments: { relative_path: 'README.md', old_string: 'one', new_string: 'two' } }] });
  // A send that a guard turns away (a button that is still disabled) leaves
  // nothing behind and would only show as a card that never comes (#809);
  // sendChat waits for the button and checks that the send took.
  // On a fresh Windows profile the first request is held until the encryption
  // key has reached Local State (#1060); without this wait the send produces no
  // request in time and the test fails as a flake (#1561).
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });
  await sendChat(page, 'Change the README please.', {
    t,
    explain: async () => `model requests: ${JSON.stringify(model.describeRequests(), null, 1)}\nmain:\n${snotra.mainOutput()}`,
  });
  await poll(() => page.evaluate((selector) => {
    const button = [...document.querySelectorAll(selector)].at(-1)?.querySelector('button[data-response="allow-session"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  }, PENDING), { what: 'card with "allow for this session"', timeoutMs: 30_000 });
  await poll(() => page.evaluate(() =>
    !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')),
  { what: 'run finished', timeoutMs: 60_000 });

  await openSecurityPage(app, page);
  // The grant reaches the page through main's change event, which under the
  // load of the parallel e2e files can land after the first draw (#460).
  //
  // A grant belongs to the chat its run started in, and main drops it once
  // that chat is neither running nor on screen. Twice the row never showed it
  // (#733): the question above went out right after the tree was drawn,
  // before the folder's chat was loaded, so the run and its grant belonged to
  // a chat that was swapped out at once (#721). A send now waits for the
  // folder's chat. Should the row still come up empty, the report says which
  // chat the grant was given in and whether main still holds it.
  await poll(async () => /Runs/.test(await rowText(page, 'read')), { what: 'read row runs' });
  await poll(async () => /1 session allowance/.test(await rowText(page, 'write')), {
    what: 'write row with the session allowance',
    explain: async () => {
      const seen = await page.evaluate(async () => {
        const state = await window.electronAPI.getToolPermissionState();
        const overview = await window.electronAPI.getSecurityOverview();
        return {
          rows: [...document.querySelectorAll('.settings-security-row__toggle')]
            .map((row) => `${row.dataset.riskClass}: ${row.textContent.replace(/\s+/g, ' ').trim()}`),
          grantsInMain: (state?.sessionGrants ?? [])
            .map((g) => ({ tool: g.tool, classes: g.classes, chatId: g.chatId, current: g.current })),
          grantsOnPage: overview?.classes?.find((c) => c.riskClass === 'write')?.sessionGrants?.length ?? null,
          messages: [...document.querySelectorAll('#chat-messages > li')]
            .map((li) => `${li.className}: ${li.textContent.replace(/\s+/g, ' ').slice(0, 120)}`),
        };
      }).catch((e) => ({ error: String(e) }));
      return `${JSON.stringify(seen, null, 1)}\nmodel requests: ${JSON.stringify(model.describeRequests(), null, 1)}\nmain:\n${snotra.mainOutput()}`;
    },
  });
  assert.match(await rowText(page, 'write'), /Asks/);
  const overview = await page.evaluate(() => window.electronAPI.getSecurityOverview());
  assert.equal(overview.workspace.root.endsWith(path.basename(workspace)), true);
  assert.equal(overview.defaultMode, 'smart');
  assert.deepEqual(overview.classes.map((c) => c.riskClass), ['read', 'read-sensitive', 'write', 'delete', 'execute', 'external']);
  // Nothing that matches an approval reaches the renderer.
  const grant = overview.classes.find((c) => c.riskClass === 'write').sessionGrants[0];
  assert.equal('scopeKey' in grant, false);

  // A new default for the folder: the page follows, the chat on screen is named.
  //
  // "Saved" is a flash: the status line shows it for 1.6 s and hides it again
  // (InstantSetting.js). A poll that looks every 150 ms sees it, unless a
  // sample takes longer than the flash, as on a starved runner: then the test
  // waits for something that was there and is gone. So the flash is caught as
  // it happens, by an observer, and the saved value itself is read from main.
  // The radio takes the click only once it is enabled: it stays disabled while
  // the page has no state for the folder, and a click on a disabled radio
  // changes nothing, with no second try.
  await page.evaluate(() => {
    const status = document.getElementById('status-security-mode');
    window.__securityModeSavedSeen = false;
    new MutationObserver(() => {
      if (status.classList.contains('is-visible') && !status.classList.contains('is-error')) {
        window.__securityModeSavedSeen = true;
      }
    }).observe(status, { attributes: true, childList: true, characterData: true, subtree: true });
  });
  await poll(() => page.evaluate(() => {
    const input = document.querySelector('#settings-security-mode-options input[value="ask-all"]');
    if (!input || input.disabled) return false;
    if (!input.checked) input.click();
    return input.checked;
  }), { what: 'the "ask all" default chosen (radio enabled)' });
  await poll(() => page.evaluate(() => window.__securityModeSavedSeen),
    { what: 'default saved (the status line showed "Saved")' });
  await poll(async () => (await page.evaluate(() => window.electronAPI.getToolPermissionState())).workspaceMode === 'ask-all',
    { what: 'main holding the new default' });
  await poll(async () => /Asks/.test(await rowText(page, 'read')), { what: 'read row asks' });
  const summary = await page.evaluate(() => document.getElementById('settings-security-summary').textContent);
  assert.match(summary, /asks before reading/);
  assert.match(await page.evaluate(() => document.getElementById('settings-security-other-chats').textContent), /runs on Smart/);

  // Keyboard: open a row with Enter, follow its link to the card it names.
  await pressEnterOn(page, '.settings-security-row__toggle[data-risk-class="write"]');
  try {
    await poll(() => page.evaluate(() =>
      document.querySelector('.settings-security-row__toggle[data-risk-class="write"]').getAttribute('aria-expanded') === 'true'),
    { what: 'write row opened by Enter' });
  } catch (error) {
    throw new Error(`${error.message}; focus is on ${await focusInfo(page)}`);
  }
  // The rule form opens in place, prefilled, and Escape gives the keyboard
  // back to the button that opened it (#449).
  await pressEnterOn(page, '.settings-security-row[data-risk-class="write"] [data-rule-add="deny"]');
  const form = await poll(() => page.evaluate(() => {
    const inRow = document.querySelector('.settings-security-row[data-risk-class="write"] #settings-rule-form');
    return inRow ? {
      effect: document.getElementById('rule-effect').value,
      riskClass: document.getElementById('rule-class').value,
      focus: document.activeElement?.id,
    } : null;
  }), { what: 'rule form in the write row' });
  assert.deepEqual(form, { effect: 'deny', riskClass: 'write', focus: 'rule-pattern' });
  await page.keyboard.press('Escape');
  await poll(() => page.evaluate(() => document.activeElement?.dataset?.ruleAdd === 'deny'
    && !document.querySelector('.settings-security-row #settings-rule-form')), { what: 'form closed, focus back' });
  assert.equal(await page.evaluate(() => !document.getElementById('modal-settings').classList.contains('hidden')), true,
    'Escape in the form closes the form, not the dialog');

  // A tool switch applies at once — no "Apply".
  const editSwitch = '.settings-security-row[data-risk-class="write"] input[data-tool-switch="edit_file"]';
  await page.locator(editSwitch).click();
  try {
    await poll(async () => (await page.evaluate(() => window.electronAPI.getUIPrefs())).disabledTools?.includes('edit_file'),
      { what: 'edit_file switched off in the preferences' });
  } catch (error) {
    // Whether the switch took the click, and whether saving failed (#472).
    const seen = await page.evaluate((selector) => {
      const input = document.querySelector(selector);
      const errorLine = document.getElementById('settings-security-error');
      return {
        switch: input ? { checked: input.checked, disabled: input.disabled } : 'missing',
        pageError: errorLine && !errorLine.classList.contains('hidden') ? errorLine.textContent : '',
      };
    }, editSwitch);
    throw new Error(`${error.message}; ${JSON.stringify(seen)}`);
  }
  await poll(async () => /3 tools on/.test(await rowText(page, 'write')), { what: 'the row counts one tool less' });
  await page.locator(editSwitch).click();
  await poll(async () => !(await page.evaluate(() => window.electronAPI.getUIPrefs())).disabledTools?.includes('edit_file'),
    { what: 'edit_file back on' });
});
