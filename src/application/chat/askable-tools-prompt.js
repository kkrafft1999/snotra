'use strict';

/**
 * What the model may ask for in a workspace that has not switched it on yet
 * (#1696): Python, the shell, the chats of other workspaces. Without this it
 * would not know they are there and say that something cannot be done; with it
 * the first use in a workspace is a card, and the user decides.
 */

const { PROPOSE_CONFIG_CHANGE_TOOL, proposalKey } = require('../../shared/contracts/chat-configuration');

/** What each one is for, in the model's words. */
const ASKABLE_TOOLS = Object.freeze({
  run_python: 'runs Python code: calculations, data, charts',
  shell_execute: 'runs shell commands and programs',
  read_chats: 'reads the chats of the user\'s other workspaces',
});

/**
 * @param {{ disabledNames: string[], knownNames: string[], declined?: string[] }} input  `declined`: what the user
 *   said no to in this chat already
 * @returns {string}  empty where there is nothing to ask for
 */
function buildAskableToolsPrompt({ disabledNames, knownNames, declined = [] }) {
  const names = Object.keys(ASKABLE_TOOLS).filter((name) => knownNames.includes(name) && disabledNames.includes(name)
    && !declined.includes(proposalKey({ kind: 'tool', name, enable: true })));
  if (names.length === 0 || disabledNames.includes(PROPOSE_CONFIG_CHANGE_TOOL)) return '';
  return [
    'Tools that are off in this workspace until the user allows them here:',
    ...names.map((name) => `- ${name}: ${ASKABLE_TOOLS[/** @type {keyof typeof ASKABLE_TOOLS} */ (name)]}`),
    `When what the user asked for needs one of them, ask for it with ${PROPOSE_CONFIG_CHANGE_TOOL} (kind "tool", enable true) `
      + 'instead of saying that it cannot be done. The user decides on a card; allowed, you go on with the tool right away.',
  ].join('\n');
}

module.exports = { buildAskableToolsPrompt, ASKABLE_TOOLS };
