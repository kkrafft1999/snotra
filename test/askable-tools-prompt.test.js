'use strict';

// What the model is told it may ask for (#1696): only what is off here and
// there at all, and not again what the user said no to in this chat.

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAskableToolsPrompt } = require('../src/application/chat/askable-tools-prompt');
const { proposalKey } = require('../src/shared/contracts/chat-configuration');

const knownNames = ['run_python', 'shell_execute', 'read_chats', 'propose_config_change', 'web_search'];

test('names what is off here and can be asked for, with the way to ask', () => {
  const prompt = buildAskableToolsPrompt({ disabledNames: ['shell_execute', 'web_search'], knownNames });
  assert.match(prompt, /- shell_execute: /);
  assert.match(prompt, /propose_config_change/);
  assert.doesNotMatch(prompt, /run_python|web_search/);
});

test('says nothing where nothing is off, nothing is there, or asking is off itself', () => {
  assert.equal(buildAskableToolsPrompt({ disabledNames: [], knownNames }), '');
  assert.equal(buildAskableToolsPrompt({ disabledNames: ['shell_execute'], knownNames: [] }), '');
  assert.equal(buildAskableToolsPrompt({ disabledNames: ['shell_execute', 'propose_config_change'], knownNames }), '');
});

test('leaves out what the user declined in this chat', () => {
  const declined = [proposalKey({ kind: 'tool', name: 'shell_execute', enable: true })];
  assert.equal(buildAskableToolsPrompt({ disabledNames: ['shell_execute'], knownNames, declined }), '');
});
