// A rule changed and removed from the chat, and a rules file under ~/.snotra
// written by a file tool (#1495) — in the real app: the model calls the tool,
// the card shows what changes or goes, and only an approved card writes.
//
// The fake model scripts the calls; what is tested is the wiring around them:
// the writer behind `remember`, the card in the renderer, the file service
// behind the file tools, and the home folder of this run.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { startFakeModel } from './helpers/fake-model.mjs';
import { launchApp, prepareUserData, poll, makeTempDir, sendChat, waitForEncryptionKey } from './helpers/app.mjs';

const RULE_FILE = ['---', 'description: When git talks to github.com', '---', '', '- Use ssh.github.com on port 443.', '- Never change ~/.ssh/config for it.', ''].join('\n');
const CONDITION = 'When git talks to github.com over SSH and the user is on the VPN';

test('a rule changed and removed from the chat, and a file-tool write under ~/.snotra, each behind its card', { timeout: 180000 }, async (t) => {
  const model = await startFakeModel();
  const workspace = await makeTempDir('snotra-1495-');
  const home = await makeTempDir('snotra-1495-home-');
  const userDataDir = await makeTempDir('snotra-1495-userdata-');
  const rules = path.join(home, '.snotra', 'rules');
  await mkdir(rules, { recursive: true });
  const file = path.join(rules, 'github-ssh.md');
  await writeFile(file, RULE_FILE, 'utf8');
  await writeFile(path.join(workspace, 'AGENTS.md'), '# Notes\n', 'utf8');
  await prepareUserData(userDataDir, { workspace, modelBaseUrl: model.baseUrl });
  await writeFile(path.join(userDataDir, 'ui-preferences.json'), JSON.stringify({ appLocale: 'en' }), 'utf8');

  const snotra = await launchApp({ userDataDir, home });
  t.after(async () => {
    await snotra.stop().catch(() => {});
    await model.close();
  });
  const { page } = snotra;
  const evidence = async () => [
    `model requests: ${JSON.stringify(model.describeRequests(), null, 1)}`,
    `answers not taken: ${JSON.stringify(model.pendingAnswers())}`,
    `main:\n${snotra.mainOutput()}`,
  ].join('\n');
  const PENDING = '#chat-messages .chat-approval-card[data-state="pending"]';
  const card = () => poll(() => page.evaluate((selector) => {
    const node = document.querySelector(selector);
    if (!node) return null;
    return {
      text: node.textContent.replace(/\s+/g, ' '),
      buttons: [...node.querySelectorAll('button[data-response]')].map((b) => [b.dataset.response, b.className, b.textContent]),
      pills: node.querySelectorAll('.chat-approval-card__pills').length,
      struck: [...node.querySelectorAll('.chat-approval-card__remember-old')].map((n) => n.textContent),
    };
  }, PENDING), { what: 'the card', timeoutMs: 30000, explain: evidence });
  const answer = (response) => page.evaluate(([selector, value]) => document.querySelector(`${selector} button[data-response="${value}"]`).click(), [PENDING, response]);
  const turnOver = () => poll(() => page.evaluate(() => !document.getElementById('btn-chat-send').classList.contains('chat-send--stop')),
    { what: 'the turn over', timeoutMs: 30000, explain: evidence });

  await poll(() => page.evaluate(() => document.querySelectorAll('#tree-container .tree-item').length > 0), { what: 'drawn tree' });
  await waitForEncryptionKey({ userDataDir, mainOutput: snotra.mainOutput });

  // The condition changes, nothing else in the file.
  const ADJUST = 'The github-ssh rule should only apply on the VPN.';
  model.queueAnswer({ match: ADJUST, toolCalls: [{ name: 'remember', arguments: {
    kind: 'rule', scope: 'user', topic: 'github-ssh', description: CONDITION, origin: 'requested',
  } }] });
  model.queueAnswer({ match: ADJUST, text: 'Changed.' });
  await sendChat(page, ADJUST, { explain: evidence, t });
  const adjust = await card();
  assert.match(adjust.text, /Confirm change/);
  assert.match(adjust.text, /~\/\.snotra\/rules\/github-ssh\.md/);
  assert.ok(adjust.text.includes(`When git talks to github.com → ${CONDITION}`), adjust.text);
  assert.equal(adjust.pills, 0, 'nothing to re-sort');
  assert.deepEqual(adjust.buttons.map(([response]) => response), ['allow-once', 'deny']);
  await answer('allow-once');
  await poll(async () => (await readFile(file, 'utf8')).includes(CONDITION), { what: 'the new condition in the file', explain: evidence });
  assert.equal(await readFile(file, 'utf8'), RULE_FILE.replace('description: When git talks to github.com\n', `description: ${CONDITION}\n`));
  await turnOver();

  // A file-tool write under ~/.snotra: a card, and denied, nothing changes.
  const WRITE = 'Rewrite the github-ssh rules file yourself.';
  model.queueAnswer({ match: WRITE, toolCalls: [{ name: 'write_file_text', arguments: { relative_path: '~/.snotra/rules/github-ssh.md', content: '- replaced\n' } }] });
  model.queueAnswer({ match: WRITE, text: 'Left it.' });
  await sendChat(page, WRITE, { explain: evidence, t });
  const write = await card();
  assert.match(write.text, /rules file — applies in every folder, in every conversation/);
  await answer('deny');
  await turnOver();
  assert.match(await readFile(file, 'utf8'), /Use ssh\.github\.com on port 443/, 'denied: nothing written');

  // The whole file goes to the trash, with every entry on the card. A folder
  // of this run stands in for the trash: nothing lands in the real one.
  const trash = await makeTempDir('snotra-1495-trash-');
  await snotra.app.evaluate(({ shell }, dir) => {
    const { rename } = process.getBuiltinModule('node:fs/promises');
    const { join, basename } = process.getBuiltinModule('node:path');
    shell.trashItem = (target) => rename(target, join(dir, basename(target)));
  }, trash);
  const last = await readFile(file, 'utf8');
  const REMOVE = 'Remove the github-ssh rules file.';
  model.queueAnswer({ match: REMOVE, toolCalls: [{ name: 'remember', arguments: {
    kind: 'rule', scope: 'user', topic: 'github-ssh', remove: true, origin: 'requested',
  } }] });
  model.queueAnswer({ match: REMOVE, text: 'Removed.' });
  await sendChat(page, REMOVE, { explain: evidence, t });
  const removal = await card();
  assert.match(removal.text, /Confirm removal/);
  assert.match(removal.text, /The file goes to the trash\./);
  assert.deepEqual(removal.struck, ['Use ssh.github.com on port 443.', 'Never change ~/.ssh/config for it.']);
  const [once] = removal.buttons;
  assert.deepEqual([once[0], once[2]], ['allow-once', 'Remove']);
  assert.match(once[1], /btn-destructive/);
  await answer('allow-once');
  await poll(() => stat(file).then(() => false, () => true), { what: 'the rules file gone', explain: evidence });
  assert.equal(await readFile(path.join(trash, 'github-ssh.md'), 'utf8'), last, 'in the trash, as it was');
  await turnOver();
});
