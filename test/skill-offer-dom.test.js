'use strict';

// The line below a message that called a skill which is off here (#1708).

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

async function mount(t, messages, { prefsAnswer = {} } = {}) {
  const dom = setupRendererDom();
  t.after(async () => { dom.cleanup(); await dom.window.happyDOM.close(); });
  const { setLocale } = await importRenderer('i18n.js');
  setLocale('en', { force: true });
  const { createSkillOffers } = await importRenderer('chat', 'skillOffer.js');
  const s = {
    skills: [
      { name: 'traffic', source: 'workspace-agents', status: 'available' },
      { name: 'release', source: 'workspace-agents', status: 'active' },
      { name: 'mails', source: 'user-agents', status: 'available' },
    ],
    said: [], prefs: [], switched: 0,
  };
  const listeners = [];
  const api = {
    getSkillCatalog: async () => ({ skills: s.skills }),
    setUIPrefs: async ({ activeSkills }) => {
      s.prefs.push(activeSkills);
      if (!prefsAnswer.error) s.skills = s.skills.map((skill) => ({ ...skill, status: activeSkills.includes(skill.name) ? 'active' : 'available' }));
      return prefsAnswer;
    },
  };
  const messagesEl = document.getElementById('chat-messages');
  s.offers = createSkillOffers({
    api, messagesEl,
    catalog: { load: async () => s.skills, onInvalidated: (fn) => listeners.push(fn) },
    announce: (text) => s.said.push(text),
    onSwitched: () => { s.switched += 1; },
  });
  for (const content of messages) {
    const li = document.createElement('li');
    const line = s.offers.lineFor({ content });
    if (line) li.append(line);
    messagesEl.append(li);
  }
  s.shown = () => [...messagesEl.children].map((li) => {
    const line = li.querySelector('.chat-skill-offer');
    return line && !line.hidden ? line.textContent : '';
  });
  s.press = async () => {
    messagesEl.querySelector('.chat-skill-offer button').click();
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => { setTimeout(resolve, 0); });
  };
  await s.offers.sync();
  s.invalidate = () => listeners.forEach((fn) => fn());
  return s;
}

const OFF = 'traffic is off hereSwitch on for this workspace';

test('only a skill of the folder that is off is offered, once, below the last message that called it', async (t) => {
  const s = await mount(t, ['/traffic last week', 'plain text', '/release now', '/mails', '/nope', '/traffic again']);
  assert.deepEqual(s.shown(), ['', '', '', '', '', OFF]);
});

test('switched on from the line: it says so and offers the way back', async (t) => {
  const s = await mount(t, ['/traffic']);
  await s.press();
  assert.deepEqual(s.prefs, [['release', 'traffic']]);
  assert.deepEqual([s.switched, s.said], [1, ['traffic is on here now']]);
  assert.deepEqual(s.shown(), ['traffic is on here nowUndo']);
  await s.press();
  assert.deepEqual(s.prefs.at(-1), ['release']);
  assert.deepEqual(s.shown(), [OFF]);
});

test('a chat opened later has no news about a skill that is on', async (t) => {
  const s = await mount(t, ['/traffic']);
  await s.press();
  s.offers.forget();
  await s.offers.sync();
  assert.deepEqual(s.shown(), ['']);
});

test('a switch that fails is said in place, and can be tried again', async (t) => {
  const s = await mount(t, ['/traffic'], { prefsAnswer: { error: 'no' } });
  await s.press();
  assert.equal(s.switched, 0);
  assert.equal(document.querySelector('.chat-skill-offer button').disabled, false);
  assert.notEqual(document.querySelector('.chat-skill-offer__text').textContent, 'traffic is off here');
});
