// What the lists of *Tools & data* have in common (#1691): what the workspace
// and every workspace were let reach, the switch of a tool in this workspace,
// and the way from one workspace to all of them and back.

import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';
import { isCancelledResult } from '../state/tool-permissions.js';

const { isWorkspaceGrantedTool } = contracts;

export const LOCK_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
export const FOLDER_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 20a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2Z"/></svg>';
const line = (paths) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false">${paths}</svg>`;
export const FILE_ICON = line('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/>');
export const CUBE_ICON = line('<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>');
/** Every workspace. */
export const GLOBE_ICON = line('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.500-3.500 9c-2.500-2.500-3.500-5.500-3.500-9s1-6.500 3.500-9Z"/>');
/** One workspace, where the globe is every one. */
export const HOME_ICON = line('<path d="M4 11.5 12 4.5l8 7V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1Z"/>');

/** A dialog the user closed is no failure. */
export const cancellable = (answer) => (isCancelledResult(answer) ? { ...answer, cancelled: true } : answer);

/** The preview's lists follow what an approval card or the settings changed. */
export const followPermissions = (context, reload) => context.api.onToolPermissionsChanged?.(() => reload());

/**
 * What a dialog calls when it is gone: the list and the kit show what it did,
 * and the keyboard is back where it came from — the list was drawn anew
 * meanwhile, so the dialog cannot give it back itself.
 *
 * @param {any} context
 * @param {string} [focusKey]  what opened it; by default what has the keyboard now
 */
export function backToList(context, focusKey = document.activeElement?.dataset?.focusKey) {
  return async () => {
    await context.reload();
    context.changed?.();
    const nodes = [...document.querySelectorAll('.memory-view [data-focus-key]')];
    const node = nodes.find((candidate) => candidate.dataset.focusKey === focusKey)
      || nodes.find((candidate) => candidate.classList.contains('memory-view__add'));
    node?.focus({ preventScroll: true });
  };
}

/** What the lists are read from. */
export async function readReach({ api, workspaceRoot }) {
  const [overview, config] = await Promise.all([
    api.getSandboxOverview(),
    api.getChatConfiguration({ invokedSkills: [], scope: 'workspace' }),
  ]);
  const here = (overview?.workspaces ?? []).find((entry) => entry?.root === workspaceRoot) ?? null;
  return { overview, config, here, homeDir: overview?.homeDir ?? '' };
}

/**
 * A choice of a few in an item's row: a segment each, and what the choice
 * means below it.
 *
 * @param {{ id: string, label: string, labelHidden?: boolean, about: string, options: Array<{ value: string, text: string, checked: boolean,
 *   disabled?: boolean, lang?: string }>, choose: (value: string) => void }} choice
 *   `labelHidden`: the item's name says it already, so the label is only heard
 */
export function segmentedChoice({ id, label, labelHidden = false, about, options, choose }) {
  const box = document.createElement('div');
  box.className = `list-choice ${id}`;
  const title = document.createElement('div');
  title.className = labelHidden ? 'sr-only' : 'list-choice__label';
  title.id = `${id}-label`;
  title.textContent = label;
  const words = document.createElement('p');
  words.className = 'rule-entry__desc list-choice__about';
  words.id = `${id}-about`;
  words.textContent = about;
  words.hidden = !about;
  const group = document.createElement('div');
  group.className = 'ds-segmented';
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-labelledby', title.id);
  group.setAttribute('aria-describedby', words.id);
  for (const { value, text, checked, disabled = false, lang = '' } of options) {
    const option = document.createElement('label');
    option.className = 'ds-segmented__option';
    const input = document.createElement('input');
    input.type = 'radio';
    input.className = 'ds-segmented__input';
    input.name = id;
    input.value = value;
    input.checked = checked;
    input.disabled = disabled;
    input.dataset.focusKey = `${id}:${value}`;
    input.addEventListener('change', () => choose(value));
    const name = document.createElement('span');
    if (lang) name.lang = lang;
    name.textContent = text;
    option.append(input, name);
    group.append(option);
  }
  box.append(title, group, words);
  return box;
}

/** *Allow in every workspace* for one of this workspace's grants, a sign beside the bin; main asks natively. */
export function everywhereSign({ api, workspaceRoot }, kind, key, name, label = 'fileView.grant.promote') {
  return [{
    icon: GLOBE_ICON,
    label: t(label),
    async run() {
      const answer = cancellable(await api.makeGrantGlobal({ kind, key, root: workspaceRoot }));
      return answer?.ok ? { ...answer, said: () => t('fileView.grant.promoted', { name }) } : answer;
    },
  }];
}

/**
 * The way back: a grant for every workspace, from now on only in the open one.
 * Asked about in its row, since the other workspaces lose it. An empty list
 * where no workspace is open to keep it.
 */
export function thisRoomSigns({ api, workspaceRoot }, kind, key, name, label = 'fileView.grant.keepHere') {
  if (!workspaceRoot) return [];
  return [{
    icon: HOME_ICON,
    label: t(label),
    confirm: t('fileView.grant.keepHere.ask'),
    confirmLabel: t('fileView.grant.keepHere.yes'),
    async run() {
      const answer = await api.makeGrantLocal({ kind, key, root: workspaceRoot });
      return answer?.ok ? { ...answer, said: () => t('fileView.grant.keptHere', { name }) } : answer;
    },
  }];
}

/** A removal that holds for every workspace is asked about first. */
export function everywhereRemoval(name, remove) {
  return {
    removeLabel: t('fileView.grant.remove'),
    confirm: t('fileView.grant.removeEverywhere'),
    confirmLabel: t('fileView.grant.remove'),
    async remove() {
      const answer = cancellable(await remove());
      return answer?.ok ? { ...answer, said: () => t('fileView.grant.removed', { name }) } : answer;
    },
  };
}

/**
 * The switch of some tools in this workspace (#1696). Off, it says that
 * Snotra asks when it needs one of them (#1684).
 */
export function toolSwitchItem({ api, workspaceRoot }, { key, name, description, members }) {
  const scopes = members.map((tool) => tool.scope);
  const isOn = (scope) => scope === 'everywhere' || scope === 'here';
  const named = (scope) => members.filter((tool) => tool.scope === scope).map((tool) => tool.name);
  const on = scopes.every(isOn);
  return {
    key: `tools:${key}`,
    name,
    plainName: true,
    description: on ? description : t('fileView.grant.asks'),
    lines: [],
    on,
    disabled: !scopes.every((scope) => isOn(scope) || scope === 'off' || scope === 'offHere'),
    switchLabel: t('fileView.grant.switch', { name }),
    async toggle(on) {
      // Python, the shell and other workspaces' chats are granted; the rest is only no longer left out.
      const [granted, leftOut] = [true, false].map((want) => named('offHere').filter((name) => isWorkspaceGrantedTool(name) === want));
      const steps = on
        ? [['here', [...granted, ...named('off')]], ['inherit', leftOut]]
        : [['offHere', [...named('everywhere'), ...named('here')]]];
      for (const [scope, names] of steps) {
        if (!names.length) continue;
        const answer = await api.setWorkspaceScope({ root: workspaceRoot, kind: 'tools', names, scope });
        if (!answer?.ok) return cancellable(answer);
      }
      return { ok: true };
    },
  };
}
