'use strict';

// The wiring of the ChatGPT account (#1449): besides the window, others can
// follow its status — web search on the plan does (#1597).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createChatGptAccountSetup } = require('../src/main/services/chatgpt-account-setup');

test('a status change reaches the window and every listener, until it stops following', () => {
  const pushed = [];
  const heard = [];
  const setup = createChatGptAccountSetup({
    fs: { readFile: async () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); }, writeFile: async () => {}, rename: async () => {} },
    path,
    userDataPath: '/nowhere',
    secretStore: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() },
    env: {},
    push: (status) => pushed.push(status.error),
  });
  const stop = setup.onStatus((status) => heard.push(status.error));

  setup.account.markNotEligible();
  assert.deepEqual(pushed, ['notEligible']);
  assert.deepEqual(heard, ['notEligible']);

  stop();
  setup.account.markNotEligible();
  assert.equal(pushed.length, 2);
  assert.equal(heard.length, 1, 'a listener that stopped hears nothing more');
});
