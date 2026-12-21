/**
 * The parts the workspace dialogs are built from: the setup list (#1584) and
 * a moved workspace (#1585). They are built when they open and appended to
 * the document; what they say comes as text or as segments, never as markup.
 */

const CLOSE_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06z"/></svg>';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Segments of text and code, set as text only. */
export function segmented(className, segments) {
  const node = el('span', className);
  for (const segment of segments) {
    node.append(segment.code ? el('code', '', segment.text) : document.createTextNode(segment.text));
  }
  return node;
}

/** A button of a dialog's own: `btn-primary`, `btn-secondary`. */
export function dialogButton(className, label, onClick) {
  const button = el('button', className, label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

/** The round cross in a dialog's header. */
export function closeButton(label, onClick) {
  const button = el('button', 'modal-dialog__close');
  button.type = 'button';
  button.innerHTML = CLOSE_ICON;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', onClick);
  return button;
}

/** Tab runs in a circle inside the dialog; Escape is `onEscape`. */
export function cageFocus(modal, dialog, onEscape) {
  modal.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = [...dialog.querySelectorAll(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
}
