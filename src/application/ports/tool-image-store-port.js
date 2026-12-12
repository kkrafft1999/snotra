/**
 * Tool image store port (#1478): where an image a tool showed the model is
 * kept with the chat, so the tool line can show it again when the chat is
 * opened later — the copy the model saw, not whatever the file holds by then.
 *
 * The chat attachment store of #94 sits behind it
 * (`main/adapters/tool-image-store-adapter.js`). A failure is `null`, never an
 * exception: the model has seen the image all the same.
 */

/**
 * @typedef {Object} ToolImageStorePort
 * @property {(chatId: unknown, attachment: import('../../shared/contracts/attachments').ImageAttachment)
 *   => Promise<import('../../shared/contracts/attachments').StoredImageAttachment|null>} storeImage
 */

module.exports = {};
