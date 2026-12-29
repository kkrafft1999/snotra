// What the lists of the rules and the skills have in common (#1696): a file
// that is in use stands in its list without a switch, one that is not stands
// below it with *Add*. Taking one out asks which of the two is meant — no
// longer using it, or the trash —, since a file can belong to a whole team.

import { t } from '../i18n.js';

const svg = (paths, size = 17) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
export const NOTE_ICON = svg('<path d="M5 4h14v16H5zM8.5 9h7M8.5 13h7"/>');
const CROSS_ICON = svg('<path d="m6 6 12 12M18 6 6 18"/>', 15);

/**
 * How a file leaves the list, or comes back into it.
 *
 * @param {object} file
 * @param {string} file.name
 * @param {boolean} file.used
 * @param {(used: boolean) => Promise<any>} file.use
 * @param {(() => Promise<any>)|null} file.trash  null for one that comes with the app
 */
export function inUse({ name, used, use, trash }) {
  const stop = async () => {
    const answer = await use(false);
    return answer?.ok ? { ok: true, said: () => t('fileView.knowledge.stopped', { name }), undo: () => use(true) } : answer;
  };
  const common = { on: null, icon: NOTE_ICON, removeLabel: t('fileView.knowledge.remove') };
  const toTrash = { label: t('fileView.knowledge.trash'), run: trash };
  if (!used) {
    return {
      ...common,
      links: [{ label: t('fileView.knowledge.add'), beside: true, run: () => use(true) }],
      ...(trash ? { remove: trash, confirm: t('fileView.knowledge.trash.ask'), answers: [toTrash] } : { remove: null }),
    };
  }
  // One that comes with the app can only be left unused.
  if (!trash) return { ...common, remove: stop, removeIcon: CROSS_ICON, removeLabel: t('fileView.knowledge.stop') };
  return {
    ...common,
    remove: trash,
    confirm: t('fileView.knowledge.remove.ask'),
    answers: [{ label: t('fileView.knowledge.stop'), run: stop }, toTrash],
  };
}

/** The section of what lies there and is not used; nothing where there is none. */
export function notUsed(items, about = '') {
  return items.length ? [{ key: 'unused', title: t('fileView.knowledge.unused'), about, items }] : [];
}
