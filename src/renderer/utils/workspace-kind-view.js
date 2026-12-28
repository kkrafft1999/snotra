// What a kind of the workspace page (#1681) says in few words where something
// needs a look, for the kit (#1691). Pure: it reads the rows
// `workspace-page-view.js` made and knows neither main nor the DOM.

import { t } from '../i18n.js';

/**
 * What needs a look, in words: the first one by name, and how many more. Empty
 * for nothing — and for a key nobody entered yet, which is something to set
 * up and not something broken.
 */
export function attentionOf(rows) {
  const open = rows.filter((row) => row.state.kind === 'attention');
  if (open.every((row) => row.unset)) return '';
  const text = t('workspaceKind.attention', { name: open[0].name, state: open[0].state.text });
  return open.length > 1 ? t('workspaceKind.attention.more', { text, count: open.length - 1 }) : text;
}
