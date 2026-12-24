/**
 * Config-proposal port (#774): what a chat switched for itself, and the way
 * the model asks for a change. The core asks the user on a card through the
 * approval port and records the answer here; it never decides a switch on
 * its own.
 *
 * Where the overrides are kept (the chat's row in the history) and how a
 * proposal is checked against the catalogue stays behind this port
 * (`application/chat/chat-session-settings.js`, `application/chat/chat-configuration-service.js`),
 * wired by the composition root.
 */

/**
 * @typedef {import('../../shared/contracts/chat-configuration').ChatConfigOverrides} ChatConfigOverrides
 * @typedef {import('../../shared/contracts/tool-permissions').ConfigProposal} ConfigProposalCard
 */

/**
 * @typedef {Object} ConfigProposal
 * @property {'skill'|'tool'|'mcp_server'} kind
 * @property {string} name
 * @property {boolean} enable
 * @property {string} [reason]  the model's sentence, shown as its words
 */

/**
 * @typedef {Object} ConfigProposalPort
 * @property {(chatId: string|null) => Promise<ChatConfigOverrides|null>} overridesFor
 *   what the chat switched beyond the settings (`normalizeChatConfigOverrides`)
 * @property {(input: { chatId: string|null, workspaceRoot: string|null, chatSkillNames: string[],
 *   overrides: ChatConfigOverrides|null, proposal: ConfigProposal }) => Promise<{ error: string } | { declined: true } | { card: ConfigProposalCard }>} prepare
 *   checks a proposal; only `card` may reach the user
 * @property {(chatId: string, proposal: ConfigProposal) => Promise<ChatConfigOverrides|null>} accept
 * @property {(chatId: string, proposal: ConfigProposal) => Promise<ChatConfigOverrides|null>} decline
 * @property {(chatId: string, proposal: ConfigProposal) => Promise<ChatConfigOverrides|null>} [settleHere]
 *   the user switched it on for the workspace (#1684); the workspace itself was changed by main before the
 *   card was answered, never through this port
 */

module.exports = {};
