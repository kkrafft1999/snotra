// The card about something that is off in this workspace (#1684) as a
// component: what stands on it and what does not, the two answers, Escape,
// the system's no, the folded line with *Undo*. What the answers do in main
// is in workspace-lift.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupRendererDom, importRenderer, focusFixup } = require('./helpers/dom.js');

const ROOT = '/work/garden';

// Escape answers the card that is laid out; happy-dom lays out nothing (#78).
function layoutByClasses(window) {
  const proto = window.Element.prototype;
  const original = proto.getClientRects;
  proto.getClientRects = function getClientRects() {
    if (!this.isConnected) return [];
    for (let node = this; node; node = node.parentElement) {
      if (node.hidden || node.classList.contains('hidden')) return [];
    }
    return [{ x: 0, y: 0, width: 10, height: 10 }];
  };
  return () => { proto.getClientRects = original; };
}

const dto = (requestId, config = {}, extra = {}) => ({
  contractVersion: 1, requestId, chatId: 'chat-a', tool: 'propose_config_change', riskClasses: [], targets: [],
  mode: 'smart', sessionAllowed: false, checkpoint: 'config',
  config: {
    kind: 'tool', name: 'shell_execute', enable: true, here: true, label: 'shell_execute',
    descriptionKey: 'tools.short.shell_execute', riskClasses: ['execute'], systemAsks: true, ...config,
  },
  ...extra,
});

async function mount({ answers = [], undo = { ok: true } } = {}) {
  const { initToolApprovalCards } = await importRenderer('components', 'ToolApprovalCard.js');
  const calls = [];
  const scopes = [];
  const handlers = {};
  const api = {
    onToolApprovalRequest: (fn) => { handlers.request = fn; },
    onToolApprovalResolved: (fn) => { handlers.resolved = fn; },
    respondToolApproval: async (requestId, response) => {
      calls.push([requestId, response]);
      return answers.shift() || { ok: true };
    },
    setWorkspaceScope: async (request) => { scopes.push(request); return undo; },
  };
  const bubble = document.createElement('li');
  bubble.className = 'chat-msg assistant';
  document.getElementById('chat-messages').appendChild(bubble);
  initToolApprovalCards({ api, appStore: { currentChatId: 'chat-a', rootPath: ROOT, chatRuns: new Map() }, getHomeDir: () => '' });
  return { calls, scopes, request: (v) => handlers.request(v), resolve: (v) => handlers.resolved(v) };
}

const card = (id) => document.querySelector(`.chat-approval-card[data-request-id="${id}"]`);
const text = (node) => node?.textContent.replace(/\s+/g, ' ').trim();
const buttons = (el) => [...el.querySelectorAll('.chat-approval-card__actions button')];
const settle = async () => {
  focusFixup(document, { isLaidOut: (node) => node.getClientRects().length > 0 });
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function withDom(fn) {
  return async () => {
    const dom = setupRendererDom();
    const restore = layoutByClasses(dom.window);
    try {
      await fn(dom);
    } finally {
      restore();
      dom.cleanup();
    }
  };
}

test('a tool: its name for people, on everywhere else, what the click changes and what comes before it', withDom(async () => {
  const page = await mount();
  page.request(dto('h1'));
  const el = card('h1');
  assert.equal(text(el.querySelector('.off-here__title')), 'Run commands is off here');
  assert.doesNotMatch(text(el), /shell_execute|for this chat\b(?!\.)/);
  assert.equal(text(el.querySelector('.off-here__sub')), 'Snotra needs it for this chat');
  assert.match(text(el.querySelector('.off-here__effect')), /^Switching it on applies to this whole workspace, not only to this chat\. .+/);
  assert.deepEqual(buttons(el).map(text), ['Switch on here', 'Continue without']);
  assert.deepEqual(buttons(el).map((button) => button.dataset.response), ['allow-workspace', 'deny']);
  assert.equal(document.getElementById(el.getAttribute('aria-labelledby')), el.querySelector('.off-here__title'));
  assert.match(document.getElementById('chat-announcer').textContent, /Run commands is off here/, 'said once it stands there');
  for (const id of el.getAttribute('aria-describedby').split(' ')) assert.ok(document.getElementById(id), id);
}));

test('a skill and a server: named as what they are, and nothing anybody else wrote', withDom(async () => {
  const page = await mount();
  page.request(dto('h2', {
    kind: 'skill', name: 'docx', label: '<b>docx</b>', descriptionKey: undefined, riskClasses: undefined, systemAsks: undefined,
    reason: 'REASON', description: 'DESCRIPTION',
  }));
  const skill = card('h2');
  assert.equal(text(skill.querySelector('.off-here__title')), 'The skill “<b>docx</b>” is off here');
  assert.equal(skill.querySelector('b'), null);
  assert.equal(skill.querySelector('.off-here__name').tagName, 'BDI');
  assert.doesNotMatch(text(skill), /REASON|DESCRIPTION/);
  page.resolve({ requestId: 'h2', response: 'deny' });

  page.request(dto('h3', { kind: 'mcp_server', name: 'tickets', label: 'Tickets', descriptionKey: undefined, riskClasses: ['execute', 'external'], systemAsks: undefined }));
  assert.equal(text(card('h3').querySelector('.off-here__title')), 'The MCP server “Tickets” is off here');
  assert.ok(card('h3').querySelectorAll('.off-here__marks > *').length === 2);
}));

test('Switch on here: once, folded to its line, and Undo puts the block back by the page\'s call', withDom(async () => {
  const page = await mount();
  page.request(dto('h4'));
  const el = card('h4');
  buttons(el)[0].click();
  buttons(el)[0].click();
  await settle();
  assert.deepEqual(page.calls, [['h4', 'allow-workspace']], 'a double click is one answer');
  page.resolve({ requestId: 'h4', response: 'allow-workspace' });
  assert.equal(el.dataset.state, 'allowed');
  assert.equal(text(el.querySelector('.chat-approval-card__toggle-label')), 'On here again');
  assert.match(text(el.querySelector('.chat-approval-card__result')), /whole workspace/);
  assert.deepEqual(page.scopes, [], 'the window itself changes nothing');

  const undo = el.querySelector('.off-here__undo');
  assert.equal(undo.closest('.chat-approval-card__toggle'), null);
  assert.match(undo.getAttribute('aria-label'), /^Undo: switch .+ off here again$/);
  undo.click();
  undo.click();
  await settle();
  assert.deepEqual(page.scopes, [{ root: ROOT, kind: 'tools', names: ['shell_execute'], scope: 'offHere' }]);
  assert.equal(text(el.querySelector('.chat-approval-card__toggle-label')), 'Off here again');
  assert.equal(el.querySelector('.off-here__undo'), null);
}));

test('an Undo that did not work says so and stays', withDom(async () => {
  const page = await mount({ undo: { ok: false, error: { key: 'settings.error.workspaceScope.saveFailed' } } });
  page.request(dto('h5'));
  const el = card('h5');
  buttons(el)[0].click();
  await settle();
  page.resolve({ requestId: 'h5', response: 'allow-workspace' });
  el.querySelector('.off-here__undo').click();
  await settle();
  assert.match(text(el.querySelector('.chat-approval-card__result')), /^It is still on here: /);
  assert.ok(el.querySelector('.off-here__undo'));
}));

test('no to the system\'s question: the card says so and both answers are there again', withDom(async () => {
  const page = await mount({ answers: [{ ok: false, code: 'cancelled', error: { key: 'approval.here.error.notConfirmed' } }] });
  page.request(dto('h6'));
  const el = card('h6');
  buttons(el)[0].focus();
  buttons(el)[0].click();
  await settle();
  assert.equal(el.dataset.state, 'pending');
  assert.match(text(el.querySelector('.chat-approval-card__status')), /did not confirm it.*stays off here/);
  assert.equal(el.querySelector('.chat-approval-card__status').getAttribute('role'), 'status');
  assert.deepEqual(buttons(el).map((button) => button.disabled), [false, false]);
  assert.equal(document.activeElement === buttons(el)[0], true);
}));

test('Continue without, also by Escape: no way back to offer, and where to switch it on', withDom(async () => {
  const page = await mount();
  page.request(dto('h7'));
  const el = card('h7');
  await settle();
  el.focus();
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await settle();
  assert.deepEqual(page.calls, [['h7', 'deny']]);
  page.resolve({ requestId: 'h7', response: 'deny' });
  assert.equal(text(el.querySelector('.chat-approval-card__toggle-label')), 'Still off here');
  assert.match(text(el.querySelector('.chat-approval-card__result')), /does not ask for it again in this chat/);
  assert.equal(el.querySelector('.off-here__undo'), null);
}));

test('Enter on the card itself switches nothing on', withDom(async () => {
  const page = await mount();
  page.request(dto('h8'));
  const el = card('h8');
  await settle();
  el.focus();
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await settle();
  assert.deepEqual(page.calls, []);
}));

test('a server that comes back with its reading tools only says so, before and after, and Undo keeps it (#1685)', withDom(async () => {
  const page = await mount();
  page.request(dto('h1', { kind: 'mcp_server', name: 'desk', label: 'Desk', descriptionKey: null, systemAsks: false, readOnly: true }));
  const el = card('h1');
  assert.match(text(el.querySelector('.off-here__effect')), /whole workspace.*reading tools only/);
  buttons(el)[0].click();
  await settle();
  page.resolve({ requestId: 'h1', response: 'allow-workspace' });
  assert.match(text(el.querySelector('.chat-approval-card__result')), /only with its reading tools/);
  el.querySelector('.off-here__undo').click();
  await settle();
  assert.deepEqual(page.scopes, [{ root: ROOT, kind: 'mcpServers', names: ['desk'], scope: 'offHere' }]);
}));
