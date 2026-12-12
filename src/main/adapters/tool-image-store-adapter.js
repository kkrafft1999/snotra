'use strict';

/**
 * The tool image store port (#1478) over the chat attachment store (#94):
 * `view_image` keeps what it showed the model next to the chat's history.
 */

/**
 * @param {Pick<ReturnType<typeof import('../services/chat-attachment-store').createChatAttachmentStore>, 'storeImage'>} chatAttachments
 * @returns {import('../../application/ports/tool-image-store-port').ToolImageStorePort}
 */
function createToolImageStoreAdapter(chatAttachments) {
  return {
    storeImage: (chatId, attachment) => chatAttachments.storeImage(chatId, attachment),
  };
}

module.exports = { createToolImageStoreAdapter };
