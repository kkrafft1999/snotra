// A copy button on every code block of a finished answer (#1493). An answer
// often carries a block meant to be pasted somewhere else — a commit message,
// a command, a post — and *Copy message* (#1255) gives the whole answer as
// Markdown, fences and all. This one gives exactly what the block shows.
//
// The block is put into a frame and the button into the frame's corner, not
// into the `<pre>`: the `<pre>` scrolls sideways, and the button has to stay
// where it is while it does.

import { buildCopyButton } from './messageActions.js';

const CODE_LABELS = Object.freeze({
  label: 'chat.copyCode.label',
  done: 'chat.copyCode.done',
  failed: 'chat.copyCode.failed',
  failedShort: 'chat.copy.failedShort',
});

/**
 * What the button of one block copies: its text, without the line break
 * Markdown puts after the last line.
 * @param {Element} pre
 * @returns {string}
 */
export function codeBlockText(pre) {
  return String(pre.textContent ?? '').replace(/\r?\n$/, '');
}

/**
 * Frames every code block under `root` and gives it a copy button. A block
 * that is framed already is left alone, so the call can be repeated.
 * @param {ParentNode} root
 * @param {{
 *   writeClipboardText?: (text: string) => Promise<{ ok?: boolean }|undefined>,
 *   announce?: (text: string) => void,
 * }} deps
 * @returns {ParentNode} root
 */
export function addCodeBlockCopyButtons(root, { writeClipboardText, announce }) {
  if (typeof writeClipboardText !== 'function') return root;
  for (const pre of root.querySelectorAll('pre')) {
    if (pre.parentElement?.classList.contains('chat-code-block')) continue;
    const text = codeBlockText(pre);
    if (!text.trim()) continue;
    const doc = pre.ownerDocument;
    const frame = doc.createElement('div');
    frame.className = 'chat-code-block';
    pre.replaceWith(frame);
    const button = buildCopyButton(text, {
      writeClipboardText, announce, className: 'chat-code-copy', labels: CODE_LABELS,
    });
    frame.append(pre, button);
  }
  return root;
}
